// Short pop-up messages ("toasts") that disappear by themselves after a few seconds.
// Use them for results of an action (saved, copied, refused); keep <Alert> for messages that
// must stay on screen. Call toast.success('Saved.') or toast.error('...') from anywhere;
// <Toaster /> (placed once in main.jsx) shows them in the bottom-right corner.
import { useEffect, useRef, useState } from 'react';
import { CheckCircle2, AlertTriangle, Info, X } from 'lucide-react';

const listeners = new Set();
let nextId = 1;

export const TOAST_MS = { success: 3500, info: 4000, error: 6000 };

function push(tone, text, ms = TOAST_MS[tone]) {
  if (!text) return;
  const item = { id: nextId++, tone, text, ms };
  listeners.forEach((fn) => fn(item));
}

export const toast = {
  success: (text, ms) => push('success', text, ms),
  error: (text, ms) => push('error', text, ms),
  info: (text, ms) => push('info', text, ms),
};

const STYLE = {
  success: { box: 'border-emerald-400/50 bg-emerald-950/95 text-emerald-100', bar: 'bg-emerald-400', Icon: CheckCircle2, icon: 'text-emerald-300' },
  error: { box: 'border-rose-400/60 bg-rose-950/95 text-rose-100', bar: 'bg-rose-400', Icon: AlertTriangle, icon: 'text-rose-300' },
  info: { box: 'border-accent/50 bg-ink-850/95 text-slate-100', bar: 'bg-accent', Icon: Info, icon: 'text-accent' },
};

function ToastItem({ item, onClose }) {
  const s = STYLE[item.tone] ?? STYLE.info;
  const close = useRef(onClose);
  close.current = onClose;
  // One timer per toast; other toasts coming and going do not restart it.
  useEffect(() => {
    const t = setTimeout(() => close.current(), item.ms);
    return () => clearTimeout(t);
  }, [item.id, item.ms]);
  return (
    <div
      role={item.tone === 'error' ? 'alert' : 'status'}
      className={`toast-in pointer-events-auto relative w-full overflow-hidden rounded-xl border shadow-2xl shadow-black/40 backdrop-blur ${s.box}`}
    >
      <div className="flex items-start gap-3 px-4 py-3">
        <s.Icon className={`mt-0.5 h-5 w-5 shrink-0 ${s.icon}`} aria-hidden="true" />
        <p className="flex-1 text-sm leading-snug">{item.text}</p>
        <button type="button" aria-label="Dismiss" onClick={onClose} className="rounded-md p-0.5 opacity-70 hover:opacity-100">
          <X className="h-4 w-4" />
        </button>
      </div>
      {/* Shrinking bar: shows how long until the message goes away. */}
      <div className={`toast-timer h-0.5 ${s.bar}`} style={{ animationDuration: `${item.ms}ms` }} />
    </div>
  );
}

export function Toaster() {
  const [items, setItems] = useState([]);
  useEffect(() => {
    const add = (item) => setItems((list) => [...list.slice(-3), item]); // at most 4 at once
    listeners.add(add);
    return () => listeners.delete(add);
  }, []);
  const remove = (id) => setItems((list) => list.filter((i) => i.id !== id));
  return (
    <div aria-live="polite" className="pointer-events-none fixed bottom-4 right-4 z-[100] flex w-[min(24rem,calc(100vw-2rem))] flex-col gap-2">
      {items.map((item) => (
        <ToastItem key={item.id} item={item} onClose={() => remove(item.id)} />
      ))}
    </div>
  );
}
