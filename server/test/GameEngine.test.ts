import { describe, it, expect, beforeEach } from 'vitest';
import {
  DEFAULT_GAME_CONFIG,
  getSafeCornerCells,
  getSpawnPositions,
  isSafeCornerCell,
  CellType,
  PowerUpType,
} from '@bomberman/shared';
import { GameEngine } from '../src/engine/GameEngine.js';

describe('GameEngine - Tests unitaires primitifs', () => {
  let engine: GameEngine;

  beforeEach(() => {
    engine = new GameEngine();
  });

  it('devrait initialiser le moteur avec un statut WAITING et un tick à 0', () => {
    const etat = engine.obtenirEtatActuel();
    expect(etat.tick).toBe(0);
    expect(etat.status).toBe('WAITING');
    expect(etat.players).toEqual({});
    expect(etat.bombs).toEqual([]);
    expect(etat.explosions).toEqual([]);
  });

  it('devrait incrémenter le tick lors de l appel à tick()', () => {
    const etat = engine.tick();
    expect(etat.tick).toBe(1);
  });

  it('devrait accepter l ajout d actions dans la file', () => {
    expect(() => {
      engine.ajouterAction({
        playerId: 'p1',
        actionType: 'MOVE_UP',
      });
    }).not.toThrow();
  });

  it('devrait exposer les règles de plateau dans le package partagé', () => {
    expect(getSpawnPositions()).toEqual([
      { x: 1, y: 1 },
      { x: DEFAULT_GAME_CONFIG.gridWidth - 2, y: 1 },
      { x: 1, y: DEFAULT_GAME_CONFIG.gridHeight - 2 },
      { x: DEFAULT_GAME_CONFIG.gridWidth - 2, y: DEFAULT_GAME_CONFIG.gridHeight - 2 },
    ]);

    expect(getSafeCornerCells()).toContainEqual({ x: 1, y: 1 });
    expect(getSafeCornerCells()).toContainEqual({ x: DEFAULT_GAME_CONFIG.gridWidth - 2, y: 1 });
    expect(
      isSafeCornerCell(2, 1, DEFAULT_GAME_CONFIG.gridWidth, DEFAULT_GAME_CONFIG.gridHeight),
    ).toBe(true);
    expect(
      isSafeCornerCell(3, 3, DEFAULT_GAME_CONFIG.gridWidth, DEFAULT_GAME_CONFIG.gridHeight),
    ).toBe(false);
  });

  it('devrait initialiser les joueurs sur des spawn calculés depuis la configuration partagée', () => {
    const lobbyPlayers = [
      { id: 'p1', name: 'Alice', isReady: true },
      { id: 'p2', name: 'Bob', isReady: true },
      { id: 'p3', name: 'Charlie', isReady: true },
      { id: 'p4', name: 'Diana', isReady: true },
    ];

    engine.initPlayers(lobbyPlayers);

    expect(
      Object.values(engine.obtenirEtatActuel().players).map((player) => player.position),
    ).toEqual([
      { x: 1, y: 1 },
      { x: DEFAULT_GAME_CONFIG.gridWidth - 2, y: 1 },
      { x: 1, y: DEFAULT_GAME_CONFIG.gridHeight - 2 },
      { x: DEFAULT_GAME_CONFIG.gridWidth - 2, y: DEFAULT_GAME_CONFIG.gridHeight - 2 },
    ]);
  });
});

describe('GameEngine - Mort Subite (Sudden Death)', () => {
  let engine: GameEngine;

  beforeEach(() => {
    engine = new GameEngine();
    // Le joueur 1 va spawn en (1, 1) grâce à getSpawnPositions()
    engine.initPlayers([{ id: 'p1', name: 'Alice', isReady: true }]);
  });

  it('ne devrait générer aucun bloc avant la fin du temps réglementaire', () => {
    for (let i = 0; i < DEFAULT_GAME_CONFIG.gameDurationTicks; i++) {
      engine.tick();
    }

    const etat = engine.obtenirEtatActuel();
    // La case (1, 1) ne doit pas être un mur indestructible
    expect(etat.grid[1][1]).not.toBe(CellType.INDESTRUCTIBLE_WALL);
  });

  it('devrait générer exactement n blocs en spirale selon le temps dépassé', () => {
    const ticksAvantSD = DEFAULT_GAME_CONFIG.gameDurationTicks;
    const intervalle = DEFAULT_GAME_CONFIG.suddenDeathDropIntervalTicks;

    // On vise le dépôt de 3 blocs
    const ticksVises = ticksAvantSD + intervalle * 3;

    for (let i = 0; i < ticksVises; i++) {
      engine.tick();
    }

    const etat = engine.obtenirEtatActuel();

    // Attention, dans map.getGrid(), l'accès est grid[y][x]
    // La spirale part du haut, de gauche à droite : (1,1), (2,1), (3,1)
    expect(etat.grid[1][1]).toBe(CellType.INDESTRUCTIBLE_WALL);
    expect(etat.grid[1][2]).toBe(CellType.INDESTRUCTIBLE_WALL);
    expect(etat.grid[1][3]).toBe(CellType.INDESTRUCTIBLE_WALL);

    // Le 4ème bloc (4,1) ne doit pas encore y être
    expect(etat.grid[1][4]).not.toBe(CellType.INDESTRUCTIBLE_WALL);
  });

  it('devrait éliminer un joueur se trouvant sur la case d un bloc qui tombe', () => {
    const ticksAvantSD = DEFAULT_GAME_CONFIG.gameDurationTicks;
    const intervalle = DEFAULT_GAME_CONFIG.suddenDeathDropIntervalTicks;

    // On fait avancer jusqu'à la chute du premier bloc (qui tombe en 1,1)
    const ticksPour1Bloc = ticksAvantSD + intervalle;

    for (let i = 0; i < ticksPour1Bloc; i++) {
      engine.tick();
    }

    const etat = engine.obtenirEtatActuel();
    // Le joueur n'a pas bougé de (1,1), il doit être mort
    expect(etat.players['p1'].isAlive).toBe(false);
  });
});

describe('GameEngine - Mort Subite : objets sur la case', () => {
  it('retire la bombe et le power-up de la case où tombe un bloc, sans toucher aux autres cases', () => {
    const engine = new GameEngine();
    engine.initPlayers([
      { id: 'p1', name: 'Alice', isReady: true },
      { id: 'p2', name: 'Bob', isReady: true },
    ]);
    engine.stopGameLoop();
    const internals = engine as unknown as {
      tickCount: number;
      bombManager: { getBombs(): unknown[] };
      powerUps: { id: string; position: { x: number; y: number }; type: PowerUpType }[];
    };
    // p1 quitte (1, 1), sinon il ramasserait le bonus avant la chute du bloc
    engine.obtenirEtatActuel().players['p1'].position = { x: 3, y: 1 };
    // Le premier bloc de la spirale tombe en (1, 1) : on y met une bombe et un bonus
    internals.bombManager.getBombs().push({
      id: 'b-test',
      ownerId: 'p2',
      position: { x: 1, y: 1 },
      range: 1,
      placedAtTick: 0,
      explodeAtTick: 1_000_000,
    });
    internals.powerUps.push(
      { id: 'pu-test', position: { x: 1, y: 1 }, type: PowerUpType.EXTRA_RANGE },
      { id: 'pu-meme-colonne', position: { x: 1, y: 5 }, type: PowerUpType.EXTRA_RANGE },
      { id: 'pu-ailleurs', position: { x: 5, y: 5 }, type: PowerUpType.EXTRA_RANGE },
    );
    internals.tickCount = DEFAULT_GAME_CONFIG.gameDurationTicks;
    internals.tickCount += DEFAULT_GAME_CONFIG.suddenDeathDropIntervalTicks - 1;

    engine.tick();

    const etat = engine.obtenirEtatActuel();
    expect(etat.grid[1][1]).toBe(CellType.INDESTRUCTIBLE_WALL);
    expect(etat.bombs).toHaveLength(0);
    expect(etat.powerUps.map(p => p.id)).toEqual(['pu-meme-colonne', 'pu-ailleurs']);
  });
});

describe('GameEngine - Fin de partie (Game Over)', () => {
  let engine: GameEngine;

  beforeEach(() => {
    engine = new GameEngine();
    engine.initPlayers([
      { id: 'p1', name: 'Alice', isReady: true },
      { id: 'p2', name: 'Bob', isReady: true },
    ]);
  });

  it('devrait émettre gameOver avec le gagnant, passer à FINISHED et stopper la boucle quand il reste 1 survivant', () => {
    // eslint-disable-next-line @typescript-eslint/no-explicit-any
    let receivedPayload: any = null;
    engine.on('gameOver', (payload) => {
      receivedPayload = payload;
    });

    // Élimination de Bob (p2)
    // eslint-disable-next-line @typescript-eslint/no-explicit-any
    const internalPlayers = (engine as any).players as Map<string, any>;
    internalPlayers.get('p2').isAlive = false;

    const state = engine.tick();

    expect(state.status).toBe('FINISHED');
    expect(receivedPayload).toEqual(
      expect.objectContaining({
        winnerId: 'p1',
        winnerName: 'Alice',
      }),
    );
  });

  it('devrait émettre gameOver avec winnerId null en cas de match nul (0 survivant)', () => {
    // eslint-disable-next-line @typescript-eslint/no-explicit-any
    let receivedPayload: any = null;
    engine.on('gameOver', (payload) => {
      receivedPayload = payload;
    });

    // Élimination simultanée des deux joueurs
    // eslint-disable-next-line @typescript-eslint/no-explicit-any
    const internalPlayers = (engine as any).players as Map<string, any>;
    internalPlayers.get('p1').isAlive = false;
    internalPlayers.get('p2').isAlive = false;

    const state = engine.tick();

    expect(state.status).toBe('FINISHED');
    expect(receivedPayload).toEqual(
      expect.objectContaining({
        winnerId: null,
        winnerName: null,
      }),
    );
  });
  it('devrait inclure le tableau des scores ordonné (leaderboard) dans le payload gameOver', () => {
    const engine = new GameEngine();
    engine.initPlayers([
      { id: 'p1', name: 'Alice', isReady: true },
      { id: 'p2', name: 'Bob', isReady: true },
      { id: 'p3', name: 'Charlie', isReady: true },
    ]);

    // Attribuer des scores
    // eslint-disable-next-line @typescript-eslint/no-explicit-any
    const internalPlayers = (engine as any).players as Map<string, any>;
    internalPlayers.get('p1').score = 300;
    internalPlayers.get('p2').score = 500;
    internalPlayers.get('p3').score = 100;

    // Éliminer p2 et p3 pour que p1 gagne (malgré un score inférieur à p2)
    internalPlayers.get('p2').isAlive = false;
    internalPlayers.get('p3').isAlive = false;

    // eslint-disable-next-line @typescript-eslint/no-explicit-any
    let receivedPayload: any = null;
    engine.on('gameOver', (payload) => {
      receivedPayload = payload;
    });

    engine.tick();

    expect(receivedPayload.winnerId).toBe('p1');
    expect(receivedPayload.scores).toHaveLength(3);
    expect(receivedPayload.scores[0]).toEqual({
      id: 'p1',
      name: 'Alice',
      score: 300,
      isAlive: true,
      rank: 1,
    });
    // Bob a plus de points que Charlie, donc 2e
    expect(receivedPayload.scores[1]).toEqual({
      id: 'p2',
      name: 'Bob',
      score: 500,
      isAlive: false,
      rank: 2,
    });
    expect(receivedPayload.scores[2]).toEqual({
      id: 'p3',
      name: 'Charlie',
      score: 100,
      isAlive: false,
      rank: 3,
    });
  });
});

describe('GameEngine - Système de Scores', () => {
  it('devrait initialiser les joueurs avec un score de 0', () => {
    const engine = new GameEngine();
    engine.initPlayers([
      { id: 'p1', name: 'Alice', isReady: true },
      { id: 'p2', name: 'Bob', isReady: true },
    ]);

    const state = engine.obtenirEtatActuel();
    expect(state.players['p1'].score).toBe(0);
    expect(state.players['p2'].score).toBe(0);
  });

  it('devrait attribuer des points (PICKUP_POWERUP) lorsqu un joueur ramasse un bonus', () => {
    const engine = new GameEngine();
    engine.initPlayers([
      { id: 'p1', name: 'Alice', isReady: true },
      { id: 'p2', name: 'Bob', isReady: true },
    ]);

    // Positionner p1 en (2, 1) et y déposer un power-up
    // eslint-disable-next-line @typescript-eslint/no-explicit-any
    const p1 = (engine as any).players.get('p1');
    p1.position = { x: 2, y: 1 };
    // eslint-disable-next-line @typescript-eslint/no-explicit-any
    (engine as any).powerUps.push({
      id: 'pu-1',
      type: 'EXTRA_BOMB',
      position: { x: 2, y: 1 },
    });

    engine.tick();

    expect(p1.score).toBe(200); // SCORE_VALUES.PICKUP_POWERUP
  });
});

describe('GameEngine - Réinitialisation (reset)', () => {
  it('devrait réinitialiser complètement l état du moteur pour une nouvelle partie', () => {
    const engine = new GameEngine();
    engine.initPlayers([
      { id: 'p1', name: 'Alice', isReady: true },
      { id: 'p2', name: 'Bob', isReady: true },
    ]);

    // Faire avancer les ticks
    engine.tick();
    engine.tick();

    // Poser une bombe
    engine.ajouterAction({ playerId: 'p1', actionType: 'PLACE_BOMB' });
    engine.tick();

    expect(engine.obtenirEtatActuel().tick).toBeGreaterThan(0);
    expect(engine.obtenirEtatActuel().status).toBe('IN_PROGRESS');

    // Réinitialisation
    engine.reset();

    const etat = engine.obtenirEtatActuel();
    expect(etat.tick).toBe(0);
    expect(etat.status).toBe('WAITING');
    expect(Object.keys(etat.players)).toHaveLength(0);
    expect(etat.bombs).toHaveLength(0);
    expect(etat.explosions).toHaveLength(0);
    expect(etat.powerUps).toHaveLength(0);
    // eslint-disable-next-line @typescript-eslint/no-explicit-any
    expect((engine as any).gameLoopInterval).toBeNull();
  });
});

describe('GameEngine - Déconnexion d un joueur', () => {
  it('devrait éliminer le joueur déconnecté et déclencher gameOver si un seul joueur survit', () => {
    const engine = new GameEngine();
    engine.initPlayers([
      { id: 'p1', name: 'Alice', isReady: true },
      { id: 'p2', name: 'Bob', isReady: true },
    ]);

    // eslint-disable-next-line @typescript-eslint/no-explicit-any
    let eliminatedPayload: any = null;
    // eslint-disable-next-line @typescript-eslint/no-explicit-any
    let gameOverPayload: any = null;

    engine.on('playerEliminated', (payload) => {
      eliminatedPayload = payload;
    });
    engine.on('gameOver', (payload) => {
      gameOverPayload = payload;
    });

    // Bob se déconnecte pendant la partie
    engine.deconnecterJoueur('p2');

    expect(eliminatedPayload).toEqual({ playerId: 'p2' });
    expect(gameOverPayload).toEqual(
      expect.objectContaining({
        winnerId: 'p1',
        winnerName: 'Alice',
      }),
    );
    expect(engine.obtenirEtatActuel().status).toBe('FINISHED');
    expect(engine.obtenirEtatActuel().players['p2'].isAlive).toBe(false);
  });

  it('ne devrait rien faire si l identifiant du joueur déconnecté n existe pas', () => {
    const engine = new GameEngine();
    engine.initPlayers([
      { id: 'p1', name: 'Alice', isReady: true },
      { id: 'p2', name: 'Bob', isReady: true },
    ]);

    let emitted = false;
    engine.on('playerEliminated', () => {
      emitted = true;
    });

    engine.deconnecterJoueur('inconnu');
    expect(emitted).toBe(false);
    expect(engine.obtenirEtatActuel().status).toBe('IN_PROGRESS');
  });
});
