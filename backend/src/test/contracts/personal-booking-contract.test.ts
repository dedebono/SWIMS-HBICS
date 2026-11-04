import { describe, it, expect } from 'vitest';
import { readFileSync, existsSync } from 'node:fs';
import { dirname, resolve } from 'node:path';

/**
 * Contract guards for the personal-booking flow.
 *
 * Bug class being guarded (found 2026-11-02, all three shipped green through
 * the 700+ unit suite because it mocks both sides):
 *
 *  1. Backend required `created_for` while the frontend never sent it →
 *     every submission 400'd. No test compared the actual frontend payload
 *     with the backend schema.
 *  2. The counselor Select rendered the raw UUID in its closed trigger —
 *     Base UI shows `value`, not the item's children, unless `items` is set.
 *  3. `/counselors` SQL had no tenant filter (RLS is bypassed for the table
 *     owner) → cross-tenant leak in the dropdown.
 *
 * These are source-level tripwires, not behaviour tests: the real behaviour
 * is covered by the real-DB integration suite (`vitest.integration.config.ts`)
 * and by manual/E2E booking. But a source guard runs in the normal unit suite
 * and fails the build the moment one of the three sides drifts again.
 */

// Locate the repo root by walking up from cwd until the known repo layout
// (`backend/` + `frontend/` side by side) is found. Do NOT trust
// import.meta.url — the vitest loader can rewrite it, and npx resets cwd.
function findRepoRoot(): string {
  let dir = process.cwd();
  for (let i = 0; i < 6; i++) {
    if (
      existsSync(resolve(dir, 'backend/src/api/appointments.routes.ts')) &&
      existsSync(resolve(dir, 'frontend/src/app/dashboard/personal/page.tsx'))
    ) {
      return dir;
    }
    const parent = dirname(dir);
    if (parent === dir) break;
    dir = parent;
  }
  throw new Error('Repo root not found from cwd: ' + process.cwd());
}

const repoRoot = findRepoRoot();

const read = (p: string) => readFileSync(resolve(repoRoot, p), 'utf8');

const routeSrc = read('backend/src/api/appointments.routes.ts');
const frontendSrc = read('frontend/src/app/dashboard/personal/page.tsx');

describe('contract: personal counseling booking', () => {
  it('backend schema still requires created_for (frontend sends it)', () => {
    expect(routeSrc).toMatch(/created_for:\s*z\.string\(\)\.uuid\(\)/);
  });

  it('frontend sends created_for in the POST /appointments/personal body', () => {
    expect(frontendSrc).toMatch(/created_for:\s*user\?\.user_id/);
  });

  it('counselor Select passes `items` so the trigger shows a name, not a UUID', () => {
    // The Select whose onValueChange is handleCounselorChange must carry an
    // items prop — Base UI renders the raw `value` (a UUID) without it.
    const selectBlock = frontendSrc.match(
      /<Select[^>]*onValueChange=\{handleCounselorChange\}[\s\S]*?>/,
    );
    expect(selectBlock).not.toBeNull();
    expect(selectBlock![0]).toMatch(/\bitems=/);
  });

  it('/counselors route delegates to listActiveCounselors (tenant filter lives there)', () => {
    expect(routeSrc).toMatch(/listActiveCounselors\(req\.tenantId\)/);
    // No raw inline SQL for counselors in the route anymore — the service owns
    // it and the integration test exercises it against a real database.
    expect(routeSrc).not.toMatch(/SELECT user_id, full_name, gender FROM users/);
  });
});
