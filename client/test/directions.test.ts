import { describe, it, expect } from 'vitest';
import type { Direction } from '@bomberman/shared';
import { pickDirection, toMoveAction } from '../src/core/directions';

describe('directions - choix d une direction parmi les touches enfoncées', () => {
  it('retourne null quand aucune direction n est enfoncée', () => {
    expect(pickDirection(new Set())).toBeNull();
  });

  it.each<[Direction[], Direction]>([
    [['RIGHT'], 'RIGHT'],
    [['RIGHT', 'UP'], 'UP'],
    [['LEFT', 'DOWN'], 'DOWN'],
    [['RIGHT', 'LEFT'], 'LEFT'],
  ])('avec %j enfoncées, applique %s (priorité haut, bas, gauche, droite)', (pressed, expected) => {
    expect(pickDirection(new Set(pressed))).toBe(expected);
  });

  it('traduit chaque direction en action du protocole', () => {
    expect(toMoveAction('UP')).toBe('MOVE_UP');
    expect(toMoveAction('DOWN')).toBe('MOVE_DOWN');
    expect(toMoveAction('LEFT')).toBe('MOVE_LEFT');
    expect(toMoveAction('RIGHT')).toBe('MOVE_RIGHT');
  });
});
