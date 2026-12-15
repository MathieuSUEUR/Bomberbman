import { describe, it, expect } from 'vitest';
import { PLAYER_NAME_MAX_LENGTH, ROOM_NAME_MAX_LENGTH } from '@bomberman/shared';
import { parseClientMessage, sanitizeDisplayText } from '../src/network/ClientMessageParser.js';

/** Raccourci : sérialise un objet comme le ferait un client. */
function parse(message: unknown) {
  return parseClientMessage(JSON.stringify(message));
}

describe('ClientMessageParser - enveloppe du message', () => {
  it('rejette un texte qui n est pas du JSON avec le code INVALID_JSON', () => {
    expect(parseClientMessage('{pas du json')).toMatchObject({ ok: false, code: 'INVALID_JSON' });
  });

  it.each([null, 42, 'JOIN', [], { payload: {} }, { type: 12 }])(
    'rejette une enveloppe invalide (%j) avec INVALID_MESSAGE',
    (message) => {
      expect(parse(message)).toMatchObject({ ok: false, code: 'INVALID_MESSAGE' });
    },
  );

  it('rejette un type de message inconnu', () => {
    expect(parse({ type: 'HACK_SERVER' })).toMatchObject({ ok: false, code: 'INVALID_MESSAGE' });
  });
});

describe('ClientMessageParser - JOIN', () => {
  it('accepte un pseudo valide sans salon', () => {
    expect(parse({ type: 'JOIN', payload: { name: 'Alice' } })).toEqual({
      ok: true,
      message: { type: 'JOIN', payload: { name: 'Alice' } },
    });
  });

  it('nettoie le pseudo : espaces en trop et caractères de contrôle retirés', () => {
    const result = parse({ type: 'JOIN', payload: { name: '  Al\tice\n  ' } });
    expect(result).toEqual({ ok: true, message: { type: 'JOIN', payload: { name: 'Al ice' } } });
  });

  it('accepte un code de salon valide et le normalise', () => {
    const result = parse({ type: 'JOIN', payload: { name: 'Bob', roomId: ' ROOM-AB12 ' } });
    expect(result).toEqual({
      ok: true,
      message: { type: 'JOIN', payload: { name: 'Bob', roomId: 'ROOM-AB12' } },
    });
  });

  it('traite un code de salon vide comme le salon principal', () => {
    expect(parse({ type: 'JOIN', payload: { name: 'Bob', roomId: '' } })).toEqual({
      ok: true,
      message: { type: 'JOIN', payload: { name: 'Bob' } },
    });
  });

  it.each([
    ['pseudo absent', {}],
    ['pseudo non textuel', { name: 123 }],
    ['pseudo vide après nettoyage', { name: '   ' }],
    ['pseudo trop long', { name: 'x'.repeat(PLAYER_NAME_MAX_LENGTH + 1) }],
    ['code de salon avec caractères interdits', { name: 'Bob', roomId: '../admin' }],
    ['code de salon non textuel', { name: 'Bob', roomId: 42 }],
  ])('rejette un JOIN avec %s', (_label, payload) => {
    expect(parse({ type: 'JOIN', payload })).toMatchObject({ ok: false, code: 'INVALID_MESSAGE' });
  });

  it('ne laisse passer aucun champ inattendu vers le reste du serveur', () => {
    const result = parse({ type: 'JOIN', payload: { name: 'Eve', isAdmin: true }, extra: 'x' });
    expect(result).toEqual({ ok: true, message: { type: 'JOIN', payload: { name: 'Eve' } } });
  });
});

describe('ClientMessageParser - READY, ACTION, PING, LEAVE', () => {
  it('interprète un READY sans payload comme « prêt »', () => {
    expect(parse({ type: 'READY' })).toEqual({
      ok: true,
      message: { type: 'READY', payload: { isReady: true } },
    });
  });

  it('accepte READY avec isReady booléen', () => {
    expect(parse({ type: 'READY', payload: { isReady: false } })).toEqual({
      ok: true,
      message: { type: 'READY', payload: { isReady: false } },
    });
  });

  it('rejette READY avec isReady non booléen', () => {
    expect(parse({ type: 'READY', payload: { isReady: 'oui' } })).toMatchObject({ ok: false });
  });

  it.each(['MOVE_UP', 'MOVE_DOWN', 'MOVE_LEFT', 'MOVE_RIGHT', 'PLACE_BOMB'])(
    'accepte l action %s',
    (actionType) => {
      expect(parse({ type: 'ACTION', payload: { actionType } })).toEqual({
        ok: true,
        message: { type: 'ACTION', payload: { actionType } },
      });
    },
  );

  it.each([undefined, {}, { actionType: 'TELEPORT' }, { actionType: 1 }])(
    'rejette une ACTION invalide (%j)',
    (payload) => {
      expect(parse({ type: 'ACTION', payload })).toMatchObject({ ok: false, code: 'INVALID_MESSAGE' });
    },
  );

  it('conserve un timestamp de PING numérique et ignore un timestamp invalide', () => {
    expect(parse({ type: 'PING', payload: { timestamp: 42 } })).toEqual({
      ok: true,
      message: { type: 'PING', payload: { timestamp: 42 } },
    });
    expect(parse({ type: 'PING', payload: { timestamp: 'maintenant' } })).toEqual({
      ok: true,
      message: { type: 'PING' },
    });
  });

  it('accepte LEAVE et LIST_ROOMS sans payload', () => {
    expect(parse({ type: 'LEAVE' })).toEqual({ ok: true, message: { type: 'LEAVE' } });
    expect(parse({ type: 'LIST_ROOMS' })).toEqual({ ok: true, message: { type: 'LIST_ROOMS' } });
  });
});

describe('ClientMessageParser - CREATE_ROOM', () => {
  it('accepte une création sans nom', () => {
    expect(parse({ type: 'CREATE_ROOM' })).toEqual({ ok: true, message: { type: 'CREATE_ROOM' } });
    expect(parse({ type: 'CREATE_ROOM', payload: {} })).toEqual({
      ok: true,
      message: { type: 'CREATE_ROOM' },
    });
  });

  it('accepte un nom de salon valide', () => {
    expect(parse({ type: 'CREATE_ROOM', payload: { name: 'Les bombes' } })).toEqual({
      ok: true,
      message: { type: 'CREATE_ROOM', payload: { name: 'Les bombes' } },
    });
  });

  it('rejette un nom de salon trop long', () => {
    const name = 'x'.repeat(ROOM_NAME_MAX_LENGTH + 1);
    expect(parse({ type: 'CREATE_ROOM', payload: { name } })).toMatchObject({ ok: false });
  });
});

describe('sanitizeDisplayText', () => {
  it('retourne null pour une valeur non textuelle', () => {
    expect(sanitizeDisplayText(undefined, 10)).toBeNull();
    expect(sanitizeDisplayText({ toString: () => 'Alice' }, 10)).toBeNull();
  });

  it('retire le caractère DEL (127) et les codes de contrôle', () => {
    const withControls = `A${String.fromCharCode(0)}l${String.fromCharCode(127)}ice`;
    expect(sanitizeDisplayText(withControls, 10)).toBe('Alice');
  });

  it('conserve les accents et les emojis', () => {
    expect(sanitizeDisplayText('Zoé 💣', 10)).toBe('Zoé 💣');
  });

  it('retire les caractères de contrôle C1 (U+0080 à U+009F)', () => {
    const withC1 = `Al${String.fromCodePoint(0x85)}ice${String.fromCodePoint(0x9b)}`;
    expect(sanitizeDisplayText(withC1, 10)).toBe('Alice');
  });

  it('rejette un pseudo composé uniquement de caractères invisibles de largeur nulle', () => {
    const zeroWidth = [0x200b, 0x200c, 0x2060, 0xfeff].map((code) => String.fromCodePoint(code)).join('');
    expect(sanitizeDisplayText(zeroWidth, 10)).toBeNull();
  });

  it('retire les inversions bidirectionnelles qui permettraient d usurper un autre pseudo', () => {
    const rightToLeftOverride = String.fromCodePoint(0x202e);
    const popDirectionalFormatting = String.fromCodePoint(0x202c);
    const spoofed = `${rightToLeftOverride}ecilA${popDirectionalFormatting}`;

    expect(sanitizeDisplayText(spoofed, 10)).toBe('ecilA');
  });
});
