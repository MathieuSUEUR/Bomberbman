import type { LobbyPlayer, LobbyStatePayload } from '@bomberman/shared';
import { getElement } from './dom';

/**
 * Vue du salon d'attente : liste des joueurs, code du salon et bouton « prêt ».
 * Les pseudos sont insérés avec textContent, jamais innerHTML : un pseudo contenant
 * du HTML s'affiche tel quel au lieu d'être interprété (pas d'injection XSS).
 */
export class LobbyView {
  private readonly playersList: HTMLElement;
  private readonly playerCount: HTMLElement;
  private readonly subtitle: HTMLElement;
  private readonly roomCode: HTMLElement;
  private readonly readyButton: HTMLButtonElement;
  private readonly readyButtonText: HTMLElement;
  private readonly backButton: HTMLButtonElement;

  constructor(root: Document = document) {
    this.playersList = getElement('players', HTMLElement, root);
    this.playerCount = getElement('player-count', HTMLElement, root);
    this.subtitle = getElement('lobby-subtitle', HTMLElement, root);
    this.roomCode = getElement('lobby-room-code', HTMLElement, root);
    this.readyButton = getElement('btn-ready', HTMLButtonElement, root);
    this.readyButtonText = getElement('btn-ready-text', HTMLElement, root);
    this.backButton = getElement('btn-back-menu', HTMLButtonElement, root);
  }

  public onReadyToggle(handler: () => void): void {
    this.readyButton.addEventListener('click', handler);
  }

  public onBack(handler: () => void): void {
    this.backButton.addEventListener('click', handler);
  }

  /** Affiche l'état du salon tel que le serveur l'a diffusé. */
  public render(lobby: LobbyStatePayload, localPlayerId: string | null): void {
    this.playerCount.textContent = String(lobby.players.length);
    this.roomCode.textContent = lobby.roomId ? `Code du salon : ${lobby.roomId}` : '';
    this.subtitle.textContent = lobby.canStart
      ? 'Tous les joueurs sont prêts ! La partie démarre.'
      : "En attente d'autres joueurs (2 minimum, tous prêts)...";

    this.playersList.replaceChildren(
      ...lobby.players.map((player) => this.createPlayerItem(player, player.id === localPlayerId)),
    );

    const localPlayer = lobby.players.find((player) => player.id === localPlayerId);
    this.setReady(localPlayer?.isReady ?? false);
  }

  /** Message ponctuel (refus du serveur...), remplacé au prochain état du salon. */
  public showNotice(message: string): void {
    this.subtitle.textContent = message;
  }

  public setReady(isReady: boolean): void {
    this.readyButtonText.textContent = isReady ? 'Prêt ! (Annuler)' : 'Je suis prêt !';
    this.readyButton.setAttribute('aria-pressed', String(isReady));
  }

  private createPlayerItem(player: LobbyPlayer, isLocalPlayer: boolean): HTMLLIElement {
    const doc = this.playersList.ownerDocument;
    const item = doc.createElement('li');
    item.className = isLocalPlayer ? 'player-item current-player' : 'player-item';

    const avatar = doc.createElement('span');
    avatar.className = 'player-avatar';
    avatar.setAttribute('aria-hidden', 'true');
    avatar.textContent = '💣';

    const name = doc.createElement('span');
    name.className = 'player-name';
    name.textContent = isLocalPlayer ? `${player.name} (Toi)` : player.name;

    const status = doc.createElement('span');
    status.className = `player-status-tag ${player.isReady ? 'ready' : 'waiting'}`;
    status.textContent = player.isReady ? 'Prêt' : 'En attente';

    item.append(avatar, name, status);
    return item;
  }
}
