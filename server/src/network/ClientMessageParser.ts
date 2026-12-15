import {
  ACTION_TYPES,
  ActionType,
  ClientMessage,
  ErrorCode,
  PLAYER_NAME_MAX_LENGTH,
  ROOM_ID_PATTERN,
  ROOM_NAME_MAX_LENGTH,
} from '@bomberman/shared';

/**
 * Résultat de l'analyse d'un message client :
 * - `ok: true` : le message est conforme au protocole et reconstruit champ par champ ;
 * - `ok: false` : le message est rejeté, avec un code et une raison lisible à renvoyer au client.
 */
export type ParseResult =
  | { ok: true; message: ClientMessage }
  | { ok: false; code: ErrorCode; reason: string };

type UnknownRecord = Record<string, unknown>;

/**
 * Analyse et valide un message brut reçu sur le WebSocket.
 *
 * Toute donnée venant du réseau est considérée comme hostile : le JSON est parsé,
 * puis chaque champ attendu est vérifié (type, longueur, valeurs autorisées).
 * Le message retourné est reconstruit à partir des seuls champs validés : un champ
 * inattendu envoyé par un client n'atteint jamais les salles ni le moteur de jeu.
 *
 * @param raw - Le texte brut reçu du client.
 * @returns Le message validé, ou la raison du rejet.
 */
export function parseClientMessage(raw: string): ParseResult {
  let data: unknown;
  try {
    data = JSON.parse(raw);
  } catch {
    return reject('INVALID_JSON', "Le message n'est pas du JSON valide.");
  }

  if (!isRecord(data) || typeof data.type !== 'string') {
    return reject('INVALID_MESSAGE', 'Le message doit être un objet avec un champ "type".');
  }

  switch (data.type) {
    case 'JOIN':
      return parseJoin(data.payload);
    case 'LEAVE':
      return accept({ type: 'LEAVE' });
    case 'READY':
      return parseReady(data.payload);
    case 'ACTION':
      return parseAction(data.payload);
    case 'PING':
      return parsePing(data.payload);
    case 'LIST_ROOMS':
      return accept({ type: 'LIST_ROOMS' });
    case 'CREATE_ROOM':
      return parseCreateRoom(data.payload);
    default:
      return reject('INVALID_MESSAGE', 'Type de message inconnu.');
  }
}

/**
 * Nettoie un texte affiché aux autres joueurs (pseudo, nom de salon) :
 * retire les caractères de contrôle et de format invisibles, réduit les espaces multiples et coupe les bords.
 *
 * @param value - La valeur reçue.
 * @param maxLength - Longueur maximale autorisée après nettoyage.
 * @returns Le texte nettoyé, ou null s'il est absent, vide ou trop long.
 */
export function sanitizeDisplayText(value: unknown, maxLength: number): string | null {
  if (typeof value !== 'string') return null;

  // Les blancs (tabulation, retour à la ligne...) deviennent une espace avant de retirer
  // les caractères invisibles, pour que « Al\tice » donne « Al ice » et non « Alice ».
  const normalized = Array.from(value.replace(/\s+/g, ' '))
    .filter((character) => isPrintable(character))
    .join('')
    .trim();

  if (normalized.length === 0 || normalized.length > maxLength) return null;
  return normalized;
}

function parseJoin(payload: unknown): ParseResult {
  if (!isRecord(payload)) {
    return reject('INVALID_MESSAGE', 'JOIN attend un payload { name, roomId? }.');
  }

  const name = sanitizeDisplayText(payload.name, PLAYER_NAME_MAX_LENGTH);
  if (name === null) {
    return reject(
      'INVALID_MESSAGE',
      `Le pseudo doit contenir entre 1 et ${PLAYER_NAME_MAX_LENGTH} caractères.`,
    );
  }

  if (payload.roomId === undefined || payload.roomId === null || payload.roomId === '') {
    return accept({ type: 'JOIN', payload: { name } });
  }

  if (typeof payload.roomId !== 'string' || !ROOM_ID_PATTERN.test(payload.roomId.trim())) {
    return reject(
      'INVALID_MESSAGE',
      'Le code de salon doit contenir 1 à 16 lettres, chiffres, tirets ou underscores.',
    );
  }

  return accept({ type: 'JOIN', payload: { name, roomId: payload.roomId.trim() } });
}

function parseReady(payload: unknown): ParseResult {
  // Sans payload, un READY signifie « prêt » (compatibilité avec les premiers clients).
  if (payload === undefined) {
    return accept({ type: 'READY', payload: { isReady: true } });
  }

  if (!isRecord(payload) || (payload.isReady !== undefined && typeof payload.isReady !== 'boolean')) {
    return reject('INVALID_MESSAGE', 'READY attend un payload { isReady: boolean }.');
  }

  return accept({ type: 'READY', payload: { isReady: payload.isReady ?? true } });
}

function parseAction(payload: unknown): ParseResult {
  if (!isRecord(payload) || !isActionType(payload.actionType)) {
    return reject('INVALID_MESSAGE', `ACTION attend un actionType parmi : ${ACTION_TYPES.join(', ')}.`);
  }

  return accept({ type: 'ACTION', payload: { actionType: payload.actionType } });
}

function parsePing(payload: unknown): ParseResult {
  if (isRecord(payload) && typeof payload.timestamp === 'number' && Number.isFinite(payload.timestamp)) {
    return accept({ type: 'PING', payload: { timestamp: payload.timestamp } });
  }

  return accept({ type: 'PING' });
}

function parseCreateRoom(payload: unknown): ParseResult {
  if (payload === undefined || (isRecord(payload) && payload.name === undefined)) {
    return accept({ type: 'CREATE_ROOM' });
  }

  const name = isRecord(payload) ? sanitizeDisplayText(payload.name, ROOM_NAME_MAX_LENGTH) : null;
  if (name === null) {
    return reject(
      'INVALID_MESSAGE',
      `Le nom du salon doit contenir entre 1 et ${ROOM_NAME_MAX_LENGTH} caractères.`,
    );
  }

  return accept({ type: 'CREATE_ROOM', payload: { name } });
}

function isRecord(value: unknown): value is UnknownRecord {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}

function isActionType(value: unknown): value is ActionType {
  return ACTION_TYPES.some((actionType) => actionType === value);
}

/**
 * Caractères non affichables : contrôles (catégorie Unicode Cc : C0, DEL, C1) et formats invisibles
 * (catégorie Cf : espaces de largeur nulle, marques et inversions bidirectionnelles).
 * Ces derniers permettraient un pseudo invisible ou l'usurpation visuelle du nom d'un autre joueur.
 */
const NON_PRINTABLE_CHARACTER = /^[\p{Cc}\p{Cf}]$/u;

function isPrintable(character: string): boolean {
  return !NON_PRINTABLE_CHARACTER.test(character);
}

function accept(message: ClientMessage): ParseResult {
  return { ok: true, message };
}

function reject(code: ErrorCode, reason: string): ParseResult {
  return { ok: false, code, reason };
}
