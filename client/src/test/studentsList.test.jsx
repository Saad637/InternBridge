import { afterEach, describe, expect, test, vi } from 'vitest';
import { screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { api } from '../api/client.js';
import StudentsPage from '../pages/StudentsPage.jsx';
import { fakeAuth, renderWithAuth, hodUser } from './utils.jsx';

const ROWS = {
  seeking: { _id: 'a', regNo: 'FA24-BCS-001', internshipStatus: 'seeking', program: { code: 'BCS' }, semester: 5, user: { name: 'Ali Raza', email: 'fa24-bcs-001@isbstudent.comsats.edu.pk' } },
  interning: { _id: 'b', regNo: 'FA24-BCS-002', internshipStatus: 'interning', program: { code: 'BCS' }, semester: 5, user: { name: 'Sara Khan', email: 'fa24-bcs-002@isbstudent.comsats.edu.pk' } },
  rejected: { _id: 'c', regNo: 'FA24-BCS-003', internshipStatus: 'rejected', program: { code: 'BCS' }, semester: 5, user: { name: 'Omar Ali', email: 'fa24-bcs-003@isbstudent.comsats.edu.pk' } },
};

afterEach(() => vi.restoreAllMocks());

describe('Students list', () => {
  test('the Seeking filter asks the server for seeking students only; rejected ones have their own badge', async () => {
    const get = vi.spyOn(api, 'get').mockImplementation(async (_path, { params }) => {
      const items = params.internshipStatus ? [ROWS[params.internshipStatus]] : Object.values(ROWS);
      return { data: { items, total: items.length } };
    });
    renderWithAuth(<StudentsPage />, { auth: fakeAuth({ user: hodUser, permissions: ['students:read'] }) });

    expect(await screen.findByText('Omar Ali')).toBeInTheDocument();
    const omarRow = screen.getByText('Omar Ali').closest('tr');
    expect(within(omarRow).getByText('Agreement rejected')).toBeInTheDocument();

    await userEvent.click(screen.getByRole('button', { name: 'Seeking' }));
    expect(get).toHaveBeenLastCalledWith('/students', { params: expect.objectContaining({ internshipStatus: 'seeking', page: 1 }) });
    await waitFor(() => expect(screen.queryByText('Omar Ali')).not.toBeInTheDocument());
    expect(screen.getByText('Ali Raza')).toBeInTheDocument();
    expect(screen.queryByText('Sara Khan')).not.toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Seeking' })).toHaveAttribute('aria-pressed', 'true');
  });
});
