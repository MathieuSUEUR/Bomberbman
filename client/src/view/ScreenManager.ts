import { getElement } from './dom';

const SCREENS = ['menu', 'lobby', 'game'] as const;

export type Screen = (typeof SCREENS)[number];

/** Affiche un seul écran à la fois : menu principal, salon d'attente ou zone de jeu. */
export class ScreenManager {
  private readonly screens: Record<Screen, HTMLElement>;

  constructor(root: Document = document) {
    this.screens = {
      menu: getElement('main-menu', HTMLElement, root),
      lobby: getElement('lobby-screen', HTMLElement, root),
      game: getElement('game-container', HTMLElement, root),
    };
  }

  public show(screen: Screen): void {
    for (const name of SCREENS) {
      this.screens[name].style.display = name === screen ? 'flex' : 'none';
    }
  }
}
