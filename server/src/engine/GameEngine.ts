import { EventEmitter } from 'node:events';
import {
    PlayerState,
    PlayerAction,
    GameState,
    GameStatus,
    LobbyPlayer,
    PowerUp,
    DEFAULT_GAME_CONFIG,
    getSpawnPositions,
    CellType,
    Direction,
    Position,
    GameOverPayload,
    PlayerScoreSummary,
    SCORE_VALUES
} from '@bomberman/shared';

import { Map as GameMap } from '../map/Map.js';
import { generateMap } from '../map/MapGenerator.js';
import { BombManager } from '../rules/BombManager.js';
import { PowerUpManager } from '../rules/PowerUpManager.js';
import { applyExplosionDamage } from '../rules/PlayerDamage.js';

/**
 * Nombre maximal d'actions en attente dans la file globale.
 * Protège la mémoire si aucun tick n'est traité (partie terminée, boucle arrêtée).
 */
const MAX_PENDING_ACTIONS = 256;

/**
 * Nombre maximal d'actions en attente pour un même joueur entre deux ticks.
 * Un client ne peut donc pas saturer la file à lui seul.
 */
const MAX_PENDING_ACTIONS_PER_PLAYER = 8;

export class GameEngine extends EventEmitter {
    private tickCount: number;
    private status: GameStatus;
    private map: GameMap;
    private players: Map<string, PlayerState>;
    private bombManager: BombManager;
    private powerUpManager: PowerUpManager;
    // Ne jamais reassigner : BombManager et PowerUpManager modifient ce tableau en place
    private powerUps: PowerUp[];
    private actionFile: PlayerAction[];
    private gameLoopInterval: NodeJS.Timeout | null = null;

    private suddenDeathIndex: number = 0;
    private suddenDeathPositions: Position[] = [];

    constructor() {
        super();
        this.tickCount = 0;
        this.status = 'WAITING';
        this.map = generateMap();
        this.bombManager = new BombManager(DEFAULT_GAME_CONFIG.explosionDurationTicks);
        this.powerUpManager = new PowerUpManager();
        this.powerUps = [];
        this.players = new Map();
        this.actionFile = [];
        this.suddenDeathIndex = 0;
        this.suddenDeathPositions = this.generateSpiralPositions(DEFAULT_GAME_CONFIG.gridWidth, DEFAULT_GAME_CONFIG.gridHeight);
    }

    /**
     * Génère les positions pour le mode Sudden Death (en spirale vers le centre de la carte)
     */
    private generateSpiralPositions(width: number, height: number): Position[] {
        const positions: Position[] = [];
        let left = 1, right = width - 2, top = 1, bottom = height - 2;

        while (left <= right && top <= bottom) {
            for (let i = left; i <= right; i++) positions.push({ x: i, y: top });
            top++;
            for (let i = top; i <= bottom; i++) positions.push({ x: right, y: i });
            right--;
            if (top <= bottom) {
                for (let i = right; i >= left; i--) positions.push({ x: i, y: bottom });
                bottom--;
            }
            if (left <= right) {
                for (let i = bottom; i >= top; i--) positions.push({ x: left, y: i });
                left++;
            }
        }
        return positions;
    }

    /**
     * Ajoute une action de joueur a la file de traitement.
     * La file est bornée globalement et par joueur pour éviter toute saturation
     * mémoire (notamment quand la boucle de jeu est arrêtée).
     *
     * @returns true si l'action a été acceptée, false si la file est pleine
     */
    public ajouterAction(action: PlayerAction): boolean {
        if (this.actionFile.length >= MAX_PENDING_ACTIONS) return false;

        let pendingForPlayer = 0;
        for (const pending of this.actionFile) {
            if (pending.playerId === action.playerId) {
                pendingForPlayer++;
                if (pendingForPlayer >= MAX_PENDING_ACTIONS_PER_PLAYER) return false;
            }
        }

        this.actionFile.push(action);
        return true;
    }

    /**
     * Fait avancer le jeu d'un tick : actions, ramassage des power-ups,
     * bombes et explosions. Retourne l'etat du jeu.
     */
    public tick(): GameState {
        this.tickCount++;

        this.processActions();

        // Le ramassage passe avant les explosions : un bonus ne peut pas etre ramasse
        // sur une case ou le joueur vient de mourir
        const pickups = this.powerUpManager.collect(this.players, this.powerUps);
        pickups.forEach(pickup => {
            const player = this.players.get(pickup.playerId);
            if (player) {
                player.score = (player.score || 0) + SCORE_VALUES.PICKUP_POWERUP;
            }
            this.emit('powerUpCollected', pickup);
        });

        const tickResult = this.bombManager.tick(this.tickCount, this.map, this.players, this.powerUps);

        tickResult.explodedBombs.forEach(bombPayload => {
            this.emit('bombExploded', bombPayload);
        });

        tickResult.eliminatedPlayers.forEach(playerId => {
            this.emit('playerEliminated', { playerId });
        });

        // Gestion de la Mort Subite (Sudden Death)
        if (this.tickCount > DEFAULT_GAME_CONFIG.gameDurationTicks) {
            const overTime = this.tickCount - DEFAULT_GAME_CONFIG.gameDurationTicks;

            if (overTime % DEFAULT_GAME_CONFIG.suddenDeathDropIntervalTicks === 0) {
                if (this.suddenDeathIndex < this.suddenDeathPositions.length) {
                    const pos = this.suddenDeathPositions[this.suddenDeathIndex++];
                    this.map.setCell(pos.x, pos.y, CellType.INDESTRUCTIBLE_WALL);

                    // Le bloc ecrase tout ce qui est sur la case : bombe et bonus disparaissent
                    this.bombManager.retirerBombesEn(pos.x, pos.y);
                    for (let i = this.powerUps.length - 1; i >= 0; i--) {
                        if (this.powerUps[i].position.x === pos.x && this.powerUps[i].position.y === pos.y) {
                            this.powerUps.splice(i, 1);
                        }
                    }

                    // Éliminer tout joueur écrasé par le bloc
                    this.players.forEach(p => {
                        if (p.isAlive && p.position.x === pos.x && p.position.y === pos.y) {
                            p.isAlive = false;
                            this.emit('playerEliminated', { playerId: p.id });
                        }
                    });
                }
            }
        }

        // si le jeu est terminé, on arrête la boucle de jeu et on émet un événement de fin de partie
        if (this.checkGameOver()) {
            this.status = 'FINISHED';
            this.stopGameLoop();

            const livingPlayers = Array.from(this.players.values()).filter(p => p.isAlive);
            const winner = livingPlayers.length === 1 ? livingPlayers[0] : null;

            const gameOverPayload: GameOverPayload = {
                winnerId: winner ? winner.id : null,
                winnerName: winner ? winner.name : null,
                scores: this.buildLeaderboard(winner ? winner.id : null)
            };

            this.emit('gameOver', gameOverPayload);
        }

        return this.obtenirEtatActuel();
    }

    /** Cree les joueurs du lobby a leurs positions de depart et lance la boucle de jeu. */
    public initPlayers(lobbyPlayers: LobbyPlayer[]): void {
        this.players.clear();
        const startPositions = getSpawnPositions();

        lobbyPlayers.forEach((player, index) => {
            // Le modulo evite un depassement si le lobby a plus de joueurs que de positions
            const pos = startPositions[index % startPositions.length];
            this.players.set(player.id, {
                id: player.id,
                name: player.name,
                position: pos,
                isAlive: true,
                maxBombs: 1,
                bombStock: 1,
                bombRange: 2,
                speed: 1,
                nextMoveTick: 0,
                lives: DEFAULT_GAME_CONFIG.startingLives,
                invulnerableUntilTick: 0,
                bombRechargeTicks: DEFAULT_GAME_CONFIG.bombRechargeTicks,
                nextBombRechargeTick: null,
                color: `player-${index + 1}`,
                score: 0
            });
        });
        this.status = 'IN_PROGRESS';
        this.startGameLoop();
    }

    /** Demarre la boucle de jeu (intervalle = 1000 / tickRate ms). */
    public startGameLoop(): void {
        if (this.gameLoopInterval) return;

        const tickIntervalMs = 1000 / DEFAULT_GAME_CONFIG.tickRate;

        this.gameLoopInterval = setInterval(() => {
            if (this.status === 'IN_PROGRESS') {
                const state = this.tick();
                this.emit('tick', state);
            }
        }, tickIntervalMs);

        console.info(`GameEngine: boucle de jeu demarree (${DEFAULT_GAME_CONFIG.tickRate} ticks/s)`);
    }

    /** Arrete la boucle de jeu. */
    public stopGameLoop(): void {
        if (this.gameLoopInterval) {
            clearInterval(this.gameLoopInterval);
            this.gameLoopInterval = null;
            console.info('GameEngine: boucle de jeu arretee');
        }
    }

    /**
     * Réinitialise complètement le moteur de jeu pour une nouvelle partie :
     * arrête la boucle active, régénère une carte neuve, vide les bombes,
     * explosions, bonus, joueurs et actions, et remet le statut à 'WAITING'.
     */
    public reset(): void {
        this.stopGameLoop();
        this.tickCount = 0;
        this.status = 'WAITING';
        this.map = generateMap();
        this.bombManager = new BombManager(DEFAULT_GAME_CONFIG.explosionDurationTicks);
        this.powerUpManager = new PowerUpManager();
        this.powerUps.length = 0;
        this.players.clear();
        this.actionFile = [];
        this.suddenDeathIndex = 0;
        this.suddenDeathPositions = this.generateSpiralPositions(DEFAULT_GAME_CONFIG.gridWidth, DEFAULT_GAME_CONFIG.gridHeight);
    }

    /**
     * Gère la déconnexion d'un joueur en cours de partie.
     * Le joueur est marqué comme éliminé et la fin de partie est vérifiée.
     */
    public deconnecterJoueur(playerId: string): void {
        const player = this.players.get(playerId);
        if (!player) return;

        if (player.isAlive) {
            player.isAlive = false;
            player.lives = 0;
            this.emit('playerEliminated', { playerId });
        }

        if (this.status === 'IN_PROGRESS' && this.checkGameOver()) {
            this.status = 'FINISHED';
            this.stopGameLoop();

            const livingPlayers = Array.from(this.players.values()).filter(p => p.isAlive);
            const winner = livingPlayers.length === 1 ? livingPlayers[0] : null;

            const gameOverPayload: GameOverPayload = {
                winnerId: winner ? winner.id : null,
                winnerName: winner ? winner.name : null,
                scores: this.buildLeaderboard(winner ? winner.id : null)
            };

            this.emit('gameOver', gameOverPayload);
        }
    }

    /** Retourne l'etat complet du jeu, joueurs convertis en objet serialisable. */
    public obtenirEtatActuel(): GameState {
        const playersPourClient: Record<string, PlayerState> = {};
        this.players.forEach((etat, id) => {
            playersPourClient[id] = etat;
        });

        return {
            tick: this.tickCount,
            status: this.status,
            grid: this.map.getGrid(),
            players: playersPourClient,
            bombs: this.bombManager.getBombs(),
            explosions: this.bombManager.getExplosions(),
            powerUps: this.powerUps
        };
    }

    /** Traite et vide la file d'actions des joueurs. */
    private processActions(): void {

        // On vérifie que le jeu est bien en cours
        if (this.status !== 'IN_PROGRESS') {
            this.actionFile = [];
            return;
        }

        // On traite les actions en attente
        while (this.actionFile.length > 0) {
            const action = this.actionFile.shift();
            if (!action) continue;

            const player = this.players.get(action.playerId);
            if (!player || !player.isAlive) continue;

            switch (action.actionType) {
                case 'MOVE_UP':
                    this.handlePlayerMove(player, 'UP');
                    break;
                case 'MOVE_DOWN':
                    this.handlePlayerMove(player, 'DOWN');
                    break;
                case 'MOVE_LEFT':
                    this.handlePlayerMove(player, 'LEFT');
                    break;
                case 'MOVE_RIGHT':
                    this.handlePlayerMove(player, 'RIGHT');
                    break;
                case 'PLACE_BOMB':
                    this.playerPlaceBomb(player);
                    break;
                default:
                    break;
            }
        }
    }

    /**
     * Délai (en ticks) à respecter entre deux déplacements d'un joueur.
     * Diminue de 1 tick par point de speed au-dessus de 1, avec un plancher minimal.
     * @param player L'état du joueur
     */
    private getMoveDelayTicks(player: PlayerState): number {
        const delay = DEFAULT_GAME_CONFIG.moveDelayTicks - (player.speed - 1);
        return Math.max(DEFAULT_GAME_CONFIG.minMoveDelayTicks, delay);
    }

    /**
     * Gère la tentative de déplacement d'un joueur dans une direction donnée.
     * La demande est ignorée si le délai depuis le dernier déplacement n'est pas écoulé.
     * @param player L'état du joueur
     * @param direction La direction demandée
     */
    private handlePlayerMove(player: PlayerState, direction: Direction): void {
        if (this.tickCount < player.nextMoveTick) return;

        // Le délai ne démarre que si le déplacement a réellement eu lieu
        if (this.movePlayerTo(player, direction)) {
            player.nextMoveTick = this.tickCount + this.getMoveDelayTicks(player);
        }
    }

    /**
     * Vérifie si un joueur peut se déplacer vers une case donnée
     * @param targetX La coordonnée X de la case cible
     * @param targetY La coordonnée Y de la case cible
     * @param player Le joueur qui se déplace (ignoré dans la détection d'occupation)
     * @returns boolean True si le joueur peut se déplacer, false sinon
     */
    private canMoveTo(targetX: number, targetY: number, player: PlayerState): boolean {

        // si la case est un mur ou une bordure, on ne peut pas se déplacer
        if (this.map.get(targetX, targetY) !== CellType.EMPTY) return false;

        // si la case est déjà occupée par une bombe, on ne peut pas se déplacer
        const hasBomb = this.bombManager.getBombs().some(
            b => b.position.x === targetX && b.position.y === targetY
        );
        if (hasBomb) return false;

        // Deux joueurs vivants ne peuvent jamais partager la même case
        if (this.isPlayerAt(targetX, targetY, player.id)) return false;

        return true;
    }

    /**
     * Indique si un joueur vivant (autre que `ignorePlayerId`) occupe une case.
     */
    private isPlayerAt(x: number, y: number, ignorePlayerId: string): boolean {
        for (const other of this.players.values()) {
            if (
                other.id !== ignorePlayerId &&
                other.isAlive &&
                other.position.x === x &&
                other.position.y === y
            ) {
                return true;
            }
        }
        return false;
    }

    /**
     * Déplace un joueur d'une case dans la direction donnée
     * @param player L'état du joueur
     * @param direction La direction du mouvement
     * @returns boolean True si le joueur s'est déplacé, false sinon
     */
    private movePlayerTo(player: PlayerState, direction: Direction): boolean {
    if (!player.isAlive) return false;

    let moved = false;

    for (let i = 0; i < player.speed; i++) {
        const newPos = { x: player.position.x, y: player.position.y };

        switch (direction) {
            case 'UP':
                newPos.y -= 1;
                break;
            case 'DOWN':
                newPos.y += 1;
                break;
            case 'LEFT':
                newPos.x -= 1;
                break;
            case 'RIGHT':
                newPos.x += 1;
                break;
            default:
                return moved;
        }

        if (!this.canMoveTo(newPos.x, newPos.y, player)) break;

        player.position = newPos;
        moved = true;

        this.checkPlayerExplosionCollision(player);

        if (!player.isAlive) break;
    }

    return moved;
}

    /**
     * Vérifie si un joueur se trouve sur une déflagration active et lui applique
     * les mêmes dégâts qu'une explosion classique.
     *
     * Une flamme ne tue donc jamais "directement" : elle retire au plus une vie
     * par joueur et par flamme. L'invulnérabilité accordée en cas de survie
     * empêche de perdre plusieurs vies sur la même flamme. Les flammes dont
     * l'expiration tombe sur le tick courant sont ignorées.
     *
     * @param player Le joueur à vérifier
     */
    private checkPlayerExplosionCollision(player: PlayerState): void {
        const isInExplosion = this.bombManager.getExplosions().some(
            exp =>
                exp.expiresAtTick > this.tickCount &&
                exp.position.x === player.position.x &&
                exp.position.y === player.position.y
        );

        if (!isInExplosion) return;

        const result = applyExplosionDamage(
            player,
            this.tickCount,
            DEFAULT_GAME_CONFIG.invulnerabilityDurationTicks
        );

        if (result === 'eliminated') {
            this.emit('playerEliminated', { playerId: player.id });
        }
    }

    /**
     * Place une bombe à la position du joueur.
     * BombManager vérifie le stock, la case libre et que le joueur est vivant,
     * puis consomme une bombe et lance le chrono de recharge.
     * @param player L'état du joueur
     */
    private playerPlaceBomb(player: PlayerState): void {
        this.bombManager.placerBombe(player, this.tickCount);
    }

    /**
     * Construit le tableau des scores ordonné pour la fin de partie.
     * Le vainqueur éventuel est classé 1er, puis les autres joueurs par score décroissant.
     * @param winnerId L'identifiant du gagnant ou null en cas de match nul
     */
    private buildLeaderboard(winnerId: string | null): PlayerScoreSummary[] {
        const playersList = Array.from(this.players.values()).map(p => ({
            id: p.id,
            name: p.name,
            score: p.score ?? 0,
            isAlive: p.isAlive
        }));

        playersList.sort((a, b) => {
            if (winnerId) {
                if (a.id === winnerId) return -1;
                if (b.id === winnerId) return 1;
            }
            if (a.isAlive !== b.isAlive) {
                return a.isAlive ? -1 : 1;
            }
            return b.score - a.score;
        });

        return playersList.map((p, index) => ({
            ...p,
            rank: index + 1
        }));
    }

    /**
     * Vérifie si le jeu est terminé 
     * @returns boolean True si le jeu est terminé, false sinon
     */
    private checkGameOver(): boolean {
        if (this.status !== 'IN_PROGRESS' || this.players.size < 2) {
            return false;
        }
        const livingPlayers = Array.from(this.players.values()).filter(p => p.isAlive);
        return livingPlayers.length <= 1;
    }
}