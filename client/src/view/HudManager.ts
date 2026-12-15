import { DEFAULT_GAME_CONFIG, type GameState } from '@bomberman/shared';
import { eventBus, type EventBus } from '../core/EventBus';
import type { ClientEvents } from '../core/events';

export interface HudData {
  timerSeconds: number;
  score: number;
  availableBombs: number;
  maxBombs: number;
  lives: number;
  maxLives: number;
}

export interface HudOptions {
  initialTimerSeconds?: number;
  initialScore?: number;
  initialBombs?: number;
  initialMaxBombs?: number;
  initialLives?: number;
  initialMaxLives?: number;
}

export class HudManager {
  private container: HTMLElement | null = null;
  private timerElement: HTMLElement | null = null;
  private scoreElement: HTMLElement | null = null;
  private bombCountElement: HTMLElement | null = null;
  private bombSlotsContainer: HTMLElement | null = null;
  private livesCountElement: HTMLElement | null = null;

  private timerSeconds: number;
  private score: number;
  private availableBombs: number;
  private maxBombs: number;
  private lives: number;
  private maxLives: number;

  private timerInterval: ReturnType<typeof setInterval> | null = null;
  private isTimerRunning = false;
  private localPlayerId: string | null = null;

  constructor(
    parent?: HTMLElement | null,
    options: HudOptions = {},
    private readonly bus: EventBus<ClientEvents> = eventBus,
  ) {
    this.timerSeconds = options.initialTimerSeconds ?? 0;
    this.score = options.initialScore ?? 0;
    this.availableBombs = options.initialBombs ?? 1;
    this.maxBombs = options.initialMaxBombs ?? 1;
    this.lives = options.initialLives ?? DEFAULT_GAME_CONFIG.startingLives;
    this.maxLives = options.initialMaxLives ?? DEFAULT_GAME_CONFIG.startingLives;

    if (typeof document !== 'undefined' && parent) {
      this.container = document.createElement('div');
      this.container.className = 'game-hud-bar';
      this.container.id = 'game-hud-bar';
      this.render();
      // Si le parent est .canvas-frame, insérer au-dessus du canvas ou dans le parent conteneur
      if (parent.classList.contains('canvas-frame') && parent.parentElement) {
        parent.parentElement.insertBefore(this.container, parent);
      } else {
        parent.appendChild(this.container);
      }
    }

    this.setupEventListeners();
  }

  private render(): void {
    if (!this.container) return;

    this.container.innerHTML = `
      <div class="hud-item hud-timer" id="hud-timer-card">
        <span class="hud-icon" aria-hidden="true">⏱️</span>
        <div class="hud-info">
          <span class="hud-label">TEMPS</span>
          <span class="hud-value" id="hud-timer-value">${this.formatTime(this.timerSeconds)}</span>
        </div>
      </div>

      <div class="hud-item hud-score" id="hud-score-card">
        <span class="hud-icon" aria-hidden="true">🏆</span>
        <div class="hud-info">
          <span class="hud-label">SCORE</span>
          <span class="hud-value" id="hud-score-value">${this.score}</span>
        </div>
      </div>

      <div class="hud-item hud-lives" id="hud-lives-card">
        <span class="hud-icon" aria-hidden="true">❤️</span>
        <div class="hud-info">
          <span class="hud-label">VIES</span>
          <span class="hud-value" id="hud-lives-value">${this.lives}</span>
        </div>
      </div>

      <div class="hud-item hud-bombs" id="hud-bombs-card">
        <span class="hud-icon" aria-hidden="true">💣</span>
        <div class="hud-info">
          <span class="hud-label">BOMBES</span>
          <div class="hud-bombs-wrapper">
            <span class="hud-value" id="hud-bombs-value">${this.availableBombs}/${this.maxBombs}</span>
            <div class="hud-bomb-slots" id="hud-bomb-slots"></div>
          </div>
        </div>
      </div>
    `;

    this.timerElement = this.container.querySelector('#hud-timer-value');
    this.scoreElement = this.container.querySelector('#hud-score-value');
    this.livesCountElement = this.container.querySelector('#hud-lives-value');
    this.bombCountElement = this.container.querySelector('#hud-bombs-value');
    this.bombSlotsContainer = this.container.querySelector('#hud-bomb-slots');

    this.updateBombSlots();
    this.updateLivesDisplay();
  }

  private updateBombSlots(): void {
    if (!this.bombSlotsContainer || typeof document === 'undefined') return;
    this.bombSlotsContainer.innerHTML = '';

    for (let i = 0; i < this.maxBombs; i++) {
      const dot = document.createElement('span');
      dot.className = `hud-bomb-dot ${i < this.availableBombs ? 'active' : 'used'}`;
      this.bombSlotsContainer.appendChild(dot);
    }
  }

  private updateLivesDisplay(): void {
    if (this.livesCountElement) {
      this.livesCountElement.textContent = String(this.lives);
    }
  }

  private setupEventListeners(): void {
    this.bus.on('HUD_UPDATE_SCORE', ({ score, delta }) => {
      if (typeof score === 'number') {
        this.setScore(score);
      } else if (typeof delta === 'number') {
        this.addScore(delta);
      }
    });

    this.bus.on('HUD_UPDATE_LIVES', ({ lives, maxLives, delta }) => {
      if (typeof maxLives === 'number') {
        this.setMaxLives(maxLives);
      }
      if (typeof lives === 'number') {
        this.setLives(lives);
      } else if (typeof delta === 'number') {
        this.setLives(this.lives + delta);
      }
    });

    this.bus.on('HUD_UPDATE_BOMBS', ({ available, max, delta }) => {
      if (typeof max === 'number') {
        this.setMaxBombs(max);
      }
      if (typeof available === 'number') {
        this.setBombs(available);
      } else if (typeof delta === 'number') {
        this.setBombs(this.availableBombs + delta);
      }
    });

    this.bus.on('HUD_TIMER_START', () => {
      this.startTimer();
    });

    this.bus.on('HUD_TIMER_STOP', () => {
      this.stopTimer();
    });

    this.bus.on('HUD_TIMER_RESET', ({ seconds }) => {
      this.resetTimer(seconds);
    });

    this.bus.on('GAME_OVER', () => {
      this.stopTimer();
    });

    // Attribution de l'ID du joueur local, pour afficher ses propres statistiques
    this.bus.on('WELCOME', ({ playerId }) => {
      this.localPlayerId = playerId;
    });

    this.bus.on('GAME_STATE_UPDATE', (state) => {
      this.handleGameState(state);
    });
  }

  public setLocalPlayerId(id: string): void {
    this.localPlayerId = id;
  }

  /**
   * Synchronise le HUD avec l'état reçu : chrono déduit du tick, et statistiques du joueur
   * local (ou du premier joueur, par exemple en mode Entraînement).
   */
  public handleGameState(state: GameState): void {
    this.setTimer(Math.floor(state.tick / DEFAULT_GAME_CONFIG.tickRate));

    const localPlayer = this.localPlayerId ? state.players[this.localPlayerId] : undefined;
    const player = localPlayer ?? Object.values(state.players)[0];
    if (!player) return;

    this.setScore(player.score);
    this.setMaxBombs(player.maxBombs);
    this.setBombs(player.bombStock);
    // Le serveur ne plafonne pas les vies (bonus EXTRA_LIFE) : le maximum affiché suit
    this.setMaxLives(Math.max(this.maxLives, player.lives));
    this.setLives(player.isAlive ? player.lives : 0);
  }

  public setTimer(seconds: number): void {
    this.timerSeconds = Math.max(0, seconds);
    if (this.timerElement) {
      this.timerElement.textContent = this.formatTime(this.timerSeconds);
    }
  }

  public startTimer(): void {
    if (this.isTimerRunning) return;
    this.isTimerRunning = true;
    if (this.timerInterval) {
      clearInterval(this.timerInterval);
    }
    this.timerInterval = setInterval(() => {
      this.setTimer(this.timerSeconds + 1);
    }, 1000);
  }

  public stopTimer(): void {
    this.isTimerRunning = false;
    if (this.timerInterval) {
      clearInterval(this.timerInterval);
      this.timerInterval = null;
    }
  }

  public resetTimer(seconds = 0): void {
    this.setTimer(seconds);
    if (this.isTimerRunning) {
      if (this.timerInterval) {
        clearInterval(this.timerInterval);
      }
      this.timerInterval = setInterval(() => {
        this.setTimer(this.timerSeconds + 1);
      }, 1000);
    }
  }

  public setScore(score: number): void {
    this.score = Math.max(0, score);
    if (this.scoreElement) {
      this.scoreElement.textContent = String(this.score);
    }
  }

  public addScore(delta: number): void {
    this.setScore(this.score + delta);
  }

  public setLives(lives: number): void {
    this.lives = Math.max(0, Math.min(this.maxLives, lives));
    this.updateLivesDisplay();
  }

  public setMaxLives(max: number): void {
    this.maxLives = Math.max(1, max);
    this.setLives(Math.min(this.lives, this.maxLives));
  }

  public loseLife(): void {
    this.setLives(this.lives - 1);
  }

  public setBombs(available: number): void {
    this.availableBombs = Math.max(0, Math.min(this.maxBombs, available));
    if (this.bombCountElement) {
      this.bombCountElement.textContent = `${this.availableBombs}/${this.maxBombs}`;
    }
    this.updateBombSlots();
  }

  public setMaxBombs(max: number): void {
    this.maxBombs = Math.max(1, max);
    this.setBombs(Math.min(this.availableBombs, this.maxBombs));
  }

  public getHudData(): HudData {
    return {
      timerSeconds: this.timerSeconds,
      score: this.score,
      availableBombs: this.availableBombs,
      maxBombs: this.maxBombs,
      lives: this.lives,
      maxLives: this.maxLives,
    };
  }

  public formatTime(totalSeconds: number): string {
    const mins = Math.floor(totalSeconds / 60);
    const secs = totalSeconds % 60;
    const formattedMins = mins < 10 ? `0${mins}` : `${mins}`;
    const formattedSecs = secs < 10 ? `0${secs}` : `${secs}`;
    return `${formattedMins}:${formattedSecs}`;
  }

  public destroy(): void {
    this.stopTimer();
    if (this.container) {
      this.container.remove();
    }
  }
}
