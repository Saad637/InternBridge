import { useEffect, useState } from 'react';
import { ArrowDownAZ, ArrowUpZA, Search, X } from 'lucide-react';
import { useFetch } from '../hooks/useFetch.js';

// One search / filter / sort bar for every list of students or their documents.
// The server does the work (GET /students, /submissions and /assignments/unassigned all accept
// the same options), so the sorting and filtering apply to the real records, across all pages.
export const EMPTY_FILTERS = { search: '', program: '', section: '', batch: '', session: '', sort: '', order: 'asc' };

export const SORT_OPTIONS = [
  { value: '', label: 'Default order' },
  { value: 'batch', label: 'Batch' },
  { value: 'program', label: 'Program' },
  { value: 'regNo', label: 'Registration no.' },
  { value: 'section', label: 'Section' },
  { value: 'name', label: 'Student name' },
];

// Only the options that are set, ready to pass as query params.
export function filterParams(filters) {
  const out = {};
  Object.entries(filters).forEach(([k, v]) => {
    if (k === 'order') return;
    if (typeof v === 'string' && v.trim()) out[k] = v.trim();
  });
  if (out.sort) out.order = filters.order === 'desc' ? 'desc' : 'asc';
  return out;
}

export const hasActiveFilters = (filters) => Object.keys(filterParams(filters)).length > 0;

const selectClass =
  'rounded-xl border border-line bg-ink-900/60 px-3 py-2 text-sm text-white outline-none transition focus:border-accent focus:ring-4 focus:ring-accent/15';

// value: the current filters; onChange(next): called with the whole object, so changing one
// filter never resets the others. Typing in the search box updates the list after a short pause.
export default function StudentFilters({ value, onChange, className = '' }) {
  const facets = useFetch('/students/facets');
  // Missing or unexpected facets just mean empty menus; the list itself still works.
  const list = (key) => (Array.isArray(facets.data?.[key]) ? facets.data[key] : []);
  const f = { programs: list('programs'), sections: list('sections'), batches: list('batches'), sessions: list('sessions') };
  const [search, setSearch] = useState(value.search);

  useEffect(() => setSearch(value.search), [value.search]);
  useEffect(() => {
    if (search === value.search) return undefined;
    const t = setTimeout(() => onChange({ ...value, search }), 300);
    return () => clearTimeout(t);
  }, [search, value, onChange]);

  const set = (key) => (e) => onChange({ ...value, [key]: e.target.value });
  const active = hasActiveFilters(value);

  return (
    <div className={`flex flex-wrap items-center gap-2 ${className}`}>
      <div className="relative min-w-[14rem] flex-1">
        <Search className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-muted/70" />
        <input
          aria-label="Search students"
          placeholder="Search name, reg. no. or program"
          value={search}
          onChange={(e) => setSearch(e.target.value)}
          className="w-full rounded-xl border border-line bg-ink-950/60 py-2 pl-9 pr-3 text-sm text-white placeholder:text-muted/60 outline-none focus:border-accent focus:ring-4 focus:ring-accent/15"
        />
      </div>
      <select aria-label="Program" value={value.program} onChange={set('program')} className={selectClass}>
        <option value="">All programs</option>
        {f.programs.map((p) => (
          <option key={p._id} value={p._id}>
            {p.code}
          </option>
        ))}
      </select>
      <select aria-label="Section" value={value.section} onChange={set('section')} className={selectClass}>
        <option value="">All sections</option>
        {f.sections.map((s) => (
          <option key={s} value={s}>
            {s}
          </option>
        ))}
      </select>
      <select aria-label="Batch" value={value.batch} onChange={set('batch')} className={selectClass}>
        <option value="">All batches</option>
        {f.batches.map((b) => (
          <option key={b.value} value={b.value}>
            {b.label} ({b.value})
          </option>
        ))}
      </select>
      <select aria-label="Session" value={value.session} onChange={set('session')} className={selectClass}>
        <option value="">All sessions</option>
        {(f.sessions.length ? f.sessions : [{ value: 'FA', label: 'Fall' }, { value: 'SP', label: 'Spring' }]).map((s) => (
          <option key={s.value} value={s.value}>
            {s.label}
          </option>
        ))}
      </select>
      <select aria-label="Sort by" value={value.sort} onChange={set('sort')} className={selectClass}>
        {SORT_OPTIONS.map((o) => (
          <option key={o.value || 'default'} value={o.value}>
            {o.value ? `Sort: ${o.label}` : o.label}
          </option>
        ))}
      </select>
      <button
        type="button"
        disabled={!value.sort}
        aria-label={value.order === 'desc' ? 'Descending order' : 'Ascending order'}
        title={value.order === 'desc' ? 'Descending' : 'Ascending'}
        onClick={() => onChange({ ...value, order: value.order === 'desc' ? 'asc' : 'desc' })}
        className="rounded-xl p-2 text-slate-200 ring-1 ring-inset ring-line hover:bg-ink-800 disabled:opacity-40"
      >
        {value.order === 'desc' ? <ArrowUpZA className="h-4 w-4" /> : <ArrowDownAZ className="h-4 w-4" />}
      </button>
      {active && (
        <button
          type="button"
          onClick={() => {
            setSearch('');
            onChange(EMPTY_FILTERS);
          }}
          className="inline-flex items-center gap-1 rounded-xl px-3 py-2 text-xs font-semibold text-slate-200 hover:bg-ink-800"
        >
          <X className="h-3.5 w-3.5" /> Clear filters
        </button>
      )}
    </div>
  );
}
