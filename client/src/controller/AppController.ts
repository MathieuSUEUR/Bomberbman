import { ROOM_ID_PATTERN, type GameOverPayload, type LobbyStatePayload } from '@bomberman/shared';
import { eventBus, type EventBus } from '../core/EventBus';
import type { ClientEvents } from '../core/events';
import { getElement } from '../view/dom';
import { GameOverManager } from '../view/GameOverManager';
import { LobbyView } from '../view/LobbyView';
import { MenuView } from '../view/MenuView';
import { ScreenManager } from '../view/ScreenManager';

/**
 * Étapes du parcours du joueur :
 * - menu : écran d'accueil, hors de tout salon ;
 * - joining : JOIN envoyé, en attente de la réponse du serveur ;
 * - lobby : dans un salon, avant la partie ;
 * - online-game : partie en ligne en cours ;
 * - online-results : partie terminée, résultats affichés (toujours dans le salon) ;
 * - training : partie d'entraînement hors ligne (serveur simulé).
 */
export type AppStep = 'menu' | 'joining' | 'lobby' | 'online-game' | 'online-results' | 'training';

/** Étapes pendant lesquelles le joueur occupe une place dans un salon du serveur. */
const ONLINE_STEPS: readonly AppStep[] = ['joining', 'lobby', 'online-game', 'online-results'];

const INVALID_ROOM_CODE_MESSAGE =
  'Code de salon invalide : 1 à 16 lettres, chiffres, tirets ou underscores.';
const SERVER_OFFLINE_MESSAGE =
  'Serveur hors ligne : lance le serveur, ou essaie le mode Entraînement.';
const CONNECTION_LOST_MESSAGE = 'Connexion au serveur perdue.';
const JOIN_TIMEOUT_MESSAGE = "Le serveur n'a pas répondu, réessaie.";

/** Délai au-delà duquel un JOIN resté sans réponse est abandonné. */
export const JOIN_TIMEOUT_MS = 5000;

/**
 * Contrôleur de l'interface (le « C » du MVC côté client).
 *
 * Il relie les vues (menu, lobby, fin de partie) au bus d'événements : un clic devient une
 * intention publiée sur le bus, une réponse du serveur devient un changement d'écran.
 * Il ne connaît ni le WebSocket ni le serveur simulé, seulement les événements.
 */
export class AppController {
  private step: AppStep = 'menu';
  private localPlayerId: string | null = null;
  private isConnected = false;
  private isReady = false;
  private lastLobbyState: LobbyStatePayload | null = null;
  private joinTimeout: ReturnType<typeof setTimeout> | null = null;

  private readonly screens: ScreenManager;
  private readonly menu: MenuView;
  private readonly lobby: LobbyView;
  private readonly gameOver: GameOverManager;

  constructor(
    private readonly bus: EventBus<ClientEvents> = eventBus,
    root: Document = document,
  ) {
    this.screens = new ScreenManager(root);
    this.menu = new MenuView(root);
    this.lobby = new LobbyView(root);
    this.gameOver = new GameOverManager(
      () => this.playAgain(),
      () => this.returnToMenu(),
    );

    this.menu.onJoin(() => this.join());
    this.menu.onTraining(() => this.startTraining());
    this.lobby.onReadyToggle(() => this.toggleReady());
    this.lobby.onBack(() => this.returnToMenu());
    getElement('btn-leave-game', HTMLButtonElement, root).addEventListener('click', () =>
      this.returnToMenu(),
    );

    this.listenToBus();
    this.screens.show('menu');
  }

  /** Étape courante du parcours (exposée pour les tests et le débogage). */
  public getStep(): AppStep {
    return this.step;
  }

  private listenToBus(): void {
    this.bus.on('SERVER_STATUS', ({ connected }) => this.handleServerStatus(connected));
    this.bus.on('WELCOME', ({ playerId }) => {
      this.localPlayerId = playerId;
    });
    this.bus.on('LOBBY_STATE', (lobby) => this.handleLobbyState(lobby));
    this.bus.on('SERVER_ERROR', ({ message }) => this.handleServerError(message));
    this.bus.on('GAME_START', ({ initialState }) => {
      if (this.step !== 'lobby') return;

      this.step = 'online-game';
      this.showGameScreen();
      // Premier affichage : le plateau est dessiné avant même le premier tick
      this.bus.emit('GAME_STATE_UPDATE', initialState);
    });
    this.bus.on('GAME_OVER', (result) => this.handleGameOver(result));
  }

  private join(): void {
    if (this.step !== 'menu') return;
    this.menu.clearError();

    const roomId = this.menu.getRoomId();
    if (roomId && !ROOM_ID_PATTERN.test(roomId)) {
      this.menu.showError(INVALID_ROOM_CODE_MESSAGE);
      return;
    }

    if (!this.isConnected) {
      this.menu.showError(SERVER_OFFLINE_MESSAGE);
      return;
    }

    // L'écran du salon ne s'affiche qu'à la réponse du serveur (LOBBY_STATE ou ERROR)
    this.step = 'joining';
    this.menu.setJoining(true);
    const name = this.menu.getPlayerName();
    this.bus.emit('JOIN_LOBBY', roomId ? { name, roomId } : { name });
    this.joinTimeout = setTimeout(() => this.abortJoin(JOIN_TIMEOUT_MESSAGE), JOIN_TIMEOUT_MS);
  }

  /**
   * Abandonne un JOIN en attente : retour au menu avec un message.
   *
   * Un ERROR reçu pendant l'attente ne dit pas toujours que ce JOIN a échoué (le protocole ne
   * relie pas une erreur à sa requête). Le retour au menu envoie donc un LEAVE : traité après
   * le JOIN (les messages d'une connexion arrivent dans l'ordre), il retire le joueur du salon
   * même si le serveur l'y avait ajouté. Client et serveur restent ainsi d'accord.
   */
  private abortJoin(message: string): void {
    if (this.step !== 'joining') return;

    this.returnToMenu();
    this.menu.showError(message);
  }

  private startTraining(): void {
    if (this.step !== 'menu') return;

    this.menu.clearError();
    this.step = 'training';
    this.showGameScreen();
    this.bus.emit('START_TRAINING');
  }

  /** Demande au serveur d'inverser l'état « prêt » ; le bouton suit la réponse (LOBBY_STATE). */
  private toggleReady(): void {
    if (this.step !== 'lobby') return;
    this.bus.emit('SET_READY', { isReady: !this.isReady });
  }

  /** « Rejouer » après une partie en ligne : retour au salon, le serveur a remis tout le monde « pas prêt ». */
  private playAgain(): void {
    if (this.step !== 'online-results') return;

    this.step = 'lobby';
    if (this.lastLobbyState) this.lobby.render(this.lastLobbyState, this.localPlayerId);
    this.screens.show('lobby');
  }

  /** Retour au menu depuis n'importe quel écran : libère la place dans le salon ou arrête l'entraînement. */
  private returnToMenu(): void {
    if (this.step === 'training') {
      this.bus.emit('STOP_TRAINING');
    } else if (ONLINE_STEPS.includes(this.step)) {
      this.bus.emit('LEAVE_ROOM');
    }

    this.resetToMenu();
  }

  private handleServerStatus(connected: boolean): void {
    this.isConnected = connected;
    this.menu.setServerStatus(connected);

    if (!connected && ONLINE_STEPS.includes(this.step)) {
      this.resetToMenu();
      this.menu.showError(CONNECTION_LOST_MESSAGE);
    }
  }

  private handleLobbyState(lobby: LobbyStatePayload): void {
    if (!ONLINE_STEPS.includes(this.step)) return;

    this.lastLobbyState = lobby;
    this.isReady = lobby.players.some((player) => player.id === this.localPlayerId && player.isReady);
    this.lobby.render(lobby, this.localPlayerId);

    if (this.step === 'joining') {
      this.clearJoinTimeout();
      this.step = 'lobby';
      this.menu.setJoining(false);
      this.screens.show('lobby');
    }
  }

  private handleServerError(message: string): void {
    if (this.step === 'joining') {
      // JOIN refusé (salon plein, partie en cours, limite atteinte, quota...) : retour au menu
      this.abortJoin(message);
    } else if (this.step === 'lobby') {
      this.lobby.showNotice(message);
    }
  }

  private handleGameOver(result: GameOverPayload): void {
    if (this.step !== 'online-game') return;

    this.step = 'online-results';
    this.gameOver.show({
      localPlayerId: this.localPlayerId ?? '',
      winnerId: result.winnerId,
      winnerName: result.winnerName,
    });
  }

  private showGameScreen(): void {
    this.gameOver.hide();
    this.bus.emit('HUD_TIMER_RESET', { seconds: 0 });
    this.screens.show('game');
  }

  private clearJoinTimeout(): void {
    if (this.joinTimeout) {
      clearTimeout(this.joinTimeout);
      this.joinTimeout = null;
    }
  }

  private resetToMenu(): void {
    this.clearJoinTimeout();
    this.step = 'menu';
    this.isReady = false;
    this.lastLobbyState = null;
    this.gameOver.hide();
    this.menu.setJoining(false);
    this.bus.emit('HUD_TIMER_RESET', { seconds: 0 });
    this.screens.show('menu');
  }
}
