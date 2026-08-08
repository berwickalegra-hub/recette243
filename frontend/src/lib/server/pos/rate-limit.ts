// Per-commerce PIN-login rate limit. A 4-digit PIN is a small keyspace
// (10,000 combinations) — this is the first line of defense against
// brute-forcing an entire commerce's employee PINs; the per-employee
// PIN_LOCKOUT in pin-lockout.ts is the second line, defending a single
// targeted employee. Keyed by commerceSlug (not IP — proxies make IP
// unreliable, and this still bounds the blast radius per depot).
//
// Mirrors middleware/rate-limit-by-userid.ts's WR-03 fail-closed-in-
// production semantics: if Upstash is unset, dev/CI fail open, prod fails
// closed with 503 rather than silently disabling the limiter.
import 'server-only';
import { NextResponse } from 'next/server';
import { redis } from '@/lib/server/redis';
import { RedisRateLimitStore } from '@/lib/server/rate-limit-store';

const PREFIX = 'rl:pos:login:';
const WINDOW_MS = 60_000;
const MAX_HITS = 20;

export async function enforcePosLoginRateLimit(commerceSlug: string): Promise<NextResponse | null> {
  if (!redis) {
    if (process.env.NODE_ENV === 'production') {
      return NextResponse.json(
        { error: 'RATE_LIMIT_BACKEND_UNAVAILABLE', message: 'Rate-limit backend unavailable.' },
        { status: 503 },
      );
    }
    return null;
  }
  const store = new RedisRateLimitStore({ redis, prefix: '', windowMs: WINDOW_MS });
  const { totalHits, resetTime } = await store.increment(`${PREFIX}${commerceSlug}`);
  if (totalHits > MAX_HITS) {
    const retryAfter = Math.max(1, Math.ceil((resetTime.getTime() - Date.now()) / 1000));
    return NextResponse.json(
      { error: 'TOO_MANY_LOGIN_ATTEMPTS', message: 'Too many login attempts. Try again later.' },
      {
        status: 429,
        headers: {
          'Retry-After': String(retryAfter),
          'X-RateLimit-Limit': String(MAX_HITS),
          'X-RateLimit-Remaining': '0',
        },
      },
    );
  }
  return null;
}
