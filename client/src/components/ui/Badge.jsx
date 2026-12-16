const TONES = {
  slate: 'bg-ink-700 text-slate-200',
  brand: 'bg-accent/15 text-accent-strong',
  green: 'bg-emerald-400/15 text-emerald-300',
  amber: 'bg-amber-400/15 text-amber-300',
  rose: 'bg-rose-400/15 text-rose-300',
  gold: 'bg-gold/15 text-gold ring-1 ring-inset ring-gold/40',
  sky: 'bg-sky-400/15 text-sky-300',
};

export default function Badge({ tone = 'slate', children }) {
  return <span className={`inline-flex items-center rounded-full px-2.5 py-0.5 text-xs font-semibold ${TONES[tone]}`}>{children}</span>;
}
