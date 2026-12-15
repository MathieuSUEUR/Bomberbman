import { GameState, GameStatus, ActionType } from './game.js';
import { Position } from './grid.js';

/** Longueur maximale d'un pseudo, identique au maxlength du champ de saisie du client. */
export const PLAYER_NAME_MAX_LENGTH = 16;

/** Longueur maximale du nom d'un salon. */
export const ROOM_NAME_MAX_LENGTH = 24;

/** Format d'un identifiant de salon : 1 à 16 lettres, chiffres, tirets ou underscores. */
export const ROOM_ID_PATTERN = /^[A-Za-z0-9_-]{1,16}$/;

/** Taille maximale d'un message WebSocket accepté par le serveur, en octets. */
export const MAX_CLIENT_MESSAGE_BYTES = 4096;

//type de message client
export type ClientMessageType =
  | 'JOIN'
  | 'LEAVE'
  | 'READY'
  | 'ACTION'
  | 'PING'
  | 'LIST_ROOMS'
  | 'CREATE_ROOM';

//payload pour JOIN
export interface JoinPayload {
  name: string;
  roomId?: string;
}

//payload pour CREATE_ROOM
export interface CreateRoomPayload {
  name?: string;
}

//payload pour ACTION
export interface ActionPayload {
  actionType: ActionType;
}

//message client
export type ClientMessage =
  | { type: 'JOIN'; payload: JoinPayload }
  | { type: 'LEAVE'; payload?: Record<string, never> }
  | { type: 'READY'; payload?: { isReady: boolean } }
  | { type: 'ACTION'; payload: ActionPayload }
  | { type: 'PING'; payload?: { timestamp: number } }
  | { type: 'LIST_ROOMS'; payload?: Record<string, never> }
  | { type: 'CREATE_ROOM'; payload?: CreateRoomPayload };

//type de message serveur
export type ServerMessageType =
  | 'WELCOME'
  | 'LOBBY_STATE'
  | 'GAME_START'
  | 'GAME_STATE'
  | 'BOMB_EXPLODED'
  | 'PLAYER_ELIMINATED'
  | 'GAME_OVER'
  | 'ERROR'
  | 'PONG'
  | 'ROOM_LIST'
  | 'ROOM_CREATED';

//joueur dans le lobby
export interface LobbyPlayer {
  id: string;
  name: string;
  isReady: boolean;
}

//payload pour LOBBY_STATE
export interface LobbyStatePayload {
  players: LobbyPlayer[];
  canStart: boolean;
  roomId?: string;
}

//résumé d'une salle de jeu
export interface RoomSummary {
  id: string;
  name: string;
  playerCount: number;
  maxPlayers: number;
  canJoin: boolean;
  status: GameStatus;
}

//payload pour ROOM_LIST
export interface RoomListPayload {
  rooms: RoomSummary[];
}

//payload pour ROOM_CREATED
export interface RoomCreatedPayload {
  roomId: string;
  name: string;
}

/**
 * Codes d'erreur renvoyés dans le payload des messages ERROR.
 * - INVALID_JSON : le message n'est pas du JSON valide ;
 * - INVALID_MESSAGE : type inconnu ou payload non conforme au protocole ;
 * - JOIN_REFUSED : salle complète ou partie en cours ;
 * - ROOM_LIMIT_REACHED : nombre maximal de salons atteint sur le serveur ;
 * - RATE_LIMITED : trop de messages de salon (JOIN, LEAVE, READY, LIST_ROOMS, CREATE_ROOM)
 *   envoyés en peu de temps, le message est ignoré.
 */
export type ErrorCode =
  | 'INVALID_JSON'
  | 'INVALID_MESSAGE'
  | 'JOIN_REFUSED'
  | 'ROOM_LIMIT_REACHED'
  | 'RATE_LIMITED';

/** Payload d'un message ERROR. */
export interface ErrorPayload {
  message: string;
  code?: ErrorCode;
}

//payload pour BOMB_EXPLODED
export interface BombExplodedPayload {
  bombId: string;
  ownerId: string;
  position: Position;
  affectedCells: Position[];
}

//résumé du score d'un joueur en fin de partie
export interface PlayerScoreSummary {
  id: string;
  name: string;
  score: number;
  isAlive: boolean;
  rank: number;
}

//payload pour GAME_OVER
export interface GameOverPayload {
  winnerId: string | null;
  winnerName?: string | null;
  scores?: PlayerScoreSummary[];
}

export type ServerMessage =
  | { type: 'WELCOME'; payload: { playerId: string } }
  | { type: 'LOBBY_STATE'; payload: LobbyStatePayload }
  | { type: 'GAME_START'; payload: { initialState: GameState; roomId?: string } }
  | { type: 'GAME_STATE'; payload: GameState }
  | { type: 'BOMB_EXPLODED'; payload: BombExplodedPayload }
  | { type: 'PLAYER_ELIMINATED'; payload: { playerId: string; killedBy?: string } }
  | { type: 'GAME_OVER'; payload: GameOverPayload }
  | { type: 'ERROR'; payload: ErrorPayload }
  | { type: 'PONG'; payload?: { timestamp: number } }
  | { type: 'ROOM_LIST'; payload: RoomListPayload }
  | { type: 'ROOM_CREATED'; payload: RoomCreatedPayload };
