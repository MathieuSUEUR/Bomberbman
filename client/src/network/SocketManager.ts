import { eventBus } from '../core/EventBus';
import type { ServerMessage, ActionType } from '@bomberman/shared';

/** Délai maximal pour établir une connexion avant d'essayer l'URL suivante. */
const CONNECT_TIMEOUT_MS = 1500;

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
  private activeDirections = new Set<string>();

  /** Intervalle d'envoi des actions de déplacement au serveur */
  private moveInterval: ReturnType<typeof setInterval> | null = null;

  /** Indique si la partie est en cours (pour filtrer les actions) */
  private isGameActive = false;

  constructor(url: string | string[]) {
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
      eventBus.emit('SERVER_STATUS', { connected: false });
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
      eventBus.emit('SERVER_STATUS', { connected: true });
    };

    socket.onerror = () => {
      // Avant l'ouverture : on tente silencieusement l'URL suivante.
      if (!opened) {
        abandon();
        return;
      }
      console.warn('⚠️ Le serveur backend est indisponible ou éteint.');
      this.connected = false;
      eventBus.emit('SERVER_STATUS', { connected: false });
    };

    socket.onclose = () => {
      if (!opened) {
        abandon();
        return;
      }
      console.info('🔌 Connexion WebSocket fermée.');
      this.connected = false;
      eventBus.emit('SERVER_STATUS', { connected: false });
      this.stopMoveLoop();
    };

    socket.onmessage = (event: MessageEvent) => {
      try {
        const message = JSON.parse(event.data as string) as ServerMessage;
        this.handleServerMessage(message);
      } catch (err) {
        console.warn('Erreur de parsing du message WebSocket :', err);
      }
    };
  }

  /**
   * Traite les messages reçus du serveur et les redistribue via l'eventBus.
   */
  private handleServerMessage(message: ServerMessage): void {
    switch (message.type) {
      case 'WELCOME':
        this.playerId = message.payload.playerId;
        console.info("🎮 Identifié par le serveur avec l'ID :", this.playerId);
        eventBus.emit('WELCOME', message.payload);
        eventBus.emit('PLAYER_ID_ASSIGNED', { playerId: this.playerId });
        break;

      case 'LOBBY_STATE':
        eventBus.emit('LOBBY_STATE', message.payload);
        break;

      case 'GAME_START':
        this.isGameActive = true;
        this.startMoveLoop();
        eventBus.emit('GAME_START', message.payload);
        break;

      case 'GAME_STATE':
        eventBus.emit('GAME_STATE_UPDATE', message.payload);
        break;

      case 'BOMB_EXPLODED':
        eventBus.emit('BOMB_EXPLODED', message.payload);
        break;

      case 'PLAYER_ELIMINATED':
        eventBus.emit('PLAYER_ELIMINATED', message.payload);
        break;

      case 'GAME_OVER':
        this.isGameActive = false;
        this.stopMoveLoop();
        eventBus.emit('GAME_OVER', message.payload);
        break;

      case 'ERROR':
        console.warn('⚠️ Erreur serveur :', message.payload.message);
        eventBus.emit('SERVER_ERROR', message.payload);
        break;

      case 'PONG':
        // Latence reçue, rien à faire ici
        break;
    }
  }

  /**
   * Configure les écouteurs d'événements internes à transmettre au serveur.
   */
  private setupEventListeners(): void {
    // Rejoindre le lobby
    eventBus.on('JOIN_LOBBY', (payload: unknown) => {
      const data = payload as { name: string; roomId?: string };
      this.sendToServer({ type: 'JOIN', payload: { name: data.name, roomId: data.roomId } });
    });

    // Mettre à jour le statut prêt
    eventBus.on('SET_READY', (payload: unknown) => {
      const data = payload as { isReady: boolean };
      this.sendToServer({ type: 'READY', payload: { isReady: data.isReady } });
    });

    // Écoute des touches directionnelles
    eventBus.on('USER_ACTION', (action: unknown) => {
      const kbAction = action as { type: string; payload: { direction?: string } };

      if (kbAction.type === 'MOVE_START' && kbAction.payload.direction) {
        this.activeDirections.add(kbAction.payload.direction);
      } else if (kbAction.type === 'MOVE_END' && kbAction.payload.direction) {
        this.activeDirections.delete(kbAction.payload.direction);
      } else if (kbAction.type === 'PLACE_BOMB') {
        // Pose de bombe : action immédiate
        this.sendAction('PLACE_BOMB');
      }
    });
  }

  /**
   * Démarre la boucle d'envoi des déplacements au serveur (calée sur le tick rate du serveur).
   * Le serveur tourne à 20 ticks/s → on envoie toutes les 50ms.
   */
  private startMoveLoop(): void {
    if (this.moveInterval) return;
    this.moveInterval = setInterval(() => {
      if (!this.isGameActive) return;

      // Priorité : UP > DOWN > LEFT > RIGHT (une seule direction par tick)
      if (this.activeDirections.has('UP')) {
        this.sendAction('MOVE_UP');
      } else if (this.activeDirections.has('DOWN')) {
        this.sendAction('MOVE_DOWN');
      } else if (this.activeDirections.has('LEFT')) {
        this.sendAction('MOVE_LEFT');
      } else if (this.activeDirections.has('RIGHT')) {
        this.sendAction('MOVE_RIGHT');
      }
    }, 50); // 20 fois par seconde = 50ms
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
  private sendToServer(message: object): void {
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
