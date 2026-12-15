import { WebSocketServer, WebSocket, RawData } from 'ws';
import { randomUUID } from 'node:crypto';
import { ClientMessage, MAX_CLIENT_MESSAGE_BYTES, ServerMessage } from '@bomberman/shared';
import { GameEngine } from '../engine/GameEngine.js';
import { RoomManager } from './RoomManager.js';
import { ServerMetrics } from '../metrics/ServerMetrics.js';
import { parseClientMessage } from './ClientMessageParser.js';
import { TokenBucket } from './TokenBucket.js';

/** Intervalle par défaut du heartbeat : une connexion muette est fermée au bout de 2 intervalles. */
const DEFAULT_HEARTBEAT_INTERVAL_MS = 30_000;

/**
 * Messages soumis au quota par connexion : chacun peut créer ou détruire un salon
 * (et donc un moteur de jeu) ou diffuser l'état du lobby à tous ses joueurs.
 * Les ACTION sont déjà bornées par la file du moteur, et PING ne coûte qu'une réponse.
 *
 * LEAVE n'est jamais limité : un départ refusé laisserait dans le salon un joueur fantôme,
 * jamais prêt, qui empêcherait les autres de lancer la partie. Il n'a d'effet qu'une fois
 * par JOIN, lui-même limité.
 */
const RATE_LIMITED_MESSAGE_TYPES: ReadonlySet<ClientMessage['type']> = new Set([
    'JOIN',
    'READY',
    'LIST_ROOMS',
    'CREATE_ROOM'
]);

/** Quota par défaut : 10 messages de salon d'affilée, puis 2 par seconde (largement assez pour un humain). */
const DEFAULT_ROOM_MESSAGE_RATE: RateLimit = { burst: 10, perSecond: 2 };

export interface RateLimit {
    /** Nombre de messages autorisés d'affilée. */
    burst: number;
    /** Nombre de messages regagnés par seconde. */
    perSecond: number;
}

export interface SocketManagerOptions {
    /**
     * Intervalle entre deux pings de vérification, en millisecondes.
     * Une connexion qui n'a pas répondu au ping précédent est considérée comme morte et fermée.
     */
    heartbeatIntervalMs?: number;
    /** Quota des messages de salon par connexion (voir RATE_LIMITED_MESSAGE_TYPES). */
    roomMessageRate?: RateLimit;
}

/**
 * Gère l'ensemble de la couche réseau (WebSockets) du serveur.
 * Délègue la gestion des parties et des salons au RoomManager.
 *
 * Toute donnée reçue est validée par parseClientMessage avant d'atteindre une salle :
 * le serveur reste autoritaire et ne fait jamais confiance au client.
 */
export class SocketManager {
    private wss: WebSocketServer;

    /**
     * Dictionnaire liant l'UUID unique de chaque joueur à sa connexion WebSocket active.
     */
    private clients: Map<string, WebSocket> = new Map();

    /**
     * Gestionnaire des salles (multi-room).
     */
    private roomManager: RoomManager;

    /**
     * Collecteur de métriques de la couche réseau.
     */
    private readonly metrics: ServerMetrics;

    /**
     * Connexions ayant répondu au dernier ping (ou ouvertes depuis).
     * Un WeakSet n'empêche pas le ramasse-miettes de libérer une connexion fermée.
     */
    private readonly aliveConnections = new WeakSet<WebSocket>();

    /** Minuterie du heartbeat, arrêtée par close(). */
    private readonly heartbeatTimer: NodeJS.Timeout;

    /** Quota de messages de salon de chaque connexion, libéré à la déconnexion. */
    private readonly roomMessageBuckets: Map<string, TokenBucket> = new Map();
    private readonly roomMessageRate: RateLimit;

    /**
     * Initialise le serveur WebSocket et le lie au gestionnaire de salles.
     *
     * @param port - Le port sur lequel le serveur écoute (0 pour port aléatoire dans les tests).
     * @param engine - Moteur de jeu optionnel pour le salon 'default' (maintient la rétrocompatibilité).
     * @param metrics - Collecteur de métriques optionnel (un nouveau collecteur est créé par défaut).
     * @param options - Réglages réseau (heartbeat, quota de messages de salon).
     */
    constructor(
        port: number,
        engine?: GameEngine,
        metrics?: ServerMetrics,
        options: SocketManagerOptions = {}
    ) {
        this.metrics = metrics ?? new ServerMetrics();
        this.roomMessageRate = options.roomMessageRate ?? DEFAULT_ROOM_MESSAGE_RATE;
        this.roomManager = new RoomManager(this.metrics);
        // Création du salon par défaut permanent pour préserver la rétrocompatibilité totale
        this.roomManager.getOrCreateRoom('default', 'Salon Principal', engine, true);

        // maxPayload : au-delà, ws ferme la connexion avec le code 1009 (la valeur par défaut est 100 Mo)
        this.wss = new WebSocketServer({ port, maxPayload: MAX_CLIENT_MESSAGE_BYTES });

        this.wss.on('connection', (ws: WebSocket) => {
            this.handleConnection(ws);
        });

        this.heartbeatTimer = setInterval(
            () => this.checkHeartbeats(),
            options.heartbeatIntervalMs ?? DEFAULT_HEARTBEAT_INTERVAL_MS
        );
        // Le heartbeat ne doit pas empêcher le processus de s'arrêter
        this.heartbeatTimer.unref();

        console.info(`SocketManager: WebSocket server started on port ${port}`);
    }

    /**
     * Gère une nouvelle connexion WebSocket entrante.
     * Assigne un UUID au client et met en place les écouteurs de messages et de déconnexion.
     *
     * @param ws - L'instance WebSocket représentant la connexion du client.
     */
    private handleConnection(ws: WebSocket): void {
        const clientId = randomUUID();
        this.clients.set(clientId, ws);
        this.roomMessageBuckets.set(
            clientId,
            new TokenBucket(this.roomMessageRate.burst, this.roomMessageRate.perSecond)
        );
        this.aliveConnections.add(ws);
        this.metrics.clientConnected();

        // Envoi du message de bienvenue avec l'ID généré pour que le client s'identifie
        this.sendMessage(ws, {
            type: 'WELCOME',
            payload: { playerId: clientId }
        });

        ws.on('message', (data: RawData) => {
            this.handleRawMessage(clientId, ws, data);
        });

        ws.on('pong', () => {
            this.aliveConnections.add(ws);
        });

        // Sans cet écouteur, une trame invalide (UTF-8 incorrect, message trop gros...) émet une
        // erreur non gérée qui arrête tout le processus Node : un seul client ferait tomber le serveur.
        // ws ferme ensuite la connexion avec le code adapté (1007, 1009...), puis 'close' nettoie.
        ws.on('error', (error: Error) => {
            this.metrics.increment('errors');
            console.warn(`SocketManager: connexion ${clientId} fermée sur erreur réseau (${error.message})`);
        });

        // Gestion de la déconnexion du client
        ws.on('close', () => {
            this.clients.delete(clientId);
            this.roomMessageBuckets.delete(clientId);
            this.metrics.clientDisconnected();
            this.roomManager.leaveRoom(clientId);
        });
    }

    /**
     * Valide un message brut puis le traite, ou répond par un ERROR explicite.
     *
     * @param clientId - L'UUID du client expéditeur.
     * @param ws - La connexion du client.
     * @param data - Les données brutes reçues.
     */
    private handleRawMessage(clientId: string, ws: WebSocket, data: RawData): void {
        this.metrics.increment('messagesReceived');

        const result = parseClientMessage(data.toString());
        if (!result.ok) {
            this.metrics.increment('errors');
            this.sendMessage(ws, {
                type: 'ERROR',
                payload: { message: result.reason, code: result.code }
            });
            return;
        }

        if (this.isRateLimited(clientId, result.message)) {
            this.metrics.increment('errors');
            this.sendMessage(ws, {
                type: 'ERROR',
                payload: {
                    message: 'Trop de messages de salon en peu de temps, message ignoré.',
                    code: 'RATE_LIMITED'
                }
            });
            return;
        }

        this.handleClientMessage(clientId, ws, result.message);
    }

    /** Indique si le message dépasse le quota de messages de salon de cette connexion. */
    private isRateLimited(clientId: string, message: ClientMessage): boolean {
        if (!RATE_LIMITED_MESSAGE_TYPES.has(message.type)) return false;

        const bucket = this.roomMessageBuckets.get(clientId);
        return bucket !== undefined && !bucket.tryConsume();
    }

    /**
     * Ferme les connexions qui n'ont pas répondu au ping précédent, puis relance un ping.
     * Libère ainsi la place d'un joueur dont le réseau a coupé sans fermeture propre.
     */
    private checkHeartbeats(): void {
        for (const ws of this.clients.values()) {
            if (!this.aliveConnections.has(ws)) {
                ws.terminate();
                continue;
            }

            this.aliveConnections.delete(ws);
            ws.ping();
        }
    }

    /**
     * Traite un message validé en déléguant à la Room appropriée.
     *
     * @param clientId - L'UUID du client expéditeur.
     * @param ws - La connexion du client.
     * @param message - Le message validé reçu du client.
     */
    private handleClientMessage(clientId: string, ws: WebSocket, message: ClientMessage): void {
        switch (message.type) {
            case 'JOIN': {
                const result = this.roomManager.joinRoom(
                    clientId,
                    ws,
                    message.payload.name,
                    message.payload.roomId
                );

                if (!result.success) {
                    this.sendMessage(ws, {
                        type: 'ERROR',
                        payload: {
                            message: result.reason ?? 'Impossible de rejoindre la salle.',
                            code: result.code ?? 'JOIN_REFUSED'
                        }
                    });
                }
                break;
            }

            case 'LEAVE': {
                // Un joueur qui quitte en pleine partie est éliminé par Room.removePlayer
                this.roomManager.leaveRoom(clientId);
                break;
            }

            case 'READY': {
                const room = this.roomManager.getRoomByClientId(clientId);
                room?.setPlayerReady(clientId, message.payload?.isReady ?? true);
                break;
            }

            case 'ACTION': {
                // Une action hors salle est ignorée : elle ne doit jamais atteindre une partie tierce
                const room = this.roomManager.getRoomByClientId(clientId);
                room?.handleAction(clientId, message.payload.actionType);
                break;
            }

            case 'PING': {
                this.sendMessage(ws, {
                    type: 'PONG',
                    payload: { timestamp: message.payload?.timestamp ?? Date.now() }
                });
                break;
            }

            case 'LIST_ROOMS': {
                this.sendMessage(ws, {
                    type: 'ROOM_LIST',
                    payload: { rooms: this.roomManager.listRooms() }
                });
                break;
            }

            case 'CREATE_ROOM': {
                if (!this.roomManager.hasCapacityForNewRoom()) {
                    this.sendMessage(ws, {
                        type: 'ERROR',
                        payload: {
                            message: 'Nombre maximal de salons atteint, réessaie plus tard.',
                            code: 'ROOM_LIMIT_REACHED'
                        }
                    });
                    break;
                }

                const createdRoom = this.roomManager.createRoom({ name: message.payload?.name });
                this.sendMessage(ws, {
                    type: 'ROOM_CREATED',
                    payload: { roomId: createdRoom.id, name: createdRoom.name }
                });
                break;
            }
        }
    }

    /**
     * Retourne l'instance de RoomManager pour les besoins avancés ou les tests.
     */
    public getRoomManager(): RoomManager {
        return this.roomManager;
    }

    /**
     * Attend que le serveur WebSocket soit prêt et en écoute.
     */
    public waitUntilReady(): Promise<void> {
        return new Promise((resolve) => {
            if (this.wss.address()) {
                resolve();
            } else {
                this.wss.once('listening', () => {
                    resolve();
                });
            }
        });
    }

    /**
     * Retourne le port sur lequel écoute le serveur WebSocket.
     */
    public getPort(): number {
        const address = this.wss.address();
        if (address && typeof address === 'object') {
            return address.port;
        }
        return 0;
    }

    /**
     * Ferme le serveur WebSocket, détruit toutes les salles et termine toutes les connexions.
     */
    public close(): Promise<void> {
        clearInterval(this.heartbeatTimer);
        return new Promise((resolve) => {
            for (const ws of this.clients.values()) {
                ws.terminate();
            }
            this.clients.clear();
            this.roomMessageBuckets.clear();
            this.roomManager.destroyAll();
            this.wss.close(() => {
                resolve();
            });
        });
    }

    /**
     * Méthode utilitaire pour envoyer un message à un client précis.
     *
     * @param ws - La connexion WebSocket destinataire.
     * @param message - Le message typé à transmettre.
     */
    public sendMessage(ws: WebSocket, message: ServerMessage): void {
        if (ws.readyState === WebSocket.OPEN) {
            ws.send(JSON.stringify(message));
            this.metrics.increment('messagesSent');
        }
    }

    /**
     * Méthode utilitaire pour diffuser un message à tous les clients connectés.
     *
     * @param message - Le message typé à diffuser.
     */
    public broadcast(message: ServerMessage): void {
        const data = JSON.stringify(message);
        for (const ws of this.clients.values()) {
            if (ws.readyState === WebSocket.OPEN) {
                ws.send(data);
                this.metrics.increment('messagesSent');
            }
        }
    }
}
