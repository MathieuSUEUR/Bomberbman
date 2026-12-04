import { describe, it, expect, beforeEach, afterEach, vi } from 'vitest';
import { LobbyPlayer } from '@bomberman/shared';
import { GameEngine } from '../src/engine/GameEngine.js';

const lobbyPlayers: LobbyPlayer[] = [
  { id: 'p1', name: 'Alice', isReady: true },
  { id: 'p2', name: 'Bob', isReady: true },
];

describe('GameEngine - boucle de jeu (non-régression)', () => {
  let engine: GameEngine;

  beforeEach(() => {
    vi.useFakeTimers();
    engine = new GameEngine();
  });

  afterEach(() => {
    engine.stopGameLoop();
    vi.useRealTimers();
  });

  it('avance de 20 ticks par seconde', () => {
    engine.initPlayers(lobbyPlayers);

    vi.advanceTimersByTime(1000);

    expect(engine.obtenirEtatActuel().tick).toBe(20);
  });

  it('startGameLoop est idempotent : aucun tick en double', () => {
    engine.initPlayers(lobbyPlayers);
    engine.startGameLoop();
    engine.startGameLoop();

    vi.advanceTimersByTime(1000);

    expect(engine.obtenirEtatActuel().tick).toBe(20);
  });

  it('ne tick plus après stopGameLoop', () => {
    engine.initPlayers(lobbyPlayers);
    vi.advanceTimersByTime(100);

    expect(engine.obtenirEtatActuel().tick).toBe(2);

    engine.stopGameLoop();
    vi.advanceTimersByTime(1000);

    expect(engine.obtenirEtatActuel().tick).toBe(2);
  });

  it('ne tick pas tant que la partie n est pas IN_PROGRESS', () => {
    engine.startGameLoop();

    vi.advanceTimersByTime(1000);

    expect(engine.obtenirEtatActuel().tick).toBe(0);
    expect(engine.obtenirEtatActuel().status).toBe('WAITING');
  });
});
