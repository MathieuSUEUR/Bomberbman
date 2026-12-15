import { describe, it, expect, vi } from 'vitest';
import { EventBus } from '../src/core/EventBus';

interface TestEvents {
  SCORE: { value: number };
  RESET: void;
}

describe('EventBus - bus d événements typé', () => {
  it('diffuse le contenu à tous les écouteurs, dans leur ordre d abonnement', () => {
    const bus = new EventBus<TestEvents>();
    const received: string[] = [];
    bus.on('SCORE', ({ value }) => received.push(`premier:${value}`));
    bus.on('SCORE', ({ value }) => received.push(`second:${value}`));

    bus.emit('SCORE', { value: 42 });

    expect(received).toEqual(['premier:42', 'second:42']);
  });

  it('accepte les événements sans contenu', () => {
    const bus = new EventBus<TestEvents>();
    const listener = vi.fn();
    bus.on('RESET', listener);

    bus.emit('RESET');

    expect(listener).toHaveBeenCalledOnce();
  });

  it('ne fait rien quand personne n écoute', () => {
    const bus = new EventBus<TestEvents>();
    expect(() => bus.emit('SCORE', { value: 1 })).not.toThrow();
  });

  it('désabonne un écouteur avec off() ou avec la fonction retournée par on()', () => {
    const bus = new EventBus<TestEvents>();
    const viaOff = vi.fn();
    const viaUnsubscribe = vi.fn();
    bus.on('SCORE', viaOff);
    const unsubscribe = bus.on('SCORE', viaUnsubscribe);

    bus.off('SCORE', viaOff);
    unsubscribe();
    bus.emit('SCORE', { value: 1 });

    expect(viaOff).not.toHaveBeenCalled();
    expect(viaUnsubscribe).not.toHaveBeenCalled();
  });

  it('n est pas perturbé par un écouteur qui se désabonne pendant la diffusion', () => {
    const bus = new EventBus<TestEvents>();
    const second = vi.fn();
    const unsubscribeFirst = bus.on('SCORE', () => unsubscribeFirst());
    bus.on('SCORE', second);

    bus.emit('SCORE', { value: 1 });
    bus.emit('SCORE', { value: 2 });

    expect(second).toHaveBeenCalledTimes(2);
  });

  it('retire tous les écouteurs avec clear()', () => {
    const bus = new EventBus<TestEvents>();
    const listener = vi.fn();
    bus.on('RESET', listener);

    bus.clear();
    bus.emit('RESET');

    expect(listener).not.toHaveBeenCalled();
  });
});
