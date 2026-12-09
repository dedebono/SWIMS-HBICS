import { queryWithTenant } from '../db/pool.js';
import type { AppointmentRow, AvailabilitySlotRow } from '@swims/shared';
import { auditLog } from '../utils/audit-log.js';
import { sendWhatsAppMessage } from './notifications.service.js';

/**
 * Active counselors of ONE tenant, for the personal-booking dropdown.
 * Lives in the service (not inline in the route) so the tenant filter is
 * covered by the real-database integration test — RLS on `users` is bypassed
 * when the pool connects as the table owner, so this WHERE clause is the only
 * thing preventing a cross-tenant leak.
 */
export async function listActiveCounselors(
  tenantId: string,
): Promise<{ user_id: string; full_name: string; gender: string }[]> {
  const { rows } = await queryWithTenant<{
    user_id: string;
    full_name: string;
    gender: string;
  }>(
    tenantId,
    `SELECT user_id, full_name, gender FROM users
     WHERE tenant_id = $1 AND role = 'COUNSELOR' AND is_active = true
     ORDER BY full_name ASC`,
    [tenantId],
  );
  return rows;
}

export async function listAppointments(tenantId: string, filters?: {
  created_for?: string;
  student_id?: string;
  counselor_id?: string;
  psychologist_id?: string;
  status?: string;
  type?: 'student' | 'personal';
}): Promise<(AppointmentRow & { created_for_name?: string; case_title?: string | null })[]> {
  // `case_title` — judul kasus ala buku pedoman untuk janji temu siswa yang
  // tertaut ke kasus via metadata->>'case_id': `Kasus Nama #id (Kategori — Kelompok)`.
  // Kategori-kelompok dari incidents terkait kasus (bisa >1 → dipisah koma).
  let sql = `SELECT a.*, u.full_name as created_for_name,
      c.case_id::text AS linked_case_id,
      s.full_name AS student_name,
      (SELECT string_agg(DISTINCT i.category, ', ') FROM incidents i WHERE i.case_id = c.case_id AND i.deleted_at IS NULL) AS case_categories,
      (SELECT string_agg(DISTINCT i.sub_category, ', ') FROM incidents i WHERE i.case_id = c.case_id AND i.deleted_at IS NULL) AS case_sub_categories,
      (SELECT COUNT(*)::int FROM student_counseling_sessions scs WHERE scs.appointment_id = a.appointment_id AND scs.deleted_at IS NULL) AS session_count,
      (SELECT scs.section_9_followup->>'status' FROM student_counseling_sessions scs
         WHERE scs.appointment_id = a.appointment_id AND scs.deleted_at IS NULL
         ORDER BY scs.created_at DESC LIMIT 1) AS last_followup_status
    FROM appointments a
    LEFT JOIN users u ON a.created_for = u.user_id AND a.type = 'personal'
    LEFT JOIN cases c ON c.case_id::text = a.metadata->>'case_id' AND c.deleted_at IS NULL
    LEFT JOIN students s ON s.student_id = a.student_id
    WHERE a.tenant_id = $1 AND a.deleted_at IS NULL`;
  const params: unknown[] = [tenantId];
  let p = 2;

  if (filters?.created_for) { sql += ` AND a.created_for = $${p++}`; params.push(filters.created_for); }
  // Student appointments track the student in `student_id`; `created_for` holds
  // the booking staff member, so callers filtering by student must use this.
  if (filters?.student_id) { sql += ` AND a.student_id = $${p++}`; params.push(filters.student_id); }
  if (filters?.counselor_id) { sql += ` AND a.counselor_id = $${p++}`; params.push(filters.counselor_id); }
  if (filters?.psychologist_id) { sql += ` AND a.psychologist_id = $${p++}`; params.push(filters.psychologist_id); }
  if (filters?.status) { sql += ` AND a.status = $${p++}`; params.push(filters.status); }
  if (filters?.type) { sql += ` AND a.type = $${p++}`; params.push(filters.type); }

  sql += ` ORDER BY a.created_at DESC LIMIT 100`;

  const { rows } = await queryWithTenant<AppointmentRow & {
    created_for_name?: string;
    linked_case_id?: string | null;
    student_name?: string | null;
    case_categories?: string | null;
    case_sub_categories?: string | null;
  }>(tenantId, sql, params);

  return rows.map((r) => {
    let case_title: string | null = null;
    if (r.linked_case_id && r.student_name) {
      const shortId = r.linked_case_id.slice(0, 8);
      const cat = [r.case_categories, r.case_sub_categories].filter(Boolean).join(' — ');
      case_title = `Kasus ${r.student_name} #${shortId}${cat ? ` (${cat})` : ''}`;
    } else if (r.student_name) {
      // Janji temu siswa tanpa kasus → minimal tampil nama siswa, bukan UUID.
      case_title = r.student_name;
    }
    return { ...r, case_title };
  });
}

export async function getAppointment(tenantId: string, appointmentId: string): Promise<AppointmentRow | null> {
  const sql = `SELECT * FROM appointments WHERE tenant_id = $1 AND appointment_id = $2 AND deleted_at IS NULL`;
  const { rows } = await queryWithTenant<AppointmentRow>(tenantId, sql, [tenantId, appointmentId]);
  return rows[0] ?? null;
}

export async function createAppointment(tenantId: string, data: {
  type: 'student' | 'personal';
  created_by: string;
  created_for: string;
  student_id?: string;
  counselor_id?: string;
  psychologist_id?: string;
  school_nurse_id?: string;
  location?: 'online' | 'offline';
  notes?: string;
  metadata?: Record<string, unknown>;
}): Promise<AppointmentRow> {
  const { rows } = await queryWithTenant<AppointmentRow>(
    tenantId,
    `INSERT INTO appointments (tenant_id, type, created_by, created_for, student_id, counselor_id, psychologist_id, school_nurse_id, location, notes, metadata)
     VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10, $11)
     RETURNING *`,
    [tenantId, data.type, data.created_by, data.created_for, data.student_id ?? null, data.counselor_id ?? null, data.psychologist_id ?? null, data.school_nurse_id ?? null, data.location ?? null, data.notes ?? null, JSON.stringify(data.metadata ?? {})],
  );
  const appointment = rows[0]!;
  await auditLog({
    action: 'APPOINTMENT_CREATED',
    entityType: 'appointments',
    entityId: appointment.appointment_id,
    after: appointment as unknown as Record<string, unknown>,
    tenantId,
    actorId: data.created_by,
  });
  return appointment;
}

export async function updateAppointmentStatus(tenantId: string, appointmentId: string, status: AppointmentRow['status'], actorId: string, notes?: string): Promise<AppointmentRow | null> {
  const { rows } = await queryWithTenant<AppointmentRow>(
    tenantId,
    `UPDATE appointments SET status = $1, notes = COALESCE($2, notes), updated_at = now() WHERE tenant_id = $3 AND appointment_id = $4 AND deleted_at IS NULL RETURNING *`,
    [status, notes ?? null, tenantId, appointmentId],
  );
  const updated = rows[0] ?? null;
  if (updated) {
    await auditLog({
      action: 'APPOINTMENT_STATUS_UPDATED',
      entityType: 'appointments',
      entityId: appointmentId,
      after: updated as unknown as Record<string, unknown>,
      tenantId,
      actorId,
    });
  }
  return updated;
}

export async function confirmAppointment(tenantId: string, appointmentId: string, scheduled_at: string, actorId: string): Promise<AppointmentRow | null> {
  // Confirming must also retire the stale "Menunggu psikolog mengisi
  // ketersediaan jadwal." note — otherwise the case view keeps telling the
  // teacher the psychologist never responded, even after a slot is booked.
  const { rows } = await queryWithTenant<AppointmentRow>(
    tenantId,
    `UPDATE appointments SET status = 'confirmed', scheduled_at = $1,
        notes = CASE WHEN notes LIKE 'Menunggu psikolog%'
                     THEN 'Jadwal dikonfirmasi psikolog.' ELSE notes END,
        updated_at = now()
     WHERE tenant_id = $2 AND appointment_id = $3 AND deleted_at IS NULL
     RETURNING *`,
    [scheduled_at, tenantId, appointmentId],
  );
  const updated = rows[0] ?? null;
  if (updated) {
    // Mark the booked availability slot as taken so it can't be double-booked.
    const ownerId = updated.psychologist_id ?? updated.counselor_id;
    if (ownerId) {
      await queryWithTenant(
        tenantId,
        `UPDATE availability_slots SET appointment_id = $1, is_available = false, updated_at = now()
         WHERE tenant_id = $2 AND professional_id = $3 AND slot_start = $4
           AND appointment_id IS NULL AND is_available = true AND deleted_at IS NULL`,
        [appointmentId, tenantId, ownerId, scheduled_at],
      );
    }

    await auditLog({
      action: 'APPOINTMENT_CONFIRMED',
      entityType: 'appointments',
      entityId: appointmentId,
      after: updated as unknown as Record<string, unknown>,
      tenantId,
      actorId,
    });

    // Send WhatsApp notification if a student is linked and has a phone number
    if (updated.type === 'student' && updated.student_id) {
      const student = await queryWithTenant<{ phone_number: string | null; full_name: string }>(
        tenantId,
        `SELECT phone_number, full_name FROM students WHERE student_id = $1`,
        [updated.student_id]
      );
      const studentPhoneNumber = student.rows[0]?.phone_number;
      const studentFullName = student.rows[0]?.full_name;

      if (studentPhoneNumber && studentFullName) {
        const message = `Halo ${studentFullName}, janji temu Anda telah dikonfirmasi pada ${new Date(scheduled_at).toLocaleString('id-ID')}.`;
        await sendWhatsAppMessage(tenantId, { chatId: studentPhoneNumber, text: message });
      }
    }
  }
  return updated;
}

export async function listAvailability(tenantId: string, professionalId: string): Promise<AvailabilitySlotRow[]> {
  const { rows } = await queryWithTenant<AvailabilitySlotRow>(
    tenantId,
    `SELECT * FROM availability_slots WHERE tenant_id = $1 AND professional_id = $2 AND deleted_at IS NULL ORDER BY slot_start ASC`,
    [tenantId, professionalId],
  );
  return rows;
}

export async function createAvailabilitySlot(tenantId: string, data: {
  professional_id: string;
  slot_start: string;
  slot_end: string;
  is_available?: boolean;
}): Promise<AvailabilitySlotRow> {
  const { rows } = await queryWithTenant<AvailabilitySlotRow>(
    tenantId,
    `INSERT INTO availability_slots (tenant_id, professional_id, slot_start, slot_end, is_available)
     VALUES ($1, $2, $3, $4, $5) RETURNING *`,
    [tenantId, data.professional_id, data.slot_start, data.slot_end, data.is_available ?? true],
  );
  return rows[0]!;
}

export async function updateAvailabilitySlot(tenantId: string, slotId: string, data: {
  slot_start?: string;
  slot_end?: string;
  is_available?: boolean;
  appointment_id?: string | null;
}): Promise<AvailabilitySlotRow | null> {
  const setClauses: string[] = [];
  const values: unknown[] = [];
  let idx = 1;

  if (data.slot_start !== undefined) { setClauses.push(`slot_start = $${idx++}`); values.push(data.slot_start); }
  if (data.slot_end !== undefined) { setClauses.push(`slot_end = $${idx++}`); values.push(data.slot_end); }
  if (data.is_available !== undefined) { setClauses.push(`is_available = $${idx++}`); values.push(data.is_available); }
  if (data.appointment_id !== undefined) { setClauses.push(`appointment_id = $${idx++}`); values.push(data.appointment_id); }
  setClauses.push(`updated_at = now()`);

  values.push(tenantId, slotId);
  const { rows } = await queryWithTenant<AvailabilitySlotRow>(
    tenantId,
    `UPDATE availability_slots SET ${setClauses.join(', ')} WHERE tenant_id = $${idx++} AND slot_id = $${idx++} AND deleted_at IS NULL RETURNING *`,
    values,
  );
  return rows[0] ?? null;
}

// Create appointment for personal staff -> counselor with gender rule
export async function createPersonalAppointment(
  tenantId: string,
  data: {
    created_for: string;
    counselor_id?: string;
    location?: 'online' | 'offline';
    notes?: string;
    actor_id: string;
  },
): Promise<{ appointment: AppointmentRow; matched_counselor_id: string }> {
  let counselorId = data.counselor_id || null;

  if (!counselorId) {
    const { rows } = await queryWithTenant<{ user_id: string; gender: string }>(
      tenantId,
      `SELECT user_id, gender FROM users WHERE tenant_id = $1 AND role = 'COUNSELOR' AND is_active = true ORDER BY created_at ASC LIMIT 1`,
      [tenantId],
    );
    counselorId = rows[0]?.user_id ?? null;
  } else {
    const { rows } = await queryWithTenant<{ gender: string }>(
      tenantId,
      `SELECT gender FROM users WHERE tenant_id = $1 AND user_id = $2`,
      [tenantId, counselorId],
    );
    const counselorGender = rows[0]?.gender ?? '';
    
    // If we need actor gender, fetch it from users table using actor_id
    const { rows: actorRows } = await queryWithTenant<{ gender: string }>(
      tenantId,
      `SELECT gender FROM users WHERE tenant_id = $1 AND user_id = $2`,
      [tenantId, data.actor_id],
    );
    const actorGender = actorRows[0]?.gender ?? '';
    const isMale = actorGender.toLowerCase() === 'male';
    if (isMale && counselorGender.toLowerCase() !== 'male') {
      throw new Error('Gender rule: male personal staff can only book male counselor');
    }
  }

  if (!counselorId) {
    throw new Error('No counselor available');
  }

  const { rows } = await queryWithTenant<AppointmentRow>(
    tenantId,
    `INSERT INTO appointments (tenant_id, type, status, created_by, created_for, counselor_id, location, notes)
     VALUES ($1, 'personal', 'pending', $2, $3, $4, $5, $6) RETURNING *`,
    [tenantId, data.actor_id, data.created_for, counselorId, data.location ?? null, data.notes ?? null],
  );
  return { appointment: rows[0]!, matched_counselor_id: counselorId };
}

export async function updateAppointmentNotes(
  tenantId: string,
  appointmentId: string,
  actorId: string,
  notes: string,
): Promise<AppointmentRow | null> {
  const { rows } = await queryWithTenant<AppointmentRow>(
    tenantId,
    `UPDATE appointments SET notes = $1 WHERE appointment_id = $2 AND tenant_id = $3 RETURNING *`,
    [notes, appointmentId, tenantId],
  );
  const updated = rows[0] ?? null;
  if (updated) {
    await auditLog({
      action: 'APPOINTMENT_NOTES_UPDATED',
      entityType: 'appointments',
      entityId: appointmentId,
      after: updated as unknown as Record<string, unknown>,
      tenantId,
      actorId,
    });
  }
  return updated;
}

// Nurse mediation: update status/location/scheduled_at while sending notification placeholder
export async function mediateAppointment(
  tenantId: string,
  appointmentId: string,
  actorId: string,
  data: {
    status?: AppointmentRow['status'];
    scheduled_at?: string | null;
    location?: 'online' | 'offline' | null;
    notes?: string | null;
  },
): Promise<AppointmentRow | null> {
  const setClauses: string[] = [];
  const values: unknown[] = [];
  let idx = 1;

  if (data.status !== undefined) { setClauses.push(`status = $${idx++}`); values.push(data.status); }
  if (data.scheduled_at !== undefined) { setClauses.push(`scheduled_at = $${idx++}`); values.push(data.scheduled_at); }
  if (data.location !== undefined) { setClauses.push(`location = $${idx++}`); values.push(data.location); }
  if (data.notes !== undefined) { setClauses.push(`notes = $${idx++}`); values.push(data.notes); }
  setClauses.push(`updated_at = now()`);

  values.push(tenantId, appointmentId);
  const { rows } = await queryWithTenant<AppointmentRow>(
    tenantId,
    `UPDATE appointments SET ${setClauses.join(', ')} WHERE tenant_id = $${idx++} AND appointment_id = $${idx++} AND deleted_at IS NULL RETURNING *`,
    values,
  );
  return rows[0] ?? null;
}
