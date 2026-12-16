import {
    BombState,
    ExplosionCell,
    PlayerState,
    CellType,
    BombExplodedPayload,
    PowerUp,
    PowerUpType,
    DEFAULT_GAME_CONFIG,
    SCORE_VALUES
} from '@bomberman/shared';
import { Map as GameMap } from '../map/Map.js';
import { applyExplosionDamage } from './PlayerDamage.js';

export class BombManager {
    private bombs: BombState[];
    private explosions: ExplosionCell[];
    private explosionDurationTicks: number;
    private powerUpCounter: number;

    constructor(explosionDurationTicks: number) {
        this.bombs = [];
        this.explosions = [];
        this.explosionDurationTicks = explosionDurationTicks;
        this.powerUpCounter = 0;
    }

    /**
     * Depose une bombe a la position du joueur si son stock le permet et si la case est libre.
     * Consomme une bombe du stock et demarre le chrono de recharge s'il ne tourne pas deja.
     * La meche est fixe (DEFAULT_GAME_CONFIG.bombCountdownTicks).
     * Retourne true si la bombe a ete posee.
     */
    public placerBombe(player: PlayerState, currentTick: number): boolean {
        if (!player.isAlive || player.bombStock <= 0 ) return false;
        

        const { x, y } = player.position;
        const dejaUneBombe = this.bombs.some(b => b.position.x === x && b.position.y === y);
        if (dejaUneBombe) return false;

        player.bombStock--;
        if (player.nextBombRechargeTick === null) {
            player.nextBombRechargeTick = currentTick + player.bombRechargeTicks;
        }

        this.bombs.push({
            id: `${player.id}-${currentTick}`,
            ownerId: player.id,
            position: { x, y },
            range: player.bombRange,
            placedAtTick: currentTick,
            explodeAtTick: currentTick + DEFAULT_GAME_CONFIG.bombCountdownTicks,
        });
        return true;
    }

    /**
     * Rend une bombe aux joueurs dont le chrono de recharge est arrive a echeance.
     * Le chrono redemarre tant que le stock n'est pas plein.
     */
    private rechargerBombes(currentTick: number, players: Map<string, PlayerState>): void {
        for (const player of players.values()) {
            if (!player.isAlive) continue;

            if (player.bombStock >= player.maxBombs) {
                player.nextBombRechargeTick = null;
                continue;
            }

            if (player.nextBombRechargeTick === null) {
                player.nextBombRechargeTick = currentTick + player.bombRechargeTicks;
                continue;
            }

            if (currentTick >= player.nextBombRechargeTick) {
                player.bombStock++;
                player.nextBombRechargeTick = player.bombStock < player.maxBombs
                    ? currentTick + player.bombRechargeTicks
                    : null;
            }
        }
    }

    /**
     * Nettoie les flammes expirees, recharge les bombes des joueurs, puis fait exploser
     * les bombes arrivees a echeance. Une explosion qui touche une autre bombe la fait
     * exploser dans le meme tick (reaction en chaine).
     * La liste powerUps est modifiee en place quand un mur detruit fait apparaitre un bonus.
     */
    public tick(
        currentTick: number,
        map: GameMap,
        players: Map<string, PlayerState>,
        powerUps: PowerUp[]
    ): { explodedBombs: BombExplodedPayload[], eliminatedPlayers: string[] } {
        this.explosions = this.explosions.filter(e => e.expiresAtTick > currentTick);

        this.rechargerBombes(currentTick, players);

        const bombsAExploser = this.bombs.filter(b => currentTick >= b.explodeAtTick);
        this.bombs = this.bombs.filter(b => currentTick < b.explodeAtTick);

        const explodedBombs: BombExplodedPayload[] = [];
        const eliminatedPlayers = new Set<string>();

        // Un for...of sur un tableau parcourt aussi les elements ajoutes pendant la boucle :
        // les bombes declenchees en chaine sont donc traitees dans le meme tick.
        for (const bomb of bombsAExploser) {
            const res = this.exploser(bomb, currentTick, map, players, powerUps);
            explodedBombs.push(res.bombPayload);
            res.eliminatedPlayers.forEach(id => eliminatedPlayers.add(id));

            for (const cell of res.bombPayload.affectedCells) {
                const index = this.bombs.findIndex(b => b.position.x === cell.x && b.position.y === cell.y);
                if (index !== -1) {
                    bombsAExploser.push(this.bombs.splice(index, 1)[0]);
                }
            }
        }

        return { explodedBombs, eliminatedPlayers: [...eliminatedPlayers] };
    }

    /**
     * Fait exploser une bombe dans les 4 directions, detruit le premier mur destructible
     * de chaque direction, retire une vie aux joueurs touches et elimine ceux a 0 vie.
     */
    private exploser(
        bomb: BombState,
        currentTick: number,
        map: GameMap,
        players: Map<string, PlayerState>,
        powerUps: PowerUp[]
    ): { bombPayload: BombExplodedPayload, eliminatedPlayers: string[] } {
        const cellsExplosion = [bomb.position];
        const eliminatedPlayers: string[] = [];
        const existingPowerUpIds = new Set(powerUps.map(p => p.id));

        const directions = [
            { x: 1, y: 0 },
            { x: -1, y: 0 },
            { x: 0, y: 1 },
            { x: 0, y: -1 },
        ];

        for (const dir of directions) {
            for (let dist = 1; dist <= bomb.range; dist++) {
                const nx = bomb.position.x + dir.x * dist;
                const ny = bomb.position.y + dir.y * dist;
                const cell = map.get(nx, ny);

                if (cell === undefined || cell === CellType.INDESTRUCTIBLE_WALL) {
                    break;
                }

                cellsExplosion.push({ x: nx, y: ny });

                if (cell === CellType.DESTRUCTIBLE_WALL) {
                    map.setCell(nx, ny, CellType.EMPTY);
                    this.tenterSpawnPowerUp(nx, ny, powerUps);
                    const owner = players.get(bomb.ownerId);
                    if (owner) {
                        owner.score = (owner.score || 0) + SCORE_VALUES.DESTROY_WALL;
                    }
                    break;
                }
            }
        }

        const expiresAtTick = currentTick + this.explosionDurationTicks;
        for (const pos of cellsExplosion) {
            this.explosions.push({ position: pos, expiresAtTick });

            // Les bonus prealablement au sol touches par le souffle de l'explosion sont detruits
            for (let i = powerUps.length - 1; i >= 0; i--) {
                const pu = powerUps[i];
                if (existingPowerUpIds.has(pu.id) && pu.position.x === pos.x && pu.position.y === pos.y) {
                    powerUps.splice(i, 1);
                }
            }

            for (const [id, player] of players) {
                if (player.isAlive && player.position.x === pos.x && player.position.y === pos.y) {
                    // Dégâts unifiés : une flamme retire au plus une vie et accorde
                    // l'invulnérabilité en cas de survie (même règle que GameEngine).
                    const result = applyExplosionDamage(
                        player,
                        currentTick,
                        DEFAULT_GAME_CONFIG.invulnerabilityDurationTicks
                    );

                    if (result === 'eliminated') {
                        eliminatedPlayers.push(id);
                        if (id !== bomb.ownerId) {
                            const killer = players.get(bomb.ownerId);
                            if (killer) {
                                killer.score = (killer.score || 0) + SCORE_VALUES.ELIMINATE_PLAYER;
                            }
                        }
                    }
                }
            }
        }

        return {
            bombPayload: {
                bombId: bomb.id,
                ownerId: bomb.ownerId,
                position: bomb.position,
                affectedCells: cellsExplosion
            },
            eliminatedPlayers
        };
    }

    /**
     * Fait apparaitre un power-up de type aleatoire avec la probabilite
     * powerUpDropPercentage (en pourcentage, donc comparee a un tirage sur 100).
     */
    private tenterSpawnPowerUp(x: number, y: number, powerUps: PowerUp[]): void {
        if (Math.random() * 100 >= DEFAULT_GAME_CONFIG.powerUpDropPercentage) return;

        const types = Object.values(PowerUpType);
        powerUps.push({
            id: `pu-${this.powerUpCounter++}`,
            position: { x, y },
            type: types[Math.floor(Math.random() * types.length)],
        });
    }

    /** Retire les bombes posees sur une case (ex : bloc de mort subite). Sans explosion. */
    public retirerBombesEn(x: number, y: number): void {
        this.bombs = this.bombs.filter(b => b.position.x !== x || b.position.y !== y);
    }

    public getBombs(): BombState[] {
        return this.bombs;
    }

    public getExplosions(): ExplosionCell[] {
        return this.explosions;
    }
}