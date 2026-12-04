import { describe, it, expect } from 'vitest';
import { DEFAULT_GAME_CONFIG, PlayerState, PowerUp, PowerUpType } from '@bomberman/shared';
import { PowerUpManager } from '../src/rules/PowerUpManager.js';

function makePlayer(
  id: string,
  x: number,
  y: number,
  overrides: Partial<PlayerState> = {},
): PlayerState {
  return {
    id,
    name: id,
    position: { x, y },
    isAlive: true,
    maxBombs: 1,
    bombStock: 1,
    bombRange: 2,
    lives: 1,
    bombRechargeTicks: DEFAULT_GAME_CONFIG.bombRechargeTicks,
    nextBombRechargeTick: null,
    speed: 1,
    nextMoveTick: 0,
    invulnerableUntilTick: 0,
    score: 0,
    ...overrides,
  };
}

function makePowerUp(id: string, x: number, y: number, type: PowerUpType): PowerUp {
  return { id, position: { x, y }, type };
}

describe('PowerUpManager', () => {
  it('ne ramasse rien quand aucun joueur n est sur la case', () => {
    const manager = new PowerUpManager();
    const players = new Map([['p1', makePlayer('p1', 1, 1)]]);
    const powerUps = [makePowerUp('pu-1', 5, 5, PowerUpType.EXTRA_BOMB)];

    expect(manager.collect(players, powerUps)).toEqual([]);
    expect(powerUps).toHaveLength(1);
  });

  it('ignore un joueur mort', () => {
    const manager = new PowerUpManager();
    const players = new Map([['p1', makePlayer('p1', 5, 5, { isAlive: false })]]);
    const powerUps = [makePowerUp('pu-1', 5, 5, PowerUpType.EXTRA_BOMB)];

    expect(manager.collect(players, powerUps)).toEqual([]);
    expect(powerUps).toHaveLength(1);
  });

  it('applique EXTRA_BOMB au stock et au maximum', () => {
    const manager = new PowerUpManager();
    const player = makePlayer('p1', 5, 5);
    const powerUp = makePowerUp('pu-1', 5, 5, PowerUpType.EXTRA_BOMB);
    const powerUps = [powerUp];

    const pickups = manager.collect(new Map([['p1', player]]), powerUps);

    expect(pickups).toEqual([{ playerId: 'p1', powerUp }]);
    expect(player.maxBombs).toBe(2);
    expect(player.bombStock).toBe(2);
    expect(powerUps).toHaveLength(0);
  });

  it('applique EXTRA_RANGE', () => {
    const manager = new PowerUpManager();
    const player = makePlayer('p1', 5, 5);
    const powerUps = [makePowerUp('pu-1', 5, 5, PowerUpType.EXTRA_RANGE)];

    manager.collect(new Map([['p1', player]]), powerUps);

    expect(player.bombRange).toBe(3);
  });

  it('applique SPEED_UP', () => {
    const manager = new PowerUpManager();
    const player = makePlayer('p1', 5, 5);
    const powerUps = [makePowerUp('pu-1', 5, 5, PowerUpType.SPEED_UP)];

    manager.collect(new Map([['p1', player]]), powerUps);

    expect(player.speed).toBe(2);
  });

  it('applique EXTRA_LIFE', () => {
    const manager = new PowerUpManager();
    const player = makePlayer('p1', 5, 5, { lives: 1 });
    const powerUps = [makePowerUp('pu-1', 5, 5, PowerUpType.EXTRA_LIFE)];

    manager.collect(new Map([['p1', player]]), powerUps);

    expect(player.lives).toBe(2);
  });

  it('réduit le délai de recharge sans descendre sous le plancher', () => {
    const manager = new PowerUpManager();
    const player = makePlayer('p1', 5, 5, { bombRechargeTicks: 35 });
    const powerUps = [
      makePowerUp('pu-1', 5, 5, PowerUpType.REDUCED_BOMB_DELAY),
      makePowerUp('pu-2', 5, 5, PowerUpType.REDUCED_BOMB_DELAY),
      makePowerUp('pu-3', 5, 5, PowerUpType.REDUCED_BOMB_DELAY),
    ];

    manager.collect(new Map([['p1', player]]), powerUps);

    expect(player.bombRechargeTicks).toBe(20);
    expect(powerUps).toHaveLength(0);
  });

  it('ne fait ramasser le bonus qu à un seul joueur quand deux sont sur la case', () => {
    const manager = new PowerUpManager();
    const p1 = makePlayer('p1', 5, 5);
    const p2 = makePlayer('p2', 5, 5);
    const powerUps = [makePowerUp('pu-1', 5, 5, PowerUpType.SPEED_UP)];
    const players = new Map([
      ['p1', p1],
      ['p2', p2],
    ]);

    const pickups = manager.collect(players, powerUps);

    expect(pickups).toHaveLength(1);
    expect(pickups[0].playerId).toBe('p1');
    expect(p1.speed).toBe(2);
    expect(p2.speed).toBe(1);
    expect(powerUps).toHaveLength(0);
  });

  it('ramasse plusieurs bonus sur la même case en un seul passage', () => {
    const manager = new PowerUpManager();
    const player = makePlayer('p1', 5, 5);
    const powerUps = [
      makePowerUp('pu-1', 5, 5, PowerUpType.SPEED_UP),
      makePowerUp('pu-2', 5, 5, PowerUpType.EXTRA_RANGE),
      makePowerUp('pu-3', 9, 9, PowerUpType.EXTRA_BOMB),
    ];

    const pickups = manager.collect(new Map([['p1', player]]), powerUps);

    expect(pickups).toHaveLength(2);
    expect(player.speed).toBe(2);
    expect(player.bombRange).toBe(3);
    expect(powerUps).toHaveLength(1);
    expect(powerUps[0].id).toBe('pu-3');
  });
});
