import { useEffect, useState } from 'react';
import { Navigate, useLocation, useNavigate } from 'react-router';
import { useAuth } from '../auth/AuthContext.jsx';
import { errorMessage } from '../api/client.js';
import { ACCENTS, applyAccent, savedAccent } from '../theme/accent.js';
import Button from '../components/ui/Button.jsx';
import Input from '../components/ui/Input.jsx';
import Alert from '../components/ui/Alert.jsx';
import Select from '../components/ui/Select.jsx';
import { STAFF_ROLES } from '../config/roles.js';
import Logo from '../components/Logo.jsx';
import { BRAND } from '../config/brand.js';

const CAMPUS_PHOTO = '/campus.jpg';

// Students sign in on the Student tab only. Staff sign in on the Staff tab and pick their role.
// The server checks both, so a student account is refused on the Staff tab and the other way round.
const TABS = {
  student: { label: 'Student', title: 'Sign in to Student Console', help: 'Use your university email and the password issued by the Internship Incharge.' },
  staff: { label: 'Staff', title: 'Sign in to Staff Console', help: 'Choose your role, then sign in with your university email.' },
};

// "1:45" from a number of seconds.
export function formatWait(seconds) {
  const s = Math.max(0, Math.ceil(seconds));
  return `${Math.floor(s / 60)}:${String(s % 60).padStart(2, '0')}`;
}

// Counts down to `until` (a timestamp) once a second. Returns the seconds left (0 when free).
function useCountdown(until) {
  const [now, setNow] = useState(() => Date.now());
  useEffect(() => {
    if (!until) return undefined;
    const id = setInterval(() => setNow(Date.now()), 1000);
    return () => clearInterval(id);
  }, [until]);
  return until ? Math.max(0, Math.ceil((until - now) / 1000)) : 0;
}

function ThemeButton() {
  const [accent, setAccent] = useState(savedAccent);
  const next = () => {
    const i = ACCENTS.findIndex((a) => a.id === accent);
    const n = ACCENTS[(i + 1) % ACCENTS.length].id;
    applyAccent(n);
    setAccent(n);
  };
  return (
    <button onClick={next} type="button" className="flex items-center gap-2 rounded-full border border-line px-3 py-1.5 text-sm font-semibold text-slate-100 hover:bg-ink-800">
      <span className="h-3.5 w-3.5 rounded-full bg-accent ring-2 ring-white/60" /> Theme
    </button>
  );
}

export default function LoginPage() {
  const { user, login } = useAuth();
  const navigate = useNavigate();
  const location = useLocation();
  const [tab, setTab] = useState('student');
  const [form, setForm] = useState({ email: '', password: '', role: '' });
  const [showPassword, setShowPassword] = useState(false);
  const [error, setError] = useState('');
  const [busy, setBusy] = useState(false);
  const [attemptsLeft, setAttemptsLeft] = useState(null);
  const [lockedUntil, setLockedUntil] = useState(null);
  const waitSeconds = useCountdown(lockedUntil);
  const locked = waitSeconds > 0;

  if (user) return <Navigate to={user.mustChangePassword ? '/change-password' : '/'} replace />;

  async function onSubmit(e) {
    e.preventDefault();
    if (locked) return;
    setError('');
    if (tab === 'staff' && !form.role) {
      setError('Choose your role.');
      return;
    }
    setBusy(true);
    try {
      const me = await login(form.email.trim(), form.password, tab === 'staff' ? { portal: 'staff', role: form.role } : { portal: 'student' });
      if (!me) throw new Error('Could not load your account.');
      navigate(me.user.mustChangePassword ? '/change-password' : location.state?.from || '/', { replace: true });
    } catch (err) {
      const body = err?.response?.data?.error;
      if (body?.code === 'TOO_MANY_REQUESTS') {
        // The server locked this computer for a short time: show a countdown instead of the raw message.
        setLockedUntil(Date.now() + (body.retryAfter ?? 120) * 1000);
        setAttemptsLeft(null);
        setError('');
      } else {
        setAttemptsLeft(Number.isInteger(body?.attemptsLeft) ? body.attemptsLeft : null);
        setError(errorMessage(err, 'Login failed.'));
      }
    } finally {
      setBusy(false);
    }
  }

  return (
    <div className="grid min-h-screen bg-ink-950 lg:grid-cols-[1.15fr_1fr]">
      {/* Left: big headline panel */}
      <div className="relative hidden overflow-hidden lg:flex lg:flex-col lg:justify-between lg:p-10">
        {/* Campus photo (public/campus.jpg, supplied by the project owner). Replace the file to change it. */}
        <div className="absolute inset-0 bg-gradient-to-br from-[#1b3a6b] via-[#14285a] to-ink-950" />
        <img src={CAMPUS_PHOTO} alt="" aria-hidden="true" className="absolute inset-0 h-full w-full object-cover object-[66%_50%]" />
        {/* Dark overlay so the white headline stays readable on any photo */}
        <div className="absolute inset-0 bg-gradient-to-b from-ink-950/40 via-transparent to-ink-950/85" />
        <div className="absolute inset-0 bg-gradient-to-r from-ink-950/50 to-transparent" />
        <div className="relative">
          <Logo size="lg" />
        </div>
        <div className="relative">
          <h2 className="text-[5.5rem] font-extrabold leading-none tracking-tight text-white drop-shadow-lg">Islamabad</h2>
          <p className="mt-2 text-4xl font-medium text-slate-100 drop-shadow">Internship Portal</p>
          <p className="mt-6 max-w-md text-lg text-slate-200">
            Placements, documents, approvals and marks for students, supervisors and the internship office.
          </p>
          <div className="mt-6 flex flex-wrap gap-3">
            <span className="rounded-full border border-white/40 px-4 py-2 text-sm font-semibold text-white">Role-based access</span>
            <span className="rounded-full border border-gold/70 bg-gold/10 px-4 py-2 text-sm font-semibold text-gold">Faculty + Site evaluations</span>
          </div>
        </div>
      </div>

      {/* Right: sign-in panel */}
      <div className="relative flex items-center justify-center bg-ink-900 px-6 py-16">
        <div className="absolute right-5 top-5">
          <ThemeButton />
        </div>
        <div className="w-full max-w-md">
          <div className="mb-8 lg:hidden">
            <Logo />
          </div>
          <div role="tablist" aria-label="Account type" className="mb-8 grid grid-cols-2 border-b border-line">
            {Object.entries(TABS).map(([key, t]) => (
              <button
                key={key}
                role="tab"
                type="button"
                aria-selected={tab === key}
                onClick={() => {
                  setTab(key);
                  setError('');
                }}
                className={`-mb-px border-b-2 pb-3 text-sm font-semibold transition ${tab === key ? 'border-accent text-white' : 'border-transparent text-muted hover:text-slate-200'}`}
              >
                {t.label}
              </button>
            ))}
          </div>
          <h1 className="text-3xl font-bold tracking-tight text-white">{TABS[tab].title}</h1>
          <p className="mt-2 text-sm text-muted">{TABS[tab].help}</p>

          <form onSubmit={onSubmit} className="mt-8 space-y-5" noValidate>
            <Alert tone="error">{error}</Alert>
            {locked && (
              <Alert tone="warning">
                Too many failed attempts. You can try again in <span className="font-mono font-semibold">{formatWait(waitSeconds)}</span>.
              </Alert>
            )}
            {!locked && error && attemptsLeft !== null && (
              <p className="text-sm text-amber-300">
                {attemptsLeft === 0
                  ? 'That was the last attempt. Sign-in is now locked for up to 2 minutes.'
                  : `${attemptsLeft} attempt${attemptsLeft === 1 ? '' : 's'} left before sign-in is locked for 2 minutes.`}
              </p>
            )}
            {tab === 'staff' && (
              <Select label="Role" value={form.role} onChange={(e) => setForm({ ...form, role: e.target.value })} required>
                <option value="">Choose your role…</option>
                {STAFF_ROLES.map((r) => (
                  <option key={r.code} value={r.code}>
                    {r.label}
                  </option>
                ))}
              </Select>
            )}
            <Input
              label="Email"
              type="email"
              autoComplete="email"
              required
              placeholder={tab === 'student' ? 'fa24-bcs-080@isbstudent.comsats.edu.pk' : 'firstname.lastname@comsats.edu.pk'}
              hint="Your university email address."
              value={form.email}
              onChange={(e) => setForm({ ...form, email: e.target.value })}
            />
            <Input
              label="Password"
              type={showPassword ? 'text' : 'password'}
              autoComplete="current-password"
              required
              value={form.password}
              onChange={(e) => setForm({ ...form, password: e.target.value })}
              trailing={
                <button type="button" onClick={() => setShowPassword((s) => !s)} className="text-sm font-semibold text-accent hover:text-accent-strong">
                  {showPassword ? 'Hide' : 'Show'}
                </button>
              }
            />
            <Button type="submit" className="w-full py-3.5 text-base" loading={busy} disabled={locked}>
              {locked ? `Try again in ${formatWait(waitSeconds)}` : 'Sign in'}
            </Button>
            <p className="text-sm text-muted">Forgot your password? Ask the Internship Incharge to reset it.</p>
          </form>
          <p className="mt-10 text-xs text-muted/70">{BRAND.name}</p>
        </div>
      </div>
    </div>
  );
}
