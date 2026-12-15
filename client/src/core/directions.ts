import type { ActionType, Direction } from '@bomberman/shared';

/**
 * Ordre de priorité quand plusieurs touches de direction sont enfoncées : le serveur ne
 * déplace un joueur que d'une case à la fois, il faut donc en choisir une seule.
 */
const DIRECTION_PRIORITY: readonly Direction[] = ['UP', 'DOWN', 'LEFT', 'RIGHT'];

const MOVE_ACTIONS: Record<Direction, ActionType> = {
  UP: 'MOVE_UP',
  DOWN: 'MOVE_DOWN',
  LEFT: 'MOVE_LEFT',
  RIGHT: 'MOVE_RIGHT',
};

/** Retourne la direction à appliquer parmi celles enfoncées, ou null s'il n'y en a aucune. */
export function pickDirection(activeDirections: ReadonlySet<Direction>): Direction | null {
  return DIRECTION_PRIORITY.find((direction) => activeDirections.has(direction)) ?? null;
}

/** Action du protocole correspondant à un déplacement dans une direction. */
export function toMoveAction(direction: Direction): ActionType {
  return MOVE_ACTIONS[direction];
}
