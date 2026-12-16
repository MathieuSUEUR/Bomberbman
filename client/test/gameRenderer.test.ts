// @vitest-environment happy-dom
import { describe, it, expect, beforeEach, vi } from 'vitest';
import { EventBus } from '../src/core/EventBus';
import type { ClientEvents } from '../src/core/events';
import { GameRenderer } from '../src/view/GameRenderer';
import { PowerUpType } from '@bomberman/shared';
import { createGameState, createPlayer } from './helpers/fixtures';

/**
 * Contexte Canvas 2D factice : happy-dom ne dessine pas, on enregistre donc les appels
 * (méthode et premiers arguments) pour vérifier ce que la vue demande de dessiner.
 */
function createRecordingCanvas() {
  const calls: Array<{ method: string; args: unknown[] }> = [];
  const canvasSize = { width: 0, height: 0 };
  const context: Record<string | symbol, unknown> = { canvas: canvasSize };

  const proxy = new Proxy(context, {
    get(target, property) {
      if (property in target) return target[property];
      return (...args: unknown[]) => {
        calls.push({ method: String(property), args });
        return { addColorStop: () => undefined };
      };
    },
    set(target, property, value) {
      target[property] = value;
      return true;
    },
  });

  const canvas = document.createElement('canvas');
  vi.spyOn(canvas, 'getContext').mockReturnValue(proxy as unknown as CanvasRenderingContext2D);
  return { canvas, calls, canvasSize };
}

describe('GameRenderer - rendu Canvas d un GameState', () => {
  let bus: EventBus<ClientEvents>;
  let recording: ReturnType<typeof createRecordingCanvas>;
  let renderer: GameRenderer;

  const countCalls = (method: string) =>
    recording.calls.filter((call) => call.method === method).length;
  const textsDrawn = () =>
    recording.calls.filter((call) => call.method === 'fillText').map((call) => call.args[0]);

  beforeEach(() => {
    bus = new EventBus<ClientEvents>();
    recording = createRecordingCanvas();
    renderer = new GameRenderer(recording.canvas, bus);
  });

  it('dessine un état transmis directement, sans passer par le bus', () => {
    renderer.render(createGameState());

    expect(recording.canvasSize).toEqual({ width: 250, height: 250 });
    expect(textsDrawn()).toContain('Alice');
  });

  it('échoue explicitement si le Canvas 2D est indisponible', () => {
    const canvas = document.createElement('canvas');
    vi.spyOn(canvas, 'getContext').mockReturnValue(null);

    expect(() => new GameRenderer(canvas, bus)).toThrow(/Canvas 2D/);
  });

  it('adapte la taille du canvas à la grille (50 px par case)', () => {
    bus.emit('GAME_STATE_UPDATE', createGameState());

    expect(recording.canvasSize).toEqual({ width: 250, height: 250 });
  });

  it('dessine le sol de chaque case puis les murs par-dessus', () => {
    bus.emit('GAME_STATE_UPDATE', createGameState());

    // 25 cases de sol + 16 murs de bordure + 1 pilier + 1 mur destructible
    expect(countCalls('drawImage')).toBe(25 + 16 + 1 + 1 + 1);
  });

  it('dessine les joueurs vivants avec leur nom, et pas les joueurs éliminés', () => {
    bus.emit(
      'GAME_STATE_UPDATE',
      createGameState({
        players: {
          p1: createPlayer({ id: 'p1', name: 'Alice' }),
          p2: createPlayer({ id: 'p2', name: 'Bob', isAlive: false }),
        },
      }),
    );

    expect(textsDrawn()).toContain('Alice');
    expect(textsDrawn()).not.toContain('Bob');
  });

  it('garde le nom d un joueur de la première rangée dans le canevas', () => {
    // Le joueur des fixtures est en (1, 1) : la rangée la plus haute accessible
    bus.emit('GAME_STATE_UPDATE', createGameState());

    const nameCall = recording.calls.find(
      (call) => call.method === 'fillText' && call.args[0] === 'Alice',
    );
    // textBaseline « bottom » : le texte occupe les 10 px au-dessus de y
    expect(nameCall?.args[2]).toBeGreaterThanOrEqual(10);
  });

  it('met en avant le joueur local identifié par WELCOME', () => {
    bus.emit('WELCOME', { playerId: 'p1' });
    bus.emit('GAME_STATE_UPDATE', createGameState());

    expect(countCalls('strokeRect')).toBe(1);
  });

  it('dessine les bombes, les explosions et les bonus', () => {
    bus.emit(
      'GAME_STATE_UPDATE',
      createGameState({
        bombs: [
          { id: 'b1', ownerId: 'p1', position: { x: 1, y: 2 }, range: 2, placedAtTick: 0, explodeAtTick: 60 },
        ],
        explosions: [{ position: { x: 1, y: 3 }, expiresAtTick: 10 }],
        powerUps: [{ id: 'pu1', position: { x: 3, y: 3 }, type: PowerUpType.EXTRA_BOMB }],
      }),
    );

    expect(textsDrawn()).toContain('💣');
    expect(countCalls('createRadialGradient')).toBe(1);
    expect(countCalls('arc')).toBe(2);
  });

  it('oriente le sprite selon le déplacement du joueur entre deux états', () => {
    bus.emit('GAME_STATE_UPDATE', createGameState());
    bus.emit(
      'GAME_STATE_UPDATE',
      createGameState({ players: { p1: createPlayer({ position: { x: 2, y: 1 } }) } }),
    );

    const playerSprites = recording.calls.filter(
      (call) => call.method === 'drawImage' && call.args.length === 9,
    );
    // Colonne source du sprite : la ligne « droite » commence à l'image 9 (17 px par image)
    expect(playerSprites.at(-1)?.args[1]).toBeGreaterThanOrEqual(9 * 17);
  });
});
