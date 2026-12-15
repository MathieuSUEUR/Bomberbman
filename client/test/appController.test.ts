// @vitest-environment happy-dom
import { describe, it, expect, beforeEach, afterEach, vi } from 'vitest';
import type { LobbyStatePayload } from '@bomberman/shared';
import { AppController, JOIN_TIMEOUT_MS } from '../src/controller/AppController';
import { EventBus } from '../src/core/EventBus';
import type { ClientEvents } from '../src/core/events';
import { byId, click, loadIndexHtml } from './helpers/dom';
import { createGameState } from './helpers/fixtures';

type Intent = { event: string; payload?: unknown };

/** Enregistre les intentions que le contrôleur publie vers le réseau ou le mock. */
function recordIntents(bus: EventBus<ClientEvents>): Intent[] {
  const log: Intent[] = [];
  bus.on('JOIN_LOBBY', (payload) => log.push({ event: 'JOIN_LOBBY', payload }));
  bus.on('SET_READY', (payload) => log.push({ event: 'SET_READY', payload }));
  bus.on('LEAVE_ROOM', () => log.push({ event: 'LEAVE_ROOM' }));
  bus.on('START_TRAINING', () => log.push({ event: 'START_TRAINING' }));
  bus.on('STOP_TRAINING', () => log.push({ event: 'STOP_TRAINING' }));
  return log;
}

function visibleScreen(): string {
  const screens = ['main-menu', 'lobby-screen', 'game-container'];
  return screens.filter((id) => byId(id).style.display !== 'none').join(',');
}

function lobbyWith(players: LobbyStatePayload['players'], canStart = false): LobbyStatePayload {
  return { players, canStart, roomId: 'ROOM-1' };
}

function input(id: string): HTMLInputElement {
  const element = byId(id);
  if (!(element instanceof HTMLInputElement)) throw new Error(`#${id} n'est pas un champ`);
  return element;
}

describe('AppController - parcours du joueur', () => {
  let bus: EventBus<ClientEvents>;
  let intents: Intent[];
  let controller: AppController;

  /** Connecte le client et l'identifie comme p1. */
  function connectAs(playerId = 'p1'): void {
    bus.emit('SERVER_STATUS', { connected: true });
    bus.emit('WELCOME', { playerId });
  }

  /** Mène le joueur jusqu'au salon d'attente. */
  function enterLobby(): void {
    connectAs();
    click('btn-join-game');
    bus.emit('LOBBY_STATE', lobbyWith([{ id: 'p1', name: 'Joueur 1', isReady: false }]));
  }

  /** Mène le joueur jusqu'à une partie en ligne. */
  function startOnlineGame(): void {
    enterLobby();
    bus.emit('GAME_START', { initialState: createGameState() });
  }

  beforeEach(() => {
    vi.useFakeTimers();
    loadIndexHtml();
    bus = new EventBus<ClientEvents>();
    intents = recordIntents(bus);
    controller = new AppController(bus, document);
  });

  afterEach(() => {
    vi.useRealTimers();
  });

  describe('menu principal', () => {
    it('démarre sur le menu', () => {
      expect(visibleScreen()).toBe('main-menu');
      expect(controller.getStep()).toBe('menu');
    });

    it('affiche le statut du serveur', () => {
      bus.emit('SERVER_STATUS', { connected: true });
      expect(byId('server-status-text').textContent).toBe('Serveur en ligne');
      expect(byId('server-status-dot').className).toBe('status-dot online');

      bus.emit('SERVER_STATUS', { connected: false });
      expect(byId('server-status-text').textContent).toContain('hors ligne');
    });

    it('refuse de rejoindre quand le serveur est hors ligne et propose l entraînement', () => {
      click('btn-join-game');

      expect(intents).toEqual([]);
      expect(byId('menu-error').hidden).toBe(false);
      expect(byId('menu-error').textContent).toContain('mode Entraînement');
    });

    it('refuse un code de salon invalide sans contacter le serveur', () => {
      connectAs();
      input('room-id-input').value = 'Salle 1';

      click('btn-join-game');

      expect(intents).toEqual([]);
      expect(byId('menu-error').textContent).toContain('Code de salon invalide');
    });

    it('envoie JOIN avec le pseudo nettoyé et attend la réponse du serveur sur le menu', () => {
      connectAs();
      input('player-name-input').value = '  Zoé  ';
      input('room-id-input').value = 'ROOM-1';

      click('btn-join-game');
      click('btn-join-game');

      expect(intents).toEqual([{ event: 'JOIN_LOBBY', payload: { name: 'Zoé', roomId: 'ROOM-1' } }]);
      expect(visibleScreen()).toBe('main-menu');
      expect(controller.getStep()).toBe('joining');
      expect(byId('btn-join-game').hasAttribute('disabled')).toBe(true);
    });

    it('rejoint le salon principal quand le code est vide et le pseudo par défaut quand le pseudo est vide', () => {
      connectAs();
      input('player-name-input').value = '   ';

      click('btn-join-game');

      expect(intents).toEqual([{ event: 'JOIN_LOBBY', payload: { name: 'Joueur 1' } }]);
    });

    it('revient au menu avec le message du serveur quand le JOIN est refusé', () => {
      connectAs();
      click('btn-join-game');

      bus.emit('SERVER_ERROR', { message: 'La salle est complète.', code: 'JOIN_REFUSED' });

      expect(controller.getStep()).toBe('menu');
      expect(byId('menu-error').textContent).toBe('La salle est complète.');
      expect(byId('btn-join-game').hasAttribute('disabled')).toBe(false);
      // L'erreur peut concerner un message précédent : le LEAVE garantit que le serveur
      // ne garde pas le joueur dans un salon que le client croit avoir quitté
      expect(intents.at(-1)).toEqual({ event: 'LEAVE_ROOM' });
    });

    it('abandonne un JOIN resté sans réponse, prévient le serveur et rend la main', () => {
      connectAs();
      click('btn-join-game');

      vi.advanceTimersByTime(JOIN_TIMEOUT_MS - 1);
      expect(controller.getStep()).toBe('joining');

      vi.advanceTimersByTime(1);
      expect(controller.getStep()).toBe('menu');
      expect(byId('menu-error').textContent).toContain("n'a pas répondu");
      expect(byId('btn-join-game').hasAttribute('disabled')).toBe(false);
      expect(intents.at(-1)).toEqual({ event: 'LEAVE_ROOM' });
    });

    it('n abandonne pas un JOIN auquel le serveur a répondu à temps', () => {
      enterLobby();

      vi.advanceTimersByTime(JOIN_TIMEOUT_MS * 2);

      expect(controller.getStep()).toBe('lobby');
      expect(intents.some((intent) => intent.event === 'LEAVE_ROOM')).toBe(false);
    });

    it('garde le message de connexion perdue même après le délai du JOIN', () => {
      connectAs();
      click('btn-join-game');

      bus.emit('SERVER_STATUS', { connected: false });
      vi.advanceTimersByTime(JOIN_TIMEOUT_MS);

      expect(byId('menu-error').textContent).toBe('Connexion au serveur perdue.');
    });
  });

  describe('salon d attente', () => {
    it('affiche le salon à la réception de LOBBY_STATE, avec le joueur local et le code du salon', () => {
      enterLobby();

      expect(visibleScreen()).toBe('lobby-screen');
      expect(byId('players').textContent).toContain('Joueur 1 (Toi)');
      expect(byId('player-count').textContent).toBe('1');
      expect(byId('lobby-room-code').textContent).toBe('Code du salon : ROOM-1');
    });

    it('affiche les pseudos comme du texte, sans interpréter de HTML (XSS)', () => {
      enterLobby();
      bus.emit(
        'LOBBY_STATE',
        lobbyWith([
          { id: 'p1', name: 'Joueur 1', isReady: false },
          { id: 'p2', name: '<img src=x onerror=alert(1)>', isReady: true },
        ]),
      );

      expect(byId('players').querySelector('img')).toBeNull();
      expect(byId('players').textContent).toContain('<img src=x onerror=alert(1)>');
    });

    it('demande au serveur d inverser l état prêt et suit sa réponse', () => {
      enterLobby();

      click('btn-ready');
      expect(intents.at(-1)).toEqual({ event: 'SET_READY', payload: { isReady: true } });
      expect(byId('btn-ready-text').textContent).toBe('Je suis prêt !');

      bus.emit('LOBBY_STATE', lobbyWith([{ id: 'p1', name: 'Joueur 1', isReady: true }]));
      expect(byId('btn-ready-text').textContent).toBe('Prêt ! (Annuler)');

      click('btn-ready');
      expect(intents.at(-1)).toEqual({ event: 'SET_READY', payload: { isReady: false } });
    });

    it('annonce le démarrage quand tous les joueurs sont prêts', () => {
      enterLobby();
      bus.emit(
        'LOBBY_STATE',
        lobbyWith(
          [
            { id: 'p1', name: 'Joueur 1', isReady: true },
            { id: 'p2', name: 'Bob', isReady: true },
          ],
          true,
        ),
      );

      expect(byId('lobby-subtitle').textContent).toContain('La partie démarre');
    });

    it('affiche un refus du serveur dans le salon (quota de messages...)', () => {
      enterLobby();
      bus.emit('SERVER_ERROR', { message: 'Trop de messages.', code: 'RATE_LIMITED' });

      expect(byId('lobby-subtitle').textContent).toBe('Trop de messages.');
    });

    it('« Retour au menu » libère la place dans le salon (LEAVE)', () => {
      enterLobby();
      click('btn-back-menu');

      expect(intents.at(-1)).toEqual({ event: 'LEAVE_ROOM' });
      expect(visibleScreen()).toBe('main-menu');
    });

    it('revient au menu avec un message si la connexion est perdue', () => {
      enterLobby();
      bus.emit('SERVER_STATUS', { connected: false });

      expect(visibleScreen()).toBe('main-menu');
      expect(byId('menu-error').textContent).toBe('Connexion au serveur perdue.');
      expect(intents.some((intent) => intent.event === 'LEAVE_ROOM')).toBe(false);
    });

    it('ignore un LOBBY_STATE reçu hors d un salon', () => {
      connectAs();
      bus.emit('LOBBY_STATE', lobbyWith([{ id: 'p1', name: 'Joueur 1', isReady: false }]));

      expect(visibleScreen()).toBe('main-menu');
    });
  });

  describe('partie en ligne', () => {
    it('affiche la zone de jeu et dessine l état initial', () => {
      const states = vi.fn();
      bus.on('GAME_STATE_UPDATE', states);

      startOnlineGame();

      expect(visibleScreen()).toBe('game-container');
      expect(controller.getStep()).toBe('online-game');
      expect(states).toHaveBeenCalledOnce();
    });

    it('ignore un GAME_START reçu hors du salon', () => {
      connectAs();
      bus.emit('GAME_START', { initialState: createGameState() });

      expect(visibleScreen()).toBe('main-menu');
    });

    it('affiche le résultat puis « Rejouer » ramène au salon', () => {
      startOnlineGame();
      bus.emit('GAME_OVER', { winnerId: 'p1', winnerName: 'Joueur 1' });

      expect(controller.getStep()).toBe('online-results');
      expect(byId('game-over-title').textContent).toBe('VICTOIRE !');

      click('btn-play-again');

      expect(visibleScreen()).toBe('lobby-screen');
      expect(controller.getStep()).toBe('lobby');
    });

    it('« Menu principal » après la partie quitte le salon', () => {
      startOnlineGame();
      bus.emit('GAME_OVER', { winnerId: null });

      click('btn-back-to-menu');

      expect(intents.at(-1)).toEqual({ event: 'LEAVE_ROOM' });
      expect(visibleScreen()).toBe('main-menu');
    });

    it('« Quitter la partie » prévient le serveur (LEAVE) et revient au menu', () => {
      startOnlineGame();
      click('btn-leave-game');

      expect(intents.at(-1)).toEqual({ event: 'LEAVE_ROOM' });
      expect(controller.getStep()).toBe('menu');
    });

    it('ignore un GAME_OVER qui ne concerne pas une partie en cours', () => {
      enterLobby();
      bus.emit('GAME_OVER', { winnerId: 'p2' });

      expect(byId('game-over-overlay').style.display).toBe('none');
    });
  });

  describe('mode Entraînement (hors ligne)', () => {
    it('démarre le serveur simulé sans connexion au serveur', () => {
      click('btn-start-mock');

      expect(intents).toEqual([{ event: 'START_TRAINING' }]);
      expect(visibleScreen()).toBe('game-container');
      expect(controller.getStep()).toBe('training');
    });

    it('« Quitter la partie » arrête le serveur simulé sans rien envoyer au serveur', () => {
      click('btn-start-mock');
      click('btn-leave-game');

      expect(intents).toEqual([{ event: 'START_TRAINING' }, { event: 'STOP_TRAINING' }]);
      expect(visibleScreen()).toBe('main-menu');
    });

    it('ne réagit pas aux messages du salon pendant l entraînement', () => {
      connectAs();
      click('btn-start-mock');
      bus.emit('LOBBY_STATE', lobbyWith([]));
      bus.emit('SERVER_STATUS', { connected: false });

      expect(visibleScreen()).toBe('game-container');
      expect(controller.getStep()).toBe('training');
    });
  });
});
