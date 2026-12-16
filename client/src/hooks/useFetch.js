import { useCallback, useEffect, useRef, useState } from 'react';
import { api, errorMessage, onDataChanged } from '../api/client.js';

// Loads one API path and gives { data, error, loading, reload }.
// Pass null as the path to skip loading (for example, when the user lacks the permission).
//
// The data stays up to date without a page refresh:
// - after any successful change made in this tab (a save, an approval, a new deadline...),
// - when the user comes back to the tab,
// - and every REFRESH_MS while the tab is visible, so changes made by other people
//   (the Incharge releasing marks, a new deadline) show up on their own.
// These background reloads are silent: no spinner, and nothing re-renders if nothing changed.
export const REFRESH_MS = 30000;

export function useFetch(path, params, { refreshMs = REFRESH_MS } = {}) {
  const key = JSON.stringify(params ?? {});
  const [state, setState] = useState({ data: null, error: '', loading: Boolean(path) });
  const last = useRef('');

  const load = useCallback(
    async ({ silent = false } = {}) => {
      if (!path) return;
      if (!silent) setState((s) => ({ ...s, loading: true, error: '' }));
      try {
        const { data } = await api.get(path, { params: JSON.parse(key) });
        const text = JSON.stringify(data);
        if (silent && text === last.current) return;
        last.current = text;
        setState({ data, error: '', loading: false });
      } catch (err) {
        if (silent) return; // a failed background refresh keeps what is on screen
        last.current = '';
        setState({ data: null, error: errorMessage(err), loading: false });
      }
    },
    [path, key]
  );

  const reload = useCallback(() => load(), [load]);

  useEffect(() => {
    load();
  }, [load]);

  useEffect(() => {
    if (!path) return undefined;
    const refresh = () => {
      if (document.visibilityState !== 'hidden') load({ silent: true });
    };
    const stop = onDataChanged(refresh);
    window.addEventListener('focus', refresh);
    document.addEventListener('visibilitychange', refresh);
    const timer = refreshMs > 0 ? setInterval(refresh, refreshMs) : null;
    return () => {
      stop();
      window.removeEventListener('focus', refresh);
      document.removeEventListener('visibilitychange', refresh);
      if (timer) clearInterval(timer);
    };
  }, [path, load, refreshMs]);

  return { ...state, reload };
}

// For pages that load data without useFetch: calls fn() at the same moments useFetch reloads
// (after a save in this tab, on returning to the tab, every REFRESH_MS while visible).
export function useAutoRefresh(fn, { enabled = true, refreshMs = REFRESH_MS } = {}) {
  const saved = useRef(fn);
  saved.current = fn;
  useEffect(() => {
    if (!enabled) return undefined;
    const refresh = () => {
      if (document.visibilityState !== 'hidden') saved.current();
    };
    const stop = onDataChanged(refresh);
    window.addEventListener('focus', refresh);
    document.addEventListener('visibilitychange', refresh);
    const timer = refreshMs > 0 ? setInterval(refresh, refreshMs) : null;
    return () => {
      stop();
      window.removeEventListener('focus', refresh);
      document.removeEventListener('visibilitychange', refresh);
      if (timer) clearInterval(timer);
    };
  }, [enabled, refreshMs]);
}

// A number that goes up at every auto-refresh moment. Put it in an effect's dependencies
// to re-run a hand-written loader.
export function useRefreshTick(options) {
  const [tick, setTick] = useState(0);
  useAutoRefresh(() => setTick((t) => t + 1), options);
  return tick;
}
