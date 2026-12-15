import { describe, it, expect, beforeEach, afterEach, vi } from 'vitest';
import { EventBus } from '../src/core/EventBus';
import type { ClientEvents } from '../src/core/events';
import { SocketManager } from '../src/network/SocketManager';
import { FakeWebSocket } from './helpers/FakeWebSocket';
import { createGameState } from './helpers/fixtures';

describe('Client SocketManager - couche réseau du client', () => {
  let bus: EventBus<ClientEvents>;
  let socketManager: SocketManager;
  let socket: FakeWebSocket;

  beforeEach(() => {
    FakeWebSocket.reset();
    vi.stubGlobal('WebSocket', FakeWebSocket);
    bus = new EventBus<ClientEvents>();
    socketManager = new SocketManager('ws://localhost:3000', bus);
    socket = FakeWebSocket.latest();
    socket.open();
  });

  afterEach(() => {
    vi.useRealTimers();
    vi.unstubAllGlobals();
  });

  /** Démarre une partie côté serveur pour que le client accepte d'envoyer des actions. */
  function startGame(): void {
    socket.receive({ type: 'GAME_START', payload: { initialState: createGameState() } });
  }

  it('émet SERVER_STATUS à l ouverture, sur erreur et à la fermeture', () => {
    const statuses: boolean[] = [];
    bus.on('SERVER_STATUS', ({ connected }) => statuses.push(connected));

    socket.onerror?.();
    socket.onclose?.();

    expect(statuses).toEqual([false, false]);
    expect(socketManager.isConnected()).toBe(false);
  });

  it('indique la connexion ouverte', () => {
    expect(socketManager.isConnected()).toBe(true);
  });

  it('envoie JOIN avec le pseudo et le code de salon', () => {
    bus.emit('JOIN_LOBBY', { name: 'SuperPlayer', roomId: 'ROOM-1234' });

    expect(socket.sentMessages()).toEqual([
      { type: 'JOIN', payload: { name: 'SuperPlayer', roomId: 'ROOM-1234' } },
    ]);
  });

  it('envoie JOIN sans roomId pour rejoindre le salon principal', () => {
    bus.emit('JOIN_LOBBY', { name: 'SuperPlayer' });

    expect(socket.sentMessages()).toEqual([{ type: 'JOIN', payload: { name: 'SuperPlayer' } }]);
  });

  it('envoie READY lors de SET_READY', () => {
    bus.emit('SET_READY', { isReady: true });

    expect(socket.sentMessages()).toEqual([{ type: 'READY', payload: { isReady: true } }]);
  });

  it('envoie LEAVE et cesse d envoyer des actions quand le joueur quitte le salon', () => {
    startGame();
    bus.emit('LEAVE_ROOM');
    bus.emit('USER_ACTION', { type: 'PLACE_BOMB' });

    expect(socket.sentMessages()).toEqual([{ type: 'LEAVE' }]);
  });

  it('envoie PLACE_BOMB pendant une partie', () => {
    startGame();
    bus.emit('USER_ACTION', { type: 'PLACE_BOMB' });

    expect(socket.sentMessages()).toEqual([{ type: 'ACTION', payload: { actionType: 'PLACE_BOMB' } }]);
  });

  it('n envoie aucune bombe hors partie (menu, lobby)', () => {
    bus.emit('USER_ACTION', { type: 'PLACE_BOMB' });

    expect(socket.sentMessages()).toEqual([]);
  });

  it('envoie un déplacement par tick tant que la touche est enfoncée, en respectant la priorité', () => {
    vi.useFakeTimers();
    startGame();

    bus.emit('USER_ACTION', { type: 'MOVE_START', direction: 'RIGHT' });
    vi.advanceTimersByTime(50);
    bus.emit('USER_ACTION', { type: 'MOVE_START', direction: 'UP' });
    vi.advanceTimersByTime(50);
    bus.emit('USER_ACTION', { type: 'MOVE_END', direction: 'UP' });
    bus.emit('USER_ACTION', { type: 'MOVE_END', direction: 'RIGHT' });
    vi.advanceTimersByTime(200);

    expect(socket.sentMessages()).toEqual([
      { type: 'ACTION', payload: { actionType: 'MOVE_RIGHT' } },
      { type: 'ACTION', payload: { actionType: 'MOVE_UP' } },
    ]);
  });

  it('arrête la boucle de déplacement à la fin de la partie', () => {
    vi.useFakeTimers();
    startGame();
    bus.emit('USER_ACTION', { type: 'MOVE_START', direction: 'DOWN' });

    socket.receive({ type: 'GAME_OVER', payload: { winnerId: null } });
    vi.advanceTimersByTime(500);

    expect(socket.sentMessages()).toEqual([]);
  });

  it('propage WELCOME et mémorise l identifiant du joueur', () => {
    const welcomes: string[] = [];
    bus.on('WELCOME', ({ playerId }) => welcomes.push(playerId));

    socket.receive({ type: 'WELCOME', payload: { playerId: 'player-test-id' } });

    expect(welcomes).toEqual(['player-test-id']);
    expect(socketManager.getPlayerId()).toBe('player-test-id');
  });

  it('traduit les messages serveur en événements du bus', () => {
    const received: string[] = [];
    bus.on('LOBBY_STATE', () => received.push('LOBBY_STATE'));
    bus.on('GAME_START', () => received.push('GAME_START'));
    bus.on('GAME_STATE_UPDATE', () => received.push('GAME_STATE_UPDATE'));
    bus.on('BOMB_EXPLODED', () => received.push('BOMB_EXPLODED'));
    bus.on('PLAYER_ELIMINATED', () => received.push('PLAYER_ELIMINATED'));
    bus.on('GAME_OVER', () => received.push('GAME_OVER'));
    bus.on('SERVER_ERROR', () => received.push('SERVER_ERROR'));

    socket.receive({ type: 'LOBBY_STATE', payload: { players: [], canStart: false } });
    startGame();
    socket.receive({ type: 'GAME_STATE', payload: createGameState({ tick: 1 }) });
    socket.receive({
      type: 'BOMB_EXPLODED',
      payload: { bombId: 'b1', ownerId: 'p1', position: { x: 1, y: 1 }, affectedCells: [] },
    });
    socket.receive({ type: 'PLAYER_ELIMINATED', payload: { playerId: 'p2' } });
    socket.receive({ type: 'GAME_OVER', payload: { winnerId: 'p1', winnerName: 'Alice' } });
    socket.receive({ type: 'ERROR', payload: { message: 'Salle complète', code: 'JOIN_REFUSED' } });
    socket.receive({ type: 'PONG', payload: { timestamp: 1 } });

    expect(received).toEqual([
      'LOBBY_STATE',
      'GAME_START',
      'GAME_STATE_UPDATE',
      'BOMB_EXPLODED',
      'PLAYER_ELIMINATED',
      'GAME_OVER',
      'SERVER_ERROR',
    ]);
  });

  it('ignore sans planter un message mal formé ou non conforme au protocole', () => {
    const states = vi.fn();
    bus.on('GAME_STATE_UPDATE', states);
    vi.spyOn(console, 'warn').mockImplementation(() => {});

    expect(() => socket.onmessage?.({ data: 'not-valid-json{{{' })).not.toThrow();
    socket.receive({ type: 'GAME_STATE', payload: { grid: 'pas une grille' } });

    expect(states).not.toHaveBeenCalled();
  });

  it('n envoie rien quand la connexion est fermée', () => {
    socket.readyState = FakeWebSocket.CLOSED;
    bus.emit('SET_READY', { isReady: true });

    expect(socket.sent).toEqual([]);
  });
});
