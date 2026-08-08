import { describe, it, expect } from 'vitest';
import { isLockedOut, nextFailureState, successState, PIN_LOCKOUT_THRESHOLD } from './pin-lockout';

describe('isLockedOut', () => {
  it('is false with no lock set', () => {
    expect(isLockedOut({ pinAttempts: 0, pinLockedUntil: null })).toBe(false);
  });

  it('is true while pinLockedUntil is in the future', () => {
    const future = new Date(Date.now() + 60_000);
    expect(isLockedOut({ pinAttempts: 5, pinLockedUntil: future })).toBe(true);
  });

  it('is false once pinLockedUntil has passed', () => {
    const past = new Date(Date.now() - 1000);
    expect(isLockedOut({ pinAttempts: 5, pinLockedUntil: past })).toBe(false);
  });
});

describe('nextFailureState', () => {
  it('increments attempts without locking below threshold', () => {
    const state = nextFailureState({ pinAttempts: 0, pinLockedUntil: null });
    expect(state.pinAttempts).toBe(1);
    expect(state.pinLockedUntil).toBeNull();
  });

  it('locks on the threshold-breach attempt', () => {
    const now = new Date('2026-01-01T00:00:00Z');
    const state = nextFailureState(
      { pinAttempts: PIN_LOCKOUT_THRESHOLD - 1, pinLockedUntil: null },
      now,
    );
    expect(state.pinAttempts).toBe(PIN_LOCKOUT_THRESHOLD);
    expect(state.pinLockedUntil).not.toBeNull();
    expect(state.pinLockedUntil!.getTime()).toBeGreaterThan(now.getTime());
  });
});

describe('successState', () => {
  it('resets attempts and clears the lock', () => {
    expect(successState()).toEqual({ pinAttempts: 0, pinLockedUntil: null });
  });
});
