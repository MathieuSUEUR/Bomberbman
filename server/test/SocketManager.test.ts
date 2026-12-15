import { describe, it, expect, beforeEach, afterEach } from 'vitest';
import { WebSocket } from 'ws';
import { GameEngine } from '../src/engine/GameEngine.js';
import { SocketManager } from '../src/network/SocketManager.js';
import { ServerMessage, ClientMessage } from '@bomberman/shared';

class TestClient {
  public ws: WebSocket;
  private messages: ServerMessage[] = [];
  private waiters: Array<{ predicate: (msg: ServerMessage) => boolean; resolve: (msg: ServerMessage) => void }> = [];

  constructor(port: number) {
    this.ws = new WebSocket(`ws://localhost:${port}`);
    this.ws.on('message', (data) => {
      const msg = JSON.parse(data.toString()) as ServerMessage;
      const index = this.waiters.findIndex((w) => w.predicate(msg));
      if (index !== -1) {
        const waiter = this.waiters.splice(index, 1)[0];
        waiter.resolve(msg);
      } else {
        this.messages.push(msg);
      }
    });
  }

  public waitForOpen(): Promise<void> {
    if (this.ws.readyState === WebSocket.OPEN) return Promise.resolve();
    return new Promise((resolve, reject) => {
      this.ws.once('open', () => resolve());
      this.ws.once('error', reject);
    });
  }

  public waitForMessage(predicate: (msg: ServerMessage) => boolean): Promise<ServerMessage> {
    const existingIndex = this.messages.findIndex(predicate);
    if (existingIndex !== -1) {
      return Promise.resolve(this.messages.splice(existingIndex, 1)[0]);
    }
    return new Promise((resolve) => {
      this.waiters.push({ predicate, resolve });
    });
  }

  public clearMessages() {
    this.messages = [];
  }

  public send(msg: ClientMessage) {
    this.ws.send(JSON.stringify(msg));
  }

  public close() {
    this.ws.close();
  }

  public terminate() {
    this.ws.terminate();
  }
}

describe('SocketManager - Tests d\'intégration réseau WebSocket', () => {
  let engine: GameEngine;
  let socketManager: SocketManager;
  let port: number;
  const activeClients: TestClient[] = [];

  const createClient = async (): Promise<TestClient> => {
    const client = new TestClient(port);
    activeClients.push(client);
    await client.waitForOpen();
    return client;
  };

  beforeEach(async () => {
    engine = new GameEngine();
    socketManager = new SocketManager(0, engine);
    await socketManager.waitUntilReady();
    port = socketManager.getPort();
  });

  afterEach(async () => {
    for (const client of activeClients) {
      client.terminate();
    }
    activeClients.length = 0;
    await socketManager.close();
  });

  it('devrait envoyer un message WELCOME avec playerId à la connexion', async () => {
    const client = await createClient();
    const welcomeMsg = await client.waitForMessage((m) => m.type === 'WELCOME');

    expect(welcomeMsg.type).toBe('WELCOME');
    if (welcomeMsg.type === 'WELCOME') {
      expect(welcomeMsg.payload.playerId).toBeDefined();
      expect(typeof welcomeMsg.payload.playerId).toBe('string');
    }
  });

  it('devrait diffuser le LOBBY_STATE quand un joueur rejoint avec JOIN', async () => {
    const client = await createClient();
    await client.waitForMessage((m) => m.type === 'WELCOME');

    client.send({
      type: 'JOIN',
      payload: { name: 'Player 1' }
    });

    const lobbyMsg = await client.waitForMessage((m) => m.type === 'LOBBY_STATE');
    expect(lobbyMsg.type).toBe('LOBBY_STATE');
    if (lobbyMsg.type === 'LOBBY_STATE') {
      expect(lobbyMsg.payload.players).toHaveLength(1);
      expect(lobbyMsg.payload.players[0].name).toBe('Player 1');
      expect(lobbyMsg.payload.canStart).toBe(false);
    }
  });

  it('devrait gérer le cycle complet : 2 joueurs se connectent, se déclarent prêts et reçoivent GAME_START', async () => {
    // Client 1 se connecte
    const client1 = await createClient();
    await client1.waitForMessage((m) => m.type === 'WELCOME');

    client1.send({
      type: 'JOIN',
      payload: { name: 'Player 1' }
    });
    await client1.waitForMessage((m) => m.type === 'LOBBY_STATE');

    // Client 2 se connecte
    const client2 = await createClient();
    await client2.waitForMessage((m) => m.type === 'WELCOME');

    client2.send({
      type: 'JOIN',
      payload: { name: 'Player 2' }
    });

    // Les deux reçoivent le lobby mis à jour avec 2 joueurs
    const lobby2 = await client1.waitForMessage((m) => m.type === 'LOBBY_STATE' && m.payload.players.length === 2);
    if (lobby2.type === 'LOBBY_STATE') {
      expect(lobby2.payload.players).toHaveLength(2);
      expect(lobby2.payload.canStart).toBe(false);
    }

    // Le client 1 se met prêt
    client1.send({
      type: 'READY',
      payload: { isReady: true }
    });

    // Le client 2 se met prêt
    client2.send({
      type: 'READY',
      payload: { isReady: true }
    });

    // Les deux clients doivent recevoir GAME_START
    const [gameStart1, gameStart2] = await Promise.all([
      client1.waitForMessage((m) => m.type === 'GAME_START'),
      client2.waitForMessage((m) => m.type === 'GAME_START')
    ]);

    expect(gameStart1.type).toBe('GAME_START');
    expect(gameStart2.type).toBe('GAME_START');

    if (gameStart1.type === 'GAME_START') {
      expect(gameStart1.payload.initialState).toBeDefined();
      expect(Object.keys(gameStart1.payload.initialState.players)).toHaveLength(2);
    }
  });

  it('devrait ignorer une ACTION envoyée par un client qui n a rejoint aucun salon', async () => {
    const client = await createClient();
    await client.waitForMessage((m) => m.type === 'WELCOME');

    client.send({ type: 'ACTION', payload: { actionType: 'MOVE_UP' } });

    // Un aller-retour PING/PONG garantit que le serveur a traité l'ACTION envoyée avant
    client.send({ type: 'PING', payload: { timestamp: 1 } });
    await client.waitForMessage((m) => m.type === 'PONG');

    expect(engine.getPendingActionCount()).toBe(0);
  });

  it('devrait répondre à un message PING par un PONG', async () => {
    const client = await createClient();
    await client.waitForMessage((m) => m.type === 'WELCOME');

    const timestamp = Date.now();
    client.send({
      type: 'PING',
      payload: { timestamp }
    });

    const pongMsg = await client.waitForMessage((m) => m.type === 'PONG');
    expect(pongMsg.type).toBe('PONG');
    if (pongMsg.type === 'PONG') {
      expect(pongMsg.payload?.timestamp).toBe(timestamp);
    }
  });

  it('devrait mettre à jour le lobby lors de la déconnexion d\'un joueur', async () => {
    const client1 = await createClient();
    await client1.waitForMessage((m) => m.type === 'WELCOME');
    client1.send({ type: 'JOIN', payload: { name: 'Player 1' } });
    await client1.waitForMessage((m) => m.type === 'LOBBY_STATE');

    const client2 = await createClient();
    await client2.waitForMessage((m) => m.type === 'WELCOME');
    client2.send({ type: 'JOIN', payload: { name: 'Player 2' } });
    await client1.waitForMessage((m) => m.type === 'LOBBY_STATE' && m.payload.players.length === 2);

    // Déconnexion de client2
    client2.close();

    // client1 doit recevoir un LOBBY_STATE avec seulement 1 joueur
    const updatedLobby = await client1.waitForMessage((m) => m.type === 'LOBBY_STATE' && m.payload.players.length === 1);
    if (updatedLobby.type === 'LOBBY_STATE') {
      expect(updatedLobby.payload.players).toHaveLength(1);
      expect(updatedLobby.payload.players[0].name).toBe('Player 1');
    }
  });

  it('devrait diffuser GAME_OVER à tous les clients connectés lorsqu\'un joueur gagne la partie', async () => {
    const client1 = await createClient();
    const welcome1 = await client1.waitForMessage((m) => m.type === 'WELCOME');
    const p1Id = welcome1.type === 'WELCOME' ? welcome1.payload.playerId : '';
    client1.send({ type: 'JOIN', payload: { name: 'Player 1' } });
    await client1.waitForMessage((m) => m.type === 'LOBBY_STATE');

    const client2 = await createClient();
    const welcome2 = await client2.waitForMessage((m) => m.type === 'WELCOME');
    const p2Id = welcome2.type === 'WELCOME' ? welcome2.payload.playerId : '';
    client2.send({ type: 'JOIN', payload: { name: 'Player 2' } });
    await client1.waitForMessage((m) => m.type === 'LOBBY_STATE' && m.payload.players.length === 2);

    client1.send({ type: 'READY', payload: { isReady: true } });
    client2.send({ type: 'READY', payload: { isReady: true } });
    await client1.waitForMessage((m) => m.type === 'GAME_START');

    // On élimine p2 pour déclencher la condition de victoire de p1
    // eslint-disable-next-line @typescript-eslint/no-explicit-any
    const internalPlayers = (engine as any).players as Map<string, any>;
    internalPlayers.get(p2Id).isAlive = false;

    // Déclenchement d'un tick pour que le GameEngine détecte la fin de partie
    engine.tick();

    // Les deux clients doivent recevoir GAME_OVER avec Player 1 désigné gagnant
    const [gameOver1, gameOver2] = await Promise.all([
      client1.waitForMessage((m) => m.type === 'GAME_OVER'),
      client2.waitForMessage((m) => m.type === 'GAME_OVER')
    ]);

    expect(gameOver1.type).toBe('GAME_OVER');
    expect(gameOver2.type).toBe('GAME_OVER');
    if (gameOver1.type === 'GAME_OVER') {
      expect(gameOver1.payload.winnerId).toBe(p1Id);
      expect(gameOver1.payload.winnerName).toBe('Player 1');
    }
  });
  it('devrait réinitialiser l\'état du lobby (isReady: false) après un GAME_OVER et permettre de relancer une partie', async () => {
    const client1 = await createClient();
    await client1.waitForMessage((m) => m.type === 'WELCOME');
    client1.send({ type: 'JOIN', payload: { name: 'Player 1' } });
    await client1.waitForMessage((m) => m.type === 'LOBBY_STATE');

    const client2 = await createClient();
    const welcome2 = await client2.waitForMessage((m) => m.type === 'WELCOME');
    const p2Id = welcome2.type === 'WELCOME' ? welcome2.payload.playerId : '';
    client2.send({ type: 'JOIN', payload: { name: 'Player 2' } });
    await client1.waitForMessage((m) => m.type === 'LOBBY_STATE' && m.payload.players.length === 2);

    // Début de la partie 1
    client1.send({ type: 'READY', payload: { isReady: true } });
    client2.send({ type: 'READY', payload: { isReady: true } });
    await Promise.all([
      client1.waitForMessage((m) => m.type === 'GAME_START'),
      client2.waitForMessage((m) => m.type === 'GAME_START'),
    ]);

    client1.clearMessages();
    client2.clearMessages();

    // Fin de la partie 1 (élimination de p2)
    // eslint-disable-next-line @typescript-eslint/no-explicit-any
    const internalPlayers = (engine as any).players as Map<string, any>;
    internalPlayers.get(p2Id).isAlive = false;
    engine.tick();

    await Promise.all([
      client1.waitForMessage((m) => m.type === 'GAME_OVER'),
      client2.waitForMessage((m) => m.type === 'GAME_OVER'),
    ]);

    // Après GAME_OVER, un LOBBY_STATE réinitialisé doit être reçu (tous les joueurs avec isReady: false)
    const lobbyAfterGameOver = await client1.waitForMessage(
      (m) => m.type === 'LOBBY_STATE' && m.payload.players.length === 2 && m.payload.canStart === false,
    );
    expect(lobbyAfterGameOver.type).toBe('LOBBY_STATE');
    if (lobbyAfterGameOver.type === 'LOBBY_STATE') {
      expect(lobbyAfterGameOver.payload.players.every((p) => !p.isReady)).toBe(true);
      expect(lobbyAfterGameOver.payload.canStart).toBe(false);
    }

    // Les joueurs se redéclarent prêts pour relancer la partie
    client1.send({ type: 'READY', payload: { isReady: true } });
    client2.send({ type: 'READY', payload: { isReady: true } });

    // Une nouvelle partie doit être lancée (GAME_START)
    const [gameStart1, gameStart2] = await Promise.all([
      client1.waitForMessage((m) => m.type === 'GAME_START'),
      client2.waitForMessage((m) => m.type === 'GAME_START'),
    ]);

    expect(gameStart1.type).toBe('GAME_START');
    expect(gameStart2.type).toBe('GAME_START');
  });

  it('devrait éliminer un joueur et diffuser GAME_OVER lorsqu un joueur se déconnecte pendant la partie', async () => {
    const client1 = await createClient();
    const welcome1 = await client1.waitForMessage((m) => m.type === 'WELCOME');
    const p1Id = welcome1.type === 'WELCOME' ? welcome1.payload.playerId : '';
    client1.send({ type: 'JOIN', payload: { name: 'Player 1' } });
    await client1.waitForMessage((m) => m.type === 'LOBBY_STATE');

    const client2 = await createClient();
    const welcome2 = await client2.waitForMessage((m) => m.type === 'WELCOME');
    const p2Id = welcome2.type === 'WELCOME' ? welcome2.payload.playerId : '';
    client2.send({ type: 'JOIN', payload: { name: 'Player 2' } });
    await client1.waitForMessage((m) => m.type === 'LOBBY_STATE' && m.payload.players.length === 2);

    client1.send({ type: 'READY', payload: { isReady: true } });
    client2.send({ type: 'READY', payload: { isReady: true } });
    await Promise.all([
      client1.waitForMessage((m) => m.type === 'GAME_START'),
      client2.waitForMessage((m) => m.type === 'GAME_START'),
    ]);

    client1.clearMessages();

    // Déconnexion de client2 en pleine partie
    client2.close();

    const [eliminatedMsg, gameOverMsg] = await Promise.all([
      client1.waitForMessage((m) => m.type === 'PLAYER_ELIMINATED'),
      client1.waitForMessage((m) => m.type === 'GAME_OVER'),
    ]);

    expect(eliminatedMsg.type).toBe('PLAYER_ELIMINATED');
    if (eliminatedMsg.type === 'PLAYER_ELIMINATED') {
      expect(eliminatedMsg.payload.playerId).toBe(p2Id);
    }

    expect(gameOverMsg.type).toBe('GAME_OVER');
    if (gameOverMsg.type === 'GAME_OVER') {
      expect(gameOverMsg.payload.winnerId).toBe(p1Id);
      expect(gameOverMsg.payload.winnerName).toBe('Player 1');
    }
  });

  it('devrait répondre par une ERROR en cas de JSON mal formé', async () => {
    const client = await createClient();
    await client.waitForMessage((m) => m.type === 'WELCOME');

    client.ws.send('invalid-json{{{');
    const errorMsg = await client.waitForMessage((m) => m.type === 'ERROR');
    expect(errorMsg.type).toBe('ERROR');
    if (errorMsg.type === 'ERROR') {
      expect(errorMsg.payload.code).toBe('INVALID_JSON');
    }
  });

  it('devrait gérer CREATE_ROOM et LIST_ROOMS via WebSocket', async () => {
    const client = await createClient();
    await client.waitForMessage((m) => m.type === 'WELCOME');

    client.send({ type: 'CREATE_ROOM', payload: { name: 'Nouvelle Salle' } });
    const createdMsg = await client.waitForMessage((m) => m.type === 'ROOM_CREATED');
    expect(createdMsg.type).toBe('ROOM_CREATED');
    if (createdMsg.type === 'ROOM_CREATED') {
      expect(createdMsg.payload.roomId).toBeDefined();
      expect(createdMsg.payload.name).toBe('Nouvelle Salle');
    }

    client.send({ type: 'LIST_ROOMS' });
    const listMsg = await client.waitForMessage((m) => m.type === 'ROOM_LIST');
    expect(listMsg.type).toBe('ROOM_LIST');
    if (listMsg.type === 'ROOM_LIST') {
      expect(listMsg.payload.rooms.length).toBeGreaterThanOrEqual(1);
    }
  });

  it('devrait refuser JOIN avec ERROR si la partie est déjà en cours dans la salle', async () => {
    const client1 = await createClient();
    const client2 = await createClient();
    const clientLate = await createClient();

    client1.send({ type: 'JOIN', payload: { name: 'P1', roomId: 'SPEED-ROOM' } });
    client2.send({ type: 'JOIN', payload: { name: 'P2', roomId: 'SPEED-ROOM' } });
    await client1.waitForMessage((m) => m.type === 'LOBBY_STATE' && m.payload.players.length === 2);

    client1.send({ type: 'READY', payload: { isReady: true } });
    client2.send({ type: 'READY', payload: { isReady: true } });
    await client1.waitForMessage((m) => m.type === 'GAME_START');

    clientLate.send({ type: 'JOIN', payload: { name: 'Late', roomId: 'SPEED-ROOM' } });
    const errorMsg = await clientLate.waitForMessage((m) => m.type === 'ERROR');
    expect(errorMsg.type).toBe('ERROR');
    if (errorMsg.type === 'ERROR') {
      expect(errorMsg.payload.message).toContain('cours');
    }
  });

  it('devrait diffuser un message à tous les clients via broadcast et exposer getRoomManager', async () => {
    const client1 = await createClient();
    const client2 = await createClient();

    expect(socketManager.getRoomManager()).toBeDefined();

    socketManager.broadcast({ type: 'PONG', payload: { timestamp: 9999 } });
    const [p1, p2] = await Promise.all([
      client1.waitForMessage((m) => m.type === 'PONG'),
      client2.waitForMessage((m) => m.type === 'PONG')
    ]);
    expect(p1.type).toBe('PONG');
    expect(p2.type).toBe('PONG');
  });
});
