import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';
import type { WebSocket } from 'ws';
import { DEFAULT_GAME_CONFIG, type GameState, type ServerMessage } from '@bomberman/shared';
import { Room } from '../src/network/Room.js';

/**
 * Test de contrat, côté serveur : joue une vraie partie et enregistre les messages envoyés
 * aux joueurs. `client/test/serverContract.test.ts` relit ce fichier et vérifie que le client
 * les accepte, sans que le client importe de code serveur.
 *
 * Si ce test échoue après un changement volontaire du format, régénérer le fichier depuis
 * `server/` avec `npx vitest run test/ClientContract.test.ts -u`, puis lancer les tests du client.
 */
const FIXTURE_PATH = '../../client/test/fixtures/server-messages.jsonl';

const TICK_MS = 1000 / DEFAULT_GAME_CONFIG.tickRate;

/** Générateur pseudo-aléatoire à graine fixe : la carte est identique à chaque exécution. */
function seededRandom(seed: number): () => number {
    let state = seed;
    return () => {
        state = (state * 16807) % 2147483647;
        return state / 2147483647;
    };
}

describe('Contrat serveur-client - messages d une partie réelle', () => {
    let room: Room;
    let sent: string[];

    beforeEach(() => {
        vi.useFakeTimers();
        vi.spyOn(console, 'info').mockImplementation(() => undefined);
        vi.spyOn(Math, 'random').mockImplementation(seededRandom(1));
        sent = [];
        room = new Room('contrat');
    });

    afterEach(() => {
        room.destroy();
        vi.restoreAllMocks();
        vi.useRealTimers();
    });

    const advanceTicks = (count: number) => vi.advanceTimersByTime(count * TICK_MS);

    /** Dernier état diffusé, tel que le client le reçoit. */
    const lastState = (): GameState => {
        const states = sent.map((raw) => JSON.parse(raw) as ServerMessage);
        const last = states.findLast((message) => message.type === 'GAME_STATE');
        if (last?.type !== 'GAME_STATE') throw new Error('Aucun GAME_STATE diffusé');
        return last.payload;
    };

    /** Retire les GAME_STATE envoyés depuis `from`, sauf le dernier : un état par étape suffit. */
    const keepLastState = (from: number) => {
        const added = sent.splice(from);
        const isState = (raw: string) => raw.startsWith('{"type":"GAME_STATE"');
        const last = added.findLastIndex(isState);
        sent.push(...added.filter((raw, index) => !isState(raw) || index === last));
    };

    it('enregistre le salon, le début, une bombe, une explosion et la fin de partie', async () => {
        // Un seul joueur enregistre : tous reçoivent les mêmes messages
        const recorder = { readyState: 1, send: (raw: string) => sent.push(raw) } as unknown as WebSocket;
        const silent = { readyState: 1, send: () => undefined } as unknown as WebSocket;
        room.addPlayer('p1', recorder, 'Alice');
        room.addPlayer('p2', silent, 'Bob');
        room.addPlayer('p3', silent, 'Chloé');
        ['p1', 'p2', 'p3'].forEach((id) => room.setPlayerReady(id, true));

        // La carte est générée : chaque mur détruit laisse désormais un bonus
        vi.mocked(Math.random).mockReturnValue(0);

        // Bombe posée par p1
        let step = sent.length;
        room.handleAction('p1', 'PLACE_BOMB');
        advanceTicks(1);
        keepLastState(step);
        expect(lastState().bombs).toHaveLength(1);

        // Elle explose et élimine p1 : la partie continue entre p2 et p3
        step = sent.length;
        advanceTicks(DEFAULT_GAME_CONFIG.bombCountdownTicks);
        keepLastState(step);
        expect(lastState().status).toBe('IN_PROGRESS');
        expect(lastState().explosions.length).toBeGreaterThan(0);
        expect(lastState().powerUps?.length).toBeGreaterThan(0);

        // Même sort pour p2 : p3 gagne
        step = sent.length;
        room.handleAction('p2', 'PLACE_BOMB');
        advanceTicks(DEFAULT_GAME_CONFIG.bombCountdownTicks + 1);
        keepLastState(step);
        expect(lastState().status).toBe('FINISHED');

        await expect(`${sent.join('\n')}\n`).toMatchFileSnapshot(FIXTURE_PATH);
    });
});
