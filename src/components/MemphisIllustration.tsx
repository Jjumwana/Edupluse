import React, { createContext, useContext, useState } from 'react';
import {
  BarChart3,
  BookOpen,
  Building2,
  CalendarDays,
  Globe2,
  GraduationCap,
  HeartHandshake,
  MessageSquare,
  NotebookPen,
  ShieldCheck,
  Sparkles,
  Users,
} from 'lucide-react';
import { UserRole } from '../types/academic';
import { EduPulseSealLoader } from './EduPulseSealLoader';

export type MemphisScene =
  | 'campus'
  | 'classes_roster'
  | 'study'
  | 'home_hub'
  | 'timetable'
  | 'todos'
  | 'wellbeing'
  | 'makers'
  | 'teaching'
  | 'global_schools'
  | 'arcade'
  | 'arcade_legacy'
  | 'trust'
  | 'audit_governance'
  | 'library'
  | 'assessment'
  | 'gradebook_studio'
  | 'calendar'
  | 'comms'
  | 'class_chat'
  | 'actions'
  | 'academics'
  | 'reports'
  | 'governance'
  | 'welcome'
  | 'notes'
  | 'profile'
  | 'drive_hero'
  | 'drive_empty'
  | 'drive_network'
  | 'drive_copilot'
  | 'drive_welcome'
  | 'attendance'
  | 'public_student'
  | 'public_teacher'
  | 'public_admin'
  | 'public_ai'
  | 'public_drive'
  | 'public_calendar'
  | 'public_qr'
  | 'public_arcade'
  | 'public_library'
  | 'public_well'
  | 'public_global'
  | 'public_trust'
  | 'tuition'
  | 'two_factor'
  | 'clean_slate'
  | 'settings'
  | 'release_updates'
  | 'ai_tutor'
  | 'legal';

export type ArtContextRole = UserRole | 'PUBLIC';

const PortalRoleArtContext = createContext<ArtContextRole>('PUBLIC');

export const PortalRoleArtProvider: React.FC<{
  role: ArtContextRole;
  children: React.ReactNode;
}> = ({ role, children }) => (
  <PortalRoleArtContext.Provider value={role}>{children}</PortalRoleArtContext.Provider>
);

export function usePortalArtRole(): ArtContextRole {
  return useContext(PortalRoleArtContext);
}

type EditorialIconKey =
  | 'shield'
  | 'globe'
  | 'wellbeing'
  | 'graduation'
  | 'users'
  | 'calendar'
  | 'book'
  | 'chat'
  | 'chart'
  | 'notes'
  | 'building'
  | 'legal'
  | 'settings'
  | 'sparkles';

interface ResolvedArtwork {
  kind: 'raster' | 'editorial';
  src?: string;
  codeTag?: string;
  eyebrow?: string;
  metaLine?: string;
  iconKey?: EditorialIconKey;
  alt: string;
  caption: string;
  accent?: string;
  bg?: string;
  secondaryAccent?: string;
}

/**
 * Strictly non-overlapping Corporate Memphis + Flat Art artwork registry.
 * Every raster illustration (49 generated JPGs + user-attached EduPulse classroom PNG = 50 files)
 * is assigned to AT MOST ONE (portalRole, tabScene) slot across the entire application.
 * Public Landing & Sign-In never share artwork with Student, Teacher, or Administrator portals.
 */
const PUBLIC_SCENE_MAP: Partial<Record<MemphisScene, ResolvedArtwork>> = {
  public_student: {
    kind: 'raster',
    src: '/src/assets/images/campus_signin_editorial_1796298354370.jpg',
    alt: 'Students accessing EduPulse academic portal in Corporate Memphis flat art',
    caption: 'Student Academic Workspace',
  },
  public_teacher: {
    kind: 'raster',
    src: '/src/assets/images/campus_welcome_banner_1796298355725.jpg',
    alt: 'Educators collaborating in EduPulse Faculty Studio in Corporate Memphis flat art',
    caption: 'Faculty Academic Studio',
  },
  public_admin: {
    kind: 'raster',
    src: '/src/assets/images/memphis_onboarding_welcome_1795704153320.jpg',
    alt: 'School leaders welcoming verified partner schools in Corporate Memphis flat art',
    caption: 'Executive Governance Console',
  },
  public_ai: {
    kind: 'raster',
    src: '/src/assets/images/landing_ai_studio_alegria_1796561617318.jpg',
    alt: 'Educator and student collaborating in EduPulse AI Studio and Socratic Tutor in Editorial Alegria flat art',
    caption: 'AI Studio & Socratic Tutor',
  },
  public_drive: {
    kind: 'raster',
    src: '/src/assets/images/landing_classroom_sync_alegria_1796561617754.jpg',
    alt: 'Teachers and learners syncing slide decks, docs, and Classroom assignments in Editorial Alegria flat art',
    caption: 'Embedded Studio & Classroom Sync',
  },
  public_calendar: {
    kind: 'raster',
    src: '/src/assets/images/landing_calendar_campus_alegria_1796561619078.jpg',
    alt: 'School coordinator and student scheduling campus calendar events in Editorial Alegria flat art',
    caption: 'Multi-Layer Calendar',
  },
  public_qr: {
    kind: 'raster',
    src: '/src/assets/images/landing_smartattend_alegria_1796561620284.jpg',
    alt: 'Students scanning classroom SmartAttend QR code with teacher roster tablet in Editorial Alegria flat art',
    caption: 'SmartAttend QR',
  },
  public_arcade: {
    kind: 'raster',
    src: '/src/assets/images/landing_studyflow_arcade_alegria_1796561619976.jpg',
    alt: 'Learners using StudyFlow planner, hourglass timer, and STEM Arcade in Editorial Alegria flat art',
    caption: 'StudyFlow & STEM Arcade',
  },
  public_library: {
    kind: 'raster',
    src: '/src/assets/images/landing_library_labs_alegria_1796561620195.jpg',
    alt: 'Students exploring digital library books, chemistry flasks, and lab microscope in Editorial Alegria flat art',
    caption: 'Library & Lab Kits',
  },
  public_well: {
    kind: 'raster',
    src: '/src/assets/images/landing_wellbeing_alegria_1796664730357.jpg',
    alt: 'Student and counselor collaborating in confidential StudentWell and campus privacy workspace in Corporate Memphis Alegria flat art',
    caption: 'StudentWell & Trust Center',
  },
  public_global: {
    kind: 'raster',
    src: '/src/assets/images/landing_global_alegria_1796664732440.jpg',
    alt: 'Students and faculty across partner campuses connecting via Global Schools inter-school network in Corporate Memphis Alegria flat art',
    caption: 'Global Schools & Private Portals',
  },
  public_trust: {
    kind: 'raster',
    src: '/src/assets/images/landing_security_alegria_1796664732160.jpg',
    alt: 'School security administrators safeguarding verified OAuth identity, role isolation, and audit logs in Corporate Memphis Alegria flat art',
    caption: 'Zero-Trust School Verification',
  },
  legal: {
    kind: 'raster',
    src: '/src/assets/images/memphis_trust_center_1795702773065.jpg',
    alt: 'Institutional privacy, terms, and acceptable use safeguards in Corporate Memphis flat art',
    caption: 'Privacy, Terms & Acceptable Use',
  },
};

const STUDENT_SCENE_MAP: Partial<Record<MemphisScene, ResolvedArtwork>> = {
  welcome: {
    kind: 'raster',
    src: '/src/assets/images/student_figure_alegria_1798277783620.jpg',
    alt: 'Student figure seated beside geometric study flashcards, open book, and tablet in Corporate Memphis flat art',
    caption: 'Student Academic Overview',
  },
  home_hub: {
    kind: 'raster',
    src: '/src/assets/images/alegria_home_hub_dashboard_1796479754614.jpg',
    alt: 'Student reviewing Home Hub dashboard, timetable, and study progress in Alegria flat art',
    caption: 'Personal Home Hub',
  },
  actions: {
    kind: 'raster',
    src: '/src/assets/images/hope_drive_hero_1796400609759.jpg',
    alt: 'Student orchestrating chained study workflows in Corporate Memphis flat art',
    caption: 'Student Multi-Function Hub',
  },
  classes_roster: {
    kind: 'raster',
    src: '/src/assets/images/alegria_student_learning_1796477272172.jpg',
    alt: 'Students collaborating across enrolled classes in Alegria Corporate Memphis flat art',
    caption: 'My Learning & Enrolled Classes',
  },
  timetable: {
    kind: 'raster',
    src: '/src/assets/images/memphis_drive_welcome_1795977820036.jpg',
    alt: 'Student checking weekly class timetable schedule in Corporate Memphis flat art',
    caption: 'Weekly Class Timetable',
  },
  todos: {
    kind: 'raster',
    src: '/src/assets/images/memphis_academic_study_1795608061249.jpg',
    alt: 'Student checking off academic to-dos and study tasks in Corporate Memphis flat art',
    caption: 'My To-Do Tracker',
  },
  study: {
    kind: 'raster',
    src: '/src/assets/images/alegria_hope_drive_copilot_1796479753040.jpg',
    alt: 'Student reviewing assignments and course slide submissions in Alegria flat art',
    caption: 'Assignments & Submissions',
  },
  assessment: {
    kind: 'raster',
    src: '/assets/aistudio/image_105569c3.png',
    alt: 'EduPulse student classroom assessment artwork with focused learners and whiteboard',
    caption: 'Quizzes, Assessments & Grades',
  },
  teaching: {
    kind: 'raster',
    src: '/src/assets/images/alegria_ai_study_copilot_1796477274502.jpg',
    alt: 'Student learning with EduPulse AI Studio and Socratic Tutor in Alegria flat art',
    caption: 'AI Studio & Socratic Tutor',
  },
  arcade: {
    kind: 'raster',
    src: '/src/assets/images/alegria_studyflow_arcade_1796479753356.jpg',
    alt: 'Student managing StudyFlow revision blocks in Alegria Corporate Memphis flat art',
    caption: 'StudyFlow Planner',
  },
  arcade_legacy: {
    kind: 'raster',
    src: '/src/assets/images/memphis_stem_arcade_1795702773696.jpg',
    alt: 'Students solving STEM Arcade equations on interactive tablets in Corporate Memphis flat art',
    caption: 'Interactive STEM Learning Arcade',
  },
  library: {
    kind: 'raster',
    src: '/src/assets/images/memphis_digital_library_1795702774110.jpg',
    alt: 'Students exploring digital library slides, textbooks, and science labs in Corporate Memphis flat art',
    caption: 'Library, Docs & Science Labs',
  },
  class_chat: {
    kind: 'raster',
    src: '/src/assets/images/hope_drive_copilot_1796400610902.jpg',
    alt: 'Students exchanging study notes and slides in Class Chat in Corporate Memphis flat art',
    caption: 'Student Class Chat',
  },
  comms: {
    kind: 'raster',
    src: '/src/assets/images/memphis_comms_dispatch_1795704152460.jpg',
    alt: 'Student reading verified campus dispatches in SchoolConnect Corporate Memphis flat art',
    caption: 'SchoolConnect Notices',
  },
  calendar: {
    kind: 'raster',
    src: '/src/assets/images/memphis_campus_calendar_1795704151380.jpg',
    alt: 'Student planning monthly school calendar milestones in Corporate Memphis flat art',
    caption: 'School Calendar',
  },
  attendance: {
    kind: 'raster',
    src: '/src/assets/images/alegria_smartattend_qr_1796479752328.jpg',
    alt: 'Student scanning classroom SmartAttend QR attendance code in Alegria flat art',
    caption: 'SmartAttend QR Check-In',
  },
  wellbeing: {
    kind: 'raster',
    src: '/src/assets/images/memphis_student_wellbeing_1795608062982.jpg',
    alt: 'Student practicing calm wellbeing mindfulness in Corporate Memphis flat art',
    caption: 'StudentWell Journal & Care',
  },
  makers: {
    kind: 'raster',
    src: '/src/assets/images/memphis_innovation_makers_1795608062027.jpg',
    alt: 'Students prototyping robotics and maker fair projects in Corporate Memphis flat art',
    caption: 'Student Innovation Hub',
  },
  trust: {
    kind: 'raster',
    src: '/src/assets/images/alegria_trust_compliance_1796479754811.jpg',
    alt: 'Student verifying privacy keys and account security in Alegria Corporate Memphis flat art',
    caption: 'Student Trust Center',
  },
  gradebook_studio: {
    kind: 'raster',
    src: '/src/assets/images/memphis_student_transcripts_1797323805357.jpg',
    alt: 'Student inspecting verified academic transcripts and GPA cards in Corporate Memphis Alegria flat art',
    caption: 'Transcripts & Term Standing',
  },
  two_factor: {
    kind: 'raster',
    src: '/src/assets/images/memphis_twofactor_trust_1797323804882.jpg',
    alt: 'Student securing account with Two-Factor Authentication authenticator QR and security shield in Corporate Memphis flat art',
    caption: 'Two-Factor Account Security',
  },
  profile: {
    kind: 'raster',
    src: '/src/assets/images/student_profile_alegria_1796839320884.jpg',
    alt: 'High school student reviewing digital campus ID badge and study shield in Corporate Memphis Alegria flat art',
    caption: 'Student Campus Profile',
  },
  notes: {
    kind: 'raster',
    src: '/src/assets/images/notes_student_alegria_1796921316201.jpg',
    alt: 'Student writing study notes and goals in Private Notes Studio in Alegria flat art',
    caption: 'Student Private Notes Studio',
  },
  settings: {
    kind: 'raster',
    src: '/src/assets/images/memphis_settings_offline_1797323804463.jpg',
    alt: 'Student configuring language, accessibility display, and offline sync settings in Corporate Memphis flat art',
    caption: 'Student Portal Preferences',
  },
  ai_tutor: {
    kind: 'raster',
    src: '/src/assets/images/socratic_ai_tutor_alegria_1798275321393.jpg',
    alt: 'Student ascending stepping-stone bookshelves toward glowing insight prism with Socratic AI tutor in Alegria flat art',
    caption: 'Socratic AI Tutor & Guided Hints',
  },
  legal: {
    kind: 'raster',
    src: '/src/assets/images/landing_security_alegria_1796664732160.jpg',
    alt: 'Student privacy safeguards and campus acceptable use in Alegria flat art',
    caption: 'Privacy, Terms & Acceptable Use',
  },
  drive_network: {
    kind: 'raster',
    src: '/src/assets/images/hope_drive_network_1796400611361.jpg',
    alt: 'Students sharing resource packs across campus study circles in Alegria flat art',
    caption: 'Study Circles & Campus Channels',
  },
  drive_empty: {
    kind: 'raster',
    src: '/src/assets/images/hope_drive_empty_1796400608801.jpg',
    alt: 'Clean digital resource library ready for shared student study files in Alegria flat art',
    caption: 'Ready for Shared Study Files',
  },
};

const TEACHER_SCENE_MAP: Partial<Record<MemphisScene, ResolvedArtwork>> = {
  welcome: {
    kind: 'raster',
    src: '/src/assets/images/teacher_figure_alegria_1798277786089.jpg',
    alt: 'Educator figure gesturing beside geometric lesson cards on a flat whiteboard in Corporate Memphis flat art',
    caption: 'Teacher Studio Overview',
  },
  actions: {
    kind: 'raster',
    src: '/src/assets/images/memphis_drive_network_1795977821440.jpg',
    alt: 'Educator launching chained teaching workflows in Corporate Memphis flat art',
    caption: 'Teacher Multi-Function Hub',
  },
  classes_roster: {
    kind: 'raster',
    src: '/src/assets/images/memphis_campus_collab_1795608060170.jpg',
    alt: 'Faculty managing class rosters and cohorts in Corporate Memphis flat art',
    caption: 'Faculty Classes & Rosters',
  },
  timetable: {
    kind: 'raster',
    src: '/src/assets/images/hope_drive_empty_1796400608801.jpg',
    alt: 'Teacher coordinating weekly teaching blocks in Corporate Memphis flat art',
    caption: 'Faculty Teaching Timetable',
  },
  study: {
    kind: 'raster',
    src: '/src/assets/images/teacher_assignments_flat_1796559936531.jpg',
    alt: 'Teacher publishing assignments and reviewing submissions in Alegria Corporate Memphis flat art',
    caption: 'Teacher Assignments & Grading Queue',
  },
  assessment: {
    kind: 'raster',
    src: '/src/assets/images/alegria_teacher_assessments_1796477273333.jpg',
    alt: 'Educator grading assessments and rubric scorecards in Alegria Corporate Memphis flat art',
    caption: 'Faculty Assessment Studio',
  },
  teaching: {
    kind: 'raster',
    src: '/src/assets/images/memphis_ai_teaching_1795608062091.jpg',
    alt: 'Educator drafting lesson plans and slides with AI Assistant in Corporate Memphis flat art',
    caption: 'AI Studio & Teaching Assistant',
  },
  library: {
    kind: 'raster',
    src: '/src/assets/images/teacher_library_flat_1796559935307.jpg',
    alt: 'Teacher curating digital textbooks, slide decks, and lab kits in Alegria Corporate Memphis flat art',
    caption: 'Faculty Library, Slides & Lab Kits',
  },
  class_chat: {
    kind: 'raster',
    src: '/src/assets/images/hope_drive_network_1796400611361.jpg',
    alt: 'Teacher moderating classroom chat and feedback threads in Corporate Memphis flat art',
    caption: 'Faculty Class Chat',
  },
  comms: {
    kind: 'raster',
    src: '/src/assets/images/memphis_drive_hero_1795977819206.jpg',
    alt: 'Educator composing Notice Bot and Gmail broadcasts in Corporate Memphis flat art',
    caption: 'Notice Bot & Gmail Dispatch',
  },
  calendar: {
    kind: 'raster',
    src: '/src/assets/images/teacher_calendar_flat_1796559936261.jpg',
    alt: 'Educator scheduling term milestones on School Calendar in Alegria Corporate Memphis flat art',
    caption: 'Faculty Academic Calendar',
  },
  attendance: {
    kind: 'raster',
    src: '/src/assets/images/alegria_hope_drive_1796477274867.jpg',
    alt: 'Teacher projecting SmartAttend QR session and live class roster in Alegria flat art',
    caption: 'Faculty SmartAttend QR',
  },
  wellbeing: {
    kind: 'raster',
    src: '/src/assets/images/alegria_wellbeing_makers_1796477275026.jpg',
    alt: 'Educator reviewing StudentWell policy boundaries in Alegria Corporate Memphis flat art',
    caption: 'StudentWell Faculty Policy',
  },
  makers: {
    kind: 'raster',
    src: '/src/assets/images/hope_drive_studio_1796400612323.jpg',
    alt: 'Teacher mentoring student innovation showcases and STEM prototypes in Corporate Memphis flat art',
    caption: 'Faculty Innovation Review',
  },
  global_schools: {
    kind: 'raster',
    src: '/src/assets/images/memphis_global_schools_1795702772118.jpg',
    alt: 'Educator connecting partner campuses in Global Schools Corporate Memphis flat art',
    caption: 'Global Schools Collaboration',
  },
  trust: {
    kind: 'raster',
    src: '/src/assets/images/memphis_trust_center_1795702773065.jpg',
    alt: 'Teacher inspecting institutional security controls in Trust Center Corporate Memphis flat art',
    caption: 'Faculty Trust & Compliance',
  },
  gradebook_studio: {
    kind: 'raster',
    src: '/src/assets/images/alegria_gradebooks_studio_1796479752794.jpg',
    alt: 'Faculty rubric gradebook columns and signed transcripts in Alegria flat art',
    caption: 'Gradebooks & Promotions',
  },
  profile: {
    kind: 'raster',
    src: '/src/assets/images/teacher_profile_alegria_1796839321292.jpg',
    alt: 'Educator inspecting verified faculty credential badge and lesson cards in Corporate Memphis Alegria flat art',
    caption: 'Faculty Campus Profile',
  },
  notes: {
    kind: 'raster',
    src: '/src/assets/images/notes_teacher_alegria_1796921315747.jpg',
    alt: 'Teacher drafting lesson prep and feedback notes in Private Notes Studio in Alegria flat art',
    caption: 'Teacher Lesson Prep Studio',
  },
  two_factor: {
    kind: 'raster',
    src: '/src/assets/images/memphis_twofactor_trust_1797323804882.jpg',
    alt: 'Educator protecting studio with Two-Factor Authentication authenticator codes in Corporate Memphis flat art',
    caption: 'Faculty Two-Factor Security',
  },
  clean_slate: {
    kind: 'raster',
    src: '/src/assets/images/memphis_clean_campus_slate_1797323805445.jpg',
    alt: 'Clean organized digital classroom desk ready for new partner courses in Corporate Memphis flat art',
    caption: 'Clean Studio Workspace',
  },
  settings: {
    kind: 'raster',
    src: '/src/assets/images/memphis_settings_offline_1797323804463.jpg',
    alt: 'Teacher accessibility, language, and offline sync controls in Corporate Memphis flat art',
    caption: 'Educator Display & Accessibility',
  },
  legal: {
    kind: 'raster',
    src: '/src/assets/images/landing_security_alegria_1796664732160.jpg',
    alt: 'Faculty privacy policy and acceptable use in Alegria flat art',
    caption: 'Privacy, Terms & Educator AUP',
  },
  ai_tutor: {
    kind: 'raster',
    src: '/src/assets/images/socratic_ai_tutor_alegria_1798275321393.jpg',
    alt: 'Socratic AI study guidance and structured inquiry illustration in Alegria flat art',
    caption: 'Socratic AI Guidance',
  },
  drive_network: {
    kind: 'raster',
    src: '/src/assets/images/hope_drive_hero_1796400609759.jpg',
    alt: 'Faculty shared resource network in Corporate Memphis flat art',
    caption: 'Shared Curriculum Resource Network',
  },
  drive_empty: {
    kind: 'raster',
    src: '/src/assets/images/memphis_drive_empty_1795977817766.jpg',
    alt: 'Teacher curriculum channel vault in Corporate Memphis flat art',
    caption: 'Publish Class Packs & Slides',
  },
};

const ADMIN_SCENE_MAP: Partial<Record<MemphisScene, ResolvedArtwork>> = {
  welcome: {
    kind: 'raster',
    src: '/src/assets/images/admin_figure_alegria_1798277786543.jpg',
    alt: 'School administrator executive figure balancing governance folders, campus arch, and chart blocks in Corporate Memphis flat art',
    caption: 'Executive Governance Overview',
  },
  actions: {
    kind: 'raster',
    src: '/src/assets/images/memphis_admin_governance_1795704153514.jpg',
    alt: 'Administrator running multi-school workflow automations in Corporate Memphis flat art',
    caption: 'Governance Multi-Function Hub',
  },
  academics: {
    kind: 'raster',
    src: '/src/assets/images/drive_empty_flat_1796323344081.jpg',
    alt: 'Administrator structuring academic years, terms, and subjects in Corporate Memphis flat art',
    caption: 'Academic Years, Terms & Subjects',
  },
  assessment: {
    kind: 'raster',
    src: '/src/assets/images/memphis_assessment_studio_1795704151161.jpg',
    alt: 'Administrator overseeing campus assessment quality and rubrics in Corporate Memphis flat art',
    caption: 'Campus Assessment Oversight',
  },
  gradebook_studio: {
    kind: 'raster',
    src: '/src/assets/images/alegria_gradebooks_studio_1796479752794.jpg',
    alt: 'Administrator auditing verified GPA gradebooks and promotions in Alegria flat art',
    caption: 'Verified Transcripts & Promotions',
  },
  teaching: {
    kind: 'raster',
    src: '/src/assets/images/admin_ai_studio_flat_1796559937706.jpg',
    alt: 'Administrator governing multimodal AI Studio across schools in Alegria Corporate Memphis flat art',
    caption: 'Multimodal AI Governance Studio',
  },
  library: {
    kind: 'raster',
    src: '/src/assets/images/memphis_drive_empty_1795977817766.jpg',
    alt: 'Administrator curating inter-school library catalog and slides in Corporate Memphis flat art',
    caption: 'Institutional Library & Archive',
  },
  attendance: {
    kind: 'raster',
    src: '/src/assets/images/admin_attendance_flat_1796559937159.jpg',
    alt: 'Administrator monitoring school-wide attendance compliance in Alegria Corporate Memphis flat art',
    caption: 'School-Wide Attendance Analytics',
  },
  governance: {
    kind: 'raster',
    src: '/src/assets/images/admin_users_schools_flat_1796559938526.jpg',
    alt: 'Administrator assigning partner school roles and permissions in Alegria Corporate Memphis flat art',
    caption: 'Users & Schools Governance',
  },
  global_schools: {
    kind: 'raster',
    src: '/src/assets/images/global_network_flat_1796323343881.jpg',
    alt: 'Administrator connecting worldwide partner school campuses in Corporate Memphis flat art',
    caption: 'Worldwide Partner School Network',
  },
  audit_governance: {
    kind: 'raster',
    src: '/src/assets/images/alegria_admin_governance_1796477272902.jpg',
    alt: 'Administrator inspecting immutable governance audit logs in Alegria Corporate Memphis flat art',
    caption: 'Immutable Audit & Thresholds',
  },
  classes_roster: {
    kind: 'raster',
    src: '/src/assets/images/admin_classes_roster_alegria_1796563668661.jpg',
    alt: 'School administrator and faculty coordinating campus classes and enrollment rosters in Editorial Alegria flat art',
    caption: 'Campus Classes & Rosters',
  },
  timetable: {
    kind: 'raster',
    src: '/src/assets/images/memphis_campus_calendar_1795704151380.jpg',
    alt: 'Administrator synchronizing school-wide timetables in Corporate Memphis flat art',
    caption: 'Master Campus Timetable',
  },
  study: {
    kind: 'raster',
    src: '/src/assets/images/admin_assignments_audit_alegria_1796563670619.jpg',
    alt: 'Academic director auditing assignments, rubrics, and presentation slides in Editorial Alegria flat art',
    caption: 'Campus Assignment Audit',
  },
  class_chat: {
    kind: 'raster',
    src: '/src/assets/images/hope_drive_copilot_1796400610902.jpg',
    alt: 'Administrator overseeing faculty and class communication channels in Alegria flat art',
    caption: 'Class & Staff Chat',
  },
  comms: {
    kind: 'raster',
    src: '/src/assets/images/memphis_comms_dispatch_1795704152460.jpg',
    alt: 'Administrator broadcasting executive notices in Corporate Memphis flat art',
    caption: 'Notice Bot & Executive Comms',
  },
  calendar: {
    kind: 'raster',
    src: '/src/assets/images/admin_calendar_campus_alegria_1796563670467.jpg',
    alt: 'School principal scheduling term dates, bell alarms, and calendar milestones in Editorial Alegria flat art',
    caption: 'Institutional Calendar',
  },
  wellbeing: {
    kind: 'raster',
    src: '/src/assets/images/admin_studentwell_triage_alegria_1796563670419.jpg',
    alt: 'Counselor and administrator supporting student wellbeing triage privately in Editorial Alegria flat art',
    caption: 'Counselor Triage & Wellbeing',
  },
  makers: {
    kind: 'raster',
    src: '/src/assets/images/memphis_innovation_makers_1795608062027.jpg',
    alt: 'Administrator sponsoring campus STEM innovation grants in Corporate Memphis flat art',
    caption: 'Innovation Hub & Makers',
  },
  reports: {
    kind: 'raster',
    src: '/src/assets/images/admin_reports_analytics_alegria_1796563669226.jpg',
    alt: 'School executive analyzing live campus operational metrics and AI briefs in Editorial Alegria flat art',
    caption: 'Analytics & AI Executive Brief',
  },
  trust: {
    kind: 'raster',
    src: '/src/assets/images/admin_trust_center_alegria_1796563669331.jpg',
    alt: 'Administrator connecting full 11-app Google Workspace OAuth security and identity controls in Editorial Alegria flat art',
    caption: 'Trust Center & Workspace Sync',
  },
  profile: {
    kind: 'raster',
    src: '/src/assets/images/admin_profile_alegria_1796839321316.jpg',
    alt: 'School administrator alongside governance shield crest and campus directory in Corporate Memphis Alegria flat art',
    caption: 'Administrator Identity',
  },
  notes: {
    kind: 'raster',
    src: '/src/assets/images/notes_admin_alegria_1796921315427.jpg',
    alt: 'School administrator recording executive leadership memos in Private Notes Studio in Alegria flat art',
    caption: 'Executive Private Memo Studio',
  },
  tuition: {
    kind: 'raster',
    src: '/src/assets/images/memphis_tuition_fees_1797323803248.jpg',
    alt: 'School bursar and parents reviewing tuition invoices and official payment receipts in Corporate Memphis flat art',
    caption: 'Tuition Billing & Fee Ledger',
  },
  two_factor: {
    kind: 'raster',
    src: '/src/assets/images/memphis_twofactor_trust_1797323804882.jpg',
    alt: 'Administrator configuring Zero-Trust Two-Factor Authentication and backup codes in Corporate Memphis flat art',
    caption: 'Admin Two-Factor Security',
  },
  clean_slate: {
    kind: 'raster',
    src: '/src/assets/images/memphis_clean_campus_slate_1797323805445.jpg',
    alt: 'Fresh clean platform administration registry ready for partner schools in Corporate Memphis flat art',
    caption: 'Clean Platform Slate',
  },
  settings: {
    kind: 'raster',
    src: '/src/assets/images/memphis_settings_offline_1797323804463.jpg',
    alt: 'Administrator display, connectivity, and offline sync controls in Corporate Memphis flat art',
    caption: 'Accessibility & Display Controls',
  },
  legal: {
    kind: 'raster',
    src: '/src/assets/images/landing_security_alegria_1796664732160.jpg',
    alt: 'Administrator legal and privacy compliance framework in Alegria flat art',
    caption: 'Privacy, Terms & Acceptable Use',
  },
  ai_tutor: {
    kind: 'raster',
    src: '/src/assets/images/socratic_ai_tutor_alegria_1798275321393.jpg',
    alt: 'Socratic AI guidance and academic integrity coaching in Alegria flat art',
    caption: 'Socratic AI Tutor Overview',
  },
  drive_network: {
    kind: 'raster',
    src: '/src/assets/images/hope_drive_network_1796400611361.jpg',
    alt: 'Administrator resource channel governance in Alegria flat art',
    caption: 'Shared Governance Resource Hub',
  },
  drive_empty: {
    kind: 'raster',
    src: '/src/assets/images/hope_drive_empty_1796400608801.jpg',
    alt: 'Administrator institutional channel repository in Alegria flat art',
    caption: 'Ready for Campus Policy & Files',
  },
};

const MANAGER_SCENE_MAP: Partial<Record<MemphisScene, ResolvedArtwork>> = {
  ...ADMIN_SCENE_MAP,
  welcome: {
    kind: 'raster',
    src: '/src/assets/images/manager_figure_alegria_1798277786294.jpg',
    alt: 'Systems manager figure arranging network campus nodes, toggles, and audit checklists in Corporate Memphis flat art',
    caption: 'Manager Operations Console',
  },
  notes: {
    kind: 'raster',
    src: '/src/assets/images/notes_manager_alegria_1798275321967.jpg',
    alt: 'Platform manager drafting operational notes, pinned task cards, and encrypted command memos in Alegria flat art',
    caption: 'Manager Command Notes Studio',
  },
  release_updates: {
    kind: 'raster',
    src: '/src/assets/images/manager_releases_alegria_1798275321033.jpg',
    alt: 'Platform managers launching paper-plane release updates across connected school campuses in Alegria flat art',
    caption: 'Release Updates Rollout Console',
  },
};

const PARENT_SCENE_MAP: Partial<Record<MemphisScene, ResolvedArtwork>> = {
  welcome: {
    kind: 'raster',
    src: '/src/assets/images/parent_figure_alegria_1798277786554.jpg',
    alt: 'Supportive parent figure holding a family calendar card and checking a child progress tablet in Corporate Memphis flat art',
    caption: 'Parent Family Welcome',
  },
  home_hub: {
    kind: 'raster',
    src: '/src/assets/images/parent_features_alegria_1796725200927.jpg',
    alt: 'Parent Home Hub showcasing child attendance, grades, private AI, and Workspace tools in Alegria flat art',
    caption: 'Parental Features Hub',
  },
  attendance: {
    kind: 'raster',
    src: '/src/assets/images/parent_grades_attendance_alegria_1796725201860.jpg',
    alt: 'Parent reviewing linked child attendance calendar and read-only gradebook in Alegria flat art',
    caption: 'Child Attendance & Punctuality',
  },
  gradebook_studio: {
    kind: 'raster',
    src: '/src/assets/images/parent_gradebook_alegria_1798275318634.jpg',
    alt: 'Parent and student reviewing academic transcript cards and subject bar chart on a tablet in Alegria flat art',
    caption: 'Child Gradebook (Read-Only)',
  },
  assessment: {
    kind: 'raster',
    src: '/src/assets/images/alegria_teacher_assessments_1796477273333.jpg',
    alt: 'Parent inspecting child quiz scores and rubric assessment feedback in Alegria flat art',
    caption: 'Child Assessments & Grades',
  },
  teaching: {
    kind: 'raster',
    src: '/src/assets/images/parent_ai_inspire_alegria_1796725202537.jpg',
    alt: 'Parent private AI coach and daily inspirational family guidance in Alegria flat art',
    caption: 'Private AI & Inspirational Coach',
  },
  ai_tutor: {
    kind: 'raster',
    src: '/src/assets/images/socratic_ai_tutor_alegria_1798275321393.jpg',
    alt: 'Guided Socratic family coaching and step-by-step learning milestones in Alegria flat art',
    caption: 'Guided Family Coaching Prompts',
  },
  calendar: {
    kind: 'raster',
    src: '/src/assets/images/parent_term_calendar_alegria_1796725202477.jpg',
    alt: 'Parent viewing school calendar, academic terms, and weekly timetable in Alegria flat art',
    caption: 'School Calendar & Term Plan',
  },
  comms: {
    kind: 'raster',
    src: '/src/assets/images/parent_workspace_chat_alegria_1796725202430.jpg',
    alt: 'Parent reading campus notices and chatting securely with school faculty in Alegria flat art',
    caption: 'Family Notices & Staff Chat',
  },
  class_chat: {
    kind: 'raster',
    src: '/src/assets/images/parent_workspace_alegria_1798275320395.jpg',
    alt: 'Parent connecting Google Calendar, Gmail, Drive, and Meet tiles around a home laptop in Alegria flat art',
    caption: 'Connected Google Workspace Hub',
  },
  trust: {
    kind: 'raster',
    src: '/src/assets/images/parent_trust_privacy_alegria_1798275318116.jpg',
    alt: 'Guardian holding family privacy shield while receiving a verified key from an educator in Alegria flat art',
    caption: 'Privacy & Trust Safeguards',
  },
  profile: {
    kind: 'raster',
    src: '/src/assets/images/parent_profile_alegria_1796839322136.jpg',
    alt: 'Parent guardian holding verified home-school card with family link crest in Corporate Memphis Alegria flat art',
    caption: 'Parent Campus Identity',
  },
  notes: {
    kind: 'raster',
    src: '/src/assets/images/notes_parent_alegria_1796921317347.jpg',
    alt: 'Parent capturing family study plans and conference reminders in Private Notes Studio in Alegria flat art',
    caption: 'Parent Private Family Notes',
  },
  tuition: {
    kind: 'raster',
    src: '/src/assets/images/memphis_tuition_fees_1797323803248.jpg',
    alt: 'Parent reviewing family tuition statements and verified fee receipts in Corporate Memphis flat art',
    caption: 'Family Tuition & Fee Receipts',
  },
  two_factor: {
    kind: 'raster',
    src: '/src/assets/images/memphis_twofactor_trust_1797323804882.jpg',
    alt: 'Parent securing family account with Two-Factor Authentication in Corporate Memphis flat art',
    caption: 'Family Two-Factor Security',
  },
  settings: {
    kind: 'raster',
    src: '/src/assets/images/memphis_settings_offline_1797323804463.jpg',
    alt: 'Parent portal language, accessibility, and privacy lock preferences in Corporate Memphis flat art',
    caption: 'Parent Portal Preferences',
  },
  legal: {
    kind: 'raster',
    src: '/src/assets/images/alegria_trust_compliance_1796479754811.jpg',
    alt: 'Parent legal and student privacy safeguards in Alegria flat art',
    caption: 'Privacy, Terms & Acceptable Use',
  },
};

function resolveSceneForRole(scene: MemphisScene, role: ArtContextRole): ResolvedArtwork {
  if (role === 'PUBLIC') {
    return (
      PUBLIC_SCENE_MAP[scene] || {
        kind: 'editorial',
        codeTag: 'EDU · PUB',
        eyebrow: 'Inter-School Ecosystem',
        caption: 'EduPulse Verified Campus Network',
        metaLine: 'Multi-School Identity · Google Workspace · Gemini AI',
        iconKey: 'globe',
        alt: `EduPulse ${scene} architectural overview`,
        accent: '#2563EB',
        bg: '#EFF6FF',
      }
    );
  }
  const roleMap =
    role === 'STUDENT'
      ? STUDENT_SCENE_MAP
      : role === 'TEACHER'
      ? TEACHER_SCENE_MAP
      : role === 'PARENT'
      ? PARENT_SCENE_MAP
      : role === 'MANAGER'
      ? MANAGER_SCENE_MAP
      : ADMIN_SCENE_MAP;

  if (roleMap[scene]) {
    return roleMap[scene]!;
  }

  const roleTag =
    role === 'STUDENT'
      ? 'STU'
      : role === 'TEACHER'
      ? 'FAC'
      : role === 'PARENT'
      ? 'PAR'
      : role === 'MANAGER'
      ? 'MGR'
      : 'ADM';
  return {
    kind: 'editorial',
    codeTag: `${roleTag} · SYS`,
    eyebrow: `${role.charAt(0)}${role.slice(1).toLowerCase()} Workspace`,
    caption: `${role.charAt(0)}${role.slice(1).toLowerCase()} ${scene.replace(/_/g, ' ')}`,
    metaLine: 'Role Scoped · Real-Time Sync · Audit Protected',
    iconKey: 'sparkles',
    alt: `EduPulse ${role.toLowerCase()} ${scene} workspace overview`,
    accent:
      role === 'STUDENT'
        ? '#0D9488'
        : role === 'TEACHER'
        ? '#4F46E5'
        : role === 'PARENT'
        ? '#9333EA'
        : '#2563EB',
    bg:
      role === 'STUDENT'
        ? '#F0FDFA'
        : role === 'TEACHER'
        ? '#EEF2FF'
        : role === 'PARENT'
        ? '#FAF5FF'
        : '#EFF6FF',
  };
}

function renderEditorialIcon(iconKey: EditorialIconKey | undefined, color: string) {
  const props = { className: 'h-4.5 w-4.5 shrink-0', style: { color } };
  switch (iconKey) {
    case 'shield':
      return <ShieldCheck {...props} />;
    case 'globe':
      return <Globe2 {...props} />;
    case 'wellbeing':
      return <HeartHandshake {...props} />;
    case 'graduation':
      return <GraduationCap {...props} />;
    case 'users':
      return <Users {...props} />;
    case 'calendar':
      return <CalendarDays {...props} />;
    case 'book':
      return <BookOpen {...props} />;
    case 'chat':
      return <MessageSquare {...props} />;
    case 'chart':
      return <BarChart3 {...props} />;
    case 'notes':
      return <NotebookPen {...props} />;
    case 'building':
      return <Building2 {...props} />;
    case 'legal':
      return <ShieldCheck {...props} />;
    case 'settings':
      return <Sparkles {...props} />;
    default:
      return <Sparkles {...props} />;
  }
}

/**
 * Clean, silhouette-free editorial fallback surface rendered only when an image asset cannot load.
 * Contains zero cartoon SVG figures and zero boxed monospace code-tag pills.
 */
const AlegriaGeometricBanner: React.FC<{
  codeTag?: string;
  eyebrow?: string;
  caption: string;
  metaLine?: string;
  iconKey?: EditorialIconKey;
  accent?: string;
  secondaryAccent?: string;
  bg?: string;
  alt: string;
  crestCode?: string;
  schoolLabel?: string;
  className?: string;
}> = ({
  eyebrow = 'Academic Workspace',
  caption,
  metaLine = 'Verified Domain · Live Sync',
  iconKey = 'sparkles',
  accent = '#2563EB',
  bg = '#EFF6FF',
  alt,
  crestCode,
  schoolLabel,
  className = '',
}) => (
  <div
    className={`relative flex flex-col justify-between overflow-hidden rounded-xl border border-slate-200/90 bg-white p-5 text-left dark:border-slate-800 dark:bg-slate-950 ${className}`}
    style={{
      backgroundImage: `radial-gradient(circle at 88% 20%, ${bg} 0%, transparent 62%)`,
    }}
    role="img"
    aria-label={alt}
  >
    <div className="relative z-10 flex items-center gap-2.5 min-w-0">
      <div className="flex h-9 w-9 shrink-0 items-center justify-center rounded-xl border border-slate-200/90 bg-white dark:border-slate-700 dark:bg-slate-900">
        {renderEditorialIcon(iconKey, accent)}
      </div>
      <div className="min-w-0 text-[11px] font-medium text-slate-500 dark:text-slate-400">
        <span className="truncate">{eyebrow}</span>
        {crestCode && (
          <>
            <span aria-hidden="true"> · </span>
            <span className="font-mono font-semibold text-slate-700 dark:text-slate-200">
              {crestCode}
            </span>
          </>
        )}
      </div>
    </div>

    <div className="relative z-10 mt-auto pt-5">
      <div className="text-balance font-display text-base font-bold tracking-tight text-slate-900 dark:text-white">
        {caption}
      </div>
      <div className="mt-1 text-xs text-slate-500 dark:text-slate-400">
        {schoolLabel ? `${schoolLabel} · ${metaLine}` : metaLine}
      </div>
    </div>
  </div>
);

export interface DomainCharacterBrand {
  schoolName?: string;
  domain?: string;
  code?: string;
  accentColor?: string;
  isCustomDomain?: boolean;
}

export type CorporateMemphisPose =
  | 'welcome'
  | 'login'
  | 'campus_gate'
  | 'drive'
  | 'drive_pdf'
  | 'drive_slide'
  | 'drive_sheet'
  | 'drive_doc'
  | 'drive_code'
  | 'drive_form'
  | 'drive_media'
  | 'drive_network'
  | 'notes'
  | 'graders'
  | 'global_map'
  | 'ai_tutor';

const DOMAIN_CHARACTER_PALETTES = [
  { primary: '#2563EB', secondary: '#0EA5E9', soft: '#DBEAFE', warm: '#F59E0B' },
  { primary: '#0F766E', secondary: '#10B981', soft: '#CCFBF1', warm: '#F59E0B' },
  { primary: '#4338CA', secondary: '#6366F1', soft: '#E0E7FF', warm: '#F97316' },
  { primary: '#0369A1', secondary: '#06B6D4', soft: '#E0F2FE', warm: '#EAB308' },
  { primary: '#6D28D9', secondary: '#A855F7', soft: '#F3E8FF', warm: '#EC4899' },
  { primary: '#B45309', secondary: '#F59E0B', soft: '#FEF3C7', warm: '#0D9488' },
  { primary: '#BE123C', secondary: '#F43F5E', soft: '#FFE4E6', warm: '#2563EB' },
];

function hashBrandSeed(value: string): number {
  let h = 2166136261;
  for (let i = 0; i < value.length; i += 1) {
    h ^= value.charCodeAt(i);
    h = Math.imul(h, 16777619);
  }
  return Math.abs(h);
}

function resolveCharacterPalette(brand?: DomainCharacterBrand) {
  const customHex = (brand?.accentColor || '').trim();
  const key = (brand?.domain || brand?.schoolName || 'edupulse').toLowerCase();
  const base = DOMAIN_CHARACTER_PALETTES[hashBrandSeed(key) % DOMAIN_CHARACTER_PALETTES.length];
  if (brand?.isCustomDomain && /^#[0-9a-f]{6}$/i.test(customHex)) {
    return {
      primary: customHex,
      secondary: base.secondary,
      soft: `${customHex}1f`,
      warm: base.warm,
    };
  }
  if (brand?.isCustomDomain) return base;
  return DOMAIN_CHARACTER_PALETTES[0];
}

function deriveCrestMonogram(brand?: DomainCharacterBrand): string {
  const cleanCode = (brand?.code || '').replace(/[^a-zA-Z0-9]/g, '').toUpperCase().slice(0, 3);
  if (cleanCode) return cleanCode;
  const cleanName = (brand?.schoolName || '').trim();
  if (cleanName && !cleanName.toLowerCase().includes('edupulse')) {
    const words = cleanName.split(/\s+/).filter(Boolean);
    const letters = words.map((w) => w[0]).join('').toUpperCase().slice(0, 3);
    if (letters) return letters;
  }
  const cleanDom = (brand?.domain || '').split('.')[0] || '';
  return cleanDom.replace(/[^a-zA-Z0-9]/g, '').toUpperCase().slice(0, 3) || 'EDU';
}

export const CampusEditorialArtwork: React.FC<{
  variant: 'signin' | 'welcome';
  role?: UserRole;
  domainBrand?: DomainCharacterBrand;
  className?: string;
  alt?: string;
}> = ({ variant, role, domainBrand, className = '', alt }) => {
  const [failed, setFailed] = useState(false);
  const contextRole = usePortalArtRole();
  const pal = resolveCharacterPalette(domainBrand);
  const isCustom = Boolean(domainBrand?.isCustomDomain);
  const crestCode = deriveCrestMonogram(domainBrand);

  const effectiveRole: ArtContextRole =
    variant === 'signin' ? 'PUBLIC' : role || contextRole || 'STUDENT';

  // Sign-In uses its own dedicated flat art banner never used inside any portal.
  // Overview Welcome uses the portal-exclusive `welcome` scene (including Parent Alegria artwork).
  const src =
    variant === 'signin'
      ? '/src/assets/images/campus_signin_flat_1796323342939.jpg'
      : resolveSceneForRole('welcome', effectiveRole).src ||
        '/src/assets/images/portal_student_flat_1796323341585.jpg';

  const defaultAlt =
    variant === 'signin'
      ? 'Students and faculty signing into verified EduPulse campus network in Corporate Memphis flat art'
      : effectiveRole === 'MANAGER'
      ? 'Primary administrators and trusted IT operators managing the EduPulse network in Corporate Memphis flat art'
      : effectiveRole === 'ADMINISTRATOR'
      ? 'School administrators reviewing campus academic insights in Corporate Memphis flat art'
      : effectiveRole === 'TEACHER'
      ? 'Teachers guiding students with curriculum tools in Corporate Memphis flat art'
      : effectiveRole === 'PARENT'
      ? 'Parents supporting child attendance, grades, and family communications in Alegria flat art'
      : 'Students organizing digital study goals in Corporate Memphis flat art';

  return (
    <div
      className={`relative overflow-hidden rounded-2xl border border-slate-200/90 bg-slate-50 shadow-xs dark:border-slate-700/80 dark:bg-slate-900 ${className}`}
    >
      {!failed ? (
        <img
          src={src}
          alt={alt || defaultAlt}
          referrerPolicy="no-referrer"
          loading="eager"
          onError={() => setFailed(true)}
          className="h-full w-full object-cover object-top"
        />
      ) : (
        <div
          className="flex h-full w-full flex-col items-center justify-center p-4 text-center"
          style={{ backgroundColor: pal.soft }}
        >
          <Sparkles className="h-5 w-5" style={{ color: pal.primary }} />
          <p className="mt-1.5 font-display text-xs font-bold text-slate-900">
            {isCustom ? domainBrand?.schoolName || 'Verified Campus' : 'EduPulse Inter-School Commons'}
          </p>
        </div>
      )}
      <div className="pointer-events-none absolute inset-x-0 bottom-0 h-11 bg-gradient-to-t from-slate-950/60 via-slate-950/20 to-transparent" />
      <div className="pointer-events-none absolute inset-x-2.5 bottom-1.5 flex items-center justify-between gap-2 text-[10px] font-semibold text-white">
        <span className="truncate drop-shadow-xs">
          {isCustom
            ? domainBrand?.schoolName || 'Verified Campus'
            : effectiveRole === 'MANAGER'
            ? 'Manager Executive Studio'
            : effectiveRole === 'ADMINISTRATOR'
            ? 'Campus Academic Studio'
            : effectiveRole === 'TEACHER'
            ? 'Educator Studio'
            : effectiveRole === 'PARENT'
            ? 'Family Home Hub'
            : variant === 'signin'
            ? 'Verified Campus OAuth'
            : 'EduPulse Commons'}
        </span>
        {isCustom && (
          <span
            className="shrink-0 rounded-md px-1.5 py-0.5 font-mono text-[9px] font-bold tracking-wide text-white shadow-xs"
            style={{ backgroundColor: pal.primary }}
          >
            {crestCode}
          </span>
        )}
      </div>
    </div>
  );
};

export const FlatCampusArtScene: React.FC<{
  pose?: CorporateMemphisPose;
  domainBrand?: DomainCharacterBrand;
  className?: string;
  ariaLabel?: string;
}> = ({ pose = 'welcome', domainBrand, className = '', ariaLabel }) => {
  const [imgFailed, setImgFailed] = useState(false);
  const contextRole = usePortalArtRole();
  const pal = resolveCharacterPalette(domainBrand);
  const isCustom = Boolean(domainBrand?.isCustomDomain);
  const crestCode = deriveCrestMonogram(domainBrand);

  const poseMeta: Record<
    string,
    { eyebrow: string; caption: string; metaLine: string; iconKey: EditorialIconKey }
  > = {
    login: {
      eyebrow: 'Verified Campus Access',
      caption: 'School Domain Sign-In',
      metaLine: 'Google Workspace · Microsoft Entra ID',
      iconKey: 'shield',
    },
    campus_gate: {
      eyebrow: 'Campus Domain Gate',
      caption: 'Inter-School Verification',
      metaLine: 'Email Discovery · Private Join Code',
      iconKey: 'building',
    },
    graders: {
      eyebrow: 'Academic Transcripts',
      caption: 'Gradebooks & Promotions',
      metaLine: 'Weighted Rubrics · Sheets Export · Signatures',
      iconKey: 'graduation',
    },
    notes: {
      eyebrow: 'Owner-Only Encrypted Pad',
      caption: 'Private Notes & Reminders',
      metaLine: 'Docs Export · Tasks Sync · Calendar Alarms',
      iconKey: 'notes',
    },
    ai_tutor: {
      eyebrow: 'Academic Integrity Copilot',
      caption: 'Socratic Guided Thinking',
      metaLine: 'Step-by-Step Hints · Subject Grounded',
      iconKey: 'sparkles',
    },
    welcome: {
      eyebrow: 'Role Verified',
      caption: 'EduPulse Active Session',
      metaLine: 'Real-Time Sync · Workspace Ready',
      iconKey: 'shield',
    },
  };

  const info = poseMeta[pose] || {
    eyebrow: 'Integrated Previewer',
    caption: 'EduPulse Document Studio',
    metaLine: 'Slides · Docs · Sheets · PDFs',
    iconKey: 'book',
  };

  if (pose === 'welcome') {
    return (
      <CampusEditorialArtwork
        variant="welcome"
        role={contextRole === 'PUBLIC' ? undefined : contextRole}
        domainBrand={domainBrand}
        className={className}
        alt={ariaLabel}
      />
    );
  }

  let rasterSrc: string | undefined;
  let rasterAlt = ariaLabel || `${info.caption} Corporate Memphis flat art`;

  if (pose === 'notes') {
    const notesScene = resolveSceneForRole('notes', contextRole);
    rasterSrc = notesScene.src;
    rasterAlt = ariaLabel || notesScene.alt;
  } else if (pose === 'ai_tutor') {
    rasterSrc = '/src/assets/images/socratic_ai_tutor_alegria_1798275321393.jpg';
    rasterAlt =
      ariaLabel ||
      'Student ascending stepping-stone bookshelves toward a glowing insight prism with Socratic AI tutor in Alegria flat art';
  } else if (pose === 'graders') {
    if (contextRole === 'STUDENT') {
      rasterSrc = '/src/assets/images/memphis_student_transcripts_1797323805357.jpg';
    } else if (contextRole === 'PARENT') {
      rasterSrc = '/src/assets/images/parent_gradebook_alegria_1798275318634.jpg';
    } else {
      rasterSrc = '/src/assets/images/alegria_gradebooks_studio_1796479752794.jpg';
    }
  } else if (pose === 'campus_gate') {
    rasterSrc = '/src/assets/images/welcome_community_alegria_1796921314020.jpg';
    rasterAlt =
      ariaLabel || 'Educators and learners connecting verified school campuses in Alegria flat art';
  } else if (pose === 'login') {
    rasterSrc = '/src/assets/images/campus_signin_flat_1796323342939.jpg';
    rasterAlt =
      ariaLabel || 'School domain sign-in workspace illustration in Corporate Memphis flat art';
  } else if (pose === 'drive_network') {
    rasterSrc = '/src/assets/images/hope_drive_network_1796400611361.jpg';
  } else if (pose === 'global_map') {
    rasterSrc = '/src/assets/images/global_network_flat_1796323343881.jpg';
  } else {
    rasterSrc = '/src/assets/images/hope_drive_studio_1796400612323.jpg';
  }

  return (
    <div
      className={`relative overflow-hidden rounded-2xl border border-slate-200/90 bg-slate-50 shadow-xs dark:border-slate-700/80 dark:bg-slate-900 ${className}`}
      role="img"
      aria-label={
        ariaLabel ||
        `${info.caption}${isCustom && domainBrand?.schoolName ? ` for ${domainBrand.schoolName}` : ''}`
      }
    >
      {rasterSrc && !imgFailed ? (
        <img
          src={rasterSrc}
          alt={rasterAlt}
          referrerPolicy="no-referrer"
          loading="eager"
          onError={() => setImgFailed(true)}
          className="h-full w-full object-cover"
        />
      ) : (
        <AlegriaGeometricBanner
          eyebrow={info.eyebrow}
          caption={info.caption}
          metaLine={info.metaLine}
          iconKey={info.iconKey}
          accent={pal.primary}
          secondaryAccent={pal.warm}
          bg={pal.soft}
          crestCode={isCustom ? crestCode : undefined}
          schoolLabel={isCustom ? domainBrand?.schoolName : undefined}
          alt={rasterAlt}
          className="h-full w-full rounded-none border-0"
        />
      )}
    </div>
  );
};

export const CorporateMemphisCharacterScene = FlatCampusArtScene;

export const HopeDriveSmartFigure: React.FC<{
  mode?: 'hero' | 'copilot' | 'empty' | 'network' | 'welcome';
  studioKind?: string;
  domainBrand?: DomainCharacterBrand;
  className?: string;
}> = ({ mode = 'hero', studioKind, domainBrand, className = '' }) => {
  const [failed, setFailed] = useState(false);
  const pal = resolveCharacterPalette(domainBrand);
  const badgeText =
    studioKind === 'slide'
      ? 'Slide Studio'
      : studioKind === 'pdf'
      ? 'PDF Reader'
      : studioKind === 'workbook'
      ? 'Workbook Grid'
      : studioKind === 'form'
      ? 'Interactive Form'
      : studioKind === 'html' || studioKind === 'code'
      ? 'Code Sandbox'
      : studioKind === 'image' || studioKind === 'video'
      ? 'Media Canvas'
      : mode === 'copilot'
      ? 'EduPulse AI Companion'
      : mode === 'network'
      ? 'Campus Network'
      : 'Document Studio';

  const rasterSrc =
    mode === 'copilot'
      ? '/src/assets/images/hope_drive_copilot_1796400610902.jpg'
      : mode === 'empty'
      ? '/src/assets/images/hope_drive_empty_1796400608801.jpg'
      : mode === 'network'
      ? '/src/assets/images/hope_drive_network_1796400611361.jpg'
      : mode === 'welcome'
      ? '/src/assets/images/memphis_drive_welcome_1795977820036.jpg'
      : '/src/assets/images/hope_drive_studio_1796400612323.jpg';

  if (failed) {
    return (
      <AlegriaGeometricBanner
        codeTag="DOC · STUDIO"
        eyebrow="Embedded Previewer"
        caption={badgeText}
        metaLine="In-Browser Render · Classroom Sync"
        iconKey="book"
        accent={pal.primary}
        secondaryAccent={pal.warm}
        bg={pal.soft}
        crestCode={domainBrand?.isCustomDomain ? deriveCrestMonogram(domainBrand) : undefined}
        schoolLabel={domainBrand?.isCustomDomain ? domainBrand.schoolName : undefined}
        alt={badgeText}
        className={className}
      />
    );
  }

  return (
    <div
      className={`relative overflow-hidden rounded-xl border border-slate-200 bg-slate-50 dark:border-slate-700/80 dark:bg-slate-900 ${className}`}
    >
      <img
        src={rasterSrc}
        alt={`${badgeText} in Alegria flat art`}
        referrerPolicy="no-referrer"
        loading="lazy"
        onError={() => setFailed(true)}
        className="h-full w-full object-cover"
      />
      <div className="pointer-events-none absolute inset-x-0 bottom-0 h-8 bg-gradient-to-t from-slate-950/60 to-transparent" />
      <span className="pointer-events-none absolute bottom-1.5 left-2.5 truncate text-[10px] font-semibold text-white">
        {badgeText}
      </span>
    </div>
  );
};

export const FlatArtPreviewLoader: React.FC<{
  title?: string;
  subtitle?: string;
  compact?: boolean;
}> = ({
  title = 'Preparing study workspace...',
  subtitle = 'Rendering high-clarity document pages and study metadata locally.',
  compact = false,
}) => (
  <div className="flex flex-col items-center justify-center rounded-2xl border border-slate-200 bg-white p-6 text-center dark:border-slate-800 dark:bg-slate-900/90">
    <div className="w-full max-w-xs py-1">
      <EduPulseSealLoader
        size={compact ? 'sm' : 'md'}
        showWordmark
      />
    </div>
    <p className="mt-4 font-display text-sm font-bold text-slate-900 dark:text-white">{title}</p>
    <p className="mt-1 max-w-sm text-xs text-slate-500 dark:text-slate-400">{subtitle}</p>
  </div>
);

export const MemphisIllustration: React.FC<{
  scene: MemphisScene;
  portalRole?: ArtContextRole;
  alt?: string;
  className?: string;
  imgClassName?: string;
}> = ({ scene, portalRole, alt, className = '', imgClassName = 'h-full w-full object-cover' }) => {
  const contextRole = usePortalArtRole();
  const effectiveRole = portalRole || contextRole;
  const asset = resolveSceneForRole(scene, effectiveRole);
  const [failed, setFailed] = useState(false);

  if (asset.kind === 'editorial' || failed || !asset.src) {
    return (
      <AlegriaGeometricBanner
        codeTag={asset.codeTag}
        eyebrow={asset.eyebrow}
        caption={asset.caption}
        metaLine={asset.metaLine}
        iconKey={asset.iconKey}
        accent={asset.accent}
        secondaryAccent={asset.secondaryAccent}
        bg={asset.bg}
        alt={alt || asset.alt}
        className={className}
      />
    );
  }

  return (
    <div
      className={`overflow-hidden rounded-xl border border-slate-200 bg-white dark:border-slate-700/80 ${className}`}
    >
      <img
        src={asset.src}
        alt={alt || asset.alt}
        referrerPolicy="no-referrer"
        loading="lazy"
        onError={() => setFailed(true)}
        className={imgClassName}
      />
    </div>
  );
};

/**
 * Unified Large Wide Hero Banner for every portal tab across Student, Teacher, and Administrator.
 * Pairs a prominent 16:9 Editorial Alegria figure (visible on all viewports) with crisp module title,
 * subtitle, and action controls.
 */
export const TabHeroBanner: React.FC<{
  scene: MemphisScene;
  portalRole?: ArtContextRole;
  customImageSrc?: string;
  customImageAlt?: string;
  eyebrow?: string;
  title: React.ReactNode;
  subtitle?: React.ReactNode;
  actions?: React.ReactNode;
  leadingVisual?: React.ReactNode;
  footer?: React.ReactNode;
}> = ({
  scene,
  portalRole,
  customImageSrc,
  customImageAlt,
  eyebrow,
  title,
  subtitle,
  actions,
  leadingVisual,
  footer,
}) => (
  <section className="overflow-hidden rounded-2xl border border-slate-200 bg-white shadow-xs dark:border-slate-800 dark:bg-slate-900">
    <div className="grid items-stretch lg:grid-cols-12">
      <div className="relative aspect-[16/9] w-full overflow-hidden border-b border-slate-200/80 bg-slate-50 lg:col-span-5 lg:aspect-auto lg:min-h-[210px] lg:border-b-0 lg:border-r dark:border-slate-800 dark:bg-slate-950">
        {customImageSrc ? (
          <img
            src={customImageSrc}
            alt={customImageAlt || 'EduPulse Alegria hero illustration'}
            referrerPolicy="no-referrer"
            loading="eager"
            className="h-full w-full object-cover"
          />
        ) : (
          <MemphisIllustration
            scene={scene}
            portalRole={portalRole}
            className="h-full w-full rounded-none border-0"
            imgClassName="h-full w-full object-cover"
          />
        )}
      </div>

      <div className="flex min-w-0 flex-col justify-between gap-4 p-5 sm:p-6 lg:col-span-7">
        <div className="flex min-w-0 items-start gap-3.5">
          {leadingVisual}
          <div className="min-w-0 flex-1">
            {eyebrow && (
              <div className="truncate text-[11px] font-semibold uppercase tracking-wider text-blue-700 dark:text-blue-400">
                {eyebrow}
              </div>
            )}
            <h2 className="mt-0.5 text-balance font-display text-xl font-bold tracking-tight text-slate-900 sm:text-2xl dark:text-white">
              {title}
            </h2>
            {subtitle && (
              <div className="mt-1.5 text-xs leading-relaxed text-slate-600 dark:text-slate-300">
                {subtitle}
              </div>
            )}
          </div>
        </div>

        {actions && <div className="flex flex-wrap items-center gap-2 pt-1">{actions}</div>}
        {footer}
      </div>
    </div>
  </section>
);

export const IllustratedEmptyState: React.FC<{
  scene?: MemphisScene;
  characterPose?: CorporateMemphisPose;
  domainBrand?: DomainCharacterBrand;
  title: string;
  description: string;
  action?: React.ReactNode;
  className?: string;
}> = ({ scene = 'study', characterPose, domainBrand, title, description, action, className = '' }) => (
  <div
    className={`flex flex-col items-center justify-center rounded-2xl border border-slate-200 bg-white px-6 py-8 text-center dark:border-slate-800 dark:bg-slate-900 ${className}`}
  >
    {characterPose ? (
      <FlatCampusArtScene
        pose={characterPose}
        domainBrand={domainBrand}
        className="h-44 w-72 shadow-xs"
      />
    ) : (
      <MemphisIllustration
        scene={scene}
        className="h-40 w-60 shadow-xs"
        imgClassName="h-full w-full object-cover object-top"
      />
    )}
    <h4 className="mt-4 font-display text-sm font-bold text-slate-900 dark:text-white">{title}</h4>
    <p className="mt-1 max-w-md text-xs leading-relaxed text-slate-500 dark:text-slate-400">
      {description}
    </p>
    {action && <div className="mt-4 flex flex-wrap justify-center gap-2">{action}</div>}
  </div>
);

export const SkeletonCardGrid: React.FC<{ count?: number; columnsClass?: string }> = ({
  count = 6,
  columnsClass = 'md:grid-cols-2 xl:grid-cols-3',
}) => (
  <div className={`grid gap-3 ${columnsClass}`} aria-busy="true" aria-label="Loading cards">
    {Array.from({ length: count }).map((_, idx) => (
      <div
        key={idx}
        className="animate-pulse rounded-2xl border border-slate-200 bg-white p-4 dark:border-slate-800 dark:bg-slate-950/60"
      >
        <div className="flex items-center gap-3">
          <div className="h-10 w-10 shrink-0 rounded-xl bg-slate-200 dark:bg-slate-800" />
          <div className="min-w-0 flex-1 space-y-2">
            <div className="h-3.5 w-3/4 rounded bg-slate-200 dark:bg-slate-800" />
            <div className="h-2.5 w-1/2 rounded bg-slate-100 dark:bg-slate-800/70" />
          </div>
        </div>
        <div className="mt-4 space-y-2">
          <div className="h-2.5 w-full rounded bg-slate-100 dark:bg-slate-800/70" />
          <div className="h-2.5 w-2/3 rounded bg-slate-100 dark:bg-slate-800/70" />
        </div>
        <div className="mt-4 flex items-center justify-between border-t border-slate-100 pt-3 dark:border-slate-800">
          <div className="h-3 w-20 rounded bg-slate-100 dark:bg-slate-800/70" />
          <div className="h-7 w-28 rounded-xl bg-slate-200 dark:bg-slate-800" />
        </div>
      </div>
    ))}
  </div>
);

export interface PortalFigureMeta {
  src: string;
  alt: string;
  label: string;
  tagline: string;
  surfaceBg: string;
  accentText: string;
}

export const PORTAL_MEMPHIS_FIGURES: Record<UserRole, PortalFigureMeta> = {
  STUDENT: {
    src: '/src/assets/images/student_figure_alegria_1798277783620.jpg',
    alt: 'Student figure seated beside geometric study flashcards, open book, and tablet in Corporate Memphis flat art',
    label: 'Student Studio',
    tagline: 'Focus · Notes · Growth',
    surfaceBg: 'bg-indigo-50/80 dark:bg-indigo-950/35',
    accentText: 'text-indigo-700 dark:text-indigo-300',
  },
  TEACHER: {
    src: '/src/assets/images/teacher_figure_alegria_1798277786089.jpg',
    alt: 'Educator figure gesturing beside geometric lesson cards on a flat whiteboard in Corporate Memphis flat art',
    label: 'Educator Studio',
    tagline: 'Lessons · Clarity · Care',
    surfaceBg: 'bg-teal-50/80 dark:bg-teal-950/35',
    accentText: 'text-teal-700 dark:text-teal-300',
  },
  PARENT: {
    src: '/src/assets/images/parent_figure_alegria_1798277786554.jpg',
    alt: 'Supportive parent figure holding a family calendar card and checking a child progress tablet in Corporate Memphis flat art',
    label: 'Family Hub',
    tagline: 'Support · Milestones · Home',
    surfaceBg: 'bg-amber-50/80 dark:bg-amber-950/35',
    accentText: 'text-amber-700 dark:text-amber-300',
  },
  ADMINISTRATOR: {
    src: '/src/assets/images/admin_figure_alegria_1798277786543.jpg',
    alt: 'School administrator executive figure balancing governance folders, campus arch, and chart blocks in Corporate Memphis flat art',
    label: 'Campus Admin',
    tagline: 'Stewardship · Policy · Trust',
    surfaceBg: 'bg-slate-100/90 dark:bg-slate-800/60',
    accentText: 'text-slate-700 dark:text-slate-200',
  },
  MANAGER: {
    src: '/src/assets/images/manager_figure_alegria_1798277786294.jpg',
    alt: 'Systems manager figure arranging network campus nodes, toggles, and audit checklists in Corporate Memphis flat art',
    label: 'Manager Ops',
    tagline: 'Network · Releases · Audits',
    surfaceBg: 'bg-blue-50/80 dark:bg-blue-950/35',
    accentText: 'text-blue-700 dark:text-blue-300',
  },
};

export const PortalMemphisFigure: React.FC<{
  role: UserRole;
  className?: string;
  imgClassName?: string;
  alt?: string;
}> = ({ role, className = 'h-24 w-32', imgClassName = '', alt }) => {
  const [failed, setFailed] = useState(false);
  const meta = PORTAL_MEMPHIS_FIGURES[role] || PORTAL_MEMPHIS_FIGURES.STUDENT;
  return (
    <div
      className={`relative overflow-hidden rounded-xl border border-slate-200/90 dark:border-slate-800 ${meta.surfaceBg} ${className}`}
    >
      {!failed ? (
        <img
          src={meta.src}
          alt={alt || meta.alt}
          referrerPolicy="no-referrer"
          loading="eager"
          onError={() => setFailed(true)}
          className={`h-full w-full object-cover object-top ${imgClassName}`}
        />
      ) : (
        <div className="flex h-full w-full flex-col items-center justify-center p-2 text-center">
          <Sparkles className={`h-4 w-4 ${meta.accentText}`} />
          <span className={`mt-1 text-[10px] font-semibold ${meta.accentText}`}>{meta.label}</span>
        </div>
      )}
    </div>
  );
};

export const SkeletonListRows: React.FC<{ count?: number }> = ({ count = 4 }) => (
  <div className="space-y-2.5" aria-busy="true" aria-label="Loading records">
    {Array.from({ length: count }).map((_, idx) => (
      <div
        key={idx}
        className="flex animate-pulse items-center justify-between gap-4 rounded-xl border border-slate-200 bg-white px-4 py-3 dark:border-slate-800 dark:bg-slate-950/60"
      >
        <div className="flex-1 space-y-2">
          <div className="h-3.5 w-1/3 rounded bg-slate-200 dark:bg-slate-800" />
          <div className="h-2.5 w-2/3 rounded bg-slate-100 dark:bg-slate-800/70" />
        </div>
        <div className="h-7 w-24 shrink-0 rounded-xl bg-slate-200 dark:bg-slate-800" />
      </div>
    ))}
  </div>
);
