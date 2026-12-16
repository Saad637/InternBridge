import { useEffect, useState } from 'react';
import { NavLink, Outlet } from 'react-router';
import { LogOut } from 'lucide-react';
import { useAuth } from '../auth/AuthContext.jsx';
import { visibleNavItems } from '../config/navigation.js';
import { BRAND } from '../config/brand.js';
import { ACCENTS, applyAccent, savedAccent } from '../theme/accent.js';
import Logo from '../components/Logo.jsx';

function initials(name = '') {
  return name
    .split(' ')
    .filter(Boolean)
    .slice(0, 2)
    .map((p) => p[0].toUpperCase())
    .join('');
}

function AccentPicker() {
  const [accent, setAccent] = useState(savedAccent);
  useEffect(() => applyAccent(accent), [accent]);
  return (
    <div className="flex items-center gap-1.5" role="radiogroup" aria-label="Theme colour">
      {ACCENTS.map((a) => (
        <button
          key={a.id}
          role="radio"
          aria-checked={accent === a.id}
          aria-label={a.label}
          title={a.label}
          onClick={() => setAccent(a.id)}
          className={`h-5 w-5 rounded-full ring-2 transition ${accent === a.id ? 'scale-110 ring-white' : 'ring-white/20 hover:ring-white/50'}`}
          style={{ background: `linear-gradient(180deg, #fff 0 45%, ${a.swatch} 45%)` }}
        />
      ))}
    </div>
  );
}

// The frame around every logged-in page:
// row 1 = logo, welcome line, colour dots; row 2 = pill menu built from the user's permissions.
export default function AppShell() {
  const { user, me, logout, can } = useAuth();

  return (
    <div className="min-h-screen bg-ink-950 px-3 py-4 sm:px-5">
      <header className="mx-auto max-w-7xl rounded-2xl border border-line/60 bg-ink-900 shadow-xl shadow-black/30">
        <div className="flex flex-wrap items-center gap-4 border-b border-line/60 px-4 py-3 sm:px-5">
          <Logo size="sm" />
          <p className="hidden font-mono text-xs text-slate-200 md:block">
            Welcome : {user.name} / {user.roleName}
          </p>
          <div className="ml-auto">
            <AccentPicker />
          </div>
        </div>
        <div className="flex items-center gap-3 px-4 py-3 sm:px-5">
          <nav aria-label="Main" className="flex flex-1 flex-wrap items-center gap-1.5">
            {visibleNavItems(can, me).map(({ path, label, icon: Icon, tone }) => (
              <NavLink
                key={path}
                to={path}
                end={path === '/'}
                className={({ isActive }) =>
                  `flex items-center gap-2 rounded-full px-3 py-1.5 text-xs font-semibold transition ${
                    isActive ? 'bg-white text-accent-ink shadow' : 'text-slate-200 hover:bg-ink-800'
                  }`
                }
              >
                <span className={`flex h-5 w-5 items-center justify-center rounded-full text-white ${tone}`}>
                  <Icon className="h-3 w-3" aria-hidden />
                </span>
                {label}
              </NavLink>
            ))}
            <button
              onClick={logout}
              aria-label="Log out"
              className="flex items-center gap-2 rounded-full px-3 py-1.5 text-xs font-semibold text-slate-200 ring-1 ring-rose-400/60 transition hover:bg-rose-500/15"
            >
              <span className="flex h-5 w-5 items-center justify-center rounded-full bg-rose-500 text-white">
                <LogOut className="h-3 w-3" aria-hidden />
              </span>
              Logout
            </button>
          </nav>
          <div
            className="flex h-12 w-12 shrink-0 items-center justify-center rounded-xl bg-gradient-to-br from-accent to-ink-700 text-sm font-bold text-white ring-2 ring-white/70"
            title={user.name}
          >
            {initials(user.name)}
          </div>
        </div>
      </header>

      <main className="mx-auto mt-5 max-w-7xl rounded-2xl border border-line/60 bg-ink-900/70 p-4 sm:p-6">
        <Outlet />
      </main>

      <footer className="mx-auto mt-8 max-w-7xl pb-4 text-center text-xs text-muted">
        {BRAND.short} · © {BRAND.institution}
      </footer>
    </div>
  );
}
