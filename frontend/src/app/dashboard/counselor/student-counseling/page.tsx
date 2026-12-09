'use client';

import { useEffect, useMemo, useState } from 'react';
import Link from 'next/link';
import { format } from 'date-fns';
import { id as idLocale } from 'date-fns/locale';
import {
  CalendarClock,
  CheckCircle2,
  Eye,
  Inbox,
  NotebookPen,
  Play,
  RefreshCw,
  ShieldAlert,
  UserRound,
  Users,
} from 'lucide-react';

import { Card, CardContent, CardDescription, CardFooter, CardHeader, CardTitle } from '@/components/ui/card';
import { Button } from '@/components/ui/button';
import { EmptyState, PageHeader } from '@/components/ui/page-header';
import { StatCard } from '@/components/ui/stat-card';
import { StatusBadge, severityTone } from '@/components/ui/status-badge';
import { Dialog, DialogContent, DialogDescription, DialogHeader, DialogTitle } from '@/components/ui/dialog';
import { Loader2 } from 'lucide-react';
import { toast } from 'sonner';
import {
  DataTable,
  TableBody,
  TableCell,
  TableHead,
  TableHeaderCell,
  TableRow,
} from '@/components/ui/data-table';
import { useAuth } from '@/lib/auth';
import { apiClient } from '@/lib/api-client';
import { cn } from '@/lib/utils';
import { SessionNoteDialog, type EditableSession } from './session-note-dialog';

interface StudentSession {
  appointment_id: string;
  type: 'student' | 'personal';
  status: string;
  scheduled_at: string | null;
  location: string | null;
  notes: string | null;
  created_for: string;
  created_by: string;
  student_id?: string | null;
  /** `Kasus Nama #id (Kategori — Kelompok)` — null bila tidak tertaut kasus. */
  case_title?: string | null;
  linked_case_id?: string | null;
  student_name?: string | null;
  created_at: string;
  counselor_name?: string | null;
  /** Jumlah catatan sesi tersimpan untuk janji temu ini. */
  session_count?: number;
  /** Status tindak lanjut dari catatan sesi TERAKHIR — dasar munculnya aksi "Rujukan". */
  last_followup_status?: string | null;
}

const STATUS_LABEL: Record<string, string> = {
  pending: 'Menunggu',
  confirmed: 'Terkonfirmasi',
  awaiting_psychologist_availability: 'Menunggu Ketersediaan Psikolog',
  cancelled: 'Dibatalkan',
  completed: 'Selesai',
};

type SessionFilter = 'all' | 'unscheduled' | 'confirmed' | 'done';

const FILTER_DESCRIPTION: Record<SessionFilter, string> = {
  all: 'Semua sesi konseling siswa yang ditangani Anda.',
  unscheduled: 'Sesi yang masih menunggu penentuan jadwal.',
  confirmed: 'Sesi yang sudah terkonfirmasi jadwalnya.',
  done: 'Sesi yang sudah selesai atau dibatalkan.',
};

function apptTone(status: string) {
  if (status === 'awaiting_psychologist_availability') return 'purple' as const;
  if (status === 'cancelled') return 'warning' as const;
  return severityTone(status);
}

function formatSchedule(at: string | null): string {
  if (!at) return '';
  const d = new Date(at);
  return `${d.toLocaleDateString('id-ID', { weekday: 'short', day: 'numeric', month: 'short', year: 'numeric' })}, ${d.toLocaleTimeString('id-ID', { hour: '2-digit', minute: '2-digit' })}`;
}

export default function StudentCounselingCounselorPage() {
  const { user } = useAuth();
  const [sessions, setSessions] = useState<StudentSession[]>([]);
  const [loading, setLoading] = useState(true);
  const [filter, setFilter] = useState<SessionFilter>('all');
  // Catatan Sesi ("Mulai") — bisa dibuka kembali nanti via sesi tersimpan.
  const [noteFor, setNoteFor] = useState<StudentSession | null>(null);
  const [noteSessions, setNoteSessions] = useState<EditableSession[]>([]);
  const [noteLoading, setNoteLoading] = useState(false);
  const [editingSession, setEditingSession] = useState<EditableSession | null>(null);

  const openSessionNote = async (s: StudentSession) => {
    setNoteFor(s);
    setNoteSessions([]);
    setEditingSession(null);
    setNoteLoading(true);
    const res = await apiClient<EditableSession[]>(`/appointments/${s.appointment_id}/sessions`);
    setNoteLoading(false);
    if (res.success && Array.isArray(res.data)) {
      setNoteSessions(res.data as EditableSession[]);
      // Sudah ada catatan → langsung buka catatan sesi terakhir untuk dilanjutkan.
      if (res.data.length > 0) setEditingSession(res.data[res.data.length - 1]);
    }
  };

  /* ── Rujukan: Kuesioner Bantuan Profesional ─────────────────────────────
   * Muncul di aksi sesi setelah konselor menyimpan catatan dengan tindak
   * lanjut status "Rujukan direkomendasikan" (referral_direkomendasikan).
   * Kuesioner dipindah dari laman kasus guru ke sini. Jika skor memenuhi
   * ambang → rekomendasi "professional" → di laman kasus guru, kartu
   * "Janji Temu Terkait" otomatis menampilkan undangan orang tua.
   */
  interface RujukanQuestion {
    question_id: string;
    question_text: string;
    question_type: string;
    is_required?: boolean;
  }
  interface RujukanOption {
    answer_id: string;
    answer_text: string;
    score: number;
  }

  const [referralFor, setReferralFor] = useState<StudentSession | null>(null);
  const [rqLoading, setRqLoading] = useState(false);
  const [rqQuestions, setRqQuestions] = useState<RujukanQuestion[]>([]);
  const [rqAnswersMap, setRqAnswersMap] = useState<Record<string, RujukanOption[]>>({});
  const [rqAnswers, setRqAnswers] = useState<Record<string, string>>({});
  const [rqThreshold, setRqThreshold] = useState(7);
  const [rqSubmitting, setRqSubmitting] = useState(false);

  const openReferral = async (s: StudentSession) => {
    setReferralFor(s);
    setRqAnswers({});
    setRqQuestions([]);
    setRqAnswersMap({});
    setRqLoading(true);
    try {
      const [qRes, tRes] = await Promise.all([
        apiClient<RujukanQuestion[]>('/quisioner/questions?context=appointment'),
        apiClient<{ threshold: number }>('/quisioner/threshold'),
      ]);
      const qs = qRes.success && Array.isArray(qRes.data) ? qRes.data : [];
      setRqQuestions(qs);
      if (tRes.success && tRes.data) setRqThreshold(tRes.data.threshold);
      const maps: Record<string, RujukanOption[]> = {};
      await Promise.all(
        qs.map(async (q) => {
          const r = await apiClient<RujukanOption[]>(`/quisioner/questions/${q.question_id}/answers`);
          maps[q.question_id] = r.success && Array.isArray(r.data) ? r.data : [];
        }),
      );
      setRqAnswersMap(maps);
    } finally {
      setRqLoading(false);
    }
  };

  const rqTotalScore = Object.entries(rqAnswers).reduce((sum, [qid, aid]) => {
    const opt = (rqAnswersMap[qid] ?? []).find((o) => o.answer_id === aid);
    return sum + (opt?.score ?? 0);
  }, 0);
  const rqRecommendation = rqTotalScore >= rqThreshold ? 'professional' : 'internal';

  const handleReferralSubmit = async () => {
    if (!referralFor?.linked_case_id) return;
    const missing = rqQuestions.filter((q) => q.is_required && !rqAnswers[q.question_id]);
    if (missing.length > 0) {
      toast.error('Masih ada pertanyaan wajib yang belum dijawab.');
      return;
    }
    setRqSubmitting(true);
    try {
      const payloadAnswers = rqQuestions.map((q) => {
        const opts = rqAnswersMap[q.question_id] ?? [];
        const match = opts.find((o) => o.answer_id === rqAnswers[q.question_id]);
        return {
          question_id: q.question_id,
          answer_text: match ? match.answer_text : String(rqAnswers[q.question_id] ?? ''),
          score: match ? match.score : 0,
        };
      });
      const res = await apiClient(`/cases/${referralFor.linked_case_id}/counseling`, {
        method: 'POST',
        body: {
          answers: payloadAnswers,
          submitted_by: user?.user_id,
          student_id: referralFor.student_id,
        },
      });
      if (!res.success) throw new Error(res.error || 'Gagal mengirim kuesioner.');
      toast.success(
        rqRecommendation === 'professional'
          ? 'Kuesioner terkirim — undangan orang tua kini tersedia di kartu Janji Temu Terkait pada laman kasus guru.'
          : 'Kuesioner terkirim — skor di bawah ambang, penanganan internal.',
      );
      setReferralFor(null);
      await load();
    } catch (e) {
      toast.error(e instanceof Error ? e.message : 'Gagal mengirim kuesioner.');
    } finally {
      setRqSubmitting(false);
    }
  };

  const load = async () => {
    setLoading(true);
    const res = await apiClient<StudentSession[]>('/appointments/student-sessions?limit=100');
    if (res.success && Array.isArray(res.data)) setSessions(res.data as StudentSession[]);
    else if (!res.success) setSessions([]);
    setLoading(false);
  };

  useEffect(() => {
    if (user?.role === 'COUNSELOR' || user?.role === 'PSYCHOLOGIST') load();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [user?.role]);

  const filtered = useMemo(() => {
    switch (filter) {
      case 'unscheduled':
        return sessions.filter((s) => !s.scheduled_at || s.status === 'pending');
      case 'confirmed':
        return sessions.filter((s) => s.status === 'confirmed');
      case 'done':
        return sessions.filter((s) => s.status === 'completed' || s.status === 'cancelled');
      default:
        return sessions;
    }
  }, [sessions, filter]);

  const stats = useMemo(() => {
    const unscheduled = sessions.filter((s) => !s.scheduled_at || s.status === 'pending').length;
    const confirmed = sessions.filter((s) => s.status === 'confirmed').length;
    const done = sessions.filter((s) => s.status === 'completed' || s.status === 'cancelled').length;
    return { total: sessions.length, unscheduled, confirmed, done };
  }, [sessions]);

  if (!user || (user.role !== 'COUNSELOR' && user.role !== 'PSYCHOLOGIST')) {
    return (
      <div className="space-y-6">
        <PageHeader
          title="Konseling Siswa"
          description="Kelola janji temu dan catat sesi konseling siswa."
        />
        <Card>
          <CardContent>
            <EmptyState
              icon={<ShieldAlert className="size-6" />}
              title="Akses dibatasi"
              description="Halaman ini hanya dapat diakses oleh Konselor atau Psikolog. Silakan hubungi administrator sekolah bila Anda merasa seharusnya memiliki akses."
            />
          </CardContent>
        </Card>
      </div>
    );
  }

  return (
    <div className="space-y-6">
      <PageHeader
        title="Konseling Siswa"
        description="Kelola janji temu dan catat sesi konseling siswa."
        actions={
          <>
            <Button
              variant={filter === 'all' ? 'default' : 'outline'}
              size="sm"
              onClick={() => setFilter('all')}
              aria-pressed={filter === 'all'}
            >
              Semua
            </Button>
            <Button
              variant={filter === 'unscheduled' ? 'default' : 'outline'}
              size="sm"
              onClick={() => setFilter('unscheduled')}
              aria-pressed={filter === 'unscheduled'}
              className="gap-1.5"
            >
              <CalendarClock className="size-3.5" />
              Perlu Dijadwalkan
            </Button>
            <Button
              variant={filter === 'confirmed' ? 'default' : 'outline'}
              size="sm"
              onClick={() => setFilter('confirmed')}
              aria-pressed={filter === 'confirmed'}
              className="gap-1.5"
            >
              <CheckCircle2 className="size-3.5" />
              Terkonfirmasi
            </Button>
            <Button
              variant={filter === 'done' ? 'default' : 'outline'}
              size="sm"
              onClick={() => setFilter('done')}
              aria-pressed={filter === 'done'}
            >
              Selesai
            </Button>
            <Button variant="outline" size="sm" onClick={load} disabled={loading} className="gap-1.5">
              <RefreshCw className={cn('size-3.5', loading && 'animate-spin')} />
              Muat ulang
            </Button>
          </>
        }
      />

      <div className="grid gap-4 sm:grid-cols-2 xl:grid-cols-4">
        <StatCard
          label="Total Sesi Siswa"
          value={loading ? '—' : stats.total}
          hint="Janji temu konseling siswa yang Anda tangani"
          icon={<Inbox className="size-5" />}
          iconTone="blue"
        />
        <StatCard
          label="Perlu Dijadwalkan"
          value={loading ? '—' : stats.unscheduled}
          hint="Menunggu pemilihan jadwal slot"
          icon={<CalendarClock className="size-5" />}
          iconTone="yellow"
          trend={!loading && stats.unscheduled > 0 ? 'up' : 'flat'}
          trendLabel={!loading && stats.unscheduled > 0 ? 'Perlu ditindaklanjuti' : 'Tidak ada'}
        />
        <StatCard
          label="Terkonfirmasi"
          value={loading ? '—' : stats.confirmed}
          hint="Jadwal sudah ditetapkan"
          icon={<CheckCircle2 className="size-5" />}
          iconTone="green"
        />
        <StatCard
          label="Siswa Ditangani"
          value={loading ? '—' : new Set(sessions.map((s) => s.student_id).filter(Boolean)).size}
          hint="Jumlah siswa unik pada daftar ini"
          icon={<Users className="size-5" />}
          iconTone="purple"
        />
      </div>

      <Card>
        <CardHeader>
          <CardTitle>Daftar Sesi Siswa</CardTitle>
          <CardDescription>{FILTER_DESCRIPTION[filter]}</CardDescription>
        </CardHeader>
        <CardContent>
          {loading ? (
            <div className="space-y-3">
              {[0, 1, 2].map((i) => (
                <div key={i} className="h-14 animate-pulse rounded-xl bg-muted" />
              ))}
              <p className="text-sm text-muted-foreground">Memuat sesi siswa…</p>
            </div>
          ) : filtered.length === 0 ? (
            <EmptyState
              icon={<UserRound className="size-6" />}
              title="Belum ada sesi konseling siswa"
              description="Anda belum memiliki sesi pada filter ini. Janji temu hasil skrining siswa akan tampil di sini setelah ditugaskan ke Anda."
              action={
                filter !== 'all' ? (
                  <Button variant="outline" size="sm" onClick={() => setFilter('all')}>
                    Tampilkan semua sesi
                  </Button>
                ) : undefined
              }
            />
          ) : (
            <DataTable>
              <TableHead>
                <TableRow>
                  <TableHeaderCell scope="col">Siswa</TableHeaderCell>
                  <TableHeaderCell scope="col">Jadwal</TableHeaderCell>
                  <TableHeaderCell scope="col">Kasus Terkait</TableHeaderCell>
                  <TableHeaderCell scope="col">Status</TableHeaderCell>
                  <TableHeaderCell scope="col">Dibuat</TableHeaderCell>
                  <TableHeaderCell scope="col" className="text-right">Aksi</TableHeaderCell>
                </TableRow>
              </TableHead>
              <TableBody>
                {filtered.map((s) => (
                  <TableRow key={s.appointment_id}>
                    <TableCell>
                      <div className="flex items-center gap-2.5">
                        <span className="flex size-8 shrink-0 items-center justify-center rounded-full bg-primary-soft text-xs font-semibold text-primary">
                          {(s.student_name ?? s.case_title ?? '?').charAt(0)?.toUpperCase()}
                        </span>
                        <div className="min-w-0">
                          <p className="truncate text-sm font-semibold text-heading">
                            {s.student_name ?? 'Siswa'}
                          </p>
                          <p className="truncate text-xs text-muted-foreground">
                            Konseling Siswa
                          </p>
                        </div>
                      </div>
                    </TableCell>
                    <TableCell>
                      {s.scheduled_at ? (
                        <p className="whitespace-nowrap text-sm font-medium text-heading">
                          {formatSchedule(s.scheduled_at)}
                        </p>
                      ) : (
                        <span className="text-sm text-muted-foreground/70">Belum dijadwalkan</span>
                      )}
                    </TableCell>
                    <TableCell>
                      {s.case_title ? (
                        <p className="max-w-[280px] truncate text-sm text-secondary-text">
                          {s.case_title}
                        </p>
                      ) : (
                        <span className="text-sm text-muted-foreground/70">—</span>
                      )}
                    </TableCell>
                    <TableCell>
                      <StatusBadge
                        tone={apptTone(s.status)}
                        label={STATUS_LABEL[s.status] ?? s.status}
                      />
                    </TableCell>
                    <TableCell>
                      <p className="text-xs text-secondary-text">
                        {format(new Date(s.created_at), 'dd MMM yyyy, HH:mm', { locale: idLocale })}
                      </p>
                    </TableCell>
                    <TableCell className="text-right">
                      <div className="inline-flex justify-end gap-2">
                        <Button
                          size="xs"
                          variant="outline"
                          className="gap-1.5"
                          disabled={noteLoading && noteFor?.appointment_id === s.appointment_id}
                          onClick={() => openSessionNote(s)}
                        >
                          {noteLoading && noteFor?.appointment_id === s.appointment_id ? (
                            <RefreshCw className="size-3.5 animate-spin" />
                          ) : (
                            <Play className="size-3.5" />
                          )}
                          {s.session_count && s.session_count > 0 ? `Lanjutkan (${s.session_count})` : 'Mulai'}
                        </Button>
                        {s.linked_case_id ? (
                          <Button
                            size="xs"
                            variant="outline"
                            className="gap-1.5"
                            render={<Link href={`/dashboard/cases/${s.linked_case_id}`} />}
                          >
                            <Eye className="size-3.5" />
                            Detail
                          </Button>
                        ) : null}
                        {s.linked_case_id && s.last_followup_status === 'referral_direkomendasikan' ? (
                          <Button size="xs" className="gap-1.5" onClick={() => openReferral(s)}>
                            <ShieldAlert className="size-3.5" />
                            Rujukan
                          </Button>
                        ) : null}
                      </div>
                    </TableCell>
                  </TableRow>
                ))}
              </TableBody>
            </DataTable>
          )}
        </CardContent>
        <CardFooter>
          <p className="text-xs text-muted-foreground">
            Menampilkan {filtered.length} sesi siswa
            {filter !== 'all' ? ` pada filter ${FILTER_DESCRIPTION[filter].charAt(0).toLowerCase()}${FILTER_DESCRIPTION[filter].slice(1)}` : ''}.
          </p>
        </CardFooter>
      </Card>

      {/* Dialog Catatan Sesi ("Mulai"/"Lanjutkan") — catatan tersimpan & bisa dibuka kembali */}
      {noteFor ? (
        <SessionNoteDialog
          open={!!noteFor}
          onOpenChange={(o) => {
            if (!o) {
              setNoteFor(null);
              setEditingSession(null);
              setNoteSessions([]);
            }
          }}
          appointmentId={noteFor.appointment_id}
          studentName={noteFor.student_name ?? noteFor.case_title ?? undefined}
          session={editingSession}
          onSaved={async () => {
            await load();
            // Muat ulang daftar sesi agar "Lanjutkan (n)" dan pemilihan sesi tetap akurat.
            const res = await apiClient<EditableSession[]>(`/appointments/${noteFor.appointment_id}/sessions`);
            if (res.success && Array.isArray(res.data)) setNoteSessions(res.data as EditableSession[]);
          }}
        />
      ) : null}

      {/* Dialog Rujukan — Kuesioner Bantuan Profesional */}
      <Dialog open={!!referralFor} onOpenChange={(o) => { if (!o) setReferralFor(null); }}>
        <DialogContent className="sm:max-w-[50vw] max-h-[85vh] overflow-y-auto">
          <DialogHeader>
            <DialogTitle>Kuesioner Bantuan Profesional</DialogTitle>
            <DialogDescription>
              Nilai kebutuhan bantuan profesional untuk{' '}
              {referralFor?.student_name ?? referralFor?.case_title ?? 'siswa'}. Ambang rujukan:{' '}
              {rqThreshold} poin — jika skor memenuhi ambang, undangan orang tua otomatis tersedia
              di kartu Janji Temu Terkait pada laman kasus guru.
            </DialogDescription>
          </DialogHeader>
          {rqLoading ? (
            <div className="flex flex-col items-center gap-3 py-12">
              <Loader2 className="size-7 animate-spin text-primary" />
              <p className="text-sm text-muted-foreground">Memuat kuesioner…</p>
            </div>
          ) : (
            <div className="space-y-5">
              {rqQuestions.map((q) => {
                const opts = rqAnswersMap[q.question_id] ?? [];
                const selected = rqAnswers[q.question_id];
                return (
                  <div key={q.question_id} className="space-y-2 rounded-xl border border-border bg-muted/40 p-4">
                    <p className="text-sm font-medium">
                      {q.question_text}
                      {q.is_required ? <span className="text-danger"> *</span> : null}
                    </p>
                    <div className="flex flex-col gap-1.5">
                      {opts.map((o) => (
                        <label key={o.answer_id} className="flex cursor-pointer items-center gap-2 text-sm">
                          <input
                            type="radio"
                            name={`rq-${q.question_id}`}
                            className="size-4"
                            checked={selected === o.answer_id}
                            onChange={() => setRqAnswers((prev) => ({ ...prev, [q.question_id]: o.answer_id }))}
                          />
                          <span className="flex-1">{o.answer_text}</span>
                          <StatusBadge tone="neutral" dot={false} label={`${o.score} poin`} />
                        </label>
                      ))}
                    </div>
                  </div>
                );
              })}

              {rqQuestions.length > 0 ? (
                <div className="space-y-3 rounded-xl border border-border bg-muted/40 p-4">
                  <div className="grid gap-3 sm:grid-cols-2">
                    <div>
                      <p className="card-label mb-1">Total skor</p>
                      <p className="text-sm">
                        <span className="font-semibold">{rqTotalScore}</span> / ambang{' '}
                        <span className="font-semibold">{rqThreshold}</span>
                      </p>
                    </div>
                    <div>
                      <p className="card-label mb-1">Rekomendasi sementara</p>
                      <StatusBadge
                        tone={rqRecommendation === 'professional' ? 'danger' : 'success'}
                        label={rqRecommendation === 'professional' ? 'Bantuan Profesional (Psikolog)' : 'Penanganan Internal'}
                      />
                    </div>
                  </div>
                  <div className="flex justify-end gap-2">
                    <Button variant="outline" size="sm" onClick={() => setReferralFor(null)}>Batal</Button>
                    <Button size="sm" onClick={handleReferralSubmit} disabled={rqSubmitting}>
                      {rqSubmitting ? <Loader2 className="size-4 animate-spin" /> : <ShieldAlert className="size-4" />}
                      {rqSubmitting ? 'Mengirim…' : 'Kirim Kuesioner Rujukan'}
                    </Button>
                  </div>
                </div>
              ) : (
                <p className="text-sm text-muted-foreground">Kuesioner belum tersedia.</p>
              )}
            </div>
          )}
        </DialogContent>
      </Dialog>

      {/* Pemilih sesi tersimpan — muncul bila ada lebih dari satu catatan */}
      {noteFor && noteSessions.length > 1 ? (
        <div className="fixed bottom-4 left-1/2 z-50 -translate-x-1/2 rounded-full border border-border bg-card px-4 py-2 shadow-lg">
          <div className="flex items-center gap-2">
            <NotebookPen className="size-3.5 text-muted-foreground" />
            <span className="text-xs text-muted-foreground">Buka sesi:</span>
            {noteSessions.map((ses) => (
              <button
                key={ses.session_id}
                type="button"
                onClick={() => setEditingSession(ses)}
                className={cn(
                  'rounded-full px-2.5 py-0.5 text-xs font-medium transition-colors',
                  editingSession?.session_id === ses.session_id
                    ? 'bg-primary text-primary-foreground'
                    : 'bg-muted text-secondary-text hover:bg-muted/70',
                )}
              >
                Sesi {ses.session_number}
              </button>
            ))}
            <button
              type="button"
              onClick={() => setEditingSession(null)}
              className={cn(
                'rounded-full px-2.5 py-0.5 text-xs font-medium transition-colors',
                !editingSession
                  ? 'bg-primary text-primary-foreground'
                  : 'bg-muted text-secondary-text hover:bg-muted/70',
              )}
            >
              + Baru
            </button>
          </div>
        </div>
      ) : null}
    </div>
  );
}
