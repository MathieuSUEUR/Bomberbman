import './style.css';
import { DEFAULT_GAME_CONFIG } from '@bomberman/shared';
import { eventBus } from './core/EventBus';
import { InputManager } from './core/InputManager';
import { AppController } from './controller/AppController';
import { MockServer } from './mock/MockServer';
import { SocketManager } from './network/SocketManager';
import { buildServerUrls } from './network/serverUrl';
import { getElement } from './view/dom';
import { GameRenderer } from './view/GameRenderer';
import { HudManager } from './view/HudManager';

/*
 * Point d'entrée du client : assemble les couches, sans logique propre.
 *
 *   InputManager ──USER_ACTION──▶ EventBus ◀──messages serveur── SocketManager ◀──WebSocket──▶ serveur
 *                                    │  ▲                          MockServer (mode Entraînement hors ligne)
 *                                    ▼  │
 *            AppController (écrans) · GameRenderer (Canvas) · HudManager (HUD)
 *
 * Seul le SocketManager parle au serveur ; les vues ne connaissent que le bus.
 */

/**
 * Couches du client, créées dans cet ordre. Chacune s'abonne au bus dans son constructeur et
 * vit autant que la page : le point d'assemblage en garde la référence.
 */
export const client = {
  // Vue : rendu du plateau et HUD au-dessus du canvas
  renderer: new GameRenderer(getElement('game-canvas', HTMLCanvasElement)),
  hud: new HudManager(getElement('canvas-frame', HTMLElement), {
    initialLives: DEFAULT_GAME_CONFIG.startingLives,
    initialMaxLives: DEFAULT_GAME_CONFIG.startingLives,
  }),

  // Entrées clavier, puis les deux sources d'état de jeu : le vrai serveur et le serveur simulé
  input: new InputManager(),
  // Le client essaie le port 3000 puis les ports voisins : le serveur bascule
  // automatiquement sur un port libre si 3000 est déjà occupé par une autre application.
  socket: new SocketManager(buildServerUrls({ envUrl: import.meta.env.VITE_SERVER_URL })),
  mock: new MockServer(),

  // Contrôleur : parcours menu → salon → partie
  controller: new AppController(eventBus),
};
