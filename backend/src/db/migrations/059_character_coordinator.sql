-- 059: role CHARACTER_COORDINATOR (koordinator karakter) — penyelia kasus per
-- jenjang. Koordinator terikat ke jenjang buku pedoman (KB-TK/SD/SMP-SMA) via
-- tabel coordinator_jenjang; hanya melihat kasus di jenjangnya.

ALTER TABLE users DROP CONSTRAINT IF EXISTS users_role_check;
ALTER TABLE users ADD CONSTRAINT users_role_check CHECK (role IN (
  'TEACHER', 'COUNSELOR', 'CHARACTER_COORDINATOR', 'SCHOOL_NURSE',
  'SCHOOL_HEAD', 'BOARD_MEMBER', 'IT_ADMIN', 'PERSONAL', 'PSYCHOLOGIST'
));

CREATE TABLE IF NOT EXISTS coordinator_jenjang (
  user_id   uuid NOT NULL REFERENCES users(user_id) ON DELETE CASCADE,
  tenant_id uuid NOT NULL REFERENCES tenants(tenant_id) ON DELETE CASCADE,
  jenjang   text NOT NULL CHECK (jenjang IN ('KB-TK', 'SD', 'SMP-SMA')),
  created_at timestamptz NOT NULL DEFAULT now(),
  PRIMARY KEY (user_id, jenjang)
);

ALTER TABLE coordinator_jenjang ENABLE ROW LEVEL SECURITY;
CREATE POLICY tenant_isolation_coordinator_jenjang
  ON coordinator_jenjang
  USING (tenant_id = (current_setting('app.tenant_id', true))::uuid);

CREATE INDEX IF NOT EXISTS idx_coordinator_jenjang_tenant
  ON coordinator_jenjang (tenant_id, jenjang);
