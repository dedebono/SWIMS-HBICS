import { queryWithTenant } from '../db/pool.js';

/**
 * Catatan sesi konseling SISWA — paralel sesi konseling karyawan
 * (employee-counseling.service), tetapi tertaut ke `appointment_id`.
 * "Bisa dibuka kembali nanti" = sesi tersimpan per janji temu dan dapat
 * diedit ulang lewat PATCH.
 */

export interface StudentSessionRow {
  session_id: string;
  tenant_id: string;
  appointment_id: string;
  created_by: string | null;
  session_number: number;
  session_date: string | null;
  session_time: string | null;
  method: string | null;
  section_1_info: Record<string, unknown> | null;
  section_2_presenting_concern: string | null;
  section_3_key_points: string[] | null;
  section_4_observation: string | null;
  section_5_intervention: { type?: string; note?: string } | null;
  section_6_student_insight: string | null;
  section_7_action_plan: string[] | null;
  section_8_risk: { level?: string; concern_description?: string; safety_action?: string } | null;
  section_9_followup: {
    status?: string;
    target_sesi_berikutnya?: string;
    tanggal_follow_up?: string | null;
  } | null;
  created_at: string;
  updated_at: string;
}

export interface StudentSessionNoteInput {
  session_date?: string;
  session_time?: string;
  method?: 'tatap_muka' | 'online';
  counselor_name?: string;
  student_name?: string;
  section_2_presenting_concern?: string;
  section_3_key_points?: string[];
  section_4_observation?: string;
  section_5_intervention?: { type?: string; note?: string };
  section_6_student_insight?: string;
  section_7_action_plan?: string[];
  section_8_risk?: { level?: string; concern_description?: string; safety_action?: string };
  section_9_followup?: {
    status?: string;
    target_sesi_berikutnya?: string;
    tanggal_follow_up?: string;
  };
}

export async function listSessions(
  tenantId: string,
  appointmentId: string,
): Promise<StudentSessionRow[]> {
  const { rows } = await queryWithTenant<StudentSessionRow>(
    tenantId,
    `SELECT * FROM student_counseling_sessions
     WHERE tenant_id = $1 AND appointment_id = $2 AND deleted_at IS NULL
     ORDER BY session_number ASC`,
    [tenantId, appointmentId],
  );
  return rows;
}

export async function createSession(
  tenantId: string,
  appointmentId: string,
  actorId: string,
  data: StudentSessionNoteInput,
): Promise<StudentSessionRow> {
  const { rows: countRows } = await queryWithTenant<{ count: string }>(
    tenantId,
    `SELECT COUNT(*) AS count FROM student_counseling_sessions
     WHERE tenant_id = $1 AND appointment_id = $2 AND deleted_at IS NULL`,
    [tenantId, appointmentId],
  );
  const sessionNumber = parseInt(countRows[0]?.count ?? '0', 10) + 1;

  const { rows } = await queryWithTenant<StudentSessionRow>(
    tenantId,
    `INSERT INTO student_counseling_sessions
       (tenant_id, appointment_id, created_by, session_number, session_date, session_time, method,
        section_1_info, section_2_presenting_concern, section_3_key_points,
        section_4_observation, section_5_intervention, section_6_student_insight,
        section_7_action_plan, section_8_risk, section_9_followup)
     VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10, $11, $12, $13, $14, $15, $16)
     RETURNING *`,
    [
      tenantId,
      appointmentId,
      actorId,
      sessionNumber,
      data.session_date ?? null,
      data.session_time ?? null,
      data.method ?? null,
      JSON.stringify({
        counselor_name: data.counselor_name ?? '',
        student_name: data.student_name ?? '',
        session_date: data.session_date ?? null,
        session_time: data.session_time ?? '',
        method: data.method ?? 'tatap_muka',
      }),
      data.section_2_presenting_concern ?? null,
      JSON.stringify(data.section_3_key_points ?? []),
      data.section_4_observation ?? null,
      JSON.stringify(data.section_5_intervention ?? {}),
      data.section_6_student_insight ?? null,
      JSON.stringify(data.section_7_action_plan ?? []),
      JSON.stringify(data.section_8_risk ?? {}),
      JSON.stringify(data.section_9_followup ?? {}),
    ],
  );

  // Konselor penangan dicatat ke kasus + insiden begitu sesi pertama tersimpan:
  // dasar scoping "Student Cases" konselor (hanya melihat kasus yang ditangani).
  const { rows: apptRows } = await queryWithTenant<{
    counselor_id: string | null;
    case_id: string | null;
  }>(
    tenantId,
    `SELECT counselor_id, metadata->>'case_id' AS case_id
     FROM appointments
     WHERE appointment_id = $1 AND tenant_id = $2 AND deleted_at IS NULL`,
    [appointmentId, tenantId],
  );
  const appt = apptRows[0];
  if (appt?.counselor_id && appt.case_id) {
    await queryWithTenant(tenantId, `UPDATE cases SET assigned_counselor = $1 WHERE case_id = $2 AND tenant_id = $3`, [
      appt.counselor_id,
      appt.case_id,
      tenantId,
    ]);
    await queryWithTenant(
      tenantId,
      `UPDATE incidents SET handled_by_counselor = $1 WHERE case_id = $2 AND tenant_id = $3 AND deleted_at IS NULL`,
      [appt.counselor_id, appt.case_id, tenantId],
    );
  }

  return rows[0]!;
}

export async function updateSession(
  tenantId: string,
  sessionId: string,
  actorId: string,
  data: StudentSessionNoteInput,
): Promise<StudentSessionRow | null> {
  const { rows } = await queryWithTenant<StudentSessionRow>(
    tenantId,
    `UPDATE student_counseling_sessions SET
       session_date = $1, session_time = $2, method = $3,
       section_1_info = $4, section_2_presenting_concern = $5, section_3_key_points = $6,
       section_4_observation = $7, section_5_intervention = $8, section_6_student_insight = $9,
       section_7_action_plan = $10, section_8_risk = $11, section_9_followup = $12,
       updated_at = now()
     WHERE tenant_id = $13 AND session_id = $14 AND deleted_at IS NULL
     RETURNING *`,
    [
      data.session_date ?? null,
      data.session_time ?? null,
      data.method ?? null,
      JSON.stringify({
        counselor_name: data.counselor_name ?? '',
        student_name: data.student_name ?? '',
        session_date: data.session_date ?? null,
        session_time: data.session_time ?? '',
        method: data.method ?? 'tatap_muka',
      }),
      data.section_2_presenting_concern ?? null,
      JSON.stringify(data.section_3_key_points ?? []),
      data.section_4_observation ?? null,
      JSON.stringify(data.section_5_intervention ?? {}),
      data.section_6_student_insight ?? null,
      JSON.stringify(data.section_7_action_plan ?? []),
      JSON.stringify(data.section_8_risk ?? {}),
      JSON.stringify(data.section_9_followup ?? {}),
      tenantId,
      sessionId,
    ],
  );
  void actorId;
  return rows[0] ?? null;
}
