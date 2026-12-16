import { render } from '@testing-library/react';
import { MemoryRouter, Route, Routes } from 'react-router';
import { MockAuthProvider } from '../auth/AuthContext.jsx';
import { Toaster } from '../components/ui/Toast.jsx';

// Builds an auth value like the real AuthProvider gives, from a role and permission list.
export function fakeAuth({ user = null, permissions = [], ...rest } = {}) {
  const set = new Set(permissions);
  return {
    me: user ? { user, permissions, profile: null } : null,
    user,
    loading: false,
    login: async () => null,
    logout: async () => {},
    changePassword: async () => null,
    reload: async () => null,
    can: (...codes) => codes.some((c) => set.has(c)),
    ...rest,
  };
}

export const studentUser = { id: 'u1', name: 'Ali Raza', email: 'ali@university.edu.pk', role: 'student', roleName: 'Student', mustChangePassword: false };
export const hodUser = { id: 'u2', name: 'Dr Sana Malik', email: 'hod@university.edu.pk', role: 'hod', roleName: 'Head of Department', mustChangePassword: false };

export function renderWithAuth(ui, { auth, route = '/', path = '*', extraRoutes = null } = {}) {
  return render(
    <MockAuthProvider value={auth}>
      <MemoryRouter initialEntries={[route]}>
        <Routes>
          <Route path={path} element={ui} />
          {extraRoutes}
        </Routes>
      </MemoryRouter>
      <Toaster />
    </MockAuthProvider>
  );
}
