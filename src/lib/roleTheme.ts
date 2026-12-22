import { ConfirmDialogState } from '../components/ConfirmModal';
import { UserProfile, UserRole } from '../types/academic';

export interface RolePalette {
  label: string;
  badgeText: string;
  primaryBg: string;
  primaryHover: string;
  primaryText: string;
  softBg: string;
  softBorder: string;
  activeNav: string;
  ring: string;
}

export const ROLE_PALETTES: Record<UserRole, RolePalette> = {
  STUDENT: {
    label: 'Student Academic Workspace',
    badgeText: 'Student',
    primaryBg: 'bg-emerald-700',
    primaryHover: 'hover:bg-emerald-800',
    primaryText: 'text-emerald-700 dark:text-emerald-400',
    softBg: 'bg-emerald-50 dark:bg-emerald-950/35',
    softBorder: 'border-emerald-200 dark:border-emerald-800/70',
    activeNav: 'bg-emerald-700 text-white shadow-xs',
    ring: 'focus:ring-emerald-600',
  },
  TEACHER: {
    label: 'Faculty Academic Studio',
    badgeText: 'Teacher',
    primaryBg: 'bg-teal-700',
    primaryHover: 'hover:bg-teal-800',
    primaryText: 'text-teal-700 dark:text-teal-400',
    softBg: 'bg-teal-50 dark:bg-teal-950/35',
    softBorder: 'border-teal-200 dark:border-teal-800/70',
    activeNav: 'bg-teal-700 text-white shadow-xs',
    ring: 'focus:ring-teal-600',
  },
  ADMINISTRATOR: {
    label: 'Campus Academic Console',
    badgeText: 'School Admin',
    primaryBg: 'bg-blue-800 dark:bg-blue-600',
    primaryHover: 'hover:bg-blue-900 dark:hover:bg-blue-700',
    primaryText: 'text-blue-800 dark:text-blue-400',
    softBg: 'bg-blue-50 dark:bg-blue-950/35',
    softBorder: 'border-blue-200 dark:border-blue-800/70',
    activeNav: 'bg-blue-800 text-white dark:bg-blue-600 shadow-xs',
    ring: 'focus:ring-blue-600',
  },
  MANAGER: {
    label: 'Manager Portal · Primary & Trusted IT',
    badgeText: 'Manager',
    primaryBg: 'bg-indigo-700 dark:bg-indigo-600',
    primaryHover: 'hover:bg-indigo-800 dark:hover:bg-indigo-700',
    primaryText: 'text-indigo-700 dark:text-indigo-400',
    softBg: 'bg-indigo-50 dark:bg-indigo-950/35',
    softBorder: 'border-indigo-200 dark:border-indigo-800/70',
    activeNav: 'bg-indigo-700 text-white dark:bg-indigo-600 shadow-xs',
    ring: 'focus:ring-indigo-600',
  },
  PARENT: {
    label: 'Guardian Home Hub',
    badgeText: 'Parent',
    primaryBg: 'bg-purple-700 dark:bg-purple-600',
    primaryHover: 'hover:bg-purple-800 dark:hover:bg-purple-700',
    primaryText: 'text-purple-700 dark:text-purple-400',
    softBg: 'bg-purple-50 dark:bg-purple-950/35',
    softBorder: 'border-purple-200 dark:border-purple-800/70',
    activeNav: 'bg-purple-700 text-white dark:bg-purple-600 shadow-xs',
    ring: 'focus:ring-purple-600',
  },
};

export type ToastKind = 'success' | 'error' | 'info';

export interface ModuleContextProps {
  user: UserProfile;
  palette: RolePalette;
  notify: (message: string, kind?: ToastKind) => void;
  askConfirm: (dialog: ConfirmDialogState) => void;
}
