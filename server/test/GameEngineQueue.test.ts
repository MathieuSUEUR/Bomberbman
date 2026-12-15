import { describe, it, expect, beforeEach, afterEach } from 'vitest';
import { LobbyPlayer } from '@bomberman/shared';
import { GameEngine } from '../src/engine/GameEngine.js';

const lobbyPlayers: LobbyPlayer[] = [
  { id: 'p1', name: 'Alice', isReady: true },
  { id: 'p2', name: 'Bob', isReady: true },
];

function pendingActions(engine: GameEngine): number {
  return (engine as unknown as { actionFile: unknown[] }).actionFile.length;
}

describe('GameEngine - file d actions bornée', () => {
  let engine: GameEngine;

  beforeEach(() => {
    engine = new GameEngine();
    engine.initPlayers(lobbyPlayers);
    engine.stopGameLoop();
  });

  afterEach(() => {
    engine.stopGameLoop();
  });

  it('accepte les actions sous la limite et refuse au-delà', () => {
    for (let i = 0; i < 8; i++) {
      expect(engine.ajouterAction({ playerId: 'p1', actionType: 'MOVE_UP' })).toBe(true);
    }

    expect(engine.ajouterAction({ playerId: 'p1', actionType: 'MOVE_DOWN' })).toBe(false);
    expect(pendingActions(engine)).toBe(8);
  });

  it('applique la limite par joueur, pas globalement', () => {
    for (let i = 0; i < 8; i++) {
      engine.ajouterAction({ playerId: 'p1', actionType: 'MOVE_UP' });
    }

    expect(engine.ajouterAction({ playerId: 'p2', actionType: 'MOVE_DOWN' })).toBe(true);
    expect(pendingActions(engine)).toBe(9);
  });

  it('libère la place après le traitement du tick', () => {
    for (let i = 0; i < 8; i++) {
      engine.ajouterAction({ playerId: 'p1', actionType: 'MOVE_UP' });
    }

    engine.tick();

    expect(pendingActions(engine)).toBe(0);
    expect(engine.ajouterAction({ playerId: 'p1', actionType: 'MOVE_DOWN' })).toBe(true);
  });

  it('reste bornée même quand la partie est terminée (aucun tick de traitement)', () => {
    (engine as unknown as { status: string }).status = 'FINISHED';

    for (let i = 0; i < 100; i++) {
      engine.ajouterAction({ playerId: 'p1', actionType: 'MOVE_UP' });
    }

    expect(pendingActions(engine)).toBe(8);
  });
});
