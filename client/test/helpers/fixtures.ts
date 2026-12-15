import { CellType, type GameState, type PlayerState } from '@bomberman/shared';

/** Joueur valide au format du protocole, personnalisable champ par champ. */
export function createPlayer(overrides: Partial<PlayerState> = {}): PlayerState {
  return {
    id: 'p1',
    name: 'Alice',
    position: { x: 1, y: 1 },
    isAlive: true,
    maxBombs: 1,
    bombStock: 1,
    bombRange: 2,
    lives: 1,
    bombRechargeTicks: 100,
    nextBombRechargeTick: null,
    speed: 1,
    nextMoveTick: 0,
    invulnerableUntilTick: 0,
    score: 0,
    ...overrides,
  };
}

/** Petit plateau 5x5 : bordure indestructible, un mur destructible en (3, 1). */
export function createGrid(): CellType[][] {
  const W = CellType.INDESTRUCTIBLE_WALL;
  const E = CellType.EMPTY;
  const D = CellType.DESTRUCTIBLE_WALL;
  return [
    [W, W, W, W, W],
    [W, E, E, D, W],
    [W, E, W, E, W],
    [W, E, E, E, W],
    [W, W, W, W, W],
  ];
}

/** État de jeu valide au format du protocole, personnalisable champ par champ. */
export function createGameState(overrides: Partial<GameState> = {}): GameState {
  const player = createPlayer();
  return {
    tick: 0,
    status: 'IN_PROGRESS',
    grid: createGrid(),
    players: { [player.id]: player },
    bombs: [],
    explosions: [],
    powerUps: [],
    ...overrides,
  };
}
