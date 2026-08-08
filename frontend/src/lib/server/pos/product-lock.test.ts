// Mirrors withdrawals/lock.test.ts's assertion shape for the same SQL primitive.
import { describe, it, expect, vi } from 'vitest';
import { lockProductsTx } from './product-lock';
import type { TxClient } from '@/lib/server/withdrawals/lock';

describe('lockProductsTx', () => {
  it('locks each product id via pg_advisory_xact_lock(hashtext($1))', async () => {
    const executeRawUnsafe = vi.fn().mockResolvedValue(1);
    const tx = { $executeRawUnsafe: executeRawUnsafe } as unknown as TxClient;

    await lockProductsTx(tx, ['prod_b', 'prod_a']);

    expect(executeRawUnsafe).toHaveBeenCalledTimes(2);
    for (const call of executeRawUnsafe.mock.calls) {
      expect(String(call[0])).toMatch(/pg_advisory_xact_lock/);
      expect(String(call[0])).toMatch(/hashtext/);
    }
  });

  it('locks in a stable ascending sort order regardless of input order (deadlock avoidance)', async () => {
    const executeRawUnsafe = vi.fn().mockResolvedValue(1);
    const tx = { $executeRawUnsafe: executeRawUnsafe } as unknown as TxClient;

    await lockProductsTx(tx, ['prod_c', 'prod_a', 'prod_b']);

    expect(executeRawUnsafe.mock.calls[0]?.[1]).toBe('prod_a');
    expect(executeRawUnsafe.mock.calls[1]?.[1]).toBe('prod_b');
    expect(executeRawUnsafe.mock.calls[2]?.[1]).toBe('prod_c');
  });

  it('de-duplicates repeated product ids (a sale can list the same product twice)', async () => {
    const executeRawUnsafe = vi.fn().mockResolvedValue(1);
    const tx = { $executeRawUnsafe: executeRawUnsafe } as unknown as TxClient;

    await lockProductsTx(tx, ['prod_a', 'prod_a']);

    expect(executeRawUnsafe).toHaveBeenCalledTimes(1);
  });
});
