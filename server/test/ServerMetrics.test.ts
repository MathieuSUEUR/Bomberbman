import { describe, it, expect } from 'vitest';
import { ServerMetrics } from '../src/metrics/ServerMetrics.js';

describe('ServerMetrics', () => {
  it('démarre avec des compteurs à zéro et un uptime calculé', () => {
    let now = 1000;
    const metrics = new ServerMetrics(() => now);

    expect(metrics.get('clientsConnected')).toBe(0);

    now = 1500;
    const snapshot = metrics.snapshot();

    expect(snapshot.startedAt).toBe(1000);
    expect(snapshot.uptimeMs).toBe(500);
    expect(snapshot.counters.clientsConnected).toBe(0);
    expect(snapshot.counters.messagesReceived).toBe(0);
  });

  it('incrémente et décrémente les compteurs', () => {
    const metrics = new ServerMetrics();

    expect(metrics.increment('messagesReceived')).toBe(1);
    expect(metrics.increment('messagesReceived', 4)).toBe(5);
    expect(metrics.increment('clientsConnected', -1)).toBe(-1);
    expect(metrics.get('messagesReceived')).toBe(5);
  });

  it('suit les connexions et le pic de clients', () => {
    const metrics = new ServerMetrics();

    metrics.clientConnected();
    metrics.clientConnected();
    metrics.clientConnected();
    expect(metrics.get('clientsConnected')).toBe(3);
    expect(metrics.get('clientsPeak')).toBe(3);

    metrics.clientDisconnected();
    expect(metrics.get('clientsConnected')).toBe(2);
    expect(metrics.get('clientsPeak')).toBe(3);

    metrics.clientDisconnected();
    metrics.clientDisconnected();
    metrics.clientDisconnected();
    expect(metrics.get('clientsConnected')).toBe(0);
    expect(metrics.get('clientsPeak')).toBe(3);
  });

  it('retourne une copie du snapshot', () => {
    const metrics = new ServerMetrics();
    metrics.increment('errors');

    const snapshot = metrics.snapshot();
    snapshot.counters.errors = 999;

    expect(metrics.get('errors')).toBe(1);
  });

  it('réinitialise les compteurs et le démarrage', () => {
    let now = 1000;
    const metrics = new ServerMetrics(() => now);
    metrics.increment('messagesSent', 3);
    metrics.clientConnected();

    now = 2000;
    metrics.reset();

    const snapshot = metrics.snapshot();
    expect(snapshot.startedAt).toBe(2000);
    expect(snapshot.uptimeMs).toBe(0);
    expect(snapshot.counters.messagesSent).toBe(0);
    expect(snapshot.counters.clientsConnected).toBe(0);
    expect(snapshot.counters.clientsPeak).toBe(0);
  });
});
