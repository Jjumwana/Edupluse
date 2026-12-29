import React, { useMemo, useState } from 'react';
import {
  Award,
  BookOpen,
  Calendar as CalendarIcon,
  CalendarPlus,
  CheckCircle2,
  ChevronLeft,
  ChevronRight,
  Clock,
  ExternalLink,
  Eye,
  FileCheck2,
  FileText,
  FolderOpen,
  Globe,
  HardDrive,
  Heart,
  Image as ImageIcon,
  Languages,
  Lock,
  Mail,
  Megaphone,
  MessageSquare,
  Pin,
  PinOff,
  Plus,
  Printer,
  Quote,
  Receipt,
  RefreshCw,
  Save,
  Search,
  Send,
  ShieldCheck,
  Sparkles,
  StickyNote,
  Trash2,
  UserCheck,
  Video,
  Wand2,
} from 'lucide-react';
import {
  callServerAI,
  callServerAIStreamWithResult,
  connectWorkspaceScopes,
  getConnectedWorkspaceGroups,
  getLastWorkspaceStepDownNotice,
} from '../../lib/firebase';
import {
  createParentAiChat,
  createPrivateNote,
  createRecord,
  deleteParentAiChat,
  deleteParentStaffMessage,
  deletePrivateNote,
  deleteRecord,
  sendParentStaffMessage,
  updatePrivateNote,
} from '../../lib/firestoreService';
import {
  detectLocalTimezone,
  formatDualTimezone,
  GLOBAL_PARTNER_TIMEZONES,
  SUPPORTED_LANGUAGES,
  translateTextWithCache,
} from '../../lib/globalConnectivity';
import { moderateOutgoingMessage } from '../../lib/totpAndSafety';
import { printReportPdf } from '../../lib/exportUtils';
import { getRwandaPublicHolidays, toIsoDate, todayIso } from '../../lib/holidays';
import { cleanAiPlainText } from '../../lib/aiFormat';
import { EDUPULSE_MOTTO } from '../../lib/branding';
import { ModuleContextProps } from '../../lib/roleTheme';
import { FormattedAiResponse } from '../FormattedAiResponse';
import {
  createGoogleMeetSpace,
  createGoogleTask,
  GmailSummary,
  GoogleCalendarEventItem,
  GoogleChatMessage,
  GoogleChatSpace,
  GoogleMeetSpaceInfo,
  GoogleTaskItem,
  GoogleTaskList,
  listChatMessages,
  listChatSpaces,
  listGoogleCalendarEvents,
  listGoogleTaskLists,
  listGoogleTasks,
  listRecentGmailMessages,
  openGoogleDrivePicker,
  PickedDriveFile,
  pushEventToGoogleCalendar,
  sendChatMessage,
  sendGmailMessage,
  updateGoogleTask,
} from '../../lib/workspace';
import {
  AcademicYear,
  AIStudioCreation,
  Announcement,
  Assessment,
  AttendanceRecord,
  CalendarReminder,
  DriveResource,
  DriveSavedCopy,
  EffectivePermissions,
  Enrollment,
  Gradebook,
  GradeRecord,
  GraderPromotion,
  ParentAiChatMessage,
  ParentAiMode,
  ParentLinkedStudentSummary,
  ParentStaffMessage,
  ParentStaffMessageCategory,
  PortalTab,
  PrivateNote,
  PrivateNoteCategory,
  School,
  SchoolClass,
  SchoolEvent,
  Submission,
  Term,
  TimetableSlot,
  TranscriptRecord,
  UserPrivate,
  WeekdayCode,
} from '../../types/academic';
import { AiWritingStatus } from '../AiWritingStatus';
import { ClassicProportionPieChart, ProportionPieSlice } from '../ClassicProportionPieChart';
import { IllustratedEmptyState, TabHeroBanner } from '../MemphisIllustration';
import { CreateImageStudioPanel } from './CreateImageStudioPanel';
import { CampusResourcePreviewModal } from './HopeDriveStudioViewer';

export interface LinkedChildOption {
  studentId: string;
  studentName: string;
  gradeLevel?: string;
  studentNumber?: string;
}

function buildLinkedChildren(
  linkedStudentIds: string[] = [],
  summaries: ParentLinkedStudentSummary[] = [],
  enrollments: Enrollment[] = [],
  grades: GradeRecord[] = [],
  attendanceRecords: AttendanceRecord[] = []
): LinkedChildOption[] {
  const map = new Map<string, LinkedChildOption>();
  summaries.forEach((s) => {
    if (!s.studentId) return;
    map.set(s.studentId, {
      studentId: s.studentId,
      studentName: s.studentName || 'Linked Student',
      gradeLevel: s.gradeLevel,
      studentNumber: s.studentNumber,
    });
  });
  linkedStudentIds.forEach((id) => {
    if (!id || map.has(id)) return;
    const fromEn = enrollments.find((e) => e.studentId === id);
    const fromGr = grades.find((g) => g.studentId === id);
    const fromAt = attendanceRecords.find((a) => a.studentId === id);
    map.set(id, {
      studentId: id,
      studentName:
        fromEn?.studentName || fromGr?.studentName || fromAt?.studentName || `Student (${id.slice(0, 6)})`,
    });
  });
  return Array.from(map.values());
}

function computeLetterGrade(pct: number): string {
  if (pct >= 90) return 'A';
  if (pct >= 80) return 'B+';
  if (pct >= 70) return 'B';
  if (pct >= 60) return 'C';
  if (pct >= 50) return 'D';
  return 'F';
}

const WEEKDAY_ORDER: Array<{ code: WeekdayCode; label: string }> = [
  { code: 'MON', label: 'Monday' },
  { code: 'TUE', label: 'Tuesday' },
  { code: 'WED', label: 'Wednesday' },
  { code: 'THU', label: 'Thursday' },
  { code: 'FRI', label: 'Friday' },
  { code: 'SAT', label: 'Saturday' },
];

const ChildSelectorBar: React.FC<{
  childrenList: LinkedChildOption[];
  selectedChildId: string;
  onSelect: (id: string) => void;
  schoolName?: string;
}> = ({ childrenList, selectedChildId, onSelect, schoolName }) => {
  if (childrenList.length === 0) {
    return (
      <div className="flex flex-wrap items-center justify-between gap-3 rounded-2xl border border-amber-200 bg-amber-50/80 px-4 py-3 text-xs text-amber-900 dark:border-amber-900/50 dark:bg-amber-950/30 dark:text-amber-200">
        <div className="flex items-center gap-2">
          <UserCheck className="h-4 w-4 shrink-0" />
          <span>
            No linked student records appear yet. Ask your school administrator to confirm your Parent Enrollment link.
          </span>
        </div>
      </div>
    );
  }

  return (
    <div className="flex flex-wrap items-center justify-between gap-3 rounded-2xl border border-slate-200 bg-white px-4 py-3 text-xs shadow-2xs dark:border-slate-800 dark:bg-slate-900">
      <div className="flex flex-wrap items-center gap-2">
        <span className="font-semibold text-slate-600 dark:text-slate-300">Viewing Child:</span>
        {childrenList.map((child) => {
          const active = child.studentId === selectedChildId;
          return (
            <button
              key={child.studentId}
              type="button"
              onClick={() => onSelect(child.studentId)}
              className={`rounded-xl px-3.5 py-1.5 font-semibold transition ${
                active
                  ? 'bg-purple-700 text-white shadow-xs dark:bg-purple-600'
                  : 'border border-slate-200 bg-slate-50 text-slate-700 hover:bg-slate-100 dark:border-slate-700 dark:bg-slate-800 dark:text-slate-200'
              }`}
            >
              {child.studentName}
              {child.gradeLevel ? ` · ${child.gradeLevel}` : ''}
            </button>
          );
        })}
      </div>
      <div className="flex items-center gap-2 text-[11px] text-slate-500 dark:text-slate-400">
        <ShieldCheck className="h-3.5 w-3.5 text-purple-600 dark:text-purple-400" />
        <span>{schoolName || 'Admin-Verified Family Account'} · Read-Only Academic Scope</span>
      </div>
    </div>
  );
};

// ---------------------------------------------------------------------------
// 1. Parent Home Hub & Parental Features Showcase
// ---------------------------------------------------------------------------
export const ParentHomeHubView: React.FC<
  ModuleContextProps & {
    userPrivate: UserPrivate | null;
    permissions: EffectivePermissions;
    schools: School[];
    classes: SchoolClass[];
    enrollments: Enrollment[];
    grades: GradeRecord[];
    assessments: Assessment[];
    attendanceRecords: AttendanceRecord[];
    events: SchoolEvent[];
    announcements: Announcement[];
    academicYears: AcademicYear[];
    terms: Term[];
    linkedStudentSummaries: ParentLinkedStudentSummary[];
    onNavigateTab: (tab: PortalTab) => void;
  }
> = ({
  user,
  palette,
  permissions,
  schools,
  classes,
  enrollments,
  grades,
  assessments,
  attendanceRecords,
  events,
  announcements,
  terms,
  linkedStudentSummaries,
  onNavigateTab,
}) => {
  const childrenList = useMemo(
    () =>
      buildLinkedChildren(
        user.linkedStudentIds,
        linkedStudentSummaries,
        enrollments,
        grades,
        attendanceRecords
      ),
    [user.linkedStudentIds, linkedStudentSummaries, enrollments, grades, attendanceRecords]
  );

  const [selectedChildId, setSelectedChildId] = useState<string>(
    () => childrenList[0]?.studentId || user.linkedStudentIds?.[0] || ''
  );

  const activeChildId = childrenList.some((c) => c.studentId === selectedChildId)
    ? selectedChildId
    : childrenList[0]?.studentId || '';
  const activeChild = childrenList.find((c) => c.studentId === activeChildId) || null;

  const activeSchool =
    schools.find((s) => s.id === (user.schoolId || permissions.matchedSchool?.id)) ||
    permissions.matchedSchool;

  const childGrades = useMemo(
    () => grades.filter((g) => !activeChildId || g.studentId === activeChildId),
    [grades, activeChildId]
  );

  const childAttendance = useMemo(
    () => attendanceRecords.filter((a) => !activeChildId || a.studentId === activeChildId),
    [attendanceRecords, activeChildId]
  );

  const childEnrollments = useMemo(
    () => enrollments.filter((e) => !activeChildId || e.studentId === activeChildId),
    [enrollments, activeChildId]
  );

  const avgPct = useMemo(() => {
    if (childGrades.length === 0) return null;
    const sum = childGrades.reduce((acc, g) => acc + (g.score / Math.max(1, g.maxScore)) * 100, 0);
    return Math.round(sum / childGrades.length);
  }, [childGrades]);

  const attendancePct = useMemo(() => {
    if (childAttendance.length === 0) return 100;
    const attended = childAttendance.filter((r) => r.status === 'PRESENT' || r.status === 'LATE').length;
    return Math.round((attended / childAttendance.length) * 100);
  }, [childAttendance]);

  const activeTerm = terms.find((t) => t.status === 'ACTIVE') || terms[0] || null;
  const upcomingAssessments = assessments
    .filter((a) => a.published && a.scheduledDate >= todayIso())
    .slice(0, 4);

  const featureCards: Array<{
    tab: PortalTab;
    title: string;
    subtitle: string;
    imgSrc: string;
    imgAlt: string;
    cta: string;
  }> = [
    {
      tab: 'parent_attendance',
      title: 'Child Attendance Calendar & Excuses',
      subtitle: 'Inspect daily presence, punctuality metrics by class, and submit verified absence or late notices directly to faculty.',
      imgSrc: '/src/assets/images/parent_grades_attendance_alegria_1796725201860.jpg',
      imgAlt: 'Parent inspecting child attendance calendar and punctuality metrics in Alegria flat art',
      cta: 'Open Attendance',
    },
    {
      tab: 'parent_grades',
      title: 'Read-Only Gradebook & Transcripts',
      subtitle: 'Review weighted gradebook columns, teacher homework feedback, promotions, and SHA-256 verified report cards.',
      imgSrc: '/src/assets/images/parent_features_alegria_1796725200927.jpg',
      imgAlt: 'Parental features overview with read-only gradebook and academic tracking in Alegria flat art',
      cta: 'View Gradebook',
    },
    {
      tab: 'parent_ai',
      title: 'Private AI & Inspirational Coach',
      subtitle: 'Get child-scoped progress coaching, Socratic homework help tips, and uplifting daily family reflections.',
      imgSrc: '/src/assets/images/parent_ai_inspire_alegria_1796725202537.jpg',
      imgAlt: 'Parent using Private AI coach and daily inspiration in Alegria flat art',
      cta: 'Launch Private AI',
    },
    {
      tab: 'calendar',
      title: 'School Calendar & Termly Plan',
      subtitle: 'Follow published academic terms, your child’s weekly class timetable, holidays, and personal Google Calendar reminders.',
      imgSrc: '/src/assets/images/parent_term_calendar_alegria_1796725202477.jpg',
      imgAlt: 'Parent reviewing school term plan and weekly timetable calendar in Alegria flat art',
      cta: 'View Term Plan',
    },
    {
      tab: 'schoolconnect',
      title: 'Family Notices & Staff Chat',
      subtitle: 'Read official school announcements and message teachers or administrators privately with Google Meet requests.',
      imgSrc: '/src/assets/images/parent_workspace_chat_alegria_1796725202430.jpg',
      imgAlt: 'Parent communicating with school staff and reading family notices in Alegria flat art',
      cta: 'Open School Chat',
    },
    {
      tab: 'fees',
      title: 'Tuition & Fee Ledger',
      subtitle: 'Track term tuition invoices, paid balances, submit transfer slip references, and print official school receipts.',
      imgSrc: '/src/assets/images/parent_features_alegria_1796725200927.jpg',
      imgAlt: 'Parent tracking school tuition invoices and official fee receipts',
      cta: 'Open Tuition & Fees',
    },
    {
      tab: 'parent_workspace',
      title: 'Connected Google Workspace Suite',
      subtitle: 'Sync Calendar events, Gmail messages, Drive school copies, Google Meet conferences, Chat Spaces, and Tasks.',
      imgSrc: '/src/assets/images/parent_welcome_alegria_1796725201195.jpg',
      imgAlt: 'Verified guardian connecting Google Workspace tools on EduPulse in Alegria flat art',
      cta: 'Open Workspace Hub',
    },
  ];

  return (
    <div className="space-y-6">
      <TabHeroBanner
        scene="welcome"
        eyebrow={`Verified Guardian Family Portal · ${EDUPULSE_MOTTO}`}
        title={`Welcome, ${user.displayName.split(' ')[0]} · Family Home Hub`}
        subtitle={`${activeSchool?.name || user.schoolName || 'EduPulse Partner School'} · Connected child insights, attendance, read-only grades, private coaching AI & Google Workspace`}
        actions={
          <div className="flex flex-wrap gap-2">
            <button
              type="button"
              onClick={() => onNavigateTab('parent_grades')}
              className={`inline-flex items-center gap-1.5 rounded-xl px-3.5 py-2 text-xs font-semibold text-white ${palette.primaryBg}`}
            >
              <Award className="h-3.5 w-3.5" />
              <span>Grades (Read-Only)</span>
            </button>
            <button
              type="button"
              onClick={() => onNavigateTab('fees')}
              className="inline-flex items-center gap-1.5 rounded-xl border border-slate-200 bg-white px-3.5 py-2 text-xs font-semibold text-slate-800 hover:bg-slate-50 dark:border-slate-700 dark:bg-slate-900 dark:text-slate-100"
            >
              <Receipt className="h-3.5 w-3.5" />
              <span>Tuition &amp; Fees</span>
            </button>
            <button
              type="button"
              onClick={() => onNavigateTab('inspiration_ai')}
              className="inline-flex items-center gap-1.5 rounded-xl border border-purple-200 bg-purple-50 px-3.5 py-2 text-xs font-semibold text-purple-800 hover:bg-purple-100 dark:border-purple-800 dark:bg-purple-950/50 dark:text-purple-200"
            >
              <Sparkles className="h-3.5 w-3.5" />
              <span>Inspiration AI</span>
            </button>
          </div>
        }
      />

      <ChildSelectorBar
        childrenList={childrenList}
        selectedChildId={activeChildId}
        onSelect={setSelectedChildId}
        schoolName={activeSchool?.name || user.schoolName}
      />

      {/* Quick KPI Overview */}
      <div className="grid gap-4 sm:grid-cols-2 xl:grid-cols-4">
        <div className="rounded-2xl border border-slate-200 bg-white p-4 dark:border-slate-800 dark:bg-slate-900">
          <div className="text-[11px] font-bold uppercase tracking-wider text-slate-400">
            Attendance Rate
          </div>
          <div className="mt-1 font-display text-2xl font-bold tabular-nums text-emerald-700 dark:text-emerald-400">
            {attendancePct}%
          </div>
          <div className="mt-1 text-xs text-slate-500 dark:text-slate-400">
            {childAttendance.length} logged class sessions
          </div>
        </div>

        <div className="rounded-2xl border border-slate-200 bg-white p-4 dark:border-slate-800 dark:bg-slate-900">
          <div className="text-[11px] font-bold uppercase tracking-wider text-slate-400">
            Grade Average (Read-Only)
          </div>
          <div className="mt-1 font-display text-2xl font-bold tabular-nums text-purple-700 dark:text-purple-400">
            {avgPct !== null ? `${avgPct}% (${computeLetterGrade(avgPct)})` : 'Pending'}
          </div>
          <div className="mt-1 text-xs text-slate-500 dark:text-slate-400">
            {childGrades.length} published marks for {activeChild?.studentName || 'student'}
          </div>
        </div>

        <div className="rounded-2xl border border-slate-200 bg-white p-4 dark:border-slate-800 dark:bg-slate-900">
          <div className="text-[11px] font-bold uppercase tracking-wider text-slate-400">
            Enrolled Courses
          </div>
          <div className="mt-1 font-display text-2xl font-bold tabular-nums text-slate-900 dark:text-white">
            {childEnrollments.filter((e) => e.status === 'ACTIVE').length || classes.length}
          </div>
          <div className="mt-1 text-xs text-slate-500 dark:text-slate-400">
            {upcomingAssessments.length} upcoming published quizzes/exams
          </div>
        </div>

        <div className="rounded-2xl border border-slate-200 bg-white p-4 dark:border-slate-800 dark:bg-slate-900">
          <div className="text-[11px] font-bold uppercase tracking-wider text-slate-400">
            Current Academic Term
          </div>
          <div className="mt-1 truncate font-display text-base font-bold text-slate-900 dark:text-white">
            {activeTerm?.name || 'Active Term'}
          </div>
          <div className="mt-1 font-mono text-[11px] tabular-nums text-slate-500 dark:text-slate-400">
            {activeTerm ? `${activeTerm.startDate} → ${activeTerm.endDate}` : `${events.length} scheduled events`}
          </div>
        </div>
      </div>

      {/* Parental Features Showcase (Alegria Flat-Art Gallery) */}
      <section className="space-y-4">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <div>
            <h2 className="font-display text-lg font-bold text-slate-900 dark:text-white">
              Parental Features &amp; Connected Family Suite
            </h2>
            <p className="text-xs text-slate-500 dark:text-slate-400">
              Every parent tool is verified, child-scoped, and seamlessly connected with school staff and Google Workspace.
            </p>
          </div>
        </div>

        <div className="grid gap-5 sm:grid-cols-2 xl:grid-cols-3">
          {featureCards.map((card) => (
            <div
              key={card.tab}
              className="flex flex-col overflow-hidden rounded-2xl border border-slate-200 bg-white shadow-2xs transition hover:-translate-y-0.5 hover:border-purple-300 dark:border-slate-800 dark:bg-slate-900 dark:hover:border-purple-700"
            >
              <div className="h-40 w-full overflow-hidden border-b border-slate-100 bg-slate-50 dark:border-slate-800 dark:bg-slate-950">
                <img
                  src={card.imgSrc}
                  alt={card.imgAlt}
                  referrerPolicy="no-referrer"
                  className="h-full w-full object-cover"
                />
              </div>
              <div className="flex flex-1 flex-col justify-between p-4">
                <div>
                  <h3 className="font-display text-sm font-bold text-slate-900 dark:text-white">
                    {card.title}
                  </h3>
                  <p className="mt-1.5 text-xs leading-relaxed text-slate-600 dark:text-slate-400">
                    {card.subtitle}
                  </p>
                </div>
                <button
                  type="button"
                  onClick={() => onNavigateTab(card.tab)}
                  className={`mt-4 inline-flex w-full items-center justify-center gap-1.5 rounded-xl px-3.5 py-2 text-xs font-semibold text-white ${palette.primaryBg} ${palette.primaryHover}`}
                >
                  <span>{card.cta}</span>
                  <ChevronRight className="h-3.5 w-3.5" />
                </button>
              </div>
            </div>
          ))}
        </div>
      </section>

      {/* Latest Campus Notices + Privacy Safeguards */}
      <div className="grid gap-5 lg:grid-cols-12">
        <div className="rounded-2xl border border-slate-200 bg-white p-5 lg:col-span-7 dark:border-slate-800 dark:bg-slate-900">
          <div className="flex items-center justify-between gap-2">
            <h3 className="font-display text-base font-bold text-slate-900 dark:text-white">
              Recent Family Notices ({announcements.length})
            </h3>
            <button
              type="button"
              onClick={() => onNavigateTab('schoolconnect')}
              className="text-xs font-semibold text-purple-700 hover:underline dark:text-purple-400"
            >
              Open Notices &amp; Staff Chat
            </button>
          </div>
          <div className="mt-3 space-y-2.5">
            {announcements.slice(0, 3).map((a) => (
              <div
                key={a.id}
                className="rounded-xl border border-slate-200/80 bg-slate-50/70 p-3 text-xs dark:border-slate-800 dark:bg-slate-950/60"
              >
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <span className="font-bold text-slate-900 dark:text-white">{a.title}</span>
                  <span className="text-[11px] font-semibold text-slate-500">
                    {a.priority} · {a.authorName}
                  </span>
                </div>
                <p className="mt-1 line-clamp-2 text-slate-600 dark:text-slate-300">{a.message}</p>
              </div>
            ))}
            {announcements.length === 0 && (
              <p className="py-4 text-center text-xs text-slate-500 dark:text-slate-400">
                No recent family notices published yet.
              </p>
            )}
          </div>
        </div>

        <div className="rounded-2xl border border-purple-200 bg-purple-50/60 p-5 text-xs lg:col-span-5 dark:border-purple-900/50 dark:bg-purple-950/20">
          <div className="flex items-center gap-2">
            <Lock className="h-4 w-4 text-purple-700 dark:text-purple-400" />
            <h3 className="font-display text-sm font-bold text-slate-900 dark:text-white">
              Family Privacy &amp; Role Isolation
            </h3>
          </div>
          <p className="mt-2 leading-relaxed text-slate-700 dark:text-slate-300">
            Your parent account is verified by school administration for your linked student(s) only. To protect student trust and institutional privacy:
          </p>
          <ul className="mt-2.5 space-y-1.5 text-slate-700 dark:text-slate-300">
            <li>· Grades, Gradebooks &amp; Official Transcripts are strictly read-only.</li>
            <li>· Student private journals (StudentWell), peer Class Chat, and personal Notes remain private.</li>
            <li>· Your Private Parent AI chat history is isolated strictly to your parent UID.</li>
          </ul>
        </div>
      </div>
    </div>
  );
};

// ---------------------------------------------------------------------------
// 2. Parent Attendance Calendar, Class Breakdown & Absence Notice
// ---------------------------------------------------------------------------
export const ParentAttendanceView: React.FC<
  ModuleContextProps & {
    enrollments: Enrollment[];
    grades: GradeRecord[];
    attendanceRecords: AttendanceRecord[];
    parentStaffMessages: ParentStaffMessage[];
    linkedStudentSummaries: ParentLinkedStudentSummary[];
  }
> = ({
  user,
  palette,
  notify,
  enrollments,
  grades,
  attendanceRecords,
  parentStaffMessages,
  linkedStudentSummaries,
}) => {
  const childrenList = useMemo(
    () =>
      buildLinkedChildren(
        user.linkedStudentIds,
        linkedStudentSummaries,
        enrollments,
        grades,
        attendanceRecords
      ),
    [user.linkedStudentIds, linkedStudentSummaries, enrollments, grades, attendanceRecords]
  );

  const [selectedChildId, setSelectedChildId] = useState<string>(
    () => childrenList[0]?.studentId || user.linkedStudentIds?.[0] || ''
  );
  const activeChildId = childrenList.some((c) => c.studentId === selectedChildId)
    ? selectedChildId
    : childrenList[0]?.studentId || '';
  const activeChild = childrenList.find((c) => c.studentId === activeChildId) || null;

  const [monthCursor, setMonthCursor] = useState<Date>(() => {
    const d = new Date();
    return new Date(d.getFullYear(), d.getMonth(), 1);
  });

  // Absence excuse form state
  const [absenceDate, setAbsenceDate] = useState(todayIso());
  const [excuseCategory, setExcuseCategory] = useState<'ABSENCE_NOTICE' | 'MEETING_REQUEST'>('ABSENCE_NOTICE');
  const [excuseSubject, setExcuseSubject] = useState('Medical / Family Absence Notice');
  const [excuseReason, setExcuseReason] = useState('');
  const [submittingExcuse, setSubmittingExcuse] = useState(false);

  const childAttendance = useMemo(
    () => attendanceRecords.filter((r) => !activeChildId || r.studentId === activeChildId),
    [attendanceRecords, activeChildId]
  );

  const counts = useMemo(() => {
    let present = 0;
    let late = 0;
    let absent = 0;
    let excused = 0;
    childAttendance.forEach((r) => {
      if (r.status === 'PRESENT') present += 1;
      else if (r.status === 'LATE') late += 1;
      else if (r.status === 'EXCUSED') excused += 1;
      else absent += 1;
    });
    const total = childAttendance.length;
    const ratePct = total > 0 ? Math.round(((present + late) / total) * 100) : 100;
    return { present, late, absent, excused, total, ratePct };
  }, [childAttendance]);

  const pieSlices = useMemo<ProportionPieSlice[]>(
    () =>
      [
        { label: 'Present', value: counts.present, color: '#10B981' },
        { label: 'Late', value: counts.late, color: '#F59E0B' },
        { label: 'Excused', value: counts.excused, color: '#3B82F6' },
        { label: 'Absent', value: counts.absent, color: '#EF4444' },
      ].filter((s) => s.value > 0),
    [counts]
  );

  const calendarDays = useMemo(() => {
    const year = monthCursor.getFullYear();
    const month = monthCursor.getMonth();
    const firstDay = new Date(year, month, 1);
    const daysInMonth = new Date(year, month + 1, 0).getDate();
    const startOffset = (firstDay.getDay() + 6) % 7; // Mon=0
    const cells: Array<{ dateIso: string | null; dayNum: number | null; records: AttendanceRecord[] }> = [];
    for (let i = 0; i < startOffset; i += 1) {
      cells.push({ dateIso: null, dayNum: null, records: [] });
    }
    for (let d = 1; d <= daysInMonth; d += 1) {
      const iso = toIsoDate(year, month + 1, d);
      const dayRecords = childAttendance.filter((r) => r.sessionDate === iso);
      cells.push({ dateIso: iso, dayNum: d, records: dayRecords });
    }
    return cells;
  }, [monthCursor, childAttendance]);

  const classBreakdown = useMemo(() => {
    const map = new Map<
      string,
      { className: string; present: number; late: number; absent: number; excused: number; total: number }
    >();
    childAttendance.forEach((r) => {
      const key = r.classId || r.className || 'class';
      const entry = map.get(key) || {
        className: r.className || 'Enrolled Class',
        present: 0,
        late: 0,
        absent: 0,
        excused: 0,
        total: 0,
      };
      if (r.status === 'PRESENT') entry.present += 1;
      else if (r.status === 'LATE') entry.late += 1;
      else if (r.status === 'EXCUSED') entry.excused += 1;
      else entry.absent += 1;
      entry.total += 1;
      map.set(key, entry);
    });
    return Array.from(map.values());
  }, [childAttendance]);

  const absenceNotices = useMemo(
    () =>
      parentStaffMessages
        .filter((m) => m.category === 'ABSENCE_NOTICE' && (!activeChildId || !m.studentId || m.studentId === activeChildId))
        .slice(0, 8),
    [parentStaffMessages, activeChildId]
  );

  const handleSubmitExcuse = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!excuseReason.trim()) {
      notify('Enter details for the attendance excuse or absence notice.', 'error');
      return;
    }
    if (!user.schoolId) {
      notify('Your parent account is not linked to a partner school yet.', 'error');
      return;
    }
    setSubmittingExcuse(true);
    try {
      await sendParentStaffMessage(user, {
        schoolId: user.schoolId,
        parentId: user.uid,
        parentName: user.displayName,
        parentEmail: user.email,
        ...(activeChild ? { studentId: activeChild.studentId, studentName: activeChild.studentName } : {}),
        category: excuseCategory,
        subject: excuseSubject.trim() || 'Absence / Late Notice',
        absenceDate,
        text: excuseReason.trim(),
      });
      setExcuseReason('');
      notify('Absence / punctuality notice delivered to school staff.', 'success');
    } catch (err: unknown) {
      notify(err instanceof Error ? err.message : 'Unable to send absence notice.', 'error');
    } finally {
      setSubmittingExcuse(false);
    }
  };

  const monthLabel = monthCursor.toLocaleDateString(undefined, { month: 'long', year: 'numeric' });

  return (
    <div className="space-y-6">
      <TabHeroBanner
        scene="attendance"
        eyebrow="Daily Punctuality & Absence Excuses"
        title="Child Attendance Tracker"
        subtitle="Color-coded attendance calendar, subject punctuality summary, and verified parent absence notifications."
      />

      <ChildSelectorBar
        childrenList={childrenList}
        selectedChildId={activeChildId}
        onSelect={setSelectedChildId}
        schoolName={user.schoolName}
      />

      {/* KPI Cards */}
      <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-5">
        {[
          { label: 'Attendance Rate', value: `${counts.ratePct}%`, tone: 'text-purple-700 dark:text-purple-300' },
          { label: 'Present', value: String(counts.present), tone: 'text-emerald-700 dark:text-emerald-400' },
          { label: 'Late', value: String(counts.late), tone: 'text-amber-700 dark:text-amber-400' },
          { label: 'Excused', value: String(counts.excused), tone: 'text-blue-700 dark:text-blue-400' },
          { label: 'Absent', value: String(counts.absent), tone: 'text-rose-700 dark:text-rose-400' },
        ].map((kpi) => (
          <div
            key={kpi.label}
            className="rounded-2xl border border-slate-200 bg-white p-4 dark:border-slate-800 dark:bg-slate-900"
          >
            <div className="text-[11px] font-bold uppercase tracking-wider text-slate-400">{kpi.label}</div>
            <div className={`mt-1 font-display text-2xl font-bold tabular-nums ${kpi.tone}`}>{kpi.value}</div>
          </div>
        ))}
      </div>

      {/* Calendar + Breakdown Chart */}
      <div className="grid gap-6 lg:grid-cols-12">
        <div className="rounded-2xl border border-slate-200 bg-white p-5 lg:col-span-8 dark:border-slate-800 dark:bg-slate-900">
          <div className="flex flex-wrap items-center justify-between gap-3">
            <h3 className="font-display text-base font-bold text-slate-900 dark:text-white">
              Monthly Attendance Calendar · {monthLabel}
            </h3>
            <div className="flex items-center gap-1.5">
              <button
                type="button"
                onClick={() =>
                  setMonthCursor((d) => new Date(d.getFullYear(), d.getMonth() - 1, 1))
                }
                className="rounded-lg border border-slate-200 p-1.5 hover:bg-slate-100 dark:border-slate-700 dark:hover:bg-slate-800"
                aria-label="Previous month"
              >
                <ChevronLeft className="h-4 w-4" />
              </button>
              <button
                type="button"
                onClick={() =>
                  setMonthCursor((d) => new Date(d.getFullYear(), d.getMonth() + 1, 1))
                }
                className="rounded-lg border border-slate-200 p-1.5 hover:bg-slate-100 dark:border-slate-700 dark:hover:bg-slate-800"
                aria-label="Next month"
              >
                <ChevronRight className="h-4 w-4" />
              </button>
            </div>
          </div>

          <div className="mt-4 grid grid-cols-7 gap-1.5 text-center text-[11px] font-bold text-slate-400">
            {['Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat', 'Sun'].map((wd) => (
              <div key={wd} className="py-1">
                {wd}
              </div>
            ))}
          </div>

          <div className="mt-1 grid grid-cols-7 gap-1.5">
            {calendarDays.map((cell, idx) => {
              if (!cell.dateIso || cell.dayNum === null) {
                return <div key={idx} className="h-14 rounded-xl bg-slate-50/40 dark:bg-slate-950/30" />;
              }
              const hasAbsent = cell.records.some((r) => r.status === 'ABSENT');
              const hasLate = cell.records.some((r) => r.status === 'LATE');
              const hasExcused = cell.records.some((r) => r.status === 'EXCUSED');
              const hasPresent = cell.records.some((r) => r.status === 'PRESENT');

              let boxTone =
                'border-slate-200/80 bg-slate-50/70 text-slate-700 dark:border-slate-800 dark:bg-slate-950/60 dark:text-slate-300';
              let statusLabel = '';
              if (hasAbsent) {
                boxTone = 'border-rose-300 bg-rose-50 text-rose-900 dark:border-rose-800 dark:bg-rose-950/40 dark:text-rose-200';
                statusLabel = 'ABSENT';
              } else if (hasLate) {
                boxTone = 'border-amber-300 bg-amber-50 text-amber-900 dark:border-amber-800 dark:bg-amber-950/40 dark:text-amber-200';
                statusLabel = 'LATE';
              } else if (hasExcused) {
                boxTone = 'border-blue-300 bg-blue-50 text-blue-900 dark:border-blue-800 dark:bg-blue-950/40 dark:text-blue-200';
                statusLabel = 'EXCUSED';
              } else if (hasPresent) {
                boxTone = 'border-emerald-300 bg-emerald-50 text-emerald-900 dark:border-emerald-800 dark:bg-emerald-950/40 dark:text-emerald-200';
                statusLabel = 'PRESENT';
              }

              return (
                <div
                  key={cell.dateIso}
                  className={`flex h-14 flex-col justify-between rounded-xl border p-1.5 text-[10px] ${boxTone}`}
                >
                  <span className="font-mono font-bold tabular-nums">{cell.dayNum}</span>
                  {statusLabel && <span className="truncate font-semibold">{statusLabel}</span>}
                </div>
              );
            })}
          </div>
        </div>

        <div className="rounded-2xl border border-slate-200 bg-white p-5 lg:col-span-4 dark:border-slate-800 dark:bg-slate-900">
          <h3 className="font-display text-base font-bold text-slate-900 dark:text-white">
            Attendance Proportion
          </h3>
          <div className="mt-4">
            <ClassicProportionPieChart
              title="Attendance Proportion"
              slices={pieSlices}
              emptyText="No attendance records logged yet."
            />
          </div>
        </div>
      </div>

      {/* Class Breakdown + Absence Excuse Form */}
      <div className="grid gap-6 lg:grid-cols-12">
        <div className="rounded-2xl border border-slate-200 bg-white p-5 lg:col-span-6 dark:border-slate-800 dark:bg-slate-900">
          <h3 className="font-display text-base font-bold text-slate-900 dark:text-white">
            Class-by-Class Attendance Breakdown
          </h3>
          <div className="mt-3 overflow-x-auto">
            <table className="w-full text-left text-xs">
              <thead>
                <tr className="border-b border-slate-200 text-slate-500 dark:border-slate-800">
                  <th className="py-2 pr-3 font-semibold">Class</th>
                  <th className="py-2 pr-3 font-semibold tabular-nums">Present</th>
                  <th className="py-2 pr-3 font-semibold tabular-nums">Late</th>
                  <th className="py-2 pr-3 font-semibold tabular-nums">Excused</th>
                  <th className="py-2 font-semibold tabular-nums">Absent</th>
                </tr>
              </thead>
              <tbody>
                {classBreakdown.map((row) => (
                  <tr key={row.className} className="border-b border-slate-100 dark:border-slate-800/60">
                    <td className="py-2.5 pr-3 font-semibold text-slate-900 dark:text-white">{row.className}</td>
                    <td className="py-2.5 pr-3 tabular-nums text-emerald-700 dark:text-emerald-400">{row.present}</td>
                    <td className="py-2.5 pr-3 tabular-nums text-amber-700 dark:text-amber-400">{row.late}</td>
                    <td className="py-2.5 pr-3 tabular-nums text-blue-700 dark:text-blue-400">{row.excused}</td>
                    <td className="py-2.5 tabular-nums text-rose-700 dark:text-rose-400">{row.absent}</td>
                  </tr>
                ))}
                {classBreakdown.length === 0 && (
                  <tr>
                    <td colSpan={5} className="py-6 text-center text-slate-500">
                      No class attendance sessions recorded yet.
                    </td>
                  </tr>
                )}
              </tbody>
            </table>
          </div>
        </div>

        <div className="space-y-4 rounded-2xl border border-slate-200 bg-white p-5 lg:col-span-6 dark:border-slate-800 dark:bg-slate-900">
          <h3 className="font-display text-base font-bold text-slate-900 dark:text-white">
            Submit Absence or Late Excuse Notice
          </h3>
          <form onSubmit={handleSubmitExcuse} className="space-y-3 text-xs">
            <div className="grid gap-3 sm:grid-cols-2">
              <label className="space-y-1">
                <span className="font-semibold text-slate-600 dark:text-slate-300">Date of Absence / Delay</span>
                <input
                  type="date"
                  value={absenceDate}
                  onChange={(e) => setAbsenceDate(e.target.value)}
                  className="w-full rounded-xl border border-slate-200 px-3 py-2 font-mono tabular-nums dark:border-slate-700 dark:bg-slate-950"
                />
              </label>
              <label className="space-y-1">
                <span className="font-semibold text-slate-600 dark:text-slate-300">Notice Category</span>
                <select
                  value={excuseCategory}
                  onChange={(e) => setExcuseCategory(e.target.value as 'ABSENCE_NOTICE' | 'MEETING_REQUEST')}
                  className="w-full rounded-xl border border-slate-200 px-3 py-2 dark:border-slate-700 dark:bg-slate-950"
                >
                  <option value="ABSENCE_NOTICE">Absence / Late Excuse Notice</option>
                  <option value="MEETING_REQUEST">Follow-Up Attendance Meeting</option>
                </select>
              </label>
            </div>
            <input
              value={excuseSubject}
              onChange={(e) => setExcuseSubject(e.target.value)}
              placeholder="Subject line"
              className="w-full rounded-xl border border-slate-200 px-3 py-2 dark:border-slate-700 dark:bg-slate-950"
            />
            <textarea
              rows={3}
              value={excuseReason}
              onChange={(e) => setExcuseReason(e.target.value)}
              placeholder="Explain the absence, medical appointment, or arrival time for the Attendance Office..."
              className="w-full rounded-xl border border-slate-200 p-3 dark:border-slate-700 dark:bg-slate-950"
            />
            <button
              type="submit"
              disabled={submittingExcuse}
              className={`inline-flex items-center gap-1.5 rounded-xl px-4 py-2 font-semibold text-white disabled:opacity-50 ${palette.primaryBg}`}
            >
              <Send className="h-3.5 w-3.5" />
              <span>{submittingExcuse ? 'Sending Notice...' : 'Send Notice to Staff'}</span>
            </button>
          </form>

          {absenceNotices.length > 0 && (
            <div className="space-y-2 border-t border-slate-100 pt-3 dark:border-slate-800">
              <div className="text-[11px] font-bold uppercase tracking-wider text-slate-400">
                Submitted Absence Thread ({absenceNotices.length})
              </div>
              {absenceNotices.map((m) => (
                <div
                  key={m.id}
                  className="rounded-xl border border-slate-200/80 bg-slate-50/70 p-2.5 text-xs dark:border-slate-800 dark:bg-slate-950/60"
                >
                  <div className="flex items-center justify-between gap-2 font-semibold text-slate-900 dark:text-white">
                    <span>
                      {m.senderName} ({m.senderRole}) · {m.subject || 'Notice'}
                    </span>
                    {m.absenceDate && <span className="font-mono text-[11px] tabular-nums">{m.absenceDate}</span>}
                  </div>
                  <p className="mt-1 text-slate-600 dark:text-slate-300">{m.text}</p>
                </div>
              ))}
            </div>
          )}
        </div>
      </div>

      {/* Recorded Late / Excused / Absence Reasons & Alerts */}
      {childAttendance.some((r) => r.status !== 'PRESENT' || r.reasonCategory || r.reasonNote) && (
        <div className="rounded-2xl border border-slate-200 bg-white p-5 dark:border-slate-800 dark:bg-slate-900">
          <h3 className="font-display text-base font-bold text-slate-900 dark:text-white">
            Recorded Late / Excused Reasons &amp; Parent Alerts
          </h3>
          <div className="mt-3 space-y-2 text-xs">
            {childAttendance
              .filter((r) => r.status !== 'PRESENT' || r.reasonCategory || r.reasonNote)
              .sort((a, b) => b.sessionDate.localeCompare(a.sessionDate))
              .slice(0, 12)
              .map((r) => (
                <div
                  key={r.id}
                  className="flex flex-wrap items-center justify-between gap-2 rounded-xl border border-slate-200/80 bg-slate-50/70 px-3.5 py-2.5 dark:border-slate-800 dark:bg-slate-950/60"
                >
                  <div>
                    <div className="font-semibold text-slate-900 dark:text-white">
                      {r.className || 'Enrolled Class'} · {r.status}
                      {r.reasonCategory ? ` · ${r.reasonCategory.replace(/_/g, ' ')}` : ''}
                    </div>
                    {r.reasonNote && (
                      <p className="mt-0.5 text-slate-600 dark:text-slate-300">{r.reasonNote}</p>
                    )}
                  </div>
                  <div className="text-right font-mono text-[11px] text-slate-500 tabular-nums">
                    <div>{r.sessionDate}</div>
                    {r.parentNotifiedAt && (
                      <div className="text-emerald-600 dark:text-emerald-400">
                        Alerted {new Date(r.parentNotifiedAt).toLocaleDateString()}
                      </div>
                    )}
                  </div>
                </div>
              ))}
          </div>
        </div>
      )}
    </div>
  );
};

// ---------------------------------------------------------------------------
// 3. Parent Read-Only Grades, Gradebook Matrix & Official Transcripts
// ---------------------------------------------------------------------------
export const ParentGradesView: React.FC<
  ModuleContextProps & {
    classes: SchoolClass[];
    enrollments: Enrollment[];
    gradebooks: Gradebook[];
    grades: GradeRecord[];
    submissions: Submission[];
    attendanceRecords: AttendanceRecord[];
    promotions: GraderPromotion[];
    transcripts: TranscriptRecord[];
    linkedStudentSummaries: ParentLinkedStudentSummary[];
  }
> = ({
  user,
  palette,
  classes,
  enrollments,
  gradebooks,
  grades,
  submissions,
  attendanceRecords,
  promotions,
  transcripts,
  linkedStudentSummaries,
}) => {
  const childrenList = useMemo(
    () =>
      buildLinkedChildren(
        user.linkedStudentIds,
        linkedStudentSummaries,
        enrollments,
        grades,
        attendanceRecords
      ),
    [user.linkedStudentIds, linkedStudentSummaries, enrollments, grades, attendanceRecords]
  );

  const [selectedChildId, setSelectedChildId] = useState<string>(
    () => childrenList[0]?.studentId || user.linkedStudentIds?.[0] || ''
  );
  const activeChildId = childrenList.some((c) => c.studentId === selectedChildId)
    ? selectedChildId
    : childrenList[0]?.studentId || '';
  const activeChild = childrenList.find((c) => c.studentId === activeChildId) || null;

  const childGrades = useMemo(
    () => grades.filter((g) => !activeChildId || g.studentId === activeChildId),
    [grades, activeChildId]
  );

  const childSubmissions = useMemo(
    () => submissions.filter((s) => !activeChildId || s.studentId === activeChildId),
    [submissions, activeChildId]
  );

  const childPromotions = useMemo(
    () => promotions.filter((p) => !activeChildId || p.studentId === activeChildId),
    [promotions, activeChildId]
  );

  const childTranscripts = useMemo(
    () => transcripts.filter((t) => !activeChildId || t.studentId === activeChildId),
    [transcripts, activeChildId]
  );

  const avgPct = useMemo(() => {
    if (childGrades.length === 0) return null;
    const sum = childGrades.reduce((acc, g) => acc + (g.score / Math.max(1, g.maxScore)) * 100, 0);
    return Math.round(sum / childGrades.length);
  }, [childGrades]);

  const distributionSlices = useMemo<ProportionPieSlice[]>(() => {
    let mastery = 0;
    let proficient = 0;
    let developing = 0;
    childGrades.forEach((g) => {
      const pct = (g.score / Math.max(1, g.maxScore)) * 100;
      if (pct >= 80) mastery += 1;
      else if (pct >= 65) proficient += 1;
      else developing += 1;
    });
    return [
      { label: 'Mastery (80%+)', value: mastery, color: '#10B981' },
      { label: 'Proficient (65–79%)', value: proficient, color: '#6366F1' },
      { label: 'Needs Support (<65%)', value: developing, color: '#F59E0B' },
    ].filter((s) => s.value > 0);
  }, [childGrades]);

  const resolveClassName = (classId: string) =>
    classes.find((c) => c.id === classId)?.name || 'Enrolled Course';

  return (
    <div className="space-y-6">
      <TabHeroBanner
        scene="gradebook_studio"
        eyebrow="Read-Only Academic Record"
        title="Enrolled Student Grades & Official Gradebook"
        subtitle="Inspect weighted class gradebooks, graded homework feedback, term promotions, and SHA-256 verified transcripts (read-only)."
        actions={
          <button
            type="button"
            onClick={() =>
              printReportPdf(`${activeChild?.studentName || 'Student'} Official Gradebook Report`)
            }
            className={`inline-flex items-center gap-1.5 rounded-xl px-3.5 py-2 text-xs font-semibold text-white ${palette.primaryBg}`}
          >
            <Printer className="h-3.5 w-3.5" />
            <span>Print / Save PDF Report</span>
          </button>
        }
      />

      <ChildSelectorBar
        childrenList={childrenList}
        selectedChildId={activeChildId}
        onSelect={setSelectedChildId}
        schoolName={user.schoolName}
      />

      {/* Read-Only KPI Summary */}
      <div className="grid gap-4 lg:grid-cols-12">
        <div className="grid gap-4 sm:grid-cols-3 lg:col-span-8">
          <div className="rounded-2xl border border-slate-200 bg-white p-4 dark:border-slate-800 dark:bg-slate-900">
            <div className="text-[11px] font-bold uppercase tracking-wider text-slate-400">
              Mean Score
            </div>
            <div className="mt-1 font-display text-2xl font-bold tabular-nums text-purple-700 dark:text-purple-400">
              {avgPct !== null ? `${avgPct}% (${computeLetterGrade(avgPct)})` : 'No marks yet'}
            </div>
          </div>

          <div className="rounded-2xl border border-slate-200 bg-white p-4 dark:border-slate-800 dark:bg-slate-900">
            <div className="text-[11px] font-bold uppercase tracking-wider text-slate-400">
              Recorded Assessments
            </div>
            <div className="mt-1 font-display text-2xl font-bold tabular-nums text-slate-900 dark:text-white">
              {childGrades.length}
            </div>
          </div>

          <div className="rounded-2xl border border-slate-200 bg-white p-4 dark:border-slate-800 dark:bg-slate-900">
            <div className="text-[11px] font-bold uppercase tracking-wider text-slate-400">
              Verified Transcripts
            </div>
            <div className="mt-1 font-display text-2xl font-bold tabular-nums text-emerald-700 dark:text-emerald-400">
              {childTranscripts.length}
            </div>
          </div>
        </div>

        <div className="rounded-2xl border border-slate-200 bg-white p-4 lg:col-span-4 dark:border-slate-800 dark:bg-slate-900">
          <ClassicProportionPieChart
            title="Grade Tiers"
            slices={distributionSlices}
            emptyText="Grade distribution will appear once marks are posted."
          />
        </div>
      </div>

      {/* Published Gradebooks Matrix (Read-Only) */}
      <div className="rounded-2xl border border-slate-200 bg-white p-5 dark:border-slate-800 dark:bg-slate-900">
        <div className="flex items-center justify-between gap-2">
          <div>
            <h3 className="font-display text-base font-bold text-slate-900 dark:text-white">
              Class Weighted Gradebooks (Read-Only)
            </h3>
            <p className="text-xs text-slate-500 dark:text-slate-400">
              Weighted columns published by teachers for {activeChild?.studentName || 'your linked student'}.
            </p>
          </div>
          <span className="inline-flex items-center gap-1 rounded-lg border border-slate-200 bg-slate-50 px-2.5 py-1 text-[11px] font-semibold text-slate-600 dark:border-slate-700 dark:bg-slate-800 dark:text-slate-300">
            <Lock className="h-3 w-3" />
            <span>Read-Only</span>
          </span>
        </div>

        <div className="mt-4 space-y-4">
          {gradebooks.map((gb) => {
            const cols = gb.workColumns || [];
            let weightedSum = 0;
            let weightTotal = 0;
            const columnResults = cols.map((col) => {
              const matched = childGrades.find(
                (g) =>
                  g.gradebookId === gb.id &&
                  (g.workColumnId === col.id || g.assessmentId === col.id)
              );
              const pct = matched ? Math.round((matched.score / Math.max(1, matched.maxScore)) * 100) : null;
              if (pct !== null) {
                const w = Number(col.weightPct) || 0;
                weightedSum += pct * w;
                weightTotal += w;
              }
              return { col, matched, pct };
            });
            const overallPct =
              weightTotal > 0 ? Math.round(weightedSum / weightTotal) : null;

            return (
              <div
                key={gb.id}
                className="rounded-xl border border-slate-200/90 bg-slate-50/70 p-4 dark:border-slate-800 dark:bg-slate-950/60"
              >
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <div>
                    <div className="font-display text-sm font-bold text-slate-900 dark:text-white">
                      {gb.title} · {gb.className}
                    </div>
                    <div className="text-[11px] text-slate-500">
                      Instructor: {gb.createdByName} {gb.termLabel ? `· ${gb.termLabel}` : ''}
                    </div>
                  </div>
                  <div className="font-display text-sm font-bold tabular-nums text-purple-700 dark:text-purple-400">
                    Weighted Avg: {overallPct !== null ? `${overallPct}% (${computeLetterGrade(overallPct)})` : 'Pending'}
                  </div>
                </div>

                {cols.length > 0 && (
                  <div className="mt-3 grid gap-2 sm:grid-cols-2 lg:grid-cols-4">
                    {columnResults.map(({ col, matched, pct }) => (
                      <div
                        key={col.id}
                        className="rounded-lg border border-slate-200 bg-white p-2.5 text-xs dark:border-slate-800 dark:bg-slate-900"
                      >
                        <div className="truncate font-semibold text-slate-900 dark:text-white">{col.title}</div>
                        <div className="mt-0.5 text-[10px] text-slate-500">
                          {col.category} · Weight {col.weightPct}%
                        </div>
                        <div className="mt-1.5 font-mono text-xs font-bold tabular-nums text-slate-800 dark:text-slate-100">
                          {matched ? `${matched.score}/${matched.maxScore} (${pct}%)` : 'Not graded yet'}
                        </div>
                      </div>
                    ))}
                  </div>
                )}
              </div>
            );
          })}
          {gradebooks.length === 0 && (
            <p className="py-4 text-center text-xs text-slate-500 dark:text-slate-400">
              No weighted gradebooks published for this school term yet.
            </p>
          )}
        </div>
      </div>

      {/* Assessment Grades & Homework Feedback */}
      <div className="grid gap-6 lg:grid-cols-12">
        <div className="rounded-2xl border border-slate-200 bg-white p-5 lg:col-span-7 dark:border-slate-800 dark:bg-slate-900">
          <h3 className="font-display text-base font-bold text-slate-900 dark:text-white">
            Assessment &amp; Assignment Marks ({childGrades.length})
          </h3>
          <div className="mt-3 overflow-x-auto">
            <table className="w-full text-left text-xs">
              <thead>
                <tr className="border-b border-slate-200 text-slate-500 dark:border-slate-800">
                  <th className="py-2 pr-3 font-semibold">Assessment</th>
                  <th className="py-2 pr-3 font-semibold">Course</th>
                  <th className="py-2 pr-3 font-semibold tabular-nums">Score</th>
                  <th className="py-2 font-semibold">Remarks</th>
                </tr>
              </thead>
              <tbody>
                {childGrades.map((g) => {
                  const pct = Math.round((g.score / Math.max(1, g.maxScore)) * 100);
                  return (
                    <tr key={g.id} className="border-b border-slate-100 dark:border-slate-800/60">
                      <td className="py-2.5 pr-3 font-semibold text-slate-900 dark:text-white">
                        {g.assessmentTitle || 'Assessment'}
                      </td>
                      <td className="py-2.5 pr-3 text-slate-600 dark:text-slate-300">
                        {resolveClassName(g.classId)}
                      </td>
                      <td className="py-2.5 pr-3 font-mono font-bold tabular-nums text-purple-700 dark:text-purple-400">
                        {g.score}/{g.maxScore} ({pct}% · {g.letterGrade || computeLetterGrade(pct)})
                      </td>
                      <td className="py-2.5 text-slate-500 dark:text-slate-400">{g.remarks || '—'}</td>
                    </tr>
                  );
                })}
                {childGrades.length === 0 && (
                  <tr>
                    <td colSpan={4} className="py-6 text-center text-slate-500">
                      No published assessment scores for {activeChild?.studentName || 'this student'} yet.
                    </td>
                  </tr>
                )}
              </tbody>
            </table>
          </div>
        </div>

        <div className="space-y-4 rounded-2xl border border-slate-200 bg-white p-5 lg:col-span-5 dark:border-slate-800 dark:bg-slate-900">
          <h3 className="font-display text-base font-bold text-slate-900 dark:text-white">
            Graded Homework &amp; Promotions
          </h3>
          <div className="space-y-2.5 text-xs">
            {childSubmissions.slice(0, 6).map((s) => (
              <div
                key={s.id}
                className="rounded-xl border border-slate-200/80 bg-slate-50/70 p-3 dark:border-slate-800 dark:bg-slate-950/60"
              >
                <div className="flex items-center justify-between gap-2 font-semibold text-slate-900 dark:text-white">
                  <span>{resolveClassName(s.classId)}</span>
                  <span className="font-mono tabular-nums text-emerald-700 dark:text-emerald-400">
                    {typeof s.score === 'number' ? `Score: ${s.score}` : s.status}
                  </span>
                </div>
                {s.feedback && (
                  <p className="mt-1 text-slate-600 dark:text-slate-300">Feedback: {s.feedback}</p>
                )}
              </div>
            ))}
            {childSubmissions.length === 0 && (
              <p className="text-slate-500 dark:text-slate-400">No homework submissions logged yet.</p>
            )}
          </div>

          {childPromotions.length > 0 && (
            <div className="space-y-2 border-t border-slate-100 pt-3 text-xs dark:border-slate-800">
              <div className="font-bold text-slate-900 dark:text-white">Cohort Promotion Status</div>
              {childPromotions.map((p) => (
                <div key={p.id} className="rounded-xl border border-slate-200 p-2.5 dark:border-slate-800">
                  <div className="font-semibold text-slate-900 dark:text-white">
                    {p.fromGrade} → {p.toGrade} ({p.termName}) · {p.decisionStatus}
                  </div>
                  <div className="mt-0.5 font-mono text-[11px] tabular-nums text-slate-500">
                    GPA {p.gpaAverage.toFixed(2)} · {p.avgPercent}%
                  </div>
                </div>
              ))}
            </div>
          )}
        </div>
      </div>

      {/* Verified SHA-256 Official Transcripts */}
      {childTranscripts.length > 0 && (
        <div className="rounded-2xl border border-slate-200 bg-white p-5 dark:border-slate-800 dark:bg-slate-900">
          <h3 className="font-display text-base font-bold text-slate-900 dark:text-white">
            Official Tamper-Evident Transcripts ({childTranscripts.length})
          </h3>
          <div className="mt-3 grid gap-4 md:grid-cols-2">
            {childTranscripts.map((t) => {
              let courses: Array<{ course?: string; pct?: number; grade?: string }> = [];
              try {
                const parsed = JSON.parse(t.courseBreakdownJson);
                if (Array.isArray(parsed)) courses = parsed;
              } catch {
                courses = [];
              }
              return (
                <div
                  key={t.id}
                  className="rounded-xl border border-slate-200 bg-slate-50/70 p-4 text-xs dark:border-slate-800 dark:bg-slate-950/60"
                >
                  <div className="flex items-start justify-between gap-2">
                    <div>
                      <div className="font-display text-sm font-bold text-slate-900 dark:text-white">
                        {t.termName} · {t.academicYear}
                      </div>
                      <div className="text-[11px] text-slate-500">
                        {t.schoolName} · Grade {t.gradeLevel}
                      </div>
                    </div>
                    <span className="font-mono text-sm font-bold tabular-nums text-purple-700 dark:text-purple-400">
                      GPA {t.gpa.toFixed(2)} ({t.avgPercent}%)
                    </span>
                  </div>
                  {courses.length > 0 && (
                    <div className="mt-3 space-y-1 border-t border-slate-200 pt-2 dark:border-slate-800">
                      {courses.map((c, idx) => (
                        <div key={idx} className="flex justify-between">
                          <span>{c.course || 'Course'}</span>
                          <span className="font-mono tabular-nums font-semibold">
                            {c.pct ?? '--'}% {c.grade || ''}
                          </span>
                        </div>
                      ))}
                    </div>
                  )}
                  <div className="mt-3 font-mono text-[10px] text-slate-400">
                    SHA-256 Digest: {t.verificationDigest.slice(0, 20)}... {t.locked ? '· LOCKED' : ''}
                  </div>
                </div>
              );
            })}
          </div>
        </div>
      )}
    </div>
  );
};

// ---------------------------------------------------------------------------
// 4. Parent Private AI & Inspirational AI Advisor
// ---------------------------------------------------------------------------
export const ParentPrivateAiView: React.FC<
  ModuleContextProps & {
    permissions: EffectivePermissions;
    enrollments: Enrollment[];
    grades: GradeRecord[];
    assessments: Assessment[];
    attendanceRecords: AttendanceRecord[];
    aiChats: ParentAiChatMessage[];
    creations?: AIStudioCreation[];
    linkedStudentSummaries: ParentLinkedStudentSummary[];
  }
> = ({
  user,
  palette,
  notify,
  permissions,
  enrollments,
  grades,
  assessments,
  attendanceRecords,
  aiChats,
  creations = [],
  linkedStudentSummaries,
}) => {
  const childrenList = useMemo(
    () =>
      buildLinkedChildren(
        user.linkedStudentIds,
        linkedStudentSummaries,
        enrollments,
        grades,
        attendanceRecords
      ),
    [user.linkedStudentIds, linkedStudentSummaries, enrollments, grades, attendanceRecords]
  );

  const [selectedChildId, setSelectedChildId] = useState<string>(
    () => childrenList[0]?.studentId || user.linkedStudentIds?.[0] || ''
  );
  const activeChildId = childrenList.some((c) => c.studentId === selectedChildId)
    ? selectedChildId
    : childrenList[0]?.studentId || '';
  const activeChild = childrenList.find((c) => c.studentId === activeChildId) || null;

  const [mode, setMode] = useState<ParentAiMode | 'CREATE_IMAGE'>('PROGRESS_COACH');
  const [prompt, setPrompt] = useState('');
  const [ephemeralOnly, setEphemeralOnly] = useState(false);
  const [busy, setBusy] = useState(false);
  const [writingText, setWritingText] = useState('');
  const [aiError, setAiError] = useState<string | null>(null);
  const [lastPrompt, setLastPrompt] = useState('');
  const [localSessionChats, setLocalSessionChats] = useState<
    Array<{
      id: string;
      mode: ParentAiMode;
      prompt: string;
      replyMarkdown: string;
      quoteText?: string;
      actionTips?: string[];
      studentName?: string;
    }>
  >([]);

  const childGrades = useMemo(
    () => grades.filter((g) => !activeChildId || g.studentId === activeChildId),
    [grades, activeChildId]
  );
  const childAttendance = useMemo(
    () => attendanceRecords.filter((r) => !activeChildId || r.studentId === activeChildId),
    [attendanceRecords, activeChildId]
  );

  const attendancePct = useMemo(() => {
    if (childAttendance.length === 0) return 100;
    const attended = childAttendance.filter((r) => r.status === 'PRESENT' || r.status === 'LATE').length;
    return Math.round((attended / childAttendance.length) * 100);
  }, [childAttendance]);

  const starters: Record<ParentAiMode, string[]> = {
    PROGRESS_COACH: [
      'Summarize my child’s academic momentum and attendance this term.',
      'Which subjects deserve gentle encouragement at home this week?',
      'Suggest a calm 30-minute evening study routine.',
    ],
    HOMEWORK_HELPER: [
      'Give me guiding questions to help with tonight’s STEM homework without giving away answers.',
      'How can I explain difficult algebra or science concepts patiently?',
      'Help break down project planning steps for a 20-minute focus session.',
    ],
    DAILY_INSPIRATION: [
      'Share an uplifting daily quote and encouraging mindset ritual for our family.',
      'My child felt discouraged after a quiz — inspire an encouraging dinner-table conversation.',
      'Give a joyful morning reflection for resilience and curiosity.',
    ],
  };

  const handleAskAdvisor = async (customPrompt?: string) => {
    if (mode === 'CREATE_IMAGE') return;
    const q = (customPrompt ?? prompt).trim();
    if (!q) {
      notify('Enter a prompt or pick a starter card first.', 'error');
      return;
    }
    setBusy(true);
    setWritingText('');
    setAiError(null);
    setLastPrompt(q);
    try {
      const recentGradesSummary =
        childGrades
          .slice(0, 12)
          .map((g) => `${g.assessmentTitle || 'Assessment'}: ${g.score}/${g.maxScore}`)
          .join('; ') || 'No published scores yet';
      const upcomingDeadlines =
        assessments
          .filter((a) => a.published && a.scheduledDate >= todayIso())
          .slice(0, 6)
          .map((a) => `${a.title} (${a.scheduledDate})`)
          .join('; ') || 'No upcoming scheduled tests';

      const res = await callServerAIStreamWithResult<{
        mode: ParentAiMode;
        replyMarkdown: string;
        quoteText: string;
        actionTips: string[];
      }>(
        '/api/ai/parent-advisor',
        {
          mode,
          prompt: q,
          studentId: activeChildId,
          studentName: activeChild?.studentName || 'Linked Student',
          gradeLevel: activeChild?.gradeLevel || '',
          attendancePct,
          recentGradesSummary,
          upcomingDeadlines,
          history: [...localSessionChats, ...aiChats]
            .slice(-4)
            .map((h) => ({ role: 'user', text: h.prompt })),
        },
        {
          taskLabel: 'Writing private family coaching...',
          onWriting: (acc) => setWritingText(acc),
        }
      );

      if (ephemeralOnly || user.parentVerifiedByAdmin !== true) {
        setLocalSessionChats((prev) => [
          {
            id: `ephemeral_${Date.now()}`,
            mode: res.mode,
            prompt: q,
            replyMarkdown: res.actionTips?.length
              ? `${cleanAiPlainText(res.replyMarkdown)}\n\nAction Steps:\n${res.actionTips.map((t) => `- ${cleanAiPlainText(t)}`).join('\n')}`
              : cleanAiPlainText(res.replyMarkdown),
            quoteText: res.quoteText,
            actionTips: res.actionTips,
            studentName: activeChild?.studentName,
          },
          ...prev,
        ]);
      } else {
        try {
          await createParentAiChat(user, {
            mode: res.mode,
            prompt: q,
            replyMarkdown: res.actionTips?.length
              ? `${cleanAiPlainText(res.replyMarkdown)}\n\nAction Steps:\n${res.actionTips.map((t) => `- ${cleanAiPlainText(t)}`).join('\n')}`
              : cleanAiPlainText(res.replyMarkdown),
            studentId: activeChildId,
            studentName: activeChild?.studentName,
            quoteText: res.quoteText,
          });
        } catch {
          setLocalSessionChats((prev) => [
            {
              id: `ephemeral_${Date.now()}`,
              mode: res.mode,
              prompt: q,
              replyMarkdown: cleanAiPlainText(res.replyMarkdown),
              quoteText: res.quoteText,
              actionTips: res.actionTips,
              studentName: activeChild?.studentName,
            },
            ...prev,
          ]);
        }
      }
      if (!customPrompt) setPrompt('');
      notify(
        ephemeralOnly || user.parentVerifiedByAdmin !== true
          ? 'Inspiration response ready.'
          : 'Saved to your private Parent AI log.',
        'success'
      );
    } catch (err: unknown) {
      const msg = err instanceof Error ? err.message : 'Parent AI Advisor request failed.';
      setAiError(msg);
      notify(msg, 'error');
    } finally {
      setBusy(false);
    }
  };

  const combinedChats = [
    ...localSessionChats.map((c) => ({ ...c, isEphemeral: true })),
    ...aiChats.map((c) => ({ ...c, actionTips: [] as string[], isEphemeral: false })),
  ];

  return (
    <div className="space-y-6">
      <TabHeroBanner
        scene="teaching"
        eyebrow="Owner-Private Gemini Advisor"
        title="Private Parent AI & Daily Inspirational Coach"
        subtitle="Child-scoped progress insights, Socratic homework coaching, and uplifting family reflections stored strictly in your private parent space."
      />

      {!permissions.canUseParentAi && (
        <div className="rounded-2xl border border-amber-200 bg-amber-50 p-4 text-xs text-amber-900 dark:border-amber-900/50 dark:bg-amber-950/30 dark:text-amber-200">
          Parent Advisor AI is disabled by your school policy or Admin AI Privilege configuration.
        </div>
      )}

      <ChildSelectorBar
        childrenList={childrenList}
        selectedChildId={activeChildId}
        onSelect={setSelectedChildId}
        schoolName={user.schoolName}
      />

      {/* Mode Switcher & Ephemeral Privacy Switch */}
      <div className="flex flex-wrap items-center justify-between gap-3 rounded-2xl border border-slate-200 bg-white p-4 text-xs dark:border-slate-800 dark:bg-slate-900">
        <div className="flex flex-wrap gap-2">
          {(
            [
              { id: 'PROGRESS_COACH', label: 'Progress Coach', icon: Sparkles },
              { id: 'HOMEWORK_HELPER', label: 'Homework Support', icon: BookOpen },
              { id: 'DAILY_INSPIRATION', label: 'Daily Inspirational AI', icon: Heart },
              { id: 'CREATE_IMAGE', label: 'Create Image (Free)', icon: ImageIcon },
            ] as const
          ).map((m) => (
            <button
              key={m.id}
              type="button"
              onClick={() => setMode(m.id)}
              className={`inline-flex items-center gap-1.5 whitespace-nowrap shrink-0 rounded-xl px-3.5 py-2 font-semibold transition ${
                mode === m.id
                  ? `${palette.primaryBg} text-white`
                  : 'border border-slate-200 bg-slate-50 text-slate-700 hover:bg-slate-100 dark:border-slate-700 dark:bg-slate-800 dark:text-slate-200'
              }`}
            >
              <m.icon className="h-3.5 w-3.5" />
              <span>{m.label}</span>
            </button>
          ))}
        </div>

        {mode !== 'CREATE_IMAGE' && (
          <label className="flex cursor-pointer items-center gap-2 font-semibold text-slate-700 dark:text-slate-300">
            <input
              type="checkbox"
              checked={ephemeralOnly}
              onChange={(e) => setEphemeralOnly(e.target.checked)}
            />
            <span>Ephemeral Session-Only (Do Not Save)</span>
          </label>
        )}
      </div>

      {mode === 'CREATE_IMAGE' ? (
        <CreateImageStudioPanel
          user={user}
          palette={palette}
          notify={notify}
          creations={creations}
        />
      ) : (
        <>
          {/* Prompt Composer + Starters */}
          <div className="rounded-2xl border border-slate-200 bg-white p-5 space-y-4 dark:border-slate-800 dark:bg-slate-900">
            <div className="flex flex-wrap gap-2">
              {starters[mode].map((s) => (
                <button
                  key={s}
                  type="button"
                  disabled={busy || !permissions.canUseParentAi}
                  onClick={() => void handleAskAdvisor(s)}
                  className="rounded-xl border border-purple-200 bg-purple-50/70 px-3 py-1.5 text-left text-xs font-medium text-purple-900 hover:bg-purple-100 disabled:opacity-50 dark:border-purple-900/50 dark:bg-purple-950/30 dark:text-purple-200"
                >
                  {s}
                </button>
              ))}
            </div>

            <form
              onSubmit={(e) => {
                e.preventDefault();
                void handleAskAdvisor();
              }}
              className="flex flex-col gap-3 sm:flex-row"
            >
              <input
                value={prompt}
                onChange={(e) => setPrompt(e.target.value)}
                disabled={!permissions.canUseParentAi}
                placeholder={
                  mode === 'DAILY_INSPIRATION'
                    ? 'Ask for an inspiring reflection or parent mindset message...'
                    : 'Ask privately about study habits, homework encouragement, or recent grades...'
                }
                className="flex-1 rounded-xl border border-slate-200 px-3.5 py-2.5 text-xs dark:border-slate-700 dark:bg-slate-950"
              />
              <button
                type="submit"
                disabled={busy || !permissions.canUseParentAi}
                className={`inline-flex items-center justify-center gap-1.5 whitespace-nowrap shrink-0 rounded-xl px-5 py-2.5 text-xs font-semibold text-white disabled:opacity-50 ${palette.primaryBg}`}
              >
                <Sparkles className="h-3.5 w-3.5" />
                <span>{busy ? 'Writing...' : 'Ask Private AI'}</span>
              </button>
            </form>

            <AiWritingStatus
              active={busy}
              writingText={writingText}
              errorText={aiError}
              onRetry={lastPrompt ? () => void handleAskAdvisor(lastPrompt) : undefined}
              label="Writing private family coaching..."
            />
          </div>

      {/* Conversation History */}
      <div className="space-y-4">
        {combinedChats.map((chat) => (
          <div
            key={chat.id}
            className="rounded-2xl border border-slate-200 bg-white p-5 space-y-3 dark:border-slate-800 dark:bg-slate-900"
          >
            <div className="flex flex-wrap items-center justify-between gap-2 border-b border-slate-100 pb-2 text-xs dark:border-slate-800">
              <div className="font-semibold text-slate-900 dark:text-white">
                {chat.mode.replace(/_/g, ' ')} {chat.studentName ? `· ${chat.studentName}` : ''}{' '}
                {chat.isEphemeral ? '· Ephemeral (Not Saved)' : '· Private Saved Log'}
              </div>
              {!chat.isEphemeral && (
                <button
                  type="button"
                  onClick={() => void deleteParentAiChat(chat.id)}
                  className="inline-flex items-center gap-1 text-rose-600 hover:underline dark:text-rose-400"
                >
                  <Trash2 className="h-3.5 w-3.5" />
                  <span>Delete</span>
                </button>
              )}
            </div>
            <div className="rounded-xl bg-slate-50 px-3.5 py-2 text-xs font-semibold text-slate-800 dark:bg-slate-950 dark:text-slate-200">
              You asked: {chat.prompt}
            </div>
            {chat.quoteText && (
              <div className="flex items-start gap-2.5 rounded-xl border border-purple-200 bg-purple-50/70 p-3 text-xs italic text-purple-900 dark:border-purple-900/50 dark:bg-purple-950/30 dark:text-purple-200">
                <Quote className="mt-0.5 h-4 w-4 shrink-0" />
                <span>“{chat.quoteText}”</span>
              </div>
            )}
            <div className="pt-1">
              <FormattedAiResponse text={chat.replyMarkdown} />
            </div>
          </div>
        ))}
        {combinedChats.length === 0 && (
          <IllustratedEmptyState
            scene="ai_tutor"
            title="Start a Private Family Coaching Conversation"
            description="Select a prompt above or write a private question to receive tailored family coaching and daily inspiration."
          />
        )}
      </div>
        </>
      )}
    </div>
  );
};

// ---------------------------------------------------------------------------
// 5. Parent School Calendar, Termly Schedule Plan & Weekly Timetable
// ---------------------------------------------------------------------------
export const ParentCalendarAndTermPlanView: React.FC<
  ModuleContextProps & {
    academicYears: AcademicYear[];
    terms: Term[];
    events: SchoolEvent[];
    assessments: Assessment[];
    timetables: TimetableSlot[];
    reminders: CalendarReminder[];
    enrollments: Enrollment[];
    linkedStudentSummaries: ParentLinkedStudentSummary[];
  }
> = ({
  user,
  palette,
  notify,
  askConfirm,
  academicYears,
  terms,
  events,
  assessments,
  timetables,
  reminders,
  enrollments,
  linkedStudentSummaries,
}) => {
  const [remTitle, setRemTitle] = useState('');
  const [remDate, setRemDate] = useState(todayIso());
  const [remTime, setRemTime] = useState('08:30');
  const [savingRem, setSavingRem] = useState(false);
  const [localTz] = useState(() => user.preferredTimezone || detectLocalTimezone());
  const [partnerTz, setPartnerTz] = useState<string>('Africa/Kigali');

  const holidays = useMemo(() => getRwandaPublicHolidays(new Date().getFullYear()), []);
  const publishedAssessments = useMemo(
    () => assessments.filter((a) => a.published).sort((a, b) => a.scheduledDate.localeCompare(b.scheduledDate)),
    [assessments]
  );

  const enrolledClassIds = useMemo(() => {
    const ids = new Set<string>();
    enrollments.forEach((e) => {
      if ((user.linkedStudentIds || []).includes(e.studentId) && e.status === 'ACTIVE') {
        ids.add(e.classId);
      }
    });
    return ids;
  }, [enrollments, user.linkedStudentIds]);

  const relevantTimetables = useMemo(() => {
    const list = timetables.filter((t) => !user.schoolId || !t.schoolId || t.schoolId === user.schoolId);
    if (enrolledClassIds.size > 0) {
      const childMatched = list.filter((t) => enrolledClassIds.has(t.courseId));
      if (childMatched.length > 0) return childMatched;
    }
    return list;
  }, [timetables, user.schoolId, enrolledClassIds]);

  const handleAddReminder = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!remTitle.trim()) return;
    setSavingRem(true);
    try {
      const triggerAtIso = new Date(`${remDate}T${remTime}:00`).toISOString();
      await createRecord('calendarReminders', {
        ownerId: user.uid,
        title: remTitle.trim().slice(0, 140),
        targetDate: remDate,
        triggerAtIso,
        leadMinutes: 15,
        channelInApp: true,
        channelBrowser: false,
        soundEnabled: true,
        recurrence: 'NONE',
        status: 'SCHEDULED',
      });
      setRemTitle('');
      notify('Family calendar reminder saved.', 'success');
    } catch (err: unknown) {
      notify(err instanceof Error ? err.message : 'Unable to save reminder.', 'error');
    } finally {
      setSavingRem(false);
    }
  };

  const handleSyncEventToGoogle = (ev: SchoolEvent) => {
    askConfirm({
      title: 'Sync Event to Google Calendar',
      description: `Add "${ev.title}" (${ev.date}) to your personal Google Calendar?`,
      confirmLabel: 'Sync to Google Calendar',
      onConfirm: async () => {
        try {
          await connectWorkspaceScopes('calendar');
          await pushEventToGoogleCalendar({
            summary: ev.title,
            date: ev.date,
            endDate: ev.endDate,
            time: ev.time,
            location: ev.location,
            description: ev.description,
          });
          notify(`Added "${ev.title}" to Google Calendar.`, 'success');
        } catch (err: unknown) {
          notify(err instanceof Error ? err.message : 'Google Calendar sync failed.', 'error');
        }
      },
    });
  };

  const handlePushReminderToTasks = (title: string, date: string) => {
    askConfirm({
      title: 'Add to Google Tasks',
      description: `Create a Google Task reminder for "${title}" due on ${date}?`,
      confirmLabel: 'Create Google Task',
      onConfirm: async () => {
        try {
          await connectWorkspaceScopes('tasks');
          await createGoogleTask({
            title,
            dueDate: date,
            notes: `EduPulse Family Calendar · ${user.schoolName || 'Campus'}`,
          });
          notify(`Added "${title}" to Google Tasks.`, 'success');
        } catch (err: unknown) {
          notify(err instanceof Error ? err.message : 'Google Tasks export failed.', 'error');
        }
      },
    });
  };

  return (
    <div className="space-y-6">
      <TabHeroBanner
        scene="calendar"
        eyebrow="Academic Years · Termly Plan · Timetable"
        title="School Calendar & Published Termly Schedule Plan"
        subtitle={`Academic milestones, child timetable slots, upcoming exams, and Google Calendar sync for ${linkedStudentSummaries.map((s) => s.studentName).join(', ') || 'your family'}.`}
      />

      {/* Published Academic Years & Termly Schedule Plan */}
      <div className="rounded-2xl border border-slate-200 bg-white p-5 dark:border-slate-800 dark:bg-slate-900">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <div>
            <h3 className="font-display text-base font-bold text-slate-900 dark:text-white">
              Published Academic Years &amp; Termly Schedule Plan
            </h3>
            <p className="text-xs text-slate-500 dark:text-slate-400">
              Official school-published academic calendar terms and key dates.
            </p>
          </div>
        </div>

        <div className="mt-4 grid gap-4 md:grid-cols-2 lg:grid-cols-3">
          {terms.map((t) => {
            const yr = academicYears.find((y) => y.id === t.academicYearId);
            return (
              <div
                key={t.id}
                className={`rounded-xl border p-4 text-xs ${
                  t.status === 'ACTIVE'
                    ? 'border-purple-300 bg-purple-50/60 dark:border-purple-800 dark:bg-purple-950/30'
                    : 'border-slate-200 bg-slate-50/70 dark:border-slate-800 dark:bg-slate-950/60'
                }`}
              >
                <div className="flex items-center justify-between gap-2">
                  <span className="font-bold text-slate-900 dark:text-white">{t.name}</span>
                  <span className="font-semibold text-purple-700 dark:text-purple-300">{t.status}</span>
                </div>
                {yr && <div className="mt-0.5 text-[11px] text-slate-500">{yr.name}</div>}
                <div className="mt-2 font-mono text-xs tabular-nums text-slate-700 dark:text-slate-300">
                  {t.startDate} → {t.endDate}
                </div>
              </div>
            );
          })}
          {terms.length === 0 && (
            <p className="col-span-full py-4 text-center text-xs text-slate-500">
              Academic term plan dates will appear once published by School Administration.
            </p>
          )}
        </div>
      </div>

      {/* Weekly Child Timetable Grid */}
      <div className="rounded-2xl border border-slate-200 bg-white p-5 dark:border-slate-800 dark:bg-slate-900">
        <div className="flex items-center gap-2">
          <Clock className={`h-4 w-4 ${palette.primaryText}`} />
          <h3 className="font-display text-base font-bold text-slate-900 dark:text-white">
            Weekly Published Class Timetable ({relevantTimetables.length} slots)
          </h3>
        </div>
        <div className="mt-4 grid gap-3 sm:grid-cols-2 lg:grid-cols-3">
          {WEEKDAY_ORDER.map((day) => {
            const slots = relevantTimetables
              .filter((s) => s.dayOfWeek === day.code)
              .sort((a, b) => a.startTime.localeCompare(b.startTime));
            return (
              <div
                key={day.code}
                className="rounded-xl border border-slate-200/80 bg-slate-50/60 p-3 text-xs dark:border-slate-800 dark:bg-slate-950/50"
              >
                <div className="font-display font-bold text-slate-900 dark:text-white">{day.label}</div>
                <div className="mt-2 space-y-2">
                  {slots.map((slot) => (
                    <div
                      key={slot.id}
                      className="rounded-lg border border-slate-200 bg-white p-2.5 dark:border-slate-800 dark:bg-slate-900"
                    >
                      <div className="font-mono text-[11px] font-bold tabular-nums text-purple-700 dark:text-purple-400">
                        {slot.startTime} – {slot.endTime}
                      </div>
                      <div className="font-semibold text-slate-900 dark:text-white">{slot.courseTitle}</div>
                      <div className="text-[11px] text-slate-500">
                        {slot.teacherName} · {slot.room}
                      </div>
                    </div>
                  ))}
                  {slots.length === 0 && (
                    <p className="text-[11px] text-slate-400">No timetable periods listed.</p>
                  )}
                </div>
              </div>
            );
          })}
        </div>
      </div>

      {/* School Events + Exams + Personal Parent Reminders */}
      <div className="grid gap-6 lg:grid-cols-12">
        <div className="space-y-4 rounded-2xl border border-slate-200 bg-white p-5 lg:col-span-7 dark:border-slate-800 dark:bg-slate-900">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <h3 className="font-display text-base font-bold text-slate-900 dark:text-white">
              Campus Events, Assessments &amp; Holidays
            </h3>
            <div className="flex items-center gap-1.5 text-[11px]">
              <Globe className="h-3.5 w-3.5 text-blue-600" />
              <span className="text-slate-500">School Zone:</span>
              <select
                value={partnerTz}
                onChange={(e) => setPartnerTz(e.target.value)}
                className="rounded-lg border border-slate-200 bg-white px-2 py-1 text-[11px] dark:border-slate-700 dark:bg-slate-950"
              >
                {GLOBAL_PARTNER_TIMEZONES.map((tz) => (
                  <option key={tz.id} value={tz.id}>
                    {tz.label}
                  </option>
                ))}
              </select>
            </div>
          </div>
          <div className="space-y-2.5 text-xs">
            {events.map((ev) => {
              const dual = formatDualTimezone(ev.date, ev.time, ev.hostTimezone || partnerTz, localTz);
              return (
              <div
                key={ev.id}
                className="flex flex-wrap items-center justify-between gap-2 rounded-xl border border-slate-200/80 bg-slate-50/70 p-3 dark:border-slate-800 dark:bg-slate-950/60"
              >
                <div className="min-w-0">
                  <div className="font-semibold text-slate-900 dark:text-white">{ev.title}</div>
                  <div className="text-[11px] text-slate-500 tabular-nums">
                    {ev.date} {ev.time ? `· ${ev.time}` : ''} · {ev.location} ({ev.category})
                  </div>
                  <div className="mt-0.5 font-mono text-[10px] tabular-nums text-blue-700 dark:text-blue-300">
                    Your Time ({localTz}): {dual.localLabel}
                    {dual.hostLabel ? ` · School (${partnerTz}): ${dual.hostLabel}` : ''}
                  </div>
                </div>
                <button
                  type="button"
                  onClick={() => handleSyncEventToGoogle(ev)}
                  className="inline-flex items-center gap-1 rounded-lg border border-slate-200 bg-white px-2.5 py-1.5 font-semibold text-slate-700 hover:bg-slate-100 dark:border-slate-700 dark:bg-slate-900 dark:text-slate-200"
                >
                  <CalendarPlus className="h-3.5 w-3.5" />
                  <span>Sync Google Calendar</span>
                </button>
              </div>
              );
            })}

            {publishedAssessments.slice(0, 6).map((as) => (
              <div
                key={as.id}
                className="flex flex-wrap items-center justify-between gap-2 rounded-xl border border-purple-200/70 bg-purple-50/40 p-3 dark:border-purple-900/50 dark:bg-purple-950/20"
              >
                <div>
                  <div className="font-semibold text-slate-900 dark:text-white">
                    {as.type}: {as.title}
                  </div>
                  <div className="text-[11px] text-slate-500 tabular-nums">
                    Scheduled {as.scheduledDate} · {as.className || 'Class Assessment'}
                  </div>
                </div>
                <button
                  type="button"
                  onClick={() => handlePushReminderToTasks(`${as.type}: ${as.title}`, as.scheduledDate)}
                  className="inline-flex items-center gap-1 rounded-lg border border-purple-200 bg-white px-2.5 py-1.5 font-semibold text-purple-800 hover:bg-purple-50 dark:border-purple-800 dark:bg-slate-900 dark:text-purple-200"
                >
                  <CheckCircle2 className="h-3.5 w-3.5" />
                  <span>Add Google Task</span>
                </button>
              </div>
            ))}

            {holidays.slice(0, 4).map((h) => (
              <div
                key={h.date}
                className="flex items-center justify-between rounded-xl border border-slate-200/60 p-2.5 text-[11px] text-slate-600 dark:border-slate-800 dark:text-slate-400"
              >
                <span>{h.name}</span>
                <span className="font-mono tabular-nums">{h.date}</span>
              </div>
            ))}
          </div>
        </div>

        <div className="space-y-4 rounded-2xl border border-slate-200 bg-white p-5 lg:col-span-5 dark:border-slate-800 dark:bg-slate-900">
          <h3 className="font-display text-base font-bold text-slate-900 dark:text-white">
            Family Reminders ({reminders.length})
          </h3>
          <form onSubmit={handleAddReminder} className="space-y-2.5 text-xs">
            <input
              value={remTitle}
              onChange={(e) => setRemTitle(e.target.value)}
              placeholder="e.g. Review science fair materials"
              className="w-full rounded-xl border border-slate-200 px-3 py-2 dark:border-slate-700 dark:bg-slate-950"
            />
            <div className="grid grid-cols-2 gap-2">
              <input
                type="date"
                value={remDate}
                onChange={(e) => setRemDate(e.target.value)}
                className="rounded-xl border border-slate-200 px-3 py-2 font-mono tabular-nums dark:border-slate-700 dark:bg-slate-950"
              />
              <input
                type="time"
                value={remTime}
                onChange={(e) => setRemTime(e.target.value)}
                className="rounded-xl border border-slate-200 px-3 py-2 font-mono tabular-nums dark:border-slate-700 dark:bg-slate-950"
              />
            </div>
            <button
              type="submit"
              disabled={savingRem}
              className={`inline-flex w-full items-center justify-center gap-1.5 rounded-xl px-4 py-2 font-semibold text-white ${palette.primaryBg}`}
            >
              <Plus className="h-3.5 w-3.5" />
              <span>{savingRem ? 'Saving...' : 'Save Family Reminder'}</span>
            </button>
          </form>

          <div className="space-y-2 text-xs">
            {reminders.map((r) => (
              <div
                key={r.id}
                className="flex items-center justify-between gap-2 rounded-xl border border-slate-200/80 p-2.5 dark:border-slate-800"
              >
                <div className="min-w-0">
                  <div className="truncate font-semibold text-slate-900 dark:text-white">{r.title}</div>
                  <div className="font-mono text-[11px] tabular-nums text-slate-500">
                    {r.targetDate} · {r.status}
                  </div>
                </div>
                <button
                  type="button"
                  onClick={() => void deleteRecord('calendarReminders', r.id)}
                  className="text-rose-600 hover:text-rose-700"
                  aria-label={`Delete reminder ${r.title}`}
                >
                  <Trash2 className="h-3.5 w-3.5" />
                </button>
              </div>
            ))}
          </div>
        </div>
      </div>
    </div>
  );
};

// ---------------------------------------------------------------------------
// 6. Parent School Chat & Family Notices
// ---------------------------------------------------------------------------
export const ParentSchoolChatView: React.FC<
  ModuleContextProps & {
    classes: SchoolClass[];
    announcements: Announcement[];
    events: SchoolEvent[];
    enrollments: Enrollment[];
    parentStaffMessages: ParentStaffMessage[];
    linkedStudentSummaries: ParentLinkedStudentSummary[];
  }
> = ({
  user,
  palette,
  notify,
  askConfirm,
  classes,
  announcements,
  events,
  enrollments,
  parentStaffMessages,
  linkedStudentSummaries,
}) => {
  const childrenList = useMemo(
    () => buildLinkedChildren(user.linkedStudentIds, linkedStudentSummaries, enrollments),
    [user.linkedStudentIds, linkedStudentSummaries, enrollments]
  );

  const staffContacts = useMemo(() => {
    const map = new Map<string, { uid: string; name: string; context: string }>();
    classes.forEach((c) => {
      if (c.teacherId && c.teacherName) {
        map.set(c.teacherId, {
          uid: c.teacherId,
          name: c.teacherName,
          context: c.name,
        });
      }
    });
    return Array.from(map.values());
  }, [classes]);

  const [category, setCategory] = useState<ParentStaffMessageCategory>('GENERAL');
  const [selectedStaffId, setSelectedStaffId] = useState<string>('');
  const [selectedStudentId, setSelectedStudentId] = useState<string>(
    () => childrenList[0]?.studentId || ''
  );
  const [subject, setSubject] = useState('');
  const [text, setText] = useState('');
  const [attachedMeetUrl, setAttachedMeetUrl] = useState('');
  const [sending, setSending] = useState(false);
  const [translateLang, setTranslateLang] = useState<string>(user.preferredLanguage || 'English');
  const [translatedMap, setTranslatedMap] = useState<Record<string, string>>({});
  const [translatingKey, setTranslatingKey] = useState<string | null>(null);

  const handleTranslateParentEntry = async (key: string, sourceText: string) => {
    setTranslatingKey(key);
    try {
      const res = await translateTextWithCache(sourceText, translateLang);
      setTranslatedMap((prev) => ({ ...prev, [key]: res.translatedText }));
    } catch (err: unknown) {
      notify(err instanceof Error ? err.message : 'Translation failed.', 'error');
    } finally {
      setTranslatingKey(null);
    }
  };

  // Email via Gmail quick modal state
  const [gmailTo, setGmailTo] = useState('');
  const [gmailSubject, setGmailSubject] = useState('');
  const [gmailBody, setGmailBody] = useState('');

  const handleAttachMeetRoom = () => {
    askConfirm({
      title: 'Create Google Meet Room',
      description: 'Generate a Google Meet link for a Parent-Teacher conference and attach it to your staff message?',
      confirmLabel: 'Create Google Meet',
      onConfirm: async () => {
        try {
          await connectWorkspaceScopes('meet');
          const room = await createGoogleMeetSpace({ accessType: 'TRUSTED' });
          setAttachedMeetUrl(room.meetingUri);
          notify('Google Meet room link attached to your message draft.', 'success');
        } catch (err: unknown) {
          notify(err instanceof Error ? err.message : 'Unable to create Google Meet room.', 'error');
        }
      },
    });
  };

  const handleSendMessage = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!text.trim()) return;
    setSending(true);
    try {
      const safety = await moderateOutgoingMessage({
        user,
        text: `${subject}\n${text}`,
        channel: 'PARENT_MESSAGE',
        minorContext: false,
        allowAiCheck: true,
      });
      if (!safety.safe) {
        notify(safety.reason, 'error');
        return;
      }
      if (!user.schoolId) {
        notify('Your parent account is not linked to a partner school yet.', 'error');
        return;
      }
      const staff = staffContacts.find((s) => s.uid === selectedStaffId);
      const child = childrenList.find((c) => c.studentId === selectedStudentId);
      await sendParentStaffMessage(user, {
        schoolId: user.schoolId,
        parentId: user.uid,
        parentName: user.displayName,
        parentEmail: user.email,
        ...(staff ? { staffId: staff.uid, staffName: staff.name } : {}),
        ...(child ? { studentId: child.studentId, studentName: child.studentName } : {}),
        category,
        subject: subject.trim(),
        ...(attachedMeetUrl ? { meetUrl: attachedMeetUrl } : {}),
        text: text.trim(),
      });
      setText('');
      setSubject('');
      setAttachedMeetUrl('');
      notify('Message sent securely to school faculty.', 'success');
    } catch (err: unknown) {
      notify(err instanceof Error ? err.message : 'Failed to send staff message.', 'error');
    } finally {
      setSending(false);
    }
  };

  const handleSendGmailToStaff = (e: React.FormEvent) => {
    e.preventDefault();
    if (!gmailTo.trim() || !gmailSubject.trim() || !gmailBody.trim()) {
      notify('Fill in recipient email, subject, and message.', 'error');
      return;
    }
    askConfirm({
      title: 'Send Email via Gmail',
      description: `Send "${gmailSubject}" to ${gmailTo} using your connected Gmail account?`,
      confirmLabel: 'Send Gmail',
      onConfirm: async () => {
        try {
          await connectWorkspaceScopes('calendar_gmail');
          await sendGmailMessage({ to: gmailTo.trim(), subject: gmailSubject.trim(), body: gmailBody.trim() });
          setGmailTo('');
          setGmailSubject('');
          setGmailBody('');
          notify('Email sent via Gmail.', 'success');
        } catch (err: unknown) {
          notify(err instanceof Error ? err.message : 'Gmail send failed.', 'error');
        }
      },
    });
  };

  return (
    <div className="space-y-6">
      <TabHeroBanner
        scene="comms"
        eyebrow="Family Notices & Direct Staff Channel"
        title="School Chat & Family Notices"
        subtitle="Stay informed with campus announcements and message teachers or administrators privately (student peer chats remain strictly isolated)."
      />

      <div className="grid gap-6 lg:grid-cols-12">
        {/* Left: Official Family Notices */}
        <div className="space-y-4 lg:col-span-5">
          <div className="rounded-2xl border border-slate-200 bg-white p-5 dark:border-slate-800 dark:bg-slate-900">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <div className="flex items-center gap-2">
                <Megaphone className={`h-4 w-4 ${palette.primaryText}`} />
                <h3 className="font-display text-base font-bold text-slate-900 dark:text-white">
                  Official Family &amp; Campus Notices ({announcements.length})
                </h3>
              </div>
              <div className="flex items-center gap-1.5 text-[11px]">
                <Languages className="h-3.5 w-3.5 text-slate-400" />
                <select
                  value={translateLang}
                  onChange={(e) => setTranslateLang(e.target.value)}
                  className="rounded-lg border border-slate-200 bg-white px-2 py-1 text-[11px] dark:border-slate-700 dark:bg-slate-950"
                >
                  {SUPPORTED_LANGUAGES.map((l) => (
                    <option key={l} value={l}>
                      {l}
                    </option>
                  ))}
                </select>
              </div>
            </div>
            <div className="mt-3 max-h-96 space-y-3 overflow-y-auto pr-1 text-xs">
              {announcements.map((a) => (
                <div
                  key={a.id}
                  className="rounded-xl border border-slate-200/80 bg-slate-50/70 p-3 dark:border-slate-800 dark:bg-slate-950/60"
                >
                  <div className="flex items-center justify-between gap-2 font-bold text-slate-900 dark:text-white">
                    <span>{a.title}</span>
                    <div className="flex items-center gap-1.5">
                      <button
                        type="button"
                        disabled={translatingKey === `pann_${a.id}`}
                        onClick={() => void handleTranslateParentEntry(`pann_${a.id}`, `${a.title}\n${a.message}`)}
                        className="inline-flex items-center gap-1 rounded-lg border border-slate-200 bg-white px-2 py-0.5 text-[10px] font-semibold text-slate-700 hover:bg-slate-100 dark:border-slate-700 dark:bg-slate-900 dark:text-slate-200"
                      >
                        <Languages className="h-3 w-3" />
                        <span>{translatingKey === `pann_${a.id}` ? '...' : translateLang}</span>
                      </button>
                      <span className="text-[10px] font-semibold text-slate-500">{a.priority}</span>
                    </div>
                  </div>
                  <p className="mt-1 whitespace-pre-wrap text-slate-600 dark:text-slate-300">{a.message}</p>
                  {translatedMap[`pann_${a.id}`] && (
                    <div className="mt-1.5 rounded-lg border border-blue-200 bg-blue-50/70 p-2 text-[11px] text-slate-800 dark:border-blue-900/50 dark:bg-blue-950/30 dark:text-slate-100">
                      {translatedMap[`pann_${a.id}`]}
                    </div>
                  )}
                  <div className="mt-1.5 text-[11px] text-slate-400">
                    Posted by {a.authorName} · Audience: {a.audience}
                  </div>
                </div>
              ))}
              {announcements.length === 0 && (
                <p className="py-6 text-center text-slate-500">No announcements published yet.</p>
              )}
            </div>
          </div>

          <form
            onSubmit={handleSendGmailToStaff}
            className="space-y-2.5 rounded-2xl border border-slate-200 bg-white p-5 text-xs dark:border-slate-800 dark:bg-slate-900"
          >
            <div className="flex items-center gap-2 font-display text-sm font-bold text-slate-900 dark:text-white">
              <Mail className="h-4 w-4 text-purple-600" />
              <span>Email Teacher or Office via Gmail</span>
            </div>
            <input
              type="email"
              value={gmailTo}
              onChange={(e) => setGmailTo(e.target.value)}
              placeholder="Staff / Office email address"
              className="w-full rounded-xl border border-slate-200 px-3 py-2 dark:border-slate-700 dark:bg-slate-950"
            />
            <input
              value={gmailSubject}
              onChange={(e) => setGmailSubject(e.target.value)}
              placeholder="Subject"
              className="w-full rounded-xl border border-slate-200 px-3 py-2 dark:border-slate-700 dark:bg-slate-950"
            />
            <textarea
              rows={2}
              value={gmailBody}
              onChange={(e) => setGmailBody(e.target.value)}
              placeholder="Write email message..."
              className="w-full rounded-xl border border-slate-200 p-2.5 dark:border-slate-700 dark:bg-slate-950"
            />
            <button
              type="submit"
              className="inline-flex items-center gap-1.5 rounded-xl border border-slate-200 bg-slate-50 px-4 py-2 font-semibold text-slate-800 hover:bg-slate-100 dark:border-slate-700 dark:bg-slate-800 dark:text-slate-100"
            >
              <Mail className="h-3.5 w-3.5" />
              <span>Send via Connected Gmail</span>
            </button>
          </form>
        </div>

        {/* Right: Moderated Parent-to-Staff Chat */}
        <div className="rounded-2xl border border-slate-200 bg-white p-5 lg:col-span-7 dark:border-slate-800 dark:bg-slate-900">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <div className="flex items-center gap-2">
              <MessageSquare className={`h-4 w-4 ${palette.primaryText}`} />
              <h3 className="font-display text-base font-bold text-slate-900 dark:text-white">
                Private Parent-to-Staff Chat ({parentStaffMessages.length})
              </h3>
            </div>
            <span className="text-[11px] font-semibold text-slate-500">
              {events.length} campus events active
            </span>
          </div>

          <form onSubmit={handleSendMessage} className="mt-4 space-y-3 border-b border-slate-100 pb-4 text-xs dark:border-slate-800">
            <div className="grid gap-2 sm:grid-cols-3">
              <select
                value={category}
                onChange={(e) => setCategory(e.target.value as ParentStaffMessageCategory)}
                className="rounded-xl border border-slate-200 px-3 py-2 dark:border-slate-700 dark:bg-slate-950"
              >
                <option value="GENERAL">General Inquiry</option>
                <option value="ABSENCE_NOTICE">Absence / Late Notice</option>
                <option value="MEETING_REQUEST">Parent-Teacher Meeting</option>
              </select>
              <select
                value={selectedStaffId}
                onChange={(e) => setSelectedStaffId(e.target.value)}
                className="rounded-xl border border-slate-200 px-3 py-2 dark:border-slate-700 dark:bg-slate-950"
              >
                <option value="">All School Faculty / Admin</option>
                {staffContacts.map((s) => (
                  <option key={s.uid} value={s.uid}>
                    {s.name} ({s.context})
                  </option>
                ))}
              </select>
              <select
                value={selectedStudentId}
                onChange={(e) => setSelectedStudentId(e.target.value)}
                className="rounded-xl border border-slate-200 px-3 py-2 dark:border-slate-700 dark:bg-slate-950"
              >
                <option value="">Family General</option>
                {childrenList.map((c) => (
                  <option key={c.studentId} value={c.studentId}>
                    {c.studentName}
                  </option>
                ))}
              </select>
            </div>
            <input
              value={subject}
              onChange={(e) => setSubject(e.target.value)}
              placeholder="Topic or subject line (optional)"
              className="w-full rounded-xl border border-slate-200 px-3 py-2 dark:border-slate-700 dark:bg-slate-950"
            />
            <textarea
              rows={3}
              value={text}
              onChange={(e) => setText(e.target.value)}
              placeholder="Write a secure message to faculty or administration..."
              className="w-full rounded-xl border border-slate-200 p-3 dark:border-slate-700 dark:bg-slate-950"
            />
            {attachedMeetUrl && (
              <div className="flex items-center justify-between rounded-xl border border-emerald-200 bg-emerald-50 px-3 py-2 text-[11px] text-emerald-800 dark:border-emerald-900/50 dark:bg-emerald-950/30 dark:text-emerald-200">
                <span className="truncate font-mono">Google Meet attached: {attachedMeetUrl}</span>
                <button
                  type="button"
                  onClick={() => setAttachedMeetUrl('')}
                  className="font-semibold hover:underline"
                >
                  Remove
                </button>
              </div>
            )}
            <div className="flex flex-wrap items-center gap-2">
              <button
                type="submit"
                disabled={sending}
                className={`inline-flex items-center gap-1.5 rounded-xl px-4 py-2 font-semibold text-white disabled:opacity-50 ${palette.primaryBg}`}
              >
                <Send className="h-3.5 w-3.5" />
                <span>{sending ? 'Sending...' : 'Send Staff Message'}</span>
              </button>
              <button
                type="button"
                onClick={handleAttachMeetRoom}
                className="inline-flex items-center gap-1.5 rounded-xl border border-slate-200 bg-slate-50 px-3.5 py-2 font-semibold text-slate-700 hover:bg-slate-100 dark:border-slate-700 dark:bg-slate-800 dark:text-slate-200"
              >
                <Video className="h-3.5 w-3.5" />
                <span>Attach Google Meet Link</span>
              </button>
            </div>
          </form>

          <div className="mt-4 max-h-96 space-y-2.5 overflow-y-auto pr-1 text-xs">
            {parentStaffMessages.map((msg) => (
              <div
                key={msg.id}
                className={`rounded-xl border p-3 ${
                  msg.senderRole === 'PARENT'
                    ? 'border-purple-200/80 bg-purple-50/40 dark:border-purple-900/50 dark:bg-purple-950/20'
                    : 'border-teal-200/80 bg-teal-50/40 dark:border-teal-900/50 dark:bg-teal-950/20'
                }`}
              >
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <div className="font-bold text-slate-900 dark:text-white">
                    {msg.senderName} ({msg.senderRole})
                    {msg.staffName ? ` → ${msg.staffName}` : ''}
                    {msg.studentName ? ` · Re: ${msg.studentName}` : ''}
                  </div>
                  <div className="flex items-center gap-2">
                    <span className="text-[10px] font-semibold text-slate-500">{msg.category}</span>
                    {msg.senderId === user.uid && (
                      <button
                        type="button"
                        onClick={() => void deleteParentStaffMessage(msg.id)}
                        className="text-rose-600 hover:text-rose-700"
                        aria-label="Delete message"
                      >
                        <Trash2 className="h-3.5 w-3.5" />
                      </button>
                    )}
                  </div>
                </div>
                {msg.subject && <div className="mt-0.5 font-semibold text-slate-800 dark:text-slate-200">{msg.subject}</div>}
                <div className="mt-1 flex items-start justify-between gap-2">
                  <p className="whitespace-pre-wrap text-slate-700 dark:text-slate-300">{msg.text}</p>
                  <button
                    type="button"
                    disabled={translatingKey === `pmsg_${msg.id}`}
                    onClick={() => void handleTranslateParentEntry(`pmsg_${msg.id}`, msg.text)}
                    className="inline-flex shrink-0 items-center gap-1 rounded-lg border border-slate-200 bg-white px-2 py-0.5 text-[10px] font-semibold text-slate-700 hover:bg-slate-100 dark:border-slate-700 dark:bg-slate-900 dark:text-slate-200"
                  >
                    <Languages className="h-3 w-3" />
                    <span>{translatingKey === `pmsg_${msg.id}` ? '...' : translateLang}</span>
                  </button>
                </div>
                {translatedMap[`pmsg_${msg.id}`] && (
                  <div className="mt-1.5 rounded-lg border border-blue-200 bg-blue-50/70 p-2 text-[11px] text-slate-800 dark:border-blue-900/50 dark:bg-blue-950/30 dark:text-slate-100">
                    {translatedMap[`pmsg_${msg.id}`]}
                  </div>
                )}
                {msg.meetUrl && (
                  <a
                    href={msg.meetUrl}
                    target="_blank"
                    rel="noreferrer"
                    className="mt-2 inline-flex items-center gap-1 font-semibold text-blue-600 hover:underline dark:text-blue-400"
                  >
                    <Video className="h-3.5 w-3.5" />
                    <span>Join Google Meet Conference</span>
                  </a>
                )}
              </div>
            ))}
            {parentStaffMessages.length === 0 && (
              <p className="py-6 text-center text-slate-500 dark:text-slate-400">
                No parent-staff conversation messages yet. Send your first inquiry above.
              </p>
            )}
          </div>
        </div>
      </div>
    </div>
  );
};

// ---------------------------------------------------------------------------
// 7. Parent Full Google Workspace Suite Hub
// ---------------------------------------------------------------------------
export const ParentGoogleWorkspaceHubView: React.FC<
  ModuleContextProps & {
    permissions: EffectivePermissions;
    driveResources: DriveResource[];
    savedCopies: DriveSavedCopy[];
  }
> = ({ user, palette, notify, askConfirm, permissions, driveResources, savedCopies }) => {
  const [syncTick, setSyncTick] = useState(0);
  const [calendarEvents, setCalendarEvents] = useState<GoogleCalendarEventItem[]>([]);
  const [gmailInbox, setGmailInbox] = useState<GmailSummary[]>([]);
  const [pickedDrive, setPickedDrive] = useState<PickedDriveFile | null>(null);
  const [previewResource, setPreviewResource] = useState<DriveResource | null>(null);
  const [meetRoom, setMeetRoom] = useState<GoogleMeetSpaceInfo | null>(null);

  // Tasks
  const [taskLists, setTaskLists] = useState<GoogleTaskList[]>([]);
  const [tasks, setTasks] = useState<GoogleTaskItem[]>([]);
  const [newTaskTitle, setNewTaskTitle] = useState('');

  // Chat Spaces
  const [chatSpaces, setChatSpaces] = useState<GoogleChatSpace[]>([]);
  const [selectedSpace, setSelectedSpace] = useState('');
  const [spaceMessages, setSpaceMessages] = useState<GoogleChatMessage[]>([]);
  const [chatMessageInput, setChatMessageInput] = useState('');
  const [chatNotice, setChatNotice] = useState<string | null>(null);

  // Gmail compose
  const [mailTo, setMailTo] = useState('');
  const [mailSubject, setMailSubject] = useState('');
  const [mailBody, setMailBody] = useState('');

  const granted = useMemo(() => {
    void syncTick;
    return getConnectedWorkspaceGroups();
  }, [syncTick]);

  const handleConnectSuite = async (group: 'tier1' | 'calendar_gmail' | 'chat' | 'all') => {
    try {
      await connectWorkspaceScopes(group);
      setSyncTick((n) => n + 1);
      const notice = getLastWorkspaceStepDownNotice();
      notify(notice || `Connected Google Workspace (${group}) cleanly.`, notice ? 'info' : 'success');
    } catch (err: unknown) {
      notify(err instanceof Error ? err.message : 'Workspace OAuth cancelled.', 'error');
    }
  };

  const handleLoadCalendar = async () => {
    try {
      await connectWorkspaceScopes('calendar');
      setSyncTick((n) => n + 1);
      const list = await listGoogleCalendarEvents();
      setCalendarEvents(list);
      notify(`Loaded ${list.length} Google Calendar event(s).`, 'success');
    } catch (err: unknown) {
      notify(err instanceof Error ? err.message : 'Calendar load failed.', 'error');
    }
  };

  const handleLoadGmail = async () => {
    try {
      await connectWorkspaceScopes('calendar_gmail');
      setSyncTick((n) => n + 1);
      const msgs = await listRecentGmailMessages(8);
      setGmailInbox(msgs);
      notify(`Loaded ${msgs.length} Gmail message(s).`, 'success');
    } catch (err: unknown) {
      notify(err instanceof Error ? err.message : 'Gmail load failed.', 'error');
    }
  };

  const handleSendGmail = (e: React.FormEvent) => {
    e.preventDefault();
    if (!mailTo.trim() || !mailSubject.trim() || !mailBody.trim()) return;
    askConfirm({
      title: 'Confirm Gmail Dispatch',
      description: `Send email "${mailSubject}" to ${mailTo}?`,
      confirmLabel: 'Send Email',
      onConfirm: async () => {
        try {
          await connectWorkspaceScopes('calendar_gmail');
          await sendGmailMessage({ to: mailTo.trim(), subject: mailSubject.trim(), body: mailBody.trim() });
          setMailTo('');
          setMailSubject('');
          setMailBody('');
          notify('Gmail sent successfully.', 'success');
        } catch (err: unknown) {
          notify(err instanceof Error ? err.message : 'Gmail send failed.', 'error');
        }
      },
    });
  };

  const handlePickDrive = async () => {
    try {
      await connectWorkspaceScopes('picker_drive');
      const file = await openGoogleDrivePicker('all');
      if (file) {
        setPickedDrive(file);
        notify(`Selected Drive file: ${file.name}`, 'success');
      }
    } catch (err: unknown) {
      notify(err instanceof Error ? err.message : 'Drive Picker failed.', 'error');
    }
  };

  const handleCreateMeet = () => {
    askConfirm({
      title: 'Create Google Meet Room',
      description: 'Create an instant Google Meet space for a family-teacher conference?',
      confirmLabel: 'Create Google Meet',
      onConfirm: async () => {
        try {
          await connectWorkspaceScopes('meet');
          const room = await createGoogleMeetSpace({ accessType: 'TRUSTED' });
          setMeetRoom(room);
          notify('Google Meet conference room ready.', 'success');
        } catch (err: unknown) {
          notify(err instanceof Error ? err.message : 'Meet creation failed.', 'error');
        }
      },
    });
  };

  const handleLoadTasks = async () => {
    try {
      await connectWorkspaceScopes('tasks');
      const lists = await listGoogleTaskLists();
      setTaskLists(lists);
      const firstId = lists[0]?.id || '@default';
      const items = await listGoogleTasks(firstId);
      setTasks(items);
      notify(`Loaded ${items.length} Google Tasks.`, 'success');
    } catch (err: unknown) {
      notify(err instanceof Error ? err.message : 'Google Tasks fetch failed.', 'error');
    }
  };

  const handleCreateTask = (e: React.FormEvent) => {
    e.preventDefault();
    if (!newTaskTitle.trim()) return;
    askConfirm({
      title: 'Create Google Task',
      description: `Add "${newTaskTitle.trim()}" to your Google Tasks list?`,
      confirmLabel: 'Add Task',
      onConfirm: async () => {
        try {
          await connectWorkspaceScopes('tasks');
          const created = await createGoogleTask({
            taskListId: taskLists[0]?.id || '@default',
            title: newTaskTitle.trim(),
            dueDate: todayIso(),
          });
          setTasks((prev) => [created, ...prev]);
          setNewTaskTitle('');
          notify('Added task to Google Tasks.', 'success');
        } catch (err: unknown) {
          notify(err instanceof Error ? err.message : 'Unable to add Google Task.', 'error');
        }
      },
    });
  };

  const handleLoadChat = async () => {
    setChatNotice(null);
    try {
      await connectWorkspaceScopes('chat');
      const spaces = await listChatSpaces();
      setChatSpaces(spaces);
      if (spaces[0]) {
        setSelectedSpace(spaces[0].name);
        const msgs = await listChatMessages(spaces[0].name);
        setSpaceMessages(msgs);
      }
      notify(`Loaded ${spaces.length} Google Chat Space(s).`, 'success');
    } catch (err: unknown) {
      const msg = err instanceof Error ? err.message : 'Chat Spaces unavailable.';
      setChatNotice(msg);
    }
  };

  const handleSendSpaceChat = (e: React.FormEvent) => {
    e.preventDefault();
    if (!selectedSpace || !chatMessageInput.trim()) return;
    askConfirm({
      title: 'Post to Google Chat Space',
      description: `Send message to ${selectedSpace}?`,
      confirmLabel: 'Post Message',
      onConfirm: async () => {
        try {
          const sent = await sendChatMessage(selectedSpace, chatMessageInput.trim());
          setSpaceMessages((prev) => [sent, ...prev]);
          setChatMessageInput('');
          notify('Message posted to Google Chat.', 'success');
        } catch (err: unknown) {
          notify(err instanceof Error ? err.message : 'Chat post failed.', 'error');
        }
      },
    });
  };

  return (
    <div className="space-y-6">
      <TabHeroBanner
        scene="class_chat"
        eyebrow="Connected Family Workspace"
        title="Full Google Workspace Integration Hub"
        subtitle="Calendar, Gmail, Drive Read-Only Previewer, Google Meet, Google Chat, and Google Tasks — with confirmation prompts before external sends."
        actions={
          <div className="flex flex-wrap gap-2">
            <button
              type="button"
              disabled={!permissions.canConnectWorkspaceTier1}
              onClick={() => void handleConnectSuite('all')}
              className={`inline-flex items-center gap-1.5 rounded-xl px-4 py-2 text-xs font-semibold text-white disabled:opacity-50 ${palette.primaryBg}`}
            >
              <RefreshCw className="h-3.5 w-3.5" />
              <span>Sync Full Workspace ({granted.length} active)</span>
            </button>
          </div>
        }
      />

      <div className="grid gap-6 lg:grid-cols-2">
        {/* 1. Google Calendar */}
        <div className="rounded-2xl border border-slate-200 bg-white p-5 space-y-3 dark:border-slate-800 dark:bg-slate-900">
          <div className="flex items-center justify-between gap-2">
            <div className="flex items-center gap-2 font-display text-sm font-bold text-slate-900 dark:text-white">
              <CalendarIcon className="h-4 w-4 text-blue-600" />
              <span>Google Calendar Sync</span>
            </div>
            <button
              type="button"
              onClick={() => void handleLoadCalendar()}
              className="rounded-lg border border-slate-200 px-3 py-1.5 text-xs font-semibold hover:bg-slate-50 dark:border-slate-700 dark:hover:bg-slate-800"
            >
              Load Events
            </button>
          </div>
          <div className="max-h-52 space-y-2 overflow-y-auto text-xs">
            {calendarEvents.map((ev) => (
              <div
                key={ev.id}
                className="flex items-center justify-between rounded-xl border border-slate-200/80 p-2.5 dark:border-slate-800"
              >
                <span className="truncate font-semibold text-slate-900 dark:text-white">{ev.summary}</span>
                <span className="font-mono text-[11px] tabular-nums text-slate-500">{ev.start}</span>
              </div>
            ))}
            {calendarEvents.length === 0 && (
              <p className="text-slate-500 dark:text-slate-400">
                Click Load Events to view upcoming events from your Google Calendar.
              </p>
            )}
          </div>
        </div>

        {/* 2. Gmail */}
        <div className="rounded-2xl border border-slate-200 bg-white p-5 space-y-3 dark:border-slate-800 dark:bg-slate-900">
          <div className="flex items-center justify-between gap-2">
            <div className="flex items-center gap-2 font-display text-sm font-bold text-slate-900 dark:text-white">
              <Mail className="h-4 w-4 text-rose-600" />
              <span>Gmail Family Comms</span>
            </div>
            <button
              type="button"
              onClick={() => void handleLoadGmail()}
              className="rounded-lg border border-slate-200 px-3 py-1.5 text-xs font-semibold hover:bg-slate-50 dark:border-slate-700 dark:hover:bg-slate-800"
            >
              Read Recent Inbox
            </button>
          </div>
          {gmailInbox.length > 0 && (
            <div className="max-h-36 space-y-1.5 overflow-y-auto text-xs">
              {gmailInbox.map((g) => (
                <div key={g.id} className="rounded-lg border border-slate-200/80 p-2 dark:border-slate-800">
                  <div className="truncate font-semibold text-slate-900 dark:text-white">{g.subject}</div>
                  <div className="truncate text-[11px] text-slate-500">{g.from}</div>
                </div>
              ))}
            </div>
          )}
          <form onSubmit={handleSendGmail} className="space-y-2 text-xs">
            <input
              type="email"
              value={mailTo}
              onChange={(e) => setMailTo(e.target.value)}
              placeholder="To (teacher or school office email)"
              className="w-full rounded-xl border border-slate-200 px-3 py-1.5 dark:border-slate-700 dark:bg-slate-950"
            />
            <input
              value={mailSubject}
              onChange={(e) => setMailSubject(e.target.value)}
              placeholder="Subject"
              className="w-full rounded-xl border border-slate-200 px-3 py-1.5 dark:border-slate-700 dark:bg-slate-950"
            />
            <textarea
              rows={2}
              value={mailBody}
              onChange={(e) => setMailBody(e.target.value)}
              placeholder="Message..."
              className="w-full rounded-xl border border-slate-200 p-2 dark:border-slate-700 dark:bg-slate-950"
            />
            <button
              type="submit"
              className={`rounded-xl px-4 py-1.5 font-semibold text-white ${palette.primaryBg}`}
            >
              Send Confirmed Gmail
            </button>
          </form>
        </div>

        {/* 3. Google Drive Read-Only & Saved Campus Copies */}
        <div className="rounded-2xl border border-slate-200 bg-white p-5 space-y-3 dark:border-slate-800 dark:bg-slate-900">
          <div className="flex items-center justify-between gap-2">
            <div className="flex items-center gap-2 font-display text-sm font-bold text-slate-900 dark:text-white">
              <FolderOpen className="h-4 w-4 text-amber-600" />
              <span>Google Drive &amp; School Shared Copies (Read-Only)</span>
            </div>
            <button
              type="button"
              onClick={() => void handlePickDrive()}
              className="rounded-lg border border-slate-200 px-3 py-1.5 text-xs font-semibold hover:bg-slate-50 dark:border-slate-700 dark:hover:bg-slate-800"
            >
              Open Drive Picker
            </button>
          </div>
          {pickedDrive && (
            <div className="flex items-center justify-between rounded-xl border border-emerald-200 bg-emerald-50/70 p-2.5 text-xs dark:border-emerald-900/50 dark:bg-emerald-950/30">
              <span className="truncate font-semibold">{pickedDrive.name}</span>
              <button
                type="button"
                onClick={() =>
                  setPreviewResource({
                    id: `drive_${pickedDrive.id}`,
                    folderId: 'root',
                    classId: 'parent_drive',
                    title: pickedDrive.name,
                    fileType: 'DOC',
                    mimeType: pickedDrive.mimeType,
                    url: pickedDrive.url,
                    driveFileId: pickedDrive.id,
                    sizeLabel: 'Google Drive',
                    visibility: 'SCHOOL',
                    ownerId: user.uid,
                    ownerName: user.displayName,
                  })
                }
                className="inline-flex items-center gap-1 font-semibold text-purple-700 hover:underline dark:text-purple-300"
              >
                <Eye className="h-3.5 w-3.5" />
                <span>Preview in Studio</span>
              </button>
            </div>
          )}
          <div className="max-h-48 space-y-2 overflow-y-auto text-xs">
            {[...driveResources.slice(0, 6), ...savedCopies.map((sc) => ({
              id: sc.id,
              folderId: 'saved',
              classId: 'saved',
              className: 'Saved Copy',
              title: sc.title,
              fileType: sc.fileType,
              mimeType: sc.mimeType,
              url: sc.url || '',
              localBlobKey: sc.localBlobKey,
              sizeLabel: sc.sizeLabel,
              summaryNotes: sc.summaryNotes,
              visibility: 'SCHOOL' as const,
              ownerId: sc.ownerId,
              ownerName: sc.ownerName || user.displayName,
            }))].map((res) => (
              <div
                key={res.id}
                className="flex items-center justify-between gap-2 rounded-xl border border-slate-200/80 p-2.5 dark:border-slate-800"
              >
                <div className="min-w-0">
                  <div className="truncate font-semibold text-slate-900 dark:text-white">{res.title}</div>
                  <div className="text-[11px] text-slate-500">
                    {res.fileType} · {res.className || 'Campus'}
                  </div>
                </div>
                <button
                  type="button"
                  onClick={() => setPreviewResource(res)}
                  className="inline-flex shrink-0 items-center gap-1 rounded-lg bg-slate-100 px-2.5 py-1 font-semibold text-slate-800 hover:bg-slate-200 dark:bg-slate-800 dark:text-slate-100"
                >
                  <Eye className="h-3.5 w-3.5" />
                  <span>Open Read-Only</span>
                </button>
              </div>
            ))}
            {driveResources.length === 0 && savedCopies.length === 0 && !pickedDrive && (
              <p className="text-slate-500 dark:text-slate-400">
                Use Google Drive Picker or open shared campus documents and slides here.
              </p>
            )}
          </div>
        </div>

        {/* 4. Google Meet & 5. Google Tasks & 6. Google Chat */}
        <div className="space-y-4">
          {/* Meet */}
          <div className="rounded-2xl border border-slate-200 bg-white p-5 space-y-3 dark:border-slate-800 dark:bg-slate-900">
            <div className="flex items-center justify-between gap-2">
              <div className="flex items-center gap-2 font-display text-sm font-bold text-slate-900 dark:text-white">
                <Video className="h-4 w-4 text-emerald-600" />
                <span>Google Meet Parent-Teacher Room</span>
              </div>
              <button
                type="button"
                onClick={handleCreateMeet}
                className={`rounded-xl px-3.5 py-1.5 text-xs font-semibold text-white ${palette.primaryBg}`}
              >
                Create Meet Room
              </button>
            </div>
            {meetRoom && (
              <div className="flex flex-wrap items-center justify-between gap-2 rounded-xl border border-emerald-200 bg-emerald-50/70 p-3 text-xs dark:border-emerald-900/50 dark:bg-emerald-950/30">
                <span className="font-mono font-semibold text-emerald-900 dark:text-emerald-200">
                  {meetRoom.meetingUri}
                </span>
                <a
                  href={meetRoom.meetingUri}
                  target="_blank"
                  rel="noreferrer"
                  className="font-semibold text-emerald-700 hover:underline dark:text-emerald-300"
                >
                  Join Room
                </a>
              </div>
            )}
          </div>

          {/* Tasks */}
          <div className="rounded-2xl border border-slate-200 bg-white p-5 space-y-3 dark:border-slate-800 dark:bg-slate-900">
            <div className="flex items-center justify-between gap-2">
              <div className="flex items-center gap-2 font-display text-sm font-bold text-slate-900 dark:text-white">
                <FileCheck2 className="h-4 w-4 text-indigo-600" />
                <span>Google Tasks Study Support</span>
              </div>
              <button
                type="button"
                onClick={() => void handleLoadTasks()}
                className="rounded-lg border border-slate-200 px-3 py-1.5 text-xs font-semibold hover:bg-slate-50 dark:border-slate-700 dark:hover:bg-slate-800"
              >
                Load Tasks
              </button>
            </div>
            <form onSubmit={handleCreateTask} className="flex gap-2 text-xs">
              <input
                value={newTaskTitle}
                onChange={(e) => setNewTaskTitle(e.target.value)}
                placeholder="Add family study reminder to Google Tasks..."
                className="flex-1 rounded-xl border border-slate-200 px-3 py-1.5 dark:border-slate-700 dark:bg-slate-950"
              />
              <button
                type="submit"
                className={`rounded-xl px-3.5 py-1.5 font-semibold text-white ${palette.primaryBg}`}
              >
                Add
              </button>
            </form>
            <div className="max-h-36 space-y-1.5 overflow-y-auto text-xs">
              {tasks.map((t) => (
                <label
                  key={t.id}
                  className="flex items-center justify-between gap-2 rounded-lg border border-slate-200/80 px-2.5 py-1.5 dark:border-slate-800"
                >
                  <div className="flex items-center gap-2">
                    <input
                      type="checkbox"
                      checked={t.status === 'completed'}
                      onChange={() => {
                        const nextStatus = t.status === 'completed' ? 'needsAction' : 'completed';
                        void updateGoogleTask({
                          taskListId: taskLists[0]?.id || '@default',
                          taskId: t.id,
                          status: nextStatus,
                        })
                          .then((updated) =>
                            setTasks((prev) => prev.map((x) => (x.id === t.id ? updated : x)))
                          )
                          .catch((err) =>
                            notify(err instanceof Error ? err.message : 'Task update failed.', 'error')
                          );
                      }}
                    />
                    <span className={t.status === 'completed' ? 'line-through text-slate-400' : ''}>
                      {t.title}
                    </span>
                  </div>
                </label>
              ))}
            </div>
          </div>

          {/* Chat Spaces */}
          <div className="rounded-2xl border border-slate-200 bg-white p-5 space-y-3 dark:border-slate-800 dark:bg-slate-900">
            <div className="flex items-center justify-between gap-2">
              <div className="flex items-center gap-2 font-display text-sm font-bold text-slate-900 dark:text-white">
                <MessageSquare className="h-4 w-4 text-teal-600" />
                <span>Google Chat Spaces</span>
              </div>
              <button
                type="button"
                onClick={() => void handleLoadChat()}
                className="rounded-lg border border-slate-200 px-3 py-1.5 text-xs font-semibold hover:bg-slate-50 dark:border-slate-700 dark:hover:bg-slate-800"
              >
                Load Spaces
              </button>
            </div>
            {chatNotice && (
              <p className="rounded-xl border border-amber-200 bg-amber-50 p-2.5 text-xs text-amber-800 dark:border-amber-900/50 dark:bg-amber-950/30 dark:text-amber-200">
                {chatNotice}
              </p>
            )}
            {chatSpaces.length > 0 && (
              <form onSubmit={handleSendSpaceChat} className="space-y-2 text-xs">
                <select
                  value={selectedSpace}
                  onChange={(e) => {
                    setSelectedSpace(e.target.value);
                    void listChatMessages(e.target.value).then(setSpaceMessages).catch(() => {});
                  }}
                  className="w-full rounded-xl border border-slate-200 px-3 py-1.5 dark:border-slate-700 dark:bg-slate-950"
                >
                  {chatSpaces.map((s) => (
                    <option key={s.name} value={s.name}>
                      {s.displayName}
                    </option>
                  ))}
                </select>
                <div className="max-h-28 space-y-1 overflow-y-auto">
                  {spaceMessages.map((m) => (
                    <div key={m.name} className="rounded-lg bg-slate-50 px-2.5 py-1.5 dark:bg-slate-950">
                      <span className="font-semibold">{m.sender?.displayName || 'Member'}: </span>
                      <span>{m.text}</span>
                    </div>
                  ))}
                </div>
                <div className="flex gap-2">
                  <input
                    value={chatMessageInput}
                    onChange={(e) => setChatMessageInput(e.target.value)}
                    placeholder="Send message to Space..."
                    className="flex-1 rounded-xl border border-slate-200 px-3 py-1.5 dark:border-slate-700 dark:bg-slate-950"
                  />
                  <button
                    type="submit"
                    className={`rounded-xl px-3.5 py-1.5 font-semibold text-white ${palette.primaryBg}`}
                  >
                    Post
                  </button>
                </div>
              </form>
            )}
          </div>
        </div>
      </div>

      {previewResource && (
        <CampusResourcePreviewModal
          resource={previewResource}
          user={user}
          canEditInCatalog={false}
          onClose={() => setPreviewResource(null)}
          notify={notify}
        />
      )}
    </div>
  );
};

// ---------------------------------------------------------------------------
// 8. Owner-Private Parent Notes Tab (Strictly Scoped to uid == auth.uid)
// ---------------------------------------------------------------------------
const PARENT_NOTE_CATEGORIES: Array<{ value: PrivateNoteCategory; label: string }> = [
  { value: 'QUICK_PAD', label: 'Family Checklist' },
  { value: 'STUDY', label: 'Homework & Study' },
  { value: 'CLASS_PREP', label: 'Conference Prep' },
  { value: 'ADMIN_NOTE', label: 'Private Memo' },
];

export const ParentPrivateNotesView: React.FC<
  ModuleContextProps & {
    notes: PrivateNote[];
    onOpenFloatingPad: () => void;
  }
> = ({ user, palette, notify, askConfirm, notes, onOpenFloatingPad }) => {
  const [selectedId, setSelectedId] = useState<string>('');
  const [title, setTitle] = useState('');
  const [content, setContent] = useState('');
  const [category, setCategory] = useState<PrivateNoteCategory>('QUICK_PAD');
  const [subjectTag, setSubjectTag] = useState('');
  const [pinned, setPinned] = useState(false);
  const [searchQuery, setSearchQuery] = useState('');
  const [filterCat, setFilterCat] = useState<PrivateNoteCategory | 'ALL'>('ALL');
  const [saving, setSaving] = useState(false);
  const [assistBusy, setAssistBusy] = useState(false);
  const [assistWritingText, setAssistWritingText] = useState('');
  const [assistSummary, setAssistSummary] = useState('');
  const [assistTodos, setAssistTodos] = useState<string[]>([]);

  const ownNotes = useMemo(
    () =>
      notes
        .filter((n) => n.uid === user.uid)
        .sort((a, b) => Number(Boolean(b.pinned)) - Number(Boolean(a.pinned))),
    [notes, user.uid]
  );

  const filteredNotes = useMemo(() => {
    const q = searchQuery.trim().toLowerCase();
    return ownNotes.filter((n) => {
      if (filterCat !== 'ALL' && n.category !== filterCat) return false;
      if (!q) return true;
      return (
        n.title.toLowerCase().includes(q) ||
        n.content.toLowerCase().includes(q) ||
        (n.subjectTag || '').toLowerCase().includes(q)
      );
    });
  }, [ownNotes, filterCat, searchQuery]);

  const loadNote = (note: PrivateNote) => {
    setSelectedId(note.id);
    setTitle(note.title);
    setContent(note.content);
    setCategory(note.category);
    setSubjectTag(note.subjectTag || '');
    setPinned(Boolean(note.pinned));
    setAssistSummary(note.aiSummary ? cleanAiPlainText(note.aiSummary) : '');
    setAssistTodos([]);
  };

  const handleNewNote = () => {
    setSelectedId('');
    setTitle('');
    setContent('');
    setCategory('QUICK_PAD');
    setSubjectTag('');
    setPinned(false);
    setAssistSummary('');
    setAssistTodos([]);
  };

  const handleSave = async (e?: React.FormEvent) => {
    if (e) e.preventDefault();
    if (!title.trim() && !content.trim()) {
      notify('Enter a note title or content before saving.', 'error');
      return;
    }
    setSaving(true);
    try {
      if (selectedId) {
        await updatePrivateNote(selectedId, {
          title: title.trim() || 'Private Parent Note',
          content: content.trim(),
          category,
          subjectTag: subjectTag.trim() || undefined,
          pinned,
        });
        notify('Private note updated.', 'success');
      } else {
        const createdId = await createPrivateNote(user.uid, {
          title: title.trim() || 'Private Parent Note',
          content: content.trim(),
          category,
          subjectTag: subjectTag.trim() || undefined,
          pinned,
        });
        setSelectedId(createdId);
        notify('Saved strictly to your private parent notes.', 'success');
      }
    } catch (err: unknown) {
      notify(err instanceof Error ? err.message : 'Unable to save private note.', 'error');
    } finally {
      setSaving(false);
    }
  };

  const handleDelete = (note: PrivateNote) => {
    askConfirm({
      title: 'Delete Private Note',
      description: `Permanently delete "${note.title}" from your private parent space?`,
      confirmLabel: 'Delete Note',
      variant: 'danger',
      onConfirm: async () => {
        try {
          await deletePrivateNote(note.id);
          if (selectedId === note.id) handleNewNote();
          notify('Private note deleted.', 'info');
        } catch (err: unknown) {
          notify(err instanceof Error ? err.message : 'Unable to delete note.', 'error');
        }
      },
    });
  };

  const handleSummarizeNote = async () => {
    if (content.trim().length < 10) {
      notify('Write at least 10 characters before summarizing.', 'error');
      return;
    }
    setAssistBusy(true);
    setAssistWritingText('');
    try {
      const res = await callServerAIStreamWithResult<{
        assist?: {
          summary: string;
          keyTakeaways: string[];
          flashcards: Array<{ front: string; back: string }>;
          extractedTodos: string[];
        };
      }>(
        '/api/ai/note-smart-assist',
        {
          title: title.trim() || 'Private Parent Note',
          content: content.trim(),
        },
        {
          taskLabel: 'Writing AI note summary...',
          onWriting: (acc) => setAssistWritingText(acc),
        }
      );
      if (res.assist) {
        const cleanSummary = cleanAiPlainText(res.assist.summary || '');
        setAssistSummary(cleanSummary);
        setAssistTodos((res.assist.extractedTodos || []).map((t) => cleanAiPlainText(t)).filter(Boolean));
        if (selectedId) {
          await updatePrivateNote(selectedId, { aiSummary: cleanSummary }).catch(() => {});
        }
        notify('Private AI note summary & family action steps ready.', 'success');
      }
    } catch (err: unknown) {
      notify(err instanceof Error ? err.message : 'Unable to summarize note.', 'error');
    } finally {
      setAssistBusy(false);
    }
  };

  const handleAppendChecklist = async (item: string) => {
    const cleanItem = cleanAiPlainText(item).trim();
    if (!cleanItem) return;
    const line = `- [ ] ${cleanItem}`;
    const updated = content.trim() ? `${content.trim()}\n${line}` : line;
    setContent(updated);
    if (selectedId) {
      await updatePrivateNote(selectedId, { content: updated }).catch(() => {});
    }
    notify('Added checklist item into your note.', 'success');
  };

  return (
    <div className="space-y-6">
      <TabHeroBanner
        scene="notes"
        eyebrow={`Owner-Locked Private Space · ${EDUPULSE_MOTTO}`}
        title="Private Parent Notes & Family Checklist"
        subtitle="Keep conference questions, homework follow-ups, medical/absence reminders, and private reflections encrypted under your personal parent account."
      />

      <div className="flex flex-wrap items-center justify-between gap-3 rounded-2xl border border-purple-200 bg-purple-50/70 px-4 py-3 text-xs text-purple-900 dark:border-purple-900/50 dark:bg-purple-950/30 dark:text-purple-100">
        <div className="flex items-center gap-2">
          <Lock className="h-4 w-4 shrink-0 text-purple-700 dark:text-purple-300" />
          <span>
            Strict owner isolation enforced: only <span className="font-semibold">{user.email}</span> can read, edit, or delete these notes. Teachers, administrators, and students have zero access.
          </span>
        </div>
        <div className="flex flex-wrap items-center gap-2 shrink-0">
          <a
            href="https://keep.google.com"
            target="_blank"
            rel="noopener noreferrer"
            title="Open Google Keep in a new tab (direct Keep API requires enterprise domain-wide delegation)"
            className="inline-flex items-center gap-1.5 whitespace-nowrap shrink-0 rounded-xl border border-amber-300 bg-white px-3 py-2 text-xs font-semibold text-slate-800 hover:bg-amber-50 dark:border-amber-800 dark:bg-slate-900 dark:text-slate-200"
          >
            <ExternalLink className="h-3.5 w-3.5" />
            <span>Open Keep</span>
          </a>
          <button
            type="button"
            onClick={onOpenFloatingPad}
            className={`inline-flex items-center gap-1.5 whitespace-nowrap shrink-0 rounded-xl px-3.5 py-2 text-xs font-semibold text-white shadow-sm transition ${palette.primaryBg} ${palette.primaryHover}`}
          >
            <StickyNote className="h-3.5 w-3.5" />
            <span>Open Floating Pad</span>
          </button>
        </div>
      </div>

      <div className="grid gap-6 lg:grid-cols-12">
        {/* Saved Notes Sidebar */}
        <div className="space-y-3 rounded-2xl border border-slate-200 bg-white p-4 dark:border-slate-800 dark:bg-slate-900 lg:col-span-4">
          <div className="flex items-center justify-between gap-2">
            <h3 className="font-display text-sm font-bold text-slate-900 dark:text-white">
              My Notes (<span className="tabular-nums">{ownNotes.length}</span>)
            </h3>
            <button
              type="button"
              onClick={handleNewNote}
              className="inline-flex items-center gap-1 rounded-lg border border-slate-200 bg-slate-50 px-2.5 py-1 text-xs font-semibold text-slate-700 hover:bg-slate-100 dark:border-slate-700 dark:bg-slate-800 dark:text-slate-200"
            >
              <Plus className="h-3.5 w-3.5" />
              <span>New</span>
            </button>
          </div>

          <div className="relative">
            <Search className="pointer-events-none absolute left-3 top-2.5 h-3.5 w-3.5 text-slate-400" />
            <input
              value={searchQuery}
              onChange={(e) => setSearchQuery(e.target.value)}
              placeholder="Search your private notes..."
              className="w-full rounded-xl border border-slate-200 bg-slate-50 py-2 pl-8 pr-3 text-xs text-slate-900 dark:border-slate-700 dark:bg-slate-950 dark:text-white"
            />
          </div>

          <div className="flex flex-wrap gap-1.5">
            <button
              type="button"
              onClick={() => setFilterCat('ALL')}
              className={`rounded-lg px-2.5 py-1 text-[11px] font-semibold transition ${
                filterCat === 'ALL'
                  ? `${palette.primaryBg} text-white`
                  : 'bg-slate-100 text-slate-600 hover:bg-slate-200 dark:bg-slate-800 dark:text-slate-300'
              }`}
            >
              All
            </button>
            {PARENT_NOTE_CATEGORIES.map((c) => (
              <button
                key={c.value}
                type="button"
                onClick={() => setFilterCat(c.value)}
                className={`rounded-lg px-2.5 py-1 text-[11px] font-semibold transition ${
                  filterCat === c.value
                    ? `${palette.primaryBg} text-white`
                    : 'bg-slate-100 text-slate-600 hover:bg-slate-200 dark:bg-slate-800 dark:text-slate-300'
                }`}
              >
                {c.label}
              </button>
            ))}
          </div>

          <div className="max-h-[460px] space-y-2 overflow-y-auto pr-1">
            {filteredNotes.length === 0 ? (
              <div className="rounded-xl border border-dashed border-slate-200 p-6 text-center text-xs text-slate-500 dark:border-slate-800 dark:text-slate-400">
                No private parent notes yet. Write one on the right to get started.
              </div>
            ) : (
              filteredNotes.map((n) => {
                const isSelected = n.id === selectedId;
                return (
                  <div
                    key={n.id}
                    className={`group rounded-xl border p-3 text-xs transition ${
                      isSelected
                        ? 'border-purple-400 bg-purple-50/70 dark:border-purple-700 dark:bg-purple-950/40'
                        : 'border-slate-200 bg-slate-50/60 hover:bg-slate-100/70 dark:border-slate-800 dark:bg-slate-950/40 dark:hover:bg-slate-800/60'
                    }`}
                  >
                    <div className="flex items-start justify-between gap-2">
                      <button
                        type="button"
                        onClick={() => loadNote(n)}
                        className="min-w-0 flex-1 text-left"
                      >
                        <div className="flex items-center gap-1.5 font-semibold text-slate-900 dark:text-white">
                          {n.pinned && <Pin className="h-3 w-3 shrink-0 text-amber-500" />}
                          <span className="truncate">{n.title || 'Untitled Note'}</span>
                          {n.mediaJson?.includes('"kind":"video"') && (
                            <span className="shrink-0 text-[10px] font-semibold text-blue-600 dark:text-blue-400">
                              · Video
                            </span>
                          )}
                        </div>
                        <p className="mt-1 line-clamp-2 text-[11px] text-slate-500 dark:text-slate-400">
                          {n.content}
                        </p>
                      </button>
                      <button
                        type="button"
                        onClick={() => handleDelete(n)}
                        aria-label="Delete note"
                        className="rounded-lg p-1 text-slate-400 hover:bg-rose-50 hover:text-rose-600 dark:hover:bg-rose-950/40"
                      >
                        <Trash2 className="h-3.5 w-3.5" />
                      </button>
                    </div>
                  </div>
                );
              })
            )}
          </div>
        </div>

        {/* Active Note Editor & AI Summary */}
        <div className="space-y-4 rounded-2xl border border-slate-200 bg-white p-5 dark:border-slate-800 dark:bg-slate-900 lg:col-span-8">
          <form onSubmit={handleSave} className="space-y-3">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <span className="text-xs font-bold uppercase tracking-wider text-slate-500 dark:text-slate-400">
                {selectedId ? 'Editing Saved Note' : 'New Private Parent Note'}
              </span>
              <div className="flex items-center gap-2">
                <button
                  type="button"
                  onClick={() => setPinned((p) => !p)}
                  className={`inline-flex items-center gap-1 rounded-lg border px-2.5 py-1 text-xs font-semibold transition ${
                    pinned
                      ? 'border-amber-300 bg-amber-50 text-amber-800 dark:border-amber-800 dark:bg-amber-950/40 dark:text-amber-200'
                      : 'border-slate-200 text-slate-600 hover:bg-slate-100 dark:border-slate-700 dark:text-slate-300'
                  }`}
                >
                  {pinned ? <Pin className="h-3.5 w-3.5" /> : <PinOff className="h-3.5 w-3.5" />}
                  <span>{pinned ? 'Pinned' : 'Pin Note'}</span>
                </button>
                <button
                  type="button"
                  disabled={assistBusy || content.trim().length < 10}
                  onClick={() => void handleSummarizeNote()}
                  className="inline-flex items-center gap-1 rounded-lg border border-indigo-200 bg-indigo-50 px-3 py-1 text-xs font-semibold text-indigo-800 hover:bg-indigo-100 disabled:opacity-50 dark:border-indigo-900/50 dark:bg-indigo-950/40 dark:text-indigo-200"
                >
                  <Wand2 className="h-3.5 w-3.5" />
                  <span>{assistBusy ? 'Writing...' : 'AI Summarize'}</span>
                </button>
              </div>
            </div>

            <div className="grid gap-3 sm:grid-cols-3">
              <input
                value={title}
                onChange={(e) => setTitle(e.target.value)}
                placeholder="Note title (e.g., Term 2 Parent Conference Questions)"
                className="sm:col-span-2 rounded-xl border border-slate-200 bg-slate-50 px-3.5 py-2 text-xs font-semibold text-slate-900 dark:border-slate-700 dark:bg-slate-950 dark:text-white"
              />
              <select
                value={category}
                onChange={(e) => setCategory(e.target.value as PrivateNoteCategory)}
                className="rounded-xl border border-slate-200 bg-slate-50 px-3 py-2 text-xs font-medium text-slate-800 dark:border-slate-700 dark:bg-slate-950 dark:text-slate-100"
              >
                {PARENT_NOTE_CATEGORIES.map((c) => (
                  <option key={c.value} value={c.value}>
                    {c.label}
                  </option>
                ))}
              </select>
            </div>

            <input
              value={subjectTag}
              onChange={(e) => setSubjectTag(e.target.value)}
              placeholder="Optional tag (e.g., Math Homework, Science Fair, Transport)"
              className="w-full rounded-xl border border-slate-200 bg-slate-50 px-3.5 py-2 text-xs text-slate-800 dark:border-slate-700 dark:bg-slate-950 dark:text-slate-200"
            />

            <textarea
              rows={9}
              value={content}
              onChange={(e) => setContent(e.target.value)}
              placeholder="Write private notes, questions for teachers, study plans, or action checklists..."
              className="w-full rounded-xl border border-slate-200 bg-white p-3.5 text-sm leading-relaxed text-slate-900 dark:border-slate-700 dark:bg-slate-950 dark:text-white"
            />

            <div className="flex flex-wrap items-center justify-between gap-2">
              <span className="text-[11px] text-slate-500 dark:text-slate-400">
                Use the Floating Pad button above anytime for video previews, uploads/links, image attachments, or diagrams.
              </span>
              <button
                type="submit"
                disabled={saving}
                className={`inline-flex items-center gap-1.5 rounded-xl px-4 py-2 text-xs font-semibold text-white disabled:opacity-50 ${palette.primaryBg} ${palette.primaryHover}`}
              >
                <Save className="h-3.5 w-3.5" />
                <span>{saving ? 'Saving...' : selectedId ? 'Update Private Note' : 'Save Private Note'}</span>
              </button>
            </div>
          </form>

          <AiWritingStatus
            active={assistBusy}
            writingText={assistWritingText}
            label="Writing AI note summary..."
            compact
          />

          {assistSummary && (
            <div className="space-y-3 rounded-xl border border-indigo-200 bg-indigo-50/50 p-4 dark:border-indigo-900/50 dark:bg-indigo-950/20">
              <div className="flex items-center gap-1.5 text-xs font-bold text-indigo-900 dark:text-indigo-200">
                <Sparkles className="h-3.5 w-3.5" />
                <span>AI Summary &amp; Action Steps</span>
              </div>
              <FormattedAiResponse text={assistSummary} compact />
              {assistTodos.length > 0 && (
                <div className="flex flex-wrap gap-1.5 pt-1">
                  {assistTodos.map((t, idx) => (
                    <button
                      key={idx}
                      type="button"
                      onClick={() => void handleAppendChecklist(t)}
                      className="rounded-lg border border-emerald-200 bg-emerald-50 px-2.5 py-1 text-[11px] font-semibold text-emerald-800 hover:bg-emerald-100 dark:border-emerald-900/50 dark:bg-emerald-950/40 dark:text-emerald-200"
                    >
                      + Checklist: {t}
                    </button>
                  ))}
                </div>
              )}
            </div>
          )}
        </div>
      </div>
    </div>
  );
};
