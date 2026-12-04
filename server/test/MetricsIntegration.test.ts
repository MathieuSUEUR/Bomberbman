import { describe, it, expect, afterEach, vi } from 'vitest';
import { WebSocket } from 'ws';
import { GameEngine } from '../src/engine/GameEngine.js';
import { Room } from '../src/network/Room.js';
import { RoomManager } from '../src/network/RoomManager.js';
import { SocketManager } from '../src/network/SocketManager.js';
import { ServerMetrics } from '../src/metrics/ServerMetrics.js';

function makeMockWs() {
  return {
    readyState: WebSocket.OPEN,
    send: vi.fn(),
  } as unknown as WebSocket;
}

describe('Métriques - intégration Room / RoomManager', () => {
  it('compte les événements du moteur d une Room', () => {
    const metrics = new ServerMetrics();
    const room = new Room('metrics-room', 'Metrics', undefined, false, 4, metrics);

    room.engine.emit('tick', room.engine.obtenirEtatActuel());
    room.engine.emit('bombExploded', {
      bombId: 'b1',
      ownerId: 'p1',
      position: { x: 1, y: 1 },
      affectedCells: [],
    });
    room.engine.emit('playerEliminated', { playerId: 'p1' });
    room.engine.emit('powerUpCollected', {
      playerId: 'p1',
      powerUp: { id: 'pu-1', position: { x: 1, y: 1 }, type: 'EXTRA_BOMB' },
    });
    room.engine.emit('gameOver', { winnerId: 'p1', winnerName: 'Alice', scores: [] });

    expect(metrics.get('ticks')).toBe(1);
    expect(metrics.get('bombsExploded')).toBe(1);
    expect(metrics.get('playersEliminated')).toBe(1);
    expect(metrics.get('powerUpsCollected')).toBe(1);
    expect(metrics.get('gamesFinished')).toBe(1);

    room.destroy();
  });

  it('compte un démarrage de partie', () => {
    const metrics = new ServerMetrics();
    const room = new Room('start-room', 'Start', undefined, false, 4, metrics);

    room.addPlayer('p1', makeMockWs(), 'Alice');
    room.addPlayer('p2', makeMockWs(), 'Bob');

    room.setPlayerReady('p1', true);
    room.setPlayerReady('p2', true);
    room.engine.stopGameLoop();

    expect(metrics.get('gamesStarted')).toBe(1);

    room.destroy();
  });

  it('compte les créations et destructions de salles', () => {
    const metrics = new ServerMetrics();
    const roomManager = new RoomManager(metrics);

    roomManager.createRoom({ id: 'M1' });
    expect(metrics.get('roomsCreated')).toBe(1);

    roomManager.joinRoom('c1', makeMockWs(), 'Alice', 'M1');
    roomManager.leaveRoom('c1');

    expect(metrics.get('roomsDestroyed')).toBe(1);
    roomManager.destroyAll();
  });
});

describe('Métriques - intégration SocketManager', () => {
  let socketManager: SocketManager;

  afterEach(async () => {
    if (socketManager) {
      await socketManager.close();
    }
  });

  it('compte connexions, messages et erreurs', async () => {
    const metrics = new ServerMetrics();
    socketManager = new SocketManager(0, new GameEngine(), metrics);
    await socketManager.waitUntilReady();

    const ws = new WebSocket(`ws://localhost:${socketManager.getPort()}`);

    const welcomePromise = new Promise<void>((resolve) => {
      ws.on('message', function onMessage(data) {
        const message = JSON.parse(data.toString());
        if (message.type === 'WELCOME') {
          ws.off('message', onMessage);
          resolve();
        }
      });
    });
    await new Promise<void>((resolve, reject) => {
      ws.once('open', () => resolve());
      ws.once('error', reject);
    });
    await welcomePromise;

    expect(metrics.get('clientsConnected')).toBe(1);
    expect(metrics.get('clientsPeak')).toBe(1);
    expect(metrics.get('messagesSent')).toBe(1);

    const pongPromise = new Promise<void>((resolve) => {
      ws.on('message', function onMessage(data) {
        const message = JSON.parse(data.toString());
        if (message.type === 'PONG') {
          ws.off('message', onMessage);
          resolve();
        }
      });
    });
    ws.send(JSON.stringify({ type: 'PING', payload: { timestamp: 1 } }));
    await pongPromise;

    expect(metrics.get('messagesReceived')).toBe(1);
    expect(metrics.get('messagesSent')).toBe(2);

    ws.send('not-json{{{');
    await vi.waitFor(() => {
      expect(metrics.get('errors')).toBe(1);
    });

    await new Promise<void>((resolve) => {
      ws.once('close', () => resolve());
      ws.close();
    });
    await vi.waitFor(() => {
      expect(metrics.get('clientsConnected')).toBe(0);
    });
    expect(metrics.get('clientsPeak')).toBe(1);
  });
});
