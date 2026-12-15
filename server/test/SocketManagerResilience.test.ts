import { describe, it, expect, beforeEach, afterEach } from 'vitest';
import { WebSocket } from 'ws';
import { MAX_CLIENT_MESSAGE_BYTES } from '@bomberman/shared';
import { SocketManager } from '../src/network/SocketManager.js';
import { TestClient } from './helpers/TestClient.js';

/**
 * Résilience de la couche réseau face à des clients malveillants ou défaillants :
 * un client ne doit jamais pouvoir faire tomber le serveur pour les autres joueurs.
 */
describe('SocketManager - résilience réseau', () => {
  let server: SocketManager;
  let port: number;
  const sockets: WebSocket[] = [];

  /** Ouvre une connexion et attend le message WELCOME. */
  async function connect(): Promise<WebSocket> {
    const ws = new WebSocket(`ws://localhost:${port}`);
    sockets.push(ws);
    await new Promise<void>((resolve, reject) => {
      ws.once('message', () => resolve());
      ws.once('error', reject);
    });
    return ws;
  }

  /** Attend la fermeture d'une connexion et retourne son code de fermeture. */
  function waitForClose(ws: WebSocket): Promise<number> {
    return new Promise((resolve) => ws.once('close', (code) => resolve(code)));
  }

  /** Vérifie que le serveur répond toujours en jouant un aller-retour PING/PONG sur une nouvelle connexion. */
  async function expectServerStillResponds(): Promise<void> {
    const ws = await connect();
    const pong = new Promise<string>((resolve) => {
      ws.on('message', (data) => {
        const message = JSON.parse(data.toString());
        if (message.type === 'PONG') resolve(message.type);
      });
    });
    ws.send(JSON.stringify({ type: 'PING', payload: { timestamp: 1 } }));
    await expect(pong).resolves.toBe('PONG');
  }

  beforeEach(async () => {
    server = new SocketManager(0);
    await server.waitUntilReady();
    port = server.getPort();
  });

  afterEach(async () => {
    for (const ws of sockets.splice(0)) ws.terminate();
    await server.close();
  });

  it('ferme la connexion d un client qui envoie une trame texte en UTF-8 invalide, sans planter le serveur', async () => {
    const attacker = await connect();
    const closed = waitForClose(attacker);

    // 0xFF n'est jamais valide en UTF-8 : la bibliothèque ws rejette la trame
    attacker.send(Buffer.from([0xff, 0xfe, 0xfd]), { binary: false });

    expect(await closed).toBe(1007);
    await expectServerStillResponds();
  });

  it('ferme la connexion d un client qui dépasse la taille maximale de message (1009)', async () => {
    const attacker = await connect();
    const closed = waitForClose(attacker);

    attacker.send('x'.repeat(MAX_CLIENT_MESSAGE_BYTES + 1));

    expect(await closed).toBe(1009);
    await expectServerStillResponds();
  });

  it('ferme la connexion d un client qui ne répond plus aux pings (heartbeat)', async () => {
    const heartbeatServer = new SocketManager(0, undefined, undefined, { heartbeatIntervalMs: 50 });
    await heartbeatServer.waitUntilReady();

    try {
      // autoPong: false simule un client dont le réseau a coupé sans fermer la connexion
      const silent = await TestClient.connect(heartbeatServer.getPort(), { autoPong: false });
      const healthy = await TestClient.connect(heartbeatServer.getPort());

      await silent.client.waitForClose();

      healthy.client.send({ type: 'PING', payload: { timestamp: 3 } });
      await expect(healthy.client.waitFor('PONG')).resolves.toMatchObject({ type: 'PONG' });
      healthy.client.close();
    } finally {
      await heartbeatServer.close();
    }
  });

  it('limite le débit des messages de salon par connexion sans bloquer le jeu ni les autres clients', async () => {
    const limitedServer = new SocketManager(0, undefined, undefined, {
      roomMessageRate: { burst: 2, perSecond: 0 },
    });
    await limitedServer.waitUntilReady();

    try {
      const spammer = await TestClient.connect(limitedServer.getPort());
      const other = await TestClient.connect(limitedServer.getPort());

      spammer.client.send({ type: 'LIST_ROOMS' });
      spammer.client.send({ type: 'LIST_ROOMS' });
      spammer.client.send({ type: 'CREATE_ROOM' });

      await spammer.client.waitFor('ROOM_LIST');
      await spammer.client.waitFor('ROOM_LIST');
      const refused = await spammer.client.waitFor('ERROR');
      expect(refused.payload.code).toBe('RATE_LIMITED');
      expect(limitedServer.getRoomManager().listRooms()).toHaveLength(1);

      // PING n'est pas concerné par le quota, et le quota est propre à chaque connexion
      spammer.client.send({ type: 'PING', payload: { timestamp: 4 } });
      await expect(spammer.client.waitFor('PONG')).resolves.toMatchObject({ type: 'PONG' });

      other.client.send({ type: 'LIST_ROOMS' });
      await expect(other.client.waitFor('ROOM_LIST')).resolves.toMatchObject({ type: 'ROOM_LIST' });

      spammer.client.close();
      other.client.close();
    } finally {
      await limitedServer.close();
    }
  });

  it('accepte toujours LEAVE, même quota épuisé, pour ne pas laisser de joueur fantôme', async () => {
    const limitedServer = new SocketManager(0, undefined, undefined, {
      roomMessageRate: { burst: 2, perSecond: 0 },
    });
    await limitedServer.waitUntilReady();

    try {
      const { client, playerId } = await TestClient.connect(limitedServer.getPort());

      client.send({ type: 'JOIN', payload: { name: 'Alice', roomId: 'FANTOME' } });
      await client.waitFor('LOBBY_STATE');
      client.send({ type: 'READY', payload: { isReady: true } });
      await client.waitFor('LOBBY_STATE');
      client.send({ type: 'READY', payload: { isReady: false } });
      await expect(client.waitFor('ERROR')).resolves.toMatchObject({ payload: { code: 'RATE_LIMITED' } });

      client.send({ type: 'LEAVE' });
      // Les messages d'une connexion sont traités dans l'ordre : le PONG prouve que LEAVE est passé
      client.send({ type: 'PING', payload: { timestamp: 5 } });
      await client.waitFor('PONG');

      expect(limitedServer.getRoomManager().getRoomByClientId(playerId)).toBeUndefined();
      client.close();
    } finally {
      await limitedServer.close();
    }
  });
});
