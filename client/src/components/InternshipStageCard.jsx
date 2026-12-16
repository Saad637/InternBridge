import { Link } from 'react-router';
import { Check } from 'lucide-react';
import Card from './ui/Card.jsx';
import Badge from './ui/Badge.jsx';
import { INTERNSHIP_STAGES, internshipStage } from '../config/internshipStatus.js';

const ORDER = ['not_started', 'interning', 'completed'];

// Where the student is: Not started -> Currently interning -> Internship completed.
// Comes from the student's profile as the server sends it (GET /me), so it is the same after a
// refresh or a new login, and it updates by itself when the Incharge releases the marks.
export default function InternshipStageCard({ status }) {
  const stage = internshipStage(status);
  const at = ORDER.indexOf(stage.key);
  return (
    <Card className="mb-6 p-5">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <p className="font-mono text-[11px] uppercase tracking-[0.2em] text-muted">Internship status</p>
          <p className="mt-1 text-lg font-bold text-white">{stage.label}</p>
          <p className="text-sm text-muted">{stage.note}</p>
        </div>
        {stage.key === 'completed' && (
          <Link to="/my-marks" className="text-sm font-semibold text-accent hover:underline">
            View my marks
          </Link>
        )}
      </div>
      <ol className="mt-4 grid grid-cols-3 gap-2" aria-label="Internship stages">
        {ORDER.map((key, i) => {
          const s = INTERNSHIP_STAGES[key];
          const done = i < at || (key === 'completed' && at === 2);
          const current = i === at;
          return (
            <li key={key} aria-current={current ? 'step' : undefined} className="flex flex-col gap-2">
              <span className={`h-1.5 rounded-full ${i <= at ? 'bg-accent' : 'bg-ink-700'}`} />
              <span className="flex items-center gap-1.5 text-xs">
                {done && <Check className="h-3.5 w-3.5 text-accent" />}
                {current ? <Badge tone={s.tone}>{s.label}</Badge> : <span className={i < at ? 'text-slate-200' : 'text-muted'}>{s.label}</span>}
              </span>
            </li>
          );
        })}
      </ol>
    </Card>
  );
}
