import { GameEngine } from './engine/GameEngine.js';
import { SocketManager } from './network/SocketManager.js';
import { ServerMetrics } from './metrics/ServerMetrics.js';
import { findAvailablePort } from './network/PortResolver.js';

// Port préféré : variable d'environnement PORT (Docker), 3000 par défaut.
// Si ce port est déjà pris (Docker, autre projet, instance précédente), le
// serveur bascule automatiquement sur le port libre suivant.
const PREFERRED_PORT = Number(process.env.PORT) || 3000;
const MAX_PORT_ATTEMPTS = 10;

const port = await findAvailablePort(PREFERRED_PORT, MAX_PORT_ATTEMPTS);

if (port === null) {
  console.error(
    `Aucun port disponible entre ${PREFERRED_PORT} et ${PREFERRED_PORT + MAX_PORT_ATTEMPTS - 1}. ` +
      'Libérez un port ou définissez la variable PORT.',
  );
  process.exit(1);
}

if (port !== PREFERRED_PORT) {
  console.warn(
    `Port ${PREFERRED_PORT} indisponible (déjà utilisé), le serveur écoute sur le port ${port}.`,
  );
}

/**
 * Collecteur de métriques partagé par la couche réseau et les salles.
 * La boucle de jeu est désormais portée par chaque GameEngine (une par salle),
 * ce qui évite tout tick en double.
 */
const metrics = new ServerMetrics();
const engine = new GameEngine();
const socketManager = new SocketManager(port, engine, metrics);

/**
 * Arrêt propre du serveur (docker stop / Ctrl+C).
 * Dans un conteneur, node est le PID 1 et ignore SIGTERM s'il n'est pas géré explicitement.
 */
async function shutdown(signal: NodeJS.Signals) {
  console.info(`Signal ${signal} reçu, arrêt du serveur...`);
  await socketManager.close();
  process.exit(0);
}

process.on('SIGTERM', shutdown);
process.on('SIGINT', shutdown);

/**
 * Exposition des métriques pour l'observabilité (supervision, tests de charge).
 * Format JSON simple, sans dépendance externe.
 */
process.on('message', (message: unknown) => {
  if (message === 'metrics') {
    console.info(JSON.stringify(metrics.snapshot()));
  }
});
