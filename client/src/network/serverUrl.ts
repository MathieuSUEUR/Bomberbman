/** Hôte par défaut du serveur de jeu. */
export const DEFAULT_SERVER_HOST = 'localhost';

/** Port par défaut du serveur de jeu. */
export const DEFAULT_SERVER_PORT = 3000;

/** Nombre de ports testés par le client quand le port par défaut est occupé. */
export const DEFAULT_PORT_ATTEMPTS = 10;

/** Hôtes locaux explicitement autorisés pour le paramètre `?server=`. */
const ALLOWED_EXPLICIT_HOSTS = ['localhost', '127.0.0.1', '[::1]'] as const;

/** Format d'un nom d'hôte DNS/IPv4 valide (pas d'IPv6, géré par la liste blanche). */
const SAFE_HOSTNAME_PATTERN = /^[a-z0-9.-]+$/;

/** Format d'un port TCP valide. */
const SAFE_PORT_PATTERN = /^\d{1,5}$/;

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
  /** Nom d'hôte de la page courante, autorisé en plus des hôtes locaux. */
  pageHostname?: string;
}

/**
 * Valide et normalise une URL WebSocket fournie par un paramètre d'URL.
 *
 * Le paramètre `?server=` est contrôlable par l'utilisateur : il ne doit jamais
 * être transmis tel quel à `new WebSocket(...)` (risque de détournement de
 * connexion). Seuls les protocoles `ws:`/`wss:` et les hôtes explicitement
 * autorisés sont acceptés :
 * - `localhost`, `127.0.0.1`, `[::1]` ;
 * - le nom d'hôte de la page courante.
 *
 * L'URL retournée est reconstruite à partir de composants validés (liste
 * blanche + format), et non à partir de la chaîne brute.
 *
 * @param rawUrl - La valeur brute du paramètre `?server=`.
 * @param pageHostname - Le nom d'hôte de la page courante (optionnel).
 * @returns L'URL normalisée si elle est sûre, `null` sinon.
 */
export function sanitizeExplicitUrl(
  rawUrl: string | null | undefined,
  pageHostname?: string,
): string | null {
  const candidate = rawUrl?.trim();
  if (!candidate) {
    return null;
  }

  let parsed: URL;
  try {
    parsed = new URL(candidate);
  } catch {
    return null;
  }

  if (parsed.protocol !== 'ws:' && parsed.protocol !== 'wss:') {
    return null;
  }

  // Un identifiant ou un mot de passe dans l'URL n'a aucune raison d'être.
  if (parsed.username || parsed.password) {
    return null;
  }

  const hostname = parsed.hostname.toLowerCase();
  const trustedPageHostname = pageHostname?.trim().toLowerCase();
  const isLocalHost = ALLOWED_EXPLICIT_HOSTS.some((allowed) => allowed === hostname);
  const isPageHost =
    !!trustedPageHostname &&
    SAFE_HOSTNAME_PATTERN.test(hostname) &&
    hostname === trustedPageHostname;

  if (!isLocalHost && !isPageHost) {
    return null;
  }

  if (parsed.port && !SAFE_PORT_PATTERN.test(parsed.port)) {
    return null;
  }

  // Reconstruction à partir de littéraux validés : la chaîne brute n'est jamais réutilisée.
  const protocol = parsed.protocol === 'wss:' ? 'wss' : 'ws';
  const safeHost = isLocalHost
    ? (ALLOWED_EXPLICIT_HOSTS.find((allowed) => allowed === hostname) ?? DEFAULT_SERVER_HOST)
    : (trustedPageHostname ?? DEFAULT_SERVER_HOST);
  const safePort = parsed.port ? `:${Number(parsed.port)}` : '';

  return `${protocol}://${safeHost}${safePort}`;
}

/**
 * Construit la liste ordonnée des URL WebSocket à essayer.
 *
 * Priorités :
 * 1. URL explicite (`VITE_SERVER_URL` ou paramètre `?server=` validé) ;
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
  const pageHostname =
    options.pageHostname ?? (typeof window !== 'undefined' ? window.location.hostname : undefined);
  const explicitUrl = sanitizeExplicitUrl(new URLSearchParams(search).get('server'), pageHostname);
  if (explicitUrl) {
    return [explicitUrl];
  }

  const host = options.host ?? DEFAULT_SERVER_HOST;
  const preferredPort = options.preferredPort ?? DEFAULT_SERVER_PORT;
  const attempts = options.attempts ?? DEFAULT_PORT_ATTEMPTS;

  return Array.from({ length: attempts }, (_, offset) => `ws://${host}:${preferredPort + offset}`);
}
