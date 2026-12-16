import { describe, it, expect } from 'vitest';
import { TokenBucket } from '../src/network/TokenBucket.js';

/** Horloge manuelle : le test avance le temps explicitement. */
function createClock(): { now: () => number; advance: (ms: number) => void } {
  let current = 0;
  return {
    now: () => current,
    advance: (ms: number) => {
      current += ms;
    },
  };
}

describe('TokenBucket - limiteur de débit', () => {
  it('autorise une rafale égale à la capacité puis refuse', () => {
    const clock = createClock();
    const bucket = new TokenBucket(3, 1, clock.now);

    expect([bucket.tryConsume(), bucket.tryConsume(), bucket.tryConsume()]).toEqual([true, true, true]);
    expect(bucket.tryConsume()).toBe(false);
  });

  it('regagne des jetons avec le temps, au rythme configuré', () => {
    const clock = createClock();
    const bucket = new TokenBucket(2, 2, clock.now);
    bucket.tryConsume();
    bucket.tryConsume();

    clock.advance(250);
    expect(bucket.tryConsume()).toBe(false);

    clock.advance(250);
    expect(bucket.tryConsume()).toBe(true);
    expect(bucket.tryConsume()).toBe(false);
  });

  it('ne dépasse jamais sa capacité, même après une longue inactivité', () => {
    const clock = createClock();
    const bucket = new TokenBucket(2, 10, clock.now);

    clock.advance(60_000);

    expect([bucket.tryConsume(), bucket.tryConsume()]).toEqual([true, true]);
    expect(bucket.tryConsume()).toBe(false);
  });

  it('reste cohérent si l horloge recule', () => {
    const clock = createClock();
    const bucket = new TokenBucket(1, 1, clock.now);
    bucket.tryConsume();

    clock.advance(-5_000);

    expect(bucket.tryConsume()).toBe(false);
  });
});
