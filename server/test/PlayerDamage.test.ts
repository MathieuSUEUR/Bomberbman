import { describe, it, expect } from 'vitest';
import { DEFAULT_GAME_CONFIG, PlayerState } from '@bomberman/shared';
import { applyExplosionDamage } from '../src/rules/PlayerDamage.js';

function makePlayer(overrides: Partial<PlayerState> = {}): PlayerState {
  return {
    id: 'p1',
    name: 'Alice',
    position: { x: 1, y: 1 },
    isAlive: true,
    maxBombs: 1,
    bombStock: 1,
    bombRange: 2,
    lives: 3,
    bombRechargeTicks: DEFAULT_GAME_CONFIG.bombRechargeTicks,
    nextBombRechargeTick: null,
    speed: 1,
    nextMoveTick: 0,
    invulnerableUntilTick: 0,
    score: 0,
    ...overrides,
  };
}

describe('PlayerDamage - dégâts d explosion unifiés', () => {
  it('ignore un joueur déjà éliminé', () => {
    const player = makePlayer({ isAlive: false, lives: 0 });

    expect(applyExplosionDamage(player, 10, 100)).toBe('ignored');
    expect(player.lives).toBe(0);
  });

  it('ignore un joueur encore invulnérable', () => {
    const player = makePlayer({ lives: 2, invulnerableUntilTick: 50 });

    expect(applyExplosionDamage(player, 49, 100)).toBe('ignored');
    expect(player.lives).toBe(2);
    expect(player.invulnerableUntilTick).toBe(50);
  });

  it('retire une seule vie et accorde l invulnérabilité quand le joueur survit', () => {
    const player = makePlayer({ lives: 3 });

    expect(applyExplosionDamage(player, 10, 100)).toBe('damaged');
    expect(player.lives).toBe(2);
    expect(player.isAlive).toBe(true);
    expect(player.invulnerableUntilTick).toBe(110);
  });

  it('ne retire qu une vie sur la même flamme grâce à l invulnérabilité', () => {
    const player = makePlayer({ lives: 3 });

    expect(applyExplosionDamage(player, 10, 100)).toBe('damaged');
    // Même tick, puis ticks suivants de la même flamme : aucun dégât supplémentaire
    expect(applyExplosionDamage(player, 10, 100)).toBe('ignored');
    expect(applyExplosionDamage(player, 11, 100)).toBe('ignored');
    expect(applyExplosionDamage(player, 109, 100)).toBe('ignored');
    expect(player.lives).toBe(2);
  });

  it('redevient vulnérable une fois l invulnérabilité écoulée', () => {
    const player = makePlayer({ lives: 3 });

    applyExplosionDamage(player, 10, 100);
    expect(applyExplosionDamage(player, 110, 100)).toBe('damaged');
    expect(player.lives).toBe(1);
    expect(player.invulnerableUntilTick).toBe(210);
  });

  it('élimine le joueur à zéro vie et borne les vies à zéro', () => {
    const player = makePlayer({ lives: 1 });

    expect(applyExplosionDamage(player, 10, 100)).toBe('eliminated');
    expect(player.lives).toBe(0);
    expect(player.isAlive).toBe(false);
  });
});
