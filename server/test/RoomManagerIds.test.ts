import { describe, it, expect, vi } from 'vitest';

// randomUUID est remplacé pour provoquer à coup sûr une collision d'identifiant de salon
const randomUUIDMock = vi.hoisted(() => vi.fn<() => string>());

vi.mock('node:crypto', async (importOriginal) => {
  const actual = await importOriginal<typeof import('node:crypto')>();
  return { ...actual, randomUUID: randomUUIDMock };
});

import { RoomManager } from '../src/network/RoomManager.js';

describe('RoomManager - identifiants de salon générés', () => {
  it('refait le tirage quand l identifiant tombe sur un salon existant, sans l écraser', () => {
    randomUUIDMock
      .mockReturnValueOnce('abcd0000-0000-4000-8000-000000000000')
      .mockReturnValueOnce('abcd1111-1111-4111-8111-111111111111')
      .mockReturnValueOnce('ef012222-2222-4222-8222-222222222222');
    const roomManager = new RoomManager();

    const first = roomManager.createRoom();
    const second = roomManager.createRoom();

    expect(first.id).toBe('ROOM-ABCD');
    expect(second.id).toBe('ROOM-EF01');
    expect(roomManager.getRoom('ROOM-ABCD')).toBe(first);
    expect(randomUUIDMock).toHaveBeenCalledTimes(3);
    roomManager.destroyAll();
  });
});
