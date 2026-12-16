import { describe, it, expect } from 'vitest';
import type { ServerMessage } from '@bomberman/shared';
import { parseServerMessage } from '../src/network/serverMessage';
// Messages d'une vraie partie, générés par server/test/ClientContract.test.ts
import recordedMessages from './fixtures/server-messages.jsonl?raw';

const rawMessages = recordedMessages.split(/\r?\n/).filter((line) => line !== '');
const messages = rawMessages.map((raw) => JSON.parse(raw) as ServerMessage);

describe('Contrat serveur-client - messages d une partie réelle', () => {
  it('couvre tous les messages diffusés pendant une partie', () => {
    const types = new Set(messages.map((message) => message.type));
    expect([...types].sort()).toEqual([
      'BOMB_EXPLODED',
      'GAME_OVER',
      'GAME_START',
      'GAME_STATE',
      'LOBBY_STATE',
      'PLAYER_ELIMINATED',
    ]);
  });

  it.each(messages.map((message, index) => [index + 1, message.type, rawMessages[index]] as const))(
    'accepte sans perte le message %i (%s)',
    (_line, _type, raw) => {
      expect(parseServerMessage(raw)).toEqual(JSON.parse(raw));
    },
  );
});
