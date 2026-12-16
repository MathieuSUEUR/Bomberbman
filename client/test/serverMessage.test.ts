import { describe, it, expect } from 'vitest';
import { parseServerMessage } from '../src/network/serverMessage';
import { createGameState, createPlayer } from './helpers/fixtures';

const parse = (message: unknown) => parseServerMessage(JSON.stringify(message));

describe('parseServerMessage - validation des messages du serveur', () => {
  it('rejette un texte qui n est pas du JSON ou une enveloppe invalide', () => {
    expect(parseServerMessage('{pas du json')).toBeNull();
    expect(parse(null)).toBeNull();
    expect(parse([1, 2])).toBeNull();
    expect(parse({ payload: {} })).toBeNull();
  });

  it('ignore les messages que le client n utilise pas', () => {
    expect(parse({ type: 'ROOM_LIST', payload: { rooms: [] } })).toBeNull();
    expect(parse({ type: 'INCONNU' })).toBeNull();
  });

  it('accepte un WELCOME valide et ne garde que les champs connus', () => {
    expect(parse({ type: 'WELCOME', payload: { playerId: 'p1', extra: true } })).toEqual({
      type: 'WELCOME',
      payload: { playerId: 'p1' },
    });
    expect(parse({ type: 'WELCOME', payload: { playerId: 42 } })).toBeNull();
  });

  it('valide la liste des joueurs du LOBBY_STATE', () => {
    const lobby = { players: [{ id: 'p1', name: 'Alice', isReady: true }], canStart: false, roomId: 'R1' };
    expect(parse({ type: 'LOBBY_STATE', payload: lobby })).toEqual({ type: 'LOBBY_STATE', payload: lobby });

    const brokenPlayer = { players: [{ id: 'p1', name: 'Alice' }], canStart: false };
    expect(parse({ type: 'LOBBY_STATE', payload: brokenPlayer })).toBeNull();
  });

  it('accepte un GAME_START et un GAME_STATE conformes', () => {
    const state = createGameState();

    expect(parse({ type: 'GAME_START', payload: { initialState: state, roomId: 'default' } })).toEqual({
      type: 'GAME_START',
      payload: { initialState: state, roomId: 'default' },
    });
    expect(parse({ type: 'GAME_STATE', payload: state })).toEqual({ type: 'GAME_STATE', payload: state });
  });

  it.each([
    ['grille non numérique', { grid: [['x']] }],
    ['joueur sans position', { players: { p1: { ...createPlayer(), position: null } } }],
    // Compteurs lus par le HUD : un champ manquant afficherait « NaN »
    ['score manquant', { players: { p1: { ...createPlayer(), score: undefined } } }],
    ['vies négatives', { players: { p1: { ...createPlayer(), lives: -1 } } }],
    ['stock de bombes non entier', { players: { p1: { ...createPlayer(), bombStock: 1.5 } } }],
    ['maximum de bombes textuel', { players: { p1: { ...createPlayer(), maxBombs: '3' } } }],
    ['tick absent', { tick: undefined }],
    ['bombe sans position', { bombs: [{ id: 'b1' }] }],
    ['explosions absentes', { explosions: undefined }],
    ['bonus mal formés', { powerUps: [{ type: 'EXTRA_BOMB' }] }],
  ])('rejette un état de jeu invalide (%s)', (_label, overrides) => {
    const state = { ...createGameState(), ...overrides };
    expect(parse({ type: 'GAME_STATE', payload: state })).toBeNull();
    expect(parse({ type: 'GAME_START', payload: { initialState: state } })).toBeNull();
  });

  it('accepte un état de jeu sans liste de bonus (champ optionnel)', () => {
    const state = { ...createGameState(), powerUps: undefined };
    expect(parse({ type: 'GAME_STATE', payload: state })).not.toBeNull();
  });

  it('valide BOMB_EXPLODED et PLAYER_ELIMINATED', () => {
    const explosion = { bombId: 'b1', ownerId: 'p1', position: { x: 1, y: 1 }, affectedCells: [{ x: 2, y: 1 }] };
    expect(parse({ type: 'BOMB_EXPLODED', payload: explosion })).toEqual({
      type: 'BOMB_EXPLODED',
      payload: explosion,
    });
    expect(parse({ type: 'BOMB_EXPLODED', payload: { ...explosion, affectedCells: [{ x: 'a' }] } })).toBeNull();

    expect(parse({ type: 'PLAYER_ELIMINATED', payload: { playerId: 'p2', killedBy: 'p1' } })).toEqual({
      type: 'PLAYER_ELIMINATED',
      payload: { playerId: 'p2', killedBy: 'p1' },
    });
    expect(parse({ type: 'PLAYER_ELIMINATED', payload: {} })).toBeNull();
  });

  it('valide le gagnant d un GAME_OVER (identifiant ou null pour un match nul)', () => {
    expect(parse({ type: 'GAME_OVER', payload: { winnerId: null } })).toEqual({
      type: 'GAME_OVER',
      payload: { winnerId: null },
    });
    expect(parse({ type: 'GAME_OVER', payload: { winnerId: 'p1', winnerName: 'Alice' } })).not.toBeNull();
    expect(parse({ type: 'GAME_OVER', payload: { winnerId: 3 } })).toBeNull();
    expect(parse({ type: 'GAME_OVER', payload: { winnerId: 'p1', winnerName: 3 } })).toBeNull();
    expect(parse({ type: 'GAME_OVER', payload: 'perdu' })).toBeNull();
  });

  it('conserve un code d erreur connu et écarte un code inconnu', () => {
    expect(parse({ type: 'ERROR', payload: { message: 'Salle complète', code: 'JOIN_REFUSED' } })).toEqual({
      type: 'ERROR',
      payload: { message: 'Salle complète', code: 'JOIN_REFUSED' },
    });
    expect(parse({ type: 'ERROR', payload: { message: 'Oups', code: 'AUTRE' } })).toEqual({
      type: 'ERROR',
      payload: { message: 'Oups', code: undefined },
    });
    expect(parse({ type: 'ERROR', payload: {} })).toBeNull();
  });

  it('accepte un PONG sans contenu', () => {
    expect(parse({ type: 'PONG' })).toEqual({ type: 'PONG' });
  });
});
