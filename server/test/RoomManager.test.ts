import { describe, it, expect, beforeEach, afterEach, vi } from 'vitest';
import { WebSocket } from 'ws';
import { RoomManager } from '../src/network/RoomManager.js';
import { Room } from '../src/network/Room.js';
import { GameEngine } from '../src/engine/GameEngine.js';

describe('Room - Tests unitaires de la classe Room', () => {
  let room: Room;
  let mockWs: WebSocket;
  let sentData: string[];

  beforeEach(() => {
    sentData = [];
    mockWs = {
      readyState: WebSocket.OPEN,
      send: vi.fn((data: string) => {
        sentData.push(data);
      })
    } as unknown as WebSocket;

    room = new Room('test-room', 'Salle de test');
  });

  afterEach(() => {
    room.destroy();
  });

  it('devrait initialiser correctement la salle avec valeurs par défaut ou personnalisées', () => {
    expect(room.id).toBe('test-room');
    expect(room.name).toBe('Salle de test');
    expect(room.isPermanent).toBe(false);
    expect(room.maxPlayers).toBe(4);
    expect(room.isEmpty()).toBe(true);
    expect(room.canJoin()).toBe(true);

    const defaultRoom = new Room('default');
    expect(defaultRoom.name).toBe('Salon Principal');

    const randomRoom = new Room('ABC');
    expect(randomRoom.name).toBe('Salon ABC');
  });

  it('devrait ajouter un joueur et diffuser le LOBBY_STATE', () => {
    const added = room.addPlayer('p1', mockWs, 'Alice');
    expect(added).toBe(true);
    expect(room.getLobbyPlayers().length).toBe(1);
    expect(room.isEmpty()).toBe(false);

    expect(mockWs.send).toHaveBeenCalled();
    const lastMsg = JSON.parse(sentData[sentData.length - 1]);
    expect(lastMsg.type).toBe('LOBBY_STATE');
    expect(lastMsg.payload.roomId).toBe('test-room');
    expect(lastMsg.payload.players[0].name).toBe('Alice');
  });

  it('devrait refuser addPlayer si canJoin est faux', () => {
    const fullRoom = new Room('full', 'Pleine', new GameEngine(), false, 1);
    expect(fullRoom.addPlayer('p1', mockWs, 'Alice')).toBe(true);
    // 2ème joueur alors que maxPlayers = 1 -> canJoin est faux
    expect(fullRoom.addPlayer('p2', mockWs, 'Bob')).toBe(false);
  });

  it('devrait retirer un joueur et mettre à jour le lobby', () => {
    room.addPlayer('p1', mockWs, 'Alice');
    room.removePlayer('p1');
    expect(room.getLobbyPlayers().length).toBe(0);
    expect(room.isEmpty()).toBe(true);
  });

  it('devrait déconnecter le joueur du GameEngine si une partie est en cours lors du retrait', () => {
    const engine = room.engine;
    // Forcer le status en IN_PROGRESS
    (engine as unknown as { status: string }).status = 'IN_PROGRESS';
    const spyDeconnecter = vi.spyOn(engine, 'disconnectPlayer');

    room.addPlayer('p1', mockWs, 'Alice');
    room.removePlayer('p1');

    expect(spyDeconnecter).toHaveBeenCalledWith('p1');
  });

  it('devrait modifier l état prêt d un joueur et tenter de lancer la partie', () => {
    room.addPlayer('p1', mockWs, 'Alice');
    room.setPlayerReady('p1', true);
    expect(room.getLobbyPlayers()[0].isReady).toBe(true);

    // Joueur inconnu : ne doit rien faire
    room.setPlayerReady('unknown', true);
  });

  it('devrait lancer la partie quand 2 joueurs sont prêts', () => {
    const ws2 = {
      readyState: WebSocket.OPEN,
      send: vi.fn()
    } as unknown as WebSocket;

    room.addPlayer('p1', mockWs, 'Alice');
    room.addPlayer('p2', ws2, 'Bob');

    room.setPlayerReady('p1', true);
    expect(room.engine.getState().status).toBe('WAITING');

    room.setPlayerReady('p2', true);
    expect(room.engine.getState().status).toBe('IN_PROGRESS');
  });

  it('devrait réinitialiser l engine si checkGameStart est déclenché après FINISHED', () => {
    const ws2 = {
      readyState: WebSocket.OPEN,
      send: vi.fn()
    } as unknown as WebSocket;

    room.addPlayer('p1', mockWs, 'Alice');
    room.addPlayer('p2', ws2, 'Bob');

    (room.engine as unknown as { status: string }).status = 'FINISHED';
    const spyReset = vi.spyOn(room.engine, 'reset');

    room.setPlayerReady('p1', true);
    room.setPlayerReady('p2', true);

    expect(spyReset).toHaveBeenCalled();
  });

  it('devrait transmettre les actions au GameEngine pendant une partie', () => {
    room.addPlayer('p1', mockWs, 'Alice');
    room.addPlayer('p2', mockWs, 'Bob');
    room.setPlayerReady('p1', true);
    room.setPlayerReady('p2', true);
    const spyAction = vi.spyOn(room.engine, 'enqueueAction');

    room.handleAction('p1', 'MOVE_UP');

    expect(spyAction).toHaveBeenCalledWith({ playerId: 'p1', actionType: 'MOVE_UP' });
  });

  it('ignore les actions envoyées depuis le lobby (elles s exécuteraient au premier tick)', () => {
    room.addPlayer('p1', mockWs, 'Alice');
    const spyAction = vi.spyOn(room.engine, 'enqueueAction');

    room.handleAction('p1', 'PLACE_BOMB');

    expect(spyAction).not.toHaveBeenCalled();
    expect(room.engine.getPendingActionCount()).toBe(0);
  });

  it('devrait propager les événements du GameEngine aux clients', () => {
    room.addPlayer('p1', mockWs, 'Alice');
    sentData = [];

    room.engine.emit('bombExploded', { bombId: 'b1', x: 1, y: 1, affectedCells: [] });
    expect(sentData.some((d) => JSON.parse(d).type === 'BOMB_EXPLODED')).toBe(true);

    room.engine.emit('playerEliminated', { playerId: 'p1' });
    expect(sentData.some((d) => JSON.parse(d).type === 'PLAYER_ELIMINATED')).toBe(true);

    room.engine.emit('gameOver', { winnerId: 'p1', winnerName: 'Alice', scores: [] });
    expect(sentData.some((d) => JSON.parse(d).type === 'GAME_OVER')).toBe(true);
  });

  it('devrait ignorer l envoi de messages si le WebSocket n est pas ouvert', () => {
    const closedWs = {
      readyState: WebSocket.CLOSED,
      send: vi.fn()
    } as unknown as WebSocket;

    room.addPlayer('p2', closedWs, 'Bob');
    room.broadcast({ type: 'PONG', payload: { timestamp: 123 } });
    expect(closedWs.send).not.toHaveBeenCalled();
  });

  it('devrait générer un getSummary complet', () => {
    room.addPlayer('p1', mockWs, 'Alice');
    const summary = room.getSummary();
    expect(summary.id).toBe('test-room');
    expect(summary.name).toBe('Salle de test');
    expect(summary.playerCount).toBe(1);
    expect(summary.maxPlayers).toBe(4);
    expect(summary.canJoin).toBe(true);
    expect(summary.status).toBe('WAITING');
  });
});

describe('RoomManager - Tests unitaires du gestionnaire de salles', () => {
  let roomManager: RoomManager;
  let mockWs: WebSocket;

  beforeEach(() => {
    roomManager = new RoomManager();
    mockWs = {
      readyState: WebSocket.OPEN,
      send: vi.fn()
    } as unknown as WebSocket;
  });

  afterEach(() => {
    roomManager.destroyAll();
  });

  it('devrait créer une salle personnalisée ou par défaut', () => {
    const defaultRoom = roomManager.getOrCreateRoom('default', 'Salon Principal', undefined, true);
    expect(defaultRoom.id).toBe('default');
    expect(defaultRoom.isPermanent).toBe(true);

    const customRoom = roomManager.createRoom({ id: 'VIP', name: 'Salon VIP' });
    expect(customRoom.id).toBe('VIP');
    expect(customRoom.name).toBe('Salon VIP');

    const randomRoom = roomManager.createRoom();
    expect(randomRoom.id.startsWith('ROOM-')).toBe(true);
  });

  it('devrait retourner la salle par défaut via getDefaultRoom', () => {
    roomManager.getOrCreateRoom('default', 'Salon Principal', undefined, true);
    expect(roomManager.getDefaultRoom()?.id).toBe('default');
  });

  it('devrait lister toutes les salles actives', () => {
    roomManager.getOrCreateRoom('default', 'Salon Principal', undefined, true);
    roomManager.createRoom({ id: 'R1', name: 'Salle 1' });
    const list = roomManager.listRooms();
    expect(list.length).toBe(2);
    expect(list.map((r) => r.id)).toContain('default');
    expect(list.map((r) => r.id)).toContain('R1');
  });

  it('devrait faire quitter automatiquement l ancienne salle lors d un changement de salle', () => {
    const join1 = roomManager.joinRoom('c1', mockWs, 'Alice', 'ROOM-1');
    expect(join1.success).toBe(true);
    expect(roomManager.getRoomByClientId('c1')?.id).toBe('ROOM-1');

    const join2 = roomManager.joinRoom('c1', mockWs, 'Alice', 'ROOM-2');
    expect(join2.success).toBe(true);
    expect(roomManager.getRoomByClientId('c1')?.id).toBe('ROOM-2');
    // ROOM-1 est supprimée car elle est devenue vide et n est pas permanente
    expect(roomManager.getRoom('ROOM-1')).toBeUndefined();
  });

  it('devrait refuser l entrée dans une salle pleine', () => {
    const room = roomManager.getOrCreateRoom('FULL', 'Salle Pleine');
    for (let i = 1; i <= 4; i++) {
      expect(roomManager.joinRoom(`p${i}`, mockWs, `Joueur ${i}`, 'FULL').success).toBe(true);
    }
    expect(room.getLobbyPlayers().length).toBe(4);

    const fifth = roomManager.joinRoom('p5', mockWs, 'Joueur 5', 'FULL');
    expect(fifth.success).toBe(false);
    expect(fifth.reason).toContain('complète');
  });

  it('devrait refuser l entrée si la partie est en cours', () => {
    const room = roomManager.getOrCreateRoom('IN_GAME', 'En jeu');
    (room.engine as unknown as { status: string }).status = 'IN_PROGRESS';

    const res = roomManager.joinRoom('c1', mockWs, 'Alice', 'IN_GAME');
    expect(res.success).toBe(false);
    expect(res.reason).toContain('cours');
  });

  it('devrait gérer leaveRoom pour un client inexistant ou déconnecté', () => {
    expect(roomManager.leaveRoom('unknown')).toBeUndefined();
    expect(roomManager.getRoomByClientId('unknown')).toBeUndefined();
  });

  it('ne devrait jamais supprimer la salle par défaut même vide', () => {
    roomManager.getOrCreateRoom('default', 'Salon Principal', undefined, true);
    roomManager.joinRoom('c1', mockWs, 'Alice', 'default');
    roomManager.leaveRoom('c1');

    expect(roomManager.getRoom('default')).toBeDefined();
  });

  it('devrait retourner une erreur si room.addPlayer échoue lors du joinRoom', () => {
    const room = roomManager.getOrCreateRoom('FAIL-ROOM', 'Salle Fail');
    vi.spyOn(room, 'addPlayer').mockReturnValueOnce(false);
    const res = roomManager.joinRoom('c1', mockWs, 'Bob', 'FAIL-ROOM');
    expect(res.success).toBe(false);
    expect(res.reason).toBe('Impossible de rejoindre la salle.');
  });

  it('devrait retourner undefined lors de leaveRoom si la salle est introuvable dans la map des rooms', () => {
    // eslint-disable-next-line @typescript-eslint/no-explicit-any
    (roomManager as any).clientRoomMap.set('orphan-client', 'GHOST-ROOM');
    expect(roomManager.leaveRoom('orphan-client')).toBeUndefined();
  });

  it('devrait détruire toutes les salles lors de destroyAll', () => {
    roomManager.getOrCreateRoom('default', 'Salon Principal', undefined, true);
    roomManager.createRoom({ id: 'R1' });
    roomManager.createRoom({ id: 'R2' });

    roomManager.destroyAll();
    expect(roomManager.listRooms().length).toBe(0);
  });
});

describe('RoomManager - Limite de salons et réouverture après une partie', () => {
  const openSocket = (): WebSocket =>
    ({ readyState: WebSocket.OPEN, send: vi.fn() }) as unknown as WebSocket;

  it('refuse un nouveau salon quand la limite est atteinte par des salons occupés', () => {
    const roomManager = new RoomManager(undefined, { maxRooms: 2 });
    roomManager.getOrCreateRoom('default', 'Salon Principal', undefined, true);
    expect(roomManager.joinRoom('c1', openSocket(), 'Alice', 'SALON-1').success).toBe(true);

    const refused = roomManager.joinRoom('c2', openSocket(), 'Bob', 'SALON-2');

    expect(refused).toMatchObject({ success: false, code: 'ROOM_LIMIT_REACHED' });
    expect(roomManager.listRooms()).toHaveLength(2);
    roomManager.destroyAll();
  });

  it('libère les salons vides jamais rejoints, une fois le délai de grâce écoulé', () => {
    vi.useFakeTimers({ now: 0 });
    try {
      const roomManager = new RoomManager(undefined, { maxRooms: 2, emptyRoomGraceMs: 30_000 });
      roomManager.getOrCreateRoom('default', 'Salon Principal', undefined, true);
      roomManager.createRoom({ id: 'ABANDONNE' });

      // Tout juste créé : son créateur doit encore pouvoir le rejoindre
      vi.setSystemTime(29_999);
      expect(roomManager.hasCapacityForNewRoom()).toBe(false);
      expect(roomManager.getRoom('ABANDONNE')).toBeDefined();

      vi.setSystemTime(30_000);
      expect(roomManager.hasCapacityForNewRoom()).toBe(true);
      expect(roomManager.getRoom('ABANDONNE')).toBeUndefined();
      expect(roomManager.getDefaultRoom()).toBeDefined();
      roomManager.destroyAll();
    } finally {
      vi.useRealTimers();
    }
  });

  it('refuse de créer un salon avec un identifiant déjà pris au lieu de l écraser', () => {
    const roomManager = new RoomManager();
    const original = roomManager.createRoom({ id: 'UNIQUE' });
    roomManager.joinRoom('c1', openSocket(), 'Alice', 'UNIQUE');

    expect(() => roomManager.createRoom({ id: 'UNIQUE' })).toThrow(/existe déjà/);
    expect(roomManager.getRoom('UNIQUE')).toBe(original);
    expect(roomManager.getRoomByClientId('c1')).toBe(original);
    roomManager.destroyAll();
  });

  it('autorise toujours à rejoindre un salon existant même à la limite', () => {
    const roomManager = new RoomManager(undefined, { maxRooms: 1 });
    roomManager.getOrCreateRoom('default', 'Salon Principal', undefined, true);

    expect(roomManager.joinRoom('c1', openSocket(), 'Alice').success).toBe(true);
    roomManager.destroyAll();
  });

  it('un JOIN refusé ne fait pas quitter son salon au joueur', () => {
    const roomManager = new RoomManager(undefined, { maxRooms: 2 });
    roomManager.getOrCreateRoom('default', 'Salon Principal', undefined, true);
    roomManager.joinRoom('c1', openSocket(), 'Alice', 'MON-SALON');

    // Cible inexistante alors que la limite est atteinte
    const limitReached = roomManager.joinRoom('c1', openSocket(), 'Alice', 'AUTRE');
    expect(limitReached).toMatchObject({ success: false, code: 'ROOM_LIMIT_REACHED' });
    expect(roomManager.getRoomByClientId('c1')?.id).toBe('MON-SALON');

    // Cible existante mais en pleine partie
    roomManager.joinRoom('c2', openSocket(), 'Bob');
    roomManager.joinRoom('c3', openSocket(), 'Charlie');
    const defaultRoom = roomManager.getDefaultRoom();
    defaultRoom?.setPlayerReady('c2', true);
    defaultRoom?.setPlayerReady('c3', true);
    expect(defaultRoom?.engine.getStatus()).toBe('IN_PROGRESS');

    const gameInProgress = roomManager.joinRoom('c1', openSocket(), 'Alice');
    expect(gameInProgress).toMatchObject({ success: false, code: 'JOIN_REFUSED' });
    expect(roomManager.getRoomByClientId('c1')?.id).toBe('MON-SALON');
    roomManager.destroyAll();
  });

  it('un JOIN vers le salon où l on est déjà ne le détruit pas et renvoie l état du salon', () => {
    const roomManager = new RoomManager();
    roomManager.createRoom({ id: 'PERSO', name: 'Salon de Zoé' });
    const socket = openSocket();
    roomManager.joinRoom('c1', socket, 'Zoé', 'PERSO');
    const room = roomManager.getRoom('PERSO');
    vi.mocked(socket.send).mockClear();

    const result = roomManager.joinRoom('c1', openSocket(), 'Zoé', 'PERSO');

    expect(result).toMatchObject({ success: true, room });
    expect(roomManager.getRoom('PERSO')).toBe(room);
    expect(room?.name).toBe('Salon de Zoé');
    expect(room?.getLobbyPlayers()).toHaveLength(1);

    // Le client attend un LOBBY_STATE pour quitter son écran d'attente
    const sentTypes = vi.mocked(socket.send).mock.calls.map(([data]) => JSON.parse(String(data)).type);
    expect(sentTypes).toEqual(['LOBBY_STATE']);
    roomManager.destroyAll();
  });

  it('rouvre un salon dont la partie est terminée (FINISHED)', () => {
    const room = new Room('apres-partie');
    room.addPlayer('p1', openSocket(), 'Alice');
    room.addPlayer('p2', openSocket(), 'Bob');
    room.setPlayerReady('p1', true);
    room.setPlayerReady('p2', true);
    expect(room.canJoin()).toBe(false);

    room.engine.disconnectPlayer('p2');
    expect(room.engine.getStatus()).toBe('FINISHED');

    expect(room.canJoin()).toBe(true);
    expect(room.addPlayer('p3', openSocket(), 'Charlie')).toBe(true);
    room.destroy();
  });
});
