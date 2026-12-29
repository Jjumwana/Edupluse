export type UserRole = 'STUDENT' | 'TEACHER' | 'ADMINISTRATOR' | 'MANAGER' | 'PARENT';
export type AccountStatus = 'ACTIVE' | 'SUSPENDED' | 'PENDING';
export type AccountKind = 'GOOGLE_WORKSPACE_ORG' | 'MICROSOFT_ENTRA_ORG' | 'PERSONAL_VERIFIED';
export type SchoolPolicyMode = 'ALWAYS_ACTIVE_FULL' | 'ORG_WORKSPACE_TIERED' | 'RESTRICTED_EXTERNAL_COMMS';

export type SchoolVisibilityMode = 'PUBLIC_PARTNER' | 'PRIVATE_PORTAL' | 'UNLISTED_INVITE_ONLY';
export type SchoolVerificationMethod = 'DOMAIN_SSO' | 'PRIVATE_JOIN_CODE' | 'DOMAIN_AND_JOIN_CODE';
export type UserVerificationSource = 'DOMAIN_SSO' | 'PRIVATE_JOIN_CODE' | 'ADMIN_ASSIGNED' | 'SELF_SELECTED';
export type AIPriorityTier = 'EXECUTIVE' | 'PRIORITY' | 'STANDARD' | 'LIMITED' | 'BLOCKED';
export type AIThinkingTier = 'HIGH' | 'MEDIUM' | 'LOW';
export type ArcadeGameKey =
  | 'word_lab'
  | 'math_sprint'
  | 'flashcards'
  | 'memory_match'
  | 'wizard_chess'
  | 'marble_checkers'
  | 'logic_circuits'
  | 'cipher_breaker'
  | 'orbital_slingshot';
export type ArcadeBadgeId =
  | 'FIRST_VICTORY'
  | 'STREAK_3_DAYS'
  | 'STREAK_7_DAYS'
  | 'COMBO_MASTER'
  | 'SANCTUARY_CHESS'
  | 'CHECKERS_CROWN'
  | 'CIRCUIT_ARCHITECT'
  | 'CIPHER_ACE'
  | 'ORBITAL_NAVIGATOR'
  | 'ARCADE_SCHOLAR_500'
  | 'ARCADE_MASTER_1500';
export type ArcadeDifficulty = 'FOUNDATION' | 'STANDARD' | 'MASTERY';
export type PartnershipOutreachMethod = 'GMAIL_API' | 'MAILTO_DRAFT' | 'COPIED_INVITE' | 'NONE';

export type BellRingtoneId =
  | 'brass_school_bell'
  | 'campus_carillon'
  | 'crystal_chime'
  | 'digital_exam_alert'
  | 'warm_marimba'
  | 'dual_hallway_bell'
  | 'urgent_exam_siren'
  | 'gentle_harp'
  | 'broadcast_ping'
  | 'zen_temple_bowl';

export interface NotificationPrefs {
  assignments: boolean;
  announcements: boolean;
  grades: boolean;
  attendance: boolean;
  calendar: boolean;
  projects: boolean;
  bellRingtone?: BellRingtoneId;
  bellVolumePct?: number;
  bellRepeat?: boolean;
}

export interface School {
  id: string;
  name: string;
  code: string;
  domain?: string;
  city?: string;
  country?: string;
  curriculum?: string;
  status: 'ACTIVE' | 'PARTNER' | 'ARCHIVED';
  policyMode?: SchoolPolicyMode;
  visibilityMode?: SchoolVisibilityMode;
  verificationMethod?: SchoolVerificationMethod;
  privacyFramework?: string;
  guardianConsentRequired?: boolean;
  minimumAgeYears?: number;
  allowExternalMessaging?: boolean;
  allowCrossSchoolSharing?: boolean;
  policyAgreementSummary?: string;
  policyVersion?: string;
  alwaysActiveOnSignIn?: boolean;
  defaultRoleOnJoin?: UserRole;
  allowWorkspaceSync?: boolean;
  allowRestrictedScopes?: boolean;
  allowAiStudio?: boolean;
  verifiedDomains?: string[];
  trustedDomains?: string[];
  trustedSyncEnabled?: boolean;
  autoTrustVerified?: boolean;
  ownershipCategory?: SchoolOwnershipCategory;
  latitude?: number;
  longitude?: number;
  autoDetected?: boolean;
  microsoftEnabled?: boolean;
  microsoftTenantId?: string;
  microsoftMultiTenant?: boolean;
  microsoftAllowedDomains?: string[];
  brandAccentColor?: string;
  brandSecondaryColor?: string;
  logoUrl?: string;
  whiteLabelEnabled?: boolean;
  customPortalDomain?: string;
  whiteLabelTitle?: string;
  whiteLabelFooterNote?: string;
  slaTargetPercent?: number;
  createdBy: string;
}

export interface SchoolSecret {
  id: string;
  schoolId: string;
  schoolName: string;
  joinCode: string;
  codeHash: string;
  defaultRoleOnJoin: 'STUDENT' | 'TEACHER';
  active: boolean;
  usesCount: number;
  updatedBy: string;
  createdAt?: unknown;
  updatedAt?: unknown;
}

export interface SchoolJoinCodeRecord {
  id: string;
  schoolId: string;
  schoolName: string;
  codePreview: string;
  defaultRoleOnJoin: 'STUDENT' | 'TEACHER';
  active: boolean;
  privacyFramework?: string;
  guardianConsentRequired?: boolean;
  allowAiStudio?: boolean;
  allowWorkspaceSync?: boolean;
  allowExternalMessaging?: boolean;
  policyAgreementSummary?: string;
  policyVersion?: string;
  createdBy: string;
}

export interface SchoolConnectionRequest {
  id: string;
  schoolName: string;
  country: string;
  city: string;
  domain?: string;
  institutionType?: string;
  externalSource?: 'OPENALEX' | 'HIPOLABS' | 'GOOGLE_PLACES' | 'OPENSTREETMAP' | 'CURATED_DIRECTORY' | 'EDUPULSE_PARTNER' | 'MANUAL';
  externalId?: string;
  requestedVisibilityMode: SchoolVisibilityMode;
  verificationMethod: SchoolVerificationMethod;
  privacyFramework: string;
  guardianConsentRequired: boolean;
  allowAiStudio: boolean;
  allowExternalMessaging: boolean;
  allowCrossSchoolSharing: boolean;
  defaultRoleOnJoin: 'STUDENT' | 'TEACHER';
  policyAgreementText?: string;
  policyAcknowledged: boolean;
  requesterUid: string;
  requesterName: string;
  requesterEmail: string;
  requesterRole: UserRole;
  rationale: string;
  contactEmail?: string;
  outreachMethod?: PartnershipOutreachMethod;
  outreachSubject?: string;
  outreachSentAt?: string;
  latitude?: number;
  longitude?: number;
  homepageUrl?: string;
  placeId?: string;
  notes?: string;
  status: 'PENDING' | 'IN_REVIEW' | 'APPROVED' | 'REJECTED';
  reviewedBy?: string;
  reviewNotes?: string;
  createdAt?: unknown;
  updatedAt?: unknown;
}

export interface RoleUpgradeRequest {
  id: string;
  requesterUid: string;
  requesterName: string;
  requesterEmail: string;
  currentRole: UserRole;
  requestedRole: 'TEACHER' | 'PARENT' | 'ADMINISTRATOR' | 'MANAGER';
  targetApproverEmail: string;
  schoolId?: string;
  schoolName?: string;
  rationale: string;
  status: 'PENDING' | 'APPROVED' | 'DECLINED';
  reviewedBy?: string;
  reviewedByEmail?: string;
  reviewNotes?: string;
  createdAt?: unknown;
  updatedAt?: unknown;
}

export type PrivateCampusJoinStatus =
  | 'PENDING_ADMIN_OTP'
  | 'OTP_SENT'
  | 'GMAIL_VERIFIED'
  | 'CONNECT_CODE_SENT'
  | 'JOINED'
  | 'DECLINED';

export interface PrivateCampusJoinRequest {
  id: string;
  schoolId: string;
  schoolName: string;
  applicantUid: string;
  applicantName: string;
  applicantEmail: string;
  requestedRole: 'STUDENT' | 'TEACHER';
  rationale: string;
  status: PrivateCampusJoinStatus;
  otpCodeHash?: string;
  otpExpiresAt?: string;
  otpAttemptCount?: number;
  otpSentBy?: string;
  otpSentAt?: string;
  gmailVerifiedAt?: string;
  connectCodeSentBy?: string;
  connectCodeSentAt?: string;
  reviewNotes?: string;
  createdAt?: unknown;
  updatedAt?: unknown;
}

export type SchoolOwnershipCategory =
  | 'PUBLIC_NATIONAL'
  | 'PRIVATE_INDEPENDENT'
  | 'UNIVERSITY_HIGHER_ED'
  | 'PARTNER';

export interface GlobalSchoolResult {
  externalId: string;
  name: string;
  country: string;
  countryCode?: string;
  city: string;
  formattedAddress?: string;
  domain: string;
  homepageUrl?: string;
  placeId?: string;
  googleMapsUri?: string;
  latitude?: number;
  longitude?: number;
  rating?: number;
  userRatingCount?: number;
  businessStatus?: string;
  types?: string[];
  ownershipCategory?: SchoolOwnershipCategory;
  suggestedContactEmail?: string;
  rorId?: string;
  institutionType: string;
  code?: string;
  curriculum?: string;
  matchScore?: number;
  source: 'EDUPULSE_PARTNER' | 'CURATED_DIRECTORY' | 'GOOGLE_PLACES' | 'OPENSTREETMAP' | 'WIKIDATA_GLOBAL' | 'OPENALEX_GLOBAL' | 'HIPOLABS_GLOBAL';
  partnerSchool?: School;
  recommendedPrivacyFramework: string;
}

export interface DetectedDomainInstitution {
  domain: string;
  isPersonalDomain: boolean;
  trustedDomainEligible: boolean;
  detectedSource: string;
  schoolName: string;
  code: string;
  city: string;
  country: string;
  ownershipCategory: SchoolOwnershipCategory;
  curriculum?: string;
  privacyFramework: string;
  policyMode: SchoolPolicyMode;
  policySummary: string;
  guardianConsentRequired: boolean;
  allowExternalMessaging: boolean;
  allowCrossSchoolSharing: boolean;
  allowAiStudio: boolean;
  latitude?: number;
  longitude?: number;
  homepageUrl?: string;
  logoUrl?: string;
  verifiedDomains: string[];
  trustedDomains: string[];
}

export interface GlobalSchoolCrawlReport {
  url: string;
  title: string;
  description: string;
  summary: string;
  institutionCategory: string;
  programs: string[];
  admissionsInfo: string;
  contactEmails: string[];
  portalLinks: Array<{ label: string; url: string }>;
  policyNotes: string;
  sourceUrls: string[];
  crawledAt: string;
}

export interface AIPrivilegeRule {
  id: string;
  email: string;
  priorityTier: AIPriorityTier;
  thinkingTier: AIThinkingTier;
  maxRequestsPerMinute: number;
  allowTutor: boolean;
  allowDiagramSvg: boolean;
  allowTeacherAssistant: boolean;
  allowQuizBuilder: boolean;
  allowDocExport: boolean;
  notes?: string;
  updatedBy: string;
  createdAt?: unknown;
  updatedAt?: unknown;
}

export interface ArcadeScore {
  id: string;
  uid: string;
  displayName: string;
  schoolId?: string;
  schoolName?: string;
  gameKey: ArcadeGameKey;
  difficulty?: ArcadeDifficulty;
  bestScore: number;
  bestStreak: number;
  bestMoves?: number;
  roundsPlayed: number;
  updatedAt?: unknown;
}

export interface ArcadeProfile {
  id: string;
  uid: string;
  xp: number;
  level: number;
  currentStreakDays: number;
  lastPlayedDate: string;
  totalRounds: number;
  bestCombo: number;
  badges: ArcadeBadgeId[];
  updatedAt?: unknown;
}

export interface UserProfile {
  uid: string;
  email: string;
  displayName: string;
  photoURL?: string;
  role: UserRole;
  status: AccountStatus;
  authProvider?: string;
  accountKind?: AccountKind;
  orgDomain?: string;
  trustedDomainMatched?: boolean;
  autoDetectedSchoolName?: string;
  externalOrgVerified?: boolean;
  policyMatchedSchoolId?: string;
  policyStatusReason?: string;
  verificationSource?: UserVerificationSource;
  policyAcknowledgedSchoolId?: string;
  policyAcknowledgedVersion?: string;
  policyAcknowledgedAt?: string;
  schoolId?: string;
  schoolName?: string;
  classId?: string;
  className?: string;
  department?: string;
  studentNumber?: string;
  schoolAccountVerified?: boolean;
  linkedSchoolEmail?: string;
  homeAccountMode?: boolean;
  gradeLevel?: string;
  transcriptLocked?: boolean;
  linkedStudentIds?: string[];
  parentEnrollmentId?: string;
  parentVerifiedByAdmin?: boolean;
  guardianEmail?: string;
  minorConsentStatus?: 'NOT_REQUIRED' | 'PENDING' | 'VERIFIED' | 'VERIFIED_GUARDIAN' | 'ADULT_SELF_CONSENT';
  preferredLanguage?: string;
  preferredTimezone?: string;
  lowBandwidthMode?: boolean;
  notifPrefs?: NotificationPrefs;
  createdAt?: unknown;
  updatedAt?: unknown;
}

export interface ParentLinkedStudentSummary {
  studentId: string;
  studentName: string;
  gradeLevel?: string;
  studentNumber?: string;
}

export interface ParentEnrollment {
  id: string;
  emailHash: string;
  parentEmail: string;
  parentDisplayName: string;
  schoolId: string;
  schoolName: string;
  linkedStudentIds: string[];
  linkedStudentSummaries?: ParentLinkedStudentSummary[];
  status: 'ACTIVE' | 'REVOKED';
  createdBy: string;
  updatedBy: string;
  createdAt?: unknown;
  updatedAt?: unknown;
}

export interface SystemGovernanceSettings {
  schoolName: string;
  domain: string;
  attendanceThresholdPct?: number;
  aiStudioDirectives?: string;
  bootstrappedAdminUid?: string;
  microsoftTenantId?: string;
  microsoftMultiTenant?: boolean;
  microsoftAllowedDomains?: string[];
  requireTwoFactorForStaff?: boolean;
  defaultDataRetentionDays?: number;
  lastOAuthAuditAt?: string;
  updatedBy?: string;
  updatedAt?: unknown;
}

export interface EffectivePermissions {
  effectiveRole: UserRole;
  effectiveStatus: AccountStatus;
  accountKind: AccountKind;
  authProvider: string;
  orgDomain: string;
  isManagedOrg: boolean;
  matchedSchool: School | null;
  policyMode: SchoolPolicyMode;
  canAccessPortal: boolean;
  canUseAiStudio: boolean;
  canUseParentAi?: boolean;
  canUseTeacherAi: boolean;
  canUseAdminAi: boolean;
  canRunMultiWorkflows: boolean;
  canBatchGradeAndNotify: boolean;
  canConnectWorkspaceTier1: boolean;
  canConnectWorkspaceTier2: boolean;
  canManagePolicies: boolean;
  trustedDomainMatched: boolean;
  trustedSyncEligible: boolean;
  allowExternalMessaging: boolean;
  allowCrossSchoolSharing: boolean;
  guardianConsentRequired: boolean;
  restrictions: string[];
  policySummary: string;
}

export interface WorkflowRunStep {
  label: string;
  status: 'COMPLETED' | 'SKIPPED' | 'FAILED';
  detail?: string;
}

export interface WorkflowRun {
  id: string;
  actorId: string;
  actorName: string;
  actorRole: UserRole;
  workflowKey: string;
  title: string;
  orgDomain?: string;
  status: 'COMPLETED' | 'PARTIAL' | 'FAILED';
  stepsCompleted: number;
  totalSteps: number;
  steps?: WorkflowRunStep[];
  summary: string;
  createdAt?: unknown;
}

export interface UserPrivate {
  uid: string;
  email: string;
  phone?: string;
  guardianName?: string;
  guardianPhone?: string;
  address?: string;
  emergencyNotes?: string;
  updatedAt?: unknown;
}

export interface AcademicYear {
  id: string;
  name: string;
  startDate: string;
  endDate: string;
  isCurrent: boolean;
  createdBy: string;
}

export interface Term {
  id: string;
  academicYearId: string;
  name: string;
  startDate: string;
  endDate: string;
  status: 'UPCOMING' | 'ACTIVE' | 'COMPLETED';
  createdBy: string;
}

export interface Subject {
  id: string;
  code: string;
  name: string;
  department: string;
  description?: string;
  createdBy: string;
}

export interface SchoolClass {
  id: string;
  name: string;
  gradeLevel: string;
  schoolId?: string;
  schoolName?: string;
  orgDomain?: string;
  allowedDomains?: string[];
  visibilityScope?: 'DOMAIN_ONLY' | 'DOMAIN_AND_JOIN_CODE' | 'PUBLIC';
  inviteCodePreview?: string;
  invitedStudentIds?: string[];
  subjectId: string;
  subjectName?: string;
  teacherId: string;
  teacherName: string;
  room?: string;
  schedule?: string;
  classroomCourseId?: string;
  externalSource?: string;
  syncedAt?: string;
  syncedStudentsCount?: number;
  status: 'ACTIVE' | 'ARCHIVED';
  createdBy: string;
}

export interface ClassJoinInvite {
  id: string;
  classId: string;
  className: string;
  schoolId?: string;
  schoolName?: string;
  orgDomain?: string;
  teacherId: string;
  teacherName: string;
  codePreview: string;
  active: boolean;
  usesCount: number;
  createdBy: string;
  createdAt?: unknown;
  updatedAt?: unknown;
}

export interface Enrollment {
  id: string;
  classId: string;
  className?: string;
  schoolId?: string;
  orgDomain?: string;
  inviteCodeHash?: string;
  studentId: string;
  studentName: string;
  studentEmail?: string;
  classroomUserId?: string;
  externalSource?: string;
  status: 'ACTIVE' | 'DROPPED';
  enrolledBy: string;
}

export interface Assignment {
  id: string;
  classId: string;
  className?: string;
  schoolId?: string;
  teacherId: string;
  teacherName: string;
  title: string;
  description: string;
  dueDate: string;
  maxScore: number;
  materialUrl?: string;
  driveFileId?: string;
  driveFileName?: string;
  externalCourseWorkId?: string;
  externalClassroomCourseId?: string;
  externalSource?: string;
  aiAssisted?: boolean;
  published: boolean;
  createdAt?: unknown;
}

export interface Submission {
  id: string;
  assignmentId: string;
  classId: string;
  schoolId?: string;
  studentId: string;
  studentName: string;
  content: string;
  driveFileId?: string;
  driveFileName?: string;
  attachmentUrl?: string;
  status: 'SUBMITTED' | 'GRADED' | 'RESUBMITTED';
  score?: number;
  feedback?: string;
  gradedBy?: string;
  submittedAt?: unknown;
}

export interface QuizQuestion {
  question: string;
  questionType?: 'MCQ' | 'SHORT_ANSWER' | 'RUBRIC';
  options: string[];
  correctAnswer: string;
  explanation: string;
  rubricCriteria?: string;
  points: number;
}

export interface Assessment {
  id: string;
  classId: string;
  className?: string;
  schoolId?: string;
  teacherId: string;
  title: string;
  description?: string;
  rubricSummary?: string;
  type: 'QUIZ' | 'EXAM' | 'LAB_PRACTICAL';
  scheduledDate: string;
  durationMinutes?: number;
  maxScore: number;
  questions?: QuizQuestion[];
  published: boolean;
  resultsApproved: boolean;
  createdAt?: unknown;
}

export type GradebookWorkCategory = 'ASSIGNMENT' | 'QUIZ' | 'TEST' | 'EXAM' | 'LAB_PRACTICAL' | 'PROJECT';

export interface GradebookWorkColumn {
  id: string;
  title: string;
  category: GradebookWorkCategory;
  maxScore: number;
  date?: string;
  weightPct?: number;
}

export interface Gradebook {
  id: string;
  title: string;
  description?: string;
  termLabel?: string;
  classId: string;
  className: string;
  schoolId?: string;
  schoolName?: string;
  orgDomain: string;
  allowedDomains: string[];
  invitedStudentIds?: string[];
  teacherId: string;
  createdBy: string;
  createdByName: string;
  createdByRole: 'TEACHER' | 'ADMINISTRATOR' | 'MANAGER';
  workColumns: GradebookWorkColumn[];
  status: 'ACTIVE' | 'ARCHIVED';
  createdAt?: unknown;
  updatedAt?: unknown;
}

export interface GradeRecord {
  id: string;
  classId: string;
  schoolId?: string;
  orgDomain?: string;
  gradebookId?: string;
  gradebookName?: string;
  workColumnId?: string;
  assessmentId: string;
  assessmentTitle?: string;
  sourceType?: 'ASSESSMENT' | 'ASSIGNMENT' | 'GOOGLE_FORM' | 'GRADEBOOK';
  studentId: string;
  studentName: string;
  score: number;
  maxScore: number;
  letterGrade?: string;
  remarks?: string;
  recordedBy: string;
  recordedByName?: string;
  recordedByRole?: 'TEACHER' | 'ADMINISTRATOR' | 'MANAGER';
  createdAt?: unknown;
  updatedAt?: unknown;
}

export interface ClassLeaderboardEntry {
  id: string;
  classId: string;
  className?: string;
  schoolId?: string;
  orgDomain?: string;
  allowedDomains?: string[];
  invitedStudentIds?: string[];
  studentId: string;
  studentName: string;
  gradeAveragePct: number;
  gradedCount: number;
  pendingMarksCount: number;
  assignmentCompletionPct: number;
  completedAssignmentsCount: number;
  totalAssignmentsCount: number;
  compositeScore: number;
  classRank: number;
  updatedBy: string;
  createdAt?: unknown;
  updatedAt?: unknown;
}

export interface AttendanceSession {
  id: string;
  classId: string;
  className: string;
  teacherId: string;
  sessionDate: string;
  qrToken?: string;
  tokenHash?: string;
  expiresAt: string;
  expiresAtTs?: unknown;
  status: 'OPEN' | 'CLOSED';
  orgDomain?: string;
  allowedDomains?: string[];
  invitedStudentIds?: string[];
}

export interface AttendanceSessionSecret {
  id: string;
  sessionId: string;
  classId: string;
  teacherId: string;
  qrToken: string;
  tokenHash: string;
  createdAt?: unknown;
  updatedAt?: unknown;
}

export interface AttendanceCodeTicket {
  id: string;
  sessionId: string;
  classId: string;
  className: string;
  teacherId: string;
  sessionDate: string;
  expiresAt: string;
  expiresAtTs: unknown;
  status: 'OPEN' | 'CLOSED';
  active: boolean;
  orgDomain?: string;
  allowedDomains?: string[];
  invitedStudentIds?: string[];
  createdBy: string;
  createdAt?: unknown;
  updatedAt?: unknown;
}

export interface AttendanceRecord {
  id: string;
  sessionId: string;
  classId: string;
  className?: string;
  schoolId?: string;
  orgDomain?: string;
  submittedTokenHash?: string;
  studentId: string;
  studentName: string;
  status: 'PRESENT' | 'LATE' | 'ABSENT' | 'EXCUSED';
  method: 'QR_SCAN' | 'TEACHER_MANUAL' | 'ADMIN_OVERRIDE';
  reasonCategory?: 'TRANSPORT' | 'MEDICAL' | 'SCHOOL_ACTIVITY' | 'FAMILY_NOTICE' | 'OTHER';
  reasonNote?: string;
  parentNotifiedAt?: string;
  parentNotifiedBy?: string;
  markedBy: string;
  sessionDate: string;
}

export interface AttendanceAuditLog {
  id: string;
  recordId: string;
  sessionId: string;
  classId: string;
  studentId: string;
  previousStatus: string;
  newStatus: string;
  reason: string;
  actorId: string;
  actorName: string;
  createdAt?: unknown;
}

export interface LibraryBook {
  id: string;
  title: string;
  author: string;
  category: string;
  description?: string;
  resourceType: 'PHYSICAL_BOOK' | 'DIGITAL_TEXTBOOK' | 'PDF_GUIDE';
  resourceUrl?: string;
  driveFileId?: string;
  totalCopies: number;
  availableCopies: number;
  summaryMarkdown?: string;
  createdBy: string;
}

export interface BorrowingRecord {
  id: string;
  bookId: string;
  bookTitle: string;
  studentId: string;
  studentName: string;
  status: 'REQUESTED' | 'BORROWED' | 'RETURNED' | 'OVERDUE' | 'REJECTED';
  dueDate?: string;
  readingProgress: number;
  approvedBy?: string;
}

export interface LabEquipment {
  id: string;
  code: string;
  name: string;
  category: 'Biology' | 'Chemistry' | 'Physics' | 'Electronics';
  condition: string;
  totalUnits: number;
  availableUnits: number;
  createdBy: string;
}

export interface LabReservation {
  id: string;
  equipmentId: string;
  equipmentName: string;
  bundleName?: string;
  quantity: number;
  date: string;
  startTime: string;
  endTime: string;
  purpose?: string;
  requesterId: string;
  requesterName: string;
  status: 'PENDING' | 'CONFIRMED' | 'REJECTED' | 'CANCELLED' | 'COMPLETED';
  reviewedBy?: string;
}

export interface StudyPlan {
  id: string;
  studentId: string;
  title: string;
  subject: string;
  targetDate: string;
  dailyMinutes: number;
  pomodoroMinutes: number;
  completed: boolean;
  steps?: string[];
}

export interface AIStudioCreation {
  id: string;
  ownerId: string;
  ownerRole: UserRole;
  mode: 'TEXT' | 'DIAGRAM_SVG' | 'QUIZ' | 'LESSON_PLAN' | 'IMAGE_RASTER';
  title: string;
  prompt: string;
  outputText?: string;
  svgMarkup?: string;
  imageUrl?: string;
  aspectRatio?: string;
  stylePreset?: string;
  polishedPrompt?: string;
  driveFileId?: string;
  docId?: string;
  createdAt?: unknown;
}

export interface WellbeingEntry {
  id: string;
  studentId: string;
  mood: 'CALM' | 'FOCUSED' | 'TIRED' | 'STRESSED' | 'ANXIOUS' | 'HOPEFUL';
  energyLevel: number;
  reflection: string;
  tags?: string[];
  createdAt?: unknown;
}

export interface WellbeingRequest {
  id: string;
  studentId: string;
  studentName: string;
  category: 'ACADEMIC_STRESS' | 'PERSONAL_SUPPORT' | 'PEER_CONCERN' | 'WELLBEING_CHECKIN';
  urgency: 'ROUTINE' | 'PRIORITY' | 'URGENT';
  summary: string;
  status: 'OPEN' | 'IN_REVIEW' | 'RESOLVED';
  assignedCounselorId?: string;
  counselorNotes?: string;
  createdAt?: unknown;
}

export interface Club {
  id: string;
  name: string;
  description: string;
  schedule: string;
  presidentName?: string;
  supervisorName?: string;
  status: 'Recruiting' | 'Active' | 'Archived';
  openRoles?: string[];
  isInterschool?: boolean;
  partnerSchoolName?: string;
  createdBy: string;
}

export interface InnovationProject {
  id: string;
  title: string;
  category: string;
  clubName?: string;
  authorId: string;
  authorName: string;
  summary: string;
  techStack?: string[];
  codeSnippet?: string;
  fileName?: string;
  readmeMarkdown?: string;
  driveFileId?: string;
  attachmentUrl?: string;
  isPublicPortfolio: boolean;
  status: 'DRAFT' | 'SUBMITTED' | 'APPROVED' | 'FEATURED' | 'CHANGES_REQUESTED';
}

export interface Announcement {
  id: string;
  title: string;
  message: string;
  audience: 'everyone' | 'students' | 'staff' | 'class';
  targetClassId?: string;
  priority: 'Normal' | 'Urgent';
  expiresAt?: string;
  authorId: string;
  authorName: string;
  createdAt?: unknown;
}

export interface SchoolEvent {
  id: string;
  title: string;
  category: 'Academics' | 'Sports' | 'Clubs' | 'School Holiday' | 'Urgent';
  date: string;
  endDate?: string;
  time?: string;
  location: string;
  description?: string;
  organizer: string;
  capacity?: number;
  googleEventId?: string;
  hostTimezone?: string;
  coTeachingPartnerSchool?: string;
  authorId: string;
}

export interface CalendarNote {
  id: string;
  ownerId: string;
  date: string;
  endDate?: string;
  title: string;
  details?: string;
}

export interface CalendarReminder {
  id: string;
  ownerId: string;
  title: string;
  notes?: string;
  targetDate: string;
  triggerAtIso: string;
  leadMinutes: number;
  linkedItemType?: 'EVENT' | 'ASSIGNMENT' | 'ASSESSMENT' | 'NOTE' | 'AI_STUDY';
  linkedItemId?: string;
  channelInApp: boolean;
  channelBrowser: boolean;
  soundEnabled: boolean;
  ringtone?: BellRingtoneId;
  volumePct?: number;
  repeatUntilDismissed?: boolean;
  recurrence: 'NONE' | 'DAILY' | 'WEEKLY';
  status: 'SCHEDULED' | 'TRIGGERED' | 'SNOOZED' | 'DISMISSED';
  triggeredAt?: string;
  createdAt?: unknown;
  updatedAt?: unknown;
}

export interface NotificationItem {
  id: string;
  recipientId: string;
  type: 'ASSIGNMENT' | 'ANNOUNCEMENT' | 'GRADE' | 'ATTENDANCE' | 'CALENDAR' | 'PROJECT' | 'SYSTEM' | 'ROLE_APPROVAL';
  title: string;
  body: string;
  read: boolean;
  linkTab?: string;
  createdAt?: unknown;
}

export interface AuditLogEntry {
  id: string;
  actorId: string;
  actorName: string;
  actorRole: UserRole;
  action: string;
  targetCollection: string;
  targetId?: string;
  details: string;
  createdAt?: unknown;
}

export interface DriveFolder {
  id: string;
  name: string;
  parentFolderId?: string;
  classId: string;
  className?: string;
  subject: string;
  term: string;
  visibility: 'STAFF' | 'CLASS' | 'SCHOOL';
  description?: string;
  ownerId: string;
  ownerName: string;
  createdAt?: unknown;
  updatedAt?: unknown;
}

export type DriveFileType =
  | 'PDF'
  | 'DOC'
  | 'CSV'
  | 'SLIDE'
  | 'HTML'
  | 'CODE'
  | 'IMAGE'
  | 'VIDEO'
  | 'ARCHIVE'
  | 'LINK';

export interface DriveResource {
  id: string;
  folderId: string;
  classId: string;
  className?: string;
  title: string;
  fileType: DriveFileType;
  mimeType?: string;
  url?: string;
  driveFileId?: string;
  localBlobKey?: string;
  contentHash?: string;
  sizeBytes?: number;
  sizeLabel: string;
  summaryNotes?: string;
  aiTags?: string[];
  isPastPaper?: boolean;
  paperCountry?: string;
  examBoard?: string;
  educationLevel?: string;
  examYear?: number;
  paperCode?: string;
  trustedSourceUrl?: string;
  trustedVerified?: boolean;
  visibility: 'STAFF' | 'CLASS' | 'SCHOOL';
  ownerId: string;
  ownerName: string;
  createdAt?: unknown;
  updatedAt?: unknown;
}

export type DriveNetworkDiscoveryMode = 'DISCOVERABLE' | 'KEY_ONLY';
export type DriveNetworkScope = 'SCHOOL' | 'DEPARTMENT' | 'PEER_CIRCLE' | 'CROSS_SCHOOL';

export interface DriveNetworkLead {
  id: string;
  uid: string;
  displayName: string;
  email: string;
  schoolId?: string;
  schoolName?: string;
  department?: string;
  grantedBy: string;
  grantedByName: string;
  createdAt?: unknown;
}

export interface DriveNetwork {
  id: string;
  name: string;
  description: string;
  department: string;
  subject: string;
  schoolId: string;
  schoolName: string;
  networkScope: DriveNetworkScope;
  discoveryMode: DriveNetworkDiscoveryMode;
  allowCrossSchool: boolean;
  keyPreview: string;
  keyHash: string;
  folderIds?: string[];
  resourceCount?: number;
  status: 'ACTIVE' | 'ARCHIVED';
  ownerId: string;
  ownerName: string;
  ownerRole: UserRole;
  createdAt?: unknown;
  updatedAt?: unknown;
}

export interface DriveNetworkKeyHash {
  id: string;
  networkId: string;
  networkName: string;
  department: string;
  subject: string;
  schoolId: string;
  schoolName: string;
  discoveryMode: DriveNetworkDiscoveryMode;
  allowCrossSchool: boolean;
  active: boolean;
  ownerId: string;
  createdAt?: unknown;
  updatedAt?: unknown;
}

export interface DriveNetworkSubscription {
  id: string;
  networkId: string;
  networkName: string;
  schoolId: string;
  schoolName: string;
  department: string;
  joinedVia: 'KEY' | 'DIRECTORY';
  pinnedOffline: boolean;
  subscriberId: string;
  subscriberName: string;
  createdAt?: unknown;
  updatedAt?: unknown;
}

export interface DriveNetworkItem {
  id: string;
  networkId: string;
  folderLabel: string;
  linkedFolderId?: string;
  linkedResourceId?: string;
  title: string;
  fileType: DriveFileType;
  mimeType?: string;
  url?: string;
  driveFileId?: string;
  localBlobKey?: string;
  contentHash?: string;
  sizeBytes?: number;
  sizeLabel: string;
  summaryNotes?: string;
  aiTags?: string[];
  authorId: string;
  authorName: string;
  authorRole: UserRole;
  createdAt?: unknown;
  updatedAt?: unknown;
}

export interface DriveSavedCopy {
  id: string;
  ownerId: string;
  ownerName: string;
  sourceNetworkId: string;
  sourceNetworkName: string;
  sourceItemId: string;
  title: string;
  fileType: DriveFileType;
  mimeType?: string;
  url?: string;
  localBlobKey?: string;
  contentHash?: string;
  sizeBytes?: number;
  sizeLabel: string;
  summaryNotes?: string;
  offlinePinned: boolean;
  createdAt?: unknown;
  updatedAt?: unknown;
}

export interface DriveFormSubmission {
  id: string;
  resourceId: string;
  resourceTitle: string;
  formTitle: string;
  respondentId: string;
  respondentName: string;
  respondentEmail: string;
  respondentRole: UserRole;
  answersJson: string;
  answeredCount: number;
  totalQuestions: number;
  score?: number;
  maxScore?: number;
  savedDriveCopyId?: string;
  savedVaultKey?: string;
  createdAt?: unknown;
  updatedAt?: unknown;
}

export interface ClassChatMessage {
  id: string;
  channelId: string;
  classId?: string;
  channelName: string;
  senderId: string;
  senderName: string;
  senderRole: UserRole;
  schoolId?: string;
  schoolName?: string;
  isInterschool?: boolean;
  languageTag?: string;
  moderationFlagged?: boolean;
  text: string;
  attachmentResourceId?: string;
  attachmentTitle?: string;
  attachmentFileType?: DriveFileType;
  attachmentUrl?: string;
  createdAt?: unknown;
}

export interface CounselorMarker {
  uid: string;
  email: string;
  displayName?: string;
  grantedBy?: string;
  createdAt?: unknown;
}

export interface TrustedItMarker {
  uid: string;
  email: string;
  displayName?: string;
  designation?: 'PRIMARY_ADMIN' | 'TRUSTED_IT';
  grantedBy: string;
  grantedByEmail?: string;
  roleNote?: string;
  createdAt?: unknown;
  updatedAt?: unknown;
}

export type PrivateNoteCategory = 'QUICK_PAD' | 'STUDY' | 'CLASS_PREP' | 'ADMIN_NOTE';

export interface PrivateNote {
  id: string;
  uid: string;
  title: string;
  content: string;
  category: PrivateNoteCategory;
  pinned: boolean;
  subjectTag?: string;
  aiSummary?: string;
  flashcardsJson?: string;
  mediaJson?: string;
  diagramsJson?: string;
  createdAt?: unknown;
  updatedAt?: unknown;
}

export interface GraderPromotion {
  id: string;
  schoolId: string;
  schoolName?: string;
  studentId: string;
  studentName: string;
  fromGrade: string;
  toGrade: string;
  termName: string;
  gpaAverage: number;
  avgPercent: number;
  decisionStatus: 'PROPOSED' | 'APPROVED' | 'HELD' | 'REJECTED';
  proposedBy: string;
  proposedByName: string;
  approvedBy?: string;
  approvedByName?: string;
  remarks?: string;
  createdAt?: unknown;
  updatedAt?: unknown;
}

export interface TranscriptRecord {
  id: string;
  schoolId: string;
  schoolName: string;
  studentId: string;
  studentName: string;
  gradeLevel: string;
  termName: string;
  academicYear: string;
  gpa: number;
  avgPercent: number;
  totalCredits: number;
  courseBreakdownJson: string;
  verificationDigest: string;
  locked: boolean;
  publishedBy: string;
  publishedByName: string;
  publishedAt?: string;
  createdAt?: unknown;
  updatedAt?: unknown;
}

export type WeekdayCode = 'MON' | 'TUE' | 'WED' | 'THU' | 'FRI' | 'SAT' | 'SUN';

export interface TimetableSlot {
  id: string;
  schoolId: string;
  schoolName?: string;
  courseId: string;
  courseTitle: string;
  dayOfWeek: WeekdayCode;
  startTime: string;
  endTime: string;
  room: string;
  cohort: string;
  teacherId: string;
  teacherName: string;
  publishedToCalendar: boolean;
  calendarEventId?: string;
  createdBy: string;
  createdAt?: unknown;
  updatedAt?: unknown;
}

export type TodoPriority = 'LOW' | 'MEDIUM' | 'HIGH';

export interface StudentTodo {
  id: string;
  uid: string;
  schoolId?: string;
  title: string;
  notes?: string;
  subjectTag?: string;
  dueDate?: string;
  priority: TodoPriority;
  completed: boolean;
  sourceNoteId?: string;
  createdAt?: unknown;
  updatedAt?: unknown;
}

export type ParentAiMode = 'PROGRESS_COACH' | 'HOMEWORK_HELPER' | 'DAILY_INSPIRATION';

export interface ParentAiChatMessage {
  id: string;
  ownerId: string;
  studentId?: string;
  studentName?: string;
  mode: ParentAiMode;
  prompt: string;
  replyMarkdown: string;
  quoteText?: string;
  createdAt?: unknown;
}

export type ParentStaffMessageCategory = 'GENERAL' | 'ABSENCE_NOTICE' | 'MEETING_REQUEST';

export interface ParentStaffMessage {
  id: string;
  schoolId: string;
  parentId: string;
  parentName: string;
  parentEmail: string;
  staffId?: string;
  staffName?: string;
  studentId?: string;
  studentName?: string;
  senderId: string;
  senderName: string;
  senderRole: 'PARENT' | 'TEACHER' | 'ADMINISTRATOR' | 'MANAGER';
  category: ParentStaffMessageCategory;
  subject?: string;
  absenceDate?: string;
  meetUrl?: string;
  text: string;
  createdAt?: unknown;
}

export type PortalTab =
  | 'overview'
  | 'terminal'
  | 'home_hub'
  | 'parent_attendance'
  | 'parent_grades'
  | 'parent_ai'
  | 'parent_notes'
  | 'parent_workspace'
  | 'fees'
  | 'actions'
  | 'learning'
  | 'classes'
  | 'students'
  | 'assignments'
  | 'assessments'
  | 'gradebook'
  | 'timetable'
  | 'todos'
  | 'class_chat'
  | 'ai_studio'
  | 'inspiration_ai'
  | 'studyflow'
  | 'library'
  | 'attendance'
  | 'studentwell'
  | 'innovation'
  | 'schoolconnect'
  | 'calendar'
  | 'users'
  | 'academics'
  | 'reports'
  | 'audit'
  | 'notifications'
  | 'profile'
  | 'settings'
  | 'legal'
  | 'global_schools'
  | 'trust_center'
  | 'business_hub'
  | 'subscription'
  | 'integrated_schools'
  | 'cloud_sync'
  | 'release_updates';

export type AppReleaseCategory =
  | 'BUILD_ASSET'
  | 'RELEASE_NOTICE'
  | 'SECURITY_URGENT'
  | 'DATA_REFRESH';

export type AppReleaseSeverity = 'INFO' | 'RECOMMENDED' | 'URGENT';

export type AppReleaseActionMode = 'RELOAD_APP' | 'REFRESH_DATA' | 'NOTICE_ONLY';

export type AppReleaseTargetRole = 'ALL' | UserRole;

export interface AppReleaseRecord {
  id: string;
  version: string;
  title: string;
  summary: string;
  notes: string[];
  category: AppReleaseCategory;
  severity: AppReleaseSeverity;
  targetRoles: AppReleaseTargetRole[];
  actionMode: AppReleaseActionMode;
  requiresOnline: boolean;
  status: 'ACTIVE' | 'ARCHIVED';
  minSupportedVersion?: string;
  publishedBy: string;
  publishedByName: string;
  createdAt?: unknown;
  updatedAt?: unknown;
}

export interface UserSecuritySettings {
  uid: string;
  totpEnabled: boolean;
  totpSecret: string;
  backupCodeHashes: string[];
  enforceForSensitiveActions: boolean;
  lastVerifiedAt?: string;
  resetPasswordHash?: string;
  resetPasswordSalt?: string;
  resetPasswordUpdatedAt?: string;
  updatedAt?: unknown;
}

export type FeeInvoiceCategory =
  | 'TUITION'
  | 'LAB'
  | 'LIBRARY'
  | 'TRANSPORT'
  | 'EXAM'
  | 'TRIP'
  | 'EXCHANGE'
  | 'OTHER';
export type FeeInvoiceStatus = 'PENDING' | 'PARTIAL' | 'PAID' | 'OVERDUE';

export interface FeeInvoice {
  id: string;
  schoolId: string;
  schoolName: string;
  studentId: string;
  studentName: string;
  parentEmail: string;
  termLabel: string;
  title: string;
  category: FeeInvoiceCategory;
  currency: string;
  amountDue: number;
  amountPaid: number;
  dueDate: string;
  status: FeeInvoiceStatus;
  paymentReference?: string;
  receiptNumber?: string;
  notes?: string;
  gatewayProvider?: PaymentGatewayProvider;
  checkoutSessionId?: string;
  checkoutUrl?: string;
  paidViaGatewayAt?: string;
  paymentTermsConfirmed?: boolean;
  writtenAgreementRef?: string;
  namedSchoolContact?: string;
  issuedBy: string;
  issuedByName: string;
  createdAt?: unknown;
  updatedAt?: unknown;
}

export interface ModerationLogEntry {
  id: string;
  actorId: string;
  actorName: string;
  actorRole: UserRole;
  schoolId?: string;
  channel:
    | 'CLASS_CHAT'
    | 'PARENT_STAFF_CHAT'
    | 'PARENT_MESSAGE'
    | 'ANNOUNCEMENT'
    | 'INNOVATION_HUB'
    | 'INNOVATION_CLUB'
    | 'CLUB';
  severity: 'WARN' | 'BLOCKED';
  categories: string[];
  reason: string;
  snippet: string;
  createdAt?: unknown;
}

export interface OfflineOutboxItem {
  id: string;
  uid?: string;
  type: 'TODO_CREATE' | 'CHAT_MESSAGE' | 'PRIVATE_NOTE_CREATE' | 'FEE_PAYMENT_REF';
  label: string;
  payload: Record<string, unknown>;
  createdAt: string;
  attempts: number;
  lastError?: string;
}

export type DocumentHighlightColor = 'yellow' | 'mint' | 'sky' | 'rose' | 'amber';

export type DocumentHighlightTargetKind =
  | 'doc_text'
  | 'pdf_region'
  | 'sheet_cell'
  | 'slide_item'
  | 'code_line';

export interface DocumentHighlightRecord {
  id: string;
  ownerId: string;
  resourceId: string;
  resourceTitle: string;
  targetKind: DocumentHighlightTargetKind;
  color: DocumentHighlightColor;
  targetKey: string;
  snippet?: string;
  pageNumber?: number;
  xPct?: number;
  yPct?: number;
  wPct?: number;
  hPct?: number;
  note?: string;
  createdAt?: unknown;
  updatedAt?: unknown;
}

export type PartnerLicenseTier =
  | 'FREE_CORE'
  | 'FREE_PILOT'
  | 'INTRO_SCHOOL'
  | 'STARTER'
  | 'GROWTH'
  | 'ENTERPRISE'
  | 'DISTRICT';
export type PartnerLicenseStatus = 'TRIAL' | 'ACTIVE' | 'PAST_DUE' | 'SUSPENDED';
export type PaymentGatewayProvider =
  | 'MOBILE_MONEY'
  | 'CASH_RECEIPT'
  | 'BANK_TRANSFER'
  | 'SANDBOX'
  | 'STRIPE'
  | 'FLUTTERWAVE'
  | 'MANUAL_BANK';
export type ErpProviderKind =
  | 'ONEROSTER_REST'
  | 'ODOO_ERP'
  | 'QUICKBOOKS_FINANCE'
  | 'HR_ROSTER_SYNC'
  | 'GOOGLE_SHEETS_SYNC';

export interface CampusEntitlements {
  schoolId: string;
  planTier: PartnerLicenseTier;
  planLabel: string;
  statusLabel: string;
  isSubscribedOrPilot: boolean;
  isFreePilot: boolean;
  simOverride: boolean;
  customBranding: boolean;
  bulkAnalyticsAndTranscriptLock: boolean;
  tuitionMoMoBilling: boolean;
  erpApiWebhooks: boolean;
  onboardingAndSupportDesk: boolean;
  elevatedAiQuotaAndBatchQuiz: boolean;
  monthlyAiQuotaLimit: number;
  maxStudentsLimit: number;
  renewalDate?: string;
}

export type RdbLegalFormPreference =
  | 'NOT_DECIDED'
  | 'SOLE_TRADER'
  | 'PARTNERSHIP'
  | 'COOPERATIVE'
  | 'COMPANY';
export type ChecklistComplianceStatus = 'PENDING' | 'IN_PROGRESS' | 'VERIFIED';

export interface BusinessSetupConfig {
  id: 'business_readiness';
  operatorName: string;
  legalEntityName: string;
  supportEmail: string;
  defaultCurrency: string;
  country: string;
  privacyFramework: string;
  setupCompleted: boolean;
  currentWizardStep: number;
  completedSteps: string[];
  ssoLaunchMode: 'GOOGLE_AND_MICROSOFT_ONLY';
  googleWorkspaceVerified: boolean;
  microsoftEntraVerified: boolean;
  lastSsoCheckAt?: string;
  defaultPlanTier: PartnerLicenseTier;
  paymentGatewayMode: PaymentGatewayProvider;
  merchantDisplayName: string;
  paymentCheckoutBaseUrl?: string;
  taxRatePct: number;
  invoicePrefix: string;
  readyForWorkAt?: string;
  // Rwanda Business Plan & Unit Economics
  rwfPerUsdRate?: number;
  introMonthlyRateRwf?: number;
  variableCostPerSchoolRwf?: number;
  monthlyFixedCostRwf?: number;
  startupCapitalGoalRwf?: number;
  profitReinvestmentPct?: number;
  freePilotSlotsLimit?: number;
  acceptedPaymentMethods?: string[];
  noInformalCredit?: boolean;
  // Founder Schedule & Operations
  founderWeeklyHours?: string;
  supportOutsideClassHours?: string;
  examPeriodPlan?: string;
  backupMentorContact?: string;
  // RDB Legal & Registration Checklist
  legalFormPreference?: RdbLegalFormPreference;
  rdbRegistrationStatus?: ChecklistComplianceStatus;
  localAuthorityStatus?: ChecklistComplianceStatus;
  taxComplianceStatus?: ChecklistComplianceStatus;
  dataProtectionStatus?: ChecklistComplianceStatus;
  schoolAgreementTemplateReady?: boolean;
  privacyTermsReady?: boolean;
  skillBuildingNotes?: string;
  // Founder Preview Testing Flag
  simulateFreeCorePreview?: boolean;
  updatedBy: string;
  updatedAt?: unknown;
}

export interface PartnerLicenseRecord {
  id: string;
  schoolId: string;
  schoolName: string;
  tier: PartnerLicenseTier;
  billingCycle: 'MONTHLY' | 'ANNUAL';
  status: PartnerLicenseStatus;
  currency?: 'RWF' | 'USD';
  monthlyRateUsd: number;
  monthlyRateRwf?: number;
  isFreePilot?: boolean;
  paymentMethod?: PaymentGatewayProvider;
  writtenAgreementRef?: string;
  namedSchoolContact?: string;
  namedContactPhone?: string;
  invoiceNumber?: string;
  receiptNumber?: string;
  paymentDueDate?: string;
  maxStudents: number;
  maxTeachers: number;
  monthlyAiQuota: number;
  renewalDate: string;
  billingEmail: string;
  slaTier: 'STANDARD_8X5' | 'PRIORITY_24X5' | 'ENTERPRISE_24X7';
  contractNotes?: string;
  managedBy: string;
  createdAt?: unknown;
  updatedAt?: unknown;
}

export interface ExternalApiKeyRecord {
  id: string;
  label: string;
  schoolId: string;
  keyPrefix: string;
  keyHash: string;
  scopes: string[];
  status: 'ACTIVE' | 'REVOKED';
  rateLimitRpm: number;
  lastUsedAt?: string;
  createdBy: string;
  createdAt?: unknown;
  updatedAt?: unknown;
}

export interface WebhookEndpointRecord {
  id: string;
  label: string;
  url: string;
  schoolId: string;
  events: string[];
  secretSuffix: string;
  secretHash: string;
  active: boolean;
  failureCount: number;
  lastDeliveredAt?: string;
  createdBy: string;
  createdAt?: unknown;
  updatedAt?: unknown;
}

export interface WebhookDeliveryRecord {
  id: string;
  endpointId: string;
  endpointLabel: string;
  eventType: string;
  httpStatus: number;
  success: boolean;
  latencyMs: number;
  signatureHeader: string;
  responseSnippet?: string;
  createdBy: string;
  createdAt?: unknown;
}

export interface ErpConnectorRecord {
  id: string;
  name: string;
  provider: ErpProviderKind;
  schoolId: string;
  syncDirection: 'IMPORT' | 'EXPORT' | 'BIDIRECTIONAL';
  endpointOrSheetRef?: string;
  fieldMappingSummary: string;
  status: 'CONFIGURED' | 'ACTIVE' | 'PAUSED';
  lastSyncedAt?: string;
  lastSyncSummary?: string;
  createdBy: string;
  createdAt?: unknown;
  updatedAt?: unknown;
}

export interface ErpSyncJobRecord {
  id: string;
  connectorId: string;
  connectorName: string;
  provider: ErpProviderKind;
  mode: 'DRY_RUN' | 'LIVE_COMMIT' | 'EXPORT';
  targetEntity: 'USERS' | 'SCHOOLS' | 'INVOICES' | 'CLASSES';
  totalRows: number;
  processedRows: number;
  skippedRows: number;
  status: 'SUCCESS' | 'PARTIAL' | 'FAILED';
  summary: string;
  triggeredBy: string;
  createdAt?: unknown;
}

export type BusinessLedgerKind =
  | 'FUNDING_SOURCE'
  | 'STARTUP_COST'
  | 'FIXED_COST'
  | 'VARIABLE_COST'
  | 'SUBSCRIPTION_REVENUE'
  | 'RESERVE_REINVESTMENT';

export interface BusinessLedgerEntry {
  id: string;
  kind: BusinessLedgerKind;
  category: string;
  description: string;
  amountRwf: number;
  paymentMethod: 'CASH_RECEIPT' | 'MOBILE_MONEY' | 'BANK_TRANSFER' | 'INTERNAL_RESERVE';
  receiptRef?: string;
  entryDate: string;
  isBusinessWalletConfirmed: boolean;
  securedStatus?: 'CONFIRMED' | 'PENDING' | 'AVOIDING_DEBT';
  notes?: string;
  createdBy: string;
  createdAt?: unknown;
  updatedAt?: unknown;
}

export type SchoolPilotStage =
  | 'LEARNED_ABOUT'
  | 'REQUESTED_DEMO'
  | 'NEEDS_AND_APPROVAL'
  | 'ONBOARDED_ROLES'
  | 'GUIDED_SIGNIN'
  | 'PILOT_FEEDBACK'
  | 'PAID_SUBSCRIPTION';

export interface SchoolPilotLead {
  id: string;
  schoolId?: string;
  schoolName: string;
  contactName: string;
  contactRole: string;
  contactPhoneOrWhatsApp: string;
  contactEmail: string;
  districtCountry: string;
  estimatedUsers: number;
  stage: SchoolPilotStage;
  isFreePilotSlot: boolean;
  requestedTier: 'FREE_PILOT' | 'INTRO_SCHOOL' | 'GROWTH';
  paymentPreference: 'MOBILE_MONEY' | 'BANK_TRANSFER' | 'CASH_RECEIPT' | 'PILOT_FREE';
  writtenAgreementRef?: string;
  dueDate?: string;
  invoiceRef?: string;
  receiptRef?: string;
  notes?: string;
  source: 'PUBLIC_LANDING' | 'LOCKED_FEATURE_UPGRADE' | 'MANUAL_OUTREACH';
  managedBy: string;
  createdAt?: unknown;
  updatedAt?: unknown;
}

export interface MarketInterviewRecord {
  id: string;
  slotKey: 'STUDENT_1' | 'STUDENT_2' | 'TEACHER_1' | 'PARENT_1' | 'ADMIN_1';
  participantLabel: string;
  roleType: 'STUDENT' | 'TEACHER' | 'PARENT' | 'ADMINISTRATOR';
  intervieweeName?: string;
  status: 'PENDING' | 'COMPLETED';
  wouldBuy?: boolean;
  priceWillingRwf?: number;
  whatMakesBuyMore?: string;
  priorityNeed?: string;
  privacyConcern?: string;
  interviewDate?: string;
  updatedBy: string;
  updatedAt?: unknown;
}

export type CampusSupportTopic =
  | 'ONBOARDING_SETUP'
  | 'STAFF_TRAINING'
  | 'CUSTOM_BRANDING'
  | 'BILLING_RECEIPT'
  | 'ERP_API_WEBHOOK'
  | 'TECHNICAL_ISSUE';

export interface CampusSupportTicket {
  id: string;
  schoolId: string;
  schoolName: string;
  requesterUid: string;
  requesterName: string;
  requesterEmail: string;
  topic: CampusSupportTopic;
  preferredSlot: string;
  summary: string;
  status: 'OPEN' | 'SCHEDULED' | 'RESOLVED';
  founderResponseNote?: string;
  createdAt?: unknown;
  updatedAt?: unknown;
}

export interface ListenerHealthRecord {
  collection: string;
  status: 'LIVE' | 'OFFLINE' | 'ERROR';
  docCount: number;
  lastEventAt: string;
  lastError?: string;
}

