import { describe, it, expect, beforeEach, afterEach } from 'vitest';
import { SocketManager } from '../src/network/SocketManager.js';
import { TestClient } from './helpers/TestClient.js';

/**
 * Scénarios d'intégration du protocole WebSocket, joués avec de vrais clients sur un vrai serveur.
 * Ils vérifient le contrat décrit dans docs/websocket-protocol.md, message par message.
 */
describe('Protocole WebSocket - intégration client/serveur', () => {
  let server: SocketManager;
  let port: number;
  const clients: TestClient[] = [];

  /** Connecte un client et le garde pour le nettoyage. */
  async function connect(): Promise<{ client: TestClient; playerId: string }> {
    const connection = await TestClient.connect(port);
    clients.push(connection.client);
    return connection;
  }

  /** Fait entrer deux joueurs dans le salon principal et démarre la partie. */
  async function startTwoPlayerGame() {
    const alice = await connect();
    const bob = await connect();

    alice.client.send({ type: 'JOIN', payload: { name: 'Alice' } });
    await alice.client.waitFor('LOBBY_STATE', (m) => m.payload.players.length === 1);
    bob.client.send({ type: 'JOIN', payload: { name: 'Bob' } });
    await bob.client.waitFor('LOBBY_STATE', (m) => m.payload.players.length === 2);

    alice.client.send({ type: 'READY', payload: { isReady: true } });
    bob.client.send({ type: 'READY', payload: { isReady: true } });

    const [aliceStart] = await Promise.all([
      alice.client.waitFor('GAME_START'),
      bob.client.waitFor('GAME_START'),
    ]);

    return { alice, bob, initialState: aliceStart.payload.initialState };
  }

  beforeEach(async () => {
    server = new SocketManager(0);
    await server.waitUntilReady();
    port = server.getPort();
  });

  afterEach(async () => {
    for (const client of clients.splice(0)) client.close();
    await server.close();
  });

  it('A envoie MOVE_RIGHT : A et B reçoivent un GAME_STATE avec la nouvelle position de A', async () => {
    const { alice, bob, initialState } = await startTwoPlayerGame();
    const start = initialState.players[alice.playerId].position;
    const expected = { x: start.x + 1, y: start.y };

    alice.client.send({ type: 'ACTION', payload: { actionType: 'MOVE_RIGHT' } });

    const hasMoved = (state: { players: Record<string, { position: { x: number; y: number } }> }) => {
      const position = state.players[alice.playerId]?.position;
      return position?.x === expected.x && position?.y === expected.y;
    };

    // Le serveur est autoritaire : la position vient du GAME_STATE, jamais d'un calcul client
    const [seenByAlice, seenByBob] = await Promise.all([
      alice.client.waitFor('GAME_STATE', (m) => hasMoved(m.payload)),
      bob.client.waitFor('GAME_STATE', (m) => hasMoved(m.payload)),
    ]);

    expect(seenByAlice.payload.players[alice.playerId].position).toEqual(expected);
    expect(seenByBob.payload.players[alice.playerId].position).toEqual(expected);
  });

  it('A pose une bombe : B la voit dans le GAME_STATE puis reçoit BOMB_EXPLODED', async () => {
    const { alice, bob, initialState } = await startTwoPlayerGame();
    const position = initialState.players[alice.playerId].position;

    alice.client.send({ type: 'ACTION', payload: { actionType: 'PLACE_BOMB' } });

    const withBomb = await bob.client.waitFor('GAME_STATE', (m) => m.payload.bombs.length === 1);
    expect(withBomb.payload.bombs[0]).toMatchObject({ ownerId: alice.playerId, position });

    const explosion = await bob.client.waitFor('BOMB_EXPLODED');
    expect(explosion.payload.ownerId).toBe(alice.playerId);
    expect(explosion.payload.affectedCells).toContainEqual(position);
  });

  it('LEAVE dans le salon d attente : les autres joueurs reçoivent le lobby mis à jour', async () => {
    const alice = await connect();
    const bob = await connect();
    alice.client.send({ type: 'JOIN', payload: { name: 'Alice' } });
    bob.client.send({ type: 'JOIN', payload: { name: 'Bob' } });
    await alice.client.waitFor('LOBBY_STATE', (m) => m.payload.players.length === 2);

    bob.client.send({ type: 'LEAVE' });

    const lobby = await alice.client.waitFor('LOBBY_STATE', (m) => m.payload.players.length === 1);
    expect(lobby.payload.players[0].name).toBe('Alice');
  });

  it('LEAVE en pleine partie : le joueur restant gagne par forfait', async () => {
    const { alice, bob } = await startTwoPlayerGame();

    bob.client.send({ type: 'LEAVE' });

    const gameOver = await alice.client.waitFor('GAME_OVER');
    expect(gameOver.payload.winnerId).toBe(alice.playerId);
  });

  it('un nouveau joueur peut rejoindre le salon après la fin d une partie', async () => {
    const { alice, bob } = await startTwoPlayerGame();
    bob.client.send({ type: 'LEAVE' });
    await alice.client.waitFor('GAME_OVER');

    const charlie = await connect();
    charlie.client.send({ type: 'JOIN', payload: { name: 'Charlie' } });

    const lobby = await charlie.client.waitFor('LOBBY_STATE', (m) =>
      m.payload.players.some((player) => player.name === 'Charlie'),
    );
    expect(lobby.payload.players.map((player) => player.name)).toEqual(['Alice', 'Charlie']);
  });

  it('répond ERROR INVALID_MESSAGE à une action inconnue, sans couper la connexion', async () => {
    const { client } = await connect();

    client.sendRaw(JSON.stringify({ type: 'ACTION', payload: { actionType: 'TELEPORT' } }));
    const error = await client.waitFor('ERROR');
    expect(error.payload.code).toBe('INVALID_MESSAGE');

    client.send({ type: 'PING', payload: { timestamp: 7 } });
    const pong = await client.waitFor('PONG');
    expect(pong.payload?.timestamp).toBe(7);
  });

  it('répond ERROR JOIN_REFUSED quand la partie du salon est déjà en cours', async () => {
    await startTwoPlayerGame();
    const late = await connect();

    late.client.send({ type: 'JOIN', payload: { name: 'Retard' } });

    const error = await late.client.waitFor('ERROR');
    expect(error.payload.code).toBe('JOIN_REFUSED');
  });
});
