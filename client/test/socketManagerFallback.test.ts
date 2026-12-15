import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { SocketManager } from '../src/network/SocketManager';

/** WebSocket de test : échoue sur le port 3000, réussit sur les suivants. */
class FallbackMockWebSocket {
  static OPEN = 1;
  static CLOSED = 3;
  static createdUrls: string[] = [];

  public readyState = 0;
  public sentMessages: string[] = [];
  public onopen: (() => void) | null = null;
  public onerror: (() => void) | null = null;
  public onclose: (() => void) | null = null;
  public onmessage: ((event: { data: string }) => void) | null = null;

  constructor(public url: string) {
    FallbackMockWebSocket.createdUrls.push(url);
    setTimeout(() => {
      if (new URL(url).port === '3000') {
        this.onerror?.();
        this.onclose?.();
      } else {
        this.readyState = FallbackMockWebSocket.OPEN;
        this.onopen?.();
      }
    }, 0);
  }

  send(data: string): void {
    this.sentMessages.push(data);
  }

  close(): void {
    this.readyState = FallbackMockWebSocket.CLOSED;
    this.onclose?.();
  }
}

describe('Client SocketManager - bascule automatique de port', () => {
  let originalWebSocket: unknown;

  beforeEach(() => {
    originalWebSocket = globalThis.WebSocket;
    FallbackMockWebSocket.createdUrls = [];
    // eslint-disable-next-line @typescript-eslint/no-explicit-any
    (globalThis as any).WebSocket = FallbackMockWebSocket;
  });

  afterEach(() => {
    // eslint-disable-next-line @typescript-eslint/no-explicit-any
    (globalThis as any).WebSocket = originalWebSocket;
  });

  it("essaie l'URL suivante quand le port par défaut est indisponible", async () => {
    const manager = new SocketManager(['ws://localhost:3000', 'ws://localhost:3001']);

    const deadline = Date.now() + 1000;
    while (!manager.isConnected() && Date.now() < deadline) {
      await new Promise((resolve) => setTimeout(resolve, 10));
    }

    expect(FallbackMockWebSocket.createdUrls).toEqual([
      'ws://localhost:3000',
      'ws://localhost:3001',
    ]);
    expect(manager.isConnected()).toBe(true);
  });

  it('reste hors-ligne quand toutes les URL échouent', async () => {
    const manager = new SocketManager(['ws://localhost:3000']);

    await new Promise((resolve) => setTimeout(resolve, 30));

    expect(manager.isConnected()).toBe(false);
  });
});
