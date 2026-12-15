import type { Direction } from '@bomberman/shared';
import { eventBus, type EventBus } from './EventBus';
import type { ClientEvents } from './events';

/**
 * Touches de déplacement, repérées par leur position physique (`KeyboardEvent.code`) et non
 * par le caractère produit : la même touche donne ZQSD sur un clavier AZERTY et WASD sur QWERTY.
 */
const DIRECTION_BY_KEY_CODE: Readonly<Partial<Record<string, Direction>>> = {
  ArrowUp: 'UP',
  KeyW: 'UP',
  ArrowDown: 'DOWN',
  KeyS: 'DOWN',
  ArrowLeft: 'LEFT',
  KeyA: 'LEFT',
  ArrowRight: 'RIGHT',
  KeyD: 'RIGHT',
};

const BOMB_KEY_CODE = 'Space';

/**
 * Traduit le clavier en intentions de jeu (USER_ACTION) sur le bus.
 * N'envoie rien lui-même : la couche réseau ou le mock décide quoi en faire.
 */
export class InputManager {
  /** Directions actuellement enfoncées, pour les relâcher si la fenêtre perd le focus. */
  private readonly pressedDirections = new Set<Direction>();

  private readonly onKeyDown = (event: KeyboardEvent): void => this.handleKey(event, true);
  private readonly onKeyUp = (event: KeyboardEvent): void => this.handleKey(event, false);
  private readonly onBlur = (): void => this.releaseAllDirections();

  constructor(
    private readonly target: Window = window,
    private readonly bus: EventBus<ClientEvents> = eventBus,
  ) {
    target.addEventListener('keydown', this.onKeyDown);
    target.addEventListener('keyup', this.onKeyUp);
    target.addEventListener('blur', this.onBlur);
  }

  /** Arrête d'écouter le clavier (tests, rechargement à chaud). */
  public dispose(): void {
    this.target.removeEventListener('keydown', this.onKeyDown);
    this.target.removeEventListener('keyup', this.onKeyUp);
    this.target.removeEventListener('blur', this.onBlur);
  }

  private handleKey(event: KeyboardEvent, isPressed: boolean): void {
    // La saisie du pseudo ou du code de salon ne doit pas déplacer le joueur
    if (event.target instanceof HTMLInputElement || event.target instanceof HTMLTextAreaElement) {
      return;
    }

    if (event.code === BOMB_KEY_CODE) {
      event.preventDefault();
      // Une seule bombe par appui : la répétition automatique du clavier est ignorée
      if (isPressed && !event.repeat) {
        this.bus.emit('USER_ACTION', { type: 'PLACE_BOMB' });
      }
      return;
    }

    const direction = DIRECTION_BY_KEY_CODE[event.code];
    if (!direction) return;

    event.preventDefault();
    if (isPressed) {
      this.pressedDirections.add(direction);
      this.bus.emit('USER_ACTION', { type: 'MOVE_START', direction });
    } else {
      this.pressedDirections.delete(direction);
      this.bus.emit('USER_ACTION', { type: 'MOVE_END', direction });
    }
  }

  /** Sans keyup (Alt+Tab, clic hors de la fenêtre), le joueur continuerait d'avancer seul. */
  private releaseAllDirections(): void {
    for (const direction of this.pressedDirections) {
      this.bus.emit('USER_ACTION', { type: 'MOVE_END', direction });
    }
    this.pressedDirections.clear();
  }
}
