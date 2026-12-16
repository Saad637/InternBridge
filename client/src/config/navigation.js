// One list drives BOTH the sidebar menu and the routes in App.jsx.
// "tone": colour of the small round icon in the pill menu.
// "permissions": the user needs ANY one of them (same rule as the server's authorizePermission).
// "hideWhenInterning": hidden for a student who is already doing an internship.
// Permission codes match server/src/constants/permissions.js.
import {
  LayoutDashboard,
  UserRound,
  FileText,
  Briefcase,
  GraduationCap,
  ClipboardCheck,
  UsersRound,
  Award,
  Trophy,
  CalendarClock,
  UserCog,
  SlidersHorizontal,
  BarChart3,
  ScrollText,
} from 'lucide-react';

export const NAV_ITEMS = [
  { path: '/', tone: 'bg-indigo-500', label: 'Dashboard', icon: LayoutDashboard, permissions: [] },

  // Student
  { path: '/profile', tone: 'bg-sky-500', label: 'My profile', icon: UserRound, permissions: ['profile:update_own'] },
  { path: '/documents', tone: 'bg-teal-500', label: 'My documents', icon: FileText, permissions: ['documents:upload_own'] },
  { path: '/my-marks', tone: 'bg-pink-500', label: 'My marks', icon: Trophy, permissions: ['marks:read_own'] },
  { path: '/opportunities', tone: 'bg-amber-500', label: 'Opportunities', icon: Briefcase, permissions: ['opportunities:read', 'opportunities:manage'], hideWhenInterning: true },

  // Staff
  { path: '/students', tone: 'bg-teal-500', label: 'Students', icon: GraduationCap, permissions: ['profile:read'] },
  { path: '/reviews', tone: 'bg-violet-500', label: 'Review queue', icon: ClipboardCheck, permissions: ['documents:review'] },
  { path: '/assignments', tone: 'bg-sky-500', label: 'Supervisor assignments', icon: UsersRound, permissions: ['assignments:manage', 'assignments:read'] },
  { path: '/marks', tone: 'bg-pink-500', label: 'Marks', icon: Award, permissions: ['marks:award_committee', 'marks:award_incharge', 'marks:award_faculty', 'marks:read'] },
  { path: '/deadlines', tone: 'bg-orange-500', label: 'Deadlines', icon: CalendarClock, permissions: ['deadlines:manage'] },
  { path: '/users', tone: 'bg-emerald-500', label: 'Users', icon: UserCog, permissions: ['users:manage'] },
  { path: '/marking-policy', tone: 'bg-cyan-600', label: 'Marking policy', icon: SlidersHorizontal, permissions: ['policy:manage'] },
  { path: '/analytics', tone: 'bg-fuchsia-500', label: 'Analytics', icon: BarChart3, permissions: ['analytics:read'] },
  { path: '/audit', tone: 'bg-slate-500', label: 'Audit log', icon: ScrollText, permissions: ['audit:read'] },
];

// A student who is already doing an internship (staff are never "interning").
export const isInterningStudent = (me) => ['interning', 'completed'].includes(me?.profile?.internshipStatus) && !me?.permissions?.includes('opportunities:manage');

// The menu items a user may see.
export function visibleNavItems(can, me) {
  return NAV_ITEMS.filter((item) => (item.permissions.length === 0 || can(...item.permissions)) && !(item.hideWhenInterning && isInterningStudent(me)));
}
