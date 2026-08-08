// Multi-key sibling of the protected withdrawals/lock.ts's single-user
// advisory lock, for the sale-creation transaction (Task 14) where a
// single sale can touch several products at once. Locks are acquired in
// a STABLE ASCENDING sort order (not request order) — this is what
// prevents a classic deadlock where sale A locks [prod_1, prod_2] while
// concurrently sale B locks [prod_2, prod_1].
import type { TxClient } from '@/lib/server/withdrawals/lock';

export async function lockProductsTx(tx: TxClient, productIds: string[]): Promise<void> {
  const unique = [...new Set(productIds)].sort();
  for (const id of unique) {
    await tx.$executeRawUnsafe('SELECT pg_advisory_xact_lock(hashtext($1))', id);
  }
}
