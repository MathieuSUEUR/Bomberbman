import { describe, it, expect, beforeEach, afterEach, vi } from 'vitest';
import { CellType, DEFAULT_GAME_CONFIG, type GameState } from '@bomberman/shared';
import { EventBus } from '../src/core/EventBus';
import type { ClientEvents } from '../src/core/events';
import { MockServer, TRAINING_PLAYER_ID } from '../src/mock/MockServer';

const TICK_MS = 1000 / DEFAULT_GAME_CONFIG.tickRate;

describe('MockServer - serveur simulé du mode Entraînement', () => {
  let bus: EventBus<ClientEvents>;
  let mock: MockServer;
  let latest: GameState | null;

  /** Fait avancer la simulation de n ticks. */
  function advanceTicks(count: number): void {
    vi.advanceTimersByTime(TICK_MS * count);
  }

  function trainingPlayer() {
    const player = latest?.players[TRAINING_PLAYER_ID];
    if (!player) throw new Error('Joueur d entraînement absent de l état');
    return player;
  }

  beforeEach(() => {
    vi.useFakeTimers();
    bus = new EventBus<ClientEvents>();
    latest = null;
    bus.on('GAME_STATE_UPDATE', (state) => {
      latest = state;
    });
    mock = new MockServer(bus);
  });

  afterEach(() => {
    mock.stop();
    vi.useRealTimers();
  });

  it('publie un état initial au format GameState du protocole', () => {
    bus.emit('START_TRAINING');

    expect(mock.isRunning()).toBe(true);
    expect(latest).toMatchObject({ tick: 0, status: 'IN_PROGRESS', bombs: [], explosions: [] });
    expect(latest?.grid).toHaveLength(DEFAULT_GAME_CONFIG.gridHeight);
    expect(latest?.grid[0]).toHaveLength(DEFAULT_GAME_CONFIG.gridWidth);
    expect(trainingPlayer().position).toEqual({ x: 1, y: 1 });
  });

  it('entoure le plateau de murs indestructibles et laisse le coin de départ libre', () => {
    bus.emit('START_TRAINING');
    const grid = latest?.grid ?? [];

    expect(grid[0].every((cell) => cell === CellType.INDESTRUCTIBLE_WALL)).toBe(true);
    expect(grid[1][1]).toBe(CellType.EMPTY);
    expect(grid[1][2]).toBe(CellType.EMPTY);
    expect(grid[2][1]).toBe(CellType.EMPTY);
    expect(grid.flat()).toContain(CellType.DESTRUCTIBLE_WALL);
  });

  it('fait avancer le temps et déplace le joueur d une case au rythme du serveur', () => {
    bus.emit('START_TRAINING');
    bus.emit('USER_ACTION', { type: 'MOVE_START', direction: 'RIGHT' });

    advanceTicks(1);
    expect(latest?.tick).toBe(1);
    expect(trainingPlayer().position).toEqual({ x: 2, y: 1 });

    // Pas de nouveau déplacement avant la fin du délai entre deux pas
    advanceTicks(DEFAULT_GAME_CONFIG.moveDelayTicks - 1);
    expect(trainingPlayer().position).toEqual({ x: 2, y: 1 });

    advanceTicks(1);
    expect(trainingPlayer().position).toEqual({ x: 3, y: 1 });
  });

  it('bloque le joueur contre les murs et s arrête au relâchement de la touche', () => {
    bus.emit('START_TRAINING');
    bus.emit('USER_ACTION', { type: 'MOVE_START', direction: 'UP' });
    advanceTicks(10);
    expect(trainingPlayer().position).toEqual({ x: 1, y: 1 });

    bus.emit('USER_ACTION', { type: 'MOVE_END', direction: 'UP' });
    bus.emit('USER_ACTION', { type: 'MOVE_START', direction: 'DOWN' });
    advanceTicks(1);
    bus.emit('USER_ACTION', { type: 'MOVE_END', direction: 'DOWN' });
    advanceTicks(20);

    expect(trainingPlayer().position).toEqual({ x: 1, y: 2 });
  });

  it('pose une bombe qui explose, détruit les murs destructibles et rend la bombe au joueur', () => {
    bus.emit('START_TRAINING');
    bus.emit('USER_ACTION', { type: 'MOVE_START', direction: 'RIGHT' });
    advanceTicks(1 + DEFAULT_GAME_CONFIG.moveDelayTicks);
    bus.emit('USER_ACTION', { type: 'MOVE_END', direction: 'RIGHT' });
    // Le joueur est en (3, 1) : le mur destructible en (5, 1) est dans le souffle (portée 2)
    expect(trainingPlayer().position).toEqual({ x: 3, y: 1 });
    expect(latest?.grid[1][5]).toBe(CellType.DESTRUCTIBLE_WALL);

    bus.emit('USER_ACTION', { type: 'PLACE_BOMB' });
    bus.emit('USER_ACTION', { type: 'PLACE_BOMB' });
    advanceTicks(1);
    expect(latest?.bombs).toHaveLength(1);
    expect(trainingPlayer().bombStock).toBe(0);

    advanceTicks(DEFAULT_GAME_CONFIG.bombCountdownTicks);
    expect(latest?.bombs).toHaveLength(0);
    expect(latest?.explosions.length).toBeGreaterThan(1);
    expect(latest?.grid[1][5]).toBe(CellType.EMPTY);
    expect(trainingPlayer().bombStock).toBe(1);

    advanceTicks(DEFAULT_GAME_CONFIG.explosionDurationTicks);
    expect(latest?.explosions).toHaveLength(0);
  });

  it('ne laisse pas le joueur traverser une bombe', () => {
    bus.emit('START_TRAINING');
    bus.emit('USER_ACTION', { type: 'MOVE_START', direction: 'RIGHT' });
    advanceTicks(1);
    bus.emit('USER_ACTION', { type: 'MOVE_END', direction: 'RIGHT' });
    bus.emit('USER_ACTION', { type: 'PLACE_BOMB' });
    bus.emit('USER_ACTION', { type: 'MOVE_START', direction: 'LEFT' });
    advanceTicks(DEFAULT_GAME_CONFIG.moveDelayTicks);
    bus.emit('USER_ACTION', { type: 'MOVE_END', direction: 'LEFT' });
    bus.emit('USER_ACTION', { type: 'MOVE_START', direction: 'RIGHT' });
    advanceTicks(DEFAULT_GAME_CONFIG.moveDelayTicks);

    expect(trainingPlayer().position).toEqual({ x: 1, y: 1 });
  });

  it('publie une copie de l état : une vue qui le garde ne le voit pas changer', () => {
    bus.emit('START_TRAINING');
    const initial = latest;
    bus.emit('USER_ACTION', { type: 'MOVE_START', direction: 'RIGHT' });
    advanceTicks(1);

    expect(initial?.tick).toBe(0);
    expect(initial?.players[TRAINING_PLAYER_ID].position).toEqual({ x: 1, y: 1 });
  });

  it('s arrête sur STOP_TRAINING et ignore alors les actions', () => {
    bus.emit('START_TRAINING');
    bus.emit('STOP_TRAINING');
    const updates = vi.fn();
    bus.on('GAME_STATE_UPDATE', updates);

    bus.emit('USER_ACTION', { type: 'PLACE_BOMB' });
    advanceTicks(10);

    expect(mock.isRunning()).toBe(false);
    expect(updates).not.toHaveBeenCalled();
  });

  it('repart d un plateau neuf quand l entraînement est relancé', () => {
    bus.emit('START_TRAINING');
    bus.emit('USER_ACTION', { type: 'MOVE_START', direction: 'RIGHT' });
    advanceTicks(5);

    bus.emit('START_TRAINING');

    expect(latest?.tick).toBe(0);
    expect(trainingPlayer().position).toEqual({ x: 1, y: 1 });
  });
});
