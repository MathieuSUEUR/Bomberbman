// @vitest-environment happy-dom
import { describe, it, expect, beforeEach, afterEach } from 'vitest';
import { EventBus } from '../src/core/EventBus';
import type { ClientEvents, UserAction } from '../src/core/events';
import { InputManager } from '../src/core/InputManager';

describe('InputManager - traduction du clavier en intentions de jeu', () => {
  let bus: EventBus<ClientEvents>;
  let actions: UserAction[];
  let inputManager: InputManager;

  beforeEach(() => {
    bus = new EventBus<ClientEvents>();
    actions = [];
    bus.on('USER_ACTION', (action) => actions.push(action));
    inputManager = new InputManager(window, bus);
  });

  afterEach(() => {
    inputManager.dispose();
  });

  function press(code: string, options: KeyboardEventInit = {}): KeyboardEvent {
    const event = new KeyboardEvent('keydown', { code, cancelable: true, ...options });
    window.dispatchEvent(event);
    return event;
  }

  function release(code: string): void {
    window.dispatchEvent(new KeyboardEvent('keyup', { code }));
  }

  it('reconnaît les flèches et les touches physiques ZQSD/WASD (code, pas key)', () => {
    press('KeyW');
    press('KeyA');
    press('KeyS');
    press('KeyD');
    press('ArrowUp');

    expect(actions).toEqual([
      { type: 'MOVE_START', direction: 'UP' },
      { type: 'MOVE_START', direction: 'LEFT' },
      { type: 'MOVE_START', direction: 'DOWN' },
      { type: 'MOVE_START', direction: 'RIGHT' },
      { type: 'MOVE_START', direction: 'UP' },
    ]);
  });

  it('signale le relâchement d une direction', () => {
    press('ArrowLeft');
    release('ArrowLeft');

    expect(actions).toEqual([
      { type: 'MOVE_START', direction: 'LEFT' },
      { type: 'MOVE_END', direction: 'LEFT' },
    ]);
  });

  it('pose une bombe par appui sur Espace, sans répétition automatique', () => {
    press('Space');
    press('Space', { repeat: true });
    release('Space');

    expect(actions).toEqual([{ type: 'PLACE_BOMB' }]);
  });

  it('empêche le défilement de la page avec les touches de jeu', () => {
    expect(press('ArrowDown').defaultPrevented).toBe(true);
    expect(press('Space').defaultPrevented).toBe(true);
    expect(press('KeyP').defaultPrevented).toBe(false);
  });

  it('ignore les touches tapées dans un champ de saisie', () => {
    const input = document.createElement('input');
    document.body.appendChild(input);

    input.dispatchEvent(new KeyboardEvent('keydown', { code: 'KeyS', bubbles: true }));

    expect(actions).toEqual([]);
    input.remove();
  });

  it('n écoute plus le clavier après dispose()', () => {
    inputManager.dispose();
    press('ArrowUp');

    expect(actions).toEqual([]);
  });

  it('relâche toutes les directions quand la fenêtre perd le focus', () => {
    press('ArrowUp');
    press('ArrowRight');
    actions = [];

    window.dispatchEvent(new Event('blur'));

    expect(actions).toEqual([
      { type: 'MOVE_END', direction: 'UP' },
      { type: 'MOVE_END', direction: 'RIGHT' },
    ]);
  });
});
