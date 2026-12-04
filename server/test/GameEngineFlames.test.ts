import { describe, it, expect, beforeEach, afterEach } from 'vitest';
import { CellType, DEFAULT_GAME_CONFIG, LobbyPlayer, PlayerState } from '@bomberman/shared';
import { GameEngine } from '../src/engine/GameEngine.js';

const lobbyPlayers: LobbyPlayer[] = [
  { id: 'p1', name: 'Alice', isReady: true },
  { id: 'p2', name: 'Bob', isReady: true },
];

function getPlayers(engine: GameEngine): Map<string, PlayerState> {
  return (engine as unknown as { players: Map<string, PlayerState> }).players;
}

function setCell(engine: GameEngine, x: number, y: number, type: CellType): void {
  engine.obtenirEtatActuel().grid[y][x] = type;
}

/**
 * Prépare une explosion active en (1, 1) / (2, 1) / (1, 2) et éloigne les
 * deux joueurs de la zone de souffle.
 */
function explodeSpawnBomb(engine: GameEngine): number {
  setCell(engine, 2, 1, CellType.EMPTY);
  setCell(engine, 1, 2, CellType.EMPTY);

  engine.ajouterAction({ playerId: 'p1', actionType: 'PLACE_BOMB' });
  engine.tick();

  const players = getPlayers(engine);
  players.get('p1')!.position = { x: 10, y: 10 };
  players.get('p2')!.position = { x: 12, y: 10 };

  for (let i = 0; i < DEFAULT_GAME_CONFIG.bombCountdownTicks; i++) {
    engine.tick();
  }

  return engine.obtenirEtatActuel().tick;
}

describe('GameEngine - Flammes et vies', () => {
  let engine: GameEngine;

  beforeEach(() => {
    engine = new GameEngine();
    engine.initPlayers(lobbyPlayers);
    engine.stopGameLoop();
  });

  afterEach(() => {
    engine.stopGameLoop();
  });

  it('ne tue pas un joueur multi-vies qui marche sur une flamme : une seule vie consommée', () => {
    const tickAfterExplosion = explodeSpawnBomb(engine);
    expect(engine.obtenirEtatActuel().explosions.length).toBeGreaterThan(0);

    const p2 = getPlayers(engine).get('p2')!;
    p2.lives = 2;
    p2.invulnerableUntilTick = 0;
    p2.position = { x: 2, y: 1 };
    p2.nextMoveTick = 0;
    setCell(engine, 1, 1, CellType.EMPTY);

    const eliminated: string[] = [];
    engine.on('playerEliminated', ({ playerId }: { playerId: string }) =>
      eliminated.push(playerId),
    );

    engine.ajouterAction({ playerId: 'p2', actionType: 'MOVE_LEFT' });
    engine.tick();

    expect(engine.obtenirEtatActuel().tick).toBe(tickAfterExplosion + 1);
    expect(p2.isAlive).toBe(true);
    expect(p2.lives).toBe(1);
    expect(p2.invulnerableUntilTick).toBe(
      engine.obtenirEtatActuel().tick + DEFAULT_GAME_CONFIG.invulnerabilityDurationTicks,
    );
    expect(eliminated).toHaveLength(0);
  });

  it('ne consomme pas de vie supplémentaire sur la même flamme lors des ticks suivants', () => {
    explodeSpawnBomb(engine);

    const p2 = getPlayers(engine).get('p2')!;
    p2.lives = 3;
    p2.invulnerableUntilTick = 0;
    p2.position = { x: 2, y: 1 };
    p2.nextMoveTick = 0;
    setCell(engine, 1, 1, CellType.EMPTY);

    engine.ajouterAction({ playerId: 'p2', actionType: 'MOVE_LEFT' });
    engine.tick();
    expect(p2.lives).toBe(2);

    // Nouvelle tentative immédiate : bloquée par l invulnérabilité, pas par le délai
    p2.nextMoveTick = 0;
    p2.position = { x: 2, y: 1 };
    setCell(engine, 1, 1, CellType.EMPTY);
    engine.ajouterAction({ playerId: 'p2', actionType: 'MOVE_LEFT' });
    engine.tick();

    expect(p2.isAlive).toBe(true);
    expect(p2.lives).toBe(2);
  });

  it('ignore une flamme dont l expiration tombe sur le tick courant', () => {
    explodeSpawnBomb(engine);
    expect(engine.obtenirEtatActuel().explosions.length).toBeGreaterThan(0);

    const p2 = getPlayers(engine).get('p2')!;
    p2.lives = 2;
    p2.invulnerableUntilTick = 0;
    p2.position = { x: 2, y: 1 };
    p2.nextMoveTick = 0;
    setCell(engine, 1, 1, CellType.EMPTY);

    // On avance jusqu'à un tick avant l'expiration des flammes (créées au tick 61,
    // expiration au tick 71).
    while (engine.obtenirEtatActuel().tick < 70) {
      engine.tick();
      p2.nextMoveTick = 0;
    }

    engine.ajouterAction({ playerId: 'p2', actionType: 'MOVE_LEFT' });
    engine.tick();

    const state = engine.obtenirEtatActuel();
    expect(state.tick).toBe(71);
    expect(p2.position).toEqual({ x: 1, y: 1 });
    expect(p2.isAlive).toBe(true);
    expect(p2.lives).toBe(2);
    expect(state.explosions).toHaveLength(0);
  });

  it('élimine toujours un joueur à une seule vie qui marche sur une flamme', () => {
    explodeSpawnBomb(engine);

    const p2 = getPlayers(engine).get('p2')!;
    p2.lives = 1;
    p2.invulnerableUntilTick = 0;
    p2.position = { x: 2, y: 1 };
    p2.nextMoveTick = 0;
    setCell(engine, 1, 1, CellType.EMPTY);

    engine.ajouterAction({ playerId: 'p2', actionType: 'MOVE_LEFT' });
    engine.tick();

    expect(p2.isAlive).toBe(false);
    expect(p2.lives).toBe(0);
  });
});
