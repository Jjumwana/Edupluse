import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  AlertTriangle,
  Award,
  BarChart3,
  Bell,
  BookOpen,
  Briefcase,
  Building2,
  CalendarDays,
  CheckCircle2,
  ChevronDown,
  ChevronLeft,
  ChevronRight,
  ChevronUp,
  ClipboardList,
  Clock,
  Cloud,
  Command,
  CreditCard,
  Download,
  ExternalLink,
  FileCheck2,
  FileText,
  FlaskConical,
  Globe,
  GraduationCap,
  Heart,
  HeartHandshake,
  HelpCircle,
  Home,
  LayoutDashboard,
  Lightbulb,
  ListTodo,
  Lock,
  LogOut,
  Megaphone,
  Menu,
  MessageSquare,
  Moon,
  PanelRight,
  Plus,
  Printer,
  QrCode,
  Receipt,
  RefreshCw,
  Search,
  Settings,
  Shield,
  ShieldCheck,
  Sparkles,
  StickyNote,
  Sun,
  Terminal,
  User as UserIcon,
  UserCheck,
  Users,
  WifiOff,
  X,
  Zap,
} from 'lucide-react';
import { collection, doc, getDoc, onSnapshot, query, QueryConstraint, serverTimestamp, setDoc, where } from 'firebase/firestore';
import {
  auth,
  connectWorkspaceScopes,
  db,
  getConnectedWorkspaceGroups,
  getLastWorkspaceStepDownNotice,
  getWorkspaceSyncDiagnostics,
  isAuthorizedTestEmail,
  isFirestoreAssertionError,
  linkSchoolProvider,
  logoutSchoolSession,
  purgeSessionSensitiveStorage,
  recoverFromFirestoreAssertion,
  syncWorkspaceWithPerServiceFallback,
  WorkspaceScopeGroup,
} from '../lib/firebase';
import {
  BrandLogo,
  CampusAccentPalette,
  EDUPULSE_LOGO_SRC,
  EDUPULSE_MOTTO,
  extractLogoAccentPalette,
  isHomeAccountUser,
  resolveSchoolLogo,
  resolveWhiteLabelBranding,
  useHomeLogoPreference,
} from '../lib/branding';
import {
  bindBellAudioUnlockListeners,
  startRepeatingBellAlarm,
  stopRepeatingBellAlarm,
  triggerMobileBellVibration,
} from '../lib/bellAudio';
import {
  clearAdminPartnerSchoolAffiliation,
  createRecord,
  getUserSecuritySettings,
  normalizeDomainFromEmail,
  PRIMARY_ROLE_APPROVER_EMAIL,
  recordListenerHealth,
  resolveCampusEntitlements,
  resolveEmailPrivilegeId,
  submitCampusUpgradeRequest,
  submitRoleUpgradeRequest,
  subscribeArcadeProfile,
  subscribeCollection,
  updateRecord,
  upsertCampusSupportTicket,
} from '../lib/firestoreService';
import {
  GLOBAL_PARTNER_TIMEZONES,
  SUPPORTED_LANGUAGES,
  detectLocalTimezone,
} from '../lib/globalConnectivity';
import {
  flushOfflineOutbox,
  getOfflineEngineState,
  loadOfflineSnapshot,
  OfflineEngineState,
  refreshOutboxFromDb,
  saveOfflineSnapshot,
  setLowBandwidthModePreference,
  setPreferredLanguagePreference,
  setPreferredTimezonePreference,
  subscribeOfflineEngine,
} from '../lib/offlineSyncEngine';
import { usePWAInstall } from '../hooks/usePWAInstall';
import {
  evaluateAccessPolicy,
  isAdminDomainLocked,
  isConfidentialOptionalEmail,
  isStudentDomainLocked,
  requiresHomeSchoolLinkGate,
} from '../lib/policyEngine';
import { ROLE_PALETTES, ToastKind } from '../lib/roleTheme';
import { GOOGLE_ADMIN_APP_ACCESS_URL, sendGmailMessage } from '../lib/workspace';
import {
  AcademicYear,
  AIPrivilegeRule,
  AIStudioCreation,
  Announcement,
  ArcadeProfile,
  ArcadeScore,
  Assessment,
  Assignment,
  AttendanceAuditLog,
  AttendanceRecord,
  AttendanceSession,
  AttendanceSessionSecret,
  AuditLogEntry,
  BellRingtoneId,
  BorrowingRecord,
  BusinessLedgerEntry,
  BusinessSetupConfig,
  CalendarNote,
  CalendarReminder,
  CampusSupportTicket,
  ClassChatMessage,
  ClassLeaderboardEntry,
  Club,
  CounselorMarker,
  DriveFileType,
  DriveFolder,
  DriveNetwork,
  DriveNetworkLead,
  DriveNetworkSubscription,
  DriveResource,
  DriveSavedCopy,
  Enrollment,
  ErpConnectorRecord,
  ErpSyncJobRecord,
  ExternalApiKeyRecord,
  FeeInvoice,
  Gradebook,
  GradeRecord,
  GraderPromotion,
  InnovationProject,
  LabEquipment,
  LabReservation,
  LibraryBook,
  MarketInterviewRecord,
  ModerationLogEntry,
  NotificationItem,
  NotificationPrefs,
  ParentAiChatMessage,
  ParentEnrollment,
  ParentLinkedStudentSummary,
  ParentStaffMessage,
  PartnerLicenseRecord,
  PortalTab,
  PrivateCampusJoinRequest,
  PrivateNote,
  RoleUpgradeRequest,
  School,
  SchoolClass,
  SchoolConnectionRequest,
  SchoolEvent,
  SchoolPilotLead,
  SchoolSecret,
  StudentTodo,
  StudyPlan,
  Subject,
  Submission,
  SystemGovernanceSettings,
  Term,
  TimetableSlot,
  TranscriptRecord,
  TrustedItMarker,
  UserPrivate,
  UserProfile,
  UserRole,
  UserSecuritySettings,
  WebhookDeliveryRecord,
  WebhookEndpointRecord,
  WellbeingEntry,
  WellbeingRequest,
  WorkflowRun,
} from '../types/academic';
import { ConfirmDialogState, ConfirmModal } from './ConfirmModal';
import { ModuleErrorBoundary } from './ErrorBoundary';
import { HomeAccountGateModal } from './HomeAccountGateModal';
import {
  MemphisIllustration,
  PORTAL_MEMPHIS_FIGURES,
  PortalMemphisFigure,
  PortalRoleArtProvider,
  TabHeroBanner,
} from './MemphisIllustration';
import { AppUpdateToastBanner, AppUpdatesSettingsPanel } from './AppUpdateBanner';
import { OfflineIndicator, PWAInstallButton } from './PWAComponents';
import { isPermissionDeniedError, subscribeAppReleases } from '../lib/appReleasesService';
import { checkForUpdatesNow, setLiveAppReleases, setUpdateUserRole } from '../lib/appUpdateEngine';
import { PostSignInWelcomeModal } from './PortalStatusOverlays';
import { PrintableReportModal } from './PrintableReportModal';
import { PrivateNotesPadDrawer } from './PrivateNotesPadDrawer';
import { LegalDocumentContent } from './PublicPages';
import {
  AssignmentsView,
  ClassesAndLearningView,
  OverviewDashboard,
} from './modules/AcademicModules';
import { TwoFactorStepUpModal } from './modules/TwoFactorAuthPanel';
import { clearTwoFactorSession, isTwoFactorSessionValid } from '../lib/totpAndSafety';
import { WorkspaceSyncDiagnosticsPanel } from './modules/WorkspaceSyncDiagnosticsPanel';
import { lazyWithRetry } from '../lib/lazyWithRetry';

const AIStudioView = lazyWithRetry(() =>
  import('./modules/AIStudioView').then((m) => ({ default: m.AIStudioView }))
);
const AdminGovernanceView = lazyWithRetry(() =>
  import('./modules/AdminGovernanceView').then((m) => ({ default: m.AdminGovernanceView }))
);
const AssessmentStudioView = lazyWithRetry(() =>
  import('./modules/AssessmentStudioView').then((m) => ({ default: m.AssessmentStudioView }))
);
const BusinessIntegrationHubView = lazyWithRetry(() =>
  import('./modules/BusinessIntegrationHubView').then((m) => ({
    default: m.BusinessIntegrationHubView,
  }))
);
const CampusSubscriptionSupportView = lazyWithRetry(() =>
  import('./modules/CampusSubscriptionSupportView').then((m) => ({
    default: m.CampusSubscriptionSupportView,
  }))
);
const CalendarView = lazyWithRetry(() =>
  import('./modules/CalendarView').then((m) => ({ default: m.CalendarView }))
);
const ClassChatView = lazyWithRetry(() =>
  import('./modules/ClassChatView').then((m) => ({ default: m.ClassChatView }))
);
const CloudSyncHubView = lazyWithRetry(() =>
  import('./modules/CloudSyncHubView').then((m) => ({ default: m.CloudSyncHubView }))
);
const GlobalSchoolsView = lazyWithRetry(() =>
  import('./modules/GlobalSchoolsView').then((m) => ({ default: m.GlobalSchoolsView }))
);
const HomePortalView = lazyWithRetry(() =>
  import('./modules/HomePortalView').then((m) => ({ default: m.HomePortalView }))
);
const InnovationHubView = lazyWithRetry(() =>
  import('./modules/InnovationHubView').then((m) => ({ default: m.InnovationHubView }))
);
const InspirationAiView = lazyWithRetry(() =>
  import('./modules/InspirationAiView').then((m) => ({ default: m.InspirationAiView }))
);
const IntegratedSchoolsHubView = lazyWithRetry(() =>
  import('./modules/IntegratedSchoolsHubView').then((m) => ({
    default: m.IntegratedSchoolsHubView,
  }))
);
const LibraryAndLabView = lazyWithRetry(() =>
  import('./modules/LibraryAndLabView').then((m) => ({ default: m.LibraryAndLabView }))
);
const ManagerSlaAndSandboxPanel = lazyWithRetry(() =>
  import('./modules/ManagerSlaAndSandboxPanel').then((m) => ({
    default: m.ManagerSlaAndSandboxPanel,
  }))
);
const ManagerTerminalView = lazyWithRetry(() =>
  import('./modules/ManagerTerminalView').then((m) => ({ default: m.ManagerTerminalView }))
);
const MultiFunctionHubView = lazyWithRetry(() =>
  import('./modules/MultiFunctionHubView').then((m) => ({ default: m.MultiFunctionHubView }))
);
const NoticeBotAndComms = lazyWithRetry(() =>
  import('./modules/NoticeBotAndComms').then((m) => ({ default: m.NoticeBotAndComms }))
);
const ParentAttendanceView = lazyWithRetry(() =>
  import('./modules/ParentPortalViews').then((m) => ({ default: m.ParentAttendanceView }))
);
const ParentCalendarAndTermPlanView = lazyWithRetry(() =>
  import('./modules/ParentPortalViews').then((m) => ({ default: m.ParentCalendarAndTermPlanView }))
);
const ParentGoogleWorkspaceHubView = lazyWithRetry(() =>
  import('./modules/ParentPortalViews').then((m) => ({ default: m.ParentGoogleWorkspaceHubView }))
);
const ParentGradesView = lazyWithRetry(() =>
  import('./modules/ParentPortalViews').then((m) => ({ default: m.ParentGradesView }))
);
const ParentHomeHubView = lazyWithRetry(() =>
  import('./modules/ParentPortalViews').then((m) => ({ default: m.ParentHomeHubView }))
);
const ParentPrivateAiView = lazyWithRetry(() =>
  import('./modules/ParentPortalViews').then((m) => ({ default: m.ParentPrivateAiView }))
);
const ParentPrivateNotesView = lazyWithRetry(() =>
  import('./modules/ParentPortalViews').then((m) => ({ default: m.ParentPrivateNotesView }))
);
const ParentSchoolChatView = lazyWithRetry(() =>
  import('./modules/ParentPortalViews').then((m) => ({ default: m.ParentSchoolChatView }))
);
const SmartAttendView = lazyWithRetry(() =>
  import('./modules/SmartAttendView').then((m) => ({ default: m.SmartAttendView }))
);
const StudentTodoView = lazyWithRetry(() =>
  import('./modules/TimetableAndTodoViews').then((m) => ({ default: m.StudentTodoView }))
);
const StudentWellView = lazyWithRetry(() =>
  import('./modules/StudentWellView').then((m) => ({ default: m.StudentWellView }))
);
const StudyFlowAndWordLab = lazyWithRetry(() =>
  import('./modules/StudyFlowAndWordLab').then((m) => ({ default: m.StudyFlowAndWordLab }))
);
const TimetableView = lazyWithRetry(() =>
  import('./modules/TimetableAndTodoViews').then((m) => ({ default: m.TimetableView }))
);
const TrustCenterView = lazyWithRetry(() =>
  import('./modules/TrustCenterView').then((m) => ({ default: m.TrustCenterView }))
);
const TuitionAndFeesView = lazyWithRetry(() =>
  import('./modules/TuitionAndFeesView').then((m) => ({ default: m.TuitionAndFeesView }))
);
const ReleaseUpdatesManagerView = lazyWithRetry(() =>
  import('./modules/ReleaseUpdatesManagerView').then((m) => ({ default: m.ReleaseUpdatesManagerView }))
);

const LazyModuleFallback: React.FC<{ label?: string }> = ({ label = 'Loading module...' }) => (
  <div className="workspace-surface space-y-4 p-6" role="status" aria-live="polite">
    <div className="text-xs font-medium text-slate-500 dark:text-slate-400">{label}</div>
    <div className="h-6 w-48 rounded-lg bg-slate-200/70 animate-pulse motion-reduce:animate-none dark:bg-slate-800/70" />
    <div className="grid gap-3 sm:grid-cols-3">
      <div className="h-24 rounded-xl bg-slate-200/60 animate-pulse motion-reduce:animate-none dark:bg-slate-800/60" />
      <div className="h-24 rounded-xl bg-slate-200/60 animate-pulse motion-reduce:animate-none dark:bg-slate-800/60" />
      <div className="h-24 rounded-xl bg-slate-200/60 animate-pulse motion-reduce:animate-none dark:bg-slate-800/60" />
    </div>
  </div>
);

interface NavItem {
  id: PortalTab;
  label: string;
  icon: React.FC<{ className?: string }>;
  group?: string;
}

const ROLE_NAV: Record<UserRole, NavItem[]> = {
  STUDENT: [
    { id: 'overview', label: 'Overview', icon: LayoutDashboard, group: 'Core' },
    { id: 'home_hub', label: 'Home Hub', icon: Home, group: 'Core' },
    { id: 'actions', label: 'Multi-Function Hub', icon: Zap, group: 'Core' },
    { id: 'learning', label: 'My Learning', icon: GraduationCap, group: 'Core' },
    { id: 'timetable', label: 'Timetable', icon: Clock, group: 'Core' },
    { id: 'todos', label: 'To-Do List', icon: ListTodo, group: 'Core' },
    { id: 'assignments', label: 'Assignments', icon: FileCheck2, group: 'Work & Study' },
    { id: 'assessments', label: 'Quizzes & Grades', icon: Award, group: 'Work & Study' },
    { id: 'ai_studio', label: 'AI Studio & Tutor', icon: Sparkles, group: 'Work & Study' },
    { id: 'studyflow', label: 'StudyFlow & Arcade', icon: ClipboardList, group: 'Work & Study' },
    { id: 'library', label: 'Library & Labs', icon: BookOpen, group: 'Work & Study' },
    { id: 'class_chat', label: 'Class Chat', icon: MessageSquare, group: 'Community & Care' },
    { id: 'schoolconnect', label: 'SchoolConnect', icon: Megaphone, group: 'Community & Care' },
    { id: 'calendar', label: 'School Calendar', icon: CalendarDays, group: 'Community & Care' },
    { id: 'attendance', label: 'SmartAttend QR', icon: QrCode, group: 'Community & Care' },
    { id: 'studentwell', label: 'StudentWell', icon: HeartHandshake, group: 'Community & Care' },
    { id: 'innovation', label: 'Innovation Hub', icon: Lightbulb, group: 'Community & Care' },
    { id: 'global_schools', label: 'Global Schools', icon: Globe, group: 'Network & Trust' },
    { id: 'trust_center', label: 'Trust Center', icon: ShieldCheck, group: 'Network & Trust' },
  ],
  TEACHER: [
    { id: 'overview', label: 'Overview', icon: LayoutDashboard, group: 'Teaching & Classes' },
    { id: 'actions', label: 'Multi-Function Hub', icon: Zap, group: 'Teaching & Classes' },
    { id: 'classes', label: 'Classes & Rosters', icon: Users, group: 'Teaching & Classes' },
    { id: 'timetable', label: 'Timetable', icon: Clock, group: 'Teaching & Classes' },
    { id: 'attendance', label: 'SmartAttend QR', icon: QrCode, group: 'Teaching & Classes' },
    { id: 'assignments', label: 'Assignments', icon: FileCheck2, group: 'Grading & Curriculum' },
    { id: 'gradebook', label: 'Assessment Studio', icon: Award, group: 'Grading & Curriculum' },
    { id: 'library', label: 'Library & Labs', icon: FlaskConical, group: 'Grading & Curriculum' },
    { id: 'ai_studio', label: 'AI Studio & Assistant', icon: Sparkles, group: 'Grading & Curriculum' },
    { id: 'class_chat', label: 'Class Chat', icon: MessageSquare, group: 'Communication & Care' },
    { id: 'schoolconnect', label: 'Notice Bot & Gmail', icon: Megaphone, group: 'Communication & Care' },
    { id: 'calendar', label: 'School Calendar', icon: CalendarDays, group: 'Communication & Care' },
    { id: 'studentwell', label: 'StudentWell Policy', icon: HeartHandshake, group: 'Communication & Care' },
    { id: 'innovation', label: 'Innovation Review', icon: Lightbulb, group: 'Communication & Care' },
    { id: 'trust_center', label: 'Trust Center', icon: ShieldCheck, group: 'Network & Trust' },
  ],
  ADMINISTRATOR: [
    { id: 'overview', label: 'Campus Overview', icon: LayoutDashboard, group: 'Campus & Teaching' },
    { id: 'academics', label: 'Academic Setup', icon: GraduationCap, group: 'Campus & Teaching' },
    { id: 'classes', label: 'Classes & Rosters', icon: BookOpen, group: 'Campus & Teaching' },
    { id: 'timetable', label: 'Timetable', icon: Clock, group: 'Campus & Teaching' },
    { id: 'attendance', label: 'School Attendance', icon: QrCode, group: 'Campus & Teaching' },
    { id: 'assignments', label: 'Assignments', icon: FileCheck2, group: 'Grading & Curriculum' },
    { id: 'gradebook', label: 'Assessment Studio', icon: Award, group: 'Grading & Curriculum' },
    { id: 'library', label: 'Library & Labs', icon: FlaskConical, group: 'Grading & Curriculum' },
    { id: 'ai_studio', label: 'Multimodal AI Studio', icon: Sparkles, group: 'Grading & Curriculum' },
    { id: 'class_chat', label: 'Class & Staff Chat', icon: MessageSquare, group: 'Communication & Care' },
    { id: 'schoolconnect', label: 'Notice Bot & Comms', icon: Megaphone, group: 'Communication & Care' },
    { id: 'calendar', label: 'School Calendar', icon: CalendarDays, group: 'Communication & Care' },
    { id: 'studentwell', label: 'Counselor Triage', icon: HeartHandshake, group: 'Communication & Care' },
    { id: 'innovation', label: 'Innovation Hub', icon: Lightbulb, group: 'Communication & Care' },
    { id: 'reports', label: 'Campus Analytics', icon: BarChart3, group: 'Operations & Trust' },
    { id: 'subscription', label: 'Subscription & Support', icon: CreditCard, group: 'Operations & Trust' },
    { id: 'fees', label: 'Tuition & Fees', icon: Receipt, group: 'Operations & Trust' },
    { id: 'global_schools', label: 'Global Schools', icon: Globe, group: 'Operations & Trust' },
    { id: 'trust_center', label: 'Trust Center', icon: ShieldCheck, group: 'Operations & Trust' },
  ],
  MANAGER: [
    { id: 'overview', label: 'Manager Overview', icon: LayoutDashboard, group: 'Operations & Diagnostics' },
    { id: 'cloud_sync', label: 'Cloud Sync', icon: Cloud, group: 'Operations & Diagnostics' },
    { id: 'terminal', label: 'Manager Terminal', icon: Terminal, group: 'Operations & Diagnostics' },
    { id: 'actions', label: 'Multi-Function Hub', icon: Zap, group: 'Operations & Diagnostics' },
    { id: 'integrated_schools', label: 'Integrated Schools', icon: Building2, group: 'Schools & Academics' },
    { id: 'global_schools', label: 'Global Schools', icon: Globe, group: 'Schools & Academics' },
    { id: 'users', label: 'Users & Schools', icon: Users, group: 'Schools & Academics' },
    { id: 'academics', label: 'Academic Setup', icon: GraduationCap, group: 'Schools & Academics' },
    { id: 'reports', label: 'Network Analytics', icon: BarChart3, group: 'Schools & Academics' },
    { id: 'business_hub', label: 'Business Hub', icon: Briefcase, group: 'Business & Billing' },
    { id: 'fees', label: 'Network Tuition', icon: Receipt, group: 'Business & Billing' },
    { id: 'audit', label: 'Audit & Governance', icon: Shield, group: 'Governance & Trust' },
    { id: 'release_updates', label: 'Release Updates', icon: RefreshCw, group: 'Governance & Trust' },
    { id: 'trust_center', label: 'Trust Center', icon: ShieldCheck, group: 'Governance & Trust' },
  ],
  PARENT: [
    { id: 'home_hub', label: 'Family Home Hub', icon: Home, group: 'Family Hub' },
    { id: 'parent_attendance', label: 'Child Attendance', icon: UserCheck, group: 'Family Hub' },
    { id: 'parent_grades', label: 'Grades & Gradebook', icon: Award, group: 'Family Hub' },
    { id: 'parent_ai', label: 'Private & Inspiring AI', icon: Sparkles, group: 'Guidance & Notes' },
    { id: 'inspiration_ai', label: 'Inspiration AI', icon: Heart, group: 'Guidance & Notes' },
    { id: 'parent_notes', label: 'Private Notes', icon: StickyNote, group: 'Guidance & Notes' },
    { id: 'calendar', label: 'Calendar & Term Plan', icon: CalendarDays, group: 'School & Billing' },
    { id: 'schoolconnect', label: 'School Chat & Notices', icon: Megaphone, group: 'School & Billing' },
    { id: 'parent_workspace', label: 'Google Workspace', icon: Globe, group: 'School & Billing' },
    { id: 'fees', label: 'Tuition & Fees', icon: Receipt, group: 'School & Billing' },
    { id: 'trust_center', label: 'Privacy & Trust', icon: ShieldCheck, group: 'School & Billing' },
  ],
};

const FILE_BADGE_COLORS: Record<DriveFileType, string> = {
  PDF: 'bg-rose-500/15 text-rose-600 dark:text-rose-300 border-rose-500/30',
  DOC: 'bg-blue-500/15 text-blue-600 dark:text-blue-300 border-blue-500/30',
  CSV: 'bg-emerald-500/15 text-emerald-600 dark:text-emerald-300 border-emerald-500/30',
  SLIDE: 'bg-amber-500/15 text-amber-600 dark:text-amber-300 border-amber-500/30',
  HTML: 'bg-cyan-500/15 text-cyan-600 dark:text-cyan-300 border-cyan-500/30',
  CODE: 'bg-indigo-500/15 text-indigo-600 dark:text-indigo-300 border-indigo-500/30',
  IMAGE: 'bg-fuchsia-500/15 text-fuchsia-600 dark:text-fuchsia-300 border-fuchsia-500/30',
  VIDEO: 'bg-purple-500/15 text-purple-600 dark:text-purple-300 border-purple-500/30',
  ARCHIVE: 'bg-slate-500/15 text-slate-700 dark:text-slate-300 border-slate-500/30',
  LINK: 'bg-violet-500/15 text-violet-600 dark:text-violet-300 border-violet-500/30',
};

export const PortalShell: React.FC<{
  user: UserProfile;
  dark: boolean;
  onToggleDark: () => void;
}> = ({ user, dark, onToggleDark }) => {
  const palette = ROLE_PALETTES[user.role];
  const navItems = ROLE_NAV[user.role];
  const isTeacherStudio = user.role === 'TEACHER';
  const { shortcutLabel } = usePWAInstall();

  const [activeTab, setActiveTab] = useState<PortalTab>(() =>
    user.role === 'PARENT' ? 'home_hub' : 'overview'
  );
  const [sidebarCollapsed, setSidebarCollapsed] = useState(false);
  const [mobileMenuOpen, setMobileMenuOpen] = useState(false);
  const [searchQuery, setSearchQuery] = useState('');
  const [showCommandPalette, setShowCommandPalette] = useState(false);
  const [commandQuery, setCommandQuery] = useState('');
  const [commandIdx, setCommandIdx] = useState(0);
  const [railFilter, setRailFilter] = useState('');
  const [selectedTeacherClassId, setSelectedTeacherClassId] = useState<string>('');
  const [showRightInspector, setShowRightInspector] = useState<boolean>(false);
  const [inspectorSections, setInspectorSections] = useState({
    setup: false,
    privacy: false,
    files: true,
  });
  const [showNotifications, setShowNotifications] = useState(false);
  const [showUrgentBanner, setShowUrgentBanner] = useState(true);
  const [textScale, setTextScale] = useState<'sm' | 'base' | 'lg'>('base');
  const [reduceMotion, setReduceMotion] = useState(false);
  const [avatarFailed, setAvatarFailed] = useState(false);

  useEffect(() => {
    setAvatarFailed(false);
  }, [user.photoURL]);
  const [workspaceSyncTick, setWorkspaceSyncTick] = useState(0);
  const [linkedProviderIds, setLinkedProviderIds] = useState<string[]>(
    () => auth.currentUser?.providerData.map((p) => p.providerId) || []
  );
  const [clockText, setClockText] = useState(() =>
    new Date().toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' })
  );

  // Toast & Confirmation Modal
  const [toasts, setToasts] = useState<Array<{ id: number; message: string; kind: ToastKind }>>([]);
  const [confirmDialog, setConfirmDialog] = useState<ConfirmDialogState | null>(null);
  const [confirmBusy, setConfirmBusy] = useState(false);

  const notify = (message: string, kind: ToastKind = 'info') => {
    const id = Date.now() + Math.floor(Math.random() * 1000);
    setToasts((prev) => [...prev.slice(-3), { id, message, kind }]);
    window.setTimeout(() => {
      setToasts((prev) => prev.filter((t) => t.id !== id));
    }, 4500);
  };

  // Live Clock
  useEffect(() => {
    const id = window.setInterval(() => {
      setClockText(new Date().toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' }));
    }, 30_000);
    return () => window.clearInterval(id);
  }, []);

  // Accessibility classes
  useEffect(() => {
    document.documentElement.classList.toggle('calm', reduceMotion);
  }, [reduceMotion]);

  // Real-time Firestore Data State
  const [classes, setClasses] = useState<SchoolClass[]>([]);
  const [subjects, setSubjects] = useState<Subject[]>([]);
  const [academicYears, setAcademicYears] = useState<AcademicYear[]>([]);
  const [terms, setTerms] = useState<Term[]>([]);
  const [enrollments, setEnrollments] = useState<Enrollment[]>([]);
  const [assignments, setAssignments] = useState<Assignment[]>([]);
  const [submissions, setSubmissions] = useState<Submission[]>([]);
  const [assessments, setAssessments] = useState<Assessment[]>([]);
  const [gradebooks, setGradebooks] = useState<Gradebook[]>([]);
  const [grades, setGrades] = useState<GradeRecord[]>([]);
  const [classLeaderboardEntries, setClassLeaderboardEntries] = useState<ClassLeaderboardEntry[]>([]);
  const [showWelcomeModal, setShowWelcomeModal] = useState<boolean>(() => {
    try {
      return window.sessionStorage.getItem(`edupulse_welcomed_${user.uid}`) !== '1';
    } catch {
      return true;
    }
  });
  const [attendanceSessions, setAttendanceSessions] = useState<AttendanceSession[]>([]);
  const [attendanceSessionSecrets, setAttendanceSessionSecrets] = useState<AttendanceSessionSecret[]>([]);
  const [attendanceRecords, setAttendanceRecords] = useState<AttendanceRecord[]>([]);
  const [attendanceAuditLogs, setAttendanceAuditLogs] = useState<AttendanceAuditLog[]>([]);
  const [books, setBooks] = useState<LibraryBook[]>([]);
  const [borrowings, setBorrowings] = useState<BorrowingRecord[]>([]);
  const [labEquipment, setLabEquipment] = useState<LabEquipment[]>([]);
  const [labReservations, setLabReservations] = useState<LabReservation[]>([]);
  const [studyPlans, setStudyPlans] = useState<StudyPlan[]>([]);
  const [aiCreations, setAiCreations] = useState<AIStudioCreation[]>([]);
  const [wellbeingEntries, setWellbeingEntries] = useState<WellbeingEntry[]>([]);
  const [wellbeingRequests, setWellbeingRequests] = useState<WellbeingRequest[]>([]);
  const [isCounselor, setIsCounselor] = useState(
    user.role === 'ADMINISTRATOR' || user.role === 'MANAGER'
  );
  const [clubs, setClubs] = useState<Club[]>([]);
  const [projects, setProjects] = useState<InnovationProject[]>([]);
  const [announcements, setAnnouncements] = useState<Announcement[]>([]);
  const [events, setEvents] = useState<SchoolEvent[]>([]);
  const [calendarNotes, setCalendarNotes] = useState<CalendarNote[]>([]);
  const [calendarReminders, setCalendarReminders] = useState<CalendarReminder[]>([]);
  const [notifications, setNotifications] = useState<NotificationItem[]>([]);
  const firingReminderIdsRef = useRef<Set<string>>(new Set());
  const [auditLogs, setAuditLogs] = useState<AuditLogEntry[]>([]);
  const [driveFolders, setDriveFolders] = useState<DriveFolder[]>([]);
  const [driveResources, setDriveResources] = useState<DriveResource[]>([]);
  const [discoverableNetworks, setDiscoverableNetworks] = useState<DriveNetwork[]>([]);
  const [ownedNetworks, setOwnedNetworks] = useState<DriveNetwork[]>([]);
  const [subscribedPrivateNetworks, setSubscribedPrivateNetworks] = useState<DriveNetwork[]>([]);
  const [driveNetworkSubscriptions, setDriveNetworkSubscriptions] = useState<DriveNetworkSubscription[]>([]);
  const [driveSavedCopies, setDriveSavedCopies] = useState<DriveSavedCopy[]>([]);
  const [driveNetworkLeads, setDriveNetworkLeads] = useState<DriveNetworkLead[]>([]);
  const [isApprovedNetworkLead, setIsApprovedNetworkLead] = useState(false);
  const [classMessages, setClassMessages] = useState<ClassChatMessage[]>([]);
  const [schools, setSchools] = useState<School[]>([]);
  const [workflowRuns, setWorkflowRuns] = useState<WorkflowRun[]>([]);
  const [arcadeScores, setArcadeScores] = useState<ArcadeScore[]>([]);
  const [arcadeProfile, setArcadeProfile] = useState<ArcadeProfile | null>(null);
  const [connectionRequests, setConnectionRequests] = useState<SchoolConnectionRequest[]>([]);
  const [privateCampusRequests, setPrivateCampusRequests] = useState<PrivateCampusJoinRequest[]>([]);
  const [roleUpgradeRequests, setRoleUpgradeRequests] = useState<RoleUpgradeRequest[]>([]);
  const [showRoleRequestModal, setShowRoleRequestModal] = useState(false);
  const [roleReqTarget, setRoleReqTarget] = useState<'TEACHER' | 'PARENT' | 'ADMINISTRATOR'>('TEACHER');
  const [roleReqReason, setRoleReqReason] = useState('');
  const [roleReqBusy, setRoleReqBusy] = useState(false);
  const [aiPrivileges, setAiPrivileges] = useState<AIPrivilegeRule[]>([]);
  const [myAiPrivilege, setMyAiPrivilege] = useState<AIPrivilegeRule | null>(null);
  const [schoolSecrets, setSchoolSecrets] = useState<SchoolSecret[]>([]);
  const [selectedSchoolId, setSelectedSchoolId] = useState(user.schoolId || '');
  const [savingSchool, setSavingSchool] = useState(false);
  const [unlinkingCampus, setUnlinkingCampus] = useState(false);
  const [allUsers, setAllUsers] = useState<UserProfile[]>([user]);
  const [trustedIts, setTrustedIts] = useState<TrustedItMarker[]>([]);
  const [counselors, setCounselors] = useState<CounselorMarker[]>([]);
  const [privateNotes, setPrivateNotes] = useState<PrivateNote[]>([]);
  const [timetables, setTimetables] = useState<TimetableSlot[]>([]);
  const [studentTodos, setStudentTodos] = useState<StudentTodo[]>([]);
  const [gradersPromotions, setGradersPromotions] = useState<GraderPromotion[]>([]);
  const [transcriptRecords, setTranscriptRecords] = useState<TranscriptRecord[]>([]);
  const [parentEnrollments, setParentEnrollments] = useState<ParentEnrollment[]>([]);
  const [parentAiChats, setParentAiChats] = useState<ParentAiChatMessage[]>([]);
  const [parentStaffMessages, setParentStaffMessages] = useState<ParentStaffMessage[]>([]);
  const [linkedChildSummaries, setLinkedChildSummaries] = useState<ParentLinkedStudentSummary[]>([]);
  const [feeInvoices, setFeeInvoices] = useState<FeeInvoice[]>([]);
  const [moderationLogs, setModerationLogs] = useState<ModerationLogEntry[]>([]);
  const [systemGovernance, setSystemGovernance] = useState<SystemGovernanceSettings | null>(null);
  const [businessConfig, setBusinessConfig] = useState<BusinessSetupConfig | null>(null);
  const [partnerLicenses, setPartnerLicenses] = useState<PartnerLicenseRecord[]>([]);
  const [apiKeys, setApiKeys] = useState<ExternalApiKeyRecord[]>([]);
  const [webhookEndpoints, setWebhookEndpoints] = useState<WebhookEndpointRecord[]>([]);
  const [webhookDeliveries, setWebhookDeliveries] = useState<WebhookDeliveryRecord[]>([]);
  const [erpConnectors, setErpConnectors] = useState<ErpConnectorRecord[]>([]);
  const [erpSyncJobs, setErpSyncJobs] = useState<ErpSyncJobRecord[]>([]);
  const [businessLedgerEntries, setBusinessLedgerEntries] = useState<BusinessLedgerEntry[]>([]);
  const [schoolPilotPipeline, setSchoolPilotPipeline] = useState<SchoolPilotLead[]>([]);
  const [marketTestInterviews, setMarketTestInterviews] = useState<MarketInterviewRecord[]>([]);
  const [campusSupportTickets, setCampusSupportTickets] = useState<CampusSupportTicket[]>([]);
  const [userSecurity, setUserSecurity] = useState<UserSecuritySettings | null>(null);
  const [twoFactorSessionVerified, setTwoFactorSessionVerified] = useState<boolean>(() =>
    isTwoFactorSessionValid(user.uid)
  );
  useEffect(() => {
    if (!userSecurity?.totpEnabled) return;
    const check = () => {
      if (!isTwoFactorSessionValid(user.uid)) {
        setTwoFactorSessionVerified(false);
      }
    };
    const interval = window.setInterval(check, 60_000);
    return () => window.clearInterval(interval);
  }, [user.uid, userSecurity?.totpEnabled]);
  const [offlineState, setOfflineState] = useState<OfflineEngineState>(() => getOfflineEngineState());
  const [showPrivatePad, setShowPrivatePad] = useState(false);
  const [showReportModal, setShowReportModal] = useState(false);
  const [isAuthorizedTestUser, setIsAuthorizedTestUser] = useState(false);
  const [confidentialOptional, setConfidentialOptional] = useState(false);
  const [optionalGateDismissed, setOptionalGateDismissed] = useState(false);
  const [campusAccentPalette, setCampusAccentPalette] = useState<CampusAccentPalette | null>(null);
  const [notifPrefs, setNotifPrefs] = useState<{
    ringtone: BellRingtoneId;
    volumePct: number;
    repeatUntilDismissed: boolean;
  }>({
    ringtone: 'brass_school_bell',
    volumePct: 140,
    repeatUntilDismissed: true,
  });
  const [activeRingingReminder, setActiveRingingReminder] = useState<{
    id: string;
    title: string;
    targetDate: string;
    notes?: string;
    ringtone: BellRingtoneId;
    volumePct: number;
  } | null>(null);
  const [idleCountdownSec, setIdleCountdownSec] = useState<number | null>(null);
  const [idleLockMinutes, setIdleLockMinutes] = useState<0 | 5 | 10 | 15>(() => {
    try {
      const saved = Number(window.localStorage.getItem(`edupulse_idle_lock_mins_${user.uid}`));
      if (saved === 0 || saved === 5 || saved === 10 || saved === 15) return saved;
    } catch {
      // Ignore storage access failures
    }
    return 10;
  });
  const [sessionLocked, setSessionLocked] = useState(false);
  const [lockReason, setLockReason] = useState<'idle' | 'manual'>('idle');

  const lockPortalScreen = (reason: 'idle' | 'manual') => {
    setShowPrivatePad(false);
    setShowCommandPalette(false);
    setShowNotifications(false);
    setIdleCountdownSec(null);
    purgeSessionSensitiveStorage();
    setWorkspaceSyncTick((n) => n + 1);
    setLockReason(reason);
    setSessionLocked(true);
  };

  useEffect(() => {
    try {
      window.localStorage.setItem(`edupulse_idle_lock_mins_${user.uid}`, String(idleLockMinutes));
    } catch {
      // Ignore storage access failures
    }
  }, [idleLockMinutes, user.uid]);

  const driveNetworks = useMemo(() => {
    const map = new Map<string, DriveNetwork>();
    [...discoverableNetworks, ...ownedNetworks, ...subscribedPrivateNetworks].forEach((n) => {
      map.set(n.id, n);
    });
    return Array.from(map.values());
  }, [discoverableNetworks, ownedNetworks, subscribedPrivateNetworks]);

  const effectivePermissions = useMemo(
    () => evaluateAccessPolicy(user, schools),
    [user, schools]
  );

  const campusEntitlements = useMemo(
    () =>
      resolveCampusEntitlements(
        partnerLicenses,
        user.schoolId || effectivePermissions.matchedSchool?.id || '',
        {
          simulateFreeCorePreview: Boolean(businessConfig?.simulateFreeCorePreview),
          isAdmin: user.role === 'ADMINISTRATOR' || user.role === 'MANAGER',
        }
      ),
    [partnerLicenses, user.schoolId, effectivePermissions.matchedSchool?.id, businessConfig?.simulateFreeCorePreview, user.role]
  );

  const handleCampusUpgradeRequest = async (
    requestedTier: 'FREE_PILOT' | 'INTRO_SCHOOL',
    featureName: string
  ) => {
    const activeSchool = effectivePermissions.matchedSchool || schools.find((s) => s.id === user.schoolId) || null;
    const schoolId = activeSchool?.id || user.schoolId || 'CAMPUS_PENDING';
    const schoolName = activeSchool?.name || user.schoolName || 'EduPulse Partner Campus';
    try {
      if (user.role === 'ADMINISTRATOR' || user.role === 'MANAGER') {
        await submitCampusUpgradeRequest(user, {
          schoolId,
          schoolName,
          requestedTier,
          featureName,
          paymentPreference: requestedTier === 'FREE_PILOT' ? 'PILOT_FREE' : 'MOBILE_MONEY',
        });
        notify(
          `${
            requestedTier === 'FREE_PILOT' ? '1-Month Free Pilot' : 'RWF 50,000/mo Subscription'
          } request recorded for ${schoolName}.`,
          'success'
        );
      } else {
        await upsertCampusSupportTicket(user, {
          schoolId,
          schoolName,
          topic: 'ONBOARDING_SETUP',
          preferredSlot: 'Outside class hours (flexible)',
          summary: `${user.displayName} (${user.role}) requested ${
            requestedTier === 'FREE_PILOT' ? '1-Month Free Pilot' : 'RWF 50,000/mo Institutional Plan'
          } access for: ${featureName}.`,
        });
        notify(`Upgrade request for ${featureName} sent to campus administration.`, 'success');
      }
    } catch (err: unknown) {
      notify(err instanceof Error ? err.message : 'Unable to submit upgrade request.', 'error');
    }
  };

  const adminDomainLocked = useMemo(
    () => isAdminDomainLocked(user),
    [user]
  );

  const studentDomainLocked = useMemo(
    () => isStudentDomainLocked(user, effectivePermissions),
    [user, effectivePermissions]
  );

  const gateBlocked = useMemo(() => {
    if (confidentialOptional && optionalGateDismissed) return false;
    return requiresHomeSchoolLinkGate(user, isAuthorizedTestUser);
  }, [confidentialOptional, optionalGateDismissed, user, isAuthorizedTestUser]);

  useEffect(() => {
    let cancelled = false;
    isAuthorizedTestEmail(user.email)
      .then((ok) => {
        if (!cancelled) setIsAuthorizedTestUser(ok);
      })
      .catch(() => {
        if (!cancelled) setIsAuthorizedTestUser(false);
      });
    isConfidentialOptionalEmail(user.email)
      .then((ok) => {
        if (!cancelled) setConfidentialOptional(ok);
      })
      .catch(() => {
        if (!cancelled) setConfidentialOptional(false);
      });
    return () => {
      cancelled = true;
    };
  }, [user.email]);

  useEffect(() => {
    bindBellAudioUnlockListeners();
    return () => stopRepeatingBellAlarm();
  }, []);

  useEffect(() => {
    const p: NotificationPrefs | undefined = user.notifPrefs;
    if (!p) return;
    setNotifPrefs({
      ringtone: p.bellRingtone || 'brass_school_bell',
      volumePct: typeof p.bellVolumePct === 'number' ? p.bellVolumePct : 140,
      repeatUntilDismissed: p.bellRepeat ?? true,
    });
  }, [user.notifPrefs]);

  // Configurable Idle Session Privacy Lock + 30-Minute Hard Sign-Out
  useEffect(() => {
    let lastActivityMs = Date.now();
    const markActive = () => {
      if (sessionLocked) return;
      lastActivityMs = Date.now();
      setIdleCountdownSec((prev) => (prev !== null ? null : prev));
    };
    const eventsList = ['pointerdown', 'keydown', 'mousemove', 'touchstart', 'scroll'];
    eventsList.forEach((evt) => window.addEventListener(evt, markActive, { passive: true }));

    const timer = window.setInterval(() => {
      const elapsed = Date.now() - lastActivityMs;
      const signOutMs = 30 * 60_000;
      const warnMs = 28 * 60_000;
      const lockMs = idleLockMinutes > 0 ? idleLockMinutes * 60_000 : Number.POSITIVE_INFINITY;

      if (elapsed >= signOutMs) {
        purgeSessionSensitiveStorage();
        void logoutSchoolSession();
        return;
      }
      if (!sessionLocked && elapsed >= lockMs) {
        lockPortalScreen('idle');
        return;
      }
      if (!sessionLocked && elapsed >= warnMs) {
        setIdleCountdownSec(Math.max(1, Math.ceil((signOutMs - elapsed) / 1000)));
      }
    }, 5_000);

    return () => {
      eventsList.forEach((evt) => window.removeEventListener(evt, markActive));
      window.clearInterval(timer);
    };
  }, [idleLockMinutes, sessionLocked]);

  useEffect(() => {
    if (
      user.role === 'PARENT' &&
      ![
        'home_hub',
        'parent_attendance',
        'parent_grades',
        'parent_ai',
        'inspiration_ai',
        'parent_notes',
        'calendar',
        'schoolconnect',
        'parent_workspace',
        'fees',
        'trust_center',
        'profile',
        'settings',
        'legal',
      ].includes(activeTab)
    ) {
      setActiveTab('home_hub');
      return;
    }
    if (user.role === 'TEACHER' && activeTab === 'global_schools') {
      setActiveTab('overview');
      return;
    }
    if (user.role !== 'PARENT' && activeTab === 'inspiration_ai') {
      setActiveTab('overview');
      return;
    }
    if (
      user.role === 'ADMINISTRATOR' &&
      ['integrated_schools', 'terminal', 'actions', 'global_schools', 'users', 'audit', 'business_hub'].includes(
        activeTab
      )
    ) {
      setActiveTab('overview');
      return;
    }
    if (
      user.role !== 'MANAGER' &&
      (activeTab === 'terminal' ||
        activeTab === 'integrated_schools' ||
        activeTab === 'cloud_sync' ||
        activeTab === 'release_updates')
    ) {
      setActiveTab('overview');
    }
  }, [user.role, activeTab]);

  const [releaseFeedError, setReleaseFeedError] = useState<string | null>(null);

  // Live App Releases listener & role targeting for built-in update engine
  useEffect(() => {
    setUpdateUserRole(user.role);
    const unsub = subscribeAppReleases(
      (items) => {
        setReleaseFeedError(null);
        setLiveAppReleases(items);
      },
      (err) => {
        if (isPermissionDeniedError(err)) {
          setReleaseFeedError(
            'Firestore rules for appReleases are not yet active on this database. Built-in build and offline cache updates remain active.'
          );
        } else {
          setReleaseFeedError(err.message);
        }
      },
      { includeArchived: user.role === 'MANAGER' }
    );
    return () => {
      unsub();
    };
  }, [user.role]);

  const handleLiveDataRefresh = useCallback(async () => {
    await flushOfflineOutbox(user).catch(() => {});
    await saveOfflineSnapshot({
      uid: user.uid,
      schoolId: user.schoolId || '',
      savedAt: new Date().toISOString(),
      classes: classes.slice(0, 60),
      assignments: assignments.slice(0, 80),
      timetables: timetables.slice(0, 120),
      announcements: announcements.slice(0, 50),
      studentTodos: studentTodos.slice(0, 100),
      privateNotes: privateNotes.slice(0, 80),
      feeInvoices: feeInvoices.slice(0, 80),
    }).catch(() => {});
    void checkForUpdatesNow({ manual: false });
  }, [user, classes, assignments, timetables, announcements, studentTodos, privateNotes, feeInvoices]);

  // Offline-first engine, user localization preferences & persistent outbox replay
  useEffect(() => {
    if (typeof user.lowBandwidthMode === 'boolean') {
      setLowBandwidthModePreference(user.lowBandwidthMode);
    }
    if (user.preferredLanguage) {
      setPreferredLanguagePreference(user.preferredLanguage);
    }
    if (user.preferredTimezone) {
      setPreferredTimezonePreference(user.preferredTimezone);
    }
  }, [user.lowBandwidthMode, user.preferredLanguage, user.preferredTimezone]);

  useEffect(() => {
    const unsubOffline = subscribeOfflineEngine(setOfflineState);
    void refreshOutboxFromDb();
    let cancelled = false;
    if (typeof navigator !== 'undefined' && !navigator.onLine) {
      void loadOfflineSnapshot(user.uid).then((snap) => {
        if (cancelled || !snap) return;
        if (snap.classes.length > 0) setClasses(snap.classes);
        if (snap.assignments.length > 0) setAssignments(snap.assignments);
        if (snap.timetables.length > 0) setTimetables(snap.timetables);
        if (snap.announcements.length > 0) setAnnouncements(snap.announcements);
        if (snap.studentTodos.length > 0) setStudentTodos(snap.studentTodos);
        if (snap.privateNotes.length > 0) setPrivateNotes(snap.privateNotes);
        if (snap.feeInvoices.length > 0) setFeeInvoices(snap.feeInvoices);
      });
    }
    const handleOnline = () => {
      void flushOfflineOutbox(user).then((res) => {
        if (res.flushed > 0) {
          notify(`Synced ${res.flushed} offline queued action(s) to EduPulse.`, 'success');
        }
      });
    };
    window.addEventListener('online', handleOnline);
    return () => {
      cancelled = true;
      unsubOffline();
      window.removeEventListener('online', handleOnline);
    };
  }, [user]);

  // Private Profile state
  const [privateProfile, setPrivateProfile] = useState<UserPrivate>({
    uid: user.uid,
    email: user.email,
    phone: '',
    guardianName: '',
    guardianPhone: '',
    address: '',
    emergencyNotes: '',
  });
  const [savingPrivate, setSavingPrivate] = useState(false);

  const [secondaryListenersReady, setSecondaryListenersReady] = useState(false);
  const [visitedTabs, setVisitedTabs] = useState<string[]>([activeTab]);

  useEffect(() => {
    setSelectedSchoolId(user.schoolId || '');
  }, [user.schoolId]);

  useEffect(() => {
    setVisitedTabs((prev) => (prev.includes(activeTab) ? prev : [...prev, activeTab]));
  }, [activeTab]);

  const needBusinessListeners = useMemo(
    () =>
      visitedTabs.some(
        (t) =>
          t === 'business_hub' ||
          t === 'integrated_schools' ||
          t === 'terminal' ||
          t === 'subscription' ||
          t === 'fees'
      ),
    [visitedTabs]
  );

  const needGovernanceListeners = useMemo(
    () =>
      visitedTabs.some(
        (t) =>
          t === 'governance' ||
          t === 'trust_center' ||
          t === 'terminal' ||
          t === 'integrated_schools' ||
          t === 'users' ||
          t === 'wellbeing' ||
          (t === 'global_schools' && user.role !== 'TEACHER' && user.role !== 'PARENT') ||
          t === 'overview'
      ) && secondaryListenersReady,
    [visitedTabs, secondaryListenersReady, user.role]
  );

  // Defer non-critical background Firestore listeners until after first paint
  useEffect(() => {
    setSecondaryListenersReady(false);
    if (gateBlocked) return;
    let cancelled = false;
    const enable = () => {
      if (!cancelled) setSecondaryListenersReady(true);
    };
    const idleWin = globalThis as typeof globalThis & {
      requestIdleCallback?: (cb: () => void, opts?: { timeout: number }) => number;
      cancelIdleCallback?: (id: number) => void;
    };
    if (typeof idleWin.requestIdleCallback === 'function') {
      const id = idleWin.requestIdleCallback(enable, { timeout: 600 });
      return () => {
        cancelled = true;
        idleWin.cancelIdleCallback?.(id);
      };
    }
    const timer = globalThis.setTimeout(enable, 350);
    return () => {
      cancelled = true;
      globalThis.clearTimeout(timer);
    };
  }, [user.uid, gateBlocked]);

  useEffect(() => {
    if (gateBlocked || !secondaryListenersReady) return;
    const unsubs: Array<() => void> = [];
    const isParent = user.role === 'PARENT';
    if (!isParent) {
      unsubs.push(
        subscribeCollection<ArcadeScore>(
          'arcadeScores',
          [
            where('gameKey', 'in', [
              'word_lab',
              'math_sprint',
              'flashcards',
              'memory_match',
              'wizard_chess',
              'marble_checkers',
              'logic_circuits',
              'cipher_breaker',
              'orbital_slingshot',
            ]),
          ],
          setArcadeScores
        )
      );
      unsubs.push(subscribeArcadeProfile(user.uid, setArcadeProfile));
      unsubs.push(
        subscribeCollection<AIStudioCreation>(
          'aiStudioCreations',
          [where('ownerId', '==', user.uid)],
          setAiCreations
        )
      );
      unsubs.push(
        subscribeCollection<DriveNetworkSubscription>(
          'driveNetworkSubscriptions',
          [where('subscriberId', '==', user.uid)],
          setDriveNetworkSubscriptions
        )
      );
      unsubs.push(
        subscribeCollection<DriveSavedCopy>(
          'driveSavedCopies',
          [where('ownerId', '==', user.uid)],
          setDriveSavedCopies
        )
      );
    } else {
      unsubs.push(
        subscribeCollection<AIStudioCreation>(
          'aiStudioCreations',
          [where('ownerId', '==', user.uid)],
          setAiCreations
        )
      );
      unsubs.push(
        subscribeCollection<DriveSavedCopy>(
          'driveSavedCopies',
          [where('ownerId', '==', user.uid)],
          setDriveSavedCopies
        )
      );
    }
    return () => {
      unsubs.forEach((u) => u());
    };
  }, [gateBlocked, secondaryListenersReady, user.uid, user.role]);

  useEffect(() => {
    const unsubs: Array<() => void> = [];
    unsubs.push(subscribeCollection<School>('schools', [where('status', 'in', ['ACTIVE', 'PARTNER', 'ARCHIVED'])], setSchools));
    if (gateBlocked) {
      return () => {
        unsubs.forEach((u) => u());
      };
    }
    const isStaff =
      user.role === 'TEACHER' || user.role === 'ADMINISTRATOR' || user.role === 'MANAGER';
    const isParent = user.role === 'PARENT';
    const effectiveDomain = normalizeDomainFromEmail(user.orgDomain || user.email);

    const subscribeMergedCollection = <T extends { id: string }>(
      collectionName: string,
      querySets: QueryConstraint[][],
      onData: (items: T[]) => void
    ) => {
      const bucketMap = new Map<number, T[]>();
      const emitMerged = () => {
        const merged = new Map<string, T>();
        querySets.forEach((_, idx) => {
          (bucketMap.get(idx) || []).forEach((item) => {
            merged.set(item.id, item);
          });
        });
        onData(Array.from(merged.values()));
      };
      querySets.forEach((constraints, idx) => {
        const key = `${collectionName}#${idx}`;
        unsubs.push(
          onSnapshot(
            query(collection(db, collectionName), ...constraints),
            (snap) => {
              const mapped = snap.docs.map((d) => ({ ...(d.data() as T), id: d.id }));
              bucketMap.set(idx, mapped);
              recordListenerHealth({
                collection: key,
                status: 'LIVE',
                docCount: mapped.length,
                lastEventAt: new Date().toISOString(),
              });
              emitMerged();
            },
            (err) => {
              if (isFirestoreAssertionError(err)) {
                recoverFromFirestoreAssertion(err);
                return;
              }
              recordListenerHealth({
                collection: key,
                status: err.message.toLowerCase().includes('offline') ? 'OFFLINE' : 'ERROR',
                docCount: 0,
                lastEventAt: new Date().toISOString(),
                lastError: err.message,
              });
            }
          )
        );
      });
    };

    unsubs.push(
      subscribeCollection<PrivateNote>('privateNotes', [where('uid', '==', user.uid)], setPrivateNotes)
    );

    if (!isParent) {
      unsubs.push(
        subscribeCollection<StudentTodo>('studentTodos', [where('uid', '==', user.uid)], setStudentTodos)
      );
      setParentAiChats([]);
      setLinkedChildSummaries([]);
    } else {
      setStudentTodos([]);
      setArcadeScores([]);
      setArcadeProfile(null);
      setDriveNetworkSubscriptions([]);
      setWellbeingEntries([]);
      setWellbeingRequests([]);
      setClassMessages([]);
      setWorkflowRuns([]);
      setBorrowings([]);
      setLabReservations([]);
      setStudyPlans([]);
      setDriveFolders([]);
      setProjects([]);
      setDiscoverableNetworks([]);
      setOwnedNetworks([]);
      setClassLeaderboardEntries([]);
      setAttendanceSessions([]);
      setAttendanceSessionSecrets([]);
      setAssignments([]);
      unsubs.push(
        subscribeCollection<DriveResource>(
          'driveResources',
          [where('visibility', '==', 'SCHOOL')],
          setDriveResources
        )
      );
      unsubs.push(
        subscribeCollection<ParentAiChatMessage>(
          'parentAiChats',
          [where('ownerId', '==', user.uid)],
          setParentAiChats
        )
      );
      unsubs.push(
        subscribeCollection<ParentStaffMessage>(
          'parentStaffMessages',
          [where('parentId', '==', user.uid)],
          setParentStaffMessages
        )
      );
      if (user.parentEnrollmentId) {
        getDoc(doc(db, 'parentEnrollments', user.parentEnrollmentId))
          .then((snap) => {
            if (!snap.exists()) return;
            const pe = snap.data() as ParentEnrollment;
            setLinkedChildSummaries(pe.linkedStudentSummaries || []);
          })
          .catch(() => {});
      } else {
        setLinkedChildSummaries([]);
      }
    }

    unsubs.push(
      subscribeCollection<TimetableSlot>(
        'timetables',
        isStaff ? [] : [where('publishedToCalendar', 'in', [true, false])],
        setTimetables
      )
    );

    if (user.role === 'MANAGER') {
      unsubs.push(subscribeCollection<SchoolClass>('classes', [], setClasses));
      unsubs.push(subscribeCollection<Gradebook>('gradebooks', [], setGradebooks));
      unsubs.push(subscribeCollection<ClassLeaderboardEntry>('classLeaderboardEntries', [], setClassLeaderboardEntries));
    } else if (user.role === 'ADMINISTRATOR') {
      const adminScope = user.schoolId || '';
      unsubs.push(
        subscribeCollection<SchoolClass>('classes', [], (items) =>
          setClasses(items.filter((c) => !adminScope || !c.schoolId || c.schoolId === adminScope))
        )
      );
      unsubs.push(
        subscribeCollection<Gradebook>('gradebooks', [], (items) =>
          setGradebooks(items.filter((g) => !adminScope || !g.schoolId || g.schoolId === adminScope))
        )
      );
      unsubs.push(
        subscribeCollection<ClassLeaderboardEntry>('classLeaderboardEntries', [], (items) =>
          setClassLeaderboardEntries(items.filter((e) => !adminScope || !e.schoolId || e.schoolId === adminScope))
        )
      );
    } else if (isParent) {
      subscribeMergedCollection<SchoolClass>(
        'classes',
        [
          [where('allowedDomains', 'array-contains', effectiveDomain)],
          [where('visibilityScope', '==', 'PUBLIC')],
        ],
        (items) =>
          setClasses(
            user.schoolId ? items.filter((c) => !c.schoolId || c.schoolId === user.schoolId) : items
          )
      );
      if (user.schoolId) {
        unsubs.push(
          subscribeCollection<Gradebook>(
            'gradebooks',
            [where('schoolId', '==', user.schoolId)],
            setGradebooks
          )
        );
      } else {
        setGradebooks([]);
      }
    } else {
      const classQueries: QueryConstraint[][] = [
        [where('allowedDomains', 'array-contains', effectiveDomain)],
        [where('invitedStudentIds', 'array-contains', user.uid)],
        [where('visibilityScope', '==', 'PUBLIC')],
      ];
      if (user.role === 'TEACHER') {
        classQueries.push([where('teacherId', '==', user.uid)]);
      }
      subscribeMergedCollection<SchoolClass>('classes', classQueries, setClasses);

      const gradebookQueries: QueryConstraint[][] = [
        [where('allowedDomains', 'array-contains', effectiveDomain)],
        [where('invitedStudentIds', 'array-contains', user.uid)],
      ];
      if (user.role === 'TEACHER') {
        gradebookQueries.push([where('teacherId', '==', user.uid)]);
      }
      subscribeMergedCollection<Gradebook>('gradebooks', gradebookQueries, setGradebooks);

      if (user.role === 'TEACHER') {
        subscribeMergedCollection<ClassLeaderboardEntry>(
          'classLeaderboardEntries',
          [
            [where('updatedBy', '==', user.uid)],
            [where('allowedDomains', 'array-contains', effectiveDomain)],
          ],
          setClassLeaderboardEntries
        );
      } else {
        subscribeMergedCollection<ClassLeaderboardEntry>(
          'classLeaderboardEntries',
          [
            [where('studentId', '==', user.uid)],
            [where('allowedDomains', 'array-contains', effectiveDomain)],
            [where('invitedStudentIds', 'array-contains', user.uid)],
          ],
          setClassLeaderboardEntries
        );
      }
    }

    unsubs.push(subscribeCollection<Subject>('subjects', [where('code', '!=', '')], setSubjects));
    unsubs.push(subscribeCollection<AcademicYear>('academicYears', [where('isCurrent', 'in', [true, false])], setAcademicYears));
    unsubs.push(subscribeCollection<Term>('terms', [where('status', 'in', ['UPCOMING', 'ACTIVE', 'COMPLETED'])], setTerms));
    unsubs.push(subscribeCollection<SchoolEvent>('events', [where('category', 'in', ['Academics', 'Sports', 'Clubs', 'School Holiday', 'Urgent'])], setEvents));

    if (!isParent) {
      unsubs.push(subscribeCollection<LibraryBook>('books', [where('resourceType', 'in', ['PHYSICAL_BOOK', 'DIGITAL_TEXTBOOK', 'PDF_GUIDE'])], setBooks));
      unsubs.push(subscribeCollection<LabEquipment>('labEquipment', [where('category', 'in', ['Biology', 'Chemistry', 'Physics', 'Electronics'])], setLabEquipment));
      unsubs.push(subscribeCollection<Club>('clubs', [where('status', 'in', ['Recruiting', 'Active', 'Archived'])], setClubs));
      if (isStaff) {
        unsubs.push(subscribeCollection<AttendanceSession>('attendanceSessions', [where('status', 'in', ['OPEN', 'CLOSED'])], setAttendanceSessions));
        unsubs.push(subscribeCollection<AttendanceSessionSecret>('attendanceSessionSecrets', [], setAttendanceSessionSecrets));
      } else {
        subscribeMergedCollection<AttendanceSession>(
          'attendanceSessions',
          [
            [where('allowedDomains', 'array-contains', effectiveDomain)],
            [where('invitedStudentIds', 'array-contains', user.uid)],
          ],
          setAttendanceSessions
        );
        setAttendanceSessionSecrets([]);
      }
    } else {
      setBooks([]);
      setLabEquipment([]);
      setClubs([]);
      const linkedChildIds = (user.linkedStudentIds || []).filter(Boolean).slice(0, 10);
      unsubs.push(
        subscribeCollection<Announcement>(
          'announcements',
          [where('audience', 'in', ['everyone', 'students', 'class'])],
          setAnnouncements
        )
      );
      unsubs.push(
        subscribeCollection<Assessment>(
          'assessments',
          [where('published', '==', true)],
          setAssessments
        )
      );
      if (linkedChildIds.length > 0) {
        unsubs.push(
          subscribeCollection<GradeRecord>(
            'grades',
            [where('studentId', 'in', linkedChildIds)],
            setGrades
          )
        );
        unsubs.push(
          subscribeCollection<Submission>(
            'submissions',
            [where('studentId', 'in', linkedChildIds)],
            setSubmissions
          )
        );
        unsubs.push(
          subscribeCollection<AttendanceRecord>(
            'attendanceRecords',
            [where('studentId', 'in', linkedChildIds)],
            setAttendanceRecords
          )
        );
        unsubs.push(
          subscribeCollection<TranscriptRecord>(
            'transcriptRecords',
            [where('studentId', 'in', linkedChildIds)],
            setTranscriptRecords
          )
        );
        unsubs.push(
          subscribeCollection<Enrollment>(
            'enrollments',
            [where('studentId', 'in', linkedChildIds)],
            setEnrollments
          )
        );
        unsubs.push(
          subscribeCollection<GraderPromotion>(
            'gradersPromotions',
            [where('studentId', 'in', linkedChildIds)],
            setGradersPromotions
          )
        );
      } else {
        setGrades([]);
        setSubmissions([]);
        setAttendanceRecords([]);
        setTranscriptRecords([]);
        setEnrollments([]);
        setGradersPromotions([]);
      }
    }

    unsubs.push(
      subscribeCollection<CalendarNote>(
        'calendarNotes',
        [where('ownerId', '==', user.uid)],
        setCalendarNotes
      )
    );
    unsubs.push(
      subscribeCollection<CalendarReminder>(
        'calendarReminders',
        [where('ownerId', '==', user.uid)],
        setCalendarReminders
      )
    );
    unsubs.push(
      subscribeCollection<NotificationItem>(
        'notifications',
        [where('recipientId', '==', user.uid)],
        setNotifications
      )
    );

    if (user.role === 'STUDENT') {
      unsubs.push(
        subscribeCollection<Enrollment>(
          'enrollments',
          [where('studentId', '==', user.uid)],
          setEnrollments
        )
      );
      unsubs.push(
        subscribeCollection<Assignment>(
          'assignments',
          [where('published', '==', true)],
          setAssignments
        )
      );
      unsubs.push(
        subscribeCollection<Assessment>(
          'assessments',
          [where('published', '==', true)],
          setAssessments
        )
      );
      unsubs.push(
        subscribeCollection<Submission>(
          'submissions',
          [where('studentId', '==', user.uid)],
          setSubmissions
        )
      );
      unsubs.push(
        subscribeCollection<GradeRecord>(
          'grades',
          [where('studentId', '==', user.uid)],
          setGrades
        )
      );
      unsubs.push(
        subscribeCollection<GraderPromotion>(
          'gradersPromotions',
          [where('studentId', '==', user.uid)],
          setGradersPromotions
        )
      );
      unsubs.push(
        subscribeCollection<TranscriptRecord>(
          'transcriptRecords',
          [where('studentId', '==', user.uid)],
          setTranscriptRecords
        )
      );
      unsubs.push(
        subscribeCollection<AttendanceRecord>(
          'attendanceRecords',
          [where('studentId', '==', user.uid)],
          setAttendanceRecords
        )
      );
      unsubs.push(
        subscribeCollection<BorrowingRecord>(
          'borrowingRecords',
          [where('studentId', '==', user.uid)],
          setBorrowings
        )
      );
      unsubs.push(
        subscribeCollection<LabReservation>(
          'labReservations',
          [where('requesterId', '==', user.uid)],
          setLabReservations
        )
      );
      unsubs.push(
        subscribeCollection<StudyPlan>(
          'studyPlans',
          [where('studentId', '==', user.uid)],
          setStudyPlans
        )
      );
      unsubs.push(
        subscribeCollection<WellbeingEntry>(
          'wellbeingEntries',
          [where('studentId', '==', user.uid)],
          setWellbeingEntries
        )
      );
      unsubs.push(
        subscribeCollection<WellbeingRequest>(
          'wellbeingRequests',
          [where('studentId', '==', user.uid)],
          setWellbeingRequests
        )
      );
      unsubs.push(
        subscribeCollection<Announcement>(
          'announcements',
          [where('audience', 'in', ['everyone', 'students', 'class'])],
          setAnnouncements
        )
      );
      unsubs.push(
        subscribeCollection<InnovationProject>(
          'innovationProjects',
          [where('status', 'in', ['SUBMITTED', 'APPROVED', 'FEATURED'])],
          setProjects
        )
      );
      unsubs.push(
        subscribeCollection<DriveFolder>(
          'driveFolders',
          [where('visibility', 'in', ['CLASS', 'SCHOOL'])],
          setDriveFolders
        )
      );
      unsubs.push(
        subscribeCollection<DriveResource>(
          'driveResources',
          [where('visibility', 'in', ['CLASS', 'SCHOOL'])],
          setDriveResources
        )
      );
      unsubs.push(
        subscribeCollection<ClassChatMessage>(
          'classMessages',
          [where('channelId', '!=', 'staff_lounge')],
          setClassMessages
        )
      );
      unsubs.push(
        subscribeCollection<DriveNetwork>(
          'driveNetworks',
          [where('discoveryMode', '==', 'DISCOVERABLE')],
          setDiscoverableNetworks
        )
      );
      unsubs.push(
        subscribeCollection<DriveNetwork>(
          'driveNetworks',
          [where('ownerId', '==', user.uid)],
          setOwnedNetworks
        )
      );
      unsubs.push(
        onSnapshot(
          doc(db, 'driveNetworkLeads', user.uid),
          (snap) => {
            setIsApprovedNetworkLead(snap.exists());
            setDriveNetworkLeads(snap.exists() ? [{ ...(snap.data() as DriveNetworkLead), id: snap.id }] : []);
          },
          (err) => {
            if (isFirestoreAssertionError(err)) {
              recoverFromFirestoreAssertion(err);
              return;
            }
          }
        )
      );
      unsubs.push(
        subscribeCollection<WorkflowRun>(
          'workflowRuns',
          [where('actorId', '==', user.uid)],
          setWorkflowRuns
        )
      );
      setParentStaffMessages([]);
    }

    if (isStaff) {
      const scopeCampusId =
        user.role === 'TEACHER' || user.role === 'ADMINISTRATOR' ? user.schoolId || '' : '';
      const belongsToCampus = (item: { schoolId?: string; creatorId?: string; ownerId?: string }) => {
        if (!scopeCampusId) return true;
        if (item.schoolId) return item.schoolId === scopeCampusId;
        return item.creatorId === user.uid || item.ownerId === user.uid || true;
      };

      unsubs.push(
        subscribeCollection<UserProfile>('users', [], (items) => {
          const filtered = scopeCampusId
            ? items.filter((u) => !u.schoolId || u.schoolId === scopeCampusId || u.uid === user.uid)
            : items;
          setAllUsers(
            user.role === 'ADMINISTRATOR' || user.role === 'MANAGER'
              ? filtered
              : filtered.map((u) => ({ ...u, studentNumber: undefined }))
          );
        })
      );
      unsubs.push(
        subscribeCollection<Enrollment>('enrollments', [], (items) =>
          setEnrollments(items.filter((e) => !scopeCampusId || !e.schoolId || e.schoolId === scopeCampusId))
        )
      );
      unsubs.push(
        subscribeCollection<Assignment>('assignments', [], (items) =>
          setAssignments(items.filter(belongsToCampus))
        )
      );
      unsubs.push(
        subscribeCollection<Assessment>('assessments', [], (items) =>
          setAssessments(items.filter(belongsToCampus))
        )
      );
      unsubs.push(
        subscribeCollection<Submission>('submissions', [], (items) =>
          setSubmissions(items.filter((s) => !scopeCampusId || !s.schoolId || s.schoolId === scopeCampusId))
        )
      );
      if (user.role === 'ADMINISTRATOR' || user.role === 'MANAGER') {
        unsubs.push(
          subscribeCollection<GradeRecord>('grades', [], (items) =>
            setGrades(items.filter((g) => !scopeCampusId || !g.schoolId || g.schoolId === scopeCampusId))
          )
        );
      } else {
        subscribeMergedCollection<GradeRecord>(
          'grades',
          [
            [where('recordedBy', '==', user.uid)],
            [where('orgDomain', '==', effectiveDomain)],
          ],
          (items) =>
            setGrades(items.filter((g) => !scopeCampusId || !g.schoolId || g.schoolId === scopeCampusId))
        );
      }
      unsubs.push(
        subscribeCollection<GraderPromotion>('gradersPromotions', [], (items) =>
          setGradersPromotions(items.filter((p) => !scopeCampusId || !p.schoolId || p.schoolId === scopeCampusId))
        )
      );
      unsubs.push(
        subscribeCollection<TranscriptRecord>('transcriptRecords', [], (items) =>
          setTranscriptRecords(items.filter((t) => !scopeCampusId || !t.schoolId || t.schoolId === scopeCampusId))
        )
      );
      unsubs.push(
        subscribeCollection<AttendanceRecord>('attendanceRecords', [], (items) =>
          setAttendanceRecords(items.filter((a) => !scopeCampusId || !a.schoolId || a.schoolId === scopeCampusId))
        )
      );
      unsubs.push(subscribeCollection<AttendanceAuditLog>('attendanceAuditLogs', [], setAttendanceAuditLogs));
      unsubs.push(subscribeCollection<BorrowingRecord>('borrowingRecords', [], setBorrowings));
      unsubs.push(subscribeCollection<LabReservation>('labReservations', [], setLabReservations));
      unsubs.push(subscribeCollection<Announcement>('announcements', [], setAnnouncements));
      unsubs.push(subscribeCollection<InnovationProject>('innovationProjects', [], setProjects));
      unsubs.push(
        subscribeCollection<DriveFolder>('driveFolders', [], (items) =>
          setDriveFolders(items.filter(belongsToCampus))
        )
      );
      unsubs.push(
        subscribeCollection<DriveResource>('driveResources', [], (items) =>
          setDriveResources(items.filter(belongsToCampus))
        )
      );
      unsubs.push(subscribeCollection<DriveNetwork>('driveNetworks', [], setDiscoverableNetworks));
      unsubs.push(subscribeCollection<DriveNetworkLead>('driveNetworkLeads', [], setDriveNetworkLeads));
      setOwnedNetworks([]);
      setIsApprovedNetworkLead(true);
      unsubs.push(subscribeCollection<ClassChatMessage>('classMessages', [], setClassMessages));
      unsubs.push(
        subscribeCollection<ParentStaffMessage>(
          'parentStaffMessages',
          (user.role === 'TEACHER' || user.role === 'ADMINISTRATOR') && user.schoolId
            ? [where('schoolId', '==', user.schoolId)]
            : [],
          setParentStaffMessages
        )
      );
      unsubs.push(subscribeCollection<WorkflowRun>('workflowRuns', [], setWorkflowRuns));
    }

    if (user.role === 'MANAGER') {
      setIsCounselor(true);
    } else if (user.role === 'ADMINISTRATOR') {
      setIsCounselor(true);
      setTrustedIts([]);
      setAuditLogs([]);
      setConnectionRequests([]);
      setPrivateCampusRequests([]);
      setRoleUpgradeRequests([]);
      setAiPrivileges([]);
      setSchoolSecrets([]);
    } else {
      setTrustedIts([]);
      setParentEnrollments([]);
    }
    let privCancelled = false;
    let counselorCancelled = false;
    let privUnsub: (() => void) | null = null;
    let counselorUnsub: (() => void) | null = null;

    if (user.role === 'TEACHER') {
      getDoc(doc(db, 'counselors', user.uid))
        .then((snap) => {
          if (counselorCancelled) return;
          if (snap.exists()) {
            setIsCounselor(true);
            counselorUnsub = subscribeCollection<WellbeingRequest>('wellbeingRequests', [], setWellbeingRequests);
          }
        })
        .catch(() => {});
    }

    if (user.email) {
      resolveEmailPrivilegeId(user.email)
        .then((privId) => {
          if (privCancelled || !privId) return;
          privUnsub = onSnapshot(
            doc(db, 'aiPrivileges', privId),
            (snap) => {
              setMyAiPrivilege(
                snap.exists() ? ({ id: snap.id, ...snap.data() } as AIPrivilegeRule) : null
              );
            },
            (err) => {
              if (isFirestoreAssertionError(err)) {
                recoverFromFirestoreAssertion(err);
                return;
              }
            }
          );
        })
        .catch(() => {});
    }

    getDoc(doc(db, 'userPrivate', user.uid))
      .then((snap) => {
        if (snap.exists()) {
          setPrivateProfile(snap.data() as UserPrivate);
        }
      })
      .catch(() => {});

    unsubs.push(
      onSnapshot(
        doc(db, 'systemSettings', 'governance'),
        (snap) => {
          setSystemGovernance(snap.exists() ? (snap.data() as SystemGovernanceSettings) : null);
          recordListenerHealth({
            collection: 'systemSettings/governance',
            status: 'LIVE',
            docCount: snap.exists() ? 1 : 0,
            lastEventAt: new Date().toISOString(),
          });
        },
        (err) => {
          if (isFirestoreAssertionError(err)) {
            recoverFromFirestoreAssertion(err);
            return;
          }
          recordListenerHealth({
            collection: 'systemSettings/governance',
            status: err.message.toLowerCase().includes('offline') ? 'OFFLINE' : 'ERROR',
            docCount: 0,
            lastEventAt: new Date().toISOString(),
            lastError: err.message,
          });
        }
      )
    );

    getUserSecuritySettings(user.uid)
      .then((sec) => setUserSecurity(sec))
      .catch(() => setUserSecurity(null));

    return () => {
      privCancelled = true;
      counselorCancelled = true;
      if (privUnsub) privUnsub();
      if (counselorUnsub) counselorUnsub();
      unsubs.forEach((u) => u());
    };
  }, [
    user.uid,
    user.role,
    user.schoolId,
    user.orgDomain,
    user.email,
    user.parentEnrollmentId,
    gateBlocked,
  ]);

  // Tier 2A: Governance, Audit & Role-Request Listeners (deferred until idle / tab visit)
  useEffect(() => {
    if (gateBlocked || !needGovernanceListeners) return;
    const unsubs: Array<() => void> = [];
    if (user.role === 'MANAGER') {
      unsubs.push(subscribeCollection<TrustedItMarker>('trustedIts', [], setTrustedIts));
      unsubs.push(subscribeCollection<WellbeingRequest>('wellbeingRequests', [], setWellbeingRequests));
      unsubs.push(subscribeCollection<AuditLogEntry>('auditLogs', [], setAuditLogs));
      unsubs.push(subscribeCollection<CounselorMarker>('counselors', [], setCounselors));
      unsubs.push(subscribeCollection<SchoolConnectionRequest>('schoolConnectionRequests', [], setConnectionRequests));
      unsubs.push(subscribeCollection<PrivateCampusJoinRequest>('privateCampusJoinRequests', [], setPrivateCampusRequests));
      unsubs.push(subscribeCollection<RoleUpgradeRequest>('roleUpgradeRequests', [], setRoleUpgradeRequests));
      unsubs.push(subscribeCollection<AIPrivilegeRule>('aiPrivileges', [], setAiPrivileges));
      unsubs.push(subscribeCollection<SchoolSecret>('schoolSecrets', [], setSchoolSecrets));
      unsubs.push(subscribeCollection<ParentEnrollment>('parentEnrollments', [], setParentEnrollments));
      unsubs.push(subscribeCollection<ModerationLogEntry>('moderationLogs', [], setModerationLogs));
    } else if (user.role === 'ADMINISTRATOR') {
      const adminScope = user.schoolId || '';
      unsubs.push(subscribeCollection<WellbeingRequest>('wellbeingRequests', [], setWellbeingRequests));
      unsubs.push(subscribeCollection<CounselorMarker>('counselors', [], setCounselors));
      unsubs.push(subscribeCollection<ModerationLogEntry>('moderationLogs', [], setModerationLogs));
      unsubs.push(
        subscribeCollection<ParentEnrollment>('parentEnrollments', [], (items) =>
          setParentEnrollments(items.filter((pe) => !adminScope || !pe.schoolId || pe.schoolId === adminScope))
        )
      );
    } else {
      unsubs.push(
        subscribeCollection<SchoolConnectionRequest>(
          'schoolConnectionRequests',
          [where('requesterUid', '==', user.uid)],
          setConnectionRequests
        )
      );
      unsubs.push(
        subscribeCollection<PrivateCampusJoinRequest>(
          'privateCampusJoinRequests',
          [where('applicantUid', '==', user.uid)],
          setPrivateCampusRequests
        )
      );
      unsubs.push(
        subscribeCollection<RoleUpgradeRequest>(
          'roleUpgradeRequests',
          [where('requesterUid', '==', user.uid)],
          setRoleUpgradeRequests
        )
      );
    }
    return () => {
      unsubs.forEach((u) => u());
    };
  }, [gateBlocked, needGovernanceListeners, user.uid, user.role, user.schoolId]);

  // Tier 2B: Business Hub, API Keys, Webhooks, ERP, Fees & Support Tickets (attach on tab visit, stay warm)
  useEffect(() => {
    if (gateBlocked || !needBusinessListeners) return;
    const unsubs: Array<() => void> = [];
    const isParent = user.role === 'PARENT';
    if (user.role === 'MANAGER') {
      unsubs.push(subscribeCollection<FeeInvoice>('feeInvoices', [], setFeeInvoices));
      unsubs.push(
        onSnapshot(
          doc(db, 'businessConfig', 'business_readiness'),
          (snap) => {
            setBusinessConfig(snap.exists() ? (snap.data() as BusinessSetupConfig) : null);
            recordListenerHealth({
              collection: 'businessConfig/business_readiness',
              status: 'LIVE',
              docCount: snap.exists() ? 1 : 0,
              lastEventAt: new Date().toISOString(),
            });
          },
          (err) => {
            if (isFirestoreAssertionError(err)) {
              recoverFromFirestoreAssertion(err);
              return;
            }
            recordListenerHealth({
              collection: 'businessConfig/business_readiness',
              status: err.message.toLowerCase().includes('offline') ? 'OFFLINE' : 'ERROR',
              docCount: 0,
              lastEventAt: new Date().toISOString(),
              lastError: err.message,
            });
          }
        )
      );
      unsubs.push(subscribeCollection<PartnerLicenseRecord>('partnerLicenses', [], setPartnerLicenses));
      unsubs.push(subscribeCollection<ExternalApiKeyRecord>('apiKeys', [], setApiKeys));
      unsubs.push(subscribeCollection<WebhookEndpointRecord>('webhookEndpoints', [], setWebhookEndpoints));
      unsubs.push(subscribeCollection<WebhookDeliveryRecord>('webhookDeliveries', [], setWebhookDeliveries));
      unsubs.push(subscribeCollection<ErpConnectorRecord>('erpConnectors', [], setErpConnectors));
      unsubs.push(subscribeCollection<ErpSyncJobRecord>('erpSyncJobs', [], setErpSyncJobs));
      unsubs.push(subscribeCollection<BusinessLedgerEntry>('businessLedgerEntries', [], setBusinessLedgerEntries));
      unsubs.push(subscribeCollection<SchoolPilotLead>('schoolPilotPipeline', [], setSchoolPilotPipeline));
      unsubs.push(subscribeCollection<MarketInterviewRecord>('marketTestInterviews', [], setMarketTestInterviews));
      unsubs.push(subscribeCollection<CampusSupportTicket>('campusSupportTickets', [], setCampusSupportTickets));
    } else if (user.role === 'ADMINISTRATOR') {
      const adminScope = user.schoolId || '';
      unsubs.push(
        subscribeCollection<FeeInvoice>('feeInvoices', [], (items) =>
          setFeeInvoices(items.filter((f) => !adminScope || !f.schoolId || f.schoolId === adminScope))
        )
      );
      unsubs.push(
        onSnapshot(
          doc(db, 'businessConfig', 'business_readiness'),
          (snap) => {
            setBusinessConfig(snap.exists() ? (snap.data() as BusinessSetupConfig) : null);
          },
          (err) => {
            if (isFirestoreAssertionError(err)) {
              recoverFromFirestoreAssertion(err);
              return;
            }
          }
        )
      );
      unsubs.push(
        subscribeCollection<PartnerLicenseRecord>('partnerLicenses', [], (items) =>
          setPartnerLicenses(items.filter((p) => !adminScope || !p.schoolId || p.schoolId === adminScope))
        )
      );
      unsubs.push(
        subscribeCollection<CampusSupportTicket>('campusSupportTickets', [], (items) =>
          setCampusSupportTickets(items.filter((t) => !adminScope || !t.schoolId || t.schoolId === adminScope))
        )
      );
      unsubs.push(
        subscribeCollection<SchoolPilotLead>('schoolPilotPipeline', [], (items) =>
          setSchoolPilotPipeline(items.filter((l) => !adminScope || l.schoolName === user.schoolName))
        )
      );
    } else if (user.role === 'TEACHER') {
      unsubs.push(
        subscribeCollection<CampusSupportTicket>(
          'campusSupportTickets',
          [where('requesterUid', '==', user.uid)],
          setCampusSupportTickets
        )
      );
    } else if (isParent && user.email) {
      unsubs.push(
        subscribeCollection<FeeInvoice>(
          'feeInvoices',
          [where('parentEmail', '==', user.email.trim().toLowerCase())],
          setFeeInvoices
        )
      );
    }
    return () => {
      unsubs.forEach((u) => u());
    };
  }, [gateBlocked, needBusinessListeners, user.uid, user.role, user.schoolId, user.schoolName, user.email]);

  // Periodically save lightweight offline IndexedDB snapshot while online
  useEffect(() => {
    if (gateBlocked) return;
    if (typeof navigator !== 'undefined' && !navigator.onLine) return;
    const totalCount =
      classes.length +
      assignments.length +
      timetables.length +
      announcements.length +
      studentTodos.length +
      privateNotes.length +
      feeInvoices.length;
    if (totalCount === 0) return;

    const timer = window.setTimeout(() => {
      void saveOfflineSnapshot({
        uid: user.uid,
        schoolId: user.schoolId || '',
        savedAt: new Date().toISOString(),
        classes: classes.slice(0, 60),
        assignments: assignments.slice(0, 80),
        timetables: timetables.slice(0, 120),
        announcements: announcements.slice(0, 50),
        studentTodos: studentTodos.slice(0, 100),
        privateNotes: privateNotes.slice(0, 80),
        feeInvoices: feeInvoices.slice(0, 80),
      });
    }, 1500);
    return () => window.clearTimeout(timer);
  }, [
    gateBlocked,
    user.uid,
    user.schoolId,
    classes,
    assignments,
    timetables,
    announcements,
    studentTodos,
    privateNotes,
    feeInvoices,
  ]);

  // Reset welcome dialog check whenever signed-in user changes
  useEffect(() => {
    try {
      setShowWelcomeModal(window.sessionStorage.getItem(`edupulse_welcomed_${user.uid}`) !== '1');
    } catch {
      setShowWelcomeModal(true);
    }
  }, [user.uid]);

  // Hydrate any enrolled classes or gradebooks for invited join-code students outside same domain
  useEffect(() => {
    if (!user || user.role !== 'STUDENT' || gateBlocked) return;
    const knownClassIds = new Set(classes.map((c) => c.id));
    const missingClassIds = enrollments
      .filter((e) => e.studentId === user.uid && e.status === 'ACTIVE' && e.classId && !knownClassIds.has(e.classId))
      .map((e) => e.classId);

    const knownGradebookIds = new Set(gradebooks.map((g) => g.id));
    const missingGradebookIds = Array.from(
      new Set(
        grades
          .filter((g) => g.studentId === user.uid && g.gradebookId && !knownGradebookIds.has(g.gradebookId))
          .map((g) => g.gradebookId as string)
      )
    );

    if (missingClassIds.length === 0 && missingGradebookIds.length === 0) return;

    let cancelled = false;
    if (missingClassIds.length > 0) {
      Promise.all(
        missingClassIds.map((cid) =>
          getDoc(doc(db, 'classes', cid))
            .then((snap) => (snap.exists() ? ({ ...(snap.data() as SchoolClass), id: snap.id }) : null))
            .catch(() => null)
        )
      ).then((loaded) => {
        if (cancelled) return;
        const valid = loaded.filter((c): c is SchoolClass => Boolean(c));
        if (valid.length > 0) {
          setClasses((prev) => {
            const map = new Map(prev.map((p) => [p.id, p]));
            valid.forEach((v) => map.set(v.id, v));
            return Array.from(map.values());
          });
        }
      });
    }

    if (missingGradebookIds.length > 0) {
      Promise.all(
        missingGradebookIds.map((gid) =>
          getDoc(doc(db, 'gradebooks', gid))
            .then((snap) => (snap.exists() ? ({ ...(snap.data() as Gradebook), id: snap.id }) : null))
            .catch(() => null)
        )
      ).then((loaded) => {
        if (cancelled) return;
        const valid = loaded.filter((g): g is Gradebook => Boolean(g));
        if (valid.length > 0) {
          setGradebooks((prev) => {
            const map = new Map(prev.map((p) => [p.id, p]));
            valid.forEach((v) => map.set(v.id, v));
            return Array.from(map.values());
          });
        }
      });
    }

    return () => {
      cancelled = true;
    };
  }, [user, gateBlocked, enrollments, classes, grades, gradebooks]);

  // Resolve any KEY_ONLY Hope Drive networks the user has subscribed to
  useEffect(() => {
    if (!user || driveNetworkSubscriptions.length === 0) {
      setSubscribedPrivateNetworks([]);
      return;
    }
    const knownIds = new Set([...discoverableNetworks, ...ownedNetworks].map((n) => n.id));
    const missingIds = driveNetworkSubscriptions
      .map((s) => s.networkId)
      .filter((id) => id && !knownIds.has(id));
    if (missingIds.length === 0) return;

    let cancelled = false;
    Promise.all(
      missingIds.map((nid) =>
        getDoc(doc(db, 'driveNetworks', nid))
          .then((snap) => (snap.exists() ? ({ ...(snap.data() as DriveNetwork), id: snap.id }) : null))
          .catch(() => null)
      )
    ).then((loaded) => {
      if (cancelled) return;
      const valid = loaded.filter((n): n is DriveNetwork => Boolean(n));
      if (valid.length > 0) {
        setSubscribedPrivateNetworks((prev) => {
          const map = new Map(prev.map((p) => [p.id, p]));
          valid.forEach((v) => map.set(v.id, v));
          return Array.from(map.values());
        });
      }
    });
    return () => {
      cancelled = true;
    };
  }, [user, driveNetworkSubscriptions, discoverableNetworks, ownedNetworks]);

  // Global Real-Time Calendar Notification Reminder Engine (active across all portal tabs)
  useEffect(() => {
    const evaluateDueReminders = async () => {
      const nowMs = Date.now();
      const nowIso = new Date(nowMs).toISOString();
      for (const rem of calendarReminders) {
        if (rem.status !== 'SCHEDULED' && rem.status !== 'SNOOZED') continue;
        if (firingReminderIdsRef.current.has(rem.id)) continue;
        const dueMs = new Date(rem.triggerAtIso).getTime();
        if (!Number.isFinite(dueMs) || dueMs > nowMs) continue;

        firingReminderIdsRef.current.add(rem.id);
        try {
          const ringtone: BellRingtoneId = rem.ringtone || notifPrefs.ringtone || 'brass_school_bell';
          const volumePct = typeof rem.volumePct === 'number' ? rem.volumePct : notifPrefs.volumePct || 140;
          const repeatUntilDismissed =
            rem.repeatUntilDismissed ?? notifPrefs.repeatUntilDismissed ?? true;

          if (rem.soundEnabled !== false) {
            startRepeatingBellAlarm({ ringtone, volumePct, repeatUntilDismissed });
            setActiveRingingReminder({
              id: rem.id,
              title: rem.title,
              targetDate: rem.targetDate,
              notes: rem.notes,
              ringtone,
              volumePct,
            });
          } else {
            triggerMobileBellVibration(false);
          }
          notify(`Reminder: ${rem.title}`, 'info');

          if (
            rem.channelBrowser &&
            typeof Notification !== 'undefined' &&
            Notification.permission === 'granted'
          ) {
            try {
              new Notification(`EduPulse Bell Reminder · ${rem.title}`, {
                body: rem.notes || `Scheduled for ${rem.targetDate}`,
                icon: '/edupulse-logo.png',
                requireInteraction: repeatUntilDismissed,
              });
            } catch {
              // Ignore restricted notification contexts
            }
          }

          if (rem.channelInApp) {
            await createRecord('notifications', {
              recipientId: user.uid,
              type: 'CALENDAR',
              title: `Calendar Reminder: ${rem.title}`.slice(0, 140),
              body: (rem.notes || `Scheduled for ${rem.targetDate}`).slice(0, 500),
              read: false,
              linkTab: 'calendar',
            }).catch(() => {});
          }

          if (rem.recurrence === 'DAILY' || rem.recurrence === 'WEEKLY') {
            const stepMs = (rem.recurrence === 'DAILY' ? 1 : 7) * 86400_000;
            let nextMs = dueMs + stepMs;
            while (nextMs <= nowMs) {
              nextMs += stepMs;
            }
            const nextIso = new Date(nextMs).toISOString();
            await updateRecord('calendarReminders', rem.id, {
              status: 'SCHEDULED',
              triggerAtIso: nextIso,
              targetDate: nextIso.slice(0, 10),
              triggeredAt: nowIso,
            }).catch(() => {});
          } else {
            await updateRecord('calendarReminders', rem.id, {
              status: 'TRIGGERED',
              triggeredAt: nowIso,
            }).catch(() => {});
          }
        } finally {
          window.setTimeout(() => {
            firingReminderIdsRef.current.delete(rem.id);
          }, 5000);
        }
      }
    };

    void evaluateDueReminders();
    const timer = window.setInterval(() => {
      void evaluateDueReminders();
    }, 10_000);
    return () => window.clearInterval(timer);
  }, [calendarReminders, notifPrefs, user.uid]);

  const urgentAnnouncement = useMemo(
    () => announcements.find((a) => a.priority === 'Urgent'),
    [announcements]
  );

  const unreadNotifs = useMemo(
    () => notifications.filter((n) => !n.read).length,
    [notifications]
  );

  // Global Search Results (Permission-scoped in memory from live role-filtered collections)
  const searchResults = useMemo(() => {
    const q = searchQuery.trim().toLowerCase();
    if (q.length < 2) return [];
    const results: Array<{ label: string; category: string; tab: PortalTab }> = [];

    if (user.role !== 'PARENT') {
      classes
        .filter((c) => c.name.toLowerCase().includes(q))
        .slice(0, 3)
        .forEach((c) => results.push({ label: c.name, category: 'Class', tab: user.role === 'STUDENT' ? 'learning' : 'classes' }));

      assignments
        .filter((a) => a.title.toLowerCase().includes(q))
        .slice(0, 3)
        .forEach((a) => results.push({ label: a.title, category: 'Assignment', tab: 'assignments' }));

      books
        .filter((b) => b.title.toLowerCase().includes(q))
        .slice(0, 3)
        .forEach((b) => results.push({ label: b.title, category: 'Library', tab: 'library' }));

      clubs
        .filter((cl) => cl.name.toLowerCase().includes(q))
        .slice(0, 3)
        .forEach((cl) => results.push({ label: cl.name, category: 'Club', tab: 'innovation' }));

      assessments
        .filter((as) => as.title.toLowerCase().includes(q))
        .slice(0, 3)
        .forEach((as) =>
          results.push({
            label: as.title,
            category: 'Assessment',
            tab: user.role === 'STUDENT' ? 'assessments' : 'gradebook',
          })
        );

      driveResources
        .filter((dr) => dr.title.toLowerCase().includes(q))
        .slice(0, 3)
        .forEach((dr) => results.push({ label: dr.title, category: `Library · ${dr.fileType}`, tab: 'library' }));
    }

    events
      .filter((e) => e.title.toLowerCase().includes(q))
      .slice(0, 3)
      .forEach((e) => results.push({ label: e.title, category: 'Event', tab: 'calendar' }));

    return results.slice(0, 8);
  }, [searchQuery, classes, assignments, books, events, clubs, assessments, driveResources, user.role]);

  // Command Palette Search Items (Modules + Live Workspace Records)
  const commandItems = useMemo(() => {
    const baseModules: Array<{ label: string; category: string; tab: PortalTab }> = [
      ...navItems.map((n) => ({ label: n.label, category: 'Module', tab: n.id })),
      { label: 'My Profile & Workspace OAuth', category: 'Account', tab: 'profile' },
      { label: 'Accessibility & Display Settings', category: 'Preferences', tab: 'settings' },
      { label: 'Legal, Privacy & Support', category: 'Compliance', tab: 'legal' },
    ];
    const q = commandQuery.trim().toLowerCase();
    const recordMatches: Array<{ label: string; category: string; tab: PortalTab }> = [];
    if (q.length >= 1) {
      if (user.role !== 'PARENT') {
        classes
          .filter((c) => c.name.toLowerCase().includes(q))
          .slice(0, 4)
          .forEach((c) => recordMatches.push({ label: c.name, category: 'Class', tab: user.role === 'STUDENT' ? 'learning' : 'classes' }));
        assignments
          .filter((a) => a.title.toLowerCase().includes(q))
          .slice(0, 4)
          .forEach((a) => recordMatches.push({ label: a.title, category: 'Assignment', tab: 'assignments' }));
        assessments
          .filter((as) => as.title.toLowerCase().includes(q))
          .slice(0, 4)
          .forEach((as) => recordMatches.push({ label: as.title, category: 'Assessment', tab: user.role === 'STUDENT' ? 'assessments' : 'gradebook' }));
        driveResources
          .filter((dr) => dr.title.toLowerCase().includes(q))
          .slice(0, 4)
          .forEach((dr) => recordMatches.push({ label: dr.title, category: `Library · ${dr.fileType}`, tab: 'library' }));
        books
          .filter((b) => b.title.toLowerCase().includes(q))
          .slice(0, 3)
          .forEach((b) => recordMatches.push({ label: b.title, category: 'Library', tab: 'library' }));
      }
      events
        .filter((ev) => ev.title.toLowerCase().includes(q))
        .slice(0, 3)
        .forEach((ev) => recordMatches.push({ label: ev.title, category: 'Event', tab: 'calendar' }));
    }
    const filteredModules = q
      ? baseModules.filter(
          (m) => m.label.toLowerCase().includes(q) || m.category.toLowerCase().includes(q)
        )
      : baseModules;
    return [...filteredModules, ...recordMatches].slice(0, 12);
  }, [commandQuery, navItems, classes, assignments, assessments, driveResources, books, events, user.role]);

  const isHomeAccount = isHomeAccountUser(user);
  const campusTinted = !isHomeAccount && Boolean(campusAccentPalette);

  // Global Keyboard Navigation: Cmd/Ctrl + K Command Palette & Escape closing
  useEffect(() => {
    const onKeyDown = (e: KeyboardEvent) => {
      if ((e.metaKey || e.ctrlKey) && e.key.toLowerCase() === 'k') {
        e.preventDefault();
        setShowCommandPalette((open) => !open);
        setCommandQuery('');
        setCommandIdx(0);
      } else if (e.key === 'Escape') {
        if (showCommandPalette) {
          setShowCommandPalette(false);
        } else if (showNotifications) {
          setShowNotifications(false);
        } else if (mobileMenuOpen) {
          setMobileMenuOpen(false);
        }
      }
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [showCommandPalette, showNotifications, mobileMenuOpen]);

  // Teacher Three-Pane Inspector Derived Data
  const activeTeacherClass = useMemo(
    () => classes.find((c) => c.id === selectedTeacherClassId) || null,
    [classes, selectedTeacherClassId]
  );

  const inspectorRoster = useMemo(() => {
    const relevantEnrollments = selectedTeacherClassId
      ? enrollments.filter((e) => e.classId === selectedTeacherClassId)
      : enrollments;
    const seen = new Set<string>();
    return relevantEnrollments
      .filter((e) => {
        if (seen.has(e.studentId)) return false;
        seen.add(e.studentId);
        return true;
      })
      .slice(0, 8);
  }, [enrollments, selectedTeacherClassId]);

  const inspectorPendingSubmissions = useMemo(
    () =>
      submissions.filter(
        (s) =>
          s.status !== 'GRADED' &&
          (!selectedTeacherClassId || s.classId === selectedTeacherClassId)
      ),
    [submissions, selectedTeacherClassId]
  );

  const inspectorSharedFiles = useMemo(() => {
    const matched = selectedTeacherClassId
      ? driveResources.filter((r) => r.classId === selectedTeacherClassId || r.visibility === 'SCHOOL')
      : driveResources;
    return matched.slice(0, 6);
  }, [driveResources, selectedTeacherClassId]);

  const filteredRailClasses = useMemo(() => {
    const q = railFilter.trim().toLowerCase();
    if (!q) return classes;
    return classes.filter(
      (c) =>
        c.name.toLowerCase().includes(q) ||
        (c.subjectName || '').toLowerCase().includes(q) ||
        c.gradeLevel.toLowerCase().includes(q)
    );
  }, [classes, railFilter]);

  const activeNavLabel =
    navItems.find((n) => n.id === activeTab)?.label ||
    (activeTab === 'home_hub'
      ? 'Home Hub'
      : activeTab === 'parent_attendance'
      ? 'Child Attendance'
      : activeTab === 'parent_grades'
      ? 'Grades & Gradebook'
      : activeTab === 'parent_ai'
      ? 'Private & Inspiring AI'
      : activeTab === 'inspiration_ai' && user.role === 'PARENT'
      ? 'Inspiration AI'
      : activeTab === 'fees'
      ? 'Tuition & Fees'
      : activeTab === 'business_hub'
      ? 'Business Integration Hub'
      : activeTab === 'integrated_schools'
      ? 'Integrated Schools Hub'
      : activeTab === 'terminal'
      ? 'Manager Terminal'
      : activeTab === 'cloud_sync'
      ? 'Cloud Sync Hub'
      : activeTab === 'release_updates'
      ? 'Release Updates Console'
      : activeTab === 'subscription'
      ? 'My School Subscription & Support'
      : activeTab === 'parent_notes'
      ? 'Private Notes'
      : activeTab === 'parent_workspace'
      ? 'Google Workspace'
      : activeTab === 'timetable'
      ? 'Weekly Timetable'
      : activeTab === 'todos'
      ? 'To-Do List'
      : activeTab === 'profile'
      ? 'My Profile'
      : activeTab === 'settings'
      ? 'Accessibility & Settings'
      : activeTab === 'legal'
      ? 'Legal & Support'
      : 'EduPulse');

  const handleSavePrivateProfile = async (e: React.FormEvent) => {
    e.preventDefault();
    setSavingPrivate(true);
    try {
      await setDoc(doc(db, 'userPrivate', user.uid), {
        uid: user.uid,
        email: user.email,
        phone: privateProfile.phone || '',
        guardianName: privateProfile.guardianName || '',
        guardianPhone: privateProfile.guardianPhone || '',
        address: privateProfile.address || '',
        emergencyNotes: privateProfile.emergencyNotes || '',
        updatedAt: serverTimestamp(),
      });
      notify('Private contact profile saved securely.', 'success');
    } catch (err: unknown) {
      notify(err instanceof Error ? err.message : 'Unable to save private profile.', 'error');
    } finally {
      setSavingPrivate(false);
    }
  };

  const [homeLogoPref, setHomeLogoPref] = useHomeLogoPreference(user.uid);

  const activeSchoolBrand = useMemo(
    () =>
      resolveSchoolLogo({
        schoolId: activeTeacherClass?.schoolId || user.schoolId,
        schoolName: activeTeacherClass?.schoolName || user.schoolName,
        schools,
      }),
    [activeTeacherClass, user.schoolId, user.schoolName, schools]
  );

  const whiteLabelBrand = useMemo(
    () =>
      resolveWhiteLabelBranding(
        effectivePermissions.matchedSchool,
        campusEntitlements.isSubscribedOrPilot
      ),
    [effectivePermissions.matchedSchool, campusEntitlements.isSubscribedOrPilot]
  );

  const activePortalTheme = user.role.toLowerCase();

  useEffect(() => {
    let cancelled = false;
    if (isHomeAccount) {
      setCampusAccentPalette(null);
      return;
    }
    const presetHex = whiteLabelBrand.enabled
      ? whiteLabelBrand.primaryHex
      : effectivePermissions.matchedSchool?.brandAccentColor;
    extractLogoAccentPalette(
      activeSchoolBrand.src,
      effectivePermissions.matchedSchool?.name || user.schoolName,
      presetHex
    )
      .then((pal) => {
        if (!cancelled) setCampusAccentPalette(pal);
      })
      .catch(() => {
        if (!cancelled) setCampusAccentPalette(null);
      });
    return () => {
      cancelled = true;
    };
  }, [
    isHomeAccount,
    activeSchoolBrand.src,
    effectivePermissions.matchedSchool?.name,
    effectivePermissions.matchedSchool?.brandAccentColor,
    whiteLabelBrand.enabled,
    whiteLabelBrand.primaryHex,
    user.schoolName,
  ]);

  if (gateBlocked) {
    return (
      <HomeAccountGateModal
        user={user}
        onSkipOptional={() => setOptionalGateDismissed(true)}
        onVerified={() => notify('School account linked! Campus resources unlocked.', 'success')}
        onSignOut={() => logoutSchoolSession()}
        notify={notify}
      />
    );
  }

  return (
    <div
      data-portal-theme={activePortalTheme}
      data-campus-tinted={campusTinted ? 'true' : 'false'}
      style={
        campusTinted && campusAccentPalette
          ? ({
              '--campus-accent': campusAccentPalette.accent,
              '--campus-accent-hover': campusAccentPalette.hover,
              '--campus-accent-soft': campusAccentPalette.soft,
              '--campus-accent-text': campusAccentPalette.text,
              '--campus-accent-border': campusAccentPalette.border,
            } as React.CSSProperties)
          : undefined
      }
      className={`flex min-h-screen bg-[#F8FAFC] text-slate-900 dark:bg-[#0B1220] dark:text-slate-100 ${
        reduceMotion ? 'calm' : ''
      } ${textScale === 'lg' ? 'text-[15px]' : textScale === 'sm' ? 'text-[13px]' : ''}`}
    >
      {/* Mobile Sidebar Backdrop */}
      {mobileMenuOpen && (
        <div
          className="fixed inset-0 z-40 bg-slate-950/50 lg:hidden"
          onClick={() => setMobileMenuOpen(false)}
        />
      )}

      {/* Workspace Outer Frame */}
      <div
        aria-hidden={sessionLocked ? 'true' : undefined}
        className={`flex min-w-0 flex-1 transition ${
          sessionLocked ? 'pointer-events-none select-none opacity-25 blur-md' : ''
        }`}
      >
        {/* Collapsible Vertical Left Sidebar */}
        <aside
          className={`fixed inset-y-0 left-0 z-50 flex flex-col border-r border-slate-200 bg-white transition-all duration-200 dark:border-slate-800 dark:bg-[#111B2E] lg:sticky lg:top-0 lg:h-screen ${
            sidebarCollapsed ? 'w-20' : 'w-64'
          } ${mobileMenuOpen ? 'translate-x-0' : '-translate-x-full lg:translate-x-0'}`}
        >
          {/* Brand Header */}
          <div className="flex items-center justify-between border-b border-slate-100 px-4 py-3.5 dark:border-slate-800">
            <button
              type="button"
              onClick={() => setActiveTab(user.role === 'PARENT' ? 'home_hub' : 'overview')}
              className="flex items-center gap-2.5 overflow-hidden text-left"
            >
              <span
                className={`flex shrink-0 items-center justify-center overflow-hidden rounded-xl border border-slate-200/90 bg-white shadow-xs dark:border-slate-700 ${
                  sidebarCollapsed ? 'h-10 w-10 p-1' : 'h-9 w-12 px-1.5 py-0.5'
                }`}
              >
                <BrandLogo
                  src={EDUPULSE_LOGO_SRC}
                  alt="EduPulse"
                  className="h-full w-full object-contain"
                />
              </span>
              {!sidebarCollapsed && (
                <div className="min-w-0">
                  <div className="truncate font-display text-sm font-bold text-slate-900 dark:text-white">
                    {isHomeAccount
                      ? isTeacherStudio
                        ? 'EduPulse Studio'
                        : 'EduPulse Home'
                      : whiteLabelBrand.enabled
                      ? whiteLabelBrand.title
                      : user.role === 'STUDENT'
                      ? effectivePermissions.matchedSchool?.name || user.schoolName || 'EduPulse'
                      : isTeacherStudio
                      ? 'EduPulse Studio'
                      : 'EduPulse'}
                  </div>
                  <div className={`truncate text-[11px] font-semibold ${palette.primaryText}`}>
                    {whiteLabelBrand.enabled && whiteLabelBrand.customPortalDomain
                      ? `${palette.label} · ${whiteLabelBrand.customPortalDomain}`
                      : palette.label}
                  </div>
                </div>
              )}
            </button>
            <div className="flex items-center gap-1">
              {isTeacherStudio && !sidebarCollapsed && (
                <button
                  type="button"
                  onClick={() => setActiveTab('gradebook')}
                  title="New Assessment"
                  className="rounded-lg border border-slate-200 bg-slate-50 p-1.5 text-slate-700 hover:bg-slate-100 dark:border-slate-700 dark:bg-slate-800 dark:text-slate-200 dark:hover:bg-slate-700"
                >
                  <Plus className="h-3.5 w-3.5" />
                </button>
              )}
              <button
                type="button"
                onClick={() => setSidebarCollapsed((c) => !c)}
                aria-label="Toggle sidebar"
                className="hidden rounded-lg p-1 text-slate-400 hover:bg-slate-100 dark:hover:bg-slate-800 lg:block"
              >
                {sidebarCollapsed ? <ChevronRight className="h-4 w-4" /> : <ChevronLeft className="h-4 w-4" />}
              </button>
            </div>
          </div>

          {/* Teacher Rail Search + Cohort Context List */}
          {isTeacherStudio && !sidebarCollapsed && (
            <div className="border-b border-slate-100 px-3 py-3 dark:border-slate-800">
              <div className="flex items-center gap-2 rounded-xl border border-slate-200 bg-slate-50 px-3 py-1.5 dark:border-slate-700 dark:bg-slate-950">
                <Search className="h-3.5 w-3.5 text-slate-400" />
                <input
                  value={railFilter}
                  onChange={(e) => setRailFilter(e.target.value)}
                  placeholder="Filter cohorts or channels..."
                  className="w-full bg-transparent text-xs text-slate-900 placeholder-slate-400 outline-none dark:text-slate-100"
                />
              </div>
              <div className="mt-3 flex items-center justify-between px-1 text-[10px] font-bold uppercase tracking-wider text-slate-500 dark:text-slate-400">
                <span>Active Cohorts</span>
                <span className="font-mono tabular-nums">{classes.length}</span>
              </div>
              <div className="mt-1.5 max-h-64 space-y-1.5 overflow-y-auto pr-1">
                <button
                  type="button"
                  onClick={() => setSelectedTeacherClassId('')}
                  className={`flex w-full items-start justify-between gap-2 rounded-xl px-2.5 py-2 text-left text-xs transition ${
                    selectedTeacherClassId === ''
                      ? 'bg-teal-50 text-teal-900 ring-1 ring-teal-300 dark:bg-teal-950/60 dark:text-teal-100 dark:ring-teal-700'
                      : 'text-slate-700 hover:bg-slate-100 dark:text-slate-300 dark:hover:bg-slate-800/70'
                  }`}
                >
                  <div className="flex min-w-0 flex-1 items-start gap-2.5">
                    <span className="flex min-h-7 min-w-10 max-w-16 shrink-0 items-center justify-center rounded-lg bg-teal-700 px-2 py-0.5 text-[10px] font-bold leading-tight text-white">
                      ALL
                    </span>
                    <div className="min-w-0 flex-1">
                      <div className="line-clamp-2 break-words font-semibold leading-snug">
                        All Campus Cohorts
                      </div>
                      <div className="mt-0.5 line-clamp-1 font-mono text-[10px] leading-tight text-slate-500 tabular-nums dark:text-slate-400">
                        {submissions.filter((s) => s.status !== 'GRADED').length} submissions waiting
                      </div>
                    </div>
                  </div>
                </button>

                {filteredRailClasses.map((cls, idx) => {
                  const active = selectedTeacherClassId === cls.id;
                  const classPending = submissions.filter(
                    (s) => s.classId === cls.id && s.status !== 'GRADED'
                  ).length;
                  const classStudents = enrollments.filter((e) => e.classId === cls.id).length;
                  const badgeTones = [
                    'bg-teal-700',
                    'bg-blue-700',
                    'bg-emerald-700',
                    'bg-amber-700',
                  ];
                  return (
                    <button
                      key={cls.id}
                      type="button"
                      onClick={() => setSelectedTeacherClassId(cls.id)}
                      className={`flex w-full items-start justify-between gap-2 rounded-xl px-2.5 py-2 text-left text-xs transition ${
                        active
                          ? 'bg-teal-50 text-teal-900 ring-1 ring-teal-300 dark:bg-teal-950/60 dark:text-teal-100 dark:ring-teal-700'
                          : 'text-slate-700 hover:bg-slate-100 dark:text-slate-300 dark:hover:bg-slate-800/70'
                      }`}
                    >
                      <div className="flex min-w-0 flex-1 items-start gap-2.5">
                        <span
                          className={`flex min-h-7 min-w-10 max-w-16 shrink-0 items-center justify-center rounded-lg ${
                            badgeTones[idx % badgeTones.length]
                          } px-2 py-0.5 text-[10px] font-bold leading-tight text-white`}
                        >
                          {cls.gradeLevel || 'CLS'}
                        </span>
                        <div className="min-w-0 flex-1">
                          <div className="line-clamp-2 break-words font-semibold leading-snug">
                            {cls.name}
                          </div>
                          <div className="mt-0.5 line-clamp-1 font-mono text-[10px] leading-tight text-slate-500 tabular-nums dark:text-slate-400">
                            {classStudents} students · {cls.room || 'Campus'}
                          </div>
                        </div>
                      </div>
                      {classPending > 0 && (
                        <span className="ml-1 mt-0.5 flex h-5 min-w-5 shrink-0 items-center justify-center self-center rounded-md bg-rose-600 px-1.5 font-mono text-[10px] font-bold text-white tabular-nums">
                          {classPending}
                        </span>
                      )}
                    </button>
                  );
                })}
              </div>
            </div>
          )}

          {/* Navigation */}
          <nav className="flex-1 overflow-y-auto px-3 py-3" aria-label="Portal navigation">
            {navItems.map((item, idx) => {
              const active = activeTab === item.id;
              const prevGroup = idx > 0 ? navItems[idx - 1].group : undefined;
              const showGroupHeader = Boolean(item.group && item.group !== prevGroup);
              return (
                <React.Fragment key={item.id}>
                  {showGroupHeader && !sidebarCollapsed && (
                    <div
                      className={`px-2.5 pb-1 text-[10px] font-bold tracking-wider uppercase text-slate-400 dark:text-slate-500 ${
                        idx > 0 ? 'mt-3 border-t border-slate-100 pt-3 dark:border-slate-800/80' : 'pt-0.5'
                      }`}
                    >
                      {item.group}
                    </div>
                  )}
                  {showGroupHeader && sidebarCollapsed && idx > 0 && (
                    <div className="my-2 border-t border-slate-100 dark:border-slate-800/80" />
                  )}
                  <button
                    type="button"
                    onClick={() => {
                      setActiveTab(item.id);
                      setMobileMenuOpen(false);
                    }}
                    title={sidebarCollapsed ? item.label : undefined}
                    aria-current={active ? 'page' : undefined}
                    className={`mb-0.5 flex w-full items-center gap-3 rounded-xl px-3 py-2 text-left text-xs font-semibold transition ${
                      active
                        ? palette.activeNav
                        : 'text-slate-600 hover:bg-slate-100 hover:text-slate-900 dark:text-slate-300 dark:hover:bg-slate-800/70 dark:hover:text-white'
                    } ${sidebarCollapsed ? 'justify-center px-2' : ''}`}
                  >
                    <item.icon className="h-4 w-4 shrink-0" />
                    {!sidebarCollapsed && <span className="truncate whitespace-nowrap">{item.label}</span>}
                  </button>
                </React.Fragment>
              );
            })}
          </nav>

          {/* Bottom Utility Links */}
          <div className="space-y-1 border-t border-slate-100 px-3 py-3 dark:border-slate-800">
            {!sidebarCollapsed && (
              <button
                type="button"
                onClick={() => {
                  setActiveTab(user.role === 'PARENT' ? 'home_hub' : 'overview');
                  setMobileMenuOpen(false);
                }}
                className="group mb-2 flex w-full items-center gap-2.5 overflow-hidden rounded-xl border border-slate-200/80 bg-slate-50/70 p-2 text-left transition-colors hover:bg-slate-100 dark:border-slate-800 dark:bg-slate-900/60 dark:hover:bg-slate-800/80"
              >
                <PortalMemphisFigure
                  role={user.role}
                  className="h-12 w-16 shrink-0 rounded-lg border-0"
                />
                <div className="min-w-0 flex-1">
                  <div className="truncate text-[11px] font-semibold text-slate-900 dark:text-white">
                    {PORTAL_MEMPHIS_FIGURES[user.role].label}
                  </div>
                  <div className="truncate text-[10px] text-slate-500 dark:text-slate-400">
                    {PORTAL_MEMPHIS_FIGURES[user.role].tagline}
                  </div>
                </div>
              </button>
            )}
            <button
              type="button"
              onClick={() => {
                setActiveTab('profile');
                setMobileMenuOpen(false);
              }}
              className={`flex w-full items-center gap-3 rounded-xl px-3 py-2 text-xs font-medium ${
                activeTab === 'profile'
                  ? palette.activeNav
                  : 'text-slate-600 hover:bg-slate-100 dark:text-slate-300 dark:hover:bg-slate-800'
              }`}
            >
              <UserIcon className="h-4 w-4 shrink-0" />
              {!sidebarCollapsed && <span>My Profile</span>}
            </button>
            <button
              type="button"
              onClick={() => {
                setActiveTab('settings');
                setMobileMenuOpen(false);
              }}
              className={`flex w-full items-center gap-3 rounded-xl px-3 py-2 text-xs font-medium ${
                activeTab === 'settings'
                  ? palette.activeNav
                  : 'text-slate-600 hover:bg-slate-100 dark:text-slate-300 dark:hover:bg-slate-800'
              }`}
            >
              <Settings className="h-4 w-4 shrink-0" />
              {!sidebarCollapsed && <span>Settings & Accessibility</span>}
            </button>
            <button
              type="button"
              onClick={() => logoutSchoolSession()}
              className="flex w-full items-center gap-3 rounded-xl px-3 py-2 text-xs font-medium text-rose-600 hover:bg-rose-50 dark:text-rose-400 dark:hover:bg-rose-950/30"
            >
              <LogOut className="h-4 w-4 shrink-0" />
              {!sidebarCollapsed && <span>Sign Out</span>}
            </button>
            {!sidebarCollapsed && (
              <div className="px-3 pt-2 text-[10px] font-medium leading-snug text-slate-400 dark:text-slate-500">
                {!isHomeAccount && whiteLabelBrand.enabled && whiteLabelBrand.footerNote
                  ? whiteLabelBrand.footerNote
                  : EDUPULSE_MOTTO}
              </div>
            )}
          </div>
        </aside>

        {/* Main Content Wrapper */}
        <div className="flex min-w-0 flex-1 flex-col">
          {/* Top Bar (3 zones) */}
          <header className="safe-top sticky top-0 z-30 flex items-center justify-between gap-2.5 border-b border-slate-200 bg-white/90 px-3 py-2.5 backdrop-blur-md dark:border-slate-800 dark:bg-[#111B2E]/90 sm:gap-3 sm:px-6 sm:py-3">
            {/* Left: Mobile Trigger & Active Class/Breadcrumb */}
            <div className="flex min-w-0 flex-1 items-center gap-2.5 sm:gap-3 md:flex-initial">
              <button
                type="button"
                onClick={() => setMobileMenuOpen(true)}
                aria-label="Open menu"
                className="rounded-lg p-1.5 text-slate-500 hover:bg-slate-100 dark:text-slate-400 dark:hover:bg-slate-800 lg:hidden"
              >
                <Menu className="h-5 w-5" />
              </button>
              <div className="flex min-w-0 items-center gap-2.5">
                {!isHomeAccount && (
                  <BrandLogo
                    src={activeSchoolBrand.src}
                    alt={activeSchoolBrand.alt}
                    fallbackSrc={EDUPULSE_LOGO_SRC}
                    schoolName={activeSchoolBrand.schoolName}
                    schoolCode={effectivePermissions.matchedSchool?.code}
                    className="h-8 w-8 shrink-0 rounded-lg border border-slate-200 bg-white p-0.5 object-contain shadow-xs dark:border-slate-700"
                  />
                )}
                <div className="min-w-0">
                  <div className="flex items-center gap-2 truncate text-xs text-slate-500 dark:text-slate-400">
                    <span className="truncate">
                      {activeTeacherClass
                        ? activeTeacherClass.name
                        : !isHomeAccount && whiteLabelBrand.enabled
                        ? whiteLabelBrand.title
                        : user.schoolName ||
                          (user.role === 'MANAGER'
                            ? 'Manager Portal · Global Network'
                            : user.role === 'ADMINISTRATOR'
                            ? 'Campus Academic Administration'
                            : 'EduPulse Workspace')}
                    </span>
                    <span className="text-slate-300 dark:text-slate-600">/</span>
                    <span className="truncate font-semibold text-slate-900 dark:text-white">
                      {activeNavLabel}
                    </span>
                  </div>
                  {!isHomeAccount && (whiteLabelBrand.customPortalDomain || effectivePermissions.orgDomain) && (
                    <div className="truncate font-mono text-[10px] font-medium text-slate-500 dark:text-slate-400">
                      {whiteLabelBrand.enabled && whiteLabelBrand.customPortalDomain
                        ? `White-Label Portal · ${whiteLabelBrand.customPortalDomain}`
                        : `Verified Domain · ${effectivePermissions.orgDomain}`}
                    </div>
                  )}
                </div>
              </div>
            </div>

            {/* Center: Global Search + Quick Jump */}
            <div className="relative hidden min-w-0 max-w-sm flex-1 items-center gap-2 md:flex lg:max-w-md">
              <div className="flex min-w-0 flex-1 items-center gap-2 rounded-xl border border-slate-200 bg-slate-50/90 px-3 py-1.5 transition focus-within:border-blue-500 focus-within:bg-white focus-within:ring-2 focus-within:ring-blue-500/15 dark:border-slate-700 dark:bg-slate-950/80 dark:focus-within:border-blue-400 dark:focus-within:bg-slate-950">
                <Search className="h-3.5 w-3.5 shrink-0 text-slate-400" />
                <input
                  value={searchQuery}
                  onChange={(e) => setSearchQuery(e.target.value)}
                  placeholder="Search classes, assessments, library..."
                  className="w-full bg-transparent text-xs text-slate-900 placeholder-slate-400 outline-none dark:text-white"
                />
                {searchQuery && (
                  <button type="button" onClick={() => setSearchQuery('')} aria-label="Clear search">
                    <X className="h-3.5 w-3.5 text-slate-400" />
                  </button>
                )}
              </div>
              <button
                type="button"
                onClick={() => {
                  setCommandQuery('');
                  setCommandIdx(0);
                  setShowCommandPalette(true);
                }}
                title={`Open Command Palette (${shortcutLabel})`}
                className="inline-flex shrink-0 items-center gap-1.5 whitespace-nowrap rounded-xl border border-slate-200 bg-slate-50 px-2.5 py-1.5 font-mono text-[11px] font-semibold text-slate-600 hover:bg-slate-100 dark:border-slate-700 dark:bg-slate-950 dark:text-slate-300 dark:hover:bg-slate-800"
              >
                <Command className="h-3 w-3" />
                <span>{shortcutLabel}</span>
              </button>
              {searchResults.length > 0 && (
                <div className="absolute left-0 right-0 top-11 z-40 rounded-2xl border border-slate-200 bg-white p-2 shadow-xl dark:border-slate-800 dark:bg-slate-900">
                  {searchResults.map((r, i) => (
                    <button
                      key={i}
                      type="button"
                      onClick={() => {
                        setActiveTab(r.tab);
                        setSearchQuery('');
                      }}
                      className="flex w-full items-center justify-between rounded-xl px-3 py-2 text-left text-xs hover:bg-slate-100 dark:hover:bg-slate-800"
                    >
                      <span className="font-medium text-slate-900 dark:text-white">{r.label}</span>
                      <span className="text-[11px] text-slate-500 dark:text-slate-400">{r.category}</span>
                    </button>
                  ))}
                </div>
              )}
            </div>

            {/* Right: Actions & User Identity */}
            <div className="flex shrink-0 items-center gap-1.5 sm:gap-2">
              <PWAInstallButton compact />
              <span className="hidden whitespace-nowrap font-mono text-xs text-slate-500 tabular-nums dark:text-slate-400 xl:inline">
                {clockText}
              </span>

              <button
                type="button"
                onClick={() => setShowPrivatePad(true)}
                aria-label="Open Private Notes Pad"
                title="Private Notes Pad (Personal & Saved)"
                className="inline-flex shrink-0 items-center gap-1.5 whitespace-nowrap rounded-xl border border-amber-200 bg-amber-50/90 px-2.5 py-1.5 text-xs font-semibold text-amber-800 hover:bg-amber-100 dark:border-amber-900/60 dark:bg-amber-950/40 dark:text-amber-200 dark:hover:bg-amber-950/70"
              >
                <StickyNote className="h-3.5 w-3.5 shrink-0" />
                <span className="hidden sm:inline">Notes</span>
                {privateNotes.length > 0 && (
                  <span className="rounded bg-amber-200/80 px-1 font-mono text-[10px] font-bold text-amber-900 tabular-nums dark:bg-amber-900/60 dark:text-amber-100">
                    {privateNotes.length}
                  </span>
                )}
              </button>

              {isTeacherStudio && (
                <button
                  type="button"
                  onClick={() => setShowRightInspector((v) => !v)}
                  aria-label="Toggle right inspector"
                  title="Toggle Class Inspector & Shared Files"
                  className={`hidden shrink-0 rounded-xl border p-2 transition xl:inline-flex ${
                    showRightInspector
                      ? 'border-teal-300 bg-teal-50 text-teal-800 dark:border-teal-800 dark:bg-teal-950/50 dark:text-teal-300'
                      : 'border-slate-200 text-slate-600 hover:bg-slate-100 dark:border-slate-700 dark:text-slate-300 dark:hover:bg-slate-800'
                  }`}
                >
                  <PanelRight className="h-4 w-4" />
                </button>
              )}

              <button
                type="button"
                onClick={() => lockPortalScreen('manual')}
                aria-label="Lock Screen for Privacy"
                title="Lock screen & clear transient Workspace OAuth memory"
                className="inline-flex shrink-0 items-center gap-1.5 whitespace-nowrap rounded-xl border border-slate-200 bg-slate-50 px-2.5 py-2 text-xs font-semibold text-slate-700 hover:bg-slate-100 dark:border-slate-700 dark:bg-slate-800/80 dark:text-slate-200 dark:hover:bg-slate-800"
              >
                <Lock className="h-3.5 w-3.5 shrink-0" />
                <span className="hidden xl:inline">Lock</span>
              </button>

              <button
                type="button"
                onClick={onToggleDark}
                aria-label="Toggle dark mode"
                className="rounded-xl border border-slate-200 p-2 text-slate-600 hover:bg-slate-100 dark:border-slate-700 dark:text-slate-300 dark:hover:bg-slate-800"
              >
                {dark ? <Sun className="h-4 w-4" /> : <Moon className="h-4 w-4" />}
              </button>

              <div className="relative">
                <button
                  type="button"
                  onClick={() => setShowNotifications((s) => !s)}
                  aria-label="Notifications"
                  className="relative rounded-xl border border-slate-200 p-2 text-slate-600 hover:bg-slate-100 dark:border-slate-700 dark:text-slate-300 dark:hover:bg-slate-800"
                >
                  <Bell className="h-4 w-4" />
                  {unreadNotifs > 0 && (
                    <span className="absolute -right-1 -top-1 flex h-4 w-4 items-center justify-center rounded-full bg-rose-600 text-[10px] font-bold text-white tabular-nums">
                      {unreadNotifs}
                    </span>
                  )}
                </button>

                {showNotifications && (
                  <div className="absolute right-0 top-12 z-40 w-80 rounded-2xl border border-slate-200 bg-white p-4 shadow-xl dark:border-slate-800 dark:bg-slate-900">
                    <div className="flex items-center justify-between border-b border-slate-100 pb-2 dark:border-slate-800">
                      <span className="text-xs font-bold text-slate-900 dark:text-white">Notifications</span>
                      <button
                        type="button"
                        onClick={() => setShowNotifications(false)}
                        className="text-xs text-slate-500 hover:text-slate-800 dark:text-slate-400 dark:hover:text-white"
                      >
                        Close
                      </button>
                    </div>
                    <div className="mt-2 max-h-64 space-y-2 overflow-y-auto text-xs">
                      {notifications.length === 0 ? (
                        <p className="py-4 text-center text-slate-500 dark:text-slate-400">You are all caught up.</p>
                      ) : (
                        notifications.map((n) => (
                          <button
                            key={n.id}
                            type="button"
                            onClick={() => void updateRecord('notifications', n.id, { read: true }).catch(() => {})}
                            className={`block w-full rounded-xl border p-2.5 text-left ${
                              n.read
                                ? 'border-slate-200/70 opacity-60 dark:border-slate-800'
                                : 'border-blue-200 bg-blue-50/70 dark:border-blue-900/60 dark:bg-blue-950/30'
                            }`}
                          >
                            <div className="font-semibold text-slate-900 dark:text-white">{n.title}</div>
                            <div className="mt-0.5 text-[11px] text-slate-500 dark:text-slate-400">{n.body}</div>
                          </button>
                        ))
                      )}
                    </div>
                  </div>
                )}
              </div>

              <button
                type="button"
                onClick={() => setActiveTab('profile')}
                className="flex shrink-0 items-center gap-2 whitespace-nowrap rounded-xl border border-slate-200 bg-slate-50 px-2.5 py-1.5 text-left hover:bg-slate-100 dark:border-slate-700 dark:bg-slate-800/80 dark:hover:bg-slate-800"
              >
                {user.photoURL && !avatarFailed ? (
                  <img
                    src={user.photoURL}
                    alt={user.displayName}
                    referrerPolicy="no-referrer"
                    onError={() => setAvatarFailed(true)}
                    className="h-6 w-6 rounded-lg object-cover"
                  />
                ) : (
                  <div
                    className={`flex h-6 w-6 items-center justify-center rounded-lg text-[11px] font-bold text-white ${palette.primaryBg}`}
                  >
                    {user.displayName.slice(0, 1).toUpperCase()}
                  </div>
                )}
                <div className="hidden text-xs sm:block">
                  <div className="font-semibold leading-none text-slate-900 dark:text-white">
                    {user.displayName.split(' ')[0]}
                  </div>
                  <div className="mt-0.5 text-[10px] text-slate-500 dark:text-slate-400">
                    {palette.badgeText}
                  </div>
                </div>
              </button>
            </div>
          </header>

          {/* Active Ringing Calendar Bell Alarm Banner */}
          {activeRingingReminder && (
            <div
              role="alert"
              className="flex flex-wrap items-center justify-between gap-3 border-b border-amber-300 bg-amber-600 px-4 py-2.5 text-xs font-semibold text-white shadow-md sm:px-6"
            >
              <div className="flex items-center gap-2.5">
                <Bell className="h-4 w-4 shrink-0 animate-bounce motion-reduce:animate-none" />
                <span>
                  BELL ALARM ({activeRingingReminder.volumePct}%): {activeRingingReminder.title}
                  {activeRingingReminder.notes ? ` — ${activeRingingReminder.notes}` : ''}
                </span>
              </div>
              <div className="flex items-center gap-2">
                <button
                  type="button"
                  onClick={async () => {
                    stopRepeatingBellAlarm();
                    const snoozeIso = new Date(Date.now() + 5 * 60_000).toISOString();
                    await updateRecord('calendarReminders', activeRingingReminder.id, {
                      status: 'SNOOZED',
                      triggerAtIso: snoozeIso,
                      targetDate: snoozeIso.slice(0, 10),
                    }).catch(() => {});
                    setActiveRingingReminder(null);
                    notify('Snoozed bell reminder for 5 minutes.', 'info');
                  }}
                  className="rounded-lg bg-white/20 px-3 py-1 text-[11px] font-bold hover:bg-white/30"
                >
                  Snooze 5m
                </button>
                <button
                  type="button"
                  onClick={() => {
                    stopRepeatingBellAlarm();
                    setActiveRingingReminder(null);
                  }}
                  className="rounded-lg bg-slate-950/35 px-3 py-1 text-[11px] font-bold hover:bg-slate-950/55"
                >
                  Stop Bell
                </button>
              </div>
            </div>
          )}

          {/* Idle Inactivity Session Countdown Banner */}
          {idleCountdownSec !== null && (
            <div className="flex items-center justify-between gap-3 border-b border-amber-200 bg-amber-50 px-4 py-2 text-xs text-amber-900 dark:border-amber-900/50 dark:bg-amber-950/50 dark:text-amber-200 sm:px-6">
              <span>
                For your campus security, you will be signed out in{' '}
                <strong className="font-mono tabular-nums">{idleCountdownSec}s</strong> due to inactivity.
              </span>
              <button
                type="button"
                onClick={() => setIdleCountdownSec(null)}
                className="rounded-lg bg-amber-600 px-3 py-1 text-[11px] font-semibold text-white hover:bg-amber-700"
              >
                Stay Signed In
              </button>
            </div>
          )}

          {/* Urgent Notice Banner */}
          {showUrgentBanner && urgentAnnouncement && (
            <div className="flex items-center justify-between gap-3 border-b border-rose-200/40 bg-rose-600/90 px-4 py-2 text-xs font-medium text-white sm:px-6">
              <div className="flex items-center gap-2">
                <AlertTriangle className="h-4 w-4 shrink-0" />
                <span>
                  <strong>URGENT:</strong> {urgentAnnouncement.title} — {urgentAnnouncement.message.slice(0, 120)}
                </span>
              </div>
              <button
                type="button"
                onClick={() => setShowUrgentBanner(false)}
                className="rounded-md px-2 py-0.5 text-[11px] font-semibold hover:bg-white/15"
              >
                Dismiss
              </button>
            </div>
          )}

          {/* Optional Staff 2FA Enforcement Reminder */}
          {systemGovernance?.requireTwoFactorForStaff &&
            (user.role === 'TEACHER' || user.role === 'ADMINISTRATOR' || user.role === 'MANAGER') &&
            !userSecurity?.totpEnabled && (
              <div className="flex flex-wrap items-center justify-between gap-3 border-b border-indigo-200 bg-indigo-50 px-4 py-2 text-xs text-indigo-900 dark:border-indigo-900/50 dark:bg-indigo-950/50 dark:text-indigo-200 sm:px-6">
                <span>
                  Campus Security Policy recommends enabling Authenticator App 2FA for staff accounts.
                </span>
                <button
                  type="button"
                  onClick={() => setActiveTab('trust_center')}
                  className="rounded-lg bg-indigo-600 px-3 py-1 text-[11px] font-semibold text-white hover:bg-indigo-700"
                >
                  Set Up 2FA
                </button>
              </div>
            )}

          {/* Active Module Viewport */}
          <main className="mx-auto w-full max-w-7xl flex-1 p-4 pb-24 sm:p-6 lg:pb-8">
            <PortalRoleArtProvider role={user.role}>
            {/* My School Banner (Students & Home Hub) */}
            {(user.role === 'STUDENT' || user.homeAccountMode) && (
              <section
                aria-label="Assigned school workspace"
                className="mb-5 flex flex-wrap items-center justify-between gap-4 rounded-2xl border border-slate-200 bg-white px-4 py-3.5 shadow-2xs dark:border-slate-800 dark:bg-slate-900"
              >
                <div className="flex min-w-0 items-center gap-3.5">
                  <BrandLogo
                    src={activeSchoolBrand.src}
                    alt={activeSchoolBrand.alt}
                    schoolName={effectivePermissions.matchedSchool?.name || user.schoolName || 'EduPulse Campus'}
                    schoolCode={effectivePermissions.matchedSchool?.code}
                    className="h-11 w-11 shrink-0 rounded-xl border border-slate-200 bg-white p-1 object-contain dark:border-slate-700"
                  />
                  <div className="min-w-0">
                    <div className="flex flex-wrap items-center gap-2">
                      <span className="truncate font-display text-sm font-bold text-slate-900 dark:text-white">
                        {effectivePermissions.matchedSchool?.name ||
                          user.schoolName ||
                          'Verified School Workspace'}
                      </span>
                      <span className="inline-flex items-center gap-1 rounded-md bg-emerald-50 px-2 py-0.5 text-[10px] font-bold text-emerald-700 dark:bg-emerald-950/50 dark:text-emerald-300">
                        <Lock className="h-3 w-3" />
                        <span>
                          {studentDomainLocked
                            ? 'Campus Verified'
                            : user.schoolAccountVerified
                            ? 'School Linked'
                            : 'Active School'}
                        </span>
                      </span>
                    </div>
                    <div className="mt-0.5 flex flex-wrap items-center gap-2 text-[11px] text-slate-500 dark:text-slate-400">
                      <span className="font-mono text-slate-700 dark:text-slate-200">
                        {effectivePermissions.matchedSchool?.domain ||
                          effectivePermissions.orgDomain ||
                          user.linkedSchoolEmail?.split('@')[1] ||
                          'campus.edu'}
                      </span>
                      {effectivePermissions.matchedSchool?.city && (
                        <span>
                          · {effectivePermissions.matchedSchool.city}
                          {effectivePermissions.matchedSchool.country
                            ? `, ${effectivePermissions.matchedSchool.country}`
                            : ''}
                        </span>
                      )}
                    </div>
                  </div>
                </div>
                <div className="flex flex-wrap items-center gap-2">
                  <button
                    type="button"
                    onClick={() => setActiveTab('home_hub')}
                    className="inline-flex items-center gap-1.5 whitespace-nowrap shrink-0 rounded-xl border border-slate-200 bg-slate-50 px-3 py-1.5 text-[11px] font-semibold text-slate-700 hover:bg-slate-100 dark:border-slate-700 dark:bg-slate-800 dark:text-slate-200"
                  >
                    <Home className="h-3.5 w-3.5" />
                    <span>Home Hub</span>
                  </button>
                  <button
                    type="button"
                    onClick={() => setShowRoleRequestModal(true)}
                    className="inline-flex items-center gap-1.5 whitespace-nowrap shrink-0 rounded-xl border border-indigo-200 bg-indigo-50 px-3 py-1.5 text-[11px] font-semibold text-indigo-700 hover:bg-indigo-100 dark:border-indigo-900/50 dark:bg-indigo-950/40 dark:text-indigo-300"
                  >
                    <UserCheck className="h-3.5 w-3.5" />
                    <span>Request Role Access</span>
                  </button>
                  <button
                    type="button"
                    onClick={() => setShowReportModal(true)}
                    className="inline-flex items-center gap-1.5 whitespace-nowrap shrink-0 rounded-xl border border-slate-200 bg-slate-50 px-3 py-1.5 text-[11px] font-semibold text-slate-700 hover:bg-slate-100 dark:border-slate-700 dark:bg-slate-800 dark:text-slate-200"
                  >
                    <Printer className="h-3.5 w-3.5" />
                    <span>Report Card</span>
                  </button>
                  <button
                    type="button"
                    onClick={() => setActiveTab('trust_center')}
                    className="inline-flex items-center gap-1.5 whitespace-nowrap shrink-0 rounded-xl border border-blue-200 bg-blue-50 px-3 py-1.5 text-[11px] font-semibold text-blue-700 hover:bg-blue-100 dark:border-blue-900/50 dark:bg-blue-950/40 dark:text-blue-300"
                  >
                    <ShieldCheck className="h-3.5 w-3.5" />
                    <span>School Policies</span>
                  </button>
                </div>
              </section>
            )}

            {isTeacherStudio && activeTab === 'overview' && (
              <div className="mb-6 grid items-stretch gap-3 sm:grid-cols-2 xl:grid-cols-4">
                <button
                  type="button"
                  onClick={() => setActiveTab('gradebook')}
                  className="glass-card flex h-full flex-col justify-between gap-2.5 p-4 text-left transition hover:-translate-y-0.5 hover:border-blue-300 dark:hover:border-blue-700"
                >
                  <div className="flex items-center justify-between gap-2">
                    <span className="truncate text-xs font-semibold text-blue-700 dark:text-blue-400">
                      Assessment Studio
                    </span>
                    <span className="flex h-8 w-8 shrink-0 items-center justify-center rounded-lg bg-blue-50 text-blue-600 dark:bg-blue-950/60 dark:text-blue-400">
                      <Award className="h-4 w-4" />
                    </span>
                  </div>
                  <div>
                    <div className="font-display text-2xl font-bold leading-none tabular-nums text-slate-900 dark:text-white">
                      {assessments.length}
                    </div>
                    <div className="mt-1 text-xs text-slate-500 tabular-nums dark:text-slate-400">
                      {inspectorPendingSubmissions.length} pending grading
                    </div>
                  </div>
                </button>

                <button
                  type="button"
                  onClick={() => setActiveTab('library')}
                  className="glass-card flex h-full flex-col justify-between gap-2.5 p-4 text-left transition hover:-translate-y-0.5 hover:border-sky-300 dark:hover:border-sky-700"
                >
                  <div className="flex items-center justify-between gap-2">
                    <span className="truncate text-xs font-semibold text-sky-700 dark:text-sky-400">
                      Library &amp; Resources
                    </span>
                    <span className="flex h-8 w-8 shrink-0 items-center justify-center rounded-lg bg-sky-50 text-sky-600 dark:bg-sky-950/60 dark:text-sky-400">
                      <BookOpen className="h-4 w-4" />
                    </span>
                  </div>
                  <div>
                    <div className="font-display text-2xl font-bold leading-none tabular-nums text-slate-900 dark:text-white">
                      {books.length}
                    </div>
                    <div className="mt-1 text-xs text-slate-500 tabular-nums dark:text-slate-400">
                      {driveResources.length} course files stored
                    </div>
                  </div>
                </button>

                <button
                  type="button"
                  onClick={() => setActiveTab('class_chat')}
                  className="glass-card flex h-full flex-col justify-between gap-2.5 p-4 text-left transition hover:-translate-y-0.5 hover:border-teal-300 dark:hover:border-teal-700"
                >
                  <div className="flex items-center justify-between gap-2">
                    <span className="truncate text-xs font-semibold text-teal-700 dark:text-teal-400">
                      Live Class Chat
                    </span>
                    <span className="flex h-8 w-8 shrink-0 items-center justify-center rounded-lg bg-teal-50 text-teal-600 dark:bg-teal-950/60 dark:text-teal-400">
                      <MessageSquare className="h-4 w-4" />
                    </span>
                  </div>
                  <div>
                    <div className="font-display text-2xl font-bold leading-none tabular-nums text-slate-900 dark:text-white">
                      {classMessages.length}
                    </div>
                    <div className="mt-1 text-xs text-slate-500 tabular-nums dark:text-slate-400">
                      Channel messages synced
                    </div>
                  </div>
                </button>

                <button
                  type="button"
                  onClick={() => setActiveTab('attendance')}
                  className="glass-card flex h-full flex-col justify-between gap-2.5 p-4 text-left transition hover:-translate-y-0.5 hover:border-emerald-300 dark:hover:border-emerald-700"
                >
                  <div className="flex items-center justify-between gap-2">
                    <span className="truncate text-xs font-semibold text-emerald-700 dark:text-emerald-400">
                      SmartAttend QR
                    </span>
                    <span className="flex h-8 w-8 shrink-0 items-center justify-center rounded-lg bg-emerald-50 text-emerald-600 dark:bg-emerald-950/60 dark:text-emerald-400">
                      <QrCode className="h-4 w-4" />
                    </span>
                  </div>
                  <div>
                    <div className="font-display text-2xl font-bold leading-none tabular-nums text-slate-900 dark:text-white">
                      {attendanceSessions.filter((s) => s.status === 'OPEN').length}
                    </div>
                    <div className="mt-1 text-xs text-slate-500 tabular-nums dark:text-slate-400">
                      Open check-in sessions
                    </div>
                  </div>
                </button>
              </div>
            )}

            <ModuleErrorBoundary
              moduleName={activeNavLabel}
              onReset={() => setActiveTab(user.role === 'PARENT' ? 'home_hub' : 'overview')}
            >
            <React.Suspense fallback={<LazyModuleFallback label={`Loading ${activeNavLabel}...`} />}>
            {activeTab === 'overview' && (
              <div className="space-y-6">
                <OverviewDashboard
                  user={user}
                  palette={palette}
                  notify={notify}
                  askConfirm={setConfirmDialog}
                  schools={schools}
                  classes={classes}
                  assignments={assignments}
                  submissions={submissions}
                  assessments={assessments}
                  grades={grades}
                  attendanceRecords={attendanceRecords}
                  announcements={announcements}
                  events={events}
                  allUsers={allUsers}
                  businessConfig={businessConfig}
                  onNavigateTab={setActiveTab}
                />
                {user.role === 'MANAGER' && (
                  <ManagerSlaAndSandboxPanel
                    user={user}
                    palette={palette}
                    notify={notify}
                    schools={schools}
                    partnerLicenses={partnerLicenses}
                    apiKeys={apiKeys}
                    webhookEndpoints={webhookEndpoints}
                    webhookDeliveries={webhookDeliveries}
                    erpConnectors={erpConnectors}
                    erpSyncJobs={erpSyncJobs}
                    feeInvoices={feeInvoices}
                    supportTickets={campusSupportTickets}
                    onNavigateTab={setActiveTab}
                  />
                )}
              </div>
            )}

            {activeTab === 'cloud_sync' && user.role === 'MANAGER' && (
              <React.Suspense fallback={<LazyModuleFallback label="Loading Cloud Sync Hub..." />}>
                <CloudSyncHubView
                  user={user}
                  palette={palette}
                  notify={notify}
                  onNavigateTab={setActiveTab}
                  onOpenPrivateNotes={() => setShowPrivatePad(true)}
                />
              </React.Suspense>
            )}

            {activeTab === 'release_updates' && user.role === 'MANAGER' && (
              <React.Suspense fallback={<LazyModuleFallback label="Loading Release Updates Console..." />}>
                <ReleaseUpdatesManagerView
                  user={user}
                  notify={notify}
                  askConfirm={setConfirmDialog}
                  feedError={releaseFeedError}
                />
              </React.Suspense>
            )}

            {activeTab === 'integrated_schools' && user.role === 'MANAGER' && (
              <IntegratedSchoolsHubView
                user={user}
                palette={palette}
                notify={notify}
                askConfirm={setConfirmDialog}
                schools={schools}
                allUsers={allUsers}
                classes={classes}
                feeInvoices={feeInvoices}
                partnerLicenses={partnerLicenses}
                apiKeys={apiKeys}
                webhookEndpoints={webhookEndpoints}
                erpConnectors={erpConnectors}
                supportTickets={campusSupportTickets}
                pilotLeads={schoolPilotPipeline}
                schoolSecrets={schoolSecrets}
                onNavigateTab={setActiveTab}
              />
            )}

            {activeTab === 'terminal' && user.role === 'MANAGER' && (
              <React.Suspense fallback={<LazyModuleFallback label="Loading Manager Terminal..." />}>
                <ManagerTerminalView
                  user={user}
                  palette={palette}
                  notify={notify}
                  askConfirm={setConfirmDialog}
                  allUsers={allUsers}
                  trustedIts={trustedIts}
                  schools={schools}
                  auditLogs={auditLogs}
                  roleUpgradeRequests={roleUpgradeRequests}
                  supportTickets={campusSupportTickets}
                  pilotLeads={schoolPilotPipeline}
                  classes={classes}
                  feeInvoices={feeInvoices}
                  partnerLicenses={partnerLicenses}
                  apiKeys={apiKeys}
                  webhookEndpoints={webhookEndpoints}
                  erpConnectors={erpConnectors}
                  onNavigateTab={setActiveTab}
                />
              </React.Suspense>
            )}

            {activeTab === 'actions' && user.role !== 'ADMINISTRATOR' && (
              <MultiFunctionHubView
                user={user}
                palette={palette}
                notify={notify}
                askConfirm={setConfirmDialog}
                permissions={effectivePermissions}
                schools={schools}
                classes={classes}
                enrollments={enrollments}
                assignments={assignments}
                submissions={submissions}
                assessments={assessments}
                attendanceSessions={attendanceSessions}
                attendanceRecords={attendanceRecords}
                driveFolders={driveFolders}
                studyPlans={studyPlans}
                workflowRuns={workflowRuns}
                onNavigateTab={setActiveTab}
              />
            )}

            {(activeTab === 'learning' || activeTab === 'classes' || activeTab === 'students') && (
              <ClassesAndLearningView
                user={user}
                palette={palette}
                notify={notify}
                askConfirm={setConfirmDialog}
                classes={classes}
                subjects={subjects}
                enrollments={enrollments}
                assignments={assignments}
                assessments={assessments}
                submissions={submissions}
                grades={grades}
                gradebooks={gradebooks}
                leaderboardEntries={classLeaderboardEntries}
                allUsers={allUsers}
                schools={schools}
                driveResources={driveResources}
                onNavigateTab={setActiveTab}
              />
            )}

            {activeTab === 'assignments' && (
              <AssignmentsView
                user={user}
                palette={palette}
                notify={notify}
                askConfirm={setConfirmDialog}
                classes={classes}
                schools={schools}
                subjects={subjects}
                assignments={assignments}
                submissions={submissions}
                enrollments={enrollments}
                assessments={assessments}
                grades={grades}
                allUsers={allUsers}
              />
            )}

            {(activeTab === 'assessments' || activeTab === 'gradebook') && (
              <AssessmentStudioView
                user={user}
                palette={palette}
                notify={notify}
                askConfirm={setConfirmDialog}
                schools={schools}
                classes={classes}
                gradebooks={gradebooks}
                assessments={assessments}
                grades={grades}
                submissions={submissions}
                enrollments={enrollments}
                allUsers={allUsers}
                promotions={gradersPromotions}
                transcripts={transcriptRecords}
                onOpenReportModal={() => setShowReportModal(true)}
                selectedClassId={isTeacherStudio ? selectedTeacherClassId : ''}
                entitlements={
                  user.role === 'ADMINISTRATOR' || user.role === 'MANAGER' ? campusEntitlements : undefined
                }
                onRequestUpgrade={handleCampusUpgradeRequest}
                onOpenSubscription={
                  user.role === 'ADMINISTRATOR' ? () => setActiveTab('subscription') : undefined
                }
              />
            )}

            {activeTab === 'class_chat' && (
              <ClassChatView
                user={user}
                palette={palette}
                notify={notify}
                askConfirm={setConfirmDialog}
                classes={classes}
                messages={classMessages}
                resources={driveResources}
                selectedClassId={isTeacherStudio ? selectedTeacherClassId : ''}
                onSelectClassId={isTeacherStudio ? setSelectedTeacherClassId : undefined}
                allowCrossSchool={effectivePermissions.matchedSchool?.allowCrossSchoolSharing ?? true}
                lowBandwidthMode={offlineState.lowBandwidthMode}
              />
            )}

          {activeTab === 'home_hub' &&
            (user.role === 'PARENT' ? (
              <ParentHomeHubView
                user={user}
                userPrivate={privateProfile}
                palette={palette}
                notify={notify}
                askConfirm={setConfirmDialog}
                permissions={effectivePermissions}
                schools={schools}
                classes={classes}
                enrollments={enrollments}
                grades={grades}
                assessments={assessments}
                attendanceRecords={attendanceRecords}
                events={events}
                announcements={announcements}
                academicYears={academicYears}
                terms={terms}
                linkedStudentSummaries={linkedChildSummaries}
                onNavigateTab={setActiveTab}
              />
            ) : (
              <HomePortalView
                user={user}
                userPrivate={privateProfile}
                palette={palette}
                permissions={effectivePermissions}
                schools={schools}
                classes={classes}
                grades={grades}
                attendanceRecords={attendanceRecords}
                privateNotes={privateNotes}
                savedCopies={driveSavedCopies}
                calendarNotes={calendarNotes}
                studentTodos={studentTodos}
                transcriptRecords={transcriptRecords}
                events={events}
                announcements={announcements}
                onNavigateTab={setActiveTab}
                onOpenPrivatePad={() => setShowPrivatePad(true)}
                onOpenReportModal={() => setShowReportModal(true)}
                notify={notify}
              />
            ))}

          {activeTab === 'parent_attendance' && user.role === 'PARENT' && (
            <ParentAttendanceView
              user={user}
              palette={palette}
              notify={notify}
              askConfirm={setConfirmDialog}
              enrollments={enrollments}
              grades={grades}
              attendanceRecords={attendanceRecords}
              parentStaffMessages={parentStaffMessages}
              linkedStudentSummaries={linkedChildSummaries}
            />
          )}

          {activeTab === 'parent_grades' && user.role === 'PARENT' && (
            <ParentGradesView
              user={user}
              palette={palette}
              notify={notify}
              askConfirm={setConfirmDialog}
              classes={classes}
              enrollments={enrollments}
              gradebooks={gradebooks}
              grades={grades}
              submissions={submissions}
              attendanceRecords={attendanceRecords}
              promotions={gradersPromotions}
              transcripts={transcriptRecords}
              linkedStudentSummaries={linkedChildSummaries}
            />
          )}

          {activeTab === 'parent_ai' && user.role === 'PARENT' && (
            <ParentPrivateAiView
              user={user}
              palette={palette}
              notify={notify}
              askConfirm={setConfirmDialog}
              permissions={effectivePermissions}
              enrollments={enrollments}
              grades={grades}
              assessments={assessments}
              attendanceRecords={attendanceRecords}
              aiChats={parentAiChats}
              creations={aiCreations}
              linkedStudentSummaries={linkedChildSummaries}
            />
          )}

          {activeTab === 'parent_notes' && user.role === 'PARENT' && (
            <ParentPrivateNotesView
              user={user}
              palette={palette}
              notify={notify}
              askConfirm={setConfirmDialog}
              notes={privateNotes}
              onOpenFloatingPad={() => setShowPrivatePad(true)}
            />
          )}

          {activeTab === 'parent_workspace' && user.role === 'PARENT' && (
            <ParentGoogleWorkspaceHubView
              user={user}
              palette={palette}
              notify={notify}
              askConfirm={setConfirmDialog}
              permissions={effectivePermissions}
              driveResources={driveResources}
              savedCopies={driveSavedCopies}
            />
          )}

          {activeTab === 'timetable' && (
            <TimetableView
              user={user}
              palette={palette}
              schools={schools}
              classes={classes}
              timetables={timetables}
              notify={notify}
            />
          )}

          {activeTab === 'todos' && (
            <StudentTodoView
              user={user}
              palette={palette}
              todos={studentTodos}
              onOpenPrivatePad={() => setShowPrivatePad(true)}
              notify={notify}
            />
          )}

          {activeTab === 'global_schools' && user.role !== 'TEACHER' && user.role !== 'PARENT' && (
            <React.Suspense fallback={<LazyModuleFallback label="Loading Global Schools Map..." />}>
              <GlobalSchoolsView
                user={user}
                palette={palette}
                notify={notify}
                askConfirm={setConfirmDialog}
                schools={schools}
                permissions={effectivePermissions}
                connectionRequests={connectionRequests}
                privateCampusRequests={privateCampusRequests}
              />
            </React.Suspense>
          )}

          {activeTab === 'trust_center' && (
            <TrustCenterView
              user={user}
              palette={palette}
              notify={notify}
              askConfirm={setConfirmDialog}
              schools={schools}
              permissions={effectivePermissions}
              aiPrivilege={myAiPrivilege}
              onNavigateTab={setActiveTab}
              moderationLogs={moderationLogs}
              systemSettings={systemGovernance}
              onSecurityUpdated={setUserSecurity}
              onExportMyData={() => {
                const payload = {
                  exportedAt: new Date().toISOString(),
                  profile: user,
                  privateProfile,
                  enrollments,
                  grades,
                  attendanceRecords,
                  privateNotes,
                  feeInvoices,
                  aiCreations,
                };
                const blob = new Blob([JSON.stringify(payload, null, 2)], { type: 'application/json' });
                const url = URL.createObjectURL(blob);
                const anchor = document.createElement('a');
                anchor.href = url;
                anchor.download = `edupulse-gdpr-export-${user.uid.slice(0, 8)}.json`;
                document.body.appendChild(anchor);
                anchor.click();
                document.body.removeChild(anchor);
                URL.revokeObjectURL(url);
                notify('Personal GDPR data archive downloaded.', 'success');
              }}
            />
          )}

          {activeTab === 'fees' &&
            (user.role === 'PARENT' || user.role === 'ADMINISTRATOR' || user.role === 'MANAGER') && (
              <TuitionAndFeesView
                user={user}
                palette={palette}
                notify={notify}
                askConfirm={setConfirmDialog}
                invoices={feeInvoices}
                schools={schools}
                allUsers={allUsers}
                linkedChildren={linkedChildSummaries}
                isOffline={typeof navigator !== 'undefined' && !navigator.onLine}
                businessConfig={businessConfig}
                entitlements={
                  user.role === 'ADMINISTRATOR' || user.role === 'MANAGER' ? campusEntitlements : undefined
                }
                onRequestUpgrade={handleCampusUpgradeRequest}
                onOpenSubscription={
                  user.role === 'ADMINISTRATOR' ? () => setActiveTab('subscription') : undefined
                }
              />
            )}

          {activeTab === 'business_hub' && user.role === 'MANAGER' && (
            <div className="space-y-6">
              <React.Suspense fallback={<LazyModuleFallback label="Loading Business & API Hub..." />}>
                <BusinessIntegrationHubView
                  user={user}
                  palette={palette}
                  notify={notify}
                  askConfirm={setConfirmDialog}
                  schools={schools}
                  allUsers={allUsers}
                  classes={classes}
                  invoices={feeInvoices}
                  systemSettings={systemGovernance}
                  businessConfig={businessConfig}
                  partnerLicenses={partnerLicenses}
                  apiKeys={apiKeys}
                  webhookEndpoints={webhookEndpoints}
                  webhookDeliveries={webhookDeliveries}
                  erpConnectors={erpConnectors}
                  erpSyncJobs={erpSyncJobs}
                  entitlements={campusEntitlements}
                  onRequestUpgrade={handleCampusUpgradeRequest}
                  onOpenSubscription={() => setActiveTab('business_hub')}
                  ledgerEntries={businessLedgerEntries}
                  pilotLeads={schoolPilotPipeline}
                  marketInterviews={marketTestInterviews}
                  supportTickets={campusSupportTickets}
                  onNavigateTab={setActiveTab}
                />
              </React.Suspense>
              <ManagerSlaAndSandboxPanel
                user={user}
                palette={palette}
                notify={notify}
                schools={schools}
                partnerLicenses={partnerLicenses}
                apiKeys={apiKeys}
                webhookEndpoints={webhookEndpoints}
                webhookDeliveries={webhookDeliveries}
                erpConnectors={erpConnectors}
                erpSyncJobs={erpSyncJobs}
                feeInvoices={feeInvoices}
                supportTickets={campusSupportTickets}
                onNavigateTab={setActiveTab}
              />
            </div>
          )}

          {activeTab === 'subscription' && (user.role === 'ADMINISTRATOR' || user.role === 'MANAGER') && (
            <CampusSubscriptionSupportView
              currentUser={user}
              activeSchool={effectivePermissions.matchedSchool || schools.find((s) => s.id === user.schoolId) || null}
              entitlements={campusEntitlements}
              partnerLicenses={partnerLicenses}
              businessConfig={businessConfig}
              supportTickets={campusSupportTickets}
              onRequestUpgrade={handleCampusUpgradeRequest}
              onNavigateTab={setActiveTab}
              notify={notify}
            />
          )}

          {activeTab === 'ai_studio' &&
            (effectivePermissions.canUseAiStudio ? (
              <AIStudioView
                user={user}
                palette={palette}
                notify={notify}
                askConfirm={setConfirmDialog}
                creations={aiCreations}
                classes={classes}
                driveResources={driveResources}
                aiPrivilege={myAiPrivilege}
                permissions={effectivePermissions}
                entitlements={
                  user.role === 'ADMINISTRATOR' || user.role === 'MANAGER' ? campusEntitlements : undefined
                }
                onRequestUpgrade={handleCampusUpgradeRequest}
                onOpenSubscription={
                  user.role === 'ADMINISTRATOR' ? () => setActiveTab('subscription') : undefined
                }
              />
            ) : (
              <div className="rounded-2xl border border-amber-200 bg-amber-50 p-6 text-xs text-amber-900 dark:border-amber-900/50 dark:bg-amber-950/30 dark:text-amber-200">
                <div className="font-display text-base font-bold">
                  AI Studio Disabled by Partner School Policy
                </div>
                <p className="mt-1.5">
                  {effectivePermissions.policySummary}. Your matched school policy currently disables Gemini AI Studio generation.
                </p>
              </div>
            ))}

          {activeTab === 'inspiration_ai' && user.role === 'PARENT' && (
            <InspirationAiView
              user={user}
              palette={palette}
              notify={notify}
              creations={aiCreations}
            />
          )}

          {activeTab === 'studyflow' && (
            <StudyFlowAndWordLab
              user={user}
              palette={palette}
              notify={notify}
              askConfirm={setConfirmDialog}
              studyPlans={studyPlans}
              arcadeScores={arcadeScores}
              arcadeProfile={arcadeProfile}
              permissions={effectivePermissions}
            />
          )}

          {activeTab === 'library' && (
            <LibraryAndLabView
              user={user}
              palette={palette}
              notify={notify}
              askConfirm={setConfirmDialog}
              books={books}
              borrowings={borrowings}
              equipment={labEquipment}
              reservations={labReservations}
              classes={classes}
              driveResources={driveResources}
              savedCopies={driveSavedCopies}
              onOpenChat={() => setActiveTab('class_chat')}
            />
          )}

          {activeTab === 'attendance' && (
            <SmartAttendView
              user={user}
              palette={palette}
              notify={notify}
              askConfirm={setConfirmDialog}
              schools={schools}
              classes={classes}
              subjects={subjects}
              enrollments={enrollments}
              sessions={attendanceSessions}
              sessionSecrets={attendanceSessionSecrets}
              records={attendanceRecords}
              auditLogs={attendanceAuditLogs}
              allUsers={allUsers}
            />
          )}

          {activeTab === 'studentwell' && (
            <StudentWellView
              user={user}
              palette={palette}
              notify={notify}
              askConfirm={setConfirmDialog}
              entries={wellbeingEntries}
              requests={wellbeingRequests}
              isCounselor={isCounselor}
            />
          )}

          {activeTab === 'innovation' && (
            <InnovationHubView
              user={user}
              palette={palette}
              notify={notify}
              askConfirm={setConfirmDialog}
              clubs={clubs}
              projects={projects}
            />
          )}

          {activeTab === 'schoolconnect' &&
            (user.role === 'PARENT' ? (
              <ParentSchoolChatView
                user={user}
                palette={palette}
                notify={notify}
                askConfirm={setConfirmDialog}
                classes={classes}
                announcements={announcements}
                events={events}
                enrollments={enrollments}
                parentStaffMessages={parentStaffMessages}
                linkedStudentSummaries={linkedChildSummaries}
              />
            ) : (
              <NoticeBotAndComms
                user={user}
                palette={palette}
                notify={notify}
                askConfirm={setConfirmDialog}
                announcements={announcements}
                events={events}
                classes={classes}
                parentStaffMessages={parentStaffMessages}
                onOpenClassChat={() => setActiveTab('class_chat')}
              />
            ))}

          {activeTab === 'calendar' &&
            (user.role === 'PARENT' ? (
              <ParentCalendarAndTermPlanView
                user={user}
                palette={palette}
                notify={notify}
                askConfirm={setConfirmDialog}
                academicYears={academicYears}
                terms={terms}
                events={events}
                assessments={assessments}
                timetables={timetables}
                reminders={calendarReminders}
                enrollments={enrollments}
                linkedStudentSummaries={linkedChildSummaries}
              />
            ) : (
              <CalendarView
                user={user}
                palette={palette}
                notify={notify}
                askConfirm={setConfirmDialog}
                events={events}
                assignments={assignments}
                assessments={assessments}
                submissions={submissions}
                announcements={announcements}
                notes={calendarNotes}
                reminders={calendarReminders}
                timetables={timetables}
                onOpenTimetable={() => setActiveTab('timetable')}
              />
            ))}

          {((activeTab === 'academics' || activeTab === 'reports') ||
            ((activeTab === 'users' || activeTab === 'audit') && user.role === 'MANAGER')) && (
            <AdminGovernanceView
              user={user}
              palette={palette}
              notify={notify}
              askConfirm={setConfirmDialog}
              section={activeTab}
              allUsers={allUsers}
              trustedIts={trustedIts}
              counselors={counselors}
              schools={schools}
              academicYears={academicYears}
              terms={terms}
              subjects={subjects}
              classes={classes}
              assignments={assignments}
              submissions={submissions}
              attendanceRecords={attendanceRecords}
              books={books}
              projects={projects}
              auditLogs={auditLogs}
              connectionRequests={connectionRequests}
              privateCampusRequests={privateCampusRequests}
              roleUpgradeRequests={roleUpgradeRequests}
              schoolSecrets={schoolSecrets}
              aiPrivileges={aiPrivileges}
              parentEnrollments={parentEnrollments}
              entitlements={
                user.role === 'ADMINISTRATOR' || user.role === 'MANAGER' ? campusEntitlements : undefined
              }
              onRequestUpgrade={handleCampusUpgradeRequest}
              onOpenSubscription={
                user.role === 'ADMINISTRATOR' ? () => setActiveTab('subscription') : undefined
              }
            />
          )}

          {activeTab === 'profile' && (
            <div className="space-y-6">
              <TabHeroBanner
                scene="profile"
                portalRole={user.role}
                eyebrow={palette.label}
                title="Inter-School Identity & Campus Profile"
                subtitle={`${user.displayName} · ${user.email} · ${
                  user.schoolName ||
                  (user.role === 'MANAGER'
                    ? 'Manager Portal · Global Network'
                    : user.role === 'ADMINISTRATOR'
                    ? 'Campus Academic Administration'
                    : 'EduPulse Platform')
                } · ${EDUPULSE_MOTTO}`}
                leadingVisual={
                  user.photoURL && !avatarFailed ? (
                    <img
                      src={user.photoURL}
                      alt={user.displayName}
                      referrerPolicy="no-referrer"
                      onError={() => setAvatarFailed(true)}
                      className="h-12 w-12 shrink-0 rounded-2xl object-cover shadow-xs"
                    />
                  ) : (
                    <div
                      className={`flex h-12 w-12 shrink-0 items-center justify-center rounded-2xl text-base font-bold text-white ${palette.primaryBg}`}
                    >
                      {user.displayName.slice(0, 1).toUpperCase()}
                    </div>
                  )
                }
              />
              <div className="grid gap-6 lg:grid-cols-12">
                <div className="rounded-2xl border border-slate-200 bg-white p-6 lg:col-span-5 dark:border-slate-800 dark:bg-slate-900">
                  <div className="flex items-center gap-3">
                    <div>
                      <h2 className="font-display text-lg font-bold text-slate-900 dark:text-white">
                        Verified Account Credentials
                      </h2>
                      <div className="text-xs text-slate-500 dark:text-slate-400">{palette.label}</div>
                    </div>
                  </div>
                  <div className="mt-4 space-y-2 text-xs text-slate-600 dark:text-slate-300">
                  <div>
                    <strong>Name:</strong> {user.displayName}
                  </div>
                  <div>
                    <strong>Verified Email:</strong> <span className="font-mono">{user.email}</span>
                  </div>
                  <div>
                    <strong>Role:</strong> {user.role} · <strong>Status:</strong> {user.status}
                  </div>
                  <div>
                    <strong>Sign-In Provider:</strong>{' '}
                    {effectivePermissions.authProvider === 'microsoft.com' ? 'Microsoft Entra ID' : 'Google Account'}
                  </div>
                  {(user.role === 'ADMINISTRATOR' || user.role === 'MANAGER') && user.studentNumber && (
                    <div>
                      <strong>Staff ID:</strong> <span className="font-mono">{user.studentNumber}</span>
                    </div>
                  )}
                  <div className="pt-2">
                    <button
                      type="button"
                      onClick={async () => {
                        try {
                          await auth.currentUser?.reload();
                          const livePhoto = (
                            auth.currentUser?.photoURL ||
                            auth.currentUser?.providerData.find((p) => p.photoURL)?.photoURL ||
                            ''
                          ).slice(0, 500);
                          if (!livePhoto) {
                            notify(
                              'No profile picture returned by your Google or Microsoft account yet.',
                              'info'
                            );
                            return;
                          }
                          await updateRecord('users', user.uid, { photoURL: livePhoto });
                          setAvatarFailed(false);
                          notify('Real account profile picture synced cleanly.', 'success');
                        } catch (err: unknown) {
                          notify(
                            err instanceof Error
                              ? err.message
                              : 'Unable to sync account profile picture right now.',
                            'error'
                          );
                        }
                      }}
                      className="inline-flex items-center gap-1.5 rounded-xl border border-slate-200 bg-slate-50 px-3 py-1.5 text-[11px] font-semibold text-slate-700 hover:bg-slate-100 dark:border-slate-700 dark:bg-slate-800 dark:text-slate-200 dark:hover:bg-slate-700"
                    >
                      <RefreshCw className="h-3.5 w-3.5" />
                      <span>Sync Account Photo</span>
                    </button>
                  </div>
                </div>

                {/* Partner School Information Card */}
                <div className="mt-4 rounded-xl border border-slate-200/80 bg-slate-50/70 p-3.5 text-xs dark:border-slate-800 dark:bg-slate-950/60">
                  <div className="flex items-center gap-3">
                    <BrandLogo
                      src={activeSchoolBrand.src}
                      alt={activeSchoolBrand.alt}
                      schoolName={effectivePermissions.matchedSchool?.name || user.schoolName}
                      schoolCode={effectivePermissions.matchedSchool?.code}
                      className="h-11 w-11 shrink-0 rounded-xl border border-slate-200 bg-white p-1 object-contain dark:border-slate-700"
                    />
                    <div className="min-w-0 flex-1">
                      <div className="truncate font-bold text-slate-900 dark:text-white">
                        {effectivePermissions.matchedSchool?.name ||
                          user.schoolName ||
                          (user.role === 'MANAGER'
                            ? 'No Partner School Assigned · Manager Portal'
                            : user.role === 'ADMINISTRATOR'
                            ? 'Campus Domain Verification Pending'
                            : 'No Partner School Connected')}
                      </div>
                      <div className="truncate text-[11px] text-slate-500 dark:text-slate-400">
                        {effectivePermissions.matchedSchool?.city
                          ? `${effectivePermissions.matchedSchool.city}${
                              effectivePermissions.matchedSchool.country
                                ? `, ${effectivePermissions.matchedSchool.country}`
                                : ''
                            }`
                          : user.role === 'MANAGER'
                          ? 'Global platform governance without campus lock'
                          : user.role === 'ADMINISTRATOR'
                          ? 'Locked to your assigned school academic domain'
                          : 'Connect a partner campus anytime'}
                      </div>
                    </div>
                  </div>
                  <div className="mt-2.5 flex flex-wrap items-center justify-between gap-2 text-[11px]">
                    <span className="text-slate-600 dark:text-slate-300">
                      {effectivePermissions.matchedSchool
                        ? user.policyAcknowledgedSchoolId === effectivePermissions.matchedSchool.id
                          ? 'School policy acknowledged'
                          : 'Review & acknowledge school policy'
                        : user.role === 'MANAGER'
                        ? 'Manager Portal global scope active'
                        : adminDomainLocked
                        ? 'Campus-locked administrator scope'
                        : 'Personal workspace scope'}
                    </span>
                    <div className="flex items-center gap-3">
                      {user.role === 'MANAGER' &&
                        Boolean(
                          user.schoolId ||
                            user.schoolName ||
                            user.policyMatchedSchoolId ||
                            user.autoDetectedSchoolName
                        ) && (
                          <button
                            type="button"
                            disabled={unlinkingCampus}
                            onClick={async () => {
                              setUnlinkingCampus(true);
                              try {
                                await clearAdminPartnerSchoolAffiliation(user);
                                setSelectedSchoolId('');
                                notify('Unlinked Partner School from Manager profile.', 'success');
                              } catch (err: unknown) {
                                notify(
                                  err instanceof Error ? err.message : 'Unable to unlink campus.',
                                  'error'
                                );
                              } finally {
                                setUnlinkingCampus(false);
                              }
                            }}
                            className="font-semibold text-rose-600 hover:underline disabled:opacity-50 dark:text-rose-400"
                          >
                            {unlinkingCampus ? 'Unlinking...' : 'Unlink Partner School'}
                          </button>
                        )}
                      {user.role !== 'ADMINISTRATOR' &&
                        user.role !== 'TEACHER' &&
                        user.role !== 'PARENT' && (
                          <button
                            type="button"
                            onClick={() => setActiveTab('global_schools')}
                            className="font-semibold text-blue-600 hover:underline dark:text-blue-400"
                          >
                            Find / Connect School
                          </button>
                        )}
                    </div>
                  </div>
                </div>

                {user.role !== 'ADMINISTRATOR' && user.role !== 'MANAGER' && (
                  <div className="mt-4 rounded-xl border border-indigo-200/80 bg-indigo-50/60 p-3.5 text-xs dark:border-indigo-900/50 dark:bg-indigo-950/30">
                    <div className="flex flex-wrap items-center justify-between gap-2">
                      <div>
                        <div className="font-bold text-slate-900 dark:text-white">
                          Portal Role &amp; Upgrade Approval
                        </div>
                        <div className="mt-0.5 text-[11px] text-slate-600 dark:text-slate-300">
                          Current portal: <span className="font-mono font-semibold">{user.role}</span> · Approver:{' '}
                          <span className="font-mono font-semibold">{PRIMARY_ROLE_APPROVER_EMAIL}</span>
                        </div>
                      </div>
                      <button
                        type="button"
                        onClick={() => setShowRoleRequestModal(true)}
                        className={`inline-flex items-center gap-1.5 whitespace-nowrap shrink-0 rounded-xl px-3 py-1.5 text-[11px] font-semibold text-white ${palette.primaryBg}`}
                      >
                        <UserCheck className="h-3.5 w-3.5" />
                        <span>Request Role Access</span>
                      </button>
                    </div>
                    {roleUpgradeRequests.length > 0 && (
                      <div className="mt-2.5 space-y-1.5 border-t border-indigo-200/70 pt-2 dark:border-indigo-900/40">
                        {roleUpgradeRequests.slice(0, 3).map((rr) => (
                          <div
                            key={rr.id}
                            className="flex flex-wrap items-center justify-between gap-2 text-[11px]"
                          >
                            <span className="font-semibold text-slate-800 dark:text-slate-200">
                              Requested {rr.requestedRole}
                            </span>
                            <span
                              className={`font-mono font-bold ${
                                rr.status === 'APPROVED'
                                  ? 'text-emerald-600 dark:text-emerald-400'
                                  : rr.status === 'DECLINED'
                                  ? 'text-rose-600 dark:text-rose-400'
                                  : 'text-amber-600 dark:text-amber-400'
                              }`}
                            >
                              {rr.status}
                            </span>
                          </div>
                        ))}
                      </div>
                    )}
                  </div>
                )}

                {schools.length > 0 && (
                  <div className="mt-4 border-t border-slate-100 pt-4 dark:border-slate-800">
                    <div className="flex items-center gap-1.5 text-xs font-bold text-slate-900 dark:text-white">
                      <Building2 className="h-3.5 w-3.5 text-blue-600 dark:text-blue-400" />
                      <span>Partner School Affiliation</span>
                    </div>
                    {(user.role === 'STUDENT' && studentDomainLocked) || adminDomainLocked ? (
                      <div className="mt-2 flex items-center gap-2 rounded-xl border border-emerald-200 bg-emerald-50/70 px-3 py-2 text-[11px] font-medium text-emerald-800 dark:border-emerald-900/50 dark:bg-emerald-950/30 dark:text-emerald-200">
                        <Lock className="h-3.5 w-3.5 shrink-0" />
                        <span>
                          Locked to verified school domain ({effectivePermissions.matchedSchool?.name || effectivePermissions.orgDomain || user.schoolName}). Contact a Primary Administrator or Trusted IT in the Manager Portal to transfer campuses.
                        </span>
                      </div>
                    ) : user.role !== 'STUDENT' ? (
                      <div className="mt-2 flex flex-wrap gap-2 text-xs">
                        <select
                          value={selectedSchoolId}
                          onChange={(e) => setSelectedSchoolId(e.target.value)}
                          className="min-w-0 flex-1 rounded-xl border border-slate-200 px-3 py-1.5 dark:border-slate-700 dark:bg-slate-950"
                        >
                          <option value="">Select partner school...</option>
                          {schools
                            .filter(
                              (s) =>
                                s.status !== 'ARCHIVED' &&
                                (user.role === 'MANAGER' ||
                                  s.visibilityMode !== 'UNLISTED_INVITE_ONLY' ||
                                  user.schoolId === s.id ||
                                  user.policyMatchedSchoolId === s.id)
                            )
                            .map((s) => (
                              <option key={s.id} value={s.id}>
                                {s.name} ({s.code})
                              </option>
                            ))}
                        </select>
                        <button
                          type="button"
                          disabled={savingSchool || !selectedSchoolId}
                          onClick={async () => {
                            const target = schools.find((s) => s.id === selectedSchoolId);
                            if (!target) return;
                            setSavingSchool(true);
                            try {
                              await updateRecord('users', user.uid, {
                                schoolId: target.id,
                                schoolName: target.name,
                              });
                              notify(`Partner school updated to ${target.name}.`, 'success');
                            } catch (err: unknown) {
                              notify(err instanceof Error ? err.message : 'Unable to update school.', 'error');
                            } finally {
                              setSavingSchool(false);
                            }
                          }}
                          className={`rounded-xl px-3 py-1.5 font-semibold text-white disabled:opacity-50 ${palette.primaryBg}`}
                        >
                          {savingSchool ? 'Saving...' : 'Update School'}
                        </button>
                      </div>
                    ) : null}
                  </div>
                )}

                {isHomeAccount && (
                  <div className="mt-4 flex flex-wrap items-center justify-between gap-2 rounded-xl border border-slate-200 bg-slate-50 px-3 py-2.5 text-[11px] dark:border-slate-800 dark:bg-slate-950/60">
                    <div>
                      <div className="font-bold text-slate-900 dark:text-white">Home Account Display Logo</div>
                      <div className="text-[10px] text-slate-500 dark:text-slate-400">
                        Choose between your Profile Photo or the EduPulse Logo
                      </div>
                    </div>
                    <div className="flex items-center gap-1.5">
                      <button
                        type="button"
                        disabled={!user.photoURL}
                        onClick={() => setHomeLogoPref('profile')}
                        className={`rounded-lg px-2.5 py-1 font-semibold transition disabled:opacity-40 ${
                          homeLogoPref === 'profile' && user.photoURL
                            ? `${palette.primaryBg} text-white`
                            : 'border border-slate-200 bg-white text-slate-700 dark:border-slate-700 dark:bg-slate-900 dark:text-slate-200'
                        }`}
                      >
                        My Profile Logo
                      </button>
                      <button
                        type="button"
                        onClick={() => setHomeLogoPref('edupulse')}
                        className={`rounded-lg px-2.5 py-1 font-semibold transition ${
                          homeLogoPref === 'edupulse' || !user.photoURL
                            ? `${palette.primaryBg} text-white`
                            : 'border border-slate-200 bg-white text-slate-700 dark:border-slate-700 dark:bg-slate-900 dark:text-slate-200'
                        }`}
                      >
                        EduPulse Logo
                      </button>
                    </div>
                  </div>
                )}

                {/* Linked Sign-In Providers */}
                <div className="mt-5 border-t border-slate-100 pt-4 dark:border-slate-800">
                  <div className="text-xs font-bold text-slate-900 dark:text-white">
                    Linked Sign-In Methods
                  </div>
                  <div className="mt-2 flex flex-wrap gap-2 text-[11px]">
                    <span className="font-medium text-slate-600 dark:text-slate-300">
                      Active: {linkedProviderIds.length > 0 ? linkedProviderIds.join(' · ') : 'Verified Session'}
                    </span>
                  </div>
                  <div className="mt-2.5 flex flex-wrap gap-2">
                    {!linkedProviderIds.includes('google.com') && (
                      <button
                        type="button"
                        onClick={async () => {
                          try {
                            await linkSchoolProvider('google');
                            setLinkedProviderIds(
                              auth.currentUser?.providerData.map((p) => p.providerId) || []
                            );
                            notify('Google account linked to your campus profile.', 'success');
                          } catch (err: unknown) {
                            notify(err instanceof Error ? err.message : 'Google link failed.', 'error');
                          }
                        }}
                        className="rounded-xl border border-slate-200 px-3 py-1.5 text-[11px] font-semibold hover:bg-slate-50 dark:border-slate-700 dark:hover:bg-slate-800"
                      >
                        Link Google Account
                      </button>
                    )}
                    {!linkedProviderIds.includes('microsoft.com') && (
                      <button
                        type="button"
                        onClick={async () => {
                          try {
                            await linkSchoolProvider('microsoft');
                            setLinkedProviderIds(
                              auth.currentUser?.providerData.map((p) => p.providerId) || []
                            );
                            notify('Microsoft account linked to your campus profile.', 'success');
                          } catch (err: unknown) {
                            notify(err instanceof Error ? err.message : 'Microsoft link failed.', 'error');
                          }
                        }}
                        className="rounded-xl border border-slate-200 px-3 py-1.5 text-[11px] font-semibold hover:bg-slate-50 dark:border-slate-700 dark:hover:bg-slate-800"
                      >
                        Link Microsoft Account
                      </button>
                    )}
                  </div>
                </div>
                <div className="mt-5 border-t border-slate-100 pt-4 dark:border-slate-800">
                  <div className="flex items-center justify-between gap-2">
                    <div className="text-xs font-bold text-slate-900 dark:text-white">
                      Google Workspace Connections
                    </div>
                  </div>
                  <p className="mt-1 text-[11px] text-slate-500 dark:text-slate-400">
                    Sign-in uses identity only. Organization and verified accounts can sync all 11 Workspace apps during Testing &amp; Build mode with adaptive fallback, or connect individual apps below.
                  </p>
                  <div className="mt-3 grid gap-2 sm:grid-cols-2" data-sync-tick={workspaceSyncTick}>
                    {(
                      [
                        { key: 'picker_drive', label: 'Tier 1: Picker & Drive', tier: 1 },
                        { key: 'calendar', label: 'Tier 1: Google Calendar', tier: 1 },
                        { key: 'docs_forms', label: 'Tier 1: Docs & Forms', tier: 1 },
                        { key: 'sheets', label: 'Tier 1: Google Sheets', tier: 1 },
                        { key: 'slides', label: 'Tier 1: Google Slides', tier: 1 },
                        { key: 'meet', label: 'Tier 1: Google Meet', tier: 1 },
                        { key: 'contacts', label: 'Tier 1: Contacts & Directory', tier: 1 },
                        { key: 'tasks', label: 'Tier 1: Google Tasks', tier: 1 },
                        { key: 'classroom', label: 'Tier 1: Google Classroom', tier: 1 },
                        { key: 'calendar_gmail', label: 'Tier 2: Gmail Comms', tier: 2 },
                        { key: 'chat', label: 'Tier 2: Google Chat Spaces', tier: 2 },
                      ] as Array<{ key: Exclude<WorkspaceScopeGroup, 'all' | 'core_bundle' | 'tier1'>; label: string; tier: 1 | 2 }>
                    ).map((svc) => {
                      const granted = getConnectedWorkspaceGroups();
                      const isCoreKey = ['picker_drive', 'calendar', 'docs_forms', 'sheets', 'slides', 'tasks'].includes(svc.key);
                      const connected =
                        granted.includes('all') ||
                        granted.includes(svc.key) ||
                        (svc.tier === 1 && granted.includes('tier1')) ||
                        (isCoreKey && granted.includes('core_bundle'));
                      const allowed =
                        svc.tier === 1
                          ? effectivePermissions.canConnectWorkspaceTier1
                          : effectivePermissions.canConnectWorkspaceTier2;
                      return (
                        <button
                          key={svc.key}
                          type="button"
                          disabled={!allowed}
                          onClick={async () => {
                            try {
                              await connectWorkspaceScopes(svc.key);
                              setWorkspaceSyncTick((n) => n + 1);
                              const notice = getLastWorkspaceStepDownNotice();
                              notify(notice || `Connected ${svc.label} cleanly.`, notice ? 'info' : 'success');
                            } catch (err: unknown) {
                              notify(
                                err instanceof Error ? err.message : `${svc.label} connection cancelled.`,
                                'error'
                              );
                            }
                          }}
                          className={`flex items-center justify-between rounded-xl border px-3 py-2 text-left text-[11px] font-semibold transition disabled:opacity-50 ${
                            connected
                              ? 'border-emerald-200 bg-emerald-50/70 text-emerald-800 dark:border-emerald-900/50 dark:bg-emerald-950/30 dark:text-emerald-300'
                              : 'border-slate-200 hover:bg-slate-50 dark:border-slate-700 dark:hover:bg-slate-800'
                          }`}
                        >
                          <span className="truncate pr-1">{svc.label}</span>
                          {connected ? (
                            <CheckCircle2 className="h-3.5 w-3.5 shrink-0 text-emerald-600" />
                          ) : !allowed ? (
                            <span className="text-[10px] text-rose-500">Policy Locked</span>
                          ) : (
                            <span>Connect</span>
                          )}
                        </button>
                      );
                    })}
                  </div>
                  <div className="mt-3 flex flex-wrap gap-2">
                    <button
                      type="button"
                      disabled={!effectivePermissions.canConnectWorkspaceTier1}
                      onClick={async () => {
                        try {
                          await connectWorkspaceScopes('all');
                          setWorkspaceSyncTick((n) => n + 1);
                          const notice = getLastWorkspaceStepDownNotice();
                          notify(
                            notice || 'Connected full 11-app Google Workspace suite cleanly.',
                            notice ? 'info' : 'success'
                          );
                        } catch (err: unknown) {
                          notify(err instanceof Error ? err.message : 'Full Workspace sync cancelled.', 'error');
                        }
                      }}
                      className={`flex-1 rounded-xl px-4 py-2 text-xs font-semibold text-white disabled:opacity-50 ${palette.primaryBg}`}
                    >
                      Sync Full Google Workspace (All 11 Apps)
                    </button>
                    <button
                      type="button"
                      disabled={!effectivePermissions.canConnectWorkspaceTier1}
                      onClick={async () => {
                        try {
                          await connectWorkspaceScopes('tier1');
                          setWorkspaceSyncTick((n) => n + 1);
                          const notice = getLastWorkspaceStepDownNotice();
                          notify(
                            notice || 'Connected Tier 1 Core Workspace suite cleanly.',
                            notice ? 'info' : 'success'
                          );
                        } catch (err: unknown) {
                          notify(err instanceof Error ? err.message : 'Tier 1 connect cancelled.', 'error');
                        }
                      }}
                      className="rounded-xl border border-slate-200 px-3 py-2 text-xs font-semibold hover:bg-slate-50 disabled:opacity-50 dark:border-slate-700 dark:hover:bg-slate-800"
                    >
                      Tier 1 Core Bundle
                    </button>
                    <button
                      type="button"
                      disabled={!effectivePermissions.canConnectWorkspaceTier1}
                      onClick={async () => {
                        try {
                          const res = await syncWorkspaceWithPerServiceFallback();
                          setWorkspaceSyncTick((n) => n + 1);
                          notify(
                            `Auto-Fallback Sync: ${res.succeeded.length} app(s) ready${res.blocked.length > 0 ? `, ${res.blocked.length} skipped` : ''}.`,
                            res.succeeded.length > 0 ? 'info' : 'error'
                          );
                        } catch (err: unknown) {
                          notify(err instanceof Error ? err.message : 'Auto-Fallback Sync cancelled.', 'error');
                        }
                      }}
                      className="whitespace-nowrap shrink-0 rounded-xl border border-slate-200 px-3 py-2 text-xs font-semibold hover:bg-slate-50 disabled:opacity-50 dark:border-slate-700 dark:hover:bg-slate-800"
                    >
                      Auto-Fallback Sync
                    </button>
                    <button
                      type="button"
                      onClick={() => setActiveTab('trust_center')}
                      className="whitespace-nowrap shrink-0 rounded-xl border border-slate-200 px-3 py-2 text-xs font-semibold hover:bg-slate-50 dark:border-slate-700 dark:hover:bg-slate-800"
                    >
                      Open Trust Center
                    </button>
                  </div>
                  {(() => {
                    const syncDiag = getWorkspaceSyncDiagnostics();
                    if (!syncDiag.lastError && !syncDiag.lastStepDownNotice) return null;
                    return (
                      <div
                        className={`mt-3 rounded-xl border px-3 py-2 text-[11px] ${
                          syncDiag.lastError
                            ? 'border-rose-200 bg-rose-50 text-rose-800 dark:border-rose-900/50 dark:bg-rose-950/40 dark:text-rose-200'
                            : 'border-blue-200 bg-blue-50 text-blue-800 dark:border-blue-900/50 dark:bg-blue-950/40 dark:text-blue-200'
                        }`}
                      >
                        {syncDiag.lastError || syncDiag.lastStepDownNotice}
                      </div>
                    );
                  })()}
                  {(user.role === 'ADMINISTRATOR' || user.role === 'MANAGER') && (
                    <div className="mt-3 flex flex-wrap gap-3 text-[11px] text-slate-500">
                      {user.role === 'MANAGER' && (
                        <button
                          type="button"
                          onClick={() => setActiveTab('cloud_sync')}
                          className="inline-flex items-center gap-1 font-semibold text-indigo-700 hover:underline dark:text-indigo-400"
                        >
                          <Cloud className="h-3 w-3" />
                          <span>Open Cloud Sync Hub</span>
                        </button>
                      )}
                      <a
                        href={GOOGLE_ADMIN_APP_ACCESS_URL}
                        target="_blank"
                        rel="noreferrer"
                        className="inline-flex items-center gap-1 text-blue-600 hover:underline dark:text-blue-400"
                      >
                        <ExternalLink className="h-3 w-3" />
                        <span>Workspace Admin App Control</span>
                      </a>
                    </div>
                  )}
                </div>
              </div>

              <div className="space-y-6 lg:col-span-7">
                <WorkspaceSyncDiagnosticsPanel
                  canConnectTier1={effectivePermissions.canConnectWorkspaceTier1}
                  canConnectTier2={effectivePermissions.canConnectWorkspaceTier2}
                  primaryButtonClass={palette.primaryBg}
                  notify={notify}
                  onSyncUpdated={() => setWorkspaceSyncTick((n) => n + 1)}
                />
                <div className="overflow-hidden rounded-2xl border border-slate-200 bg-white dark:border-slate-800 dark:bg-slate-900">
                  <div className="grid items-stretch sm:grid-cols-12">
                    <div className="aspect-[16/9] overflow-hidden bg-slate-50 sm:col-span-5 sm:aspect-auto dark:bg-slate-950">
                      <MemphisIllustration
                        scene="profile"
                        portalRole={user.role}
                        className="h-full w-full rounded-none border-0"
                        imgClassName="h-full w-full object-cover"
                      />
                    </div>
                    <div className="flex min-w-0 flex-col justify-between gap-3 p-5 sm:col-span-7">
                      <div>
                        <div className={`text-[11px] font-bold uppercase tracking-wider ${palette.primaryText}`}>
                          Verified {palette.label} Identity Card
                        </div>
                        <h3 className="mt-1 truncate font-display text-base font-bold text-slate-900 dark:text-white">
                          {user.displayName}
                        </h3>
                        <p className="mt-0.5 truncate font-mono text-[11px] text-slate-500 dark:text-slate-400">
                          {user.email}
                        </p>
                      </div>
                      <div className="grid grid-cols-2 gap-2 border-t border-slate-100 pt-3 text-[11px] dark:border-slate-800">
                        <div className="min-w-0">
                          <div className="text-slate-500 dark:text-slate-400">Campus Scope</div>
                          <div className="truncate font-semibold text-slate-900 dark:text-white">
                            {effectivePermissions.matchedSchool?.name ||
                              user.schoolName ||
                              (user.role === 'MANAGER'
                                ? 'Global Manager Network'
                                : user.role === 'ADMINISTRATOR'
                                ? 'Locked Campus Admin'
                                : 'Platform Member')}
                          </div>
                        </div>
                        <div className="min-w-0">
                          <div className="text-slate-500 dark:text-slate-400">Verification</div>
                          <div className="truncate font-semibold text-emerald-700 dark:text-emerald-400">
                            {user.verificationSource || (user.schoolAccountVerified ? 'CAMPUS VERIFIED' : 'ACTIVE')}
                          </div>
                        </div>
                      </div>
                    </div>
                  </div>
                </div>

                <form
                  onSubmit={handleSavePrivateProfile}
                  className="space-y-3 rounded-2xl border border-slate-200 bg-white p-6 text-xs dark:border-slate-800 dark:bg-slate-900"
                >
                  <h2 className="font-display text-lg font-bold text-slate-900 dark:text-white">
                    Private Emergency & Guardian Contacts
                  </h2>
                  <p className="text-slate-500">
                    Isolated in protected records accessible only to you and EduPulse Network Administrators.
                  </p>
                  <div className="grid gap-3 sm:grid-cols-2">
                    <input
                      value={privateProfile.phone || ''}
                      onChange={(e) => setPrivateProfile({ ...privateProfile, phone: e.target.value })}
                      placeholder="Personal phone"
                      className="rounded-xl border border-slate-200 px-3 py-2 dark:border-slate-700 dark:bg-slate-950"
                    />
                    <input
                      value={privateProfile.guardianName || ''}
                      onChange={(e) => setPrivateProfile({ ...privateProfile, guardianName: e.target.value })}
                      placeholder="Parent / Guardian name"
                      className="rounded-xl border border-slate-200 px-3 py-2 dark:border-slate-700 dark:bg-slate-950"
                    />
                    <input
                      value={privateProfile.guardianPhone || ''}
                      onChange={(e) => setPrivateProfile({ ...privateProfile, guardianPhone: e.target.value })}
                      placeholder="Guardian phone"
                      className="rounded-xl border border-slate-200 px-3 py-2 dark:border-slate-700 dark:bg-slate-950"
                    />
                    <input
                      value={privateProfile.address || ''}
                      onChange={(e) => setPrivateProfile({ ...privateProfile, address: e.target.value })}
                      placeholder="Home address / sector"
                      className="rounded-xl border border-slate-200 px-3 py-2 dark:border-slate-700 dark:bg-slate-950"
                    />
                  </div>
                  <textarea
                    rows={2}
                    value={privateProfile.emergencyNotes || ''}
                    onChange={(e) => setPrivateProfile({ ...privateProfile, emergencyNotes: e.target.value })}
                    placeholder="Optional medical or emergency contact notes..."
                    className="w-full rounded-xl border border-slate-200 p-3 dark:border-slate-700 dark:bg-slate-950"
                  />
                  <button
                    type="submit"
                    disabled={savingPrivate}
                    className={`rounded-xl px-5 py-2.5 font-semibold text-white ${palette.primaryBg}`}
                  >
                    {savingPrivate ? 'Saving...' : 'Save Private Contact Details'}
                  </button>
                </form>
              </div>
              </div>
            </div>
          )}

          {activeTab === 'settings' && (
            <div className="space-y-6">
              <TabHeroBanner
                scene="settings"
                eyebrow={palette.label}
                title="Portal Settings, Accessibility & Display"
                subtitle="Personalize light or dark contrast, text scaling, calm accessibility motion, and campus notice alerts."
              />
              <div className="grid gap-6 lg:grid-cols-2">
                <div className="space-y-4 rounded-2xl border border-slate-200 bg-white p-6 text-xs dark:border-slate-800 dark:bg-slate-900">
                  <h2 className="font-display text-lg font-bold text-slate-900 dark:text-white">
                    Accessibility & Display Preferences
                  </h2>
                  <div className="flex items-center justify-between">
                    <span>Color Theme</span>
                    <button
                      type="button"
                      onClick={onToggleDark}
                      className="whitespace-nowrap shrink-0 rounded-xl border border-slate-200 px-3.5 py-1.5 font-semibold hover:bg-slate-50 dark:border-slate-700 dark:hover:bg-slate-800"
                    >
                      {dark ? 'Switch to Light Mode' : 'Switch to Dark Mode'}
                    </button>
                  </div>
                  <div className="flex items-center justify-between">
                    <span>Text Size</span>
                    <div className="flex gap-1.5">
                      {(['sm', 'base', 'lg'] as const).map((sz) => (
                        <button
                          key={sz}
                          type="button"
                          onClick={() => setTextScale(sz)}
                          className={`rounded-lg px-3 py-1 font-semibold uppercase ${
                            textScale === sz ? `${palette.primaryBg} text-white` : 'border border-slate-200 dark:border-slate-700'
                          }`}
                        >
                          {sz}
                        </button>
                      ))}
                    </div>
                  </div>
                  <label className="flex items-center justify-between">
                    <span>Reduce Motion (Calm Accessibility Mode)</span>
                    <input
                      type="checkbox"
                      checked={reduceMotion}
                      onChange={(e) => setReduceMotion(e.target.checked)}
                    />
                  </label>
                  <label className="flex items-center justify-between">
                    <span>Show Urgent Campus Banner</span>
                    <input
                      type="checkbox"
                      checked={showUrgentBanner}
                      onChange={(e) => setShowUrgentBanner(e.target.checked)}
                    />
                  </label>
                  <div className="flex flex-wrap items-center justify-between gap-2 border-t border-slate-100 pt-3 dark:border-slate-800">
                    <div>
                      <div className="font-semibold text-slate-900 dark:text-white">Idle Session Privacy Lock</div>
                      <div className="text-[11px] text-slate-500 dark:text-slate-400">
                        Automatically conceals portal data &amp; clears transient tokens after inactivity.
                      </div>
                    </div>
                    <div className="flex items-center gap-2">
                      <select
                        aria-label="Idle Session Privacy Lock timeout"
                        value={idleLockMinutes}
                        onChange={(e) => setIdleLockMinutes(Number(e.target.value) as 0 | 5 | 10 | 15)}
                        className="rounded-xl border border-slate-200 px-3 py-1.5 font-semibold dark:border-slate-700 dark:bg-slate-950"
                      >
                        <option value={5}>5 minutes</option>
                        <option value={10}>10 minutes</option>
                        <option value={15}>15 minutes</option>
                        <option value={0}>Disabled</option>
                      </select>
                      <button
                        type="button"
                        onClick={() => lockPortalScreen('manual')}
                        className="rounded-xl border border-slate-200 px-3 py-1.5 font-semibold hover:bg-slate-50 dark:border-slate-700 dark:hover:bg-slate-800"
                      >
                        Lock Now
                      </button>
                    </div>
                  </div>
                </div>

                <div className="space-y-3 rounded-2xl border border-slate-200 bg-white p-6 text-xs dark:border-slate-800 dark:bg-slate-900">
                  <div className="flex items-center gap-2">
                    <HelpCircle className={`h-4 w-4 ${palette.primaryText}`} />
                    <h2 className="font-display text-lg font-bold text-slate-900 dark:text-white">
                      Campus Policies & Support
                    </h2>
                  </div>
                  <LegalDocumentContent section="help" />
                  <div className="flex flex-wrap items-center gap-4 pt-1">
                    <button
                      type="button"
                      onClick={() => setActiveTab('legal')}
                      className="font-semibold text-blue-600 hover:underline dark:text-blue-400"
                    >
                      Read Privacy Policy, Terms & Acceptable Use Policy
                    </button>
                  </div>
                </div>
              </div>

              {/* Global Language, Timezone & Offline Low-Bandwidth Suite */}
              <div className="space-y-4 rounded-2xl border border-slate-200 bg-white p-6 text-xs dark:border-slate-800 dark:bg-slate-900">
                <div className="flex flex-wrap items-center justify-between gap-3">
                  <div className="flex items-center gap-4 min-w-0">
                    <MemphisIllustration
                      scene="settings"
                      portalRole={user.role}
                      className="hidden h-20 w-36 shrink-0 sm:block"
                      imgClassName="h-full w-full object-cover"
                    />
                    <div className="min-w-0">
                      <h2 className="font-display text-lg font-bold text-slate-900 dark:text-white">
                        Global Connectivity, Translation &amp; Offline Sync
                      </h2>
                      <p className="mt-0.5 text-slate-500 dark:text-slate-400">
                        Configure your preferred translation language, campus timezone, Data Saver bandwidth mode, and offline sync queue.
                      </p>
                    </div>
                  </div>
                  <div className="flex flex-wrap items-center gap-2">
                    <button
                      type="button"
                      onClick={async () => {
                        await saveOfflineSnapshot({
                          uid: user.uid,
                          schoolId: user.schoolId || '',
                          savedAt: new Date().toISOString(),
                          classes: classes.slice(0, 60),
                          assignments: assignments.slice(0, 80),
                          timetables: timetables.slice(0, 120),
                          announcements: announcements.slice(0, 50),
                          studentTodos: studentTodos.slice(0, 100),
                          privateNotes: privateNotes.slice(0, 80),
                          feeInvoices: feeInvoices.slice(0, 80),
                        });
                        notify('Offline campus snapshot cached on this device.', 'success');
                      }}
                      className="inline-flex items-center gap-1.5 rounded-xl border border-slate-200 px-3 py-1.5 font-semibold text-slate-700 hover:bg-slate-50 dark:border-slate-700 dark:text-slate-200 dark:hover:bg-slate-800"
                    >
                      <Download className="h-3.5 w-3.5" />
                      <span>Cache Offline Snapshot</span>
                    </button>
                    <button
                      type="button"
                      disabled={offlineState.syncing || offlineState.outboxCount === 0}
                      onClick={async () => {
                        const res = await flushOfflineOutbox(user);
                        if (res.flushed > 0) {
                          notify(`Synced ${res.flushed} offline queued item(s).`, 'success');
                        } else if (res.failed > 0) {
                          notify(`${res.failed} item(s) still waiting to sync.`, 'error');
                        }
                      }}
                      className={`inline-flex items-center gap-1.5 rounded-xl px-3 py-1.5 font-semibold text-white disabled:opacity-50 ${palette.primaryBg}`}
                    >
                      <RefreshCw className={`h-3.5 w-3.5 ${offlineState.syncing ? 'animate-spin' : ''}`} />
                      <span className="tabular-nums">Sync Outbox ({offlineState.outboxCount})</span>
                    </button>
                  </div>
                </div>

                <div className="grid gap-4 md:grid-cols-3">
                  <div>
                    <label className="mb-1 block font-semibold text-slate-700 dark:text-slate-200">
                      Preferred Translation Language
                    </label>
                    <select
                      value={offlineState.preferredLanguage}
                      onChange={async (e) => {
                        const lang = e.target.value;
                        setPreferredLanguagePreference(lang);
                        await updateRecord('users', user.uid, { preferredLanguage: lang }).catch(() => {});
                        notify(`Preferred translation language set to ${lang}.`, 'success');
                      }}
                      className="w-full rounded-xl border border-slate-200 bg-white px-3 py-2 text-xs font-semibold dark:border-slate-700 dark:bg-slate-950"
                    >
                      {SUPPORTED_LANGUAGES.map((lang) => (
                        <option key={lang} value={lang}>
                          {lang}
                        </option>
                      ))}
                    </select>
                  </div>

                  <div>
                    <label className="mb-1 block font-semibold text-slate-700 dark:text-slate-200">
                      Home Campus Timezone ({detectLocalTimezone()})
                    </label>
                    <select
                      value={offlineState.preferredTimezone}
                      onChange={async (e) => {
                        const tz = e.target.value;
                        setPreferredTimezonePreference(tz);
                        await updateRecord('users', user.uid, { preferredTimezone: tz }).catch(() => {});
                        notify(`Campus timezone updated to ${tz}.`, 'success');
                      }}
                      className="w-full rounded-xl border border-slate-200 bg-white px-3 py-2 text-xs font-semibold dark:border-slate-700 dark:bg-slate-950"
                    >
                      <option value={detectLocalTimezone()}>Device Local ({detectLocalTimezone()})</option>
                      {GLOBAL_PARTNER_TIMEZONES.map((tz) => (
                        <option key={tz.id} value={tz.id}>
                          {tz.label}
                        </option>
                      ))}
                    </select>
                  </div>

                  <div className="flex flex-col justify-between rounded-xl border border-slate-200 bg-slate-50/70 p-3 dark:border-slate-800 dark:bg-slate-950/60">
                    <label className="flex cursor-pointer items-center justify-between gap-3">
                      <div>
                        <div className="flex items-center gap-1.5 font-semibold text-slate-900 dark:text-white">
                          <WifiOff className="h-3.5 w-3.5 text-amber-600 dark:text-amber-400" />
                          <span>Low-Bandwidth Data Saver</span>
                        </div>
                        <div className="mt-0.5 text-[11px] text-slate-500 dark:text-slate-400">
                          Defers heavy previews and reduces media payloads on slow links.
                        </div>
                      </div>
                      <input
                        type="checkbox"
                        checked={offlineState.lowBandwidthMode}
                        onChange={async (e) => {
                          const enabled = e.target.checked;
                          setLowBandwidthModePreference(enabled);
                          await updateRecord('users', user.uid, { lowBandwidthMode: enabled }).catch(() => {});
                          notify(
                            enabled ? 'Low-Bandwidth Data Saver enabled.' : 'Standard bandwidth mode restored.',
                            'info'
                          );
                        }}
                      />
                    </label>
                    <div className="mt-2 font-mono text-[10px] text-slate-500 tabular-nums dark:text-slate-400">
                      Last snapshot:{' '}
                      {offlineState.lastSnapshotAt
                        ? new Date(offlineState.lastSnapshotAt).toLocaleString()
                        : 'Caching on active session'}
                    </div>
                  </div>
                </div>
              </div>

              <AppUpdatesSettingsPanel
                beforeReload={async () => {
                  await flushOfflineOutbox(user);
                }}
                onDataRefresh={handleLiveDataRefresh}
                notify={notify}
                isManager={user.role === 'MANAGER'}
                onOpenManagerConsole={() => setActiveTab('release_updates')}
              />
            </div>
          )}

          {activeTab === 'legal' && (
            <div className="space-y-6">
              <TabHeroBanner
                scene="legal"
                eyebrow="Institutional Governance & Trust"
                title="EduPulse — Privacy, Terms & Acceptable Use"
                subtitle="Campus data isolation standards, student privacy protections, OAuth least-privilege safeguards, and acceptable use rules."
              />
              <div className="space-y-6 rounded-2xl border border-slate-200 bg-white p-6 dark:border-slate-800 dark:bg-slate-900">
                <LegalDocumentContent section="privacy" />
                <hr className="border-slate-200 dark:border-slate-800" />
                <LegalDocumentContent section="terms" />
                <hr className="border-slate-200 dark:border-slate-800" />
                <LegalDocumentContent section="aup" />
              </div>
            </div>
          )}
            </React.Suspense>
            </ModuleErrorBoundary>
            </PortalRoleArtProvider>
          </main>
        </div>

        {/* Pane 3: Teacher Right Inspector Drawer */}
        {isTeacherStudio && showRightInspector && (
          <aside
            aria-label="Class inspector and shared files"
            className="hidden w-72 shrink-0 flex-col border-l border-slate-200 bg-white text-slate-900 dark:border-slate-800 dark:bg-[#111B2E] dark:text-slate-100 xl:sticky xl:top-0 xl:flex xl:h-screen 2xl:w-80"
          >
            {/* Active Cohort / Faculty Avatar Header */}
            <div className="flex flex-col items-center border-b border-slate-100 px-5 py-6 text-center dark:border-slate-800">
              <BrandLogo
                src={user.photoURL && !avatarFailed ? user.photoURL : activeSchoolBrand.src}
                fallbackSrc={activeSchoolBrand.src}
                schoolName={effectivePermissions.matchedSchool?.name || user.schoolName}
                schoolCode={effectivePermissions.matchedSchool?.code}
                alt={activeTeacherClass ? activeTeacherClass.name : user.displayName}
                className={`h-16 w-16 rounded-2xl border border-slate-200 shadow-xs dark:border-slate-700 ${
                  user.photoURL && !avatarFailed ? 'object-cover' : 'bg-white object-contain p-1.5'
                }`}
              />
              <h3 className="mt-3 font-display text-sm font-bold text-slate-900 dark:text-white">
                {activeTeacherClass ? activeTeacherClass.name : user.displayName}
              </h3>
              <p className="mt-0.5 text-[11px] text-slate-500 dark:text-slate-400">
                {activeTeacherClass
                  ? `${inspectorRoster.length} Enrolled · ${activeTeacherClass.room}`
                  : `${user.department || 'Academic Faculty'} · Active Studio`}
              </p>
            </div>

            {/* Expandable Inspector Accordions */}
            <div className="flex-1 space-y-2 overflow-y-auto px-4 py-4 text-xs">
              {/* Accordion 1: Grading Queue & Roster */}
              <div className="rounded-2xl border border-slate-200 bg-slate-50/70 dark:border-slate-800 dark:bg-slate-950/50">
                <button
                  type="button"
                  onClick={() =>
                    setInspectorSections((s) => ({ ...s, setup: !s.setup }))
                  }
                  className="flex w-full items-center justify-between px-3.5 py-2.5 text-left font-semibold text-slate-900 dark:text-slate-100"
                >
                  <span>Grading Queue & Roster</span>
                  {inspectorSections.setup ? (
                    <ChevronUp className="h-4 w-4 text-slate-400" />
                  ) : (
                    <ChevronDown className="h-4 w-4 text-slate-400" />
                  )}
                </button>
                {inspectorSections.setup && (
                  <div className="space-y-2 border-t border-slate-200 px-3.5 py-3 dark:border-slate-800">
                    <div className="flex items-center justify-between text-[11px]">
                      <span className="text-slate-500 dark:text-slate-400">Pending Submissions</span>
                      <span className="font-mono font-bold text-amber-600 tabular-nums dark:text-amber-300">
                        {inspectorPendingSubmissions.length}
                      </span>
                    </div>
                    <button
                      type="button"
                      onClick={() => setActiveTab('gradebook')}
                      className="w-full whitespace-nowrap shrink-0 rounded-xl bg-blue-700 px-3 py-1.5 text-[11px] font-semibold text-white hover:bg-blue-800"
                    >
                      Open Auto-Grading Queue
                    </button>
                    <div className="space-y-1.5 pt-1">
                      {inspectorRoster.length === 0 ? (
                        <p className="text-[11px] text-slate-500 dark:text-slate-400">No enrolled students matched yet.</p>
                      ) : (
                        inspectorRoster.slice(0, 5).map((en) => (
                          <div
                            key={en.id}
                            className="flex items-center justify-between rounded-lg border border-slate-200/80 bg-white px-2.5 py-1.5 text-[11px] dark:border-slate-800 dark:bg-slate-900"
                          >
                            <span className="truncate font-medium text-slate-800 dark:text-slate-200">{en.studentName}</span>
                            <span className="text-[10px] font-semibold text-emerald-700 dark:text-emerald-300">{en.status}</span>
                          </div>
                        ))
                      )}
                    </div>
                  </div>
                )}
              </div>

              {/* Accordion 2: Workspace Controls */}
              <div className="rounded-2xl border border-slate-200 bg-slate-50/70 dark:border-slate-800 dark:bg-slate-950/50">
                <button
                  type="button"
                  onClick={() =>
                    setInspectorSections((s) => ({ ...s, privacy: !s.privacy }))
                  }
                  className="flex w-full items-center justify-between px-3.5 py-2.5 text-left font-semibold text-slate-900 dark:text-slate-100"
                >
                  <span>Workspace Controls</span>
                  {inspectorSections.privacy ? (
                    <ChevronUp className="h-4 w-4 text-slate-400" />
                  ) : (
                    <ChevronDown className="h-4 w-4 text-slate-400" />
                  )}
                </button>
                {inspectorSections.privacy && (
                  <div className="space-y-2 border-t border-slate-200 px-3.5 py-3 text-[11px] dark:border-slate-800">
                    <div className="flex items-center justify-between">
                      <span className="text-slate-600 dark:text-slate-300">Color Mode</span>
                      <button
                        type="button"
                        onClick={onToggleDark}
                        className="rounded-lg border border-slate-200 bg-white px-2.5 py-1 font-semibold text-slate-800 hover:bg-slate-100 dark:border-slate-700 dark:bg-slate-900 dark:text-white dark:hover:bg-slate-800"
                      >
                        {dark ? 'Dark' : 'Light'}
                      </button>
                    </div>
                    <div className="flex items-center justify-between">
                      <span className="text-slate-600 dark:text-slate-300">Urgent Notice Bar</span>
                      <button
                        type="button"
                        onClick={() => setShowUrgentBanner((v) => !v)}
                        className="rounded-lg border border-slate-200 bg-white px-2.5 py-1 font-semibold text-slate-800 hover:bg-slate-100 dark:border-slate-700 dark:bg-slate-900 dark:text-white dark:hover:bg-slate-800"
                      >
                        {showUrgentBanner ? 'Visible' : 'Hidden'}
                      </button>
                    </div>
                    <button
                      type="button"
                      onClick={() => setActiveTab('settings')}
                      className="w-full rounded-xl border border-slate-200 bg-white px-3 py-1.5 font-semibold text-slate-700 hover:bg-slate-100 dark:border-slate-700 dark:bg-slate-900 dark:text-slate-200 dark:hover:bg-slate-800"
                    >
                      Open Accessibility & Legal
                    </button>
                  </div>
                )}
              </div>

              {/* Accordion 3: Shared Class Files (PDF / DOC / CSV) */}
              <div className="rounded-2xl border border-slate-200 bg-slate-50/70 dark:border-slate-800 dark:bg-slate-950/50">
                <button
                  type="button"
                  onClick={() =>
                    setInspectorSections((s) => ({ ...s, files: !s.files }))
                  }
                  className="flex w-full items-center justify-between px-3.5 py-2.5 text-left font-semibold text-slate-900 dark:text-slate-100"
                >
                  <span>Shared Files</span>
                  {inspectorSections.files ? (
                    <ChevronUp className="h-4 w-4 text-slate-400" />
                  ) : (
                    <ChevronDown className="h-4 w-4 text-slate-400" />
                  )}
                </button>
                {inspectorSections.files && (
                  <div className="space-y-2 border-t border-slate-200 px-3 py-3 dark:border-slate-800">
                    {inspectorSharedFiles.length === 0 ? (
                      <div className="space-y-2 text-center text-[11px] text-slate-500 dark:text-slate-400">
                        <p>No shared course files yet.</p>
                        <button
                          type="button"
                          onClick={() => setActiveTab('library')}
                          className="rounded-lg bg-sky-600 px-3 py-1 font-semibold text-white hover:bg-sky-700"
                        >
                          Open Library Studio
                        </button>
                      </div>
                    ) : (
                      inspectorSharedFiles.map((file) => (
                        <div
                          key={file.id}
                          className="flex items-center justify-between gap-2 rounded-xl border border-slate-200/80 bg-white px-2.5 py-2 transition hover:border-slate-300 dark:border-slate-800 dark:bg-slate-900 dark:hover:border-slate-700"
                        >
                          <div className="flex min-w-0 items-center gap-2.5">
                            <span
                              className={`flex h-7 w-7 shrink-0 items-center justify-center rounded-lg border text-[9px] font-bold ${
                                FILE_BADGE_COLORS[file.fileType] || FILE_BADGE_COLORS.PDF
                              }`}
                            >
                              {file.fileType}
                            </span>
                            <div className="min-w-0">
                              <div className="truncate text-[11px] font-semibold text-slate-900 dark:text-slate-100">
                                {file.title}
                              </div>
                              <div className="font-mono text-[10px] text-slate-500 tabular-nums dark:text-slate-400">
                                {file.sizeLabel} · {file.visibility}
                              </div>
                            </div>
                          </div>
                          {file.url ? (
                            <a
                              href={file.url}
                              target="_blank"
                              rel="noreferrer"
                              aria-label={`Open ${file.title}`}
                              className="shrink-0 rounded-lg p-1 text-slate-500 hover:bg-slate-100 hover:text-slate-900 dark:text-slate-400 dark:hover:bg-slate-800 dark:hover:text-white"
                            >
                              <ExternalLink className="h-3.5 w-3.5" />
                            </a>
                          ) : (
                            <button
                              type="button"
                              onClick={() => setActiveTab('library')}
                              aria-label={`View ${file.title}`}
                              className="shrink-0 rounded-lg p-1 text-slate-500 hover:bg-slate-100 hover:text-slate-900 dark:text-slate-400 dark:hover:bg-slate-800 dark:hover:text-white"
                            >
                              <FileText className="h-3.5 w-3.5" />
                            </button>
                          )}
                        </div>
                      ))
                    )}
                    <button
                      type="button"
                      onClick={() => setActiveTab('library')}
                      className="mt-1 w-full rounded-xl border border-slate-200 bg-white px-3 py-1.5 text-[11px] font-semibold text-slate-700 hover:bg-slate-100 dark:border-slate-700 dark:bg-slate-900 dark:text-slate-200 dark:hover:bg-slate-800"
                    >
                      Open Library Studio
                    </button>
                  </div>
                )}
              </div>
            </div>
          </aside>
        )}
      </div>

      {/* Keyboard Command Palette Modal (Cmd/Ctrl + K) */}
      {showCommandPalette && (
        <div
          role="dialog"
          aria-modal="true"
          aria-label="Quick navigation command palette"
          className="fixed inset-0 z-50 flex items-start justify-center bg-slate-950/50 px-4 pt-20 backdrop-blur-xs"
          onClick={() => setShowCommandPalette(false)}
        >
          <div
            className="w-full max-w-lg overflow-hidden rounded-2xl border border-slate-200 bg-white shadow-2xl dark:border-slate-800 dark:bg-slate-900"
            onClick={(e) => e.stopPropagation()}
          >
            <div className="flex items-center gap-2.5 border-b border-slate-100 px-4 py-3 dark:border-slate-800">
              <Search className="h-4 w-4 text-slate-400" />
              <input
                autoFocus
                value={commandQuery}
                onChange={(e) => {
                  setCommandQuery(e.target.value);
                  setCommandIdx(0);
                }}
                onKeyDown={(e) => {
                  if (e.key === 'ArrowDown') {
                    e.preventDefault();
                    setCommandIdx((idx) =>
                      commandItems.length === 0 ? 0 : (idx + 1) % commandItems.length
                    );
                  } else if (e.key === 'ArrowUp') {
                    e.preventDefault();
                    setCommandIdx((idx) =>
                      commandItems.length === 0
                        ? 0
                        : (idx - 1 + commandItems.length) % commandItems.length
                    );
                  } else if (e.key === 'Enter' && commandItems[commandIdx]) {
                    e.preventDefault();
                    setActiveTab(commandItems[commandIdx].tab);
                    setShowCommandPalette(false);
                  }
                }}
                placeholder="Jump to module, class, assessment, or library file..."
                className="w-full bg-transparent text-xs text-slate-900 placeholder-slate-400 outline-none dark:text-white"
              />
              <button
                type="button"
                onClick={() => setShowCommandPalette(false)}
                className="rounded-lg border border-slate-200 px-2 py-0.5 font-mono text-[10px] text-slate-500 hover:bg-slate-100 dark:border-slate-700 dark:text-slate-400 dark:hover:bg-slate-800"
              >
                ESC
              </button>
            </div>
            <div className="max-h-80 space-y-1 overflow-y-auto p-2">
              {commandItems.length === 0 ? (
                <p className="py-6 text-center text-xs text-slate-500 dark:text-slate-400">
                  No matching modules or records found.
                </p>
              ) : (
                commandItems.map((item, idx) => (
                  <button
                    key={`${item.tab}-${item.label}-${idx}`}
                    type="button"
                    onClick={() => {
                      setActiveTab(item.tab);
                      setShowCommandPalette(false);
                    }}
                    className={`flex w-full items-center justify-between rounded-xl px-3 py-2 text-left text-xs transition ${
                      idx === commandIdx
                        ? `${palette.activeNav}`
                        : 'text-slate-700 hover:bg-slate-100 dark:text-slate-200 dark:hover:bg-slate-800'
                    }`}
                  >
                    <span className="truncate font-semibold">{item.label}</span>
                    <span className="ml-2 shrink-0 text-[11px] text-slate-500 dark:text-slate-400">
                      {item.category}
                    </span>
                  </button>
                ))
              )}
            </div>
          </div>
        </div>
      )}

      {/* Toast Stack */}
      <div className="fixed bottom-4 right-4 z-50 flex flex-col gap-2">
        {toasts.map((t) => (
          <div
            key={t.id}
            role="status"
            className={`max-w-sm rounded-xl border px-4 py-2.5 text-xs font-semibold shadow-lg ${
              t.kind === 'error'
                ? 'border-rose-300 bg-rose-600 text-white'
                : t.kind === 'success'
                ? 'border-emerald-300 bg-emerald-600 text-white'
                : 'border-slate-200 bg-white text-slate-800 dark:border-slate-700 dark:bg-slate-800 dark:text-white'
            }`}
          >
            {t.message}
          </div>
        ))}
      </div>

      <ConfirmModal
        dialog={
          confirmDialog
            ? {
                ...confirmDialog,
                onConfirm: async () => {
                  setConfirmBusy(true);
                  try {
                    await confirmDialog.onConfirm();
                    setConfirmDialog(null);
                  } catch (err: unknown) {
                    notify(err instanceof Error ? err.message : 'Action could not be completed.', 'error');
                  } finally {
                    setConfirmBusy(false);
                  }
                },
              }
            : null
        }
        busy={confirmBusy}
        onClose={() => !confirmBusy && setConfirmDialog(null)}
      />

      {/* Mobile Quick-Access Bottom Bar */}
      <nav
        aria-label="Mobile quick navigation"
        className="mobile-bottom-nav fixed inset-x-0 bottom-0 z-30 flex items-center justify-around gap-1 border-t border-slate-200 bg-white/95 px-2 pt-1.5 pb-[max(0.375rem,env(safe-area-inset-bottom))] backdrop-blur-md dark:border-slate-800 dark:bg-[#111B2E]/95 lg:hidden"
      >
        {(
          (
            {
              MANAGER: [
                { id: 'overview', label: 'Overview' },
                { id: 'integrated_schools', label: 'Schools' },
                { id: 'business_hub', label: 'Business' },
                { id: 'terminal', label: 'Terminal' },
              ],
              TEACHER: [
                { id: 'overview', label: 'Overview' },
                { id: 'classes', label: 'Classes' },
                { id: 'gradebook', label: 'Grades' },
                { id: 'class_chat', label: 'Chat' },
              ],
              ADMINISTRATOR: [
                { id: 'overview', label: 'Overview' },
                { id: 'classes', label: 'Classes' },
                { id: 'gradebook', label: 'Grades' },
                { id: 'fees', label: 'Fees' },
              ],
              STUDENT: [
                { id: 'overview', label: 'Overview' },
                { id: 'learning', label: 'Learning' },
                { id: 'ai_studio', label: 'Studio' },
                { id: 'class_chat', label: 'Chat' },
              ],
              PARENT: [
                { id: 'home_hub', label: 'Home' },
                { id: 'parent_grades', label: 'Grades' },
                { id: 'parent_ai', label: 'Advisor' },
                { id: 'schoolconnect', label: 'Notices' },
              ],
            } as Record<UserRole, { id: PortalTab; label: string }[]>
          )[user.role] || []
        )
          .map((spec) => {
            const item = navItems.find((n) => n.id === spec.id);
            return item ? { ...item, shortLabel: spec.label } : null;
          })
          .filter((entry): entry is NavItem & { shortLabel: string } => Boolean(entry))
          .map((item) => {
            const active = activeTab === item.id;
            return (
              <button
                key={item.id}
                type="button"
                onClick={() => setActiveTab(item.id)}
                aria-current={active ? 'page' : undefined}
                className={`flex min-w-0 flex-1 flex-col items-center gap-0.5 rounded-xl px-1.5 py-1 text-[10px] font-semibold transition ${
                  active ? palette.primaryText : 'text-slate-600 dark:text-slate-300'
                }`}
              >
                <item.icon className="h-4 w-4 shrink-0" />
                <span className="max-w-full truncate whitespace-nowrap">{item.shortLabel}</span>
              </button>
            );
          })}
        <button
          type="button"
          onClick={() => setMobileMenuOpen(true)}
          className="flex min-w-0 flex-1 flex-col items-center gap-0.5 rounded-xl px-1.5 py-1 text-[10px] font-semibold text-slate-600 dark:text-slate-300"
        >
          <Menu className="h-4 w-4 shrink-0" />
          <span className="whitespace-nowrap">More</span>
        </button>
      </nav>

      <PrivateNotesPadDrawer
        open={showPrivatePad}
        onClose={() => setShowPrivatePad(false)}
        user={user}
        palette={palette}
        notes={privateNotes}
        notify={notify}
      />

      <PrintableReportModal
        open={showReportModal}
        onClose={() => setShowReportModal(false)}
        user={user}
        palette={palette}
        schools={schools}
        classes={classes}
        enrollments={enrollments}
        grades={grades}
        submissions={submissions}
        attendanceRecords={attendanceRecords}
        allUsers={allUsers}
        transcripts={transcriptRecords}
      />

      <PostSignInWelcomeModal
        user={user}
        open={showWelcomeModal && !gateBlocked && !sessionLocked}
        classCount={
          user.role === 'STUDENT'
            ? enrollments.filter((e) => e.studentId === user.uid && e.status === 'ACTIVE').length || classes.length
            : classes.length
        }
        onContinue={() => {
          try {
            window.sessionStorage.setItem(`edupulse_welcomed_${user.uid}`, '1');
          } catch {
            // Ignore restricted storage contexts
          }
          setShowWelcomeModal(false);
        }}
      />

      {sessionLocked && (
        <div
          role="dialog"
          aria-modal="true"
          aria-label="Session locked for privacy"
          className="fixed inset-0 z-50 flex items-center justify-center bg-slate-950/90 p-6 backdrop-blur-lg"
        >
          <div className="w-full max-w-md rounded-3xl border border-slate-700 bg-slate-900 p-7 text-center text-slate-100 shadow-2xl">
            <div className="mx-auto flex h-14 w-14 items-center justify-center rounded-2xl bg-amber-500/15 text-amber-400">
              <Lock className="h-7 w-7" />
            </div>
            <h2 className="mt-4 font-display text-xl font-bold text-white">
              Session Locked for Privacy
            </h2>
            <p className="mt-2 text-xs leading-relaxed text-slate-400">
              {lockReason === 'idle'
                ? `Your portal was automatically locked after ${idleLockMinutes} minutes of inactivity and transient session tokens were cleared.`
                : 'Your screen is locked and transient Workspace tokens have been cleared from browser storage.'}
            </p>
            <div className="mt-4 rounded-xl border border-slate-800 bg-slate-950 px-3 py-2 font-mono text-xs text-slate-300">
              {user.email.replace(/(^.).*(@.+)/, '$1***$2')}
            </div>
            <div className="mt-6 flex flex-col gap-2.5 sm:flex-row">
              <button
                type="button"
                onClick={() => setSessionLocked(false)}
                className={`flex-1 rounded-xl px-4 py-2.5 text-xs font-bold text-white shadow-sm ${palette.primaryBg}`}
              >
                Unlock Session
              </button>
              <button
                type="button"
                onClick={() => {
                  purgeSessionSensitiveStorage();
                  void logoutSchoolSession();
                }}
                className="rounded-xl border border-slate-700 px-4 py-2.5 text-xs font-semibold text-slate-300 hover:bg-slate-800"
              >
                Sign Out
              </button>
            </div>
          </div>
        </div>
      )}

      {showRoleRequestModal && (
        <div
          role="dialog"
          aria-modal="true"
          aria-label="Request portal role upgrade"
          className="fixed inset-0 z-50 flex items-center justify-center bg-slate-950/60 p-4 backdrop-blur-xs"
          onClick={() => !roleReqBusy && setShowRoleRequestModal(false)}
        >
          <form
            onClick={(e) => e.stopPropagation()}
            onSubmit={async (e) => {
              e.preventDefault();
              setRoleReqBusy(true);
              try {
                await submitRoleUpgradeRequest(user, {
                  requestedRole: roleReqTarget,
                  reason: roleReqReason,
                });
                const granted = getConnectedWorkspaceGroups();
                if (granted.includes('calendar_gmail') || granted.includes('all')) {
                  await sendGmailMessage({
                    to: PRIMARY_ROLE_APPROVER_EMAIL,
                    subject: `EduPulse Role Approval Request: ${user.displayName} -> ${roleReqTarget}`,
                    body: [
                      `Hello John,`,
                      '',
                      `${user.displayName} (${user.email}) is requesting a role upgrade in EduPulse:`,
                      `- Current Role: ${user.role}`,
                      `- Requested Role: ${roleReqTarget}`,
                      `- Reason: ${roleReqReason.trim()}`,
                      '',
                      `Open Users & Schools -> Role Approval Queue inside EduPulse to Approve or Decline.`,
                    ].join('\n'),
                  }).catch(() => {});
                }
                setRoleReqReason('');
                setShowRoleRequestModal(false);
                notify(`Role request (${roleReqTarget}) sent to ${PRIMARY_ROLE_APPROVER_EMAIL} for approval.`, 'success');
              } catch (err: unknown) {
                notify(err instanceof Error ? err.message : 'Unable to submit role request.', 'error');
              } finally {
                setRoleReqBusy(false);
              }
            }}
            className="w-full max-w-md space-y-4 rounded-2xl border border-slate-200 bg-white p-6 text-xs shadow-2xl dark:border-slate-800 dark:bg-slate-900"
          >
            <div className="flex items-start justify-between gap-3">
              <div>
                <h3 className="font-display text-base font-bold text-slate-900 dark:text-white">
                  Request Role Approval
                </h3>
                <p className="mt-0.5 text-[11px] text-slate-500 dark:text-slate-400">
                  Sent directly to <span className="font-mono font-semibold">{PRIMARY_ROLE_APPROVER_EMAIL}</span>
                </p>
              </div>
              <button
                type="button"
                onClick={() => setShowRoleRequestModal(false)}
                className="rounded-lg p-1 text-slate-400 hover:bg-slate-100 hover:text-slate-700 dark:hover:bg-slate-800"
                aria-label="Close role upgrade modal"
              >
                <X className="h-4 w-4" />
              </button>
            </div>
            <div className="space-y-2">
              <label className="block font-semibold text-slate-700 dark:text-slate-200">
                Requested Portal Role
              </label>
              <select
                value={roleReqTarget}
                onChange={(e) => setRoleReqTarget(e.target.value as 'TEACHER' | 'PARENT' | 'ADMINISTRATOR')}
                className="w-full rounded-xl border border-slate-200 bg-white px-3 py-2 font-semibold text-slate-900 dark:border-slate-700 dark:bg-slate-950 dark:text-white"
              >
                <option value="TEACHER">Teacher (Faculty Academic Studio)</option>
                <option value="PARENT">Parent (Guardian Home Portal)</option>
                <option value="ADMINISTRATOR">Administrator (School Governance)</option>
              </select>
            </div>
            <div className="space-y-2">
              <label className="block font-semibold text-slate-700 dark:text-slate-200">
                School / Context Reason
              </label>
              <textarea
                required
                rows={3}
                value={roleReqReason}
                onChange={(e) => setRoleReqReason(e.target.value)}
                placeholder={`State your school name, department, or student link so ${PRIMARY_ROLE_APPROVER_EMAIL} can verify...`}
                className="w-full rounded-xl border border-slate-200 bg-white p-3 text-slate-900 dark:border-slate-700 dark:bg-slate-950 dark:text-white"
              />
            </div>
            <div className="flex items-center justify-end gap-2 pt-1">
              <button
                type="button"
                onClick={() => setShowRoleRequestModal(false)}
                className="rounded-xl border border-slate-200 px-4 py-2 font-semibold text-slate-700 hover:bg-slate-50 dark:border-slate-700 dark:text-slate-200 dark:hover:bg-slate-800"
              >
                Cancel
              </button>
              <button
                type="submit"
                disabled={roleReqBusy}
                className={`rounded-xl px-4 py-2 font-semibold text-white disabled:opacity-50 ${palette.primaryBg}`}
              >
                {roleReqBusy ? 'Sending Request...' : `Send to ${PRIMARY_ROLE_APPROVER_EMAIL}`}
              </button>
            </div>
          </form>
        </div>
      )}

      {userSecurity?.totpEnabled &&
        !twoFactorSessionVerified &&
        !gateBlocked &&
        !sessionLocked && (
          <TwoFactorStepUpModal
            user={user}
            security={userSecurity}
            palette={palette}
            onVerified={(updated) => {
              if (updated) setUserSecurity(updated);
              setTwoFactorSessionVerified(true);
              notify('Two-Factor Authentication verified.', 'success');
            }}
            onSignOut={() => {
              clearTwoFactorSession(user.uid);
              purgeSessionSensitiveStorage();
              void logoutSchoolSession();
            }}
          />
        )}

      <OfflineIndicator
        lowBandwidthMode={offlineState.lowBandwidthMode}
        onSyncOutbox={() => {
          void flushOfflineOutbox(user).then((res) => {
            if (res.flushed > 0) {
              notify(`Synced ${res.flushed} offline queued action(s).`, 'success');
            } else if (res.failed > 0) {
              notify(`${res.failed} queued action(s) failed to sync.`, 'error');
            }
          });
        }}
      />

      <AppUpdateToastBanner
        beforeReload={async () => {
          await flushOfflineOutbox(user);
        }}
        onDataRefresh={handleLiveDataRefresh}
        notify={notify}
      />
    </div>
  );
};
