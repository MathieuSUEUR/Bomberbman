import {
  CellType,
  DEFAULT_GAME_CONFIG,
  getSpawnPositions,
  isSafeCornerCell,
  type BombState,
  type Direction,
  type ExplosionCell,
  type GameState,
  type PlayerState,
  type Position,
} from '@bomberman/shared';
import { eventBus, type EventBus } from '../core/EventBus';
import type { ClientEvents, UserAction } from '../core/events';
import { pickDirection } from '../core/directions';

/** Identifiant du joueur en mode Entraînement (aucun serveur ne lui en attribue). */
export const TRAINING_PLAYER_ID = 'training-player';

const TICK_INTERVAL_MS = 1000 / DEFAULT_GAME_CONFIG.tickRate;

const DIRECTION_VECTORS: Record<Direction, Position> = {
  UP: { x: 0, y: -1 },
  DOWN: { x: 0, y: 1 },
  LEFT: { x: -1, y: 0 },
  RIGHT: { x: 1, y: 0 },
};

/**
 * Serveur simulé pour le mode Entraînement, utilisable sans réseau.
 *
 * Il écoute les mêmes intentions (USER_ACTION) que la couche réseau et publie le même
 * GAME_STATE_UPDATE au format GameState du protocole : la vue ne sait pas si elle affiche
 * une vraie partie ou l'entraînement. Règles volontairement réduites : déplacements, bombes,
 * destruction des murs ; le joueur est invulnérable et la partie ne se termine pas seule.
 */
export class MockServer {
  private state: GameState | null = null;
  private timer: ReturnType<typeof setInterval> | null = null;
  private readonly activeDirections = new Set<Direction>();
  private bombSequence = 0;

  constructor(private readonly bus: EventBus<ClientEvents> = eventBus) {
    this.bus.on('START_TRAINING', () => this.start());
    this.bus.on('STOP_TRAINING', () => this.stop());
    this.bus.on('USER_ACTION', (action) => this.handleUserAction(action));
  }

  /** Indique si une partie d'entraînement est en cours. */
  public isRunning(): boolean {
    return this.timer !== null;
  }

  /** Lance (ou relance) une partie d'entraînement et publie son état initial. */
  public start(): void {
    this.stop();
    this.state = createInitialState();
    this.timer = setInterval(() => this.tick(), TICK_INTERVAL_MS);
    this.publish(this.state);
  }

  /** Arrête la partie d'entraînement en cours. */
  public stop(): void {
    if (this.timer) {
      clearInterval(this.timer);
      this.timer = null;
    }
    this.state = null;
    this.activeDirections.clear();
  }

  private handleUserAction(action: UserAction): void {
    if (!this.state) return;

    switch (action.type) {
      case 'MOVE_START':
        this.activeDirections.add(action.direction);
        break;
      case 'MOVE_END':
        this.activeDirections.delete(action.direction);
        break;
      case 'PLACE_BOMB':
        this.placeBomb(this.state);
        break;
    }
  }

  /** Avance la simulation d'un tick puis publie le nouvel état. */
  private tick(): void {
    const state = this.state;
    if (!state) return;

    state.tick += 1;
    this.movePlayer(state);
    this.explodeDueBombs(state);
    state.explosions = state.explosions.filter((explosion) => explosion.expiresAtTick > state.tick);

    this.publish(state);
  }

  /** Publie une copie : un écouteur qui garde l'état ne le verra pas changer au tick suivant. */
  private publish(state: GameState): void {
    this.bus.emit('GAME_STATE_UPDATE', structuredClone(state));
  }

  private movePlayer(state: GameState): void {
    const player = state.players[TRAINING_PLAYER_ID];
    const direction = pickDirection(this.activeDirections);
    if (!player || !direction || state.tick < player.nextMoveTick) return;

    const vector = DIRECTION_VECTORS[direction];
    const target = { x: player.position.x + vector.x, y: player.position.y + vector.y };
    if (!isWalkable(state, target)) return;

    player.position = target;
    player.nextMoveTick = state.tick + DEFAULT_GAME_CONFIG.moveDelayTicks;
  }

  private placeBomb(state: GameState): void {
    const player = state.players[TRAINING_PLAYER_ID];
    if (!player || player.bombStock <= 0 || hasBombAt(state, player.position)) return;

    player.bombStock -= 1;
    this.bombSequence += 1;
    state.bombs.push({
      id: `training-bomb-${this.bombSequence}`,
      ownerId: player.id,
      position: { ...player.position },
      range: player.bombRange,
      placedAtTick: state.tick,
      explodeAtTick: state.tick + DEFAULT_GAME_CONFIG.bombCountdownTicks,
    });
  }

  private explodeDueBombs(state: GameState): void {
    const dueBombs = state.bombs.filter((bomb) => bomb.explodeAtTick <= state.tick);
    if (dueBombs.length === 0) return;

    state.bombs = state.bombs.filter((bomb) => bomb.explodeAtTick > state.tick);
    for (const bomb of dueBombs) {
      this.explodeBomb(state, bomb);
    }
  }

  private explodeBomb(state: GameState, bomb: BombState): void {
    const expiresAtTick = state.tick + DEFAULT_GAME_CONFIG.explosionDurationTicks;
    const flames: ExplosionCell[] = [{ position: bomb.position, expiresAtTick }];

    for (const vector of Object.values(DIRECTION_VECTORS)) {
      for (let distance = 1; distance <= bomb.range; distance++) {
        const x = bomb.position.x + vector.x * distance;
        const y = bomb.position.y + vector.y * distance;
        const cell = state.grid[y]?.[x];

        if (cell === undefined || cell === CellType.INDESTRUCTIBLE_WALL) break;

        flames.push({ position: { x, y }, expiresAtTick });
        if (cell === CellType.DESTRUCTIBLE_WALL) {
          state.grid[y][x] = CellType.EMPTY;
          break;
        }
      }
    }

    state.explosions.push(...flames);

    const owner = state.players[bomb.ownerId];
    if (owner) owner.bombStock = Math.min(owner.maxBombs, owner.bombStock + 1);
  }
}

/** Plateau d'entraînement déterministe : bordures et piliers fixes, murs destructibles en damier. */
function createGrid(): CellType[][] {
  const { gridWidth: width, gridHeight: height } = DEFAULT_GAME_CONFIG;

  return Array.from({ length: height }, (_, y) =>
    Array.from({ length: width }, (_, x) => {
      const isBorder = x === 0 || y === 0 || x === width - 1 || y === height - 1;
      const isPillar = x % 2 === 0 && y % 2 === 0;
      if (isBorder || isPillar) return CellType.INDESTRUCTIBLE_WALL;

      const isDestructible = (x + y) % 3 === 0 && !isSafeCornerCell(x, y, width, height);
      return isDestructible ? CellType.DESTRUCTIBLE_WALL : CellType.EMPTY;
    }),
  );
}

function createTrainingPlayer(): PlayerState {
  return {
    id: TRAINING_PLAYER_ID,
    name: 'Entraînement',
    position: { ...getSpawnPositions()[0] },
    isAlive: true,
    maxBombs: 1,
    bombStock: 1,
    bombRange: 2,
    lives: DEFAULT_GAME_CONFIG.startingLives,
    bombRechargeTicks: DEFAULT_GAME_CONFIG.bombRechargeTicks,
    nextBombRechargeTick: null,
    speed: 1,
    nextMoveTick: 0,
    invulnerableUntilTick: 0,
    score: 0,
  };
}

function createInitialState(): GameState {
  return {
    tick: 0,
    status: 'IN_PROGRESS',
    grid: createGrid(),
    players: { [TRAINING_PLAYER_ID]: createTrainingPlayer() },
    bombs: [],
    explosions: [],
    powerUps: [],
  };
}

function hasBombAt(state: GameState, position: Position): boolean {
  return state.bombs.some((bomb) => bomb.position.x === position.x && bomb.position.y === position.y);
}

function isWalkable(state: GameState, position: Position): boolean {
  return state.grid[position.y]?.[position.x] === CellType.EMPTY && !hasBombAt(state, position);
}
