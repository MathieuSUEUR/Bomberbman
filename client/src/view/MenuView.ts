import { getElement } from './dom';

/** Pseudo utilisé quand le champ est laissé vide. */
export const DEFAULT_PLAYER_NAME = 'Joueur 1';

/**
 * Vue du menu principal : lecture du formulaire, statut du serveur et messages d'erreur.
 * Ne prend aucune décision : le contrôleur s'abonne à ses boutons.
 */
export class MenuView {
  private readonly nameInput: HTMLInputElement;
  private readonly roomInput: HTMLInputElement;
  private readonly joinButton: HTMLButtonElement;
  private readonly trainingButton: HTMLButtonElement;
  private readonly errorMessage: HTMLElement;
  private readonly statusDot: HTMLElement;
  private readonly statusText: HTMLElement;

  constructor(root: Document = document) {
    this.nameInput = getElement('player-name-input', HTMLInputElement, root);
    this.roomInput = getElement('room-id-input', HTMLInputElement, root);
    this.joinButton = getElement('btn-join-game', HTMLButtonElement, root);
    this.trainingButton = getElement('btn-start-mock', HTMLButtonElement, root);
    this.errorMessage = getElement('menu-error', HTMLElement, root);
    this.statusDot = getElement('server-status-dot', HTMLElement, root);
    this.statusText = getElement('server-status-text', HTMLElement, root);
  }

  public onJoin(handler: () => void): void {
    this.joinButton.addEventListener('click', handler);
  }

  public onTraining(handler: () => void): void {
    this.trainingButton.addEventListener('click', handler);
  }

  /** Pseudo saisi, sans espaces superflus (pseudo par défaut si le champ est vide). */
  public getPlayerName(): string {
    return this.nameInput.value.trim() || DEFAULT_PLAYER_NAME;
  }

  /** Code de salon saisi, sans espaces superflus (chaîne vide pour le salon principal). */
  public getRoomId(): string {
    return this.roomInput.value.trim();
  }

  public showError(message: string): void {
    this.errorMessage.textContent = message;
    this.errorMessage.hidden = false;
  }

  public clearError(): void {
    this.errorMessage.textContent = '';
    this.errorMessage.hidden = true;
  }

  public setServerStatus(connected: boolean): void {
    this.statusDot.className = `status-dot ${connected ? 'online' : 'offline'}`;
    this.statusText.textContent = connected
      ? 'Serveur en ligne'
      : 'Serveur hors ligne (mode Entraînement disponible)';
  }

  /** Pendant l'attente de la réponse du serveur, le bouton est désactivé pour éviter les doubles envois. */
  public setJoining(isJoining: boolean): void {
    this.joinButton.disabled = isJoining;
    this.joinButton.setAttribute('aria-busy', String(isJoining));
  }
}
