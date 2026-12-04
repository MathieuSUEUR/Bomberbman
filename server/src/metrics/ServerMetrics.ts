/**
 * Compteurs exposés par les métriques serveur.
 */
export type MetricName =
  | 'clientsConnected'
  | 'clientsPeak'
  | 'messagesReceived'
  | 'messagesSent'
  | 'errors'
  | 'roomsCreated'
  | 'roomsDestroyed'
  | 'gamesStarted'
  | 'gamesFinished'
  | 'actionsAccepted'
  | 'actionsRejected'
  | 'bombsExploded'
  | 'playersEliminated'
  | 'powerUpsCollected'
  | 'ticks';

export interface ServerMetricsSnapshot {
  /** Timestamp de démarrage (ou du dernier reset) en millisecondes epoch. */
  startedAt: number;
  /** Durée de vie des métriques en millisecondes. */
  uptimeMs: number;
  /** Copie des compteurs au moment du snapshot. */
  counters: Record<MetricName, number>;
}

const METRIC_NAMES: MetricName[] = [
  'clientsConnected',
  'clientsPeak',
  'messagesReceived',
  'messagesSent',
  'errors',
  'roomsCreated',
  'roomsDestroyed',
  'gamesStarted',
  'gamesFinished',
  'actionsAccepted',
  'actionsRejected',
  'bombsExploded',
  'playersEliminated',
  'powerUpsCollected',
  'ticks',
];

function createCounters(): Record<MetricName, number> {
  return Object.fromEntries(METRIC_NAMES.map((name) => [name, 0])) as Record<MetricName, number>;
}

/**
 * Collecteur de métriques légères du serveur.
 *
 * Aucune dépendance externe : les valeurs sont conservées en mémoire et
 * exposées sous forme de snapshot immuable. L'horloge est injectable pour
 * rendre les tests déterministes.
 */
export class ServerMetrics {
  private counters: Record<MetricName, number> = createCounters();
  private startedAt: number;

  constructor(private readonly now: () => number = () => Date.now()) {
    this.startedAt = this.now();
  }

  /** Incrémente un compteur et retourne sa nouvelle valeur. */
  public increment(name: MetricName, delta = 1): number {
    this.counters[name] += delta;
    return this.counters[name];
  }

  /** Force la valeur d'un compteur (utile pour les jauges). */
  public set(name: MetricName, value: number): void {
    this.counters[name] = value;
  }

  /** Retourne la valeur courante d'un compteur. */
  public get(name: MetricName): number {
    return this.counters[name];
  }

  /** Enregistre une connexion client et met à jour le pic. */
  public clientConnected(): void {
    const current = this.increment('clientsConnected');
    if (current > this.counters.clientsPeak) {
      this.counters.clientsPeak = current;
    }
  }

  /** Enregistre une déconnexion client sans descendre sous zéro. */
  public clientDisconnected(): void {
    this.counters.clientsConnected = Math.max(0, this.counters.clientsConnected - 1);
  }

  /** Retourne une copie complète des métriques. */
  public snapshot(): ServerMetricsSnapshot {
    const now = this.now();
    return {
      startedAt: this.startedAt,
      uptimeMs: Math.max(0, now - this.startedAt),
      counters: { ...this.counters },
    };
  }

  /** Remet tous les compteurs à zéro et redémarre l'horloge. */
  public reset(): void {
    this.counters = createCounters();
    this.startedAt = this.now();
  }
}
