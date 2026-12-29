import React, { useEffect, useMemo, useRef, useState } from 'react';
import {
  Bell,
  CalendarPlus,
  CheckSquare,
  Copy,
  ExternalLink,
  FileText,
  Film,
  HardDrive,
  ImagePlus,
  Link2,
  ListTodo,
  MessageSquare,
  Pin,
  PinOff,
  Play,
  Plus,
  RefreshCw,
  RotateCw,
  Save,
  Search,
  Send,
  Sparkles,
  StickyNote,
  Trash2,
  Wand2,
  X,
} from 'lucide-react';
import {
  type AiTransportErrorCode,
  authenticatedApiFetch,
  callServerAIStream,
  callServerAIStreamWithResult,
  connectWorkspaceScopes,
  getAiErrorInfo,
} from '../lib/firebase';
import { optimizeScanImageDataUrl } from '../lib/imageOptimizer';
import { formatBytesLabel } from '../lib/fileUpload';
import {
  createPrivateNote,
  createRecord,
  createStudentTodo,
  deletePrivateNote,
  updatePrivateNote,
} from '../lib/firestoreService';
import { computeBufferFingerprint, getBlobFromVault, saveBlobToVault } from '../lib/hopeDriveVault';
import { todayIso } from '../lib/holidays';
import { isPersonalDomain } from '../lib/policyEngine';
import { RolePalette, ToastKind } from '../lib/roleTheme';
import {
  createGoogleTask,
  exportToGoogleDoc,
  pushEventToGoogleCalendar,
} from '../lib/workspace';
import {
  captureVideoPosterAndDuration,
  formatTimecode,
  parseVideoSource,
  type VideoChapterItem,
  type VideoStudyResult,
} from '../lib/videoStudio';
import { PrivateNote, PrivateNoteCategory, UserProfile, UserRole } from '../types/academic';
import { cleanAiPlainText } from '../lib/aiFormat';
import { EDUPULSE_MOTTO } from '../lib/branding';
import { AiWritingStatus } from './AiWritingStatus';
import { FormattedAiResponse } from './FormattedAiResponse';
import { CorporateMemphisCharacterScene, PORTAL_MEMPHIS_FIGURES, PortalMemphisFigure } from './MemphisIllustration';
import { CreateImageStudioPanel } from './modules/CreateImageStudioPanel';
import { VideoStudioPlayer } from './modules/VideoStudioPlayer';
import { InlineVideoPreviewCard, isPreviewableVideoUrl } from './VideoPreviewInline';

interface PortalNoteInspiration {
  tag: string;
  quote: string;
  starterTitle: string;
  starterBody: string;
}

const PORTAL_NOTES_ART: Record<UserRole, { src: string; alt: string; studioLabel: string }> = {
  STUDENT: {
    src: PORTAL_MEMPHIS_FIGURES.STUDENT.src,
    alt: PORTAL_MEMPHIS_FIGURES.STUDENT.alt,
    studioLabel: 'Student Study Notes',
  },
  TEACHER: {
    src: PORTAL_MEMPHIS_FIGURES.TEACHER.src,
    alt: PORTAL_MEMPHIS_FIGURES.TEACHER.alt,
    studioLabel: 'Educator Lesson Notes',
  },
  ADMINISTRATOR: {
    src: PORTAL_MEMPHIS_FIGURES.ADMINISTRATOR.src,
    alt: PORTAL_MEMPHIS_FIGURES.ADMINISTRATOR.alt,
    studioLabel: 'Executive Memo Studio',
  },
  MANAGER: {
    src: PORTAL_MEMPHIS_FIGURES.MANAGER.src,
    alt: PORTAL_MEMPHIS_FIGURES.MANAGER.alt,
    studioLabel: 'Manager Command Notes',
  },
  PARENT: {
    src: PORTAL_MEMPHIS_FIGURES.PARENT.src,
    alt: PORTAL_MEMPHIS_FIGURES.PARENT.alt,
    studioLabel: 'Family Notes Studio',
  },
};

const PORTAL_NOTE_INSPIRATIONS: Record<UserRole, PortalNoteInspiration[]> = {
  STUDENT: [
    {
      tag: 'Active Recall · Empowering Minds',
      quote: 'Turn today’s hardest question into three simple steps you can teach aloud.',
      starterTitle: 'Today’s 3-Step Concept Breakdown',
      starterBody: 'Key Idea:\n\nWhy It Matters:\n\nOne Example to Practice:\n- ',
    },
    {
      tag: 'Growth Habit · Building Trust',
      quote: 'Small daily focus blocks build unshakeable confidence before exam week.',
      starterTitle: 'Evening Revision Focus Plan',
      starterBody: 'Priority Topic (25 min):\nQuestions to Ask My Teacher:\n- ',
    },
    {
      tag: 'Curiosity · Uniting Hearts',
      quote: 'Every error spotted early in your notes is a point earned when it counts.',
      starterTitle: 'Mistake Log & Corrections',
      starterBody: 'What tripped me up:\nCorrect method:\nNext check:',
    },
  ],
  TEACHER: [
    {
      tag: 'Pedagogy · Empowering Minds',
      quote: 'Clarity in one opening hook unlocks curiosity for the entire lesson.',
      starterTitle: 'Lesson Spark & Exit Check',
      starterBody: '5-Minute Opening Question:\nCore Misconception to Address:\nExit Ticket Check:\n- ',
    },
    {
      tag: 'Mentorship · Uniting Hearts',
      quote: 'Timely encouragement helps quiet learners see their own strength.',
      starterTitle: 'Student Feedback & Support Notes',
      starterBody: 'Learner Wins to Celebrate:\nTargeted Scaffolding Next Class:\n- ',
    },
    {
      tag: 'Craft · Building Trust',
      quote: 'Simple, transparent rubrics turn grading feedback into clear next steps.',
      starterTitle: 'Rubric & Assessment Reflection',
      starterBody: 'Skills Mastered by Cohort:\nReteach Focus (10 min):\n- ',
    },
  ],
  ADMINISTRATOR: [
    {
      tag: 'Stewardship · Building Trust',
      quote: 'Quiet accountability and transparent records empower every campus to thrive.',
      starterTitle: 'Campus Priority & Follow-Up Memo',
      starterBody: 'Decision & Rationale:\nOwner & Milestone Date:\nVerification Check:\n- ',
    },
    {
      tag: 'Culture · Uniting Hearts',
      quote: 'When teachers feel heard and families feel welcomed, students flourish.',
      starterTitle: 'Community & Faculty Alignment Brief',
      starterBody: 'Strength to Amplify:\nSupport Needed This Week:\nNext Check-In:',
    },
    {
      tag: 'Vision · Empowering Minds',
      quote: 'Measure what lifts learning, safeguard privacy, and keep every policy humane.',
      starterTitle: 'Campus Academic Governance Note',
      starterBody: 'Compliance / Academic Observation:\nAction Item:\n- ',
    },
  ],
  MANAGER: [
    {
      tag: 'Network Governance · Building Trust',
      quote: 'Clear boundaries and verifiable trails protect every campus in the network.',
      starterTitle: 'Global Network & Trusted IT Briefing',
      starterBody: 'Scope & Schools Affected:\nTerminal / Policy Action:\nVerification Audit:\n- ',
    },
    {
      tag: 'Operations · Empowering Minds',
      quote: 'Proactive infrastructure checks prevent emergencies before term start.',
      starterTitle: 'Trusted IT Health & Quota Review',
      starterBody: 'Quota / Integration Check:\nFollow-Up Owner:\n- ',
    },
  ],
  PARENT: [
    {
      tag: 'Encouragement · Uniting Hearts',
      quote: 'Celebrate effort alongside grades—consistent care builds lifelong resilience.',
      starterTitle: 'Weekly Family Check-In & Wins',
      starterBody: 'Proud Moments This Week:\nGentle Homework Focus:\nQuestion for Teacher:',
    },
    {
      tag: 'Partnership · Building Trust',
      quote: 'Thoughtful notes today make every parent-teacher conversation purposeful.',
      starterTitle: 'Conference & Follow-Up Questions',
      starterBody: 'Strengths Observed at Home:\nTopics to Discuss Together:\n- ',
    },
    {
      tag: 'Routine · Empowering Minds',
      quote: 'A calm evening study rhythm turns homework stress into steady growth.',
      starterTitle: 'Calm Study Routine Plan',
      starterBody: 'Daily Reading / Study Window:\nUpcoming Term Dates:\n- ',
    },
  ],
};

const CATEGORY_OPTIONS: Array<{ value: PrivateNoteCategory; label: string }> = [
  { value: 'QUICK_PAD', label: 'Quick Pad' },
  { value: 'STUDY', label: 'Study Note' },
  { value: 'CLASS_PREP', label: 'Class Prep' },
  { value: 'ADMIN_NOTE', label: 'Private Memo' },
];

type NoteWorkspaceTab = 'editor' | 'chat' | 'schedule' | 'study';

interface NoteImageAttachment {
  id: string;
  kind?: 'image';
  name: string;
  dataUrl: string;
}

interface NoteVideoAttachment {
  id: string;
  kind: 'video';
  name: string;
  sourceType: 'vault' | 'url';
  vaultKey?: string;
  videoUrl?: string;
  mimeType?: string;
  sizeBytes?: number;
  durationSec?: number;
  posterDataUrl?: string;
  captionsVtt?: string;
  chapters?: VideoChapterItem[];
}

interface NoteDiagramAttachment {
  id: string;
  title: string;
  svg: string;
}

interface NoteChatTurn {
  role: 'user' | 'assistant';
  text: string;
  diagramSvg?: string;
  suggestedActions?: string[];
  failed?: boolean;
  errorText?: string;
  errorHint?: string;
  errorCode?: AiTransportErrorCode;
  retryPrompt?: string;
}

interface NoteScheduleBlock {
  title: string;
  date: string;
  time: string;
  category: string;
  notes: string;
  leadMinutes: number;
  recurrence: 'NONE' | 'DAILY' | 'WEEKLY';
}

interface SmartAssistReply {
  assist?: {
    summary: string;
    keyTakeaways: string[];
    flashcards: Array<{ front: string; back: string }>;
    extractedTodos: string[];
  };
}

const ALLOWED_SVG_TAGS = new Set([
  'svg', 'g', 'path', 'rect', 'circle', 'ellipse', 'line', 'polyline', 'polygon',
  'text', 'tspan', 'defs', 'lineargradient', 'radialgradient', 'stop', 'marker',
  'clippath', 'title', 'desc',
]);

const ALLOWED_SVG_ATTRS = new Set([
  'xmlns', 'viewbox', 'width', 'height', 'x', 'y', 'x1', 'y1', 'x2', 'y2', 'cx', 'cy',
  'r', 'rx', 'ry', 'd', 'points', 'fill', 'fill-opacity', 'stroke', 'stroke-width',
  'stroke-dasharray', 'stroke-linecap', 'stroke-linejoin', 'stroke-opacity', 'opacity',
  'transform', 'text-anchor', 'dominant-baseline', 'font-family', 'font-size', 'font-weight',
  'dx', 'dy', 'offset', 'stop-color', 'stop-opacity', 'gradientunits', 'id', 'class',
  'markerwidth', 'markerheight', 'refx', 'refy', 'orient', 'preserveaspectratio',
]);

function sanitizeDiagramSvg(raw: string): string {
  const trimmed = (raw || '').trim();
  if (!trimmed.toLowerCase().includes('<svg')) return '';
  try {
    const parser = new DOMParser();
    const doc = parser.parseFromString(trimmed, 'image/svg+xml');
    if (doc.querySelector('parsererror')) return '';
    const svgRoot = doc.documentElement;
    if (!svgRoot || svgRoot.tagName.toLowerCase() !== 'svg') return '';

    const cleanNode = (node: Element) => {
      const tag = node.tagName.toLowerCase();
      if (!ALLOWED_SVG_TAGS.has(tag)) {
        node.remove();
        return;
      }
      for (const attr of Array.from(node.attributes)) {
        const attrName = attr.name.toLowerCase();
        const attrVal = attr.value.trim();
        // eslint-disable-next-line no-control-regex
        const compact = attrVal.replace(/[\u0000-\u0020]+/g, '').toLowerCase();
        const unsafeValue =
          compact.includes('javascript:') ||
          compact.includes('vbscript:') ||
          compact.includes('data:text/html') ||
          compact.includes('expression(') ||
          (/^url\(/i.test(attrVal) && !/^url\(#[\w-]+\)$/i.test(attrVal));
        if (!ALLOWED_SVG_ATTRS.has(attrName) || attrName.startsWith('on') || unsafeValue) {
          node.removeAttribute(attr.name);
        }
      }
      for (const child of Array.from(node.children)) {
        cleanNode(child);
      }
    };

    cleanNode(svgRoot);
    if (!svgRoot.getAttribute('xmlns')) {
      svgRoot.setAttribute('xmlns', 'http://www.w3.org/2000/svg');
    }
    return new XMLSerializer().serializeToString(svgRoot);
  } catch {
    return '';
  }
}

function svgToSafeImageSrc(svgMarkup: string): string {
  const sanitized = sanitizeDiagramSvg(svgMarkup);
  if (!sanitized) return '';
  return `data:image/svg+xml;charset=utf-8,${encodeURIComponent(sanitized)}`;
}

async function compressNoteImage(file: File): Promise<string> {
  const objectUrl = URL.createObjectURL(file);
  try {
    const img = await new Promise<HTMLImageElement>((resolve, reject) => {
      const el = new Image();
      el.onload = () => resolve(el);
      el.onerror = () => reject(new Error('Could not decode selected image.'));
      el.src = objectUrl;
    });
    const maxDim = 900;
    const scale = Math.min(1, maxDim / Math.max(img.width || maxDim, img.height || maxDim));
    const canvas = document.createElement('canvas');
    canvas.width = Math.max(32, Math.round((img.width || maxDim) * scale));
    canvas.height = Math.max(32, Math.round((img.height || maxDim) * scale));
    const ctx = canvas.getContext('2d');
    if (!ctx) throw new Error('Canvas unavailable on this browser.');
    ctx.fillStyle = '#ffffff';
    ctx.fillRect(0, 0, canvas.width, canvas.height);
    ctx.drawImage(img, 0, 0, canvas.width, canvas.height);

    let out = canvas.toDataURL('image/jpeg', 0.72);
    if (out.length > 52_000) {
      out = canvas.toDataURL('image/jpeg', 0.52);
    }
    if (out.length > 55_000) {
      throw new Error('Image is still too large after compression. Choose a smaller screenshot or photo.');
    }
    return out;
  } finally {
    URL.revokeObjectURL(objectUrl);
  }
}

function escapeHtml(text: string): string {
  return (text || '')
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;');
}

function computeReminderTriggerIso(targetDate: string, timeHm: string, leadMinutes: number): string {
  const safeTime = /^\d{2}:\d{2}$/.test(timeHm.trim()) ? timeHm.trim() : '09:00';
  const dt = new Date(`${targetDate}T${safeTime}:00`);
  if (Number.isNaN(dt.getTime())) {
    return new Date(Date.now() + 30 * 60_000).toISOString();
  }
  return new Date(dt.getTime() - Math.max(0, leadMinutes) * 60_000).toISOString();
}

export const PrivateNotesPadDrawer: React.FC<{
  open: boolean;
  onClose: () => void;
  user: UserProfile;
  palette: RolePalette;
  notes: PrivateNote[];
  notify: (message: string, kind?: ToastKind) => void;
}> = ({ open, onClose, user, palette, notes, notify }) => {
  const imageInputRef = useRef<HTMLInputElement | null>(null);
  const videoInputRef = useRef<HTMLInputElement | null>(null);
  const activeVideoObjectUrlRef = useRef<string | null>(null);
  const [workspaceTab, setWorkspaceTab] = useState<NoteWorkspaceTab>('editor');
  const [searchTerm, setSearchTerm] = useState('');
  const [filterCat, setFilterCat] = useState<'ALL' | PrivateNoteCategory>('ALL');
  const [selectedId, setSelectedId] = useState<string | null>(null);
  const [title, setTitle] = useState('');
  const [content, setContent] = useState('');
  const [category, setCategory] = useState<PrivateNoteCategory>(
    user.role === 'ADMINISTRATOR' || user.role === 'MANAGER'
      ? 'ADMIN_NOTE'
      : user.role === 'TEACHER'
      ? 'CLASS_PREP'
      : 'QUICK_PAD'
  );
  const [subjectTag, setSubjectTag] = useState('');
  const [pinned, setPinned] = useState(false);
  const [saving, setSaving] = useState(false);

  // Media, Video & Diagrams attached inside note
  const [images, setImages] = useState<NoteImageAttachment[]>([]);
  const [videos, setVideos] = useState<NoteVideoAttachment[]>([]);
  const [diagrams, setDiagrams] = useState<NoteDiagramAttachment[]>([]);
  const [uploadingImage, setUploadingImage] = useState(false);
  const [uploadingVideo, setUploadingVideo] = useState(false);
  const [showVideoLinkBar, setShowVideoLinkBar] = useState(false);
  const [videoLinkInput, setVideoLinkInput] = useState('');
  const [videoLinkTitle, setVideoLinkTitle] = useState('');
  const [activeVideoPreview, setActiveVideoPreview] = useState<{
    video: NoteVideoAttachment;
    playableUrl: string;
  } | null>(null);

  // Study AI (Summary, Flip Flashcards, Extracted To-Do)
  const [aiLoading, setAiLoading] = useState(false);
  const [assistWritingText, setAssistWritingText] = useState('');
  const [assistResult, setAssistResult] = useState<SmartAssistReply['assist'] | null>(null);
  const [flippedCardIndices, setFlippedCardIndices] = useState<Record<number, boolean>>({});
  const [showAiImageCreator, setShowAiImageCreator] = useState(false);

  // Notes Chat AI
  const [chatHistory, setChatHistory] = useState<NoteChatTurn[]>([]);
  const [chatInput, setChatInput] = useState('');
  const [chatBusy, setChatBusy] = useState(false);

  // Schedule AI -> Calendar & Bell Reminder
  const [schedulePrompt, setSchedulePrompt] = useState('');
  const [scheduleBusy, setScheduleBusy] = useState(false);
  const [scheduleWritingText, setScheduleWritingText] = useState('');
  const [scheduleSummary, setScheduleSummary] = useState('');
  const [scheduleEvents, setScheduleEvents] = useState<NoteScheduleBlock[]>([]);
  const [addingScheduleIdx, setAddingScheduleIdx] = useState<number | null>(null);

  // Export state
  const [exportingDrive, setExportingDrive] = useState(false);
  const [exportingDocs, setExportingDocs] = useState(false);
  const [exportingTask, setExportingTask] = useState(false);
  const [lastGoogleDocUrl, setLastGoogleDocUrl] = useState<string | null>(null);

  // Role-specific rotating note inspiration + art banner state
  const portalArt = PORTAL_NOTES_ART[user.role] || PORTAL_NOTES_ART.STUDENT;
  const portalInspirations = PORTAL_NOTE_INSPIRATIONS[user.role] || PORTAL_NOTE_INSPIRATIONS.STUDENT;
  const [inspirationIdx, setInspirationIdx] = useState(0);
  const [bannerImgFailed, setBannerImgFailed] = useState(false);
  const activeInspiration = portalInspirations[inspirationIdx % portalInspirations.length];

  const handleApplyInspiration = () => {
    if (!title.trim()) {
      setTitle(activeInspiration.starterTitle);
    }
    const snippet = `${activeInspiration.starterBody}`;
    setContent((prev) => (prev.trim() ? `${prev.trim()}\n\n${snippet}` : snippet));
    setWorkspaceTab('editor');
    notify('Added portal note starter into your private workspace.', 'success');
  };

  const selectedNote = useMemo(
    () => notes.find((n) => n.id === selectedId) || null,
    [notes, selectedId]
  );

  const filteredNotes = useMemo(() => {
    const q = searchTerm.trim().toLowerCase();
    return [...notes]
      .filter((n) => (filterCat === 'ALL' ? true : n.category === filterCat))
      .filter(
        (n) =>
          !q ||
          n.title.toLowerCase().includes(q) ||
          n.content.toLowerCase().includes(q) ||
          (n.subjectTag || '').toLowerCase().includes(q)
      )
      .sort((a, b) => Number(b.pinned) - Number(a.pinned));
  }, [notes, filterCat, searchTerm]);

  useEffect(() => {
    if (!open) return;
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        if (activeVideoPreview) {
          setActiveVideoPreview(null);
          return;
        }
        onClose();
      }
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [open, onClose, activeVideoPreview]);

  useEffect(() => {
    return () => {
      if (activeVideoObjectUrlRef.current) {
        URL.revokeObjectURL(activeVideoObjectUrlRef.current);
        activeVideoObjectUrlRef.current = null;
      }
    };
  }, []);

  const closeVideoPreview = () => {
    if (activeVideoObjectUrlRef.current) {
      URL.revokeObjectURL(activeVideoObjectUrlRef.current);
      activeVideoObjectUrlRef.current = null;
    }
    setActiveVideoPreview(null);
  };

  const serializeMedia = (
    imgList: NoteImageAttachment[] = images,
    vidList: NoteVideoAttachment[] = videos
  ): string => {
    const cleanImages: NoteImageAttachment[] = imgList.map((im) => ({
      id: im.id,
      kind: 'image',
      name: im.name,
      dataUrl: im.dataUrl,
    }));
    const cleanVideos: NoteVideoAttachment[] = vidList.map((v) => ({
      ...v,
      kind: 'video',
      captionsVtt: v.captionsVtt ? v.captionsVtt.slice(0, 6000) : undefined,
      chapters: Array.isArray(v.chapters) ? v.chapters.slice(0, 15) : undefined,
    }));
    let combined: Array<NoteImageAttachment | NoteVideoAttachment> = [
      ...cleanImages,
      ...cleanVideos,
    ];
    let serialized = JSON.stringify(combined);
    if (serialized.length > 176_000) {
      // Trim inline poster previews first so metadata & images never exceed Firestore's 180KB rule
      combined = [
        ...cleanImages,
        ...cleanVideos.map((v) => ({ ...v, posterDataUrl: undefined })),
      ];
      serialized = JSON.stringify(combined);
    }
    return serialized.slice(0, 178_000);
  };
  const serializeDiagrams = (list: NoteDiagramAttachment[]) => JSON.stringify(list).slice(0, 58000);

  const loadNote = (note: PrivateNote) => {
    closeVideoPreview();
    setSelectedId(note.id);
    setTitle(note.title);
    setContent(note.content);
    setCategory(note.category);
    setSubjectTag(note.subjectTag || '');
    setPinned(note.pinned);
    setFlippedCardIndices({});
    setChatHistory([]);
    setScheduleEvents([]);
    setScheduleSummary('');
    setLastGoogleDocUrl(null);

    try {
      const parsedMedia = note.mediaJson
        ? (JSON.parse(note.mediaJson) as Array<NoteImageAttachment | NoteVideoAttachment>)
        : [];
      const arr = Array.isArray(parsedMedia) ? parsedMedia : [];
      setImages(
        arr.filter(
          (m): m is NoteImageAttachment =>
            Boolean(m) && m.kind !== 'video' && Boolean((m as NoteImageAttachment).dataUrl)
        )
      );
      setVideos(
        arr.filter(
          (m): m is NoteVideoAttachment =>
            Boolean(m) && m.kind === 'video' && Boolean((m as NoteVideoAttachment).name)
        )
      );
    } catch {
      setImages([]);
      setVideos([]);
    }

    try {
      const parsedDiagrams = note.diagramsJson
        ? (JSON.parse(note.diagramsJson) as NoteDiagramAttachment[])
        : [];
      setDiagrams(Array.isArray(parsedDiagrams) ? parsedDiagrams.filter((d) => d?.svg) : []);
    } catch {
      setDiagrams([]);
    }

    if (note.aiSummary || note.flashcardsJson) {
      try {
        const cards = note.flashcardsJson
          ? (JSON.parse(note.flashcardsJson) as Array<{ front: string; back: string }>)
          : [];
        setAssistResult({
          summary: note.aiSummary || '',
          keyTakeaways: [],
          flashcards: Array.isArray(cards) ? cards : [],
          extractedTodos: [],
        });
      } catch {
        setAssistResult(null);
      }
    } else {
      setAssistResult(null);
    }
  };

  const resetDraft = () => {
    closeVideoPreview();
    setSelectedId(null);
    setTitle('');
    setContent('');
    setSubjectTag('');
    setPinned(false);
    setImages([]);
    setVideos([]);
    setDiagrams([]);
    setAssistResult(null);
    setFlippedCardIndices({});
    setChatHistory([]);
    setScheduleEvents([]);
    setScheduleSummary('');
    setLastGoogleDocUrl(null);
  };

  const persistAttachmentsIfSelected = async (
    noteId: string,
    nextImages = images,
    nextDiagrams = diagrams,
    nextVideos = videos
  ) => {
    await updatePrivateNote(noteId, {
      mediaJson: serializeMedia(nextImages, nextVideos),
      diagramsJson: serializeDiagrams(nextDiagrams),
    });
  };

  const handleSave = async (e?: React.FormEvent) => {
    if (e) e.preventDefault();
    if (!content.trim()) {
      notify('Write note content before saving.', 'error');
      return;
    }
    setSaving(true);
    try {
      if (selectedId) {
        await updatePrivateNote(selectedId, {
          title: title.trim() || 'Private Note',
          content,
          category,
          pinned,
          subjectTag,
          mediaJson: serializeMedia(images, videos),
          diagramsJson: serializeDiagrams(diagrams),
          ...(assistResult?.summary ? { aiSummary: assistResult.summary } : {}),
          ...(assistResult?.flashcards?.length
            ? { flashcardsJson: JSON.stringify(assistResult.flashcards) }
            : {}),
        });
        notify('Private note updated.', 'success');
      } else {
        const newId = await createPrivateNote(user.uid, {
          title: title.trim() || 'Private Note',
          content,
          category,
          pinned,
          subjectTag,
        });
        if (images.length > 0 || videos.length > 0 || diagrams.length > 0 || assistResult) {
          await updatePrivateNote(newId, {
            ...(images.length > 0 || videos.length > 0
              ? { mediaJson: serializeMedia(images, videos) }
              : {}),
            ...(diagrams.length > 0 ? { diagramsJson: serializeDiagrams(diagrams) } : {}),
            ...(assistResult?.summary ? { aiSummary: assistResult.summary } : {}),
            ...(assistResult?.flashcards?.length
              ? { flashcardsJson: JSON.stringify(assistResult.flashcards) }
              : {}),
          }).catch(() => {});
        }
        setSelectedId(newId);
        notify('Saved to your private notes pad.', 'success');
      }
    } catch (err: unknown) {
      notify(err instanceof Error ? err.message : 'Unable to save note.', 'error');
    } finally {
      setSaving(false);
    }
  };

  const handleDelete = async (noteId: string) => {
    try {
      await deletePrivateNote(noteId);
      if (selectedId === noteId) resetDraft();
      notify('Private note deleted.', 'info');
    } catch (err: unknown) {
      notify(err instanceof Error ? err.message : 'Failed to delete note.', 'error');
    }
  };

  const handlePickImage = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    e.target.value = '';
    if (!file) return;
    if (!file.type.startsWith('image/')) {
      notify('Select a PNG, JPG, or WebP image file.', 'error');
      return;
    }
    if (images.length >= 4) {
      notify('Maximum 4 inline images per private note. Remove one before adding another.', 'error');
      return;
    }
    setUploadingImage(true);
    try {
      const compressed = await compressNoteImage(file);
      const nextImages: NoteImageAttachment[] = [
        ...images,
        {
          id: `img_${Date.now().toString(36)}`,
          kind: 'image',
          name: file.name.slice(0, 60),
          dataUrl: compressed,
        },
      ];
      setImages(nextImages);
      if (selectedId) {
        await persistAttachmentsIfSelected(selectedId, nextImages, diagrams, videos);
      }
      notify(`Inserted image "${file.name}".`, 'success');
    } catch (err: unknown) {
      notify(err instanceof Error ? err.message : 'Could not insert image.', 'error');
    } finally {
      setUploadingImage(false);
    }
  };

  const handleRemoveImage = async (imgId: string) => {
    const next = images.filter((i) => i.id !== imgId);
    setImages(next);
    if (selectedId) {
      await persistAttachmentsIfSelected(selectedId, next, diagrams, videos).catch(() => {});
    }
  };

  const handlePickVideo = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    e.target.value = '';
    if (!file) return;
    const isVideo =
      file.type.startsWith('video/') || /\.(mp4|webm|mov|m4v|ogv)$/i.test(file.name);
    if (!isVideo) {
      notify('Select an MP4, WebM, MOV, or M4V video file.', 'error');
      return;
    }
    if (file.size > 180 * 1024 * 1024) {
      notify('Local note videos must be under 180 MB. Use "Video Link" for larger streams.', 'error');
      return;
    }
    if (videos.length >= 3) {
      notify('Maximum 3 videos per private note. Remove one before adding another.', 'error');
      return;
    }
    setUploadingVideo(true);
    let tempUrl = '';
    try {
      const buffer = await file.arrayBuffer();
      const contentHash = await computeBufferFingerprint(buffer);
      const vaultKey = `note_vid_${Date.now().toString(36)}_${Math.random().toString(36).slice(2, 6)}`;
      const mimeType = file.type || 'video/mp4';
      await saveBlobToVault({
        key: vaultKey,
        name: file.name.slice(0, 120),
        mimeType,
        sizeBytes: buffer.byteLength,
        contentHash,
        buffer,
      });
      tempUrl = URL.createObjectURL(new Blob([buffer], { type: mimeType }));
      const meta = await captureVideoPosterAndDuration(tempUrl).catch(() => ({
        durationSec: 0,
        posterDataUrl: undefined,
      }));
      const vidItem: NoteVideoAttachment = {
        id: `vid_${Date.now().toString(36)}`,
        kind: 'video',
        name: file.name.slice(0, 80),
        sourceType: 'vault',
        vaultKey,
        mimeType,
        sizeBytes: buffer.byteLength,
        durationSec: meta.durationSec || undefined,
        posterDataUrl: meta.posterDataUrl,
        chapters: [],
      };
      const nextVideos = [...videos, vidItem];
      setVideos(nextVideos);
      if (selectedId) {
        await persistAttachmentsIfSelected(selectedId, images, diagrams, nextVideos);
      }
      notify(`Attached video "${file.name}" (${formatBytesLabel(buffer.byteLength)}).`, 'success');
    } catch (err: unknown) {
      notify(err instanceof Error ? err.message : 'Unable to attach video.', 'error');
    } finally {
      if (tempUrl) URL.revokeObjectURL(tempUrl);
      setUploadingVideo(false);
    }
  };

  const handleAddVideoLink = async (e?: React.FormEvent) => {
    if (e) e.preventDefault();
    const cleanUrl = videoLinkInput.trim();
    if (!/^https?:\/\//i.test(cleanUrl)) {
      notify('Enter a valid https:// video link (YouTube, Vimeo, Google Drive, or MP4).', 'error');
      return;
    }
    if (videos.length >= 3) {
      notify('Maximum 3 videos per private note. Remove one before adding another.', 'error');
      return;
    }
    const resolved = parseVideoSource(cleanUrl);
    const vidItem: NoteVideoAttachment = {
      id: `vid_${Date.now().toString(36)}`,
      kind: 'video',
      name: (videoLinkTitle.trim() || resolved.label || 'Embedded Video').slice(0, 80),
      sourceType: 'url',
      videoUrl: cleanUrl,
      posterDataUrl: resolved.thumbnailUrl,
      chapters: [],
    };
    const nextVideos = [...videos, vidItem];
    setVideos(nextVideos);
    setVideoLinkInput('');
    setVideoLinkTitle('');
    setShowVideoLinkBar(false);
    if (selectedId) {
      await persistAttachmentsIfSelected(selectedId, images, diagrams, nextVideos).catch(() => {});
    }
    notify(`Embedded ${resolved.label} in note.`, 'success');
  };

  const handleOpenVideoStudio = async (video: NoteVideoAttachment) => {
    closeVideoPreview();
    if (video.sourceType === 'url' && video.videoUrl) {
      setActiveVideoPreview({ video, playableUrl: video.videoUrl });
      return;
    }
    if (video.vaultKey) {
      const rec = await getBlobFromVault(video.vaultKey);
      if (!rec?.buffer) {
        notify('This local video file is only stored in the browser vault where it was uploaded.', 'error');
        return;
      }
      const objUrl = URL.createObjectURL(
        new Blob([rec.buffer], { type: rec.mimeType || video.mimeType || 'video/mp4' })
      );
      activeVideoObjectUrlRef.current = objUrl;
      setActiveVideoPreview({ video, playableUrl: objUrl });
    }
  };

  const handleRemoveVideo = async (vidId: string) => {
    if (activeVideoPreview?.video.id === vidId) {
      closeVideoPreview();
    }
    const next = videos.filter((v) => v.id !== vidId);
    setVideos(next);
    if (selectedId) {
      await persistAttachmentsIfSelected(selectedId, images, diagrams, next).catch(() => {});
    }
  };

  const handleUpdateVideoMeta = async (
    vidId: string,
    patch: Partial<Pick<NoteVideoAttachment, 'chapters' | 'captionsVtt'>>
  ) => {
    const next = videos.map((v) => (v.id === vidId ? { ...v, ...patch } : v));
    setVideos(next);
    setActiveVideoPreview((prev) =>
      prev && prev.video.id === vidId ? { ...prev, video: { ...prev.video, ...patch } } : prev
    );
    if (selectedId) {
      await persistAttachmentsIfSelected(selectedId, images, diagrams, next).catch(() => {});
    }
  };

  const handleCaptureFrameToNote = async (rawDataUrl: string, timeSec: number) => {
    if (images.length >= 4) {
      notify('Note image limit (4) reached — frame downloaded to your device instead.', 'info');
      return;
    }
    try {
      const compact = await optimizeScanImageDataUrl(rawDataUrl, { maxDim: 896, quality: 0.72 });
      const nextImages: NoteImageAttachment[] = [
        ...images,
        {
          id: `img_${Date.now().toString(36)}`,
          kind: 'image',
          name: `Frame ${formatTimecode(timeSec)}`,
          dataUrl: compact,
        },
      ];
      setImages(nextImages);
      if (selectedId) {
        await persistAttachmentsIfSelected(selectedId, nextImages, diagrams, videos);
      }
      notify(`Attached video frame at ${formatTimecode(timeSec)} to note.`, 'success');
    } catch (err: unknown) {
      notify(err instanceof Error ? err.message : 'Unable to attach captured frame.', 'error');
    }
  };

  const handleSaveVideoStudyToNote = async (study: VideoStudyResult, videoTitle: string) => {
    const chaptersLines = study.chapters
      .map((c) => `- [${formatTimecode(c.timeSec)}] ${c.label}${c.summary ? `: ${c.summary}` : ''}`)
      .join('\n');
    const takeawaysLines = study.studyNotes.map((t) => `- ${t}`).join('\n');
    const block = [
      `Video Study Notes (${videoTitle}):`,
      study.summary,
      chaptersLines ? `\nKey Timestamps:\n${chaptersLines}` : '',
      takeawaysLines ? `\nTakeaways:\n${takeawaysLines}` : '',
    ]
      .filter(Boolean)
      .join('\n');

    const nextContent = content.trim() ? `${content.trim()}\n\n${block}` : block;
    setContent(nextContent);
    if (study.flashcards?.length) {
      setAssistResult({
        summary: study.summary,
        keyTakeaways: study.studyNotes,
        flashcards: study.flashcards,
        extractedTodos: study.suggestedTodos || [],
      });
    }
    if (selectedId) {
      await updatePrivateNote(selectedId, {
        content: nextContent,
        aiSummary: study.summary,
        ...(study.flashcards?.length ? { flashcardsJson: JSON.stringify(study.flashcards) } : {}),
      }).catch(() => {});
    }
    notify('Saved AI Video Summary, timestamps, and flashcards into your note.', 'success');
  };

  const handleInsertDiagram = async (svgRaw: string, diagramTitle = 'AI Concept Diagram') => {
    const clean = sanitizeDiagramSvg(svgRaw);
    if (!clean) {
      notify('No valid SVG diagram returned.', 'error');
      return;
    }
    const nextDiagrams: NoteDiagramAttachment[] = [
      ...diagrams.slice(-2),
      {
        id: `diag_${Date.now().toString(36)}`,
        title: diagramTitle.slice(0, 80),
        svg: clean,
      },
    ];
    setDiagrams(nextDiagrams);
    if (selectedId) {
      await persistAttachmentsIfSelected(selectedId, images, nextDiagrams, videos).catch(() => {});
    }
    notify('Diagram attached to note.', 'success');
  };

  const handleRemoveDiagram = async (diagId: string) => {
    const next = diagrams.filter((d) => d.id !== diagId);
    setDiagrams(next);
    if (selectedId) {
      await persistAttachmentsIfSelected(selectedId, images, next, videos).catch(() => {});
    }
  };

  const handleAttachGeneratedImageToNote = async (imageUrl: string, promptLabel: string) => {
    if (images.length >= 4) {
      notify('Note image limit (4) reached. Remove an attachment first.', 'error');
      return;
    }
    setUploadingImage(true);
    try {
      let rawUrl = imageUrl;
      if (rawUrl.startsWith('http')) {
        const res = await authenticatedApiFetch('/api/ai/open-image-proxy', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ imageUrl: rawUrl }),
        });
        const proxied = (await res.json().catch(() => ({}))) as { dataUrl?: string; error?: string };
        if (!res.ok || !proxied.dataUrl) {
          throw new Error(proxied.error || 'Failed to import generated image for note attachment.');
        }
        rawUrl = proxied.dataUrl;
      }
      const compact = await optimizeScanImageDataUrl(rawUrl, { maxDim: 768, quality: 0.68 });
      const nextImages: NoteImageAttachment[] = [
        ...images,
        {
          id: `img_${Date.now().toString(36)}`,
          kind: 'image',
          name: (promptLabel || 'AI Created Visual').slice(0, 80),
          dataUrl: compact,
        },
      ];
      setImages(nextImages);
      setShowAiImageCreator(false);
      if (selectedId) {
        await persistAttachmentsIfSelected(selectedId, nextImages, diagrams, videos);
      }
      notify('Attached generated AI image to note.', 'success');
    } catch (err: unknown) {
      notify(err instanceof Error ? err.message : 'Unable to attach generated image.', 'error');
    } finally {
      setUploadingImage(false);
    }
  };

  const handleRunSmartAssist = async () => {
    if (content.trim().length < 10) {
      notify('Write at least 10 characters to generate flashcards & tasks.', 'error');
      return;
    }
    setAiLoading(true);
    setAssistWritingText('');
    setWorkspaceTab('study');
    try {
      const res = await callServerAIStreamWithResult<SmartAssistReply>(
        '/api/ai/note-smart-assist',
        {
          title: title.trim() || 'Private Study Note',
          content: content.trim(),
        },
        {
          suppressGlobalVideo: true,
          taskLabel: 'Writing flashcards & takeaways...',
          onWriting: (acc) => setAssistWritingText(acc),
        }
      );
      if (res.assist) {
        setAssistResult(res.assist);
        setFlippedCardIndices({});
        if (selectedId) {
          await updatePrivateNote(selectedId, {
            aiSummary: res.assist.summary,
            flashcardsJson: JSON.stringify(res.assist.flashcards || []),
          }).catch(() => {});
        }
        notify('Study flashcards, takeaways, and To-Do tasks ready.', 'success');
      }
    } catch (err: unknown) {
      notify(err instanceof Error ? err.message : 'AI Note Assist failed.', 'error');
    } finally {
      setAiLoading(false);
    }
  };

  const handleSendNoteChat = async (
    customPrompt?: string,
    mode: 'chat' | 'diagram' = 'chat',
    retryAssistantIdx?: number
  ) => {
    const msg = (customPrompt ?? chatInput).trim();
    if (!msg || chatBusy) return;
    if (!customPrompt && retryAssistantIdx === undefined) setChatInput('');

    let targetAssistantIdx = -1;
    let existingPrefix = '';
    let contextHistory = chatHistory;

    if (
      typeof retryAssistantIdx === 'number' &&
      chatHistory[retryAssistantIdx]?.role === 'assistant'
    ) {
      targetAssistantIdx = retryAssistantIdx;
      existingPrefix = chatHistory[retryAssistantIdx].text || '';
      contextHistory = chatHistory.slice(0, retryAssistantIdx);
      setChatHistory((prev) =>
        prev.map((turn, idx) =>
          idx === targetAssistantIdx
            ? {
                ...turn,
                failed: false,
                errorText: undefined,
                errorHint: undefined,
                errorCode: undefined,
                retryPrompt: msg,
              }
            : turn
        )
      );
    } else {
      const userTurn: NoteChatTurn = { role: 'user', text: msg };
      const assistantPlaceholder: NoteChatTurn = {
        role: 'assistant',
        text: '',
        retryPrompt: msg,
      };
      targetAssistantIdx = chatHistory.length + 1;
      setChatHistory([...chatHistory, userTurn, assistantPlaceholder]);
    }

    setChatBusy(true);

    const wantsDiagram = mode === 'diagram' || /\b(diagram|flowchart|mind ?map|visual|chart|svg)\b/i.test(msg);

    const primaryVideo = videos[0];
    const videoContext = primaryVideo
      ? {
          title: primaryVideo.name,
          durationSec: primaryVideo.durationSec,
          chaptersSummary: (primaryVideo.chapters || [])
            .map((c) => `[${formatTimecode(c.timeSec)}] ${c.label}`)
            .join('; '),
          captionsExcerpt: primaryVideo.captionsVtt ? primaryVideo.captionsVtt.slice(0, 1800) : '',
          sourceUrl: primaryVideo.videoUrl || '',
        }
      : undefined;

    try {
      const rawImg = images[0]?.dataUrl || primaryVideo?.posterDataUrl || '';
      const compactImg = rawImg
        ? await optimizeScanImageDataUrl(rawImg, { maxDim: 896, quality: 0.7 })
        : undefined;

      if (!wantsDiagram) {
        await callServerAIStream(
          '/api/ai/note-chat-stream',
          {
            noteTitle: title.trim() || 'Private Note',
            noteContent: content.trim(),
            message: msg,
            history: contextHistory.slice(-6).map((h) => ({ role: h.role, text: h.text })),
            ...(existingPrefix.trim() ? { continuationPrefix: existingPrefix.trim() } : {}),
            ...(compactImg ? { imageDataUrl: compactImg } : {}),
            ...(videoContext ? { videoContext } : {}),
          },
          {
            suppressGlobalVideo: true,
            taskLabel: 'Writing Notes AI...',
            onDelta: (delta) => {
              if (!delta) return;
              setChatHistory((prev) =>
                prev.map((turn, idx) =>
                  idx === targetAssistantIdx
                    ? {
                        ...turn,
                        text: turn.text + delta,
                        failed: false,
                        errorText: undefined,
                        errorHint: undefined,
                      }
                    : turn
                )
              );
            },
          }
        );
        return;
      }

      const res = await callServerAIStreamWithResult<{
        reply: string;
        suggestedActions?: string[];
        diagramSvg?: string;
      }>(
        '/api/ai/note-chat',
        {
          noteTitle: title.trim() || 'Private Note',
          noteContent: content.trim(),
          message: msg,
          mode,
          history: contextHistory.slice(-8).map((h) => ({ role: h.role, text: h.text })),
          ...(compactImg ? { imageDataUrl: compactImg } : {}),
          ...(videoContext ? { videoContext } : {}),
        },
        {
          suppressGlobalVideo: true,
          taskLabel: 'Writing diagram explanation...',
          onWriting: (acc) => {
            setChatHistory((prev) =>
              prev.map((turn, idx) =>
                idx === targetAssistantIdx ? { ...turn, text: acc, failed: false } : turn
              )
            );
          },
        }
      );

      const cleanDiagram = res.diagramSvg ? sanitizeDiagramSvg(res.diagramSvg) : '';
      setChatHistory((prev) =>
        prev.map((turn, idx) =>
          idx === targetAssistantIdx
            ? {
                ...turn,
                text: res.reply || 'Done.',
                suggestedActions: Array.isArray(res.suggestedActions) ? res.suggestedActions : [],
                diagramSvg: cleanDiagram || undefined,
                failed: false,
                errorText: undefined,
                errorHint: undefined,
                errorCode: undefined,
              }
            : turn
        )
      );
    } catch (err: unknown) {
      const errInfo = getAiErrorInfo(err);
      setChatHistory((prev) =>
        prev.map((turn, idx) =>
          idx === targetAssistantIdx
            ? {
                ...turn,
                failed: true,
                errorText: errInfo.message,
                errorHint: errInfo.hint,
                errorCode: errInfo.code,
                retryPrompt: msg,
              }
            : turn
        )
      );
    } finally {
      setChatBusy(false);
    }
  };

  const handleGenerateSchedule = async (e?: React.FormEvent) => {
    if (e) e.preventDefault();
    if (!content.trim() && !schedulePrompt.trim()) {
      notify('Write a note or enter scheduling instructions first.', 'error');
      return;
    }
    setScheduleBusy(true);
    setScheduleWritingText('');
    try {
      const res = await callServerAIStreamWithResult<{
        schedule?: { summary: string; events: NoteScheduleBlock[] };
      }>(
        '/api/ai/note-schedule',
        {
          noteTitle: title.trim() || 'Study Note Schedule',
          noteContent: content.trim(),
          prompt: schedulePrompt.trim() || undefined,
          today: todayIso(),
        },
        {
          suppressGlobalVideo: true,
          taskLabel: 'Writing schedule plan...',
          onWriting: (acc) => setScheduleWritingText(acc),
        }
      );
      if (res.schedule) {
        setScheduleSummary(res.schedule.summary || '');
        setScheduleEvents(Array.isArray(res.schedule.events) ? res.schedule.events : []);
        notify(`Generated ${res.schedule.events?.length || 0} calendar schedule items.`, 'success');
      }
    } catch (err: unknown) {
      notify(err instanceof Error ? err.message : 'Schedule generator failed.', 'error');
    } finally {
      setScheduleBusy(false);
    }
  };

  const handleAddScheduleBlock = async (
    block: NoteScheduleBlock,
    idx: number,
    alsoGoogle = false
  ) => {
    setAddingScheduleIdx(idx);
    try {
      const safeDate = /^\d{4}-\d{2}-\d{2}$/.test(block.date) ? block.date : todayIso();
      const triggerAtIso = computeReminderTriggerIso(safeDate, block.time, block.leadMinutes || 15);
      await createRecord('calendarNotes', {
        ownerId: user.uid,
        date: safeDate,
        title: block.title.slice(0, 120),
        details: `${block.time} · ${block.notes}`.slice(0, 950),
      });
      await createRecord('calendarReminders', {
        ownerId: user.uid,
        title: block.title.slice(0, 140),
        notes: (block.notes || title || 'Scheduled from Private Notes').slice(0, 800),
        targetDate: safeDate,
        triggerAtIso,
        leadMinutes: Math.max(0, Math.min(10080, Number(block.leadMinutes) || 15)),
        linkedItemType: 'NOTE',
        ...(selectedId ? { linkedItemId: selectedId } : {}),
        channelInApp: true,
        channelBrowser: typeof Notification !== 'undefined' && Notification.permission === 'granted',
        soundEnabled: true,
        ringtone: user.notifPrefs?.bellRingtone || 'brass_school_bell',
        volumePct:
          typeof user.notifPrefs?.bellVolumePct === 'number' ? user.notifPrefs.bellVolumePct : 140,
        repeatUntilDismissed: user.notifPrefs?.bellRepeat ?? true,
        recurrence: block.recurrence || 'NONE',
        status: 'SCHEDULED',
      });
      if (alsoGoogle) {
        try {
          await pushEventToGoogleCalendar({
            summary: block.title,
            date: safeDate,
            time: block.time,
            leadMinutes: block.leadMinutes,
            description: block.notes,
          });
        } catch (gErr: unknown) {
          if (gErr instanceof Error && gErr.message === 'WORKSPACE_AUTH_REQUIRED') {
            await connectWorkspaceScopes('calendar');
            await pushEventToGoogleCalendar({
              summary: block.title,
              date: safeDate,
              time: block.time,
              leadMinutes: block.leadMinutes,
              description: block.notes,
            });
          } else {
            throw gErr;
          }
        }
      }
      notify(
        alsoGoogle
          ? `Added "${block.title}" to Calendar, Bell Alarm & Google Calendar.`
          : `Added "${block.title}" to Calendar & Bell Alarm.`,
        'success'
      );
    } catch (err: unknown) {
      notify(err instanceof Error ? err.message : 'Unable to add scheduled reminder.', 'error');
    } finally {
      setAddingScheduleIdx(null);
    }
  };

  const handleAddToTodo = async (taskTitle: string) => {
    const clean = cleanAiPlainText(taskTitle).trim().slice(0, 180);
    if (!clean) return;
    try {
      if (user.role === 'PARENT') {
        const checklistLine = `- [ ] ${clean}`;
        const updatedContent = content.trim() ? `${content.trim()}\n${checklistLine}` : checklistLine;
        setContent(updatedContent);
        if (selectedId) {
          await updatePrivateNote(selectedId, { content: updatedContent });
        } else {
          await createPrivateNote(user.uid, {
            title: title.trim() || 'Family Action Checklist',
            content: updatedContent,
            category: 'QUICK_PAD',
            pinned: false,
            subjectTag: subjectTag.trim() || undefined,
          });
        }
        notify(`Saved "${clean.slice(0, 42)}" to your Private Parent Notes checklist.`, 'success');
        return;
      }
      await createStudentTodo(user.uid, {
        schoolId: user.schoolId,
        title: clean,
        subjectTag: subjectTag.trim() || undefined,
        priority: 'MEDIUM',
        sourceNoteId: selectedId || undefined,
      });
      notify(`Added "${clean.slice(0, 42)}" to To-Do List.`, 'success');
    } catch (err: unknown) {
      notify(err instanceof Error ? err.message : 'Could not create To-Do item.', 'error');
    }
  };

  const handleExportHopeDrive = async () => {
    if (!content.trim() && images.length === 0 && diagrams.length === 0 && videos.length === 0) {
      notify('Add note text, a visual, or a video before exporting.', 'error');
      return;
    }
    setExportingDrive(true);
    try {
      const safeTitle = (title.trim() || 'Private Study Note').slice(0, 120);
      const bodyParagraphs = escapeHtml(content)
        .split(/\n{2,}/)
        .map((p) => `<p style="margin:0 0 14px;line-height:1.7;">${p.replace(/\n/g, '<br/>')}</p>`)
        .join('');
      const imagesMarkup =
        images.length > 0
          ? `<h2 style="margin:24px 0 12px;font-size:16px;color:#0f172a;">Attached Visuals</h2><div style="display:grid;gap:14px;">${images
              .map(
                (img) =>
                  `<figure style="margin:0;padding:12px;border:1px solid #e2e8f0;border-radius:12px;background:#ffffff;"><img src="${img.dataUrl}" alt="${escapeHtml(img.name)}" style="max-width:100%;height:auto;border-radius:8px;" /><figcaption style="margin-top:6px;font-size:12px;color:#64748b;">${escapeHtml(img.name)}</figcaption></figure>`
              )
              .join('')}</div>`
          : '';
      const videosMarkup =
        videos.length > 0
          ? `<h2 style="margin:24px 0 12px;font-size:16px;color:#0f172a;">Attached Study Videos</h2><div style="display:grid;gap:12px;">${videos
              .map(
                (vid) =>
                  `<div style="padding:12px;border:1px solid #e2e8f0;border-radius:12px;background:#f8fafc;"><strong>${escapeHtml(vid.name)}</strong>${
                    vid.durationSec ? ` · ${escapeHtml(formatTimecode(vid.durationSec))}` : ''
                  }${
                    vid.videoUrl
                      ? `<div style="margin-top:6px;"><a href="${escapeHtml(vid.videoUrl)}" target="_blank" rel="noopener noreferrer" style="color:#2563eb;">${escapeHtml(vid.videoUrl)}</a></div>`
                      : '<div style="margin-top:4px;font-size:12px;color:#64748b;">Stored in EduPulse Local Study Vault</div>'
                  }</div>`
              )
              .join('')}</div>`
          : '';
      const diagramsMarkup =
        diagrams.length > 0
          ? `<h2 style="margin:24px 0 12px;font-size:16px;color:#0f172a;">Diagrams &amp; Concept Maps</h2><div style="display:grid;gap:14px;">${diagrams
              .map((diag) => {
                const src = svgToSafeImageSrc(diag.svg);
                return src
                  ? `<figure style="margin:0;padding:14px;border:1px solid #e2e8f0;border-radius:12px;background:#ffffff;"><img src="${src}" alt="${escapeHtml(diag.title)}" style="max-width:100%;height:auto;" /><figcaption style="margin-top:6px;font-size:12px;color:#64748b;">${escapeHtml(diag.title)}</figcaption></figure>`
                  : '';
              })
              .join('')}</div>`
          : '';
      const summaryMarkup = assistResult?.summary
        ? `<div style="margin:20px 0;padding:14px 16px;border:1px solid #c7d2fe;background:#eef2ff;border-radius:10px;color:#1e1b4b;"><strong>AI Summary:</strong> ${escapeHtml(assistResult.summary)}</div>`
        : '';

      const htmlDoc = `<!DOCTYPE html>
<html lang="en">
<head><meta charset="utf-8" /><title>${escapeHtml(safeTitle)}</title></head>
<body style="margin:0;padding:32px;background:linear-gradient(135deg,#f8fafc 0%,#eef2ff 100%);font-family:system-ui,-apple-system,sans-serif;color:#1e293b;">
  <article style="max-width:780px;margin:0 auto;background:#ffffff;border:1px solid #e2e8f0;border-radius:18px;padding:32px;box-shadow:0 12px 30px rgba(15,23,42,0.06);">
    <div style="font-size:12px;font-weight:700;color:#4f46e5;text-transform:uppercase;letter-spacing:0.06em;">${escapeHtml(
      CATEGORY_OPTIONS.find((c) => c.value === category)?.label || 'Private Note'
    )}${subjectTag.trim() ? ` · ${escapeHtml(subjectTag.trim())}` : ''}</div>
    <h1 style="margin:6px 0 8px;font-size:26px;color:#0f172a;">${escapeHtml(safeTitle)}</h1>
    <div style="font-size:12px;color:#64748b;margin-bottom:20px;">Author: ${escapeHtml(user.displayName)} · Exported ${escapeHtml(todayIso())}</div>
    ${summaryMarkup}
    ${bodyParagraphs}
    ${imagesMarkup}
    ${videosMarkup}
    ${diagramsMarkup}
  </article>
</body>
</html>`;

      const buffer = new TextEncoder().encode(htmlDoc).buffer;
      const localBlobKey = `blob_${Date.now().toString(36)}_${Math.random().toString(36).slice(2, 7)}`;
      const contentHash = await computeBufferFingerprint(buffer);
      await saveBlobToVault({
        key: localBlobKey,
        name: `${safeTitle}.html`,
        mimeType: 'text/html',
        sizeBytes: buffer.byteLength,
        contentHash,
        buffer,
        textPreview: content.slice(0, 2000),
      });
      await createRecord('driveSavedCopies', {
        ownerId: user.uid,
        ownerName: user.displayName,
        sourceNetworkId: 'private_notes_pad',
        sourceNetworkName: 'Private Notes Pad',
        sourceItemId: selectedId || `note_${Date.now().toString(36)}`,
        title: `${safeTitle}.html`.slice(0, 160),
        fileType: 'HTML',
        mimeType: 'text/html',
        localBlobKey,
        contentHash,
        sizeBytes: buffer.byteLength,
        sizeLabel: formatBytesLabel(buffer.byteLength),
        summaryNotes: content.slice(0, 4900),
        offlinePinned: true,
      });
      notify(`Exported "${safeTitle}" with visuals to Library Saved Vault!`, 'success');
    } catch (err: unknown) {
      notify(err instanceof Error ? err.message : 'Unable to export note to Course Library.', 'error');
    } finally {
      setExportingDrive(false);
    }
  };

  const handleExportGoogleDoc = async () => {
    if (!content.trim()) {
      notify('Write note text before exporting to Google Docs.', 'error');
      return;
    }
    setExportingDocs(true);
    const docPayload = {
      title: title.trim() || 'EduPulse Private Note',
      bodyText: [
        title.trim() || 'EduPulse Private Note',
        subjectTag.trim() ? `Subject: ${subjectTag.trim()}` : '',
        '',
        content.trim(),
        assistResult?.summary ? `\nAI Summary:\n${assistResult.summary}` : '',
        assistResult?.extractedTodos?.length
          ? `\nAction Items:\n- ${assistResult.extractedTodos.join('\n- ')}`
          : '',
      ]
        .filter(Boolean)
        .join('\n'),
    };
    try {
      let exported: { documentId: string; title: string; url: string };
      try {
        exported = await exportToGoogleDoc(docPayload);
      } catch (err: unknown) {
        if (err instanceof Error && err.message === 'WORKSPACE_AUTH_REQUIRED') {
          await connectWorkspaceScopes('docs_forms');
          exported = await exportToGoogleDoc(docPayload);
        } else {
          throw err;
        }
      }
      setLastGoogleDocUrl(exported.url);
      notify(`Exported "${exported.title}" to Google Docs.`, 'success');
    } catch (err: unknown) {
      notify(err instanceof Error ? err.message : 'Could not export to Google Docs.', 'error');
    } finally {
      setExportingDocs(false);
    }
  };

  const handleSyncNoteToGoogleTask = async () => {
    const taskTitle = (title.trim() || content.trim().split('\n')[0] || 'EduPulse Study Note').slice(
      0,
      140
    );
    if (!taskTitle) {
      notify('Add a note title or text before creating a Google Task.', 'error');
      return;
    }
    setExportingTask(true);
    const taskInput = {
      title: taskTitle,
      notes: [
        subjectTag.trim() ? `[${subjectTag.trim()}]` : '',
        content.trim().slice(0, 1200),
      ]
        .filter(Boolean)
        .join('\n\n'),
    };
    try {
      try {
        await createGoogleTask(taskInput);
      } catch (err: unknown) {
        if (err instanceof Error && err.message === 'WORKSPACE_AUTH_REQUIRED') {
          await connectWorkspaceScopes('tasks');
          await createGoogleTask(taskInput);
        } else {
          throw err;
        }
      }
      notify(`Added "${taskTitle.slice(0, 40)}" to Google Tasks.`, 'success');
    } catch (err: unknown) {
      notify(err instanceof Error ? err.message : 'Could not sync note to Google Tasks.', 'error');
    } finally {
      setExportingTask(false);
    }
  };

  if (!open) return null;

  return (
    <div
      className="fixed inset-0 z-50 flex justify-end bg-slate-950/50 backdrop-blur-xs"
      role="dialog"
      aria-modal="true"
      aria-label="Private Notes Pad"
      onClick={onClose}
    >
      <aside
        className="flex h-full w-full max-w-[540px] flex-col border-l border-slate-200 bg-white shadow-2xl dark:border-slate-800 dark:bg-slate-900"
        onClick={(e) => e.stopPropagation()}
      >
        {/* Header */}
        <div className="flex items-center justify-between border-b border-slate-200 px-5 py-3.5 dark:border-slate-800">
          <div className="flex items-center gap-2.5">
            <div className={`flex h-9 w-9 items-center justify-center rounded-xl ${palette.softBg}`}>
              <StickyNote className={`h-4 w-4 ${palette.primaryText}`} />
            </div>
            <div>
              <h2 className="font-display text-sm font-bold text-slate-900 dark:text-white">
                Private Notes Studio &amp; AI Pad
              </h2>
              <p className="text-[11px] text-slate-500 dark:text-slate-400">
                Owner-only private workspace · {EDUPULSE_MOTTO}
              </p>
            </div>
          </div>
          <button
            type="button"
            onClick={onClose}
            aria-label="Close Private Notes Pad"
            className="rounded-lg p-1.5 text-slate-400 hover:bg-slate-100 hover:text-slate-700 dark:hover:bg-slate-800"
          >
            <X className="h-4 w-4" />
          </button>
        </div>

        {/* Pinned Sub-navigation Tabs (always visible above scroll) */}
        <div className="shrink-0 flex flex-wrap items-center justify-between gap-2 border-b border-slate-100 bg-slate-50/80 px-5 py-2 dark:border-slate-800 dark:bg-slate-950/60">
          <div className="flex flex-wrap items-center gap-1">
            {(
              [
                { id: 'editor', label: 'Note & Media', icon: StickyNote },
                { id: 'chat', label: 'Chat AI', icon: MessageSquare },
                { id: 'schedule', label: 'Schedule AI', icon: CalendarPlus },
                { id: 'study', label: 'Flashcards', icon: Sparkles },
              ] as Array<{ id: NoteWorkspaceTab; label: string; icon: React.ComponentType<{ className?: string }> }>
            ).map((t) => {
              const Icon = t.icon;
              return (
                <button
                  key={t.id}
                  type="button"
                  onClick={() => setWorkspaceTab(t.id)}
                  className={`inline-flex items-center gap-1 whitespace-nowrap shrink-0 rounded-lg px-2.5 py-1.5 text-[11px] font-semibold transition ${
                    workspaceTab === t.id
                      ? `${palette.primaryBg} text-white shadow-2xs`
                      : 'text-slate-600 hover:bg-white dark:text-slate-300 dark:hover:bg-slate-800'
                  }`}
                >
                  <Icon className="h-3.5 w-3.5" />
                  <span>{t.label}</span>
                </button>
              );
            })}
          </div>

          <div className="flex flex-wrap items-center gap-1">
            <button
              type="button"
              disabled={exportingDrive}
              onClick={() => void handleExportHopeDrive()}
              title="Export formatted note with background, images & diagrams to Course Library Vault"
              className="inline-flex items-center gap-1 whitespace-nowrap shrink-0 rounded-lg border border-slate-200 bg-white px-2 py-1 text-[10px] font-semibold text-slate-700 hover:bg-slate-100 disabled:opacity-50 dark:border-slate-700 dark:bg-slate-900 dark:text-slate-200"
            >
              <HardDrive className="h-3 w-3 text-blue-600" />
              <span>{exportingDrive ? 'Saving...' : 'Vault'}</span>
            </button>
            <button
              type="button"
              disabled={exportingDocs || !content.trim()}
              onClick={() => void handleExportGoogleDoc()}
              title="Export note to a new Google Doc"
              className="inline-flex items-center gap-1 whitespace-nowrap shrink-0 rounded-lg border border-slate-200 bg-white px-2 py-1 text-[10px] font-semibold text-slate-700 hover:bg-slate-100 disabled:opacity-50 dark:border-slate-700 dark:bg-slate-900 dark:text-slate-200"
            >
              <FileText className="h-3 w-3 text-emerald-600" />
              <span>{exportingDocs ? 'Exporting...' : 'Docs'}</span>
            </button>
            <button
              type="button"
              disabled={exportingTask || (!title.trim() && !content.trim())}
              onClick={() => void handleSyncNoteToGoogleTask()}
              title="Sync note action item to Google Tasks (Google Keep requires Workspace Enterprise delegation)"
              className="inline-flex items-center gap-1 whitespace-nowrap shrink-0 rounded-lg border border-slate-200 bg-white px-2 py-1 text-[10px] font-semibold text-slate-700 hover:bg-slate-100 disabled:opacity-50 dark:border-slate-700 dark:bg-slate-900 dark:text-slate-200"
            >
              <CheckSquare className="h-3 w-3 text-indigo-600" />
              <span>{exportingTask ? 'Syncing...' : 'Tasks'}</span>
            </button>
            <a
              href="https://keep.google.com"
              target="_blank"
              rel="noopener noreferrer"
              title="Open Google Keep in a new tab (direct Keep API requires enterprise domain-wide delegation)"
              className="inline-flex items-center gap-1 whitespace-nowrap shrink-0 rounded-lg border border-amber-200 bg-amber-50/70 px-2 py-1 text-[10px] font-semibold text-amber-900 hover:bg-amber-100 dark:border-amber-900/50 dark:bg-amber-950/30 dark:text-amber-200"
            >
              <ExternalLink className="h-3 w-3" />
              <span>Keep</span>
            </a>
          </div>
        </div>

        <div className="shrink-0 border-b border-slate-100 bg-slate-50/40 px-5 py-1 text-[10px] text-slate-500 dark:border-slate-800 dark:bg-slate-950/30 dark:text-slate-400">
          Cloud synced live · Export to Docs, Tasks, or Course Vault (Keep API requires enterprise delegation).
        </div>

        {lastGoogleDocUrl && (
          <div className="shrink-0 flex items-center justify-between gap-2 border-b border-emerald-200 bg-emerald-50 px-5 py-2 text-[11px] text-emerald-800 dark:border-emerald-900/50 dark:bg-emerald-950/30 dark:text-emerald-200">
            <span>Google Doc created successfully.</span>
            <a
              href={lastGoogleDocUrl}
              target="_blank"
              rel="noopener noreferrer"
              className="inline-flex items-center gap-1 font-bold underline"
            >
              <span>Open Doc</span>
              <ExternalLink className="h-3 w-3" />
            </a>
          </div>
        )}

        <div className="flex-1 overflow-y-auto p-5 space-y-4">
          {/* Compact Notes Studio Editorial Banner (scrolls naturally so Chat AI & Schedule AI start right at the top) */}
          <div className="overflow-hidden rounded-xl border border-slate-200 bg-white dark:border-slate-800 dark:bg-slate-950">
            <div className="flex flex-col sm:flex-row sm:items-stretch">
              <div className="relative h-24 w-full shrink-0 overflow-hidden border-b border-slate-200/80 bg-slate-50 sm:h-auto sm:w-40 sm:border-b-0 sm:border-r dark:border-slate-800 dark:bg-slate-900">
                {!bannerImgFailed ? (
                  <img
                    src={portalArt.src}
                    alt={portalArt.alt}
                    referrerPolicy="no-referrer"
                    loading="eager"
                    onError={() => setBannerImgFailed(true)}
                    className="h-full w-full object-cover object-top"
                  />
                ) : (
                  <div className={`flex h-full w-full flex-col items-center justify-center p-3 text-center ${palette.softBg}`}>
                    <StickyNote className={`h-5 w-5 ${palette.primaryText}`} />
                    <span className="mt-1 text-[10px] font-semibold text-slate-700 dark:text-slate-200">
                      {portalArt.studioLabel}
                    </span>
                  </div>
                )}
              </div>

              <div className="flex min-w-0 flex-1 flex-col justify-between gap-2 p-3">
                <div>
                  <div className="flex items-center justify-between gap-2 text-[10px] text-slate-500 dark:text-slate-400">
                    <span className="truncate font-medium">
                      <span className={palette.primaryText}>{portalArt.studioLabel}</span>
                      <span aria-hidden="true"> · </span>
                      <span>{activeInspiration.tag}</span>
                    </span>
                    <span className="shrink-0 font-mono tabular-nums text-slate-400">
                      {(inspirationIdx % portalInspirations.length) + 1}/{portalInspirations.length}
                    </span>
                  </div>
                  <p className="mt-0.5 line-clamp-2 text-[11px] font-medium leading-snug text-slate-800 dark:text-slate-100">
                    &ldquo;{activeInspiration.quote}&rdquo;
                  </p>
                </div>

                <div className="flex flex-wrap items-center justify-between gap-1.5">
                  <button
                    type="button"
                    onClick={() => setInspirationIdx((i) => (i + 1) % portalInspirations.length)}
                    className="inline-flex items-center gap-1 whitespace-nowrap shrink-0 rounded-lg border border-slate-200 bg-white px-2.5 py-1 text-[10px] font-medium text-slate-700 transition-colors hover:bg-slate-50 dark:border-slate-700 dark:bg-slate-900 dark:text-slate-200 dark:hover:bg-slate-800"
                  >
                    <RotateCw className="h-3 w-3" />
                    <span>Next Inspiration</span>
                  </button>
                  <button
                    type="button"
                    onClick={handleApplyInspiration}
                    className={`inline-flex items-center gap-1 whitespace-nowrap shrink-0 rounded-lg px-2.5 py-1 text-[10px] font-medium text-white transition-colors ${palette.primaryBg} ${palette.primaryHover}`}
                  >
                    <Wand2 className="h-3 w-3" />
                    <span>Use in Note</span>
                  </button>
                </div>
              </div>
            </div>
          </div>

          {/* TAB 1: Editor + Media Attachments */}
          {workspaceTab === 'editor' && (
            <form
              onSubmit={handleSave}
              className="space-y-3 rounded-xl border border-slate-200 bg-slate-50/70 p-4 dark:border-slate-800 dark:bg-slate-950/60"
            >
              <div className="flex items-center justify-between gap-2">
                <span className="text-xs font-bold uppercase tracking-wider text-slate-500 dark:text-slate-400">
                  {selectedNote ? 'Editing Note' : 'New Private Note'}
                </span>
                <div className="flex items-center gap-1.5">
                  {selectedNote && (
                    <button
                      type="button"
                      onClick={resetDraft}
                      className="inline-flex items-center gap-1 rounded-lg border border-slate-200 bg-white px-2 py-1 text-[11px] font-semibold text-slate-700 hover:bg-slate-100 dark:border-slate-700 dark:bg-slate-900 dark:text-slate-200"
                    >
                      <Plus className="h-3 w-3" />
                      <span>New</span>
                    </button>
                  )}
                  <button
                    type="button"
                    onClick={() => setPinned((p) => !p)}
                    title={pinned ? 'Unpin note' : 'Pin note to top'}
                    className={`inline-flex items-center gap-1 rounded-lg border px-2 py-1 text-[11px] font-semibold ${
                      pinned
                        ? 'border-amber-300 bg-amber-50 text-amber-800 dark:border-amber-700 dark:bg-amber-950/50 dark:text-amber-300'
                        : 'border-slate-200 bg-white text-slate-600 dark:border-slate-700 dark:bg-slate-900 dark:text-slate-300'
                    }`}
                  >
                    {pinned ? <Pin className="h-3 w-3" /> : <PinOff className="h-3 w-3" />}
                    <span>{pinned ? 'Pinned' : 'Pin'}</span>
                  </button>
                </div>
              </div>

              <input
                type="text"
                value={title}
                onChange={(e) => setTitle(e.target.value)}
                placeholder="Note title (e.g., Biology cell respiration or term plan)"
                maxLength={140}
                className="w-full rounded-lg border border-slate-200 bg-white px-3 py-2 text-xs font-semibold text-slate-900 placeholder:text-slate-400 focus:outline-none focus:ring-2 dark:border-slate-700 dark:bg-slate-900 dark:text-white"
              />

              <div className="grid grid-cols-2 gap-2">
                <select
                  value={category}
                  onChange={(e) => setCategory(e.target.value as PrivateNoteCategory)}
                  className="rounded-lg border border-slate-200 bg-white px-2.5 py-1.5 text-xs text-slate-800 dark:border-slate-700 dark:bg-slate-900 dark:text-slate-200"
                >
                  {CATEGORY_OPTIONS.map((opt) => (
                    <option key={opt.value} value={opt.value}>
                      {opt.label}
                    </option>
                  ))}
                </select>
                <input
                  type="text"
                  value={subjectTag}
                  onChange={(e) => setSubjectTag(e.target.value)}
                  placeholder="Tag / Subject"
                  maxLength={60}
                  className="rounded-lg border border-slate-200 bg-white px-2.5 py-1.5 text-xs text-slate-800 placeholder:text-slate-400 dark:border-slate-700 dark:bg-slate-900 dark:text-slate-200"
                />
              </div>

              <textarea
                rows={6}
                value={content}
                onChange={(e) => setContent(e.target.value)}
                placeholder="Write study notes, formulas, dates for AI scheduling, or paste concepts..."
                maxLength={8000}
                className="w-full resize-y rounded-lg border border-slate-200 bg-white p-3 text-xs leading-relaxed text-slate-800 placeholder:text-slate-400 focus:outline-none focus:ring-2 dark:border-slate-700 dark:bg-slate-900 dark:text-slate-100"
              />

              {/* Attached Images, Study Videos & Visual Diagrams */}
              {(images.length > 0 || videos.length > 0 || diagrams.length > 0) && (
                <div className="space-y-2.5 rounded-xl border border-slate-200 bg-white p-3 dark:border-slate-800 dark:bg-slate-900">
                  {images.length > 0 && (
                    <div className="grid grid-cols-2 gap-2">
                      {images.map((img) => (
                        <div
                          key={img.id}
                          className="group relative overflow-hidden rounded-lg border border-slate-200 dark:border-slate-700"
                        >
                          <img
                            src={img.dataUrl}
                            alt={img.name}
                            className="h-28 w-full object-cover"
                          />
                          <button
                            type="button"
                            onClick={() => void handleRemoveImage(img.id)}
                            aria-label={`Remove ${img.name}`}
                            className="absolute right-1.5 top-1.5 rounded-md bg-slate-950/75 p-1 text-white hover:bg-rose-600"
                          >
                            <Trash2 className="h-3 w-3" />
                          </button>
                          <div className="truncate bg-white/95 px-2 py-1 text-[10px] text-slate-600 dark:bg-slate-900/95 dark:text-slate-300">
                            {img.name}
                          </div>
                        </div>
                      ))}
                    </div>
                  )}

                  {videos.length > 0 && (
                    <div className="space-y-2">
                      {videos.map((vid) => {
                        const resolved = vid.videoUrl ? parseVideoSource(vid.videoUrl, vid.mimeType) : null;
                        return (
                          <InlineVideoPreviewCard
                            key={vid.id}
                            title={vid.name}
                            url={vid.videoUrl}
                            localBlobKey={vid.sourceType === 'vault' ? vid.vaultKey : undefined}
                            mimeType={vid.mimeType || 'video/mp4'}
                            sizeBytes={vid.sizeBytes}
                            posterUrl={vid.posterDataUrl}
                            durationSec={vid.durationSec}
                            sourceLabel={
                              vid.sourceType === 'vault'
                                ? 'Offline Vault Video'
                                : resolved?.label || 'Video Link'
                            }
                            maxVideoHeightClass="max-h-[190px]"
                            onExpandOverride={() => void handleOpenVideoStudio(vid)}
                            onRemove={() => void handleRemoveVideo(vid.id)}
                          />
                        );
                      })}
                    </div>
                  )}

                  {diagrams.length > 0 && (
                    <div className="space-y-2">
                      {diagrams.map((diag) => {
                        const src = svgToSafeImageSrc(diag.svg);
                        if (!src) return null;
                        return (
                          <div
                            key={diag.id}
                            className="rounded-lg border border-indigo-200/80 bg-indigo-50/30 p-2 dark:border-indigo-900/50 dark:bg-indigo-950/20"
                          >
                            <div className="mb-1 flex items-center justify-between text-[10px] font-semibold text-indigo-800 dark:text-indigo-200">
                              <span>{diag.title}</span>
                              <button
                                type="button"
                                onClick={() => void handleRemoveDiagram(diag.id)}
                                className="text-rose-600 hover:underline"
                              >
                                Remove
                              </button>
                            </div>
                            <img
                              src={src}
                              alt={diag.title}
                              className="max-h-48 w-full rounded bg-white object-contain p-1"
                            />
                          </div>
                        );
                      })}
                    </div>
                  )}
                </div>
              )}

              {showVideoLinkBar && (
                <div className="space-y-2 rounded-lg border border-blue-200 bg-blue-50/60 p-2.5 dark:border-blue-900/60 dark:bg-blue-950/30">
                  <div className="flex items-center justify-between text-[11px] font-semibold text-blue-900 dark:text-blue-200">
                    <span>Embed Study Video Link (YouTube, Vimeo, Google Drive, or MP4)</span>
                    <button
                      type="button"
                      onClick={() => setShowVideoLinkBar(false)}
                      className="text-slate-500 hover:text-slate-700 dark:text-slate-400"
                    >
                      <X className="h-3.5 w-3.5" />
                    </button>
                  </div>
                  <div className="grid grid-cols-1 gap-1.5 sm:grid-cols-3">
                    <input
                      type="url"
                      value={videoLinkInput}
                      onChange={(e) => setVideoLinkInput(e.target.value)}
                      placeholder="https://youtube.com/watch?v=..."
                      className="sm:col-span-2 rounded-md border border-slate-200 bg-white px-2.5 py-1.5 text-xs text-slate-900 dark:border-slate-700 dark:bg-slate-900 dark:text-white"
                    />
                    <input
                      type="text"
                      value={videoLinkTitle}
                      onChange={(e) => setVideoLinkTitle(e.target.value)}
                      placeholder="Optional label"
                      className="rounded-md border border-slate-200 bg-white px-2.5 py-1.5 text-xs text-slate-900 dark:border-slate-700 dark:bg-slate-900 dark:text-white"
                    />
                  </div>
                  {videoLinkInput.trim() && isPreviewableVideoUrl(videoLinkInput) && (
                    <InlineVideoPreviewCard
                      title={videoLinkTitle.trim() || 'Video Link Preview'}
                      url={videoLinkInput.trim()}
                      sourceLabel="Video Link"
                      maxVideoHeightClass="max-h-[175px]"
                      onRemove={() => setVideoLinkInput('')}
                    />
                  )}
                  <div className="flex justify-end">
                    <button
                      type="button"
                      onClick={() => void handleAddVideoLink()}
                      disabled={!videoLinkInput.trim()}
                      className="inline-flex items-center gap-1 rounded-md bg-blue-600 px-3 py-1 text-[11px] font-semibold text-white hover:bg-blue-700 disabled:opacity-50"
                    >
                      <Plus className="h-3 w-3" />
                      <span>Attach Video Link</span>
                    </button>
                  </div>
                </div>
              )}

              <input
                ref={imageInputRef}
                type="file"
                accept="image/png,image/jpeg,image/webp,image/gif"
                className="hidden"
                onChange={handlePickImage}
              />
              <input
                ref={videoInputRef}
                type="file"
                accept="video/mp4,video/webm,video/quicktime,video/ogg,.mp4,.webm,.mov,.m4v,.ogv"
                className="hidden"
                onChange={handlePickVideo}
              />

              <div className="flex flex-wrap items-center justify-between gap-2">
                <div className="flex flex-wrap items-center gap-1.5">
                  <button
                    type="button"
                    disabled={uploadingImage}
                    onClick={() => imageInputRef.current?.click()}
                    className="inline-flex items-center gap-1 whitespace-nowrap shrink-0 rounded-lg border border-slate-200 bg-white px-2.5 py-1.5 text-[11px] font-semibold text-slate-700 hover:bg-slate-100 disabled:opacity-50 dark:border-slate-700 dark:bg-slate-900 dark:text-slate-200"
                  >
                    <ImagePlus className="h-3.5 w-3.5 text-fuchsia-600" />
                    <span>{uploadingImage ? 'Adding...' : 'Image'}</span>
                  </button>
                  <button
                    type="button"
                    onClick={() => setShowAiImageCreator((v) => !v)}
                    className={`inline-flex items-center gap-1 whitespace-nowrap shrink-0 rounded-lg border px-2.5 py-1.5 text-[11px] font-semibold ${
                      showAiImageCreator
                        ? 'border-fuchsia-400 bg-fuchsia-50 text-fuchsia-700 dark:border-fuchsia-700 dark:bg-fuchsia-950/60 dark:text-fuchsia-200'
                        : 'border-slate-200 bg-white text-slate-700 hover:bg-slate-100 dark:border-slate-700 dark:bg-slate-900 dark:text-slate-200'
                    }`}
                  >
                    <Wand2 className="h-3.5 w-3.5 text-fuchsia-600" />
                    <span>Create Image</span>
                  </button>
                  <button
                    type="button"
                    disabled={uploadingVideo}
                    onClick={() => videoInputRef.current?.click()}
                    className="inline-flex items-center gap-1 whitespace-nowrap shrink-0 rounded-lg border border-slate-200 bg-white px-2.5 py-1.5 text-[11px] font-semibold text-slate-700 hover:bg-slate-100 disabled:opacity-50 dark:border-slate-700 dark:bg-slate-900 dark:text-slate-200"
                  >
                    <Film className="h-3.5 w-3.5 text-blue-600" />
                    <span>{uploadingVideo ? 'Uploading...' : 'Video'}</span>
                  </button>
                  <button
                    type="button"
                    onClick={() => setShowVideoLinkBar((v) => !v)}
                    className={`inline-flex items-center gap-1 whitespace-nowrap shrink-0 rounded-lg border px-2.5 py-1.5 text-[11px] font-semibold ${
                      showVideoLinkBar
                        ? 'border-blue-400 bg-blue-50 text-blue-700 dark:border-blue-700 dark:bg-blue-950/60 dark:text-blue-200'
                        : 'border-slate-200 bg-white text-slate-700 hover:bg-slate-100 dark:border-slate-700 dark:bg-slate-900 dark:text-slate-200'
                    }`}
                  >
                    <Link2 className="h-3.5 w-3.5 text-sky-600" />
                    <span>Video URL</span>
                  </button>
                  <button
                    type="button"
                    onClick={handleRunSmartAssist}
                    disabled={aiLoading || content.trim().length < 10}
                    className="inline-flex items-center gap-1 whitespace-nowrap shrink-0 rounded-lg border border-indigo-200 bg-indigo-50 px-2.5 py-1.5 text-[11px] font-semibold text-indigo-800 hover:bg-indigo-100 disabled:opacity-50 dark:border-indigo-800 dark:bg-indigo-950/50 dark:text-indigo-200"
                  >
                    <Sparkles className="h-3.5 w-3.5" />
                    <span>{aiLoading ? 'Writing...' : 'Flashcards'}</span>
                  </button>
                  <button
                    type="button"
                    onClick={() => handleAddToTodo(title.trim() || content.split('\n')[0] || 'Review private note')}
                    disabled={!content.trim()}
                    className="inline-flex items-center gap-1 whitespace-nowrap shrink-0 rounded-lg border border-slate-200 bg-white px-2.5 py-1.5 text-[11px] font-semibold text-slate-700 hover:bg-slate-100 disabled:opacity-50 dark:border-slate-700 dark:bg-slate-900 dark:text-slate-200"
                  >
                    <ListTodo className="h-3.5 w-3.5" />
                    <span>To-Do</span>
                  </button>
                </div>
                <button
                  type="submit"
                  disabled={saving || !content.trim()}
                  className={`inline-flex items-center gap-1.5 whitespace-nowrap shrink-0 rounded-lg px-3.5 py-1.5 text-xs font-semibold text-white disabled:opacity-50 ${palette.primaryBg} ${palette.primaryHover}`}
                >
                  <Save className="h-3.5 w-3.5" />
                  <span>{saving ? 'Saving...' : selectedNote ? 'Update' : 'Save Note'}</span>
                </button>
              </div>

              {showAiImageCreator && (
                <CreateImageStudioPanel
                  user={user}
                  palette={palette}
                  notify={notify}
                  compact
                  insertLabel="Attach to Note"
                  onInsertImage={(item) =>
                    void handleAttachGeneratedImageToNote(item.dataUrl || item.imageUrl, item.prompt || item.title)
                  }
                />
              )}
            </form>
          )}

          {/* TAB 2: Notes Chat AI & Diagram Generator */}
          {workspaceTab === 'chat' && (
            <div className="space-y-3 rounded-xl border border-slate-200 bg-slate-50/70 p-4 dark:border-slate-800 dark:bg-slate-950/60">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <div>
                  <h3 className="flex items-center gap-1.5 text-xs font-bold text-slate-900 dark:text-white">
                    <MessageSquare className="h-3.5 w-3.5 text-indigo-600" />
                    <span>Notes Chat AI &amp; Diagram Studio</span>
                  </h3>
                  <p className="text-[11px] text-slate-500 dark:text-slate-400">
                    Ask questions about “{title.trim() || 'your note'}” or generate an SVG diagram to insert inside it.
                  </p>
                </div>
                <button
                  type="button"
                  disabled={chatBusy}
                  onClick={() =>
                    void handleSendNoteChat(
                      `Create a clear visual study diagram summarizing "${title.trim() || 'this note'}".`,
                      'diagram'
                    )
                  }
                  className="inline-flex items-center gap-1 rounded-lg bg-indigo-600 px-2.5 py-1.5 text-[11px] font-semibold text-white hover:bg-indigo-700 disabled:opacity-50"
                >
                  <Wand2 className="h-3 w-3" />
                  <span>Generate Diagram</span>
                </button>
              </div>

              <div className="flex flex-wrap gap-1.5">
                {[
                  'Explain these notes step by step',
                  'Quiz me with 3 exam questions',
                  'Find gaps or formulas missing from this note',
                ].map((qPrompt) => (
                  <button
                    key={qPrompt}
                    type="button"
                    disabled={chatBusy}
                    onClick={() => void handleSendNoteChat(qPrompt, 'chat')}
                    className="rounded-lg border border-slate-200 bg-white px-2 py-1 text-[10px] font-medium text-slate-700 hover:bg-slate-100 disabled:opacity-50 dark:border-slate-700 dark:bg-slate-900 dark:text-slate-200"
                  >
                    {qPrompt}
                  </button>
                ))}
              </div>

              <div className="max-h-80 space-y-3 overflow-y-auto rounded-xl border border-slate-200 bg-white p-3 text-xs dark:border-slate-800 dark:bg-slate-900">
                {chatHistory.length === 0 ? (
                  <div className="flex flex-col items-center justify-center gap-2.5 py-4 text-center sm:flex-row sm:text-left">
                    <PortalMemphisFigure role={user.role} className="h-20 w-28 shrink-0" />
                    <div className="min-w-0 space-y-0.5">
                      <p className="text-[11px] font-semibold text-slate-700 dark:text-slate-200">
                        {PORTAL_MEMPHIS_FIGURES[user.role].label} · Notes Chat AI
                      </p>
                      <p className="text-[11px] leading-relaxed text-slate-500 dark:text-slate-400">
                        Start chatting with AI using your note text, attached images, or videos as live context.
                      </p>
                    </div>
                  </div>
                ) : (
                  chatHistory.map((turn, idx) => (
                    <div
                      key={idx}
                      className={`rounded-xl p-3 transition ${
                        turn.role === 'user'
                          ? 'ml-6 bg-slate-900 text-white shadow-2xs dark:bg-slate-800'
                          : 'mr-2 border border-slate-200 bg-slate-50/85 text-slate-800 shadow-2xs dark:border-slate-800 dark:bg-slate-950/80 dark:text-slate-100'
                      }`}
                    >
                      {turn.role === 'assistant' ? (
                        <>
                          <div className="mb-1.5 flex items-center justify-between gap-2 border-b border-slate-200/80 pb-1.5 dark:border-slate-800">
                            <span className="inline-flex items-center gap-1.5 text-[10px] font-bold uppercase tracking-wider text-indigo-600 dark:text-indigo-400">
                              <Sparkles className="h-3 w-3" />
                              <span>EduPulse Notes AI</span>
                            </span>
                            {turn.text.trim() && (
                              <div className="flex items-center gap-1">
                                <button
                                  type="button"
                                  onClick={() => {
                                    navigator.clipboard?.writeText(turn.text).catch(() => {});
                                    notify('Copied AI reply.', 'success');
                                  }}
                                  title="Copy reply"
                                  className="inline-flex items-center gap-1 rounded border border-slate-200 bg-white px-1.5 py-0.5 text-[10px] font-medium text-slate-600 hover:bg-slate-100 dark:border-slate-700 dark:bg-slate-900 dark:text-slate-300"
                                >
                                  <Copy className="h-2.5 w-2.5" />
                                  <span>Copy</span>
                                </button>
                                <button
                                  type="button"
                                  onClick={() => {
                                    setContent((prev) =>
                                      prev.trim() ? `${prev.trim()}\n\n${turn.text.trim()}` : turn.text.trim()
                                    );
                                    notify('Added AI reply to note editor.', 'success');
                                  }}
                                  className="inline-flex items-center gap-1 rounded border border-slate-200 bg-white px-1.5 py-0.5 text-[10px] font-medium text-indigo-600 hover:bg-indigo-50 dark:border-slate-700 dark:bg-slate-900 dark:text-indigo-300"
                                >
                                  <Plus className="h-2.5 w-2.5" />
                                  <span>Add to Note</span>
                                </button>
                              </div>
                            )}
                          </div>

                          {turn.text ? (
                            <FormattedAiResponse text={turn.text} compact />
                          ) : chatBusy && idx === chatHistory.length - 1 ? (
                            <span className="inline-flex items-center gap-1.5 py-1 text-[11px] font-medium text-indigo-700 dark:text-indigo-300">
                              <span className="h-1.5 w-1.5 animate-pulse motion-reduce:animate-none rounded-full bg-indigo-600 dark:bg-indigo-400" />
                              <span>Writing answer...</span>
                            </span>
                          ) : null}

                          {turn.failed && turn.errorText && !chatBusy && (
                            <div className="mt-2 rounded-lg border border-amber-200 bg-amber-50/90 p-2.5 text-amber-950 dark:border-amber-800/70 dark:bg-amber-950/40 dark:text-amber-100">
                              <p className="text-[11px] font-medium leading-relaxed">
                                {turn.errorText}
                              </p>
                              {turn.errorHint && (
                                <p className="mt-0.5 text-[10px] text-amber-800/90 dark:text-amber-200/80">
                                  {turn.errorHint}
                                </p>
                              )}
                              <div className="mt-2 flex flex-wrap items-center gap-1.5">
                                {turn.retryPrompt && (
                                  <button
                                    type="button"
                                    onClick={() => void handleSendNoteChat(turn.retryPrompt, 'chat', idx)}
                                    className="inline-flex items-center gap-1 whitespace-nowrap shrink-0 rounded-md bg-indigo-600 px-2.5 py-1 text-[10px] font-semibold text-white hover:bg-indigo-700"
                                  >
                                    <RotateCw className="h-3 w-3" />
                                    <span>{turn.text.trim() ? 'Finish Answer' : 'Retry'}</span>
                                  </button>
                                )}
                                {(turn.errorCode === 'PROXY_AUTH_REDIRECT' ||
                                  turn.errorCode === 'SW_INTERCEPT') && (
                                  <button
                                    type="button"
                                    onClick={() => window.location.reload()}
                                    className="inline-flex items-center gap-1 whitespace-nowrap shrink-0 rounded-md border border-amber-300 bg-white px-2.5 py-1 text-[10px] font-semibold text-amber-900 hover:bg-amber-100 dark:border-amber-700 dark:bg-slate-900 dark:text-amber-200"
                                  >
                                    <RefreshCw className="h-3 w-3" />
                                    <span>Reload Session</span>
                                  </button>
                                )}
                              </div>
                            </div>
                          )}
                        </>
                      ) : (
                        <div className="whitespace-pre-wrap leading-relaxed">{turn.text}</div>
                      )}
                      {turn.diagramSvg && (
                        <div className="mt-2 space-y-1.5 rounded-lg border border-indigo-200 bg-white p-2 dark:border-indigo-800">
                          <img
                            src={svgToSafeImageSrc(turn.diagramSvg)}
                            alt="Generated Note Diagram"
                            className="max-h-48 w-full object-contain"
                          />
                          <button
                            type="button"
                            onClick={() =>
                              void handleInsertDiagram(
                                turn.diagramSvg!,
                                `${title.trim() || 'Note'} Visual Diagram`
                              )
                            }
                            className="inline-flex items-center gap-1 rounded-md bg-indigo-600 px-2.5 py-1 text-[10px] font-semibold text-white hover:bg-indigo-700"
                          >
                            <Plus className="h-3 w-3" />
                            <span>Insert Diagram into Note</span>
                          </button>
                        </div>
                      )}
                      {turn.suggestedActions && turn.suggestedActions.length > 0 && (
                        <div className="mt-2 flex flex-wrap gap-1">
                          {turn.suggestedActions.map((act, aIdx) => (
                            <button
                              key={aIdx}
                              type="button"
                              onClick={() => void handleAddToTodo(act)}
                              className="rounded border border-emerald-200 bg-emerald-50 px-2 py-0.5 text-[10px] font-semibold text-emerald-800 hover:bg-emerald-100 dark:border-emerald-900/50 dark:bg-emerald-950/40 dark:text-emerald-200"
                            >
                              + To-Do: {act}
                            </button>
                          ))}
                        </div>
                      )}
                    </div>
                  ))
                )}
              </div>

              <form
                onSubmit={(e) => {
                  e.preventDefault();
                  void handleSendNoteChat();
                }}
                className="flex gap-2"
              >
                <input
                  value={chatInput}
                  onChange={(e) => setChatInput(e.target.value)}
                  placeholder="Ask about your note, simplify a concept, or request a diagram..."
                  className="flex-1 rounded-lg border border-slate-200 bg-white px-3 py-2 text-xs text-slate-900 dark:border-slate-700 dark:bg-slate-900 dark:text-white"
                />
                <button
                  type="submit"
                  disabled={chatBusy || !chatInput.trim()}
                  className={`inline-flex items-center gap-1 rounded-lg px-3.5 py-2 text-xs font-semibold text-white disabled:opacity-50 ${palette.primaryBg}`}
                >
                  <Send className="h-3.5 w-3.5" />
                  <span>{chatBusy ? '...' : 'Ask'}</span>
                </button>
              </form>
            </div>
          )}

          {/* TAB 3: Schedule-to-Calendar Generator */}
          {workspaceTab === 'schedule' && (
            <div className="space-y-3 rounded-xl border border-slate-200 bg-slate-50/70 p-4 dark:border-slate-800 dark:bg-slate-950/60">
              <div>
                <h3 className="flex items-center gap-1.5 text-xs font-bold text-slate-900 dark:text-white">
                  <CalendarPlus className="h-3.5 w-3.5 text-rose-600" />
                  <span>Schedule-to-Calendar &amp; Bell Alarm Generator</span>
                </h3>
                <p className="text-[11px] text-slate-500 dark:text-slate-400">
                  Turn this note into real calendar blocks and ringing bell reminders using your saved volume &amp; ringtone.
                </p>
              </div>

              <form onSubmit={handleGenerateSchedule} className="space-y-2">
                <input
                  value={schedulePrompt}
                  onChange={(e) => setSchedulePrompt(e.target.value)}
                  placeholder='Optional instructions (e.g., "Spread revision over 3 evenings at 18:00")'
                  className="w-full rounded-lg border border-slate-200 bg-white px-3 py-2 text-xs text-slate-900 dark:border-slate-700 dark:bg-slate-900 dark:text-white"
                />
                <button
                  type="submit"
                  disabled={scheduleBusy}
                  className="inline-flex w-full items-center justify-center gap-1.5 rounded-lg bg-rose-600 px-3.5 py-2 text-xs font-semibold text-white hover:bg-rose-700 disabled:opacity-50"
                >
                  <Sparkles className="h-3.5 w-3.5" />
                  <span>{scheduleBusy ? 'Writing...' : 'Generate Calendar Schedule from Note'}</span>
                </button>
              </form>

              <AiWritingStatus
                active={scheduleBusy}
                writingText={scheduleWritingText}
                label="Writing calendar schedule..."
                compact
              />

              {scheduleEvents.length === 0 && !scheduleSummary && !scheduleBusy && (
                <div className="flex items-center gap-3 rounded-xl border border-slate-200 bg-white p-3 dark:border-slate-800 dark:bg-slate-900">
                  <PortalMemphisFigure role={user.role} className="h-16 w-24 shrink-0" />
                  <p className="text-[11px] leading-relaxed text-slate-600 dark:text-slate-300">
                    Add optional timing instructions above and generate structured calendar blocks with ringing bell alarms.
                  </p>
                </div>
              )}

              {scheduleSummary && (
                <div className="rounded-lg border border-slate-200 bg-white p-3 dark:border-slate-800 dark:bg-slate-900">
                  <FormattedAiResponse text={scheduleSummary} compact />
                </div>
              )}

              {scheduleEvents.length > 0 && (
                <div className="space-y-2">
                  {scheduleEvents.map((ev, idx) => (
                    <div
                      key={idx}
                      className="rounded-xl border border-slate-200 bg-white p-3 text-xs dark:border-slate-800 dark:bg-slate-900"
                    >
                      <div className="flex items-start justify-between gap-2">
                        <span className="font-bold text-slate-900 dark:text-white">{ev.title}</span>
                        <span className="font-mono text-[11px] font-semibold text-rose-600 tabular-nums dark:text-rose-400">
                          {ev.date} · {ev.time}
                        </span>
                      </div>
                      <div className="mt-0.5 text-[11px] text-slate-500">
                        {ev.category} · {ev.leadMinutes}m warning · {ev.recurrence}
                      </div>
                      {ev.notes && (
                        <p className="mt-1 text-[11px] text-slate-600 dark:text-slate-300">{ev.notes}</p>
                      )}
                      <div className="mt-2 flex flex-wrap gap-1.5">
                        <button
                          type="button"
                          disabled={addingScheduleIdx === idx}
                          onClick={() => void handleAddScheduleBlock(ev, idx, false)}
                          className="inline-flex items-center gap-1 rounded-lg bg-rose-600 px-2.5 py-1 text-[11px] font-semibold text-white hover:bg-rose-700 disabled:opacity-50"
                        >
                          <Bell className="h-3 w-3" />
                          <span>{addingScheduleIdx === idx ? 'Adding...' : 'Add Calendar + Bell'}</span>
                        </button>
                        <button
                          type="button"
                          disabled={addingScheduleIdx === idx}
                          onClick={() => void handleAddScheduleBlock(ev, idx, true)}
                          className="rounded-lg border border-slate-200 px-2.5 py-1 text-[11px] font-semibold text-slate-700 hover:bg-slate-100 disabled:opacity-50 dark:border-slate-700 dark:text-slate-200"
                        >
                          + Google Calendar
                        </button>
                      </div>
                    </div>
                  ))}
                </div>
              )}
            </div>
          )}

          {/* TAB 4: Interactive Flip Flashcards & Extracted To-Dos */}
          {workspaceTab === 'study' && (
            <div className="space-y-3 rounded-xl border border-indigo-200 bg-indigo-50/60 p-4 text-xs dark:border-indigo-900/60 dark:bg-indigo-950/30">
              <div className="flex items-center justify-between gap-2">
                <span className="inline-flex items-center gap-1.5 font-bold text-indigo-900 dark:text-indigo-200">
                  <Sparkles className="h-3.5 w-3.5" />
                  <span>Study Flashcards &amp; Action Tasks</span>
                </span>
                <button
                  type="button"
                  disabled={aiLoading || content.trim().length < 10}
                  onClick={() => void handleRunSmartAssist()}
                  className="inline-flex items-center gap-1 rounded-lg bg-indigo-600 px-2.5 py-1 text-[11px] font-semibold text-white hover:bg-indigo-700 disabled:opacity-50"
                >
                  <RotateCw className="h-3 w-3" />
                  <span>{aiLoading ? 'Writing...' : assistResult ? 'Refresh AI Aids' : 'Generate Aids'}</span>
                </button>
              </div>

              <AiWritingStatus
                active={aiLoading}
                writingText={assistWritingText}
                label="Writing flashcards & takeaways..."
                compact
              />

              {!assistResult && !aiLoading ? (
                <div className="flex flex-col items-center justify-center gap-3 rounded-xl border border-indigo-200/70 bg-white p-3.5 text-center sm:flex-row sm:text-left dark:border-indigo-900/40 dark:bg-slate-900">
                  <PortalMemphisFigure role={user.role} className="h-20 w-28 shrink-0" />
                  <p className="text-[11px] leading-relaxed text-slate-600 dark:text-slate-300">
                    Click <strong>Generate Aids</strong> above to summarize this note, build clickable study flashcards, and extract To-Do items.
                  </p>
                </div>
              ) : assistResult ? (
                <>
                  {assistResult.summary && (
                    <div className="rounded-lg border border-indigo-200/70 bg-white p-3 dark:border-indigo-900/40 dark:bg-slate-900">
                      <FormattedAiResponse text={assistResult.summary} compact />
                    </div>
                  )}

                  {assistResult.flashcards.length > 0 && (
                    <div className="space-y-2">
                      <div className="font-semibold text-slate-800 dark:text-slate-100">
                        Interactive Flashcards (click card to flip)
                      </div>
                      {assistResult.flashcards.map((card, i) => {
                        const flipped = Boolean(flippedCardIndices[i]);
                        return (
                          <button
                            key={i}
                            type="button"
                            onClick={() =>
                              setFlippedCardIndices((prev) => ({ ...prev, [i]: !prev[i] }))
                            }
                            className={`w-full rounded-lg border p-3 text-left transition ${
                              flipped
                                ? 'border-emerald-300 bg-emerald-50 dark:border-emerald-800 dark:bg-emerald-950/30'
                                : 'border-indigo-200/70 bg-white hover:border-indigo-400 dark:border-indigo-900/40 dark:bg-slate-900'
                            }`}
                          >
                            <div className="flex items-center justify-between text-[10px] font-bold uppercase tracking-wider text-slate-400">
                              <span>{flipped ? 'Answer' : `Card ${i + 1} · Question`}</span>
                              <span>Click to flip</span>
                            </div>
                            <div className="mt-1 font-semibold text-slate-900 dark:text-white">
                              {flipped ? card.back : card.front}
                            </div>
                          </button>
                        );
                      })}
                    </div>
                  )}

                  {assistResult.extractedTodos.length > 0 && (
                    <div className="space-y-1.5">
                      <div className="font-semibold text-slate-800 dark:text-slate-100">
                        Extracted Action Items
                      </div>
                      {assistResult.extractedTodos.map((task, idx) => (
                        <div
                          key={idx}
                          className="flex items-center justify-between gap-2 rounded-lg border border-slate-200 bg-white px-2.5 py-1.5 dark:border-slate-800 dark:bg-slate-900"
                        >
                          <span className="text-slate-700 dark:text-slate-200">{task}</span>
                          <button
                            type="button"
                            onClick={() => void handleAddToTodo(task)}
                            className="shrink-0 inline-flex items-center gap-1 rounded-md bg-emerald-600 px-2 py-0.5 text-[10px] font-semibold text-white hover:bg-emerald-700"
                          >
                            <CheckSquare className="h-3 w-3" />
                            <span>Add</span>
                          </button>
                        </div>
                      ))}
                    </div>
                  )}
                </>
              ) : null}
            </div>
          )}

          {/* Saved Notes Filter & List (Always visible below) */}
          <div className="space-y-3">
            <div className="flex items-center justify-between gap-2">
              <h3 className="font-display text-xs font-bold uppercase tracking-wider text-slate-500 dark:text-slate-400">
                Saved Notes ({filteredNotes.length})
              </h3>
              <select
                value={filterCat}
                onChange={(e) => setFilterCat(e.target.value as 'ALL' | PrivateNoteCategory)}
                className="rounded-lg border border-slate-200 bg-white px-2 py-1 text-[11px] text-slate-700 dark:border-slate-700 dark:bg-slate-900 dark:text-slate-200"
              >
                <option value="ALL">All Types</option>
                {CATEGORY_OPTIONS.map((c) => (
                  <option key={c.value} value={c.value}>
                    {c.label}
                  </option>
                ))}
              </select>
            </div>

            <div className="relative">
              <Search className="pointer-events-none absolute left-3 top-2.5 h-3.5 w-3.5 text-slate-400" />
              <input
                type="text"
                value={searchTerm}
                onChange={(e) => setSearchTerm(e.target.value)}
                placeholder="Search private notes..."
                className="w-full rounded-lg border border-slate-200 bg-white py-2 pl-8 pr-3 text-xs text-slate-800 placeholder:text-slate-400 dark:border-slate-700 dark:bg-slate-900 dark:text-slate-100"
              />
            </div>

            {filteredNotes.length === 0 ? (
              <div className="flex flex-col items-center rounded-xl border border-dashed border-slate-200 p-5 text-center text-xs text-slate-500 dark:border-slate-800 dark:text-slate-400">
                <PortalMemphisFigure role={user.role} className="mb-3 h-28 w-44" />
                <span>
                  No private notes yet. Write a quick note above — only your signed-in account can read or edit these entries.
                </span>
              </div>
            ) : (
              <div className="space-y-2">
                {filteredNotes.map((note) => {
                  const isActive = selectedId === note.id;
                  return (
                    <div
                      key={note.id}
                      onClick={() => {
                        loadNote(note);
                        setWorkspaceTab('editor');
                      }}
                      className={`cursor-pointer rounded-xl border p-3 transition ${
                        isActive
                          ? `${palette.softBg} ${palette.softBorder}`
                          : 'border-slate-200 bg-white hover:border-slate-300 dark:border-slate-800 dark:bg-slate-900 dark:hover:border-slate-700'
                      }`}
                    >
                      <div className="flex items-start justify-between gap-2">
                        <div className="min-w-0 flex-1">
                          <div className="flex items-center gap-1.5">
                            {note.pinned && <Pin className="h-3 w-3 shrink-0 text-amber-500" />}
                            <span className="truncate text-xs font-bold text-slate-900 dark:text-white">
                              {note.title}
                            </span>
                          </div>
                          <div className="mt-0.5 text-[10px] text-slate-500 dark:text-slate-400">
                            {CATEGORY_OPTIONS.find((c) => c.value === note.category)?.label || note.category}
                            {note.subjectTag ? ` · ${note.subjectTag}` : ''}
                            {note.mediaJson && note.mediaJson !== '[]'
                              ? note.mediaJson.includes('"kind":"video"')
                                ? ' · Media & Video'
                                : ' · Images'
                              : ''}
                            {note.diagramsJson && note.diagramsJson !== '[]' ? ' · Diagrams' : ''}
                          </div>
                        </div>
                        <button
                          type="button"
                          onClick={(e) => {
                            e.stopPropagation();
                            void handleDelete(note.id);
                          }}
                          aria-label={`Delete ${note.title}`}
                          className="rounded-md p-1 text-slate-400 hover:bg-rose-50 hover:text-rose-600 dark:hover:bg-rose-950/40"
                        >
                          <Trash2 className="h-3.5 w-3.5" />
                        </button>
                      </div>
                      <p className="mt-1.5 line-clamp-2 text-[11px] leading-relaxed text-slate-600 dark:text-slate-300">
                        {note.content}
                      </p>
                    </div>
                  );
                })}
              </div>
            )}
          </div>
        </div>
      </aside>

      {activeVideoPreview && (
        <div
          className="fixed inset-0 z-[60] flex items-center justify-center bg-slate-950/80 p-3 sm:p-6 backdrop-blur-sm"
          onClick={closeVideoPreview}
        >
          <div
            className="flex h-[88vh] w-full max-w-6xl flex-col overflow-hidden rounded-2xl border border-slate-800 bg-slate-950 shadow-2xl"
            onClick={(e) => e.stopPropagation()}
          >
            <div className="flex items-center justify-between border-b border-slate-800 bg-slate-900 px-4 py-2 text-xs">
              <span className="font-semibold text-slate-200">
                Private Notes Video Studio · {title.trim() || 'Study Note'}
              </span>
              <button
                type="button"
                onClick={closeVideoPreview}
                className="inline-flex items-center gap-1 rounded-md border border-slate-700 bg-slate-800 px-2.5 py-1 text-[11px] font-semibold text-slate-200 hover:bg-slate-700"
              >
                <X className="h-3.5 w-3.5" />
                <span>Close Studio</span>
              </button>
            </div>
            <div className="min-h-0 flex-1">
              <VideoStudioPlayer
                title={activeVideoPreview.video.name}
                videoUrl={activeVideoPreview.playableUrl}
                mimeType={activeVideoPreview.video.mimeType}
                sizeLabel={
                  activeVideoPreview.video.sizeBytes
                    ? formatBytesLabel(activeVideoPreview.video.sizeBytes)
                    : undefined
                }
                posterUrl={activeVideoPreview.video.posterDataUrl}
                initialChapters={activeVideoPreview.video.chapters || []}
                initialCaptionsVtt={activeVideoPreview.video.captionsVtt || ''}
                notesContext={content.slice(0, 3000)}
                onCaptureScreenshotToNote={(dataUrl, timeSec) =>
                  void handleCaptureFrameToNote(dataUrl, timeSec)
                }
                onSaveChapters={(chaptersNext) =>
                  void handleUpdateVideoMeta(activeVideoPreview.video.id, {
                    chapters: chaptersNext,
                  })
                }
                onSaveCaptions={(vttNext) =>
                  void handleUpdateVideoMeta(activeVideoPreview.video.id, {
                    captionsVtt: vttNext,
                  })
                }
                onSaveStudyNotesToNote={(study) =>
                  void handleSaveVideoStudyToNote(study, activeVideoPreview.video.name)
                }
              />
            </div>
          </div>
        </div>
      )}
    </div>
  );
};
