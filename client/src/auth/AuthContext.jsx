// Keeps "who is logged in" for the whole app.
// The server is the real gatekeeper: these checks only decide what to SHOW.
// Hiding a menu item is for convenience; the API still answers 403 if someone tries anyway.
import { createContext, useCallback, useContext, useEffect, useMemo, useState } from 'react';
import { api, onDataChanged, tokenStore } from '../api/client.js';
import { REFRESH_MS } from '../hooks/useFetch.js';

const AuthContext = createContext(null);

export function AuthProvider({ children }) {
  const [me, setMe] = useState(null); // { user, permissions, profile } from GET /me
  const [loading, setLoading] = useState(Boolean(tokenStore.get()));

  const loadMe = useCallback(async () => {
    if (!tokenStore.get()) {
      setMe(null);
      setLoading(false);
      return null;
    }
    try {
      const { data } = await api.get('/me');
      setMe(data);
      return data;
    } catch (err) {
      // Only a 401 means the login is no longer valid. A network hiccup or a server error
      // during a refresh must not sign the user out or swap them for someone else.
      if (err?.response?.status === 401) {
        tokenStore.clear();
        setMe(null);
      }
      return null;
    } finally {
      setLoading(false);
    }
  }, []);

  // Keeps the logged-in user's details fresh (for a student: internship status and supervisor),
  // after a save in this tab, on returning to the tab, and every REFRESH_MS. Silent: no spinner.
  const refreshMe = useCallback(async () => {
    if (!tokenStore.get() || document.visibilityState === 'hidden') return;
    try {
      const { data } = await api.get('/me');
      setMe((current) => (JSON.stringify(current) === JSON.stringify(data) ? current : data));
    } catch {
      /* a 401 is handled by the api client (it logs out); anything else keeps the current view */
    }
  }, []);

  useEffect(() => {
    const stop = onDataChanged(refreshMe);
    window.addEventListener('focus', refreshMe);
    const timer = setInterval(refreshMe, REFRESH_MS);
    return () => {
      stop();
      window.removeEventListener('focus', refreshMe);
      clearInterval(timer);
    };
  }, [refreshMe]);

  useEffect(() => {
    loadMe();
    const onLogout = () => setMe(null);
    window.addEventListener('internbridge:logout', onLogout);
    return () => window.removeEventListener('internbridge:logout', onLogout);
  }, [loadMe]);

  const login = useCallback(
    // tab = { portal: 'student' } or { portal: 'staff', role }: the server refuses an account on the wrong tab.
    async (email, password, tab = {}) => {
      const { data } = await api.post('/auth/login', { email, password, ...tab });
      tokenStore.set(data.token);
      return loadMe();
    },
    [loadMe]
  );

  const changePassword = useCallback(
    async (currentPassword, newPassword) => {
      const { data } = await api.post('/auth/change-password', { currentPassword, newPassword });
      tokenStore.set(data.token); // the server signs out other sessions and gives a fresh token
      return loadMe();
    },
    [loadMe]
  );

  const logout = useCallback(async () => {
    try {
      await api.post('/auth/logout');
    } catch {
      /* already signed out on the server: nothing to do */
    }
    tokenStore.clear();
    setMe(null);
  }, []);

  const value = useMemo(() => {
    const permissions = new Set(me?.permissions || []);
    return {
      me,
      user: me?.user || null,
      loading,
      login,
      logout,
      changePassword,
      reload: loadMe,
      // can('profile:read', 'profile:read_own') -> true if the user has ANY of them.
      can: (...codes) => codes.some((c) => permissions.has(c)),
    };
  }, [me, loading, login, logout, changePassword, loadMe]);

  return <AuthContext.Provider value={value}>{children}</AuthContext.Provider>;
}

export function useAuth() {
  const ctx = useContext(AuthContext);
  if (!ctx) throw new Error('useAuth must be used inside <AuthProvider>');
  return ctx;
}

// For tests and previews: provide a ready-made auth value.
export function MockAuthProvider({ value, children }) {
  return <AuthContext.Provider value={value}>{children}</AuthContext.Provider>;
}
