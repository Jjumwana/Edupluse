import React, { useEffect, useMemo, useRef, useState } from 'react';
import {
  Building2,
  Check,
  CheckCircle2,
  Copy,
  Database,
  Download,
  Globe,
  Image as ImageIcon,
  KeyRound,
  Lock,
  Mail,
  Plus,
  Printer,
  QrCode,
  Send,
  Shield,
  Sparkles,
  Trash2,
  Upload,
  UserCog,
  X,
  XCircle,
} from 'lucide-react';
import { Bar, BarChart, CartesianGrid, ResponsiveContainer, Tooltip, XAxis, YAxis } from 'recharts';
import { deleteDoc, doc, serverTimestamp, setDoc } from 'firebase/firestore';
import {
  auth,
  authenticatedApiFetch,
  callServerAIStreamWithResult,
  connectWorkspaceScopes,
  db,
  handleFirestoreError,
  OperationType,
} from '../../lib/firebase';
import { AiWritingStatus } from '../AiWritingStatus';
import { FormattedAiResponse } from '../FormattedAiResponse';
import { cleanAiPlainText } from '../../lib/aiFormat';
import {
  addOrUpdateSchoolTrustedDomains,
  adminMarkPrivateCampusCodeSent,
  adminRecordPrivateCampusOtpSent,
  approveSchoolConnectionRequest,
  clearAdminPartnerSchoolAffiliation,
  createRecord,
  deletePartnerSchoolWithCleanup,
  deleteRecord,
  ensureDefaultPartnerSchool,
  finalizeFactoryResetReload,
  generateSixDigitVerificationCode,
  grantTrustedItAccess,
  hasGovernanceResetPassword,
  logAuditEvent,
  PRIMARY_ROLE_APPROVER_EMAIL,
  recordSchoolConnectionOutreach,
  retryFailedFactoryResetCollections,
  reviewRoleUpgradeRequest,
  revokeParentEnrollment,
  revokeTrustedItAccess,
  seedInitialCampusData,
  updateRecord,
  upsertAIPrivilege,
  upsertGovernanceSettings,
  upsertParentEnrollment,
  upsertSchoolJoinCode,
} from '../../lib/firestoreService';
import { BrandLogo, compressLogoFileToDataUrl, resolveSchoolLogo } from '../../lib/branding';
import { exportToCsv, printReportPdf } from '../../lib/exportUtils';
import { todayIso } from '../../lib/holidays';
import { ModuleContextProps } from '../../lib/roleTheme';
import { sendGmailMessage } from '../../lib/workspace';
import { FactoryResetSecurityModal, ResetSecurityModalMode } from '../FactoryResetSecurityModal';
import { IllustratedEmptyState, TabHeroBanner } from '../MemphisIllustration';
import { PaidFeaturePreviewGate } from '../PaidFeaturePreviewGate';
import { BrandedQrOutreachCard } from '../BrandedQrCard';
import { downloadPngDataUrl, generateBrandedQrCardDataUrl } from '../../lib/brandedQr';
import {
  AcademicYear,
  AccountStatus,
  AIPriorityTier,
  AIPrivilegeRule,
  AIThinkingTier,
  Assignment,
  AttendanceRecord,
  AuditLogEntry,
  CampusEntitlements,
  CounselorMarker,
  InnovationProject,
  LibraryBook,
  ParentEnrollment,
  PrivateCampusJoinRequest,
  RoleUpgradeRequest,
  School,
  SchoolClass,
  SchoolConnectionRequest,
  SchoolPolicyMode,
  SchoolSecret,
  SchoolVerificationMethod,
  SchoolVisibilityMode,
  Subject,
  Submission,
  Term,
  TrustedItMarker,
  UserProfile,
  UserRole,
} from '../../types/academic';

export const AdminGovernanceView: React.FC<
  ModuleContextProps & {
    section: 'users' | 'academics' | 'reports' | 'audit';
    allUsers: UserProfile[];
    trustedIts?: TrustedItMarker[];
    counselors: CounselorMarker[];
    schools: School[];
    academicYears: AcademicYear[];
    terms: Term[];
    subjects: Subject[];
    classes: SchoolClass[];
    assignments: Assignment[];
    submissions: Submission[];
    attendanceRecords: AttendanceRecord[];
    books: LibraryBook[];
    projects: InnovationProject[];
    auditLogs: AuditLogEntry[];
    connectionRequests?: SchoolConnectionRequest[];
    privateCampusRequests?: PrivateCampusJoinRequest[];
    roleUpgradeRequests?: RoleUpgradeRequest[];
    schoolSecrets?: SchoolSecret[];
    aiPrivileges?: AIPrivilegeRule[];
    parentEnrollments?: ParentEnrollment[];
    entitlements?: CampusEntitlements;
    onRequestUpgrade?: (requestedTier: 'FREE_PILOT' | 'INTRO_SCHOOL', featureName: string) => Promise<void> | void;
    onOpenSubscription?: () => void;
  }
> = ({
  user,
  palette,
  notify,
  askConfirm,
  section,
  allUsers,
  trustedIts = [],
  counselors,
  schools,
  academicYears,
  terms,
  subjects,
  classes,
  assignments,
  submissions,
  attendanceRecords,
  books,
  projects,
  auditLogs,
  connectionRequests = [],
  privateCampusRequests = [],
  roleUpgradeRequests = [],
  schoolSecrets = [],
  aiPrivileges = [],
  parentEnrollments = [],
  entitlements,
  onRequestUpgrade,
  onOpenSubscription,
}) => {
  const canCustomBrand = !entitlements || entitlements.customBranding;
  const canBulkAnalytics = !entitlements || entitlements.bulkAnalyticsAndTranscriptLock;
  // Partner school registration form
  const [schoolNameInput, setSchoolNameInput] = useState('');
  const [schoolCodeInput, setSchoolCodeInput] = useState('');
  const [schoolCityInput, setSchoolCityInput] = useState('');
  const [schoolCountryInput, setSchoolCountryInput] = useState('Rwanda');
  const [schoolDomainInput, setSchoolDomainInput] = useState('');
  const [schoolPolicyModeInput, setSchoolPolicyModeInput] =
    useState<SchoolPolicyMode>('ORG_WORKSPACE_TIERED');
  const [schoolVisibilityInput, setSchoolVisibilityInput] =
    useState<SchoolVisibilityMode>('PUBLIC_PARTNER');
  const [schoolVerificationInput, setSchoolVerificationInput] =
    useState<SchoolVerificationMethod>('DOMAIN_AND_JOIN_CODE');
  const [schoolPrivacyFramework, setSchoolPrivacyFramework] = useState('RW_DATA_PROTECTION');
  const [schoolPolicySummary, setSchoolPolicySummary] = useState('');
  const [schoolGuardianConsent, setSchoolGuardianConsent] = useState(true);
  const [schoolAllowExtMsg, setSchoolAllowExtMsg] = useState(false);
  const [schoolAllowCrossShare, setSchoolAllowCrossShare] = useState(true);
  const [schoolMsEnabled, setSchoolMsEnabled] = useState(true);
  const [schoolMsTenantId, setSchoolMsTenantId] = useState('');
  const [schoolAccentHex, setSchoolAccentHex] = useState('');
  const [schoolLogoUrlInput, setSchoolLogoUrlInput] = useState('');
  const [uploadingCreateLogo, setUploadingCreateLogo] = useState(false);
  const [savingSchool, setSavingSchool] = useState(false);
  const [editingLogoSchoolId, setEditingLogoSchoolId] = useState<string | null>(null);
  const [editLogoDraft, setEditLogoDraft] = useState('');
  const [savingLogoSchoolId, setSavingLogoSchoolId] = useState<string | null>(null);
  const [issuedCodeBanner, setIssuedCodeBanner] = useState<{ schoolName: string; code: string } | null>(null);
  const [joinQrPreviewSchool, setJoinQrPreviewSchool] = useState<{
    schoolName: string;
    schoolCode: string;
    joinCode: string;
  } | null>(null);
  const [copiedCodeText, setCopiedCodeText] = useState(false);
  const [otpBusyId, setOtpBusyId] = useState<string | null>(null);
  const [codeSendBusyId, setCodeSendBusyId] = useState<string | null>(null);
  const [roleReqBusyId, setRoleReqBusyId] = useState<string | null>(null);
  const [roleReqNotesMap, setRoleReqNotesMap] = useState<Record<string, string>>({});
  const [customCampusTargetMap, setCustomCampusTargetMap] = useState<Record<string, string>>({});

  const syncCampusDirectoryToServer = async (nextSchools: School[]) => {
    try {
      await authenticatedApiFetch('/api/schools/sync-public-directory', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ schools: nextSchools }),
      });
    } catch {
      // Non-blocking sync
    }
  };

  // Per-Email AI Privilege Matrix form
  const [privEmail, setPrivEmail] = useState('');
  const [privTier, setPrivTier] = useState<AIPriorityTier>('PRIORITY');
  const [privThinking, setPrivThinking] = useState<AIThinkingTier>('MEDIUM');
  const [privRpm, setPrivRpm] = useState(20);
  const [privTutor, setPrivTutor] = useState(true);
  const [privDiagram, setPrivDiagram] = useState(true);
  const [privTeacherAst, setPrivTeacherAst] = useState(true);
  const [privQuiz, setPrivQuiz] = useState(true);
  const [privDocExport, setPrivDocExport] = useState(true);
  const [privNotes, setPrivNotes] = useState('');
  const [savingPrivilege, setSavingPrivilege] = useState(false);

  // Admin-Enrolled Parent Home Account state
  const [parentEmail, setParentEmail] = useState('');
  const [parentDisplayName, setParentDisplayName] = useState('');
  const [parentSchoolId, setParentSchoolId] = useState(user.schoolId || schools[0]?.id || '');
  const [parentLinkedIds, setParentLinkedIds] = useState<string[]>([]);
  const [editingParentEmail, setEditingParentEmail] = useState<string | null>(null);
  const [savingParent, setSavingParent] = useState(false);
  const parentFormRef = useRef<HTMLFormElement | null>(null);

  useEffect(() => {
    if (!parentSchoolId && (user.schoolId || schools[0]?.id)) {
      setParentSchoolId(user.schoolId || schools[0]?.id || '');
    }
  }, [parentSchoolId, user.schoolId, schools]);
  // Academic creation forms
  const [ayName, setAyName] = useState('2027 Academic Year');
  const [ayStart, setAyStart] = useState('2027-01-11');
  const [ayEnd, setAyEnd] = useState('2027-11-26');
  const [subjCode, setSubjCode] = useState('');
  const [subjName, setSubjName] = useState('');
  const [subjDept, setSubjDept] = useState('STEM');
  const [seeding, setSeeding] = useState(false);

  // Admin AI Operational Insights
  const [aiQuestion, setAiQuestion] = useState('');
  const [aiInsights, setAiInsights] = useState('');
  const [aiBusy, setAiBusy] = useState(false);
  const [aiWritingText, setAiWritingText] = useState('');

  // System attendance alert threshold
  const [thresholdPct, setThresholdPct] = useState(85);

  // Admin AI Policy Compliance & Risk Auditor
  const [policyAuditBusy, setPolicyAuditBusy] = useState(false);
  const [policyAuditWritingText, setPolicyAuditWritingText] = useState('');
  const [policyAuditResult, setPolicyAuditResult] = useState<{
    overallPosture: string;
    scorePct: number;
    executiveSummary: string;
    findings: Array<{ severity: string; schoolName: string; issue: string; recommendation: string }>;
  } | null>(null);

  // Clean Admin Campus & Factory Reset security controls
  const [unlinkingCampus, setUnlinkingCampus] = useState(false);
  const [resetBusy, setResetBusy] = useState(false);
  const [resetProgress, setResetProgress] = useState('');
  const [resetSummary, setResetSummary] = useState<{
    deletedDocs: number;
    failedCollections: string[];
  } | null>(null);
  const [resetSecurityModalMode, setResetSecurityModalMode] =
    useState<ResetSecurityModalMode | null>(null);
  const [resetPasswordConfigured, setResetPasswordConfigured] = useState<boolean | null>(null);

  useEffect(() => {
    let active = true;
    hasGovernanceResetPassword(user.uid)
      .then((configured) => {
        if (active) setResetPasswordConfigured(configured);
      })
      .catch(() => {
        if (active) setResetPasswordConfigured(false);
      });
    return () => {
      active = false;
    };
  }, [user.uid]);

  const trustedItIds = useMemo(
    () => new Set(trustedIts.map((t) => t.uid)),
    [trustedIts]
  );

  const roleBreakdown = useMemo(() => {
    const counts: Record<UserRole, number> = {
      STUDENT: 0,
      TEACHER: 0,
      ADMINISTRATOR: 0,
      MANAGER: 0,
      PARENT: 0,
    };
    allUsers.forEach((u) => {
      counts[u.role] = (counts[u.role] || 0) + 1;
    });
    return [
      { role: 'Students', count: counts.STUDENT },
      { role: 'Teachers', count: counts.TEACHER },
      { role: 'Parents', count: counts.PARENT },
      { role: 'Admins', count: counts.ADMINISTRATOR },
      { role: 'Managers', count: counts.MANAGER },
    ];
  }, [allUsers]);

  const handleRoleChange = (target: UserProfile, newRole: UserRole) => {
    if (user.role !== 'MANAGER') {
      notify('Only Manager Portal operators (Primary Admin / Trusted IT) can change roles.', 'error');
      return;
    }
    if (target.uid === user.uid && newRole !== user.role) {
      notify('Cannot demote your own active Manager account.', 'error');
      return;
    }
    if (target.email.trim().toLowerCase() === PRIMARY_ROLE_APPROVER_EMAIL && newRole !== 'MANAGER') {
      notify('Primary Administrator bootstrap role cannot be downgraded.', 'error');
      return;
    }
    askConfirm({
      title: 'Confirm Role Assignment',
      description: `Change ${target.displayName} (${target.email}) from ${target.role} to ${newRole}? This immediately updates dashboard permissions and logs an audit entry.`,
      confirmLabel: 'Assign Role',
      onConfirm: async () => {
        try {
          if (newRole === 'MANAGER') {
            await grantTrustedItAccess(user, target, 'TRUSTED_IT');
            notify(`Granted Manager Portal clearance to ${target.displayName}.`, 'success');
            return;
          }
          if (target.role === 'MANAGER') {
            await deleteDoc(doc(db, 'trustedIts', target.uid)).catch(() => {});
          }
          if (newRole === 'PARENT') {
            const targetSchool =
              schools.find((s) => s.id === target.schoolId) ||
              schools.find((s) => s.id === user.schoolId) ||
              schools[0] ||
              (await ensureDefaultPartnerSchool(user));
            const existingEnrollment = parentEnrollments.find(
              (pe) => pe.parentEmail.trim().toLowerCase() === target.email.trim().toLowerCase()
            );
            const existingStudents = existingEnrollment?.linkedStudentSummaries || [];
            await upsertParentEnrollment(user, {
              parentEmail: target.email,
              parentDisplayName: target.displayName || target.email.split('@')[0],
              schoolId: targetSchool.id,
              schoolName: targetSchool.name,
              linkedStudents: existingStudents,
              targetUid: target.uid,
            });
            if (target.role === 'ADMINISTRATOR' || target.role === 'MANAGER') {
              await deleteDoc(doc(db, 'admins', target.uid)).catch(() => {});
            }
          } else {
            await updateRecord('users', target.uid, {
              role: newRole,
              ...(target.role === 'PARENT' ? { parentVerifiedByAdmin: false } : {}),
            });
            if (newRole === 'ADMINISTRATOR') {
              await setDoc(doc(db, 'admins', target.uid), {
                uid: target.uid,
                email: target.email,
                grantedBy: user.uid,
                createdAt: serverTimestamp(),
              });
            } else if (target.role === 'ADMINISTRATOR' || target.role === 'MANAGER') {
              await deleteDoc(doc(db, 'admins', target.uid)).catch(() => {});
            }
          }
          await logAuditEvent({
            actorId: user.uid,
            actorName: user.displayName,
            actorRole: user.role,
            action: 'ASSIGN_ROLE',
            targetCollection: 'users',
            targetId: target.uid,
            details: `Changed ${target.email} role from ${target.role} to ${newRole}`,
          });
          notify(`Updated ${target.displayName} to ${newRole}.`, 'success');
        } catch (err: unknown) {
          notify(err instanceof Error ? err.message : 'Role update failed.', 'error');
        }
      },
    });
  };

  const handleStatusChange = async (target: UserProfile, status: AccountStatus) => {
    try {
      await updateRecord('users', target.uid, { status });
      await logAuditEvent({
        actorId: user.uid,
        actorName: user.displayName,
        actorRole: user.role,
        action: 'SET_ACCOUNT_STATUS',
        targetCollection: 'users',
        targetId: target.uid,
        details: `Set ${target.email} status to ${status}`,
      });
      notify(`${target.displayName} status set to ${status}.`, 'success');
    } catch (err: unknown) {
      notify(err instanceof Error ? err.message : 'Status update failed.', 'error');
    }
  };

  const handleSchoolChange = async (target: UserProfile, schoolId: string) => {
    if (!schoolId) {
      try {
        await updateRecord('users', target.uid, {
          schoolId: '',
          schoolName: '',
          policyMatchedSchoolId: '',
          autoDetectedSchoolName: '',
        });
        await logAuditEvent({
          actorId: user.uid,
          actorName: user.displayName,
          actorRole: user.role,
          action: 'UNLINK_PARTNER_SCHOOL',
          targetCollection: 'users',
          targetId: target.uid,
          details: `Cleared partner school affiliation for ${target.email}`,
        });
        notify(`Cleared Partner School affiliation for ${target.displayName}.`, 'info');
      } catch (err: unknown) {
        notify(err instanceof Error ? err.message : 'Unable to clear partner school.', 'error');
      }
      return;
    }
    const chosen = schools.find((s) => s.id === schoolId);
    if (!chosen) return;
    try {
      await updateRecord('users', target.uid, {
        schoolId: chosen.id,
        schoolName: chosen.name,
      });
      await logAuditEvent({
        actorId: user.uid,
        actorName: user.displayName,
        actorRole: user.role,
        action: 'ASSIGN_PARTNER_SCHOOL',
        targetCollection: 'users',
        targetId: target.uid,
        details: `Assigned ${target.email} to ${chosen.name} (${chosen.code})`,
      });
      notify(`Assigned ${target.displayName} to ${chosen.name}.`, 'success');
    } catch (err: unknown) {
      notify(err instanceof Error ? err.message : 'Partner school assignment failed.', 'error');
    }
  };

  const handleCreateSchool = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!schoolNameInput.trim() || !schoolCodeInput.trim()) return;
    const trimmedLogo = schoolLogoUrlInput.trim();
    if (trimmedLogo && !/^(https?:\/\/|\/|data:image\/).+$/i.test(trimmedLogo)) {
      notify('Logo URL must start with https://, http://, /, or be an uploaded image.', 'error');
      return;
    }
    if (trimmedLogo.length > 24000) {
      notify('Logo URL or embedded image exceeds 24,000 characters. Use a smaller image or HTTPS URL.', 'error');
      return;
    }
    setSavingSchool(true);
    try {
      const code = schoolCodeInput.trim().toUpperCase().replace(/[^A-Z0-9_-]/g, '');
      const cleanDomain = schoolDomainInput.trim().toLowerCase() || 'edupulse.edu';
      const newSchoolData: Omit<School, 'id'> = {
        name: schoolNameInput.trim(),
        code,
        city: schoolCityInput.trim() || 'Kigali',
        country: schoolCountryInput.trim() || 'Global',
        domain: cleanDomain,
        verifiedDomains: [cleanDomain],
        ...(trimmedLogo ? { logoUrl: trimmedLogo } : {}),
        status: 'ACTIVE',
        policyMode: schoolPolicyModeInput,
        visibilityMode: schoolVisibilityInput,
        verificationMethod: schoolVerificationInput,
        privacyFramework: schoolPrivacyFramework.trim() || 'GLOBAL_STANDARD',
        guardianConsentRequired: schoolGuardianConsent,
        minimumAgeYears: 13,
        allowExternalMessaging: schoolAllowExtMsg,
        allowCrossSchoolSharing: schoolAllowCrossShare,
        defaultRoleOnJoin: 'STUDENT',
        policyAgreementSummary:
          schoolPolicySummary.trim() ||
          `All members of ${schoolNameInput.trim()} agree to zero-trust campus privacy (${schoolPrivacyFramework}), verified identity access, and institutional AI academic integrity.`,
        policyVersion: '2026.1',
        alwaysActiveOnSignIn: true,
        allowWorkspaceSync: true,
        allowRestrictedScopes: schoolPolicyModeInput !== 'RESTRICTED_EXTERNAL_COMMS',
        allowAiStudio: true,
        microsoftEnabled: schoolMsEnabled,
        microsoftTenantId: schoolMsTenantId.trim(),
        microsoftMultiTenant: !schoolMsTenantId.trim(),
        microsoftAllowedDomains: [cleanDomain],
        ...(schoolAccentHex.trim() ? { brandAccentColor: schoolAccentHex.trim() } : {}),
        createdBy: user.uid,
      };
      const schoolId = await createRecord('schools', newSchoolData);
      void syncCampusDirectoryToServer([...schools, { id: schoolId, ...newSchoolData }]);

      if (
        schoolVisibilityInput === 'UNLISTED_INVITE_ONLY' ||
        schoolVerificationInput !== 'DOMAIN_SSO'
      ) {
        const rand = Math.random().toString(36).slice(2, 6).toUpperCase();
        const generatedJoinCode = `${code.slice(0, 6)}-${rand}`;
        await upsertSchoolJoinCode(
          user,
          { id: schoolId, ...newSchoolData },
          {
            customCode: generatedJoinCode,
            defaultRoleOnJoin: 'STUDENT',
            active: true,
          }
        );
        setIssuedCodeBanner({ schoolName: schoolNameInput.trim(), code: generatedJoinCode });
      }

      await logAuditEvent({
        actorId: user.uid,
        actorName: user.displayName,
        actorRole: user.role,
        action: 'REGISTER_PARTNER_SCHOOL',
        targetCollection: 'schools',
        targetId: schoolId,
        details: `Registered ${schoolNameInput.trim()} (${code})`,
      });
      setSchoolNameInput('');
      setSchoolCodeInput('');
      setSchoolCityInput('');
      setSchoolDomainInput('');
      setSchoolPolicySummary('');
      setSchoolLogoUrlInput('');
      setSchoolMsTenantId('');
      setSchoolAccentHex('');
      notify(`Registered school "${schoolNameInput.trim()}"!`, 'success');
    } catch (err: unknown) {
      notify(err instanceof Error ? err.message : 'Unable to register partner school.', 'error');
    } finally {
      setSavingSchool(false);
    }
  };

  const handleSaveAiPrivilege = async (e: React.FormEvent) => {
    e.preventDefault();
    const emailClean = privEmail.trim().toLowerCase();
    if (!emailClean.includes('@')) {
      notify('Enter a valid user email address.', 'error');
      return;
    }
    setSavingPrivilege(true);
    try {
      await upsertAIPrivilege(user, {
        email: emailClean,
        priorityTier: privTier,
        thinkingTier: privThinking,
        maxRequestsPerMinute: Math.max(1, Math.min(60, Number(privRpm) || 12)),
        allowTutor: privTutor,
        allowDiagramSvg: privDiagram,
        allowTeacherAssistant: privTeacherAst,
        allowQuizBuilder: privQuiz,
        allowDocExport: privDocExport,
        notes: privNotes.trim(),
      });
      setPrivEmail('');
      setPrivNotes('');
      notify(`Saved AI privilege profile for ${emailClean} (${privTier}).`, 'success');
    } catch (err: unknown) {
      notify(err instanceof Error ? err.message : 'Unable to save AI privilege rule.', 'error');
    } finally {
      setSavingPrivilege(false);
    }
  };

  const handleUploadNewSchoolLogo = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    e.target.value = '';
    if (!file) return;
    setUploadingCreateLogo(true);
    try {
      const dataUrl = await compressLogoFileToDataUrl(file);
      setSchoolLogoUrlInput(dataUrl);
      notify('School logo prepared and ready to save.', 'success');
    } catch (err: unknown) {
      notify(err instanceof Error ? err.message : 'Unable to process logo file.', 'error');
    } finally {
      setUploadingCreateLogo(false);
    }
  };

  const handleSaveSchoolLogo = async (sch: School, nextLogoRaw: string) => {
    const trimmed = nextLogoRaw.trim();
    if (trimmed && !/^(https?:\/\/|\/|data:image\/).+$/i.test(trimmed)) {
      notify('Logo URL must start with https://, http://, /, or be an uploaded image.', 'error');
      return;
    }
    if (trimmed.length > 24000) {
      notify('Logo exceeds 24,000 characters. Use an HTTPS URL or smaller image.', 'error');
      return;
    }
    setSavingLogoSchoolId(sch.id);
    try {
      await updateRecord('schools', sch.id, { logoUrl: trimmed });
      await logAuditEvent({
        actorId: user.uid,
        actorName: user.displayName,
        actorRole: user.role,
        action: 'UPDATE_SCHOOL_LOGO',
        targetCollection: 'schools',
        targetId: sch.id,
        details: trimmed
          ? `Updated custom partner logo for ${sch.name}`
          : `Reset partner logo for ${sch.name} to platform default`,
      });
      setEditingLogoSchoolId(null);
      setEditLogoDraft('');
      notify(
        trimmed ? `Updated logo for ${sch.name}.` : `Reset logo for ${sch.name}.`,
        'success'
      );
    } catch (err: unknown) {
      notify(err instanceof Error ? err.message : 'Unable to update school logo.', 'error');
    } finally {
      setSavingLogoSchoolId(null);
    }
  };

  const counselorIds = useMemo(
    () => new Set(counselors.map((c) => c.uid)),
    [counselors]
  );

  const handleGrantCounselor = async (target: UserProfile) => {
    try {
      await setDoc(doc(db, 'counselors', target.uid), {
        uid: target.uid,
        email: target.email,
        displayName: target.displayName,
        grantedBy: user.uid,
        createdAt: serverTimestamp(),
      });
      await logAuditEvent({
        actorId: user.uid,
        actorName: user.displayName,
        actorRole: user.role,
        action: 'GRANT_COUNSELOR',
        targetCollection: 'counselors',
        targetId: target.uid,
        details: `Designated ${target.email} as StudentWell Counselor`,
      });
      notify(`Designated ${target.displayName} as verified StudentWell Counselor.`, 'success');
    } catch (err) {
      try {
        handleFirestoreError(err, OperationType.WRITE, `counselors/${target.uid}`);
      } catch {
        notify(err instanceof Error ? err.message : 'Unable to grant counselor access.', 'error');
      }
    }
  };

  const handleRevokeCounselor = (target: UserProfile) => {
    askConfirm({
      title: 'Revoke StudentWell Counselor Access',
      description: `Remove verified StudentWell Counselor designation for ${target.displayName} (${target.email})? They will no longer be able to view confidential student triage requests.`,
      confirmLabel: 'Revoke Counselor',
      variant: 'danger',
      onConfirm: async () => {
        try {
          await deleteDoc(doc(db, 'counselors', target.uid));
          await logAuditEvent({
            actorId: user.uid,
            actorName: user.displayName,
            actorRole: user.role,
            action: 'REVOKE_COUNSELOR',
            targetCollection: 'counselors',
            targetId: target.uid,
            details: `Revoked StudentWell Counselor designation for ${target.email}`,
          });
          notify(`Revoked counselor access for ${target.displayName}.`, 'info');
        } catch (err) {
          try {
            handleFirestoreError(err, OperationType.DELETE, `counselors/${target.uid}`);
          } catch {
            notify(err instanceof Error ? err.message : 'Unable to revoke counselor access.', 'error');
          }
        }
      },
    });
  };

  const enrollableStudents = useMemo(
    () =>
      allUsers.filter(
        (u) =>
          u.role === 'STUDENT' &&
          (!parentSchoolId || !u.schoolId || u.schoolId === parentSchoolId)
      ),
    [allUsers, parentSchoolId]
  );

  const handleSaveParentEnrollment = async (e: React.FormEvent) => {
    e.preventDefault();
    const cleanEmail = parentEmail.trim().toLowerCase();
    if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(cleanEmail)) {
      notify('Enter a valid parent email address.', 'error');
      return;
    }
    setSavingParent(true);
    try {
      const targetSchool =
        schools.find((s) => s.id === parentSchoolId) ||
        schools.find((s) => s.id === user.schoolId) ||
        schools[0] ||
        (await ensureDefaultPartnerSchool(user));
      const linkedStudents = allUsers
        .filter((u) => parentLinkedIds.includes(u.uid))
        .map((u) => ({
          studentId: u.uid,
          studentName: u.displayName || u.email,
          gradeLevel: u.gradeLevel,
          studentNumber: u.studentNumber,
        }));
      const matchedExistingUser = allUsers.find(
        (u) =>
          u.email.trim().toLowerCase() === cleanEmail &&
          u.role !== 'ADMINISTRATOR' &&
          u.role !== 'MANAGER'
      );
      await upsertParentEnrollment(user, {
        parentEmail: cleanEmail,
        parentDisplayName,
        schoolId: targetSchool.id,
        schoolName: targetSchool.name,
        linkedStudents,
        targetUid: matchedExistingUser?.uid,
      });
      notify(
        linkedStudents.length > 0
          ? `Saved parent account ${cleanEmail} with ${linkedStudents.length} linked student(s).`
          : `Enrolled ${cleanEmail} as an active Parent account. You can link students anytime later.`,
        'success'
      );
      setParentEmail('');
      setParentDisplayName('');
      setParentLinkedIds([]);
      setEditingParentEmail(null);
    } catch (err: unknown) {
      notify(err instanceof Error ? err.message : 'Unable to save parent enrollment.', 'error');
    } finally {
      setSavingParent(false);
    }
  };

  const handleSeedStarterData = async () => {
    setSeeding(true);
    try {
      await seedInitialCampusData(user);
      await logAuditEvent({
        actorId: user.uid,
        actorName: user.displayName,
        actorRole: user.role,
        action: 'SEED_STARTER_CAMPUS',
        targetCollection: 'academicYears',
        details: 'Initialized 2026 Academic Year, Term 3, subjects, classes, library books, lab equipment, clubs, and welcome notice',
      });
      notify('Seeded starter EduPulse Inter-School data cleanly!', 'success');
    } catch (err: unknown) {
      notify(err instanceof Error ? err.message : 'Seeding failed.', 'error');
    } finally {
      setSeeding(false);
    }
  };

  const handleSaveGovernanceThreshold = async () => {
    try {
      await upsertGovernanceSettings(user, { attendanceThresholdPct: Number(thresholdPct) || 85 });
      await logAuditEvent({
        actorId: user.uid,
        actorName: user.displayName,
        actorRole: user.role,
        action: 'UPDATE_ATTENDANCE_THRESHOLD',
        targetCollection: 'systemSettings',
        targetId: 'governance',
        details: `Set minimum attendance alert threshold to ${thresholdPct}%`,
      });
      notify(`Saved campus attendance alert threshold (${thresholdPct}%).`, 'success');
    } catch (err) {
      try {
        handleFirestoreError(err, OperationType.WRITE, 'systemSettings/governance');
      } catch {
        notify(err instanceof Error ? err.message : 'Unable to save governance threshold.', 'error');
      }
    }
  };

  const handleRunPolicyAudit = async () => {
    if (user.status !== 'ACTIVE' || user.role !== 'MANAGER') {
      notify('AI Policy Compliance Auditor requires an ACTIVE Manager Portal account.', 'error');
      return;
    }
    setPolicyAuditBusy(true);
    setPolicyAuditWritingText('');
    try {
      const schoolsSummary = schools.map((s) => ({
        name: s.name,
        code: s.code,
        country: s.country || '',
        visibilityMode: s.visibilityMode || 'PUBLIC_PARTNER',
        verificationMethod: s.verificationMethod || 'DOMAIN_AND_JOIN_CODE',
        privacyFramework: s.privacyFramework || 'GLOBAL_STANDARD',
        guardianConsentRequired: Boolean(s.guardianConsentRequired),
        allowExternalMessaging: s.allowExternalMessaging ?? true,
        allowAiStudio: s.allowAiStudio ?? true,
        verifiedDomains: s.verifiedDomains || (s.domain ? [s.domain] : []),
      }));
      const governanceSummary = {
        totalSchools: schools.length,
        totalUsers: allUsers.length,
        pendingRequests: connectionRequests.filter((r) => r.status === 'PENDING').length,
        attendanceThresholdPct: thresholdPct,
      };
      const data = await callServerAIStreamWithResult<{ audit: NonNullable<typeof policyAuditResult> }>(
        '/api/ai/policy-audit',
        {
          schoolsSummary,
          governanceSummary,
          privilegeCount: aiPrivileges.length,
        },
        {
          taskLabel: 'Writing compliance audit...',
          onWriting: (acc) => setPolicyAuditWritingText(acc),
        }
      );
      setPolicyAuditResult(data.audit);
      notify(`Policy Compliance Audit completed (${data.audit?.overallPosture || 'Reviewed'}).`, 'success');
    } catch (err: unknown) {
      notify(err instanceof Error ? err.message : 'Unable to complete AI policy audit.', 'error');
    } finally {
      setPolicyAuditBusy(false);
    }
  };

  const handleGenerateInsights = async () => {
    if (user.status !== 'ACTIVE' || (user.role !== 'ADMINISTRATOR' && user.role !== 'MANAGER')) {
      notify('Operational Insights requires an ACTIVE Administrator or Manager account.', 'error');
      return;
    }
    setAiBusy(true);
    setAiWritingText('');
    try {
      const presentCount = attendanceRecords.filter((r) => r.status === 'PRESENT' || r.status === 'LATE').length;
      const metricsSummary = {
        totalUsers: allUsers.length,
        students: allUsers.filter((u) => u.role === 'STUDENT').length,
        teachers: allUsers.filter((u) => u.role === 'TEACHER').length,
        classes: classes.length,
        assignments: assignments.length,
        submissions: submissions.length,
        attendanceTotal: attendanceRecords.length,
        attendanceRatePct: attendanceRecords.length ? Math.round((presentCount / attendanceRecords.length) * 100) : 100,
        libraryCatalogSize: books.length,
        innovationProjects: projects.length,
      };
      const res = await callServerAIStreamWithResult<{ insights: string }>(
        '/api/ai/admin-insights',
        {
          metricsSummary,
          question: aiQuestion,
        },
        {
          taskLabel: 'Writing operational insights...',
          onWriting: (acc) => setAiWritingText(acc),
        }
      );
      setAiInsights(res.insights || '');
      notify('Operational insights generated from live school metrics.', 'success');
    } catch (err: unknown) {
      notify(err instanceof Error ? err.message : 'Unable to generate insights.', 'error');
    } finally {
      setAiBusy(false);
    }
  };

  if (user.role !== 'ADMINISTRATOR' && user.role !== 'MANAGER') {
    return (
      <div className="rounded-2xl border border-rose-200 bg-rose-50 p-6 text-xs text-rose-800 dark:border-rose-900/50 dark:bg-rose-950/30 dark:text-rose-200">
        <Lock className="mb-2 h-5 w-5" />
        Administrator or Manager clearance required to view governance controls.
      </div>
    );
  }

  if ((section === 'users' || section === 'audit') && user.role !== 'MANAGER') {
    return (
      <div className="rounded-2xl border border-indigo-200 bg-indigo-50 p-6 text-xs text-indigo-900 dark:border-indigo-900/50 dark:bg-indigo-950/30 dark:text-indigo-200">
        <Lock className="mb-2 h-5 w-5" />
        <div className="font-display text-sm font-bold">Manager Portal Clearance Required</div>
        <p className="mt-1">
          Global user directory management, partner school administration, and network audit governance are reserved exclusively for Primary Administrators and Trusted IT Managers in the Manager Portal. School Administrators manage academic operations within their locked campus domain.
        </p>
      </div>
    );
  }

  return (
    <div className="space-y-6">
      {section === 'users' && (
        <>
          <TabHeroBanner
            scene="governance"
            eyebrow="Institutional Directory & Roles"
            title="Inter-School User, School & Role Governance"
            subtitle="Register partner schools, assign school affiliations and roles (Student / Teacher / Administrator), designate StudentWell Counselors, or suspend accounts"
            actions={
              <span className="font-mono text-xs text-slate-500 dark:text-slate-400">
                {schools.length} schools · {allUsers.length} verified accounts
              </span>
            }
          />

          {/* Clean Admin Campus Status ("Campus Belonging To") + Factory Reset Controls */}
          <div className="grid items-stretch gap-5 lg:grid-cols-2">
            <div className="flex h-full flex-col justify-between rounded-2xl border border-slate-200 bg-white p-5 text-xs dark:border-slate-800 dark:bg-slate-900">
              <div>
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <div className="flex min-w-0 items-center gap-2">
                    <Building2 className={`h-4 w-4 shrink-0 ${palette.primaryText}`} />
                    <h3 className="font-display text-sm font-bold text-slate-900 dark:text-white">
                      Admin Partner School Affiliation (Campus Belonging To)
                    </h3>
                  </div>
                  <span
                    className={`shrink-0 whitespace-nowrap rounded-md px-2 py-0.5 font-mono text-[10px] font-bold ${
                      user.schoolId || user.schoolName || user.policyMatchedSchoolId
                        ? 'bg-amber-500/15 text-amber-700 dark:text-amber-300'
                        : 'bg-emerald-500/15 text-emerald-700 dark:text-emerald-300'
                    }`}
                  >
                    {user.schoolId || user.schoolName || user.policyMatchedSchoolId ? 'CAMPUS LINKED' : 'CLEAN ADMIN'}
                  </span>
                </div>
                <p className="mt-1.5 text-slate-600 dark:text-slate-300">
                  Signed in as <span className="font-mono font-semibold">{user.email}</span> · Current campus:{' '}
                  <strong className="text-slate-900 dark:text-white">
                    {user.schoolName || user.autoDetectedSchoolName || 'No Partner School Assigned · Clean Platform Admin'}
                  </strong>
                </p>
              </div>
              <div className="mt-4 flex flex-wrap items-center justify-between gap-2 border-t border-slate-100 pt-3 dark:border-slate-800">
                <span className="text-[11px] text-slate-500 dark:text-slate-400">
                  Platform Admin operates independently without belonging to any partner school.
                </span>
                {Boolean(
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
                        notify('Cleared Partner School affiliation from your Admin account.', 'success');
                      } catch (err: unknown) {
                        notify(err instanceof Error ? err.message : 'Unable to clear campus affiliation.', 'error');
                      } finally {
                        setUnlinkingCampus(false);
                      }
                    }}
                    className="inline-flex items-center gap-1.5 whitespace-nowrap shrink-0 rounded-xl border border-rose-200 bg-rose-50 px-3 py-1.5 font-semibold text-rose-700 hover:bg-rose-100 disabled:opacity-50 dark:border-rose-900/50 dark:bg-rose-950/30 dark:text-rose-300"
                  >
                    <XCircle className="h-3.5 w-3.5" />
                    <span>{unlinkingCampus ? 'Unlinking...' : 'Unlink Partner School'}</span>
                  </button>
                )}
              </div>
            </div>

            {/* Factory Reset — 4-Step Guided Security Verification */}
            <div className="flex h-full flex-col justify-between rounded-2xl border border-rose-300 bg-rose-50/40 p-5 text-xs dark:border-rose-900/60 dark:bg-rose-950/20">
              <div>
                <div className="flex items-center gap-2 text-rose-700 dark:text-rose-300">
                  <Trash2 className="h-4 w-4 shrink-0" />
                  <h3 className="font-display text-sm font-bold">
                    Factory Reset — Wipe All Users, Admin History, Campuses &amp; Caches
                  </h3>
                </div>
                <p className="mt-1.5 leading-relaxed text-slate-600 dark:text-slate-300">
                  Protected wipe: verifies your custom Governance Reset Password, asks for explicit confirmation, sends a 6-digit verification code to <span className="font-mono font-semibold">{user.email}</span> (with backup reveal), and requires typing <span className="font-mono font-semibold">DELETE ALL DATA</span> before wiping all users, partner schools, admin history, and caches while preserving bare-minimum Administrator access.
                </p>
                <p className="mt-2 font-mono text-[11px] text-slate-600 dark:text-slate-300">
                  Reset Password:{' '}
                  {resetPasswordConfigured === null
                    ? 'Checking...'
                    : resetPasswordConfigured
                      ? 'Configured'
                      : 'Not set yet (created during Step 1)'}
                </p>
              </div>
              <div className="mt-3 space-y-2.5">
                <div className="flex flex-wrap items-center justify-end gap-2">
                  <button
                    type="button"
                    disabled={resetBusy}
                    onClick={() => setResetSecurityModalMode('manage_password')}
                    className="inline-flex items-center gap-1.5 whitespace-nowrap shrink-0 rounded-xl border border-slate-200 bg-white px-3.5 py-2.5 font-semibold text-slate-700 hover:bg-slate-50 disabled:opacity-45 dark:border-slate-700 dark:bg-slate-900 dark:text-slate-200 dark:hover:bg-slate-800"
                  >
                    <KeyRound className="h-3.5 w-3.5" />
                    <span>{resetPasswordConfigured ? 'Update Reset Password' : 'Set Reset Password'}</span>
                  </button>
                  <button
                    type="button"
                    disabled={resetBusy}
                    onClick={() => setResetSecurityModalMode('reset_flow')}
                    className="inline-flex w-full items-center justify-center gap-2 whitespace-nowrap rounded-xl bg-rose-600 px-4 py-2.5 font-semibold text-white hover:bg-rose-700 disabled:opacity-45 sm:w-auto"
                  >
                    <Lock className="h-3.5 w-3.5" />
                    <span>Start Factory Reset Security Check</span>
                  </button>
                </div>
                {(resetBusy || resetProgress) && (
                  <div className="rounded-lg border border-rose-200/80 bg-white/90 px-3 py-1.5 font-mono text-[11px] text-rose-800 dark:border-rose-900/50 dark:bg-slate-950/70 dark:text-rose-200">
                    {resetProgress}
                  </div>
                )}
                {resetSummary && !resetBusy && (
                  <div className="space-y-2">
                    <div
                      className={`rounded-lg border px-3 py-2 font-mono text-[11px] ${
                        resetSummary.failedCollections.length > 0
                          ? 'border-amber-300 bg-amber-50 text-amber-900 dark:border-amber-800 dark:bg-amber-950/40 dark:text-amber-200'
                          : 'border-emerald-200 bg-emerald-50 text-emerald-800 dark:border-emerald-900/50 dark:bg-emerald-950/30 dark:text-emerald-200'
                      }`}
                    >
                      Deleted {resetSummary.deletedDocs} records across app collections while keeping bare-minimum Admin login only.
                      {resetSummary.failedCollections.length > 0 && (
                        <div className="mt-1.5 flex flex-wrap items-center justify-between gap-2">
                          <span>
                            Remaining collections ({resetSummary.failedCollections.length}):{' '}
                            {resetSummary.failedCollections.join(', ')}
                          </span>
                          <button
                            type="button"
                            onClick={async () => {
                              setResetBusy(true);
                              setResetProgress('Retrying remaining collections...');
                              try {
                                const retryRes = await retryFailedFactoryResetCollections(
                                  user,
                                  resetSummary.failedCollections,
                                  (msg) => setResetProgress(msg)
                                );
                                setResetSummary((prev) => ({
                                  deletedDocs: (prev?.deletedDocs || 0) + retryRes.deletedDocuments,
                                  failedCollections: retryRes.failedCollections,
                                }));
                                if (retryRes.failedCollections.length === 0) {
                                  setResetProgress('Finalizing Firestore cache purge & refreshing workspace...');
                                  notify(
                                    `Finished all remaining items (${retryRes.deletedDocuments} deleted).`,
                                    'success'
                                  );
                                  await new Promise((r) => setTimeout(r, 450));
                                  await finalizeFactoryResetReload();
                                } else {
                                  notify(
                                    `${retryRes.failedCollections.length} collection(s) still blocked by network or rules.`,
                                    'info'
                                  );
                                }
                              } catch (err: unknown) {
                                notify(err instanceof Error ? err.message : 'Retry failed.', 'error');
                              } finally {
                                setResetBusy(false);
                              }
                            }}
                            className="inline-flex items-center gap-1 whitespace-nowrap rounded-lg bg-amber-600 px-2.5 py-1 text-[11px] font-sans font-semibold text-white hover:bg-amber-700"
                          >
                            Retry Remaining Items
                          </button>
                        </div>
                      )}
                    </div>
                  </div>
                )}
              </div>
            </div>
          </div>

          {/* Role Upgrade Approval Queue (routed to johnumwan@gmail.com) */}
          <div className="rounded-2xl border border-indigo-200/90 bg-white p-5 dark:border-indigo-900/50 dark:bg-slate-900">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <div>
                <div className="flex items-center gap-2">
                  <UserCog className={`h-4 w-4 ${palette.primaryText}`} />
                  <h3 className="font-display text-base font-bold text-slate-900 dark:text-white">
                    Open Sign-In Role Upgrade Queue ({roleUpgradeRequests.length})
                  </h3>
                </div>
                <p className="mt-0.5 text-xs text-slate-500 dark:text-slate-400">
                  Signed-in guests start in the Guest (Student) portal and submit role requests to{' '}
                  <span className="font-mono font-semibold text-slate-800 dark:text-slate-200">
                    {PRIMARY_ROLE_APPROVER_EMAIL}
                  </span>
                  .
                </p>
              </div>
              <span className="font-mono text-xs font-semibold text-amber-600 tabular-nums dark:text-amber-400">
                {roleUpgradeRequests.filter((r) => r.status === 'PENDING').length} pending approval
              </span>
            </div>

            <div className="mt-3 space-y-2.5">
              {roleUpgradeRequests.map((req) => (
                <div
                  key={req.id}
                  className="flex flex-wrap items-center justify-between gap-3 rounded-xl border border-slate-200/80 p-3.5 text-xs dark:border-slate-800"
                >
                  <div className="min-w-0 flex-1 space-y-1">
                    <div className="flex flex-wrap items-center gap-1.5 font-semibold text-slate-900 dark:text-white">
                      <span>{req.requesterName}</span>
                      <span className="font-mono text-[11px] text-slate-500">({req.requesterEmail})</span>
                      <span>·</span>
                      <span className="font-mono text-indigo-700 dark:text-indigo-300">
                        {req.currentRole} &rarr; {req.requestedRole}
                      </span>
                      <span>·</span>
                      <span
                        className={`font-mono text-[11px] font-bold ${
                          req.status === 'APPROVED'
                            ? 'text-emerald-600 dark:text-emerald-400'
                            : req.status === 'DECLINED'
                            ? 'text-rose-600 dark:text-rose-400'
                            : 'text-amber-600 dark:text-amber-400'
                        }`}
                      >
                        {req.status}
                      </span>
                    </div>
                    <p className="text-[11px] text-slate-600 dark:text-slate-300">{req.rationale}</p>
                    {req.reviewNotes && (
                      <p className="text-[11px] text-slate-500 dark:text-slate-400">
                        Decision note: {req.reviewNotes}
                      </p>
                    )}
                  </div>

                  {req.status === 'PENDING' && (
                    <div className="flex flex-wrap items-center gap-2 shrink-0">
                      <input
                        type="text"
                        value={roleReqNotesMap[req.id] || ''}
                        onChange={(e) =>
                          setRoleReqNotesMap((prev) => ({ ...prev, [req.id]: e.target.value }))
                        }
                        placeholder="Optional approval note..."
                        className="w-44 rounded-lg border border-slate-200 bg-white px-2.5 py-1.5 text-[11px] dark:border-slate-700 dark:bg-slate-950"
                      />
                      <button
                        type="button"
                        disabled={roleReqBusyId === req.id}
                        onClick={async () => {
                          setRoleReqBusyId(req.id);
                          try {
                            await reviewRoleUpgradeRequest(user, req, {
                              decision: 'APPROVED',
                              reviewNotes: roleReqNotesMap[req.id],
                              schools,
                            });
                            notify(`Approved ${req.requesterName} as ${req.requestedRole}.`, 'success');
                          } catch (err: unknown) {
                            notify(err instanceof Error ? err.message : 'Approval failed.', 'error');
                          } finally {
                            setRoleReqBusyId(null);
                          }
                        }}
                        className="inline-flex items-center gap-1 whitespace-nowrap shrink-0 rounded-lg bg-emerald-600 px-3 py-1.5 text-[11px] font-semibold text-white hover:bg-emerald-700 disabled:opacity-50"
                      >
                        <CheckCircle2 className="h-3.5 w-3.5" />
                        <span>Approve</span>
                      </button>
                      <button
                        type="button"
                        disabled={roleReqBusyId === req.id}
                        onClick={async () => {
                          setRoleReqBusyId(req.id);
                          try {
                            await reviewRoleUpgradeRequest(user, req, {
                              decision: 'DECLINED',
                              reviewNotes: roleReqNotesMap[req.id],
                              schools,
                            });
                            notify(`Declined ${req.requesterName} role request.`, 'info');
                          } catch (err: unknown) {
                            notify(err instanceof Error ? err.message : 'Decline failed.', 'error');
                          } finally {
                            setRoleReqBusyId(null);
                          }
                        }}
                        className="inline-flex items-center gap-1 whitespace-nowrap shrink-0 rounded-lg border border-rose-200 px-2.5 py-1.5 text-[11px] font-semibold text-rose-700 hover:bg-rose-50 disabled:opacity-50 dark:border-rose-900/50 dark:text-rose-300"
                      >
                        <XCircle className="h-3.5 w-3.5" />
                        <span>Decline</span>
                      </button>
                    </div>
                  )}
                </div>
              ))}
              {roleUpgradeRequests.length === 0 && (
                <p className="py-3 text-center text-xs text-slate-400">
                  No role upgrade requests pending. Anyone signed in as Guest (Student) can submit a request to{' '}
                  <span className="font-mono">{PRIMARY_ROLE_APPROVER_EMAIL}</span>.
                </p>
              )}
            </div>
          </div>

          {/* Admin AI Policy Compliance & Risk Auditor */}
          <div className="rounded-2xl border border-slate-200 bg-white p-5 dark:border-slate-800 dark:bg-slate-900">
            <div className="flex flex-wrap items-center justify-between gap-3">
              <div>
                <div className="flex items-center gap-2">
                  <Shield className={`h-4 w-4 ${palette.primaryText}`} />
                  <h3 className="font-display text-base font-bold text-slate-900 dark:text-white">
                    AI Policy Compliance &amp; Risk Auditor
                  </h3>
                </div>
                <p className="mt-0.5 text-xs text-slate-500">
                  Audits partner school privacy frameworks (FERPA, GDPR, Rwanda DPL), guardian consent flags, external messaging exposure, and SSO allowlists via Gemini.
                </p>
              </div>
              <button
                type="button"
                disabled={policyAuditBusy}
                onClick={handleRunPolicyAudit}
                className={`inline-flex whitespace-nowrap shrink-0 items-center gap-1.5 rounded-xl px-4 py-2 text-xs font-semibold text-white disabled:opacity-50 ${palette.primaryBg}`}
              >
                <Sparkles className="h-3.5 w-3.5" />
                <span>{policyAuditBusy ? 'Writing...' : 'Run AI Compliance Audit'}</span>
              </button>
            </div>

            <AiWritingStatus
              active={policyAuditBusy}
              writingText={policyAuditWritingText}
              label="Writing compliance audit..."
              compact
            />

            {policyAuditResult && (
              <div className="mt-4 space-y-3 rounded-xl border border-slate-200 bg-slate-50 p-4 text-xs dark:border-slate-800 dark:bg-slate-950">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <div className="flex items-center gap-2">
                    <span className="font-bold text-slate-900 dark:text-white">Posture:</span>
                    <span
                      className={`rounded-md px-2 py-0.5 font-mono text-[11px] font-bold ${
                        policyAuditResult.overallPosture === 'STRONG'
                          ? 'bg-emerald-500/15 text-emerald-700 dark:text-emerald-300'
                          : policyAuditResult.overallPosture === 'ATTENTION_NEEDED'
                          ? 'bg-amber-500/15 text-amber-700 dark:text-amber-300'
                          : 'bg-rose-500/15 text-rose-700 dark:text-rose-300'
                      }`}
                    >
                      {policyAuditResult.overallPosture}
                    </span>
                  </div>
                  <span className="font-mono font-bold tabular-nums text-slate-900 dark:text-white">
                    Readiness Score: {policyAuditResult.scorePct}%
                  </span>
                </div>
                <div className="rounded-xl border border-slate-200/80 bg-white p-3.5 dark:border-slate-800 dark:bg-slate-900">
                  <FormattedAiResponse text={policyAuditResult.executiveSummary} compact />
                </div>
                {policyAuditResult.findings && policyAuditResult.findings.length > 0 && (
                  <div className="grid gap-2.5 sm:grid-cols-2">
                    {policyAuditResult.findings.map((f, idx) => (
                      <div
                        key={`${f.schoolName}-${idx}`}
                        className="rounded-xl border border-slate-200 bg-white p-3.5 dark:border-slate-800 dark:bg-slate-900"
                      >
                        <div className="flex items-center justify-between gap-2">
                          <span className="font-semibold text-slate-900 dark:text-white">{cleanAiPlainText(f.schoolName)}</span>
                          <span
                            className={`font-mono text-[10px] font-bold ${
                              f.severity === 'HIGH'
                                ? 'text-rose-600 dark:text-rose-400'
                                : f.severity === 'MEDIUM'
                                ? 'text-amber-600 dark:text-amber-400'
                                : 'text-emerald-600 dark:text-emerald-400'
                            }`}
                          >
                            {f.severity}
                          </span>
                        </div>
                        <p className="mt-1.5 text-[11px] leading-relaxed text-slate-600 dark:text-slate-300">{cleanAiPlainText(f.issue)}</p>
                        <p className="mt-1.5 rounded-lg bg-blue-50/70 px-2.5 py-1.5 text-[11px] font-medium text-blue-800 dark:bg-blue-950/40 dark:text-blue-300">
                          Fix: {cleanAiPlainText(f.recommendation)}
                        </p>
                      </div>
                    ))}
                  </div>
                )}
              </div>
            )}
          </div>

          <div className="grid gap-6 lg:grid-cols-12">
            <form
              onSubmit={handleCreateSchool}
              className="space-y-3 rounded-2xl border border-slate-200 bg-white p-5 text-xs lg:col-span-5 dark:border-slate-800 dark:bg-slate-900"
            >
              <div className="flex items-center gap-2">
                <Building2 className={`h-4 w-4 ${palette.primaryText}`} />
                <h3 className="font-display text-base font-bold text-slate-900 dark:text-white">
                  Register Partner School
                </h3>
              </div>
              <div className="grid gap-2.5 sm:grid-cols-2">
                <input
                  required
                  value={schoolNameInput}
                  onChange={(e) => setSchoolNameInput(e.target.value)}
                  placeholder="School Name (e.g. Kigali STEM Academy)"
                  className="sm:col-span-2 rounded-xl border border-slate-200 px-3 py-2 dark:border-slate-700 dark:bg-slate-950"
                />
                <input
                  required
                  value={schoolCodeInput}
                  onChange={(e) => setSchoolCodeInput(e.target.value)}
                  placeholder="Code (e.g. KSA-RW)"
                  className="rounded-xl border border-slate-200 px-3 py-2 uppercase dark:border-slate-700 dark:bg-slate-950"
                />
                <input
                  value={schoolCityInput}
                  onChange={(e) => setSchoolCityInput(e.target.value)}
                  placeholder="City (e.g. Kigali)"
                  className="rounded-xl border border-slate-200 px-3 py-2 dark:border-slate-700 dark:bg-slate-950"
                />
                <input
                  value={schoolCountryInput}
                  onChange={(e) => setSchoolCountryInput(e.target.value)}
                  placeholder="Country (e.g. Rwanda)"
                  className="rounded-xl border border-slate-200 px-3 py-2 dark:border-slate-700 dark:bg-slate-950"
                />
                <input
                  value={schoolDomainInput}
                  onChange={(e) => setSchoolDomainInput(e.target.value)}
                  placeholder="Official domain (e.g. academy.edu)"
                  className="rounded-xl border border-slate-200 px-3 py-2 dark:border-slate-700 dark:bg-slate-950"
                />
                <select
                  value={schoolVisibilityInput}
                  onChange={(e) => setSchoolVisibilityInput(e.target.value as SchoolVisibilityMode)}
                  className="rounded-xl border border-slate-200 bg-white px-3 py-2 dark:border-slate-700 dark:bg-slate-950"
                >
                  <option value="PUBLIC_PARTNER">Visibility: Public Partner</option>
                  <option value="PRIVATE_PORTAL">Visibility: Private Portal</option>
                  <option value="UNLISTED_INVITE_ONLY">Visibility: Unlisted Invite-Only</option>
                </select>
                <select
                  value={schoolVerificationInput}
                  onChange={(e) => setSchoolVerificationInput(e.target.value as SchoolVerificationMethod)}
                  className="rounded-xl border border-slate-200 bg-white px-3 py-2 dark:border-slate-700 dark:bg-slate-950"
                >
                  <option value="DOMAIN_AND_JOIN_CODE">Verify: Domain SSO + Join Code</option>
                  <option value="DOMAIN_SSO">Verify: Official Domain SSO Only</option>
                  <option value="PRIVATE_JOIN_CODE">Verify: Admin Private Join Code</option>
                </select>
                <select
                  value={schoolPolicyModeInput}
                  onChange={(e) => setSchoolPolicyModeInput(e.target.value as SchoolPolicyMode)}
                  className="sm:col-span-2 rounded-xl border border-slate-200 bg-white px-3 py-2 dark:border-slate-700 dark:bg-slate-950"
                >
                  <option value="ORG_WORKSPACE_TIERED">Policy: Org Workspace Tiered (Recommended)</option>
                  <option value="ALWAYS_ACTIVE_FULL">Policy: Always Active Full Suite</option>
                  <option value="RESTRICTED_EXTERNAL_COMMS">Policy: Restricted External Comms (No Gmail/Chat)</option>
                </select>
                <select
                  value={schoolPrivacyFramework}
                  onChange={(e) => setSchoolPrivacyFramework(e.target.value)}
                  className="sm:col-span-2 rounded-xl border border-slate-200 bg-white px-3 py-2 dark:border-slate-700 dark:bg-slate-950"
                >
                  <option value="RW_DATA_PROTECTION">Privacy: Rwanda Law No 058/2021</option>
                  <option value="GDPR_UK_EU">Privacy: EU / UK GDPR Safeguarding</option>
                  <option value="FERPA_COPPA">Privacy: US FERPA / COPPA Compliance</option>
                  <option value="GLOBAL_STANDARD">Privacy: Global Zero-Trust Standard</option>
                </select>
                <div className="sm:col-span-2 flex flex-wrap gap-3 text-[11px] text-slate-600 dark:text-slate-300">
                  <label className="flex items-center gap-1.5">
                    <input
                      type="checkbox"
                      checked={schoolGuardianConsent}
                      onChange={(e) => setSchoolGuardianConsent(e.target.checked)}
                    />
                    <span>Guardian Consent</span>
                  </label>
                  <label className="flex items-center gap-1.5">
                    <input
                      type="checkbox"
                      checked={schoolAllowExtMsg}
                      onChange={(e) => setSchoolAllowExtMsg(e.target.checked)}
                    />
                    <span>External Messaging</span>
                  </label>
                  <label className="flex items-center gap-1.5">
                    <input
                      type="checkbox"
                      checked={schoolAllowCrossShare}
                      onChange={(e) => setSchoolAllowCrossShare(e.target.checked)}
                    />
                    <span>Cross-School Sharing</span>
                  </label>
                  <label className="flex items-center gap-1.5">
                    <input
                      type="checkbox"
                      checked={schoolMsEnabled}
                      onChange={(e) => setSchoolMsEnabled(e.target.checked)}
                    />
                    <span>Microsoft Sign-In</span>
                  </label>
                </div>
                <input
                  value={schoolMsTenantId}
                  onChange={(e) => setSchoolMsTenantId(e.target.value)}
                  placeholder="Microsoft Entra Tenant ID (optional)"
                  className="rounded-xl border border-slate-200 px-3 py-2 font-mono dark:border-slate-700 dark:bg-slate-950"
                />
                <input
                  value={schoolAccentHex}
                  onChange={(e) => setSchoolAccentHex(e.target.value)}
                  placeholder="Logo Accent Tint #hex (auto if blank)"
                  className="rounded-xl border border-slate-200 px-3 py-2 font-mono dark:border-slate-700 dark:bg-slate-950"
                />
                <textarea
                  rows={2}
                  value={schoolPolicySummary}
                  onChange={(e) => setSchoolPolicySummary(e.target.value)}
                  placeholder="School policy summary shown before joining..."
                  className="sm:col-span-2 rounded-xl border border-slate-200 p-2.5 dark:border-slate-700 dark:bg-slate-950"
                />
                <div className="sm:col-span-2">
                  <PaidFeaturePreviewGate
                    unlocked={canCustomBrand}
                    entitlements={entitlements}
                    featureTitle="Custom School Branding & White-Label Portal"
                    featureDescription="Registering schools and managing users is free forever. Uploading custom institutional crests and white-label header branding is included in the RWF 50,000/mo plan or 1-Month Free Pilot."
                    onRequestUpgrade={onRequestUpgrade}
                    onOpenSubscription={onOpenSubscription}
                  >
                    <div className="space-y-2 bg-slate-50/70 p-3 dark:bg-slate-950/60">
                      <div className="flex items-center justify-between gap-2">
                        <span className="font-semibold text-slate-700 dark:text-slate-300">
                          Partner School Logo (Optional)
                        </span>
                        {schoolLogoUrlInput && (
                          <button
                            type="button"
                            onClick={() => setSchoolLogoUrlInput('')}
                            className="inline-flex items-center gap-1 text-[11px] font-semibold text-rose-600 hover:underline dark:text-rose-400"
                          >
                            <X className="h-3 w-3" />
                            <span>Clear</span>
                          </button>
                        )}
                      </div>
                      <div className="flex flex-wrap items-center gap-2">
                        {schoolLogoUrlInput && (
                          <BrandLogo
                            src={schoolLogoUrlInput}
                            alt="New partner school preview"
                            className="h-9 w-9 shrink-0 rounded-lg border border-slate-200 bg-white p-0.5 object-contain dark:border-slate-700"
                          />
                        )}
                        <input
                          value={schoolLogoUrlInput}
                          onChange={(e) => setSchoolLogoUrlInput(e.target.value)}
                          placeholder="Paste logo URL (https://...) or upload emblem"
                          className="min-w-0 flex-1 rounded-lg border border-slate-200 bg-white px-2.5 py-1.5 dark:border-slate-700 dark:bg-slate-900"
                        />
                        <label className="inline-flex cursor-pointer items-center gap-1 whitespace-nowrap shrink-0 rounded-lg border border-slate-200 bg-white px-2.5 py-1.5 text-[11px] font-semibold text-slate-700 hover:bg-slate-100 dark:border-slate-700 dark:bg-slate-900 dark:text-slate-200 dark:hover:bg-slate-800">
                          <Upload className="h-3 w-3" />
                          <span>{uploadingCreateLogo ? 'Processing...' : 'Upload'}</span>
                          <input
                            type="file"
                            accept="image/*"
                            onChange={handleUploadNewSchoolLogo}
                            className="sr-only"
                          />
                        </label>
                      </div>
                    </div>
                  </PaidFeaturePreviewGate>
                </div>
              </div>
              <button
                type="submit"
                disabled={savingSchool || uploadingCreateLogo}
                className={`inline-flex whitespace-nowrap shrink-0 items-center gap-1.5 rounded-xl px-4 py-2 font-semibold text-white disabled:opacity-50 ${palette.primaryBg}`}
              >
                <Plus className="h-3.5 w-3.5" />
                <span>{savingSchool ? 'Registering...' : 'Add Partner School'}</span>
              </button>
            </form>

            <div className="rounded-2xl border border-slate-200 bg-white p-5 lg:col-span-7 dark:border-slate-800 dark:bg-slate-900">
              <h3 className="font-display text-base font-bold text-slate-900 dark:text-white">
                Partner Schools, Visibility &amp; Private Join Code Registry ({schools.length})
              </h3>
              {issuedCodeBanner && (
                <div className="mt-3 flex flex-wrap items-center justify-between gap-2 rounded-xl border border-emerald-200 bg-emerald-50 p-3 text-xs text-emerald-900 dark:border-emerald-900/50 dark:bg-emerald-950/30 dark:text-emerald-200">
                  <div>
                    <strong>Issued Private Join Code for {issuedCodeBanner.schoolName}:</strong>{' '}
                    <span className="font-mono font-bold">{issuedCodeBanner.code}</span>
                  </div>
                  <div className="flex flex-wrap items-center gap-2">
                    <button
                      type="button"
                      onClick={async () => {
                        const origin = typeof window !== 'undefined' ? window.location.origin : 'https://edupulse.rw';
                        const cardUrl = await generateBrandedQrCardDataUrl({
                          payload: `${origin}/?join=${encodeURIComponent(issuedCodeBanner.code)}`,
                          badgeTitle: issuedCodeBanner.schoolName,
                          subtitle: 'Scan with smartphone camera to join this EduPulse campus',
                          codeLabel: issuedCodeBanner.code,
                          badgeKind: 'CAMPUS_JOIN',
                        });
                        downloadPngDataUrl(cardUrl, `edupulse-join-${issuedCodeBanner.code}.png`);
                        notify(`Downloaded Campus Join QR card for ${issuedCodeBanner.schoolName}.`, 'success');
                      }}
                      className="inline-flex items-center gap-1 rounded-lg bg-[#0E2646] px-2.5 py-1 text-[11px] font-semibold text-white hover:bg-[#163661] cursor-pointer"
                    >
                      <QrCode className="h-3 w-3" />
                      <span>Download QR Card</span>
                    </button>
                    <button
                      type="button"
                      onClick={async () => {
                        await navigator.clipboard.writeText(issuedCodeBanner.code);
                        setCopiedCodeText(true);
                        setTimeout(() => setCopiedCodeText(false), 2000);
                      }}
                      className="inline-flex items-center gap-1 rounded-lg bg-emerald-600 px-2.5 py-1 text-[11px] font-semibold text-white cursor-pointer"
                    >
                      {copiedCodeText ? <Check className="h-3 w-3" /> : <Copy className="h-3 w-3" />}
                      <span>{copiedCodeText ? 'Copied' : 'Copy Code'}</span>
                    </button>
                    <button
                      type="button"
                      onClick={() => setIssuedCodeBanner(null)}
                      className="text-emerald-700 hover:underline dark:text-emerald-300 cursor-pointer"
                    >
                      Dismiss
                    </button>
                  </div>
                </div>
              )}

              {joinQrPreviewSchool && (
                <div className="mt-3 space-y-2">
                  <div className="flex items-center justify-between">
                    <span className="font-mono text-[11px] font-bold uppercase tracking-wider text-[#0E2646] dark:text-sky-300">
                      Printable Campus Join QR Card Preview
                    </span>
                    <button
                      type="button"
                      onClick={() => setJoinQrPreviewSchool(null)}
                      className="text-[11px] font-semibold text-slate-500 hover:text-slate-900 dark:hover:text-white cursor-pointer"
                    >
                      Close Preview
                    </button>
                  </div>
                  <BrandedQrOutreachCard
                    title={joinQrPreviewSchool.schoolName}
                    subtitle={`Scan to open EduPulse & join with campus code (${joinQrPreviewSchool.schoolCode}).`}
                    payload={`${typeof window !== 'undefined' ? window.location.origin : 'https://edupulse.rw'}/?join=${encodeURIComponent(
                      joinQrPreviewSchool.joinCode
                    )}&school=${encodeURIComponent(joinQrPreviewSchool.schoolCode)}`}
                    codeLabel={joinQrPreviewSchool.joinCode}
                    badgeKind="CAMPUS_JOIN"
                    downloadFilename={`edupulse-campus-join-${joinQrPreviewSchool.schoolCode}-${joinQrPreviewSchool.joinCode}.png`}
                    compact
                    onDownloaded={() => notify('Campus Join QR card PNG downloaded.', 'success')}
                  />
                </div>
              )}
              <div className="mt-3 grid gap-2.5 sm:grid-cols-2">
                {schools.map((sch) => {
                  const pMode: SchoolPolicyMode = sch.policyMode || 'ORG_WORKSPACE_TIERED';
                  const schoolBrand = resolveSchoolLogo({ school: sch, schools });
                  const isEditingLogo = editingLogoSchoolId === sch.id;
                  const secret = schoolSecrets.find((sec) => sec.id === sch.id);
                  const allowlistedDomains = Array.from(
                    new Set(
                      [
                        sch.domain,
                        ...(sch.trustedDomains || []),
                        ...(sch.verifiedDomains || []),
                      ]
                        .map((d) => (d || '').trim().toLowerCase())
                        .filter(Boolean)
                    )
                  );
                  return (
                    <div
                      key={sch.id}
                      className="space-y-2 rounded-xl border border-slate-200/80 px-3.5 py-2.5 text-xs dark:border-slate-800"
                    >
                      <div className="flex items-center justify-between gap-2">
                        <div className="flex min-w-0 items-center gap-2.5">
                          <BrandLogo
                            src={schoolBrand.src}
                            alt={schoolBrand.alt}
                            className="h-10 w-10 shrink-0 rounded-xl border border-slate-200 bg-white p-1 object-contain dark:border-slate-700"
                          />
                          <div className="min-w-0">
                            <div className="truncate font-semibold text-slate-900 dark:text-white">{sch.name}</div>
                            <div className="mt-0.5 truncate text-[11px] text-slate-500">
                              <span className="font-mono font-semibold">{sch.code}</span> · {sch.city}
                              {sch.country ? `, ${sch.country}` : ''} · {sch.domain}
                            </div>
                          </div>
                        </div>
                        <button
                          type="button"
                          onClick={async () => {
                            const nextStatus = sch.status === 'ACTIVE' ? 'ARCHIVED' : 'ACTIVE';
                            await updateRecord('schools', sch.id, { status: nextStatus });
                            await logAuditEvent({
                              actorId: user.uid,
                              actorName: user.displayName,
                              actorRole: user.role,
                              action: 'UPDATE_SCHOOL_STATUS',
                              targetCollection: 'schools',
                              targetId: sch.id,
                              details: `Updated ${sch.name} status to ${nextStatus}`,
                            });
                            notify(`${sch.name} status set to ${nextStatus}.`, 'success');
                          }}
                          className={`shrink-0 whitespace-nowrap rounded-lg px-2.5 py-1 text-[10px] font-bold ${
                            sch.status === 'ACTIVE'
                              ? 'bg-emerald-500/15 text-emerald-700 dark:text-emerald-300'
                              : sch.status === 'PARTNER'
                              ? 'bg-sky-500/15 text-sky-700 dark:text-sky-300'
                              : 'bg-slate-200 text-slate-600 dark:bg-slate-800 dark:text-slate-400'
                          }`}
                        >
                          {sch.status}
                        </button>
                      </div>

                      <div className="flex flex-wrap items-center gap-2 text-[10px] text-slate-500 dark:text-slate-400">
                        <span className="font-semibold text-slate-700 dark:text-slate-200">
                          {sch.visibilityMode === 'PRIVATE_PORTAL'
                            ? 'Private Portal'
                            : sch.visibilityMode === 'UNLISTED_INVITE_ONLY'
                            ? 'Invite-Only Campus'
                            : 'Public Partner'}
                        </span>
                        <span>·</span>
                        <button
                          type="button"
                          onClick={async () => {
                            const nextMs = sch.microsoftEnabled === false;
                            await updateRecord('schools', sch.id, {
                              microsoftEnabled: nextMs,
                              microsoftAllowedDomains:
                                sch.microsoftAllowedDomains && sch.microsoftAllowedDomains.length > 0
                                  ? sch.microsoftAllowedDomains
                                  : allowlistedDomains,
                            });
                            void syncCampusDirectoryToServer(
                              schools.map((item) =>
                                item.id === sch.id
                                  ? { ...item, microsoftEnabled: nextMs, microsoftAllowedDomains: allowlistedDomains }
                                  : item
                              )
                            );
                            notify(`Microsoft Sign-In ${nextMs ? 'enabled' : 'paused'} for ${sch.name}.`, 'success');
                          }}
                          className={`rounded-md border px-1.5 py-0.5 font-semibold ${
                            sch.microsoftEnabled !== false
                              ? 'border-emerald-200 bg-emerald-500/10 text-emerald-700 dark:border-emerald-900/50 dark:text-emerald-300'
                              : 'border-slate-200 text-slate-500 dark:border-slate-700'
                          }`}
                        >
                          Microsoft SSO: {sch.microsoftEnabled !== false ? 'Verified On' : 'Off'}
                        </button>
                      </div>

                      <div className="flex flex-wrap items-center justify-between gap-1.5 rounded-lg border border-slate-100 bg-slate-50/70 px-2.5 py-1.5 text-[10px] dark:border-slate-800 dark:bg-slate-950/50">
                        <span className="inline-flex items-center gap-1 font-mono text-slate-700 dark:text-slate-300">
                          <KeyRound className="h-3 w-3 text-blue-600" />
                          {secret?.active && secret.joinCode
                            ? `Code: ${secret.joinCode}`
                            : 'No active join code'}
                        </span>
                        <div className="flex flex-wrap items-center gap-1">
                          {secret?.active && secret.joinCode && (
                            <button
                              type="button"
                              onClick={() =>
                                setJoinQrPreviewSchool((prev) =>
                                  prev?.joinCode === secret.joinCode
                                    ? null
                                    : {
                                        schoolName: sch.name,
                                        schoolCode: sch.code,
                                        joinCode: secret.joinCode,
                                      }
                                )
                              }
                              className="inline-flex items-center gap-1 rounded-md border border-[#0E2646]/25 bg-white px-2 py-0.5 font-semibold text-[#0E2646] hover:bg-slate-100 dark:border-sky-800 dark:bg-slate-900 dark:text-sky-200 cursor-pointer"
                            >
                              <QrCode className="h-3 w-3" />
                              <span>QR Card</span>
                            </button>
                          )}
                          <button
                            type="button"
                            onClick={async () => {
                              const rand = Math.random().toString(36).slice(2, 6).toUpperCase();
                              const newCode = `${sch.code.slice(0, 6)}-${rand}`;
                              await upsertSchoolJoinCode(user, sch, {
                                customCode: newCode,
                                defaultRoleOnJoin:
                                  sch.defaultRoleOnJoin === 'TEACHER' ? 'TEACHER' : 'STUDENT',
                                active: true,
                              });
                              setIssuedCodeBanner({ schoolName: sch.name, code: newCode });
                              notify(`Issued new join code ${newCode} for ${sch.name}.`, 'success');
                            }}
                            className="rounded-md bg-blue-600 px-2 py-0.5 font-semibold text-white hover:bg-blue-700 cursor-pointer"
                          >
                            {secret?.active ? 'Rotate' : 'Issue Code'}
                          </button>
                          {secret?.active && (
                            <button
                              type="button"
                              onClick={async () => {
                                await upsertSchoolJoinCode(user, sch, {
                                  customCode: secret.joinCode,
                                  defaultRoleOnJoin: secret.defaultRoleOnJoin || 'STUDENT',
                                  active: false,
                                });
                                notify(`Revoked join code for ${sch.name}.`, 'info');
                              }}
                              className="rounded-md border border-rose-200 px-2 py-0.5 font-semibold text-rose-600 hover:bg-rose-50 dark:border-rose-900/50 dark:text-rose-300 cursor-pointer"
                            >
                              Revoke
                            </button>
                          )}
                        </div>
                      </div>

                      <div className="flex flex-wrap items-center gap-1.5 border-t border-slate-100 pt-2 dark:border-slate-800/80">
                        <select
                          aria-label={`Policy mode for ${sch.name}`}
                          value={pMode}
                          onChange={async (e) => {
                            const nextMode = e.target.value as SchoolPolicyMode;
                            await updateRecord('schools', sch.id, {
                              policyMode: nextMode,
                              allowRestrictedScopes: nextMode !== 'RESTRICTED_EXTERNAL_COMMS',
                            });
                            await logAuditEvent({
                              actorId: user.uid,
                              actorName: user.displayName,
                              actorRole: user.role,
                              action: 'UPDATE_SCHOOL_POLICY',
                              targetCollection: 'schools',
                              targetId: sch.id,
                              details: `Set ${sch.name} policyMode to ${nextMode}`,
                            });
                            notify(`Updated ${sch.name} policy to ${nextMode}.`, 'success');
                          }}
                          className="min-w-0 flex-1 rounded-lg border border-slate-200 bg-white px-2 py-1 text-[10px] font-semibold dark:border-slate-700 dark:bg-slate-950"
                        >
                          <option value="ALWAYS_ACTIVE_FULL">ALWAYS_ACTIVE_FULL</option>
                          <option value="ORG_WORKSPACE_TIERED">ORG_WORKSPACE_TIERED</option>
                          <option value="RESTRICTED_EXTERNAL_COMMS">RESTRICTED_EXTERNAL_COMMS</option>
                        </select>
                        <button
                          type="button"
                          onClick={async () => {
                            const nextAi = sch.allowAiStudio === false;
                            await updateRecord('schools', sch.id, { allowAiStudio: nextAi });
                            notify(`${sch.name} AI Studio ${nextAi ? 'enabled' : 'disabled'}.`, 'success');
                          }}
                          className={`rounded-lg border px-2 py-1 text-[10px] font-semibold ${
                            sch.allowAiStudio !== false
                              ? 'border-emerald-200 bg-emerald-500/10 text-emerald-700 dark:border-emerald-900/50 dark:text-emerald-300'
                              : 'border-rose-200 bg-rose-500/10 text-rose-700 dark:border-rose-900/50 dark:text-rose-300'
                          }`}
                        >
                          AI: {sch.allowAiStudio !== false ? 'ON' : 'OFF'}
                        </button>
                        <button
                          type="button"
                          onClick={async () => {
                            const nextShare = sch.allowCrossSchoolSharing === false;
                            await updateRecord('schools', sch.id, { allowCrossSchoolSharing: nextShare });
                            notify(`${sch.name} cross-school sharing ${nextShare ? 'ON' : 'OFF'}.`, 'success');
                          }}
                          className={`rounded-lg border px-2 py-1 text-[10px] font-semibold ${
                            sch.allowCrossSchoolSharing !== false
                              ? 'border-sky-200 bg-sky-500/10 text-sky-700 dark:border-sky-900/50 dark:text-sky-300'
                              : 'border-amber-200 bg-amber-500/10 text-amber-700 dark:border-amber-900/50 dark:text-amber-300'
                          }`}
                        >
                          Share: {sch.allowCrossSchoolSharing !== false ? 'ON' : 'OFF'}
                        </button>
                        <button
                          type="button"
                          onClick={() => {
                            if (isEditingLogo) {
                              setEditingLogoSchoolId(null);
                              setEditLogoDraft('');
                            } else {
                              setEditingLogoSchoolId(sch.id);
                              setEditLogoDraft(sch.logoUrl || '');
                            }
                          }}
                          className="inline-flex items-center gap-1 whitespace-nowrap shrink-0 rounded-lg border border-slate-200 px-2 py-1 text-[10px] font-semibold text-slate-700 hover:bg-slate-50 dark:border-slate-700 dark:text-slate-200 dark:hover:bg-slate-800"
                        >
                          <ImageIcon className="h-3 w-3" />
                          <span>Logo</span>
                        </button>
                        <button
                          type="button"
                          onClick={() =>
                            askConfirm({
                              title: 'Remove Partner School',
                              description: `Permanently remove "${sch.name}" (${sch.code}) and revoke its active join codes from Partner Schools?`,
                              confirmLabel: 'Remove School',
                              variant: 'danger',
                              onConfirm: async () => {
                                await deletePartnerSchoolWithCleanup(user, sch);
                                notify(`Removed ${sch.name} from Partner Schools.`, 'info');
                              },
                            })
                          }
                          title={`Remove ${sch.name}`}
                          className="inline-flex items-center gap-1 whitespace-nowrap shrink-0 rounded-lg border border-rose-200 px-2 py-1 text-[10px] font-semibold text-rose-600 hover:bg-rose-50 dark:border-rose-900/50 dark:text-rose-300 dark:hover:bg-rose-950/30"
                        >
                          <Trash2 className="h-3 w-3" />
                          <span>Remove</span>
                        </button>
                      </div>

                      {/* Trusted Domains Allowlist & Trusted Sync Toggles */}
                      <div className="space-y-1.5 rounded-lg border border-slate-100 bg-slate-50/70 p-2.5 text-[10px] dark:border-slate-800 dark:bg-slate-950/50">
                        <div className="flex flex-wrap items-center justify-between gap-1.5">
                          <span className="font-semibold text-slate-700 dark:text-slate-200">
                            Trusted Sign-In &amp; Sync Domains ({allowlistedDomains.length})
                          </span>
                          <div className="flex flex-wrap items-center gap-1">
                            <button
                              type="button"
                              onClick={async () => {
                                const next = sch.autoTrustVerified === false;
                                await addOrUpdateSchoolTrustedDomains(user, sch, {
                                  autoTrustVerified: next,
                                });
                                notify(
                                  `${sch.name} Auto-Trust SSO ${next ? 'enabled' : 'disabled'}.`,
                                  'success'
                                );
                              }}
                              className={`rounded-md border px-1.5 py-0.5 font-semibold ${
                                sch.autoTrustVerified !== false
                                  ? 'border-emerald-200 bg-emerald-500/10 text-emerald-700 dark:border-emerald-900/50 dark:text-emerald-300'
                                  : 'border-slate-200 text-slate-500 dark:border-slate-700'
                              }`}
                            >
                              Auto-Trust: {sch.autoTrustVerified !== false ? 'ON' : 'OFF'}
                            </button>
                            <button
                              type="button"
                              onClick={async () => {
                                const next = sch.trustedSyncEnabled === false;
                                await addOrUpdateSchoolTrustedDomains(user, sch, {
                                  trustedSyncEnabled: next,
                                });
                                notify(
                                  `${sch.name} Trusted Sync ${next ? 'enabled' : 'disabled'}.`,
                                  'success'
                                );
                              }}
                              className={`rounded-md border px-1.5 py-0.5 font-semibold ${
                                sch.trustedSyncEnabled !== false
                                  ? 'border-blue-200 bg-blue-500/10 text-blue-700 dark:border-blue-900/50 dark:text-blue-300'
                                  : 'border-slate-200 text-slate-500 dark:border-slate-700'
                              }`}
                            >
                              Trusted Sync: {sch.trustedSyncEnabled !== false ? 'ON' : 'OFF'}
                            </button>
                          </div>
                        </div>
                        <div className="flex flex-wrap gap-1">
                          {allowlistedDomains.map((dom) => (
                            <span
                              key={dom}
                              className="inline-flex items-center gap-1 rounded-md border border-slate-200 bg-white px-2 py-0.5 font-mono text-[10px] text-slate-700 dark:border-slate-700 dark:bg-slate-900 dark:text-slate-200"
                            >
                              <span>{dom}</span>
                              {dom !== (sch.domain || '').toLowerCase() && (
                                <button
                                  type="button"
                                  aria-label={`Remove domain ${dom}`}
                                  onClick={async () => {
                                    const remaining = allowlistedDomains.filter((d) => d !== dom);
                                    await addOrUpdateSchoolTrustedDomains(user, sch, {
                                      trustedDomains: remaining,
                                      verifiedDomains: remaining,
                                    });
                                    notify(`Removed domain ${dom} from ${sch.name}.`, 'info');
                                  }}
                                  className="text-slate-400 hover:text-rose-600"
                                >
                                  <X className="h-2.5 w-2.5" />
                                </button>
                              )}
                            </span>
                          ))}
                        </div>
                        <form
                          onSubmit={async (e) => {
                            e.preventDefault();
                            const inputEl = e.currentTarget.elements.namedItem('domainInput') as HTMLInputElement | null;
                            const clean = (inputEl?.value || '')
                              .trim()
                              .toLowerCase()
                              .replace(/^@/, '');
                            if (!/^[a-z0-9.-]+\.[a-z]{2,}$/.test(clean)) {
                              notify('Enter a valid institutional domain (e.g. enda.rw or school.edu).', 'error');
                              return;
                            }
                            const nextList = Array.from(new Set([...allowlistedDomains, clean]));
                            await addOrUpdateSchoolTrustedDomains(user, sch, {
                              trustedDomains: nextList,
                              verifiedDomains: nextList,
                            });
                            void syncCampusDirectoryToServer(
                              schools.map((item) =>
                                item.id === sch.id
                                  ? {
                                      ...item,
                                      verifiedDomains: nextList,
                                      trustedDomains: nextList,
                                      microsoftAllowedDomains: nextList,
                                    }
                                  : item
                              )
                            );
                            if (inputEl) inputEl.value = '';
                            notify(`Added trusted domain ${clean} to ${sch.name}.`, 'success');
                          }}
                          className="flex gap-1.5 pt-0.5"
                        >
                          <input
                            name="domainInput"
                            type="text"
                            placeholder="+ Add trusted domain (e.g. enda.rw)"
                            className="min-w-0 flex-1 rounded-md border border-slate-200 bg-white px-2 py-1 font-mono text-[10px] text-slate-800 outline-none focus:border-blue-500 dark:border-slate-700 dark:bg-slate-900 dark:text-slate-100"
                          />
                          <button
                            type="submit"
                            className="whitespace-nowrap shrink-0 rounded-md bg-slate-900 px-2 py-1 text-[10px] font-semibold text-white hover:bg-slate-800 dark:bg-blue-600 dark:hover:bg-blue-700"
                          >
                            + Add Domain
                          </button>
                        </form>
                      </div>
                      {isEditingLogo && (
                        <div className="border-t border-slate-100 pt-2 dark:border-slate-800">
                          <PaidFeaturePreviewGate
                            unlocked={canCustomBrand}
                            entitlements={entitlements}
                            featureTitle={`Custom Logo Branding — ${sch.name}`}
                            featureDescription="Customize school crest logos and portal branding with an active Institutional Plan (RWF 50,000/mo) or 1-Month Free Pilot."
                            onRequestUpgrade={onRequestUpgrade}
                            onOpenSubscription={onOpenSubscription}
                          >
                            <div className="space-y-2">
                              <div className="flex flex-wrap items-center gap-1.5">
                                <input
                                  value={editLogoDraft}
                                  onChange={(e) => setEditLogoDraft(e.target.value)}
                                  placeholder="https://... or upload image"
                                  className="min-w-0 flex-1 rounded-lg border border-slate-200 bg-white px-2 py-1 text-[11px] dark:border-slate-700 dark:bg-slate-950"
                                />
                                <label className="inline-flex cursor-pointer items-center gap-1 whitespace-nowrap shrink-0 rounded-lg border border-slate-200 bg-white px-2 py-1 text-[10px] font-semibold hover:bg-slate-50 dark:border-slate-700 dark:bg-slate-900 dark:hover:bg-slate-800">
                                  <Upload className="h-3 w-3" />
                                  <span>Upload</span>
                                  <input
                                    type="file"
                                    accept="image/*"
                                    onChange={async (ev) => {
                                      const file = ev.target.files?.[0];
                                      ev.target.value = '';
                                      if (!file) return;
                                      try {
                                        const dataUrl = await compressLogoFileToDataUrl(file);
                                        setEditLogoDraft(dataUrl);
                                      } catch (err: unknown) {
                                        notify(
                                          err instanceof Error ? err.message : 'Unable to load logo file.',
                                          'error'
                                        );
                                      }
                                    }}
                                    className="sr-only"
                                  />
                                </label>
                              </div>
                              <div className="flex flex-wrap items-center gap-1.5">
                                <button
                                  type="button"
                                  disabled={savingLogoSchoolId === sch.id}
                                  onClick={() => handleSaveSchoolLogo(sch, editLogoDraft)}
                                  className={`whitespace-nowrap shrink-0 rounded-lg px-2.5 py-1 text-[10px] font-semibold text-white disabled:opacity-50 ${palette.primaryBg}`}
                                >
                                  {savingLogoSchoolId === sch.id ? 'Saving...' : 'Save Logo'}
                                </button>
                                {sch.logoUrl && (
                                  <button
                                    type="button"
                                    disabled={savingLogoSchoolId === sch.id}
                                    onClick={() => handleSaveSchoolLogo(sch, '')}
                                    className="whitespace-nowrap shrink-0 rounded-lg border border-slate-200 px-2.5 py-1 text-[10px] font-semibold text-slate-600 hover:bg-slate-50 dark:border-slate-700 dark:text-slate-300 dark:hover:bg-slate-800"
                                  >
                                    Reset Default
                                  </button>
                                )}
                                <button
                                  type="button"
                                  onClick={() => {
                                    setEditingLogoSchoolId(null);
                                    setEditLogoDraft('');
                                  }}
                                  className="whitespace-nowrap shrink-0 rounded-lg px-2 py-1 text-[10px] font-semibold text-slate-500 hover:text-slate-800 dark:hover:text-white"
                                >
                                  Cancel
                                </button>
                              </div>
                            </div>
                          </PaidFeaturePreviewGate>
                        </div>
                      )}
                    </div>
                  );
                })}
                {schools.length === 0 && (
                  <div className="col-span-full">
                    <IllustratedEmptyState
                      scene="clean_slate"
                      title="No Partner Schools Registered"
                      description="Your workspace is clean. Register a partner school on the left whenever you are ready."
                    />
                  </div>
                )}
              </div>
            </div>
          </div>

          {/* Global School Connection Requests Queue */}
          <div className="rounded-2xl border border-slate-200 bg-white p-5 dark:border-slate-800 dark:bg-slate-900">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <div className="flex items-center gap-2">
                <Globe className={`h-4 w-4 ${palette.primaryText}`} />
                <h3 className="font-display text-base font-bold text-slate-900 dark:text-white">
                  Global School Connection Requests ({connectionRequests.length})
                </h3>
              </div>
              <span className="font-mono text-xs text-slate-500">
                {connectionRequests.filter((r) => r.status === 'PENDING' || r.status === 'IN_REVIEW').length} active in review queue
              </span>
            </div>
            <div className="mt-3 space-y-2.5">
              {connectionRequests.map((req) => (
                <div
                  key={req.id}
                  className="flex flex-wrap items-center justify-between gap-3 rounded-xl border border-slate-200/80 p-3.5 text-xs dark:border-slate-800"
                >
                  <div className="min-w-0 space-y-1">
                    <div className="font-semibold text-slate-900 dark:text-white">
                      {req.schoolName} ({req.country}) ·{' '}
                      <span className="font-mono">{req.domain || 'no domain'}</span> ·{' '}
                      <span
                        className={
                          req.status === 'APPROVED'
                            ? 'text-emerald-600'
                            : req.status === 'REJECTED'
                            ? 'text-rose-600'
                            : req.status === 'IN_REVIEW'
                            ? 'text-blue-600'
                            : 'text-amber-600'
                        }
                      >
                        {req.status}
                      </span>
                    </div>
                    <div className="text-[11px] text-slate-500 dark:text-slate-400">
                      Requested by {req.requesterName} ({req.requesterEmail}) · {req.requestedVisibilityMode} ·{' '}
                      {req.verificationMethod} · {req.privacyFramework} · AI:{' '}
                      {req.allowAiStudio ? 'ON' : 'OFF'} · ExtMsg: {req.allowExternalMessaging ? 'ON' : 'OFF'}
                    </div>
                    {(req.contactEmail || (req.outreachMethod && req.outreachMethod !== 'NONE')) && (
                      <div className="text-[11px] text-slate-600 dark:text-slate-300">
                        Outreach: <span className="font-mono font-semibold">{req.outreachMethod || 'NONE'}</span>
                        {req.contactEmail ? ` · Contact: ${req.contactEmail}` : ''}
                      </div>
                    )}
                    {req.rationale && (
                      <div className="text-[11px] text-slate-600 dark:text-slate-300">Note: {req.rationale}</div>
                    )}
                  </div>
                  {(req.status === 'PENDING' || req.status === 'IN_REVIEW') && (
                    <div className="flex flex-wrap items-center gap-2">
                      {req.status === 'PENDING' && (
                        <button
                          type="button"
                          onClick={async () => {
                            await updateRecord('schoolConnectionRequests', req.id, {
                              status: 'IN_REVIEW',
                              reviewedBy: user.uid,
                              reviewNotes: 'Governance review initiated.',
                            });
                            notify(`Marked ${req.schoolName} as IN_REVIEW.`, 'info');
                          }}
                          className="inline-flex items-center gap-1 whitespace-nowrap rounded-lg border border-blue-200 px-3 py-1.5 text-[11px] font-semibold text-blue-700 hover:bg-blue-50 dark:border-blue-900/50 dark:text-blue-300"
                        >
                          <span>Mark In Review</span>
                        </button>
                      )}
                      {(req.contactEmail || req.domain) && (
                        <button
                          type="button"
                          onClick={async () => {
                            const to = req.contactEmail || `partnerships@${req.domain}`;
                            const subject = `EduPulse Governance Follow-Up — ${req.schoolName}`;
                            const body = `Hello ${req.schoolName} Team,\n\nEduPulse Network Governance is reviewing your partnership setup (${req.privacyFramework}, ${req.verificationMethod}). Please reply to confirm your domain administrator.\n\nRegards,\n${user.displayName}`;
                            try {
                              await sendGmailMessage({ to, subject, body });
                              await recordSchoolConnectionOutreach(user, req.id, req.schoolName, {
                                contactEmail: to,
                                outreachMethod: 'GMAIL_API',
                                outreachSubject: subject,
                                outreachSentAt: new Date().toISOString(),
                              });
                              notify(`Sent follow-up email via Gmail to ${to}.`, 'success');
                            } catch (err: unknown) {
                              const msg = err instanceof Error ? err.message : 'Follow-up email failed.';
                              if (msg === 'WORKSPACE_AUTH_REQUIRED') {
                                try {
                                  await connectWorkspaceScopes('calendar_gmail');
                                  notify('Gmail connected. Click Follow-Up Email again to send.', 'info');
                                } catch {
                                  notify('Gmail authorization cancelled.', 'info');
                                }
                              } else {
                                notify(msg, 'error');
                              }
                            }
                          }}
                          className="inline-flex items-center gap-1 whitespace-nowrap rounded-lg border border-slate-200 px-3 py-1.5 text-[11px] font-semibold text-slate-700 hover:bg-slate-50 dark:border-slate-700 dark:text-slate-200 dark:hover:bg-slate-800"
                        >
                          <span>Follow-Up Email</span>
                        </button>
                      )}
                      <button
                        type="button"
                        onClick={async () => {
                          try {
                            const res = await approveSchoolConnectionRequest(user, req, {
                              issuePrivateJoinCode:
                                req.requestedVisibilityMode !== 'PUBLIC_PARTNER' ||
                                req.verificationMethod !== 'DOMAIN_SSO',
                            });
                            if (res.joinCode) {
                              setIssuedCodeBanner({
                                schoolName: req.schoolName,
                                code: res.joinCode,
                              });
                            }
                            notify(`Approved & onboarded "${req.schoolName}"!`, 'success');
                          } catch (err: unknown) {
                            notify(err instanceof Error ? err.message : 'Approval failed.', 'error');
                          }
                        }}
                        className="inline-flex items-center gap-1 whitespace-nowrap rounded-lg bg-emerald-600 px-3 py-1.5 text-[11px] font-semibold text-white hover:bg-emerald-700"
                      >
                        <CheckCircle2 className="h-3.5 w-3.5" />
                        <span>Approve &amp; Onboard</span>
                      </button>
                      <button
                        type="button"
                        onClick={async () => {
                          await updateRecord('schoolConnectionRequests', req.id, {
                            status: 'REJECTED',
                            reviewedBy: user.uid,
                            reviewNotes: 'Declined by Administrator review.',
                          });
                          notify(`Declined connection request for ${req.schoolName}.`, 'info');
                        }}
                        className="inline-flex items-center gap-1 whitespace-nowrap rounded-lg border border-rose-200 px-3 py-1.5 text-[11px] font-semibold text-rose-700 hover:bg-rose-50 dark:border-rose-900/50 dark:text-rose-300"
                      >
                        <XCircle className="h-3.5 w-3.5" />
                        <span>Reject</span>
                      </button>
                    </div>
                  )}
                </div>
              ))}
              {connectionRequests.length === 0 && (
                <p className="py-3 text-center text-xs text-slate-400">
                  No global school connection requests submitted yet.
                </p>
              )}
            </div>
          </div>

          {/* Private Campus Manual Gmail Verification & Connect Code Queue */}
          <div className="rounded-2xl border border-slate-200 bg-white p-5 dark:border-slate-800 dark:bg-slate-900">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <div className="flex items-center gap-2">
                <Mail className={`h-4 w-4 ${palette.primaryText}`} />
                <h3 className="font-display text-base font-bold text-slate-900 dark:text-white">
                  Private Campus Manual Gmail Verification &amp; Connect Code Queue ({privateCampusRequests.length})
                </h3>
              </div>
              <span className="font-mono text-xs text-slate-500 tabular-nums">
                {privateCampusRequests.filter((r) => r.status === 'PENDING_ADMIN_OTP' || r.status === 'OTP_SENT' || r.status === 'GMAIL_VERIFIED').length}{' '}
                awaiting admin action
              </span>
            </div>
            <p className="mt-1 text-xs text-slate-500 dark:text-slate-400">
              Two-step manual verification: (1) send a 6-digit OTP to the applicant&apos;s Gmail, wait for them to verify it in-app, then (2) dispatch their Private Campus Connect Code via Gmail.
            </p>

            <div className="mt-3 space-y-2.5">
              {privateCampusRequests.map((req) => {
                const selectedSchoolId =
                  customCampusTargetMap[req.id] ||
                  (req.schoolId !== 'CUSTOM_CAMPUS' ? req.schoolId : '') ||
                  schools.find((s) => s.name.toLowerCase() === req.schoolName.toLowerCase())?.id ||
                  '';
                const resolvedSchool = schools.find((s) => s.id === selectedSchoolId) || null;
                const canSendCode = req.status === 'GMAIL_VERIFIED' || req.status === 'CONNECT_CODE_SENT';
                const canSendOtp = req.status === 'PENDING_ADMIN_OTP' || req.status === 'OTP_SENT';
                const isClosed = req.status === 'JOINED' || req.status === 'DECLINED';

                const dispatchOtp = () => {
                  askConfirm({
                    title: 'Send 6-Digit Gmail Verification Code',
                    description: `Email a fresh 6-digit verification OTP via your connected Gmail to ${req.applicantEmail} for "${req.schoolName}"?`,
                    confirmLabel: 'Send Gmail OTP',
                    onConfirm: async () => {
                      setOtpBusyId(req.id);
                      try {
                        const otp = generateSixDigitVerificationCode();
                        await sendGmailMessage({
                          to: req.applicantEmail,
                          subject: `Your Private Campus Verification Code (${req.schoolName})`,
                          body: [
                            `Hello ${req.applicantName},`,
                            '',
                            `Use this 6-digit verification code in EduPulse Global Schools to confirm your Gmail ownership for "${req.schoolName}":`,
                            '',
                            `Verification Code: ${otp}`,
                            '',
                            `This code expires in 30 minutes. Once you enter it in-app, an administrator will email your Private Campus Connect Code.`,
                            '',
                            `Sent by ${user.displayName} (${user.email})`,
                          ].join('\n'),
                        });
                        await adminRecordPrivateCampusOtpSent(user, req, otp);
                        notify(`Sent 6-digit Gmail OTP to ${req.applicantEmail}.`, 'success');
                      } catch (err: unknown) {
                        const msg = err instanceof Error ? err.message : 'Unable to send Gmail OTP.';
                        if (msg === 'WORKSPACE_AUTH_REQUIRED') {
                          try {
                            await connectWorkspaceScopes('calendar_gmail');
                            notify('Gmail authorized. Click Send Gmail OTP again to dispatch.', 'info');
                          } catch {
                            notify('Gmail authorization cancelled.', 'info');
                          }
                        } else {
                          notify(msg, 'error');
                        }
                      } finally {
                        setOtpBusyId(null);
                      }
                    },
                  });
                };

                const dispatchConnectCode = () => {
                  if (!resolvedSchool) {
                    notify('Select or register the target partner school before dispatching a Connect Code.', 'error');
                    return;
                  }
                  if (!canSendCode) {
                    notify('Applicant must verify their 6-digit Gmail OTP before receiving a Connect Code.', 'error');
                    return;
                  }
                  askConfirm({
                    title: 'Send Private Campus Connect Code via Gmail',
                    description: `Email the active Private Campus Connect Code for ${resolvedSchool.name} to verified Gmail ${req.applicantEmail}?`,
                    confirmLabel: 'Send Connect Code',
                    onConfirm: async () => {
                      setCodeSendBusyId(req.id);
                      try {
                        const existingSecret = schoolSecrets.find(
                          (sec) => sec.id === resolvedSchool.id && sec.active && Boolean(sec.joinCode)
                        );
                        let activeCode = existingSecret?.joinCode || '';
                        if (!activeCode) {
                          const rand = Math.random().toString(36).slice(2, 6).toUpperCase();
                          const issued = await upsertSchoolJoinCode(user, resolvedSchool, {
                            customCode: `${resolvedSchool.code.slice(0, 6)}-${rand}`,
                            defaultRoleOnJoin: req.requestedRole,
                            active: true,
                          });
                          activeCode = issued.joinCode;
                        }
                        await sendGmailMessage({
                          to: req.applicantEmail,
                          subject: `Your Private Campus Connect Code — ${resolvedSchool.name}`,
                          body: [
                            `Hello ${req.applicantName},`,
                            '',
                            `Your Gmail address (${req.applicantEmail}) has been verified for ${resolvedSchool.name}.`,
                            '',
                            `Private Campus Connect Code: ${activeCode}`,
                            '',
                            `Open Global Schools -> Connect with Private Campus Join Code -> Enter Connect Code to verify and accept the campus policy.`,
                            '',
                            `Issued by ${user.displayName}`,
                          ].join('\n'),
                        });
                        await adminMarkPrivateCampusCodeSent(user, req, resolvedSchool.name);
                        setIssuedCodeBanner({ schoolName: resolvedSchool.name, code: activeCode });
                        notify(`Connect Code sent via Gmail to ${req.applicantEmail}.`, 'success');
                      } catch (err: unknown) {
                        const msg = err instanceof Error ? err.message : 'Unable to send Connect Code.';
                        if (msg === 'WORKSPACE_AUTH_REQUIRED') {
                          try {
                            await connectWorkspaceScopes('calendar_gmail');
                            notify('Gmail authorized. Click Send Connect Code again to dispatch.', 'info');
                          } catch {
                            notify('Gmail authorization cancelled.', 'info');
                          }
                        } else {
                          notify(msg, 'error');
                        }
                      } finally {
                        setCodeSendBusyId(null);
                      }
                    },
                  });
                };

                return (
                  <div
                    key={req.id}
                    className="flex flex-wrap items-start justify-between gap-3 rounded-xl border border-slate-200/80 p-3.5 text-xs dark:border-slate-800"
                  >
                    <div className="min-w-0 flex-1 space-y-1">
                      <div className="flex flex-wrap items-center gap-1.5 font-semibold text-slate-900 dark:text-white">
                        <span>{req.applicantName}</span>
                        <span className="font-mono text-slate-500">({req.applicantEmail})</span>
                        <span>·</span>
                        <span>{req.schoolName}</span>
                        <span>·</span>
                        <span className="font-mono">{req.requestedRole}</span>
                        <span>·</span>
                        <span
                          className={
                            req.status === 'GMAIL_VERIFIED' || req.status === 'JOINED'
                              ? 'text-emerald-600 dark:text-emerald-400'
                              : req.status === 'CONNECT_CODE_SENT'
                              ? 'text-indigo-600 dark:text-indigo-400'
                              : req.status === 'OTP_SENT'
                              ? 'text-blue-600 dark:text-blue-400'
                              : req.status === 'DECLINED'
                              ? 'text-rose-600 dark:text-rose-400'
                              : 'text-amber-600 dark:text-amber-400'
                          }
                        >
                          {req.status}
                        </span>
                      </div>
                      {req.rationale && (
                        <div className="text-[11px] text-slate-600 dark:text-slate-300">
                          Rationale: {req.rationale}
                        </div>
                      )}
                      {req.reviewNotes && (
                        <div className="text-[11px] text-slate-500 dark:text-slate-400">
                          {req.reviewNotes}
                        </div>
                      )}
                      {req.schoolId === 'CUSTOM_CAMPUS' && !isClosed && (
                        <div className="pt-1">
                          <select
                            aria-label={`Assign campus for ${req.applicantName}`}
                            value={selectedSchoolId}
                            onChange={(e) =>
                              setCustomCampusTargetMap((prev) => ({ ...prev, [req.id]: e.target.value }))
                            }
                            className="rounded-lg border border-slate-200 bg-white px-2.5 py-1 text-[11px] dark:border-slate-700 dark:bg-slate-950"
                          >
                            <option value="">Map to registered campus before sending Connect Code...</option>
                            {schools.map((s) => (
                              <option key={s.id} value={s.id}>
                                {s.name} ({s.code})
                              </option>
                            ))}
                          </select>
                        </div>
                      )}
                    </div>

                    {!isClosed && (
                      <div className="flex flex-wrap items-center gap-2 shrink-0">
                        {canSendOtp && (
                          <button
                            type="button"
                            disabled={otpBusyId === req.id}
                            onClick={dispatchOtp}
                            className="inline-flex items-center gap-1 whitespace-nowrap rounded-lg border border-blue-200 bg-blue-50 px-3 py-1.5 text-[11px] font-semibold text-blue-700 hover:bg-blue-100 disabled:opacity-50 dark:border-blue-900/50 dark:bg-blue-950/30 dark:text-blue-300"
                          >
                            <Mail className="h-3.5 w-3.5" />
                            <span>
                              {otpBusyId === req.id
                                ? 'Sending OTP...'
                                : req.status === 'OTP_SENT'
                                ? 'Resend Gmail OTP'
                                : 'Send Gmail OTP'}
                            </span>
                          </button>
                        )}
                        <button
                          type="button"
                          disabled={!canSendCode || codeSendBusyId === req.id}
                          onClick={dispatchConnectCode}
                          title={
                            canSendCode
                              ? 'Dispatch Private Campus Connect Code via Gmail'
                              : 'Waiting for applicant to verify 6-digit Gmail OTP'
                          }
                          className={`inline-flex items-center gap-1 whitespace-nowrap rounded-lg px-3 py-1.5 text-[11px] font-semibold text-white disabled:cursor-not-allowed disabled:opacity-45 ${
                            canSendCode ? 'bg-emerald-600 hover:bg-emerald-700' : 'bg-slate-400 dark:bg-slate-700'
                          }`}
                        >
                          <Send className="h-3.5 w-3.5" />
                          <span>
                            {codeSendBusyId === req.id
                              ? 'Sending Code...'
                              : req.status === 'CONNECT_CODE_SENT'
                              ? 'Resend Connect Code'
                              : 'Send Connect Code via Gmail'}
                          </span>
                        </button>
                        <button
                          type="button"
                          onClick={async () => {
                            await updateRecord('privateCampusJoinRequests', req.id, {
                              status: 'DECLINED',
                              reviewNotes: `Declined by ${user.displayName}.`,
                            });
                            await logAuditEvent({
                              actorId: user.uid,
                              actorName: user.displayName,
                              actorRole: user.role,
                              action: 'DECLINE_PRIVATE_CAMPUS_REQUEST',
                              targetCollection: 'privateCampusJoinRequests',
                              targetId: req.id,
                              details: `Declined private campus verification request from ${req.applicantEmail}`,
                            });
                            notify(`Declined verification request from ${req.applicantEmail}.`, 'info');
                          }}
                          className="inline-flex items-center gap-1 whitespace-nowrap rounded-lg border border-rose-200 px-2.5 py-1.5 text-[11px] font-semibold text-rose-700 hover:bg-rose-50 dark:border-rose-900/50 dark:text-rose-300"
                        >
                          <XCircle className="h-3.5 w-3.5" />
                          <span>Decline</span>
                        </button>
                      </div>
                    )}
                  </div>
                );
              })}
              {privateCampusRequests.length === 0 && (
                <p className="py-3 text-center text-xs text-slate-400">
                  No private campus Gmail verification requests yet.
                </p>
              )}
            </div>
          </div>

          {/* Per-Email AI Studio Priorities & Privileges Matrix */}
          <div className="rounded-2xl border border-slate-200 bg-white p-5 dark:border-slate-800 dark:bg-slate-900">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <div className="flex items-center gap-2">
                <Sparkles className={`h-4 w-4 ${palette.primaryText}`} />
                <h3 className="font-display text-base font-bold text-slate-900 dark:text-white">
                  Per-Email AI Studio Priorities &amp; Feature Matrix ({aiPrivileges.length})
                </h3>
              </div>
              <span className="text-[11px] text-slate-500">
                Enforced server-side on every Gemini request &amp; Top AI Command Bar
              </span>
            </div>

            <form onSubmit={handleSaveAiPrivilege} className="mt-4 space-y-3 rounded-xl border border-slate-200/80 bg-slate-50/70 p-4 text-xs dark:border-slate-800 dark:bg-slate-950/60">
              <div className="grid gap-2.5 sm:grid-cols-4">
                <select
                  value=""
                  onChange={(e) => {
                    if (e.target.value) setPrivEmail(e.target.value);
                  }}
                  className="rounded-xl border border-slate-200 bg-white px-3 py-2 dark:border-slate-700 dark:bg-slate-900"
                >
                  <option value="">Quick-pick campus user...</option>
                  {allUsers.map((u) => (
                    <option key={u.uid} value={u.email}>
                      {u.displayName} ({u.email})
                    </option>
                  ))}
                </select>
                <input
                  required
                  type="email"
                  value={privEmail}
                  onChange={(e) => setPrivEmail(e.target.value)}
                  placeholder="User email (e.g. teacher@school.edu)"
                  className="sm:col-span-2 rounded-xl border border-slate-200 bg-white px-3 py-2 dark:border-slate-700 dark:bg-slate-900"
                />
                <select
                  value={privTier}
                  onChange={(e) => setPrivTier(e.target.value as AIPriorityTier)}
                  className="rounded-xl border border-slate-200 bg-white px-3 py-2 font-semibold dark:border-slate-700 dark:bg-slate-900"
                >
                  <option value="EXECUTIVE">Tier: EXECUTIVE</option>
                  <option value="PRIORITY">Tier: PRIORITY</option>
                  <option value="STANDARD">Tier: STANDARD</option>
                  <option value="LIMITED">Tier: LIMITED</option>
                  <option value="BLOCKED">Tier: BLOCKED</option>
                </select>
                <select
                  value={privThinking}
                  onChange={(e) => setPrivThinking(e.target.value as AIThinkingTier)}
                  className="rounded-xl border border-slate-200 bg-white px-3 py-2 dark:border-slate-700 dark:bg-slate-900"
                >
                  <option value="HIGH">Reasoning: HIGH</option>
                  <option value="MEDIUM">Reasoning: MEDIUM</option>
                  <option value="LOW">Reasoning: LOW</option>
                </select>
                <input
                  type="number"
                  min={1}
                  max={60}
                  value={privRpm}
                  onChange={(e) => setPrivRpm(Number(e.target.value))}
                  placeholder="Req/min"
                  className="rounded-xl border border-slate-200 bg-white px-3 py-2 dark:border-slate-700 dark:bg-slate-900"
                />
                <input
                  value={privNotes}
                  onChange={(e) => setPrivNotes(e.target.value)}
                  placeholder="Optional admin policy note..."
                  className="sm:col-span-2 rounded-xl border border-slate-200 bg-white px-3 py-2 dark:border-slate-700 dark:bg-slate-900"
                />
              </div>

              <div className="flex flex-wrap items-center justify-between gap-3">
                <div className="flex flex-wrap gap-3 text-[11px] font-medium text-slate-700 dark:text-slate-300">
                  <label className="flex items-center gap-1.5">
                    <input type="checkbox" checked={privTutor} onChange={(e) => setPrivTutor(e.target.checked)} />
                    <span>AI Tutor</span>
                  </label>
                  <label className="flex items-center gap-1.5">
                    <input type="checkbox" checked={privDiagram} onChange={(e) => setPrivDiagram(e.target.checked)} />
                    <span>SVG Diagrams</span>
                  </label>
                  <label className="flex items-center gap-1.5">
                    <input type="checkbox" checked={privTeacherAst} onChange={(e) => setPrivTeacherAst(e.target.checked)} />
                    <span>Staff Studio</span>
                  </label>
                  <label className="flex items-center gap-1.5">
                    <input type="checkbox" checked={privQuiz} onChange={(e) => setPrivQuiz(e.target.checked)} />
                    <span>Quiz Builder</span>
                  </label>
                  <label className="flex items-center gap-1.5">
                    <input type="checkbox" checked={privDocExport} onChange={(e) => setPrivDocExport(e.target.checked)} />
                    <span>Docs Export</span>
                  </label>
                </div>
                <button
                  type="submit"
                  disabled={savingPrivilege}
                  className={`inline-flex items-center gap-1.5 rounded-xl px-4 py-2 font-semibold text-white disabled:opacity-50 ${palette.primaryBg}`}
                >
                  <Plus className="h-3.5 w-3.5" />
                  <span>{savingPrivilege ? 'Saving Rule...' : 'Save Per-Email Privilege'}</span>
                </button>
              </div>
            </form>

            <div className="mt-3 space-y-2 text-xs">
              {aiPrivileges.map((rule) => (
                <div
                  key={rule.id}
                  className="flex flex-wrap items-center justify-between gap-3 rounded-xl border border-slate-200/80 px-3.5 py-2.5 dark:border-slate-800"
                >
                  <div className="min-w-0">
                    <div className="flex flex-wrap items-center gap-2">
                      <span className="font-mono font-semibold text-slate-900 dark:text-white">{rule.email}</span>
                      <span className="font-mono text-[10px] font-bold text-blue-700 dark:text-blue-400">
                        {rule.priorityTier} · {rule.thinkingTier} · {rule.maxRequestsPerMinute}/min
                      </span>
                    </div>
                    <div className="mt-0.5 text-[11px] text-slate-500">
                      {[
                        rule.allowTutor ? 'Tutor' : null,
                        rule.allowDiagramSvg ? 'Diagrams' : null,
                        rule.allowTeacherAssistant ? 'Staff Studio' : null,
                        rule.allowQuizBuilder ? 'Quiz Builder' : null,
                        rule.allowDocExport ? 'Docs Export' : null,
                      ]
                        .filter(Boolean)
                        .join(' · ') || 'No capabilities enabled'}
                      {rule.notes ? ` · ${rule.notes}` : ''}
                    </div>
                  </div>
                  <div className="flex items-center gap-2">
                    <button
                      type="button"
                      onClick={() => {
                        setPrivEmail(rule.email);
                        setPrivTier(rule.priorityTier);
                        setPrivThinking(rule.thinkingTier);
                        setPrivRpm(rule.maxRequestsPerMinute);
                        setPrivTutor(rule.allowTutor);
                        setPrivDiagram(rule.allowDiagramSvg);
                        setPrivTeacherAst(rule.allowTeacherAssistant);
                        setPrivQuiz(rule.allowQuizBuilder);
                        setPrivDocExport(rule.allowDocExport);
                        setPrivNotes(rule.notes || '');
                      }}
                      className="rounded-lg border border-slate-200 px-2.5 py-1 text-[11px] font-semibold hover:bg-slate-50 dark:border-slate-700 dark:hover:bg-slate-800"
                    >
                      Edit
                    </button>
                    <button
                      type="button"
                      onClick={async () => {
                        await deleteRecord('aiPrivileges', rule.id);
                        notify(`Removed custom AI privilege rule for ${rule.email}.`, 'info');
                      }}
                      className="text-slate-400 hover:text-rose-600"
                      aria-label={`Delete privilege rule for ${rule.email}`}
                    >
                      <Trash2 className="h-3.5 w-3.5" />
                    </button>
                  </div>
                </div>
              ))}
              {aiPrivileges.length === 0 && (
                <p className="py-3 text-center text-xs text-slate-400">
                  No per-email AI privilege overrides configured yet. Add an email rule above to customize priorities &amp; quotas.
                </p>
              )}
            </div>
          </div>

          {/* Admin-Enrolled Parent Home Accounts (Child-Scoped Read Access) */}
          <div className="rounded-2xl border border-slate-200 bg-white p-5 dark:border-slate-800 dark:bg-slate-900">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <div className="flex items-center gap-2">
                <Shield className={`h-4 w-4 ${palette.primaryText}`} />
                <h3 className="font-display text-base font-bold text-slate-900 dark:text-white">
                  Admin-Enrolled Parent Home Accounts ({parentEnrollments.length})
                </h3>
              </div>
              <span className="text-[11px] text-slate-500">
                Strict read-only guardian access scoped only to linked children
              </span>
            </div>

            <form
              ref={parentFormRef}
              onSubmit={handleSaveParentEnrollment}
              className="mt-4 space-y-3 rounded-xl border border-slate-200/80 bg-slate-50/70 p-4 text-xs dark:border-slate-800 dark:bg-slate-950/60"
            >
              <div className="grid gap-2.5 sm:grid-cols-3">
                <input
                  required
                  type="email"
                  value={parentEmail}
                  onChange={(e) => setParentEmail(e.target.value)}
                  placeholder="Parent home email (e.g. parent@gmail.com)"
                  className="rounded-xl border border-slate-200 bg-white px-3 py-2 dark:border-slate-700 dark:bg-slate-900"
                />
                <input
                  value={parentDisplayName}
                  onChange={(e) => setParentDisplayName(e.target.value)}
                  placeholder="Parent / Guardian Full Name"
                  className="rounded-xl border border-slate-200 bg-white px-3 py-2 dark:border-slate-700 dark:bg-slate-900"
                />
                <select
                  value={parentSchoolId}
                  onChange={(e) => {
                    setParentSchoolId(e.target.value);
                    setParentLinkedIds([]);
                  }}
                  className="rounded-xl border border-slate-200 bg-white px-3 py-2 dark:border-slate-700 dark:bg-slate-900"
                >
                  <option value="">
                    {schools.length > 0 ? 'Select Partner Campus...' : 'Auto-assign Flagship Campus'}
                  </option>
                  {schools.map((s) => (
                    <option key={s.id} value={s.id}>
                      {s.name} ({s.code})
                    </option>
                  ))}
                </select>
              </div>

              <div>
                <div className="mb-1.5 text-[11px] font-semibold text-slate-600 dark:text-slate-300">
                  Link Student Profile(s) — Optional now, add or edit anytime ({parentLinkedIds.length} selected):
                </div>
                <div className="grid max-h-36 gap-1.5 overflow-y-auto rounded-xl border border-slate-200 bg-white p-2.5 sm:grid-cols-2 lg:grid-cols-3 dark:border-slate-800 dark:bg-slate-900">
                  {enrollableStudents.map((stu) => {
                    const checked = parentLinkedIds.includes(stu.uid);
                    return (
                      <label
                        key={stu.uid}
                        className={`flex cursor-pointer items-center gap-2 rounded-lg border px-2.5 py-1.5 text-[11px] transition ${
                          checked
                            ? 'border-purple-400 bg-purple-50 text-purple-900 dark:border-purple-700 dark:bg-purple-950/40 dark:text-purple-200'
                            : 'border-slate-200/70 text-slate-700 hover:bg-slate-50 dark:border-slate-800 dark:text-slate-300 dark:hover:bg-slate-800/60'
                        }`}
                      >
                        <input
                          type="checkbox"
                          checked={checked}
                          onChange={() =>
                            setParentLinkedIds((prev) =>
                              prev.includes(stu.uid)
                                ? prev.filter((id) => id !== stu.uid)
                                : [...prev, stu.uid]
                            )
                          }
                        />
                        <span className="truncate font-semibold">{stu.displayName}</span>
                        {stu.gradeLevel && (
                          <span className="ml-auto shrink-0 font-mono text-[10px] text-slate-400">
                            {stu.gradeLevel}
                          </span>
                        )}
                      </label>
                    );
                  })}
                  {enrollableStudents.length === 0 && (
                    <p className="col-span-full py-2 text-center text-[11px] text-slate-400">
                      No active student accounts matched for this campus yet. You can still enroll this parent email now and link students once they join.
                    </p>
                  )}
                </div>
              </div>

              <div className="flex flex-wrap items-center justify-end gap-2">
                {editingParentEmail && (
                  <button
                    type="button"
                    onClick={() => {
                      setEditingParentEmail(null);
                      setParentEmail('');
                      setParentDisplayName('');
                      setParentLinkedIds([]);
                    }}
                    className="rounded-xl border border-slate-200 bg-white px-3.5 py-2 text-xs font-semibold text-slate-600 hover:bg-slate-50 dark:border-slate-700 dark:bg-slate-900 dark:text-slate-300"
                  >
                    Cancel Edit
                  </button>
                )}
                <button
                  type="submit"
                  disabled={savingParent}
                  className={`inline-flex items-center gap-1.5 rounded-xl px-4 py-2 font-semibold text-white disabled:opacity-50 ${palette.primaryBg}`}
                >
                  <Plus className="h-3.5 w-3.5" />
                  <span>
                    {savingParent
                      ? 'Saving Parent...'
                      : editingParentEmail
                      ? 'Update Parent & Student Links'
                      : 'Enroll Parent Account'}
                  </span>
                </button>
              </div>
            </form>

            <div className="mt-3 space-y-2 text-xs">
              {parentEnrollments.map((pe) => (
                <div
                  key={pe.id}
                  className="flex flex-wrap items-center justify-between gap-3 rounded-xl border border-slate-200/80 px-3.5 py-2.5 dark:border-slate-800"
                >
                  <div className="min-w-0 flex-1">
                    <div className="flex flex-wrap items-center gap-2">
                      <span className="font-semibold text-slate-900 dark:text-white">
                        {pe.parentDisplayName}
                      </span>
                      <span className="font-mono text-[11px] text-slate-500">({pe.parentEmail})</span>
                      <span
                        className={`font-mono text-[10px] font-bold ${
                          pe.status === 'ACTIVE'
                            ? 'text-emerald-600 dark:text-emerald-400'
                            : 'text-rose-600 dark:text-rose-400'
                        }`}
                      >
                        {pe.status}
                      </span>
                    </div>
                    <div className="mt-0.5 text-[11px] text-slate-500">
                      {pe.schoolName} ·{' '}
                      {(pe.linkedStudentSummaries || []).length > 0
                        ? `Linked: ${(pe.linkedStudentSummaries || [])
                            .map((s) => `${s.studentName}${s.gradeLevel ? ` (${s.gradeLevel})` : ''}`)
                            .join(', ')}`
                        : 'Pending child link — click Link Students anytime'}
                    </div>
                  </div>
                  <div className="flex shrink-0 items-center gap-2">
                    <button
                      type="button"
                      onClick={() => {
                        setEditingParentEmail(pe.parentEmail);
                        setParentEmail(pe.parentEmail);
                        setParentDisplayName(pe.parentDisplayName || '');
                        setParentSchoolId(pe.schoolId || user.schoolId || schools[0]?.id || '');
                        setParentLinkedIds(pe.linkedStudentIds || []);
                        parentFormRef.current?.scrollIntoView({ behavior: 'smooth', block: 'center' });
                      }}
                      className="rounded-lg border border-slate-200 px-2.5 py-1 text-[11px] font-semibold text-slate-700 hover:bg-slate-50 dark:border-slate-700 dark:text-slate-200 dark:hover:bg-slate-800"
                    >
                      Link Students
                    </button>
                    <button
                      type="button"
                      onClick={async () => {
                        await revokeParentEnrollment(user, pe);
                        notify(
                          `${pe.status === 'REVOKED' ? 'Reactivated' : 'Revoked'} parent access for ${pe.parentEmail}.`,
                          'info'
                        );
                      }}
                      className={`rounded-lg border px-2.5 py-1 text-[11px] font-semibold ${
                        pe.status === 'REVOKED'
                          ? 'border-emerald-200 text-emerald-700 hover:bg-emerald-50 dark:border-emerald-800 dark:text-emerald-300'
                          : 'border-rose-200 text-rose-700 hover:bg-rose-50 dark:border-rose-900/50 dark:text-rose-300'
                      }`}
                    >
                      {pe.status === 'REVOKED' ? 'Reactivate' : 'Revoke Access'}
                    </button>
                  </div>
                </div>
              ))}
              {parentEnrollments.length === 0 && (
                <p className="py-3 text-center text-xs text-slate-400">
                  No parent home accounts enrolled yet. Enroll any parent email above to grant guardian access.
                </p>
              )}
            </div>
          </div>

          <div className="rounded-2xl border border-slate-200 bg-white p-5 dark:border-slate-800 dark:bg-slate-900">
            <div className="overflow-x-auto">
              <table className="w-full min-w-[780px] text-left text-xs">
                <thead>
                  <tr className="border-b border-slate-200 text-slate-500 dark:border-slate-800">
                    <th className="py-2 pr-3 font-semibold">User</th>
                    <th className="py-2 pr-3 font-semibold">Email</th>
                    <th className="py-2 pr-3 font-semibold">Partner School</th>
                    <th className="py-2 pr-3 font-semibold">Role</th>
                    <th className="py-2 pr-3 font-semibold">Status</th>
                    <th className="py-2 font-semibold">Counselor & Actions</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-100 dark:divide-slate-800">
                  {allUsers.map((u) => {
                    const isVerifiedCounselor = counselorIds.has(u.uid);
                    const isTrustedIt = u.role === 'MANAGER' || trustedItIds.has(u.uid);
                    const isPrimaryBootstrap =
                      u.email.trim().toLowerCase() === PRIMARY_ROLE_APPROVER_EMAIL;
                    return (
                      <tr key={u.uid}>
                        <td className="py-3 pr-3 font-semibold text-slate-900 dark:text-white">
                          <div className="flex items-center gap-2">
                            <span className="flex h-6 w-6 shrink-0 items-center justify-center rounded-full bg-slate-100 text-[10px] font-bold text-slate-700 dark:bg-slate-800 dark:text-slate-200">
                              {(u.displayName || u.email || 'U').slice(0, 1).toUpperCase()}
                            </span>
                            <span>{u.displayName}</span>
                          </div>
                        </td>
                        <td className="py-3 pr-3 font-mono text-[11px] text-slate-600 dark:text-slate-300">
                          {u.email}
                        </td>
                        <td className="py-3 pr-3">
                          <select
                            value={u.schoolId || ''}
                            onChange={(e) => handleSchoolChange(u, e.target.value)}
                            className="max-w-[180px] rounded-lg border border-slate-200 bg-white px-2 py-1 dark:border-slate-700 dark:bg-slate-950"
                          >
                            <option value="">No Partner School (Unassigned)</option>
                            {schools.map((s) => (
                              <option key={s.id} value={s.id}>
                                {s.name}
                              </option>
                            ))}
                          </select>
                        </td>
                        <td className="py-3 pr-3">
                          <select
                            value={u.role}
                            onChange={(e) => handleRoleChange(u, e.target.value as UserRole)}
                            className="rounded-lg border border-slate-200 bg-white px-2 py-1 dark:border-slate-700 dark:bg-slate-950"
                          >
                            <option value="STUDENT">STUDENT</option>
                            <option value="TEACHER">TEACHER</option>
                            <option value="PARENT">PARENT</option>
                            <option value="ADMINISTRATOR">ADMINISTRATOR</option>
                            <option value="MANAGER">MANAGER</option>
                          </select>
                        </td>
                        <td className="py-3 pr-3">
                          <select
                            value={u.status}
                            onChange={(e) => handleStatusChange(u, e.target.value as AccountStatus)}
                            className="rounded-lg border border-slate-200 bg-white px-2 py-1 dark:border-slate-700 dark:bg-slate-950"
                          >
                            <option value="ACTIVE">ACTIVE</option>
                            <option value="SUSPENDED">SUSPENDED</option>
                            <option value="PENDING">PENDING</option>
                          </select>
                        </td>
                        <td className="py-3">
                          <div className="flex flex-wrap items-center gap-1.5">
                            {isTrustedIt ? (
                              <>
                                <span className="rounded-md border border-indigo-200 bg-indigo-50 px-2 py-1 text-[10px] font-semibold text-indigo-700 dark:border-indigo-800 dark:bg-indigo-950/40 dark:text-indigo-300 whitespace-nowrap shrink-0">
                                  {isPrimaryBootstrap ? 'Primary Admin' : 'Trusted IT'}
                                </span>
                                {!isPrimaryBootstrap && u.uid !== user.uid && (
                                  <button
                                    type="button"
                                    onClick={() => {
                                      askConfirm({
                                        title: 'Revoke Trusted IT Manager Access',
                                        description: `Remove Manager Portal clearance from ${u.displayName} (${u.email})? They will be reassigned to ${u.schoolId ? 'ADMINISTRATOR' : 'TEACHER'}.`,
                                        confirmLabel: 'Revoke Trusted IT',
                                        variant: 'danger',
                                        onConfirm: async () => {
                                          await revokeTrustedItAccess(
                                            user,
                                            u,
                                            u.schoolId ? 'ADMINISTRATOR' : 'TEACHER'
                                          );
                                          notify(`Revoked Trusted IT clearance for ${u.displayName}.`, 'info');
                                        },
                                      });
                                    }}
                                    className="inline-flex items-center gap-1 whitespace-nowrap shrink-0 rounded-lg border border-rose-200 px-2 py-1 text-[11px] font-semibold text-rose-700 hover:bg-rose-50 dark:border-rose-900/50 dark:text-rose-300 dark:hover:bg-rose-950/30"
                                  >
                                    <span>Revoke IT</span>
                                  </button>
                                )}
                              </>
                            ) : (
                              <button
                                type="button"
                                onClick={() => {
                                  askConfirm({
                                    title: 'Grant Trusted IT Manager Clearance',
                                    description: `Grant ${u.displayName} (${u.email}) access to the Manager Portal and Manager Terminal?`,
                                    confirmLabel: 'Grant Trusted IT',
                                    onConfirm: async () => {
                                      await grantTrustedItAccess(user, u, 'TRUSTED_IT');
                                      notify(`Granted Trusted IT clearance to ${u.displayName}.`, 'success');
                                    },
                                  });
                                }}
                                className="inline-flex items-center gap-1 whitespace-nowrap shrink-0 rounded-lg border border-indigo-200 px-2.5 py-1 text-[11px] font-semibold text-indigo-700 hover:bg-indigo-50 dark:border-indigo-800 dark:text-indigo-300 dark:hover:bg-indigo-950/30"
                              >
                                <Shield className="h-3 w-3" />
                                <span>Make Trusted IT</span>
                              </button>
                            )}
                            {isVerifiedCounselor ? (
                              <>
                                <span className="rounded-md border border-emerald-200 bg-emerald-50 px-2 py-1 text-[10px] font-semibold text-emerald-700 dark:border-emerald-800 dark:bg-emerald-950/40 dark:text-emerald-300 whitespace-nowrap shrink-0">
                                  Verified Counselor
                                </span>
                                <button
                                  type="button"
                                  onClick={() => handleRevokeCounselor(u)}
                                  className="inline-flex items-center gap-1 whitespace-nowrap shrink-0 rounded-lg border border-rose-200 px-2.5 py-1 text-[11px] font-semibold text-rose-700 hover:bg-rose-50 dark:border-rose-900/50 dark:text-rose-300 dark:hover:bg-rose-950/30"
                                >
                                  <span>Revoke</span>
                                </button>
                              </>
                            ) : (
                              <button
                                type="button"
                                onClick={() => handleGrantCounselor(u)}
                                className="inline-flex items-center gap-1 whitespace-nowrap shrink-0 rounded-lg border border-slate-200 px-2.5 py-1 text-[11px] font-semibold hover:bg-slate-50 dark:border-slate-700 dark:hover:bg-slate-800"
                              >
                                <UserCog className="h-3 w-3" />
                                <span>Make Counselor</span>
                              </button>
                            )}
                          </div>
                        </td>
                      </tr>
                    );
                  })}
                </tbody>
              </table>
            </div>
          </div>
        </>
      )}

      {section === 'academics' && (
        <>
          <TabHeroBanner
            scene="academics"
            eyebrow="Academic Structure · Curriculum Terms"
            title="Academic Years, Terms & Subjects"
            subtitle="Configure EduPulse Inter-School curriculum structure or seed starter partner school resources"
            actions={
              <button
                type="button"
                disabled={seeding}
                onClick={handleSeedStarterData}
                className={`inline-flex items-center gap-1.5 rounded-xl px-4 py-2 text-xs font-semibold text-white disabled:opacity-50 ${palette.primaryBg}`}
              >
                <Database className="h-3.5 w-3.5" />
                <span>{seeding ? 'Seeding Network...' : 'Seed Starter EduPulse Network Data'}</span>
              </button>
            }
          />

          <div className="grid gap-6 lg:grid-cols-2">
            <form
              onSubmit={async (e) => {
                e.preventDefault();
                await createRecord('academicYears', {
                  name: ayName,
                  startDate: ayStart,
                  endDate: ayEnd,
                  isCurrent: true,
                  createdBy: user.uid,
                });
                notify('Academic year added.', 'success');
              }}
              className="space-y-3 rounded-2xl border border-slate-200 bg-white p-5 text-xs dark:border-slate-800 dark:bg-slate-900"
            >
              <h3 className="font-display text-base font-bold text-slate-900 dark:text-white">
                Academic Years ({academicYears.length}) · Terms ({terms.length})
              </h3>
              <div className="grid grid-cols-3 gap-2">
                <input
                  value={ayName}
                  onChange={(e) => setAyName(e.target.value)}
                  className="rounded-xl border border-slate-200 px-3 py-2 dark:border-slate-700 dark:bg-slate-950"
                />
                <input
                  type="date"
                  value={ayStart}
                  onChange={(e) => setAyStart(e.target.value)}
                  className="rounded-xl border border-slate-200 px-3 py-2 dark:border-slate-700 dark:bg-slate-950"
                />
                <input
                  type="date"
                  value={ayEnd}
                  onChange={(e) => setAyEnd(e.target.value)}
                  className="rounded-xl border border-slate-200 px-3 py-2 dark:border-slate-700 dark:bg-slate-950"
                />
              </div>
              <button type="submit" className={`rounded-xl px-4 py-2 font-semibold text-white ${palette.primaryBg}`}>
                Add Academic Year
              </button>
              <div className="space-y-1.5 pt-2">
                {academicYears.map((y) => (
                  <div key={y.id} className="rounded-lg bg-slate-50 px-3 py-2 dark:bg-slate-950">
                    <strong>{y.name}</strong> ({y.startDate} to {y.endDate})
                  </div>
                ))}
              </div>
            </form>

            <form
              onSubmit={async (e) => {
                e.preventDefault();
                if (!subjCode.trim() || !subjName.trim()) return;
                await createRecord('subjects', {
                  code: subjCode.trim().toUpperCase(),
                  name: subjName.trim(),
                  department: subjDept,
                  createdBy: user.uid,
                });
                setSubjCode('');
                setSubjName('');
                notify('Subject created.', 'success');
              }}
              className="space-y-3 rounded-2xl border border-slate-200 bg-white p-5 text-xs dark:border-slate-800 dark:bg-slate-900"
            >
              <h3 className="font-display text-base font-bold text-slate-900 dark:text-white">
                Curriculum Subjects ({subjects.length})
              </h3>
              <div className="grid grid-cols-3 gap-2">
                <input
                  required
                  value={subjCode}
                  onChange={(e) => setSubjCode(e.target.value)}
                  placeholder="Code (PHY-201)"
                  className="rounded-xl border border-slate-200 px-3 py-2 dark:border-slate-700 dark:bg-slate-950"
                />
                <input
                  required
                  value={subjName}
                  onChange={(e) => setSubjName(e.target.value)}
                  placeholder="Subject Name"
                  className="rounded-xl border border-slate-200 px-3 py-2 dark:border-slate-700 dark:bg-slate-950"
                />
                <input
                  value={subjDept}
                  onChange={(e) => setSubjDept(e.target.value)}
                  placeholder="Dept"
                  className="rounded-xl border border-slate-200 px-3 py-2 dark:border-slate-700 dark:bg-slate-950"
                />
              </div>
              <button
                type="submit"
                className={`inline-flex items-center gap-1.5 rounded-xl px-4 py-2 font-semibold text-white ${palette.primaryBg}`}
              >
                <Plus className="h-3.5 w-3.5" />
                <span>Add Subject</span>
              </button>
              <div className="space-y-1.5 pt-2">
                {subjects.map((s) => (
                  <div key={s.id} className="rounded-lg bg-slate-50 px-3 py-2 dark:bg-slate-950">
                    <span className="font-mono font-bold">{s.code}</span> — {s.name} ({s.department})
                  </div>
                ))}
              </div>
            </form>
          </div>
        </>
      )}

      {section === 'reports' && (
        <>
          <TabHeroBanner
            scene="reports"
            eyebrow="Aggregated Metrics · Gemini Briefs"
            title="School-Wide Analytics & AI Operational Insights"
            subtitle="Aggregated metrics only — private StudentWell reflections are never included in operational reports"
            actions={
              canBulkAnalytics ? (
                <div className="flex gap-2">
                  <button
                    type="button"
                    onClick={() =>
                      exportToCsv(
                        `edupulse-network-summary-${todayIso()}.csv`,
                        ['Metric', 'Value'],
                        [
                          ['Total Users', allUsers.length],
                          ['Classes', classes.length],
                          ['Assignments', assignments.length],
                          ['Submissions', submissions.length],
                          ['Attendance Records', attendanceRecords.length],
                          ['Library Catalog', books.length],
                          ['Innovation Projects', projects.length],
                        ]
                      )
                    }
                    className="inline-flex items-center gap-1.5 rounded-xl border border-slate-200 px-3 py-2 text-xs font-semibold dark:border-slate-700"
                  >
                    <Download className="h-3.5 w-3.5" />
                    <span>Export CSV</span>
                  </button>
                  <button
                    type="button"
                    onClick={() => printReportPdf(`EduPulse-Governance-Report-${todayIso()}`)}
                    className="inline-flex items-center gap-1.5 whitespace-nowrap shrink-0 rounded-xl border border-slate-200 px-3 py-2 text-xs font-semibold hover:bg-slate-50 dark:border-slate-700 dark:hover:bg-slate-800"
                  >
                    <Printer className="h-3.5 w-3.5" />
                    <span>Print Executive Report</span>
                  </button>
                </div>
              ) : null
            }
          />

          {!canBulkAnalytics && entitlements && (
            <PaidFeaturePreviewGate
              unlocked={false}
              entitlements={entitlements}
              featureTitle="Bulk CSV/PDF Governance Exports & Executive Analytics"
              featureDescription="Viewing live campus charts remains free. Bulk CSV data exports and printable executive PDF briefs are included in the RWF 50,000/mo plan or 1-Month Free Pilot."
              onRequestUpgrade={onRequestUpgrade}
              onOpenSubscription={onOpenSubscription}
            >
              <div className="rounded-xl border border-slate-200 bg-white p-4 text-xs dark:border-slate-800 dark:bg-slate-900">
                <span className="font-semibold text-slate-900 dark:text-white">
                  Preview: Bulk CSV Export &amp; Printable Executive Report Toolbar
                </span>
              </div>
            </PaidFeaturePreviewGate>
          )}

          <div className="grid gap-6 lg:grid-cols-12">
            <div className="rounded-2xl border border-slate-200 bg-white p-5 lg:col-span-5 dark:border-slate-800 dark:bg-slate-900">
              <h3 className="font-display text-base font-bold text-slate-900 dark:text-white">
                Campus Account Distribution
              </h3>
              <div className="mt-4 h-56 w-full">
                <ResponsiveContainer width="100%" height="100%">
                  <BarChart data={roleBreakdown}>
                    <CartesianGrid strokeDasharray="3 3" vertical={false} />
                    <XAxis dataKey="role" tick={{ fontSize: 11 }} />
                    <YAxis allowDecimals={false} tick={{ fontSize: 11 }} />
                    <Tooltip />
                    <Bar dataKey="count" fill="#1E3A8A" radius={[8, 8, 0, 0]} />
                  </BarChart>
                </ResponsiveContainer>
              </div>
            </div>

            <div className="space-y-3 rounded-2xl border border-slate-200 bg-white p-5 lg:col-span-7 dark:border-slate-800 dark:bg-slate-900">
              <h3 className="font-display text-base font-bold text-slate-900 dark:text-white">
                AI Operational Brief (Server-Side)
              </h3>
              <div className="flex gap-2 text-xs">
                <input
                  value={aiQuestion}
                  onChange={(e) => setAiQuestion(e.target.value)}
                  placeholder="Optional leadership question (e.g. Where should we focus Term 3 support?)"
                  className="flex-1 rounded-xl border border-slate-200 px-3 py-2 dark:border-slate-700 dark:bg-slate-950"
                />
                <button
                  type="button"
                  disabled={aiBusy}
                  onClick={handleGenerateInsights}
                  className={`inline-flex items-center gap-1.5 rounded-xl px-4 py-2 font-semibold text-white disabled:opacity-50 ${palette.primaryBg}`}
                >
                  <Sparkles className="h-3.5 w-3.5" />
                  <span>{aiBusy ? 'Writing...' : 'Analyze Metrics'}</span>
                </button>
              </div>
              <AiWritingStatus
                active={aiBusy}
                writingText={aiWritingText}
                label="Writing executive insights..."
                compact
              />
              <div className="max-h-72 overflow-y-auto rounded-xl border border-slate-200/80 bg-slate-50 p-4 dark:border-slate-800 dark:bg-slate-950">
                {aiInsights ? (
                  <FormattedAiResponse text={aiInsights} compact />
                ) : (
                  <p className="text-xs text-slate-500 dark:text-slate-400">
                    Click Analyze Metrics to generate a concise executive brief from live school counts.
                  </p>
                )}
              </div>
            </div>
          </div>
        </>
      )}

      {section === 'audit' && (
        <div className="space-y-6">
          <TabHeroBanner
            scene="audit_governance"
            eyebrow="Immutable Trace · Compliance Rules"
            title="Governance Audit Logs & Campus Thresholds"
            subtitle="Immutable trace of administrative role changes, result approvals, and policy updates"
            actions={
              <div className="flex items-center gap-2 text-xs">
                <span>Attendance Alert %:</span>
                <input
                  type="number"
                  min={10}
                  max={100}
                  value={thresholdPct}
                  onChange={(e) => setThresholdPct(Number(e.target.value))}
                  className="w-20 rounded-xl border border-slate-200 px-3 py-1.5 dark:border-slate-700 dark:bg-slate-950"
                />
                <button
                  type="button"
                  onClick={handleSaveGovernanceThreshold}
                  className={`rounded-xl px-3.5 py-1.5 font-semibold text-white ${palette.primaryBg}`}
                >
                  Save Policy
                </button>
              </div>
            }
          />

          <div className="rounded-2xl border border-slate-200 bg-white p-5 dark:border-slate-800 dark:bg-slate-900">
            <div className="flex items-center gap-2">
              <Shield className={`h-4 w-4 ${palette.primaryText}`} />
              <h3 className="font-display text-base font-bold text-slate-900 dark:text-white">
                Audit Log Stream ({auditLogs.length})
              </h3>
            </div>
            <div className="mt-3 space-y-2 text-xs">
              {auditLogs.map((log) => (
                <div
                  key={log.id}
                  className="flex flex-wrap items-center justify-between gap-2 rounded-xl border border-slate-200/80 px-3.5 py-2.5 dark:border-slate-800"
                >
                  <div>
                    <span className="font-semibold text-slate-900 dark:text-white">{log.action}</span> ·{' '}
                    <span>{log.details}</span>
                  </div>
                  <span className="font-mono text-[11px] text-slate-500">
                    {log.actorName} ({log.actorRole})
                  </span>
                </div>
              ))}
              {auditLogs.length === 0 && (
                <p className="py-4 text-center text-slate-400">No administrative audit events logged yet.</p>
              )}
            </div>
          </div>
        </div>
      )}

      <FactoryResetSecurityModal
        open={resetSecurityModalMode !== null}
        mode={resetSecurityModalMode || 'reset_flow'}
        user={user}
        notify={notify}
        onPasswordStatusChanged={setResetPasswordConfigured}
        onResetSummaryChange={setResetSummary}
        onClose={() => setResetSecurityModalMode(null)}
      />
    </div>
  );
};
