-- 060: konselor penangan (handled_by_counselor) pada insiden.
--
-- Ditulis otomatis saat konselor menyimpan catatan sesi siswa pada janji temu
-- yang terhubung kasus (metadata.case_id): konselor yang menangani dicatat ke
-- insiden DAN kasus (cases.assigned_counselor). Dasar scoping Student Cases
-- konselor — mereka hanya melihat kasus yang mereka tangani, bukan seluruh
-- kasus tenant.

ALTER TABLE incidents
  ADD COLUMN IF NOT EXISTS handled_by_counselor uuid REFERENCES users (user_id);

CREATE INDEX IF NOT EXISTS idx_incidents_handled_by_counselor
  ON incidents (handled_by_counselor)
  WHERE handled_by_counselor IS NOT NULL;
