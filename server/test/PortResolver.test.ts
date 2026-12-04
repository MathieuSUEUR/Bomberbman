import { createServer, type Server } from 'node:net';
import { afterEach, describe, expect, it } from 'vitest';
import { findAvailablePort, isPortAvailable } from '../src/network/PortResolver.js';

/** Ouvre un serveur TCP sur le port demandé et retourne son port réel. */
function listenOn(port: number): Promise<{ server: Server; port: number }> {
  return new Promise((resolve, reject) => {
    const server = createServer();
    server.once('error', reject);
    server.listen(port, '127.0.0.1', () => {
      const address = server.address();
      if (!address || typeof address === 'string') {
        reject(new Error('Adresse de test invalide'));
        return;
      }
      resolve({ server, port: address.port });
    });
  });
}

/** Ferme un serveur TCP de test. */
function closeServer(server: Server): Promise<void> {
  return new Promise((resolve, reject) => {
    server.close((error) => (error ? reject(error) : resolve()));
  });
}

describe('PortResolver', () => {
  const opened: Server[] = [];

  afterEach(async () => {
    await Promise.all(opened.splice(0).map(closeServer));
  });

  it('détecte un port occupé puis libéré', async () => {
    const { server, port } = await listenOn(0);
    opened.push(server);

    expect(await isPortAvailable(port, '127.0.0.1')).toBe(false);

    opened.pop();
    await closeServer(server);

    expect(await isPortAvailable(port, '127.0.0.1')).toBe(true);
  });

  it('retourne le port préféré quand il est libre', async () => {
    const { server, port } = await listenOn(0);
    await closeServer(server);

    expect(await findAvailablePort(port, 3, '127.0.0.1')).toBe(port);
  });

  it('saute les ports occupés et retourne le premier port libre', async () => {
    const { server, port } = await listenOn(0);
    opened.push(server);

    const found = await findAvailablePort(port, 3, '127.0.0.1');

    expect(found).not.toBeNull();
    expect(found).not.toBe(port);
    expect(found!).toBeGreaterThanOrEqual(port + 1);
    expect(found!).toBeLessThanOrEqual(port + 2);
  });

  it("retourne null quand aucun port de la plage n'est libre", async () => {
    const { server, port } = await listenOn(0);
    opened.push(server);

    expect(await findAvailablePort(port, 1, '127.0.0.1')).toBeNull();
  });
});
