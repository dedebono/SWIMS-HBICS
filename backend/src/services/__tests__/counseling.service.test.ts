import { describe, it, expect, vi, beforeEach } from 'vitest';

// Route each SQL statement to a canned result by matching a substring.
const { mockQuery, calls, boundParams } = vi.hoisted(() => ({
  mockQuery: vi.fn(),
  calls: [] as string[],
  boundParams: [] as unknown[][],
}));

vi.mock('../../db/pool.js', async (importOriginal) => {
  const actual = await importOriginal<typeof import('../db/pool.js')>();
  return {
    ...actual,
    queryWithTenant: vi.fn(async (tenantId: string, sql: string, params: unknown[] = []) =>
      route(tenantId, sql, params),
    ),
  };
});

vi.mock('../../utils/audit-log.js', () => ({ auditLog: vi.fn().mockResolvedValue(undefined) }));

// ALUR BARU: professional TIDAK auto-rujuk psikolog. Mock harus terpanggil-nol.
const referral = vi.hoisted(() => ({
  createReferralToken: vi.fn().mockResolvedValue({ token: 'tok-123', tokenId: 'tokid-1' }),
  sendReferralNotification: vi.fn().mockResolvedValue({ success: true }),
}));
vi.mock('../psychologist-referral.service.js', () => referral);

const inApp = vi.hoisted(() => ({
  createNotification: vi.fn().mockResolvedValue(null),
  notifyUsers: vi.fn().mockResolvedValue(undefined),
}));
vi.mock('../notifications.service.js', () => inApp);

/** The active appointment_* question list the teacher form renders. */
vi.mock('../quisioner-lists.service.js', () => ({
  getActiveListForDomain: vi.fn().mockResolvedValue({
    question_list_id: 'list-1',
    name: 'Skrining Awal SISWA',
  }),
}));

/**
 * Rows for the two questions the mocked submission uses. `q1` is the scored
 * multiple-choice option (score is recomputed server-side from
 * `quisioner_answers`), `q2` is optional so it never gates the submission.
 */
const QUESTION_ROWS = [
  { question_id: 'q1', question_text: 'Q1', question_type: 'multiple_choice', is_required: true },
  { question_id: 'q2', question_text: 'Q2', question_type: 'text', is_required: false },
];

/**
 * Score the mocked `q1` option returns. The branch under test ('internal' vs
 * 'professional') is decided by this, because validateCounselingAnswers
 * recomputes the total server-side from the option rows — never from the score
 * the caller sent. Set by `answers()` on each call.
 */
let optionScore = 0;

/** Option rows — `validateCounselingAnswers` recomputes the score from these. */
function answerRows(score: number) {
  return [{ question_id: 'q1', answer_text: 'x', score }];
}

import { submitCaseCounseling } from '../counseling.service.js';

const TENANT = 'tenant-1';
const CASE_ID = 'case-1';
const STUDENT = 'student-1';
const TEACHER = 'teacher-1'; // a real users row — created_for FKs here
const COUNSELOR = 'counselor-1'; // assigned_counselor of the case

/**
 * Build an answers payload whose total score decides the branch. The score is
 * mirrored onto `optionScore` so the mocked option row returns the same value —
 * the service recomputes the total from the option rows, not from this payload.
 */
function answers(total: number) {
  optionScore = total;
  return [{ question_id: 'q1', answer_text: 'x', score: total }];
}

/**
 * Shared routing for every mockImplementation in this file. Returns the canned
 * result for a statement, or null when it is not one of the known ones.
 */
async function route(tenantId: string, sql: string, params: unknown[] = []) {
  calls.push(sql.replace(/\s+/g, ' ').trim());
  boundParams.push(params);

  // Required-question set + answer options used by validateCounselingAnswers.
  if (sql.includes('FROM quisioner_questions') && sql.includes('is_required')) {
    return { rows: QUESTION_ROWS, rowCount: QUESTION_ROWS.length };
  }
  if (sql.includes('FROM quisioner_answers')) {
    return { rows: answerRows(optionScore), rowCount: 1 };
  }

  // counseling_submissions INSERT ... RETURNING
  if (sql.includes('INSERT INTO counseling_submissions')) {
    return {
      rows: [{
        submission_id: 'sub-1', tenant_id: tenantId, case_id: params[1],
        submitted_by: params[2], student_id: params[3],
        recommendation: 'professional', score: params[5], answers: [], submitted_at: new Date(),
      }],
      rowCount: 1,
    };
  }

  // counseling_submissions duplicate check → none
  if (sql.includes('FROM counseling_submissions')) return { rows: [] };

  // Konselor penanggung jawab kasus (alur professional baru).
  if (sql.includes('SELECT assigned_counselor FROM cases')) {
    return { rows: [{ assigned_counselor: COUNSELOR }] };
  }
  // Fallback: konselor aktif pertama saat kasus tidak punya assigned_counselor.
  if (sql.includes("role = 'COUNSELOR'")) {
    return { rows: [{ user_id: COUNSELOR }] };
  }

  return { rows: [], rowCount: 0 };
}

describe('submitCaseCounseling — counselor-led referral flow', () => {
  beforeEach(() => {
    vi.clearAllMocks();
    calls.length = 0;
    boundParams.length = 0;
    mockQuery.mockResolvedValue({ rows: [] });
  });

  it('inserts created_for as a USER id, never a student_id (FK is users(user_id))', async () => {
    await submitCaseCounseling(TENANT, {
      caseId: CASE_ID,
      answers: answers(3), // → 'internal' branch
      submitted_by: TEACHER,
      student_id: STUDENT,
    });

    const idx = calls.findIndex((s) => s.includes('INSERT INTO appointments'));
    expect(idx).toBeGreaterThanOrEqual(0);
    // positional params: [tenantId, created_by, created_for, student_id, ...]
    const params = boundParams[idx];
    expect(params[2]).toBe(TEACHER);   // created_for → a users row, not a student
    expect(params[3]).toBe(STUDENT);   // student_id carries the student
  });

  it('professional branch: appointment goes to the case counselor with status pending', async () => {
    await submitCaseCounseling(TENANT, {
      caseId: CASE_ID,
      answers: answers(9), // → 'professional'
      submitted_by: TEACHER,
      student_id: STUDENT,
    });

    const idx = calls.findIndex((s) => s.includes('INSERT INTO appointments'));
    expect(idx).toBeGreaterThanOrEqual(0);
    const sql = calls[idx];
    expect(sql).toContain("'pending'");
    expect(sql).toContain('counselor_id');

    const params = boundParams[idx];
    expect(params[2]).toBe(COUNSELOR); // created_for → konselor
    expect(params[4]).toBe(COUNSELOR); // counselor_id → konselor
    expect(params[3]).toBe(STUDENT);
  });

  it('professional branch: notifies the counselor in-app, never the parent WA referral', async () => {
    await submitCaseCounseling(TENANT, {
      caseId: CASE_ID,
      answers: answers(9),
      submitted_by: TEACHER,
      student_id: STUDENT,
    });

    expect(inApp.createNotification).toHaveBeenCalledWith(
      TENANT,
      expect.objectContaining({
        user_id: COUNSELOR,
        type: 'COUNSELING_REFERRAL',
        link: `/dashboard/cases/${CASE_ID}`,
      }),
    );
    // Tidak langsung ke psikolog: token rujukan & WA orang tua TIDAK terkirim.
    expect(referral.createReferralToken).not.toHaveBeenCalled();
    expect(referral.sendReferralNotification).not.toHaveBeenCalled();
  });

  it('professional branch: no query ever reads parent contact from students', async () => {
    await submitCaseCounseling(TENANT, {
      caseId: CASE_ID,
      answers: answers(9),
      submitted_by: TEACHER,
      student_id: STUDENT,
    });

    // Tabel students tidak punya parent_phone — alur baru tidak menyentuhnya.
    const studentQuery = calls.find((s) => s.includes('FROM students'));
    expect(studentQuery).toBeUndefined();
  });

  it('professional branch: falls back to the first active counselor when the case has none', async () => {
    // Override routing: kasus tanpa assigned_counselor.
    const pool = await import('../../db/pool.js');
    (pool.queryWithTenant as any).mockImplementation(async (t: string, sql: string, params: unknown[] = []) => {
      calls.push(sql.replace(/\s+/g, ' ').trim());
      boundParams.push(params);
      if (sql.includes('SELECT assigned_counselor FROM cases')) return { rows: [{ assigned_counselor: null }] };
      if (sql.includes("role = 'COUNSELOR'")) return { rows: [{ user_id: COUNSELOR }] };
      return route(t, sql, params);
    });

    await submitCaseCounseling(TENANT, {
      caseId: CASE_ID,
      answers: answers(9),
      submitted_by: TEACHER,
      student_id: STUDENT,
    });

    const idx = calls.findIndex((s) => s.includes('INSERT INTO appointments'));
    const params = boundParams[idx];
    expect(params[2]).toBe(COUNSELOR); // fallback konselor aktif
    expect(inApp.createNotification).toHaveBeenCalledWith(
      TENANT,
      expect.objectContaining({ user_id: COUNSELOR }),
    );
  });

  it('still persists the submission when the notification fails (non-fatal)', async () => {
    inApp.createNotification.mockRejectedValueOnce(new Error('notification service down'));

    await expect(
      submitCaseCounseling(TENANT, {
        caseId: CASE_ID,
        answers: answers(9),
        submitted_by: TEACHER,
        student_id: STUDENT,
      }),
    ).resolves.toBeDefined();
  });
});
