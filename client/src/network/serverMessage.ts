import type {
  BombExplodedPayload,
  ErrorCode,
  GameOverPayload,
  GameState,
  LobbyPlayer,
  LobbyStatePayload,
  Position,
  ServerMessage,
} from '@bomberman/shared';

type UnknownRecord = Record<string, unknown>;

const ERROR_CODES: readonly ErrorCode[] = [
  'INVALID_JSON',
  'INVALID_MESSAGE',
  'JOIN_REFUSED',
  'ROOM_LIMIT_REACHED',
  'RATE_LIMITED',
];

/**
 * Valide un message reçu du serveur avant qu'il n'atteigne le reste du client.
 *
 * Le serveur fait autorité, mais un message inattendu (version différente du serveur,
 * serveur tiers via `?server=`) ne doit pas faire planter le rendu.
 * - Les messages simples (WELCOME, ERROR, PLAYER_ELIMINATED...) sont reconstruits champ par champ.
 * - Les états riches (lobby, état de partie, fin de partie) sont transmis tels quels, une fois
 *   vérifiés tous les champs que le client lit : ses vues ne lisent jamais un champ non vérifié.
 *
 * @param raw - Le texte brut reçu sur le WebSocket.
 * @returns Le message typé, ou null s'il est invalide ou non utilisé par le client.
 */
export function parseServerMessage(raw: string): ServerMessage | null {
  let data: unknown;
  try {
    data = JSON.parse(raw);
  } catch {
    return null;
  }

  if (!isRecord(data) || typeof data.type !== 'string') return null;

  const payload = data.payload;
  switch (data.type) {
    case 'WELCOME':
      return isRecord(payload) && typeof payload.playerId === 'string'
        ? { type: 'WELCOME', payload: { playerId: payload.playerId } }
        : null;

    case 'LOBBY_STATE':
      return isLobbyState(payload) ? { type: 'LOBBY_STATE', payload } : null;

    case 'GAME_START':
      return isRecord(payload) && isGameState(payload.initialState)
        ? {
            type: 'GAME_START',
            payload: { initialState: payload.initialState, roomId: optionalString(payload.roomId) },
          }
        : null;

    case 'GAME_STATE':
      return isGameState(payload) ? { type: 'GAME_STATE', payload } : null;

    case 'BOMB_EXPLODED':
      return isBombExploded(payload) ? { type: 'BOMB_EXPLODED', payload } : null;

    case 'PLAYER_ELIMINATED':
      return isRecord(payload) && typeof payload.playerId === 'string'
        ? {
            type: 'PLAYER_ELIMINATED',
            payload: { playerId: payload.playerId, killedBy: optionalString(payload.killedBy) },
          }
        : null;

    case 'GAME_OVER':
      return isGameOver(payload) ? { type: 'GAME_OVER', payload } : null;

    case 'ERROR':
      return isRecord(payload) && typeof payload.message === 'string'
        ? { type: 'ERROR', payload: { message: payload.message, code: toErrorCode(payload.code) } }
        : null;

    case 'PONG':
      return { type: 'PONG' };

    default:
      // ROOM_LIST, ROOM_CREATED... : le client ne les utilise pas (encore)
      return null;
  }
}

function isRecord(value: unknown): value is UnknownRecord {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}

function optionalString(value: unknown): string | undefined {
  return typeof value === 'string' ? value : undefined;
}

function toErrorCode(value: unknown): ErrorCode | undefined {
  return ERROR_CODES.find((code) => code === value);
}

function isPosition(value: unknown): value is Position {
  return isRecord(value) && Number.isFinite(value.x) && Number.isFinite(value.y);
}

function hasPosition(value: unknown): boolean {
  return isRecord(value) && isPosition(value.position);
}

function isLobbyPlayer(value: unknown): value is LobbyPlayer {
  return (
    isRecord(value) &&
    typeof value.id === 'string' &&
    typeof value.name === 'string' &&
    typeof value.isReady === 'boolean'
  );
}

function isLobbyState(value: unknown): value is LobbyStatePayload {
  return (
    isRecord(value) &&
    Array.isArray(value.players) &&
    value.players.every(isLobbyPlayer) &&
    typeof value.canStart === 'boolean'
  );
}

function isNonNegativeInteger(value: unknown): boolean {
  return Number.isSafeInteger(value) && Number(value) >= 0;
}

/** Vérifie les champs d'un joueur lus par le rendu (identité, position) et par le HUD (compteurs). */
function isPlayerState(value: unknown): boolean {
  return (
    isRecord(value) &&
    typeof value.id === 'string' &&
    typeof value.name === 'string' &&
    typeof value.isAlive === 'boolean' &&
    isPosition(value.position) &&
    isNonNegativeInteger(value.score) &&
    isNonNegativeInteger(value.lives) &&
    isNonNegativeInteger(value.bombStock) &&
    isNonNegativeInteger(value.maxBombs)
  );
}

/** Vérifie les champs du GameState que les vues lisent : tick, grille, joueurs, bombes, explosions, bonus. */
function isGameState(value: unknown): value is GameState {
  if (!isRecord(value) || !isNonNegativeInteger(value.tick) || !isRecord(value.players)) return false;

  const isGrid =
    Array.isArray(value.grid) &&
    value.grid.every((row) => Array.isArray(row) && row.every((cell) => typeof cell === 'number'));

  const arePlayersValid = Object.values(value.players).every(isPlayerState);

  const isPositionList = (list: unknown): boolean => Array.isArray(list) && list.every(hasPosition);
  const arePowerUpsValid = value.powerUps === undefined || isPositionList(value.powerUps);

  return (
    isGrid &&
    arePlayersValid &&
    isPositionList(value.bombs) &&
    isPositionList(value.explosions) &&
    arePowerUpsValid
  );
}

function isBombExploded(value: unknown): value is BombExplodedPayload {
  return (
    isRecord(value) &&
    typeof value.bombId === 'string' &&
    isPosition(value.position) &&
    Array.isArray(value.affectedCells) &&
    value.affectedCells.every(isPosition)
  );
}

function isGameOver(value: unknown): value is GameOverPayload {
  if (!isRecord(value)) return false;

  const isWinnerValid = value.winnerId === null || typeof value.winnerId === 'string';
  const isWinnerNameValid =
    value.winnerName === undefined || value.winnerName === null || typeof value.winnerName === 'string';

  return isWinnerValid && isWinnerNameValid;
}
