/** Hôte par défaut du serveur de jeu. */
export const DEFAULT_SERVER_HOST = 'localhost';

/** Port par défaut du serveur de jeu. */
export const DEFAULT_SERVER_PORT = 3000;

/** Nombre de ports testés par le client quand le port par défaut est occupé. */
export const DEFAULT_PORT_ATTEMPTS = 10;

export interface ServerUrlOptions {
  /** URL explicite fournie par l'environnement Vite (priorité maximale). */
  envUrl?: string;
  /** Chaîne de requête de la page, par exemple `?server=ws://localhost:3001`. */
  search?: string;
  /** Hôte à utiliser pour construire les URL candidates. */
  host?: string;
  /** Premier port testé. */
  preferredPort?: number;
  /** Nombre de ports testés. */
  attempts?: number;
}

/**
 * Construit la liste ordonnée des URL WebSocket à essayer.
 *
 * Priorités :
 * 1. URL explicite (`VITE_SERVER_URL` ou paramètre `?server=`) ;
 * 2. sinon, balayage de `preferredPort` à `preferredPort + attempts - 1`.
 *
 * Le balayage permet au client de retrouver automatiquement un serveur qui a
 * basculé sur un autre port parce que le port par défaut était occupé.
 */
export function buildServerUrls(options: ServerUrlOptions = {}): string[] {
  const envUrl = options.envUrl?.trim();
  if (envUrl) {
    return [envUrl];
  }

  const search = options.search ?? (typeof window !== 'undefined' ? window.location.search : '');
  const explicitUrl = new URLSearchParams(search).get('server')?.trim();
  if (explicitUrl) {
    return [explicitUrl];
  }

  const host = options.host ?? DEFAULT_SERVER_HOST;
  const preferredPort = options.preferredPort ?? DEFAULT_SERVER_PORT;
  const attempts = options.attempts ?? DEFAULT_PORT_ATTEMPTS;

  return Array.from({ length: attempts }, (_, offset) => `ws://${host}:${preferredPort + offset}`);
}
