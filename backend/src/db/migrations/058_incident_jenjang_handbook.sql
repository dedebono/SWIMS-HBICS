-- 058: jenjang insiden kini turun otomatis dari kelompok handbook
-- (discipline_education_levels: KB-TK / SD / SMP-SMA), bukan input manual.
ALTER TABLE incidents DROP CONSTRAINT IF EXISTS incidents_jenjang_check;
ALTER TABLE incidents
  ADD CONSTRAINT incidents_jenjang_check
  CHECK (jenjang IS NULL OR jenjang IN ('KB-TK', 'SD', 'SMP-SMA'));
