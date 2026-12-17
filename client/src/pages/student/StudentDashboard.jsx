import { useEffect, useState } from 'react';
import { Link } from 'react-router';
import { ArrowRight, Briefcase, Building2, CalendarClock, CheckCircle2, ExternalLink, Lock, Search, Sparkles } from 'lucide-react';
import { api } from '../../api/client.js';
import { useRefreshTick } from '../../hooks/useFetch.js';
import { useAuth } from '../../auth/AuthContext.jsx';
import Card from '../../components/ui/Card.jsx';
import Badge from '../../components/ui/Badge.jsx';
import Alert from '../../components/ui/Alert.jsx';
import PageHeader from '../../components/PageHeader.jsx';
import CompletenessBar from '../../components/CompletenessBar.jsx';
import { DOCUMENTS, STATUS, approvedInternship, remainingDocuments } from '../../config/documents.js';
import { statusInfo } from '../../config/internshipStatus.js';
import InternshipStageCard from '../../components/InternshipStageCard.jsx';

// Loads a list and gives [] if the call fails, so one failing panel never breaks the page.
// Pass null as the path to skip loading.
function useList(path, key) {
  const [list, setList] = useState(null);
  const tick = useRefreshTick({ enabled: Boolean(path) }); // keeps deadlines and documents current
  useEffect(() => {
    if (!path) return undefined;
    let alive = true;
    api
      .get(path)
      .then(({ data }) => alive && setList(data[key] ?? []))
      .catch(() => alive && setList([]));
    return () => {
      alive = false;
    };
  }, [path, key, tick]);
  return list;
}

// One of the two big panels. The panel for the student's current stage is "active".
function Panel({ active, icon: Icon, eyebrow, title, inactiveNote, children }) {
  return (
    <Card className={`relative p-6 ${active ? 'ring-2 ring-accent/60' : 'opacity-60'}`} aria-current={active ? 'step' : undefined}>
      <div className="flex items-start justify-between gap-3">
        <div className="flex items-center gap-3">
          <span className={`grid h-10 w-10 place-items-center rounded-full ${active ? 'bg-accent text-accent-ink' : 'bg-ink-700 text-muted'}`}>
            <Icon className="h-5 w-5" />
          </span>
          <div>
            <p className="font-mono text-[11px] font-semibold uppercase tracking-[0.2em] text-muted">{eyebrow}</p>
            <h2 className="text-lg font-bold text-white">{title}</h2>
          </div>
        </div>
        {active ? <Badge tone="brand">You are here</Badge> : <Badge>{inactiveNote}</Badge>}
      </div>
      <div className="mt-5 space-y-5">{children}</div>
    </Card>
  );
}

// opportunities is undefined for a student who is already doing an internship: the board is hidden for them.
function SeekingPanel({ active, completeness, opportunities, intake }) {
  const showOpportunities = opportunities !== undefined;
  const intakeStatus = STATUS[intake?.status ?? 'none'];
  const rejectedComment = intake?.status === 'rejected' ? intake.reviews?.at(-1)?.comment : null;
  return (
    <Panel active={active} icon={Search} eyebrow="Panel 1" title="Looking for an internship" inactiveNote="Done">
      {intake?.status === 'rejected' && (
        <Alert tone="error">
          The Internship Incharge rejected your internship agreement{rejectedComment ? `: "${rejectedComment}"` : '.'} Fix it on the{' '}
          <Link to="/documents" className="font-semibold underline">
            Documents
          </Link>{' '}
          page and send it again.
        </Alert>
      )}
      <CompletenessBar completeness={completeness} showItems={false} />
      <ol className="space-y-2 text-sm">
        <li className="flex items-center justify-between gap-3 rounded-xl border border-line/60 px-3 py-2">
          <span className="text-slate-200">1. Complete your profile and upload your CV</span>
          <Link to="/profile" className="font-semibold text-accent hover:underline">
            Profile
          </Link>
        </li>
        {showOpportunities && (
          <li className="flex items-center justify-between gap-3 rounded-xl border border-line/60 px-3 py-2">
            <span className="text-slate-200">2. Apply to companies on the opportunities board</span>
            <Link to="/opportunities" className="font-semibold text-accent hover:underline">
              Browse
            </Link>
          </li>
        )}
        <li className="flex items-center justify-between gap-3 rounded-xl border border-line/60 px-3 py-2">
          <span className="text-slate-200">{showOpportunities ? 3 : 2}. Got an offer? Fill in the internship agreement</span>
          <Badge tone={intakeStatus.tone}>{intakeStatus.label}</Badge>
        </li>
      </ol>
      {showOpportunities && (
        <div>
          <h3 className="mb-2 flex items-center gap-2 text-sm font-semibold text-slate-100">
            <Sparkles className="h-4 w-4 text-gold" /> Latest opportunities
          </h3>
          {opportunities === null ? (
            <p className="text-sm text-muted">Loading…</p>
          ) : opportunities.length === 0 ? (
            <p className="text-sm text-muted">Nothing posted yet. The Internship Incharge will post company links here.</p>
          ) : (
            <ul className="divide-y divide-line/50">
              {opportunities.slice(0, 3).map((o) => (
                <li key={o._id} className="flex items-center justify-between gap-3 py-2 text-sm">
                  <span>
                    <span className="font-medium text-white">{o.title}</span>
                    <span className="text-muted"> · {o.company}</span>
                  </span>
                  <a href={o.link} target="_blank" rel="noopener noreferrer" className="inline-flex items-center gap-1 font-semibold text-accent hover:underline">
                    Apply <ExternalLink className="h-3.5 w-3.5" />
                  </a>
                </li>
              ))}
            </ul>
          )}
        </div>
      )}
    </Panel>
  );
}

// Documents not approved yet, with what each is waiting for.
function RemainingDocuments({ submissions }) {
  const rows = remainingDocuments(submissions);
  if (rows.length === 0)
    return (
      <p className="flex items-center gap-2 rounded-xl border border-emerald-400/40 bg-emerald-500/10 px-3 py-2 text-sm text-emerald-200">
        <CheckCircle2 className="h-4 w-4" /> All documents are approved.
      </p>
    );
  return (
    <div>
      <h3 className="mb-2 text-sm font-semibold text-slate-100">
        Still remaining ({rows.length})
      </h3>
      <ul className="space-y-1.5 text-sm" aria-label="Documents still remaining">
        {rows.map((r) => (
          <li key={r.type} className="flex items-center justify-between gap-3 rounded-xl border border-line/60 px-3 py-2">
            <span>
              <span className="text-white">{r.label}</span>
              <span className="block text-xs text-muted">{r.note}</span>
            </span>
            <Badge tone={STATUS[r.status]?.tone ?? 'slate'}>{STATUS[r.status]?.label ?? r.status}</Badge>
          </li>
        ))}
      </ul>
    </div>
  );
}

function InterningPanel({ active, completed, intake, submissions, deadlines }) {
  const form = intake?.status === 'approved' ? intake.form : null;
  const weekly = submissions.filter((s) => s.docType === 'weekly_log');
  const approvedTypes = new Set(submissions.filter((s) => s.status === 'approved').map((s) => s.docType));
  const docsDone = DOCUMENTS.filter((d) => approvedTypes.has(d.type)).length;
  const upcoming = (deadlines ?? []).filter((d) => !d.locked).slice(0, 3);
  return (
    <Panel active={active} icon={Briefcase} eyebrow="Panel 2" title="Doing an internship" inactiveNote={completed ? 'Completed' : 'Opens when the Internship Incharge approves your internship agreement'}>
      {form ? (
        <div className="flex items-center gap-3 rounded-xl bg-ink-800 px-4 py-3">
          <Building2 className="h-5 w-5 text-accent" />
          <div className="text-sm">
            <p className="font-semibold text-white">
              {form.jobTitle} at {form.companyName}
            </p>
            <p className="text-muted">
              {new Date(form.startDate).toLocaleDateString()} to {new Date(form.endDate).toLocaleDateString()} · Site supervisor: {form.siteSupervisorName}
            </p>
          </div>
        </div>
      ) : (
        <p className="text-sm text-muted">Your company details appear here once the Internship Incharge approves your internship agreement.</p>
      )}
      <div className="grid grid-cols-2 gap-3">
        <div className="rounded-xl border border-line/60 p-3">
          <p className="text-xs text-muted">Documents approved</p>
          <p className="mt-1 font-mono text-2xl font-bold text-white">
            {docsDone}/{DOCUMENTS.length}
          </p>
        </div>
        <div className="rounded-xl border border-line/60 p-3">
          <p className="text-xs text-muted">Weekly logs approved</p>
          <p className="mt-1 font-mono text-2xl font-bold text-white">
            {weekly.filter((s) => s.status === 'approved').length}/{weekly.length}
          </p>
        </div>
      </div>
      {completed ? (
        <p className="flex items-center gap-2 rounded-xl border border-sky-400/40 bg-sky-500/10 px-3 py-2 text-sm text-sky-200">
          <Lock className="h-4 w-4" /> Your internship is completed. This part is closed: your documents are kept and can be viewed, but no longer submitted or changed.
        </p>
      ) : (
        <RemainingDocuments submissions={submissions} />
      )}
      {!completed && (
      <div>
        <h3 className="mb-2 flex items-center gap-2 text-sm font-semibold text-slate-100">
          <CalendarClock className="h-4 w-4 text-accent" /> Next deadlines
        </h3>
        {upcoming.length === 0 ? (
          <p className="text-sm text-muted">No open deadlines.</p>
        ) : (
          <ul className="space-y-1 text-sm">
            {upcoming.map((d) => (
              <li key={d.id} className="flex justify-between gap-3">
                <span className="text-slate-200">
                  {d.label}
                  {d.weekNo ? ` (week ${d.weekNo})` : ''}
                </span>
                <span className="font-mono text-muted">{new Date(d.yourDueAt).toLocaleDateString()}</span>
              </li>
            ))}
          </ul>
        )}
      </div>
      )}
      <Link to={completed ? '/my-marks' : '/documents'} className="inline-flex items-center gap-2 text-sm font-semibold text-accent hover:underline">
        {completed ? 'View my marks' : 'Open my documents'} <ArrowRight className="h-4 w-4" />
      </Link>
    </Panel>
  );
}

function DeadlineTable({ deadlines }) {
  if (!deadlines) return null;
  return (
    <Card className="overflow-hidden">
      <div className="flex items-center justify-between border-b border-line/60 px-6 py-4">
        <h2 className="flex items-center gap-2 font-semibold text-white">
          <CalendarClock className="h-5 w-5 text-accent" /> All deadlines
        </h2>
        <span className="rounded-full bg-white/90 px-3 py-1 text-xs font-semibold text-accent-ink">{deadlines.length}</span>
      </div>
      {deadlines.length === 0 ? (
        <p className="px-6 py-4 text-sm text-muted">No deadlines have been set yet.</p>
      ) : (
        <table className="w-full text-sm">
          <tbody className="divide-y divide-line/50">
            {deadlines.map((d) => (
              <tr key={d.id}>
                <td className="px-6 py-3 text-slate-200">
                  {d.label}
                  {d.weekNo ? ` (week ${d.weekNo})` : ''}
                </td>
                <td className="px-6 py-3 text-right">
                  <span className="inline-flex items-center gap-2">
                    {d.extended && <Badge tone="brand">Extended</Badge>}
                    {d.locked ? (
                      <Badge tone="rose">
                        <Lock className="mr-1 h-3 w-3" /> Closed, view only
                      </Badge>
                    ) : (
                      <span className="font-mono text-muted">{new Date(d.yourDueAt).toLocaleString()}</span>
                    )}
                  </span>
                </td>
              </tr>
            ))}
          </tbody>
        </table>
      )}
    </Card>
  );
}

export default function StudentDashboard() {
  const { user, me } = useAuth();
  const deadlines = useList('/me/deadlines', 'deadlines');
  const submissions = useList('/submissions?limit=100', 'items');
  const status = statusInfo(me.profile?.internshipStatus);
  const completed = me.profile?.internshipStatus === 'completed';
  // Panel 2 is active only while the internship is going on; once completed it is closed.
  const interning = me.profile?.internshipStatus === 'interning';
  // Students already doing an internship no longer see the opportunities board.
  const opportunities = useList(interning || completed ? null : '/opportunities', 'opportunities');
  // The internship agreement (or, for older students, their approved registration form).
  const intake = approvedInternship(submissions ?? []) ?? (submissions ?? []).find((s) => s.docType === 'agreement');

  return (
    <>
      <PageHeader
        eyebrow="Student dashboard"
        title={`Welcome back, ${user.name}`}
        subtitle={
          <span className="flex flex-wrap items-center gap-2">
            {me.profile?.regNo && <span className="font-mono">{me.profile.regNo}</span>}
            {me.profile?.program?.code && <Badge>{me.profile.program.code}</Badge>}
            {me.supervisor ? <span>Supervisor: {me.supervisor.name}</span> : me.supervisor === null && <Badge tone="rose">No supervisor assigned yet</Badge>}
            <Badge tone={status.tone}>{status.long}</Badge>
          </span>
        }
        chip={me.completeness ? `Profile ${me.completeness.percent}%` : null}
      />
      <InternshipStageCard status={me.profile?.internshipStatus} />
      <div className="mb-6 grid gap-6 lg:grid-cols-2">
        <SeekingPanel active={!interning && !completed} completeness={me.completeness} opportunities={interning || completed ? undefined : opportunities} intake={intake} />
        <InterningPanel active={interning} completed={completed} intake={intake} submissions={submissions ?? []} deadlines={deadlines} />
      </div>
      <DeadlineTable deadlines={deadlines} />
    </>
  );
}
