import { useEffect, useState } from 'react';
import { Link } from 'react-router';
import { ArrowRight } from 'lucide-react';
import { useAuth } from '../auth/AuthContext.jsx';
import { api } from '../api/client.js';
import { useRefreshTick } from '../hooks/useFetch.js';
import { visibleNavItems } from '../config/navigation.js';
import Card from '../components/ui/Card.jsx';
import Badge from '../components/ui/Badge.jsx';
import PageHeader from '../components/PageHeader.jsx';
import StudentDashboard from './student/StudentDashboard.jsx';

// Fetches a "total" from a list endpoint. Shows "–" if the call fails (for example, no permission).
function useTotal(path, enabled) {
  const [total, setTotal] = useState(null);
  const tick = useRefreshTick({ enabled });
  useEffect(() => {
    if (!enabled) return undefined;
    let alive = true;
    api
      .get(path, { params: { limit: 1 } })
      .then(({ data }) => alive && setTotal(data.total))
      .catch(() => alive && setTotal(undefined));
    return () => {
      alive = false;
    };
  }, [path, enabled, tick]);
  return total;
}

function StatCard({ label, value, to }) {
  const body = (
    <Card className="p-5 transition hover:shadow-md">
      <p className="text-sm text-muted">{label}</p>
      <p className="mt-2 text-3xl font-bold tracking-tight text-white">{value === null ? '…' : value ?? '–'}</p>
    </Card>
  );
  return to ? <Link to={to}>{body}</Link> : body;
}

export default function DashboardPage() {
  const { user } = useAuth();
  // Students get their own dashboard with the two panels (seeking / interning).
  return user.role === 'student' ? <StudentDashboard /> : <StaffDashboard />;
}

function StaffDashboard() {
  const { user, can } = useAuth();
  const students = useTotal('/students', can('profile:read'));
  const waiting = useTotal('/submissions?awaiting=me', can('documents:review'));
  const unassigned = useTotal('/assignments/unassigned', can('assignments:read'));
  const shortcuts = visibleNavItems(can).filter((i) => i.path !== '/');

  return (
    <>
      <PageHeader eyebrow="Dashboard" title={`Welcome back, ${user.name}`} subtitle={<Badge tone="brand">{user.roleName}</Badge>} />

      <div className="mb-8 grid gap-4 sm:grid-cols-3">
        {can('profile:read') && <StatCard label="Students you can see" value={students} to="/students" />}
        {can('documents:review') && <StatCard label="Documents waiting for you" value={waiting} to="/reviews" />}
        {can('assignments:read') && <StatCard label="Students without a supervisor" value={unassigned} to="/assignments" />}
      </div>

      <Card className="p-6">
        <h2 className="font-semibold text-white">Your shortcuts</h2>
        <div className="mt-4 grid gap-3 sm:grid-cols-2 lg:grid-cols-4">
          {shortcuts.map(({ path, label, icon: Icon }) => (
            <Link key={path} to={path} className="group flex items-center gap-3 rounded-xl border border-line p-3 text-sm font-medium text-slate-200 transition hover:border-accent/60 hover:bg-ink-800">
              <Icon className="h-5 w-5 text-accent" />
              <span className="flex-1">{label}</span>
              <ArrowRight className="h-4 w-4 text-muted/70 transition group-hover:translate-x-0.5 group-hover:text-accent" />
            </Link>
          ))}
        </div>
      </Card>
    </>
  );
}
