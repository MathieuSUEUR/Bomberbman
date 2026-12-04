import { GameEngine } from './engine/GameEngine.js';
import { SocketManager } from './network/SocketManager.js';
import { ServerMetrics } from './metrics/ServerMetrics.js';

// Port d'écoute : variable d'environnement PORT (Docker), 3000 par défaut (port attendu par le client)
const PORT = Number(process.env.PORT) || 3000;

/**
 * Collecteur de métriques partagé par la couche réseau et les salles.
 * La boucle de jeu est désormais portée par chaque GameEngine (une par salle),
 * ce qui évite tout tick en double.
 */
const metrics = new ServerMetrics();
const engine = new GameEngine();
const socketManager = new SocketManager(PORT, engine, metrics);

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
