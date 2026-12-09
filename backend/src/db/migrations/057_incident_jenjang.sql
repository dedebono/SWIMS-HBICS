-- 057: Jenjang (TK/SD/SMP/SMA) pada insiden — data siswa tetap bersih,
-- jenjang hanya melekat pada data insiden/kasus.
ALTER TABLE incidents
  ADD COLUMN IF NOT EXISTS jenjang text
  CHECK (jenjang IS NULL OR jenjang IN ('TK', 'SD', 'SMP', 'SMA'));

CREATE INDEX IF NOT EXISTS idx_incidents_jenjang
  ON incidents (tenant_id, jenjang) WHERE deleted_at IS NULL;
