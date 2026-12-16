// @vitest-environment happy-dom
import { describe, it, expect, beforeEach, afterEach, vi } from 'vitest';
import { EventBus } from '../src/core/EventBus';
import type { ClientEvents } from '../src/core/events';
import { HudManager } from '../src/view/HudManager';
import { createGameState, createPlayer } from './helpers/fixtures';

describe('HudManager - logique et affichage du HUD', () => {
  let bus: EventBus<ClientEvents>;
  let parent: HTMLElement;
  let hud: HudManager;

  /** Texte affiché dans une case du HUD. */
  function displayed(selector: string): string | null | undefined {
    return parent.querySelector(selector)?.textContent;
  }

  beforeEach(() => {
    vi.useFakeTimers();
    bus = new EventBus<ClientEvents>();
    parent = document.createElement('div');
    document.body.appendChild(parent);
    hud = new HudManager(
      parent,
      {
        initialTimerSeconds: 0,
        initialScore: 0,
        initialBombs: 1,
        initialMaxBombs: 1,
        initialLives: 3,
        initialMaxLives: 3,
      },
      bus,
    );
  });

  afterEach(() => {
    hud.destroy();
    parent.remove();
    vi.useRealTimers();
  });

  it('initialise les données et l affichage du HUD', () => {
    expect(hud.getHudData()).toEqual({
      timerSeconds: 0,
      score: 0,
      availableBombs: 1,
      maxBombs: 1,
      lives: 3,
      maxLives: 3,
    });
    expect(displayed('#hud-timer-value')).toBe('00:00');
    expect(displayed('#hud-bombs-value')).toBe('1/1');
    expect(parent.querySelectorAll('.hud-bomb-dot.active')).toHaveLength(1);
  });

  it('prend par défaut les vies de départ du serveur', () => {
    const defaultHud = new HudManager(null, {}, bus);
    expect(defaultHud.getHudData().lives).toBe(1);
    defaultHud.destroy();
  });

  it('formate le temps en mm:ss', () => {
    expect(hud.formatTime(0)).toBe('00:00');
    expect(hud.formatTime(59)).toBe('00:59');
    expect(hud.formatTime(65)).toBe('01:05');
    expect(hud.formatTime(600)).toBe('10:00');
    expect(hud.formatTime(3599)).toBe('59:59');
  });

  it('incrémente le chronomètre avec startTimer() puis l arrête avec stopTimer()', () => {
    hud.startTimer();
    vi.advanceTimersByTime(3000);
    expect(hud.getHudData().timerSeconds).toBe(3);
    expect(displayed('#hud-timer-value')).toBe('00:03');

    hud.stopTimer();
    vi.advanceTimersByTime(2000);
    expect(hud.getHudData().timerSeconds).toBe(3);

    hud.resetTimer(10);
    expect(hud.getHudData().timerSeconds).toBe(10);
  });

  it('pilote le chronomètre via le bus (start, reset, stop sur GAME_OVER)', () => {
    bus.emit('HUD_TIMER_START');
    vi.advanceTimersByTime(2000);
    expect(hud.getHudData().timerSeconds).toBe(2);

    bus.emit('HUD_TIMER_RESET', { seconds: 0 });
    vi.advanceTimersByTime(1000);
    expect(hud.getHudData().timerSeconds).toBe(1);

    bus.emit('GAME_OVER', { winnerId: 'p1' });
    vi.advanceTimersByTime(3000);
    expect(hud.getHudData().timerSeconds).toBe(1);

    bus.emit('HUD_TIMER_START');
    bus.emit('HUD_TIMER_STOP');
    vi.advanceTimersByTime(3000);
    expect(hud.getHudData().timerSeconds).toBe(1);
  });

  it('met à jour le score manuellement et via le bus', () => {
    hud.setScore(150);
    hud.addScore(50);
    expect(hud.getHudData().score).toBe(200);

    bus.emit('HUD_UPDATE_SCORE', { score: 350 });
    expect(hud.getHudData().score).toBe(350);

    bus.emit('HUD_UPDATE_SCORE', { delta: 100 });
    expect(hud.getHudData().score).toBe(450);
    expect(displayed('#hud-score-value')).toBe('450');
  });

  it('borne le compteur de vies entre 0 et le maximum', () => {
    hud.loseLife();
    expect(hud.getHudData().lives).toBe(2);

    hud.setLives(10);
    expect(hud.getHudData().lives).toBe(3);

    hud.setLives(-2);
    expect(hud.getHudData().lives).toBe(0);

    bus.emit('HUD_UPDATE_LIVES', { lives: 2, maxLives: 4 });
    expect(hud.getHudData()).toMatchObject({ lives: 2, maxLives: 4 });

    bus.emit('HUD_UPDATE_LIVES', { delta: -1 });
    expect(hud.getHudData().lives).toBe(1);
  });

  it('borne le compteur de bombes et dessine un emplacement par bombe', () => {
    hud.setMaxBombs(3);
    hud.setBombs(10);
    expect(hud.getHudData().availableBombs).toBe(3);

    hud.setBombs(-5);
    expect(hud.getHudData().availableBombs).toBe(0);

    bus.emit('HUD_UPDATE_BOMBS', { available: 1, max: 4 });
    expect(hud.getHudData()).toMatchObject({ availableBombs: 1, maxBombs: 4 });

    bus.emit('HUD_UPDATE_BOMBS', { delta: 2 });
    expect(hud.getHudData().availableBombs).toBe(3);
    expect(parent.querySelectorAll('.hud-bomb-dot')).toHaveLength(4);
    expect(parent.querySelectorAll('.hud-bomb-dot.active')).toHaveLength(3);
  });

  it('se synchronise sur l état de jeu reçu (chrono déduit du tick, stats du joueur)', () => {
    bus.emit(
      'GAME_STATE_UPDATE',
      createGameState({
        tick: 400, // 400 / 20 ticks par seconde = 20 s
        players: { p1: createPlayer({ maxBombs: 3, bombStock: 2, score: 250, lives: 2 }) },
      }),
    );

    expect(hud.getHudData()).toMatchObject({
      timerSeconds: 20,
      maxBombs: 3,
      availableBombs: 2,
      score: 250,
      lives: 2,
    });
  });

  it('affiche les statistiques du joueur local identifié par WELCOME', () => {
    bus.emit('WELCOME', { playerId: 'player-2' });

    hud.handleGameState(
      createGameState({
        tick: 100,
        players: {
          'player-1': createPlayer({ id: 'player-1', bombStock: 0, maxBombs: 1, lives: 1 }),
          'player-2': createPlayer({ id: 'player-2', bombStock: 2, maxBombs: 3, lives: 3 }),
        },
      }),
    );

    expect(hud.getHudData()).toMatchObject({ timerSeconds: 5, availableBombs: 2, maxBombs: 3, lives: 3 });
  });

  it('relève le maximum de vies quand un bonus dépasse l affichage, et affiche 0 vie une fois éliminé', () => {
    hud.setLocalPlayerId('p1');

    hud.handleGameState(createGameState({ players: { p1: createPlayer({ lives: 5 }) } }));
    expect(hud.getHudData()).toMatchObject({ lives: 5, maxLives: 5 });

    hud.handleGameState(createGameState({ players: { p1: createPlayer({ lives: 1, isAlive: false }) } }));
    expect(hud.getHudData().lives).toBe(0);
  });

  it('ignore un état sans joueur', () => {
    hud.handleGameState(createGameState({ tick: 40, players: {} }));
    expect(hud.getHudData()).toMatchObject({ timerSeconds: 2, score: 0 });
  });
});
