-- 056: Catatan sesi konseling SISWA — paralel employee_counseling_sessions,
-- tetapi tertaut ke janji temu siswa (appointments), bukan submission karyawan.
-- Struktur section 1–9 sama agar dialog catatan bisa memakai pola yang sama.
CREATE TABLE IF NOT EXISTS student_counseling_sessions (
  session_id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  tenant_id uuid NOT NULL REFERENCES tenants(tenant_id) ON DELETE CASCADE,
  appointment_id uuid NOT NULL REFERENCES appointments(appointment_id) ON DELETE CASCADE,
  created_by uuid REFERENCES users(user_id) ON DELETE SET NULL,
  session_number integer NOT NULL,
  session_date date,
  session_time time without time zone,
  method text,
  section_1_info jsonb,
  section_2_presenting_concern text,
  section_3_key_points jsonb,
  section_4_observation text,
  section_5_intervention jsonb,
  section_6_student_insight text,
  section_7_action_plan jsonb,
  section_8_risk jsonb,
  section_9_followup jsonb,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now(),
  deleted_at timestamptz
);

-- Satu nomor sesi per janji temu (unique di antara yang hidup).
CREATE UNIQUE INDEX IF NOT EXISTS uq_student_sessions_number
  ON student_counseling_sessions (tenant_id, appointment_id, session_number)
  WHERE deleted_at IS NULL;
CREATE INDEX IF NOT EXISTS idx_student_sessions_appt
  ON student_counseling_sessions (tenant_id, appointment_id)
  WHERE deleted_at IS NULL;
