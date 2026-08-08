import { describe, it, expect } from 'vitest';
import '@/test-utils/prisma-mock';
import { prismaMock } from '@/test-utils/prisma-mock';
import { resolveCommerce } from './resolve-commerce';
import { NextResponse } from 'next/server';

const auth = {
  employee: { id: 'emp_1', name: 'V', role: 'VENDEUR' as const, commerceId: 'com_1' },
};

describe('resolveCommerce', () => {
  it('returns the commerce when the slug exists and matches the auth context', async () => {
    prismaMock.commerce.findUnique.mockResolvedValue({
      id: 'com_1',
      slug: 'depot-mbote',
      name: 'Dépôt Mbote',
      currency: 'CDF',
    } as never);

    const result = await resolveCommerce('depot-mbote', auth);
    expect(result).toEqual({
      id: 'com_1',
      slug: 'depot-mbote',
      name: 'Dépôt Mbote',
      currency: 'CDF',
    });
  });

  it('returns 404 (not 403) when the slug does not exist', async () => {
    prismaMock.commerce.findUnique.mockResolvedValue(null);
    const result = await resolveCommerce('unknown-slug', auth);
    expect(result).toBeInstanceOf(NextResponse);
    expect((result as NextResponse).status).toBe(404);
  });

  it('returns 404 (not 403) when the slug resolves to a DIFFERENT commerce than the employee belongs to (tenant isolation)', async () => {
    prismaMock.commerce.findUnique.mockResolvedValue({
      id: 'com_OTHER',
      slug: 'other-depot',
      name: 'Autre Dépôt',
      currency: 'CDF',
    } as never);

    const result = await resolveCommerce('other-depot', auth);
    expect(result).toBeInstanceOf(NextResponse);
    expect((result as NextResponse).status).toBe(404);
  });
});
