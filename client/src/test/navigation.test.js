import { describe, expect, test } from 'vitest';
import { NAV_ITEMS, visibleNavItems } from '../config/navigation.js';

const canWith = (perms) => (...codes) => codes.some((c) => perms.includes(c));

describe('menu built from permissions', () => {
  test('a student sees their own pages, not staff pages', () => {
    const labels = visibleNavItems(canWith(['profile:update_own', 'documents:upload_own', 'opportunities:read'])).map((i) => i.label);
    expect(labels).toEqual(['Dashboard', 'My profile', 'My documents', 'Opportunities']);
  });

  test('HOD (read-only) gets no management pages', () => {
    const hod = ['profile:read', 'assignments:read', 'marks:read', 'analytics:read', 'audit:read', 'policy:read'];
    const labels = visibleNavItems(canWith(hod)).map((i) => i.label);
    expect(labels).toEqual(expect.arrayContaining(['Students', 'Supervisor assignments', 'Marks', 'Analytics', 'Audit log']));
    expect(labels).not.toEqual(expect.arrayContaining(['Users']));
    expect(labels).not.toContain('Deadlines');
    expect(labels).not.toContain('Marking policy');
    expect(labels).not.toContain('Review queue');
  });

  test('every permission code looks like resource:action', () => {
    NAV_ITEMS.flatMap((i) => i.permissions).forEach((p) => expect(p).toMatch(/^[a-z_]+:[a-z_]+$/));
  });

  test('every menu page is built now (no "arrives in Step N" left)', () => {
    expect(NAV_ITEMS.filter((i) => i.step)).toEqual([]);
  });
});

import { errorMessage } from '../api/client.js';

describe('errorMessage', () => {
  test('server unreachable (proxy answers 500 with no body)', () => {
    expect(errorMessage({ response: { status: 500, data: '' } }, 'Login failed.')).toMatch(/Cannot reach the server/);
    expect(errorMessage({ message: 'Network Error' })).toMatch(/Cannot reach the server/);
  });
  test('the server message is shown as is', () => {
    expect(errorMessage({ response: { status: 401, data: { error: { message: 'Wrong email or password.' } } } })).toBe('Wrong email or password.');
  });
});

describe('Opportunities link for students already doing an internship', () => {
  const studentCan = (...codes) => codes.some((c) => ['opportunities:read', 'documents:upload_own'].includes(c));
  const paths = (me) => visibleNavItems(studentCan, me).map((i) => i.path);

  test('a seeking student sees it; an interning student does not', () => {
    expect(paths({ profile: { internshipStatus: 'seeking' }, permissions: ['opportunities:read'] })).toContain('/opportunities');
    expect(paths({ profile: { internshipStatus: 'interning' }, permissions: ['opportunities:read'] })).not.toContain('/opportunities');
  });

  test('staff who manage opportunities always see it', () => {
    const inchargeCan = (...codes) => codes.includes('opportunities:manage');
    expect(visibleNavItems(inchargeCan, { permissions: ['opportunities:manage'] }).map((i) => i.path)).toContain('/opportunities');
  });
});
