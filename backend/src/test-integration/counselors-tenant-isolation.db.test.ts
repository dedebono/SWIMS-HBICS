import { describe, it, expect, afterAll } from 'vitest';
import { randomUUID } from 'node:crypto';

/**
 * REAL-DATABASE integration test — run with:
 *   npx vitest run --config vitest.integration.config.ts
 *
 * Regression guard for the cross-tenant counselor leak (found 2026-11-02 by
 * manually testing the personal-booking form): `GET /appointments/counselors`
 * relied on RLS for tenant isolation, but the pool connects as the table
 * owner, so RLS is bypassed and the unfiltered query returned counselors from
 * OTHER tenants. The filter now lives in `listActiveCounselors`; this test
 * proves it against a real Postgres with two tenants.
 *
 * Uses throwaway rows with unique UUIDs and deletes them afterwards.
 */
process.env.DATABASE_URL ??= 'postgres://swims:swims_dev_password@localhost:5432/swims';

const { queryWithTenant, closePool } = await import('../db/pool.js');
const { listActiveCounselors } = await import('../services/appointments.service.js');

const tenantA = randomUUID();
const tenantB = randomUUID();
const counselorA = randomUUID();
const counselorB = randomUUID();
const createdIds: string[] = [tenantA, tenantB, counselorA, counselorB];

async function seedTenant(tenantId: string, name: string, slug: string) {
  await queryWithTenant(
    tenantId,
    `INSERT INTO tenants (tenant_id, name, slug) VALUES ($1, $2, $3)`,
    [tenantId, name, slug],
  );
}

async function seedCounselor(tenantId: string, userId: string, fullName: string) {
  await queryWithTenant(
    tenantId,
    `INSERT INTO users (user_id, tenant_id, email, password_hash, full_name, role, gender, is_active)
     VALUES ($1, $2, $3, 'x', $4, 'COUNSELOR', 'M', true)`,
    [userId, tenantId, `it-${userId.slice(0, 8)}@integration.test`, fullName],
  );
}

beforeAll(async () => {
  await seedTenant(tenantA, 'Integration Tenant A', `it-a-${tenantA.slice(0, 8)}`);
  await seedTenant(tenantB, 'Integration Tenant B', `it-b-${tenantB.slice(0, 8)}`);
  await seedCounselor(tenantA, counselorA, 'Konselor Tenant A');
  await seedCounselor(tenantB, counselorB, 'Konselor Tenant B');
}, 30_000);

afterAll(async () => {
  // Children first (FK), then tenants; ignore rows already gone.
  for (const id of [counselorA, counselorB]) {
    await queryWithTenant(tenantA, `DELETE FROM users WHERE user_id = $1`, [id]).catch(() => {});
    await queryWithTenant(tenantB, `DELETE FROM users WHERE user_id = $1`, [id]).catch(() => {});
  }
  await queryWithTenant(tenantA, `DELETE FROM tenants WHERE tenant_id = $1`, [tenantA]).catch(() => {});
  await queryWithTenant(tenantB, `DELETE FROM tenants WHERE tenant_id = $1`, [tenantB]).catch(() => {});
  await closePool();
}, 30_000);

describe('listActiveCounselors — tenant isolation (real DB)', () => {
  it('returns ONLY the requesting tenant’s counselors', async () => {
    const rowsA = await listActiveCounselors(tenantA);
    expect(rowsA.map((r) => r.user_id)).toEqual([counselorA]);

    const rowsB = await listActiveCounselors(tenantB);
    expect(rowsB.map((r) => r.user_id)).toEqual([counselorB]);
  });

  it('never returns users belonging to another tenant', async () => {
    const rowsA = await listActiveCounselors(tenantA);
    expect(rowsA.some((r) => r.user_id === counselorB)).toBe(false);
  });
});
