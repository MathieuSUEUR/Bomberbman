import { describe, it, expect, beforeEach, afterEach } from 'vitest';
import { CellType, LobbyPlayer, PlayerState } from '@bomberman/shared';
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

describe('GameEngine - Chevauchement des joueurs', () => {
  let engine: GameEngine;

  beforeEach(() => {
    engine = new GameEngine();
    engine.initPlayers(lobbyPlayers);
    engine.stopGameLoop();
    getPlayers(engine).get('p2')!.position = { x: 2, y: 1 };
    setCell(engine, 2, 1, CellType.EMPTY);
    setCell(engine, 1, 1, CellType.EMPTY);
  });

  afterEach(() => {
    engine.stopGameLoop();
  });

  it('empêche un joueur de marcher sur la case d un joueur vivant', () => {
    const p1 = getPlayers(engine).get('p1')!;
    const p2 = getPlayers(engine).get('p2')!;

    engine.ajouterAction({ playerId: 'p1', actionType: 'MOVE_RIGHT' });
    engine.tick();

    expect(p1.position).toEqual({ x: 1, y: 1 });
    expect(p2.position).toEqual({ x: 2, y: 1 });
  });

  it('empêche deux joueurs de permuter leurs cases dans le même tick', () => {
    const p1 = getPlayers(engine).get('p1')!;
    const p2 = getPlayers(engine).get('p2')!;

    engine.ajouterAction({ playerId: 'p1', actionType: 'MOVE_RIGHT' });
    engine.ajouterAction({ playerId: 'p2', actionType: 'MOVE_LEFT' });
    engine.tick();

    expect(p1.position).toEqual({ x: 1, y: 1 });
    expect(p2.position).toEqual({ x: 2, y: 1 });
  });

  it('autorise le passage dès que le joueur occupant a libéré la case', () => {
    const p1 = getPlayers(engine).get('p1')!;
    const p2 = getPlayers(engine).get('p2')!;
    setCell(engine, 3, 1, CellType.EMPTY);

    // p2 agit en premier : il avance, puis p1 peut prendre sa case
    engine.ajouterAction({ playerId: 'p2', actionType: 'MOVE_RIGHT' });
    engine.ajouterAction({ playerId: 'p1', actionType: 'MOVE_RIGHT' });
    engine.tick();

    expect(p2.position).toEqual({ x: 3, y: 1 });
    expect(p1.position).toEqual({ x: 2, y: 1 });
  });

  it('ne bloque pas la case d un joueur éliminé', () => {
    const p1 = getPlayers(engine).get('p1')!;
    const p2 = getPlayers(engine).get('p2')!;
    p2.isAlive = false;

    engine.ajouterAction({ playerId: 'p1', actionType: 'MOVE_RIGHT' });
    engine.tick();

    expect(p1.position).toEqual({ x: 2, y: 1 });
  });

  it('bloque chaque pas d un déplacement multi-cases qui traverse un joueur', () => {
    const p1 = getPlayers(engine).get('p1')!;
    const p2 = getPlayers(engine).get('p2')!;
    p1.speed = 3;
    p2.position = { x: 3, y: 1 };
    setCell(engine, 2, 1, CellType.EMPTY);
    setCell(engine, 3, 1, CellType.EMPTY);
    setCell(engine, 4, 1, CellType.EMPTY);

    engine.ajouterAction({ playerId: 'p1', actionType: 'MOVE_RIGHT' });
    engine.tick();

    // p1 avance jusqu'à la case (2,1) puis est bloqué par p2 en (3,1)
    expect(p1.position).toEqual({ x: 2, y: 1 });
    expect(p2.position).toEqual({ x: 3, y: 1 });
  });
});
