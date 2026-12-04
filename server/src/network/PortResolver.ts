import { createServer } from 'node:net';

/**
 * Vérifie si un port TCP est disponible en essayant de s'y lier.
 *
 * Le test se fait sur la même famille d'adresses que le serveur WebSocket
 * (double pile par défaut), afin de détecter les conflits IPv4 et IPv6.
 *
 * @param port - Le port à tester.
 * @param host - L'hôte d'écoute optionnel (utile pour les tests).
 * @returns true si le port peut être écouté, false sinon.
 */
export function isPortAvailable(port: number, host?: string): Promise<boolean> {
  return new Promise((resolve) => {
    const probe = createServer();

    probe.once('error', () => {
      resolve(false);
    });

    probe.once('listening', () => {
      probe.close(() => resolve(true));
    });

    probe.listen(port, host);
  });
}

/**
 * Cherche le premier port disponible à partir d'un port préféré.
 *
 * Parcourt `preferredPort`, `preferredPort + 1`, ... jusqu'à `maxAttempts`
 * ports. Permet au serveur de démarrer même si le port par défaut est déjà
 * pris par une autre application (Docker, autre instance, etc.).
 *
 * @param preferredPort - Le port souhaité en priorité.
 * @param maxAttempts - Le nombre de ports testés au maximum.
 * @param host - L'hôte d'écoute optionnel (utile pour les tests).
 * @returns Le premier port disponible, ou null si aucun ne l'est.
 */
export async function findAvailablePort(
  preferredPort: number,
  maxAttempts: number = 10,
  host?: string,
): Promise<number | null> {
  for (let offset = 0; offset < maxAttempts; offset++) {
    const port = preferredPort + offset;
    if (await isPortAvailable(port, host)) {
      return port;
    }
  }

  return null;
}
