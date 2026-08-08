// Pure PIN-lockout state machine for PosEmployee rows. Deliberately DB-
// column-based (pinAttempts/pinLockedUntil on the row itself) rather than
// the Redis-backed auth/lockout.ts pattern used for User email/password:
// POS teams are small, the login route already re-reads every active
// employee row per attempt, and this avoids a hard Redis dependency for a
// register that must still work if Upstash is briefly unavailable.
//
// Kept pure (no Date.now(), no DB) so it's fully unit-testable — the login
// route (Task 7) is the only caller that persists the returned state via
// `tx.posEmployee.update`.
import 'server-only';

export const PIN_LOCKOUT_THRESHOLD = 5;
export const PIN_LOCKOUT_DURATION_MS = 15 * 60 * 1000;

export interface PinLockoutState {
  pinAttempts: number;
  pinLockedUntil: Date | null;
}

export function isLockedOut(state: PinLockoutState, now: Date = new Date()): boolean {
  return state.pinLockedUntil !== null && state.pinLockedUntil.getTime() > now.getTime();
}

/**
 * Returns the state to persist after a failed PIN attempt. Locks on the
 * attempt that reaches PIN_LOCKOUT_THRESHOLD (not one past it).
 */
export function nextFailureState(state: PinLockoutState, now: Date = new Date()): PinLockoutState {
  const pinAttempts = state.pinAttempts + 1;
  if (pinAttempts >= PIN_LOCKOUT_THRESHOLD) {
    return { pinAttempts, pinLockedUntil: new Date(now.getTime() + PIN_LOCKOUT_DURATION_MS) };
  }
  return { pinAttempts, pinLockedUntil: state.pinLockedUntil };
}

export function successState(): PinLockoutState {
  return { pinAttempts: 0, pinLockedUntil: null };
}
