-- 055_slot_audience.sql
-- Pemisahan jadwal konselor: slot ketersediaan kini punya audiens
-- ('student' | 'personal' | 'both'). 'both' menjaga kompatibilitas slot lama
-- yang tetap bisa dipesan lewat alur siswa maupun personal/staff.
ALTER TABLE availability_slots
  ADD COLUMN IF NOT EXISTS audience TEXT NOT NULL DEFAULT 'both';

ALTER TABLE availability_slots
  DROP CONSTRAINT IF EXISTS availability_slots_audience_check;

ALTER TABLE availability_slots
  ADD CONSTRAINT availability_slots_audience_check
  CHECK (audience IN ('student', 'personal', 'both'));

CREATE INDEX IF NOT EXISTS idx_availability_audience
  ON availability_slots (tenant_id, professional_id, audience)
  WHERE deleted_at IS NULL;
