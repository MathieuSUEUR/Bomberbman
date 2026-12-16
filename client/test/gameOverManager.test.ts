// @vitest-environment happy-dom
/**
 * Tests unitaires pour GameOverManager
 * Vérifient la structure HTML de la modale et son comportement réel (victoire/défaite/nul, boutons).
 */
import { describe, it, expect, beforeEach, afterEach, vi } from 'vitest';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { eventBus } from '../src/core/EventBus.js';
import { GameOverManager } from '../src/view/GameOverManager';
import { byId, click, loadIndexHtml } from './helpers/dom';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);

// ---- Tests de structure HTML ----

describe('Modale Game Over - Structure HTML', () => {
  const htmlContent = fs.readFileSync(path.join(__dirname, '../index.html'), 'utf-8');

  it('devrait contenir le conteneur overlay Game Over', () => {
    expect(htmlContent).toContain('id="game-over-overlay"');
    expect(htmlContent).toContain('role="dialog"');
    expect(htmlContent).toContain('aria-modal="true"');
  });

  it('devrait contenir le titre, la description et le badge gagnant', () => {
    expect(htmlContent).toContain('id="game-over-title"');
    expect(htmlContent).toContain('id="game-over-desc"');
    expect(htmlContent).toContain('id="game-over-winner-badge"');
    expect(htmlContent).toContain('id="game-over-winner-name"');
  });

  it('devrait contenir les boutons de navigation post-partie', () => {
    expect(htmlContent).toContain('id="btn-play-again"');
    expect(htmlContent).toContain('id="btn-back-to-menu"');
    expect(htmlContent).toContain('Rejouer');
    expect(htmlContent).toContain('Menu principal');
  });

  it('devrait contenir le fond (backdrop) de la modale', () => {
    expect(htmlContent).toContain('game-over-backdrop');
  });

  it('devrait avoir la modale masquée par défaut', () => {
    expect(htmlContent).toContain('id="game-over-overlay"');
    // L'overlay est masqué via style="display: none" dans le HTML
    const match = htmlContent.match(/id="game-over-overlay"[^>]*>/);
    expect(match).not.toBeNull();
    // On vérifie que le bloc autour contient style="display: none"
    const surroundingContext = htmlContent.slice(
      (match?.index ?? 0) - 100,
      (match?.index ?? 0) + 200,
    );
    expect(surroundingContext).toContain('style="display: none"');
  });
});

// ---- Tests de logique via EventBus ----

describe('Modale Game Over - Événements EventBus', () => {
  beforeEach(() => {
    // Reset EventBus listeners n'est pas nécessaire car les listeners sont ajoutés côté module
    // On test uniquement la propagation des events
  });

  it('devrait propager correctement un événement GAME_OVER via EventBus', () => {
    let capturedPayload: unknown = null;

    eventBus.on('GAME_OVER', (payload) => {
      capturedPayload = payload;
    });

    const mockPayload = { winnerId: 'p1', winnerName: 'Joueur 1' };
    eventBus.emit('GAME_OVER', mockPayload);

    expect(capturedPayload).toEqual(mockPayload);
  });

  it('devrait propager un GAME_OVER avec winnerId null (match nul)', () => {
    let capturedPayload: unknown = null;

    eventBus.on('GAME_OVER', (payload) => {
      capturedPayload = payload;
    });

    const drawPayload = { winnerId: null, winnerName: null };
    eventBus.emit('GAME_OVER', drawPayload);

    expect(capturedPayload).toEqual(drawPayload);
  });

  it('devrait propager un événement WELCOME avec un playerId', () => {
    let receivedId = '';

    eventBus.on('WELCOME', (payload) => {
      const data = payload as { playerId: string };
      receivedId = data.playerId;
    });

    eventBus.emit('WELCOME', { playerId: 'abc-123' });
    expect(receivedId).toBe('abc-123');
  });

  it('devrait propager un événement PLAYER_ELIMINATED', () => {
    let receivedElimination: unknown = null;

    eventBus.on('PLAYER_ELIMINATED', (payload) => {
      receivedElimination = payload;
    });

    eventBus.emit('PLAYER_ELIMINATED', { playerId: 'p2', killedBy: 'p1' });
    expect(receivedElimination).toEqual({ playerId: 'p2', killedBy: 'p1' });
  });
});

// ---- Tests de la modale réelle (DOM simulé par happy-dom) ----

describe('GameOverManager - affichage de la modale', () => {
  let onPlayAgain: ReturnType<typeof vi.fn<() => void>>;
  let onBackToMenu: ReturnType<typeof vi.fn<() => void>>;
  let manager: GameOverManager;

  beforeEach(() => {
    vi.useFakeTimers();
    loadIndexHtml();
    onPlayAgain = vi.fn<() => void>();
    onBackToMenu = vi.fn<() => void>();
    manager = new GameOverManager(onPlayAgain, onBackToMenu);
  });

  afterEach(() => {
    vi.useRealTimers();
  });

  it('est masquée tant qu aucune partie n est terminée', () => {
    expect(manager.isVisible()).toBe(false);
  });

  it('affiche une victoire quand le gagnant est le joueur local, et met le focus sur « Rejouer »', () => {
    manager.show({ localPlayerId: 'p1', winnerId: 'p1', winnerName: 'Alice' });
    vi.advanceTimersByTime(400);

    expect(manager.isVisible()).toBe(true);
    expect(byId('game-over-title').textContent).toBe('VICTOIRE !');
    expect(byId('game-over-winner-name').textContent).toBe('Alice');
    expect(byId('game-over-winner-badge').style.display).toBe('inline-flex');
    expect(document.querySelector('.game-over-modal')?.classList.contains('victory')).toBe(true);
    expect(document.activeElement?.id).toBe('btn-play-again');
  });

  it('affiche une défaite avec le nom du gagnant', () => {
    manager.show({ localPlayerId: 'p1', winnerId: 'p2', winnerName: 'Bob' });

    expect(byId('game-over-title').textContent).toBe('DÉFAITE...');
    expect(byId('game-over-desc').textContent).toContain('Bob a remporté la partie');
  });

  it('affiche une défaite sobre quand le nom du gagnant est inconnu', () => {
    manager.show({ localPlayerId: '', winnerId: 'p2' });

    expect(byId('game-over-desc').textContent).toBe('Tu as été éliminé.');
    expect(byId('game-over-winner-badge').style.display).toBe('none');
  });

  it('affiche un match nul sans badge de gagnant', () => {
    manager.show({ localPlayerId: 'p1', winnerId: null, winnerName: null });

    expect(byId('game-over-title').textContent).toBe('MATCH NUL');
    expect(byId('game-over-winner-badge').style.display).toBe('none');
  });

  it('« Rejouer » ferme la modale et prévient le contrôleur', () => {
    manager.show({ localPlayerId: 'p1', winnerId: 'p1' });
    click('btn-play-again');

    expect(manager.isVisible()).toBe(false);
    expect(onPlayAgain).toHaveBeenCalledOnce();
  });

  it('« Menu principal », le fond et Échap ramènent au menu', () => {
    manager.show({ localPlayerId: 'p1', winnerId: 'p1' });
    click('btn-back-to-menu');

    manager.show({ localPlayerId: 'p1', winnerId: 'p1' });
    document.querySelector<HTMLElement>('.game-over-backdrop')?.click();

    manager.show({ localPlayerId: 'p1', winnerId: 'p1' });
    document.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape' }));

    expect(onBackToMenu).toHaveBeenCalledTimes(3);
    expect(manager.isVisible()).toBe(false);
  });

  it('ignore Échap quand la modale est déjà fermée', () => {
    document.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape' }));
    expect(onBackToMenu).not.toHaveBeenCalled();
  });
});
