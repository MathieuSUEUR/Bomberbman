import type { ActionType, ClientMessage, Direction, ServerMessage } from '@bomberman/shared';
import { DEFAULT_GAME_CONFIG } from '@bomberman/shared';
import { eventBus, type EventBus } from '../core/EventBus';
import type { ClientEvents, UserAction } from '../core/events';
import { pickDirection, toMoveAction } from '../core/directions';
import { parseServerMessage } from './serverMessage';

/** Délai maximal pour établir une connexion avant d'essayer l'URL suivante. */
const CONNECT_TIMEOUT_MS = 1500;

/** Intervalle d'envoi des déplacements : un par tick du serveur (20 ticks/s, soit 50 ms). */
const MOVE_SEND_INTERVAL_MS = 1000 / DEFAULT_GAME_CONFIG.tickRate;

/**
 * Messages propres à un salon. Reçus hors salon, ils étaient déjà en route au moment du LEAVE
 * (un GAME_START diffusé juste avant le départ, par exemple) : ils sont périmés et ignorés.
 */
const ROOM_MESSAGE_TYPES: ReadonlySet<ServerMessage['type']> = new Set([
  'LOBBY_STATE',
  'GAME_START',
  'GAME_STATE',
  'BOMB_EXPLODED',
  'PLAYER_ELIMINATED',
  'GAME_OVER',
]);

/**
 * Gère la connexion WebSocket avec le serveur de jeu.
 * Traduit les événements internes (eventBus) en messages réseau,
 * et les messages réseau en événements internes.
 *
 * Plusieurs URL peuvent être fournies : elles sont essayées dans l'ordre
 * jusqu'à ce qu'une connexion s'ouvre. Cela permet de retrouver le serveur
 * même si celui-ci a basculé sur un port voisin (port 3000 déjà occupé).
 */
export class SocketManager {
  private socket: WebSocket | null = null;

  /** URL essayées dans l'ordre. */
  private readonly urls: string[];

  /** Indique qu'une connexion est actuellement ouverte. */
  private connected = false;

  /** ID unique du joueur attribué par le serveur lors du WELCOME */
  private playerId: string | null = null;

  /** Directions actuellement enfoncées pour l'envoi continu d'actions */
  private activeDirections = new Set<Direction>();

  /** Intervalle d'envoi des actions de déplacement au serveur */
  private moveInterval: ReturnType<typeof setInterval> | null = null;

  /** Indique si la partie est en cours (pour filtrer les actions) */
  private isGameActive = false;

  /** Indique que le joueur occupe une place dans un salon : vrai du JOIN au LEAVE (ou à la déconnexion). */
  private inRoom = false;

  constructor(
    url: string | string[],
    private readonly bus: EventBus<ClientEvents> = eventBus,
  ) {
    this.urls = Array.isArray(url) ? url : [url];
    this.setupEventListeners();
    this.connect(0);
  }

  /**
   * Tente de se connecter à l'URL d'index donné.
   * En cas d'échec, passe automatiquement à l'URL suivante.
   */
  private connect(index: number): void {
    if (index >= this.urls.length) {
      console.warn(
        `⚠️ Aucun serveur disponible parmi : ${this.urls.join(', ')}. ` +
          'Démarrez le serveur ou vérifiez le port.',
      );
      this.bus.emit('SERVER_STATUS', { connected: false });
      return;
    }

    const socket = new WebSocket(this.urls[index]);
    this.socket = socket;

    /** Passe à l'URL suivante au plus une fois. */
    let settled = false;
    let opened = false;
    let timeout: ReturnType<typeof setTimeout> | null = null;

    const abandon = (): void => {
      if (settled) return;
      settled = true;
      if (timeout) {
        clearTimeout(timeout);
        timeout = null;
      }
      try {
        socket.close();
      } catch {
        // La fermeture d'un socket déjà fermé ne doit pas interrompre le balayage.
      }
      this.connect(index + 1);
    };

    if (this.urls.length > 1) {
      timeout = setTimeout(abandon, CONNECT_TIMEOUT_MS);
    }

    socket.onopen = () => {
      if (settled) return;
      settled = true;
      opened = true;
      if (timeout) {
        clearTimeout(timeout);
        timeout = null;
      }
      this.connected = true;
      console.info(`✅ Connecté au serveur WebSocket (${this.urls[index]}) !`);
      this.bus.emit('SERVER_STATUS', { connected: true });
    };

    socket.onerror = () => {
      // Avant l'ouverture : on tente silencieusement l'URL suivante.
      if (!opened) {
        abandon();
        return;
      }
      console.warn('⚠️ Le serveur backend est indisponible ou éteint.');
      this.connected = false;
      this.bus.emit('SERVER_STATUS', { connected: false });
    };

    socket.onclose = () => {
      if (!opened) {
        abandon();
        return;
      }
      console.info('🔌 Connexion WebSocket fermée.');
      this.connected = false;
      this.inRoom = false;
      this.isGameActive = false;
      this.bus.emit('SERVER_STATUS', { connected: false });
      this.stopMoveLoop();
    };

    socket.onmessage = (event: MessageEvent) => {
      const message = parseServerMessage(String(event.data));
      if (!message) {
        console.warn('Message serveur ignoré : format inattendu ou type non géré.');
        return;
      }
      this.handleServerMessage(message);
    };
  }

  /**
   * Traite les messages reçus du serveur et les redistribue via l'eventBus.
   */
  private handleServerMessage(message: ServerMessage): void {
    if (!this.inRoom && ROOM_MESSAGE_TYPES.has(message.type)) return;

    switch (message.type) {
      case 'WELCOME':
        this.playerId = message.payload.playerId;
        console.info("🎮 Identifié par le serveur avec l'ID :", this.playerId);
        this.bus.emit('WELCOME', message.payload);
        break;

      case 'LOBBY_STATE':
        this.bus.emit('LOBBY_STATE', message.payload);
        break;

      case 'GAME_START':
        this.isGameActive = true;
        this.startMoveLoop();
        this.bus.emit('GAME_START', message.payload);
        break;

      case 'GAME_STATE':
        this.bus.emit('GAME_STATE_UPDATE', message.payload);
        break;

      case 'BOMB_EXPLODED':
        this.bus.emit('BOMB_EXPLODED', message.payload);
        break;

      case 'PLAYER_ELIMINATED':
        this.bus.emit('PLAYER_ELIMINATED', message.payload);
        break;

      case 'GAME_OVER':
        this.isGameActive = false;
        this.stopMoveLoop();
        this.bus.emit('GAME_OVER', message.payload);
        break;

      case 'ERROR':
        console.warn('⚠️ Erreur serveur :', message.payload.message);
        this.bus.emit('SERVER_ERROR', message.payload);
        break;

      default:
        // PONG, ROOM_LIST, ROOM_CREATED : rien à faire côté interface pour l'instant
        break;
    }
  }

  /**
   * Configure les écouteurs d'événements internes à transmettre au serveur.
   */
  private setupEventListeners(): void {
    this.bus.on('JOIN_LOBBY', ({ name, roomId }) => {
      this.inRoom = true;
      this.sendToServer({ type: 'JOIN', payload: roomId ? { name, roomId } : { name } });
    });

    this.bus.on('SET_READY', ({ isReady }) => {
      this.sendToServer({ type: 'READY', payload: { isReady } });
    });

    // Quitter le salon (lobby ou partie en cours) : le serveur libère la place immédiatement
    this.bus.on('LEAVE_ROOM', () => {
      this.inRoom = false;
      this.isGameActive = false;
      this.stopMoveLoop();
      this.sendToServer({ type: 'LEAVE' });
    });

    this.bus.on('USER_ACTION', (action) => this.handleUserAction(action));
  }

  /** Mémorise les directions enfoncées ; la bombe part immédiatement, en partie seulement. */
  private handleUserAction(action: UserAction): void {
    switch (action.type) {
      case 'MOVE_START':
        this.activeDirections.add(action.direction);
        break;
      case 'MOVE_END':
        this.activeDirections.delete(action.direction);
        break;
      case 'PLACE_BOMB':
        if (this.isGameActive) this.sendAction('PLACE_BOMB');
        break;
    }
  }

  /**
   * Démarre la boucle d'envoi des déplacements au serveur, calée sur son tick rate :
   * tant qu'une touche est enfoncée, une demande de déplacement part à chaque tick.
   */
  private startMoveLoop(): void {
    if (this.moveInterval) return;
    this.moveInterval = setInterval(() => {
      if (!this.isGameActive) return;

      const direction = pickDirection(this.activeDirections);
      if (direction) this.sendAction(toMoveAction(direction));
    }, MOVE_SEND_INTERVAL_MS);
  }

  /**
   * Arrête la boucle d'envoi des déplacements.
   */
  private stopMoveLoop(): void {
    if (this.moveInterval) {
      clearInterval(this.moveInterval);
      this.moveInterval = null;
    }
    this.activeDirections.clear();
  }

  /**
   * Envoie une action de jeu au serveur (déplacement, pose de bombe).
   */
  private sendAction(actionType: ActionType): void {
    this.sendToServer({ type: 'ACTION', payload: { actionType } });
  }

  /**
   * Envoie un message au serveur si la connexion est ouverte.
   */
  private sendToServer(message: ClientMessage): void {
    if (this.socket && this.socket.readyState === WebSocket.OPEN) {
      this.socket.send(JSON.stringify(message));
    }
  }

  public getPlayerId(): string | null {
    return this.playerId;
  }

  public isConnected(): boolean {
    return this.connected;
  }
}
