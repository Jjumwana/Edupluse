import React, { useMemo, useState } from 'react';
import {
  Beaker,
  BookOpen,
  CheckCircle2,
  ExternalLink,
  Eye,
  FileSpreadsheet,
  FileText,
  FlaskConical,
  Plus,
  Presentation,
  Search,
  Sparkles,
  Trash2,
  Video,
  XCircle,
} from 'lucide-react';
import { createRecord, deleteRecord, updateRecord } from '../../lib/firestoreService';
import { AttachedUploadItem } from '../../lib/fileUpload';
import { todayIso } from '../../lib/holidays';
import { ModuleContextProps } from '../../lib/roleTheme';
import {
  BorrowingRecord,
  DriveFileType,
  DriveResource,
  DriveSavedCopy,
  LabEquipment,
  LabReservation,
  LibraryBook,
  SchoolClass,
} from '../../types/academic';
import { DualFileUploadPicker } from '../DualFileUploadPicker';
import { IllustratedEmptyState, TabHeroBanner } from '../MemphisIllustration';
import { FormattedAiResponse } from '../FormattedAiResponse';
import { CampusResourcePreviewModal } from './HopeDriveStudioViewer';
import { VideoStudioPlayer } from './VideoStudioPlayer';
import { isVideoLikeUrl } from '../../lib/videoStudio';
import { InlineVideoPreviewCard, isPreviewableVideoUrl } from '../VideoPreviewInline';

function validateSafeVideoUrl(raw: string): string | null {
  const clean = raw.trim();
  if (!clean) return null;
  try {
    const parsed = new URL(clean);
    if (parsed.protocol !== 'https:') return null;
    return parsed.toString();
  } catch {
    return null;
  }
}

function inferDriveFileTypeFromBook(b: LibraryBook): DriveFileType {
  const url = (b.resourceUrl || '').toLowerCase();
  if (b.resourceType === 'PDF_GUIDE' || url.includes('.pdf')) return 'PDF';
  if (/\.(pptx|ppt|odp)/.test(url)) return 'SLIDE';
  if (/\.(xlsx|xls|csv)/.test(url)) return 'CSV';
  if (/\.(png|jpe?g|webp|gif)/.test(url)) return 'IMAGE';
  if (/\.(mp4|webm|mov|m4v|ogv)/.test(url) || isVideoLikeUrl(b.resourceUrl || '')) return 'VIDEO';
  return 'DOC';
}

const EXPERIMENT_BUNDLES = [
  {
    name: 'Biology Microscopy Kit',
    category: 'Biology',
    items: 'Compound Microscopes + Prepared Slide Set',
  },
  {
    name: 'Robotics & Sensors Kit',
    category: 'Electronics',
    items: 'Arduino & Circuit Kits + Soil Moisture & Ultrasonic Sensors',
  },
  {
    name: 'Acid-Base Titration Pack',
    category: 'Chemistry',
    items: 'Graduated Measuring Cylinders + Burettes & pH Strips',
  },
  {
    name: 'Thermal Physics Station',
    category: 'Physics',
    items: 'Digital Thermometers + Calorimeter Vessel',
  },
];

export const LibraryAndLabView: React.FC<
  ModuleContextProps & {
    books: LibraryBook[];
    borrowings: BorrowingRecord[];
    equipment: LabEquipment[];
    reservations: LabReservation[];
    classes?: SchoolClass[];
    driveResources?: DriveResource[];
    savedCopies?: DriveSavedCopy[];
    onOpenChat?: () => void;
  }
> = ({
  user,
  palette,
  notify,
  askConfirm,
  books,
  borrowings,
  equipment,
  reservations,
  classes = [],
  driveResources = [],
  savedCopies = [],
  onOpenChat,
}) => {
  const isStaff = user.role === 'TEACHER' || user.role === 'ADMINISTRATOR' || user.role === 'MANAGER';
  const [section, setSection] = useState<'library' | 'resources' | 'labs'>('library');
  const [search, setSearch] = useState('');
  const [resourceSearch, setResourceSearch] = useState('');
  const [resourceTypeFilter, setResourceTypeFilter] = useState<'ALL' | DriveFileType>('ALL');
  const [readingBook, setReadingBook] = useState<LibraryBook | null>(null);
  const [studioResource, setStudioResource] = useState<DriveResource | null>(null);
  const [resTitle, setResTitle] = useState('');
  const [resClassId, setResClassId] = useState(classes[0]?.id || '');
  const [resNotes, setResNotes] = useState('');
  const [resAttachment, setResAttachment] = useState<AttachedUploadItem | null>(null);
  const [resVideoUrl, setResVideoUrl] = useState('');
  const [inlineVideoId, setInlineVideoId] = useState<string | null>(null);

  // Add Book (Staff)
  const [bTitle, setBTitle] = useState('');
  const [bAuthor, setBAuthor] = useState('');
  const [bCategory, setBCategory] = useState('Science');
  const [bType, setBType] = useState<LibraryBook['resourceType']>('DIGITAL_TEXTBOOK');
  const [bSummary, setBSummary] = useState('');
  const [bookAttachment, setBookAttachment] = useState<AttachedUploadItem | null>(null);
  const [bookVideoUrl, setBookVideoUrl] = useState('');

  // Book Lab Equipment
  const [eqId, setEqId] = useState(equipment[0]?.id || '');
  const [bundleName, setBundleName] = useState('');
  const [qty, setQty] = useState(1);
  const [resDate, setResDate] = useState(todayIso());
  const [startTime, setStartTime] = useState('10:00');
  const [endTime, setEndTime] = useState('11:30');
  const [purpose, setPurpose] = useState('');

  // Add Equipment (Staff)
  const [eqCode, setEqCode] = useState('');
  const [eqName, setEqName] = useState('');
  const [eqCategory, setEqCategory] = useState<LabEquipment['category']>('Biology');
  const [eqUnits, setEqUnits] = useState(10);

  const filteredBooks = useMemo(() => {
    const q = search.trim().toLowerCase();
    if (!q) return books;
    return books.filter(
      (b) =>
        b.title.toLowerCase().includes(q) ||
        b.author.toLowerCase().includes(q) ||
        b.category.toLowerCase().includes(q)
    );
  }, [books, search]);

  const visibleDriveResources = useMemo(() => {
    const q = resourceSearch.trim().toLowerCase();
    return driveResources.filter((r) => {
      if (!isStaff && r.visibility === 'STAFF') return false;
      if (resourceTypeFilter !== 'ALL' && r.fileType !== resourceTypeFilter) return false;
      if (!q) return true;
      return (
        r.title.toLowerCase().includes(q) ||
        (r.className || '').toLowerCase().includes(q) ||
        (r.summaryNotes || '').toLowerCase().includes(q)
      );
    });
  }, [driveResources, isStaff, resourceSearch, resourceTypeFilter]);

  const handlePublishCourseResource = async (e: React.FormEvent) => {
    e.preventDefault();
    const rawVideo = resVideoUrl.trim();
    const safeVideoUrl = rawVideo ? validateSafeVideoUrl(rawVideo) : null;
    if (rawVideo && !safeVideoUrl) {
      notify('Enter a valid https:// video link (YouTube, Vimeo, Google Drive, or MP4/WebM URL).', 'error');
      return;
    }
    const title = (resTitle.trim() || resAttachment?.name || (safeVideoUrl ? 'Video Lesson' : '')).trim();
    if (!title) {
      notify('Enter a resource title, attach a file/video, or paste a video link.', 'error');
      return;
    }
    const cls = classes.find((c) => c.id === resClassId);
    const resolvedUrl = resAttachment?.url || safeVideoUrl || undefined;
    const isVideo =
      resAttachment?.fileType === 'VIDEO' ||
      Boolean(safeVideoUrl) ||
      Boolean(resolvedUrl && isVideoLikeUrl(resolvedUrl));
    try {
      await createRecord('driveResources', {
        folderId: 'root',
        classId: cls?.id || 'school_general',
        className: cls?.name || 'All School',
        title: title.slice(0, 160),
        fileType: isVideo ? 'VIDEO' : resAttachment?.fileType || 'DOC',
        mimeType:
          resAttachment?.mimeType ||
          (isVideo ? 'video/mp4' : 'text/plain'),
        ...(resolvedUrl ? { url: resolvedUrl } : {}),
        ...(resAttachment?.driveFileId ? { driveFileId: resAttachment.driveFileId } : {}),
        sizeLabel: resAttachment?.sizeLabel || (safeVideoUrl ? 'Video Link' : '12 KB'),
        summaryNotes: (resNotes.trim() || resAttachment?.textContent || '').slice(0, 4900),
        visibility: cls ? 'CLASS' : 'SCHOOL',
        ownerId: user.uid,
        ownerName: user.displayName,
      });
      setResTitle('');
      setResNotes('');
      setResVideoUrl('');
      setResAttachment(null);
      notify(
        isVideo
          ? `Published video "${title}" into Library & Studio.`
          : `Published "${title}" into Course Materials & Studio.`,
        'success'
      );
    } catch (err: unknown) {
      notify(err instanceof Error ? err.message : 'Unable to publish course resource.', 'error');
    }
  };

  const handleRequestBorrow = async (book: LibraryBook) => {
    try {
      await createRecord('borrowingRecords', {
        bookId: book.id,
        bookTitle: book.title,
        studentId: user.uid,
        studentName: user.displayName,
        status: 'REQUESTED',
        readingProgress: 0,
      });
      notify(`Borrow request submitted for "${book.title}".`, 'success');
    } catch (err: unknown) {
      notify(err instanceof Error ? err.message : 'Unable to request book.', 'error');
    }
  };

  const handleUpdateBorrowStatus = async (rec: BorrowingRecord, status: BorrowingRecord['status']) => {
    try {
      const dueDate = new Date(Date.now() + 14 * 86400_000).toISOString().slice(0, 10);
      await updateRecord('borrowingRecords', rec.id, {
        status,
        ...(status === 'BORROWED' ? { dueDate } : {}),
        approvedBy: user.uid,
      });
      notify(`Updated "${rec.bookTitle}" status to ${status}.`, 'success');
    } catch (err: unknown) {
      notify(err instanceof Error ? err.message : 'Status update failed.', 'error');
    }
  };

  const handleAddBook = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!bTitle.trim() || !bAuthor.trim()) return;
    const rawVideo = bookVideoUrl.trim();
    const safeVideoUrl = rawVideo ? validateSafeVideoUrl(rawVideo) : null;
    if (rawVideo && !safeVideoUrl) {
      notify('Enter a valid https:// video link (YouTube, Vimeo, Google Drive, or MP4/WebM URL).', 'error');
      return;
    }
    const finalResourceUrl = bookAttachment?.url || safeVideoUrl || undefined;
    try {
      await createRecord('books', {
        title: bTitle.trim().slice(0, 180),
        author: bAuthor.trim().slice(0, 120),
        category: bCategory.trim().slice(0, 60),
        resourceType: bType,
        ...(finalResourceUrl ? { resourceUrl: finalResourceUrl } : {}),
        ...(bookAttachment?.driveFileId ? { driveFileId: bookAttachment.driveFileId.slice(0, 160) } : {}),
        totalCopies: 15,
        availableCopies: 15,
        summaryMarkdown: bSummary.trim().slice(0, 5800),
        createdBy: user.uid,
      });
      setBTitle('');
      setBAuthor('');
      setBSummary('');
      setBookVideoUrl('');
      setBookAttachment(null);
      notify(
        safeVideoUrl || bookAttachment?.fileType === 'VIDEO'
          ? 'Video resource added to Digital Library.'
          : 'Book added to Digital Library.',
        'success'
      );
    } catch (err: unknown) {
      notify(err instanceof Error ? err.message : 'Failed to add book.', 'error');
    }
  };

  const handleDeleteBook = (book: LibraryBook) => {
    if (!isStaff) return;
    askConfirm({
      title: 'Remove Library Book',
      description: `Permanently remove "${book.title}" by ${book.author} from the Digital Library?`,
      confirmLabel: 'Remove Book',
      variant: 'danger',
      onConfirm: async () => {
        try {
          await deleteRecord('books', book.id);
          if (readingBook?.id === book.id) {
            setReadingBook(null);
          }
          notify(`Removed "${book.title}" from the Digital Library.`, 'info');
        } catch (err: unknown) {
          notify(err instanceof Error ? err.message : 'Unable to remove library book.', 'error');
        }
      },
    });
  };

  const handleDeleteDriveResource = (res: DriveResource) => {
    if (!isStaff) return;
    askConfirm({
      title: 'Remove Course Material',
      description: `Remove "${res.title}" from Slides, Docs & Studio?`,
      confirmLabel: 'Remove File',
      variant: 'danger',
      onConfirm: async () => {
        try {
          await deleteRecord('driveResources', res.id);
          if (studioResource?.id === res.id) {
            setStudioResource(null);
          }
          notify(`Removed "${res.title}" from Course Studio.`, 'info');
        } catch (err: unknown) {
          notify(
            err instanceof Error ? err.message : 'Unable to remove resource (only resource owner or Admin can remove it).',
            'error'
          );
        }
      },
    });
  };

  const handleReserveLab = async (e: React.FormEvent) => {
    e.preventDefault();
    const targetEq = equipment.find((item) => item.id === eqId) || equipment[0];
    if (!targetEq) {
      notify('No lab equipment catalog entries found.', 'error');
      return;
    }

    // Overlap stock conflict check
    const overlapping = reservations.filter(
      (r) =>
        r.equipmentId === targetEq.id &&
        r.date === resDate &&
        r.status !== 'REJECTED' &&
        r.status !== 'CANCELLED' &&
        !(endTime <= r.startTime || startTime >= r.endTime)
    );
    const reservedUnits = overlapping.reduce((acc, r) => acc + r.quantity, 0);
    if (reservedUnits + qty > targetEq.totalUnits) {
      notify(
        `Conflict: Only ${Math.max(0, targetEq.totalUnits - reservedUnits)} units of ${targetEq.name} are free during ${startTime}–${endTime} on ${resDate}.`,
        'error'
      );
      return;
    }

    try {
      await createRecord('labReservations', {
        equipmentId: targetEq.id,
        equipmentName: targetEq.name,
        ...(bundleName ? { bundleName } : {}),
        quantity: Number(qty) || 1,
        date: resDate,
        startTime,
        endTime,
        purpose: purpose.trim(),
        requesterId: user.uid,
        requesterName: user.displayName,
        status: 'PENDING',
      });
      setPurpose('');
      setBundleName('');
      notify(`Lab booking requested for ${targetEq.name}.`, 'success');
    } catch (err: unknown) {
      notify(err instanceof Error ? err.message : 'Unable to submit lab booking.', 'error');
    }
  };

  const handleAddEquipment = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!eqCode.trim() || !eqName.trim()) return;
    try {
      await createRecord('labEquipment', {
        code: eqCode.trim().toUpperCase(),
        name: eqName.trim(),
        category: eqCategory,
        condition: 'Excellent',
        totalUnits: Number(eqUnits) || 5,
        availableUnits: Number(eqUnits) || 5,
        createdBy: user.uid,
      });
      setEqCode('');
      setEqName('');
      notify('Equipment added to Lab Inventory.', 'success');
    } catch (err: unknown) {
      notify(err instanceof Error ? err.message : 'Failed to add equipment.', 'error');
    }
  };

  return (
    <div className="space-y-6">
      <TabHeroBanner
        scene="library"
        eyebrow="Textbooks · Slides & Lab Kits"
        title="Digital Library & STEM Lab Resources"
        subtitle="Digital textbooks · Book borrowing · Experiment bundles & conflict-checked lab reservations"
        actions={
          <div className="flex flex-wrap gap-2">
            <button
              type="button"
              onClick={() => setSection('library')}
              className={`inline-flex items-center gap-1.5 whitespace-nowrap shrink-0 rounded-xl px-4 py-2 text-xs font-semibold transition ${
                section === 'library'
                  ? `${palette.primaryBg} text-white`
                  : 'border border-slate-200 bg-slate-50 text-slate-700 dark:border-slate-700 dark:bg-slate-800 dark:text-slate-300'
              }`}
            >
              <BookOpen className="h-3.5 w-3.5" />
              <span>Digital Library ({books.length})</span>
            </button>
            <button
              type="button"
              onClick={() => setSection('resources')}
              className={`inline-flex items-center gap-1.5 whitespace-nowrap shrink-0 rounded-xl px-4 py-2 text-xs font-semibold transition ${
                section === 'resources'
                  ? `${palette.primaryBg} text-white`
                  : 'border border-slate-200 bg-slate-50 text-slate-700 dark:border-slate-700 dark:bg-slate-800 dark:text-slate-300'
              }`}
            >
              <Presentation className="h-3.5 w-3.5" />
              <span>Slides, Docs &amp; Studio ({visibleDriveResources.length + savedCopies.length})</span>
            </button>
            <button
              type="button"
              onClick={() => setSection('labs')}
              className={`inline-flex items-center gap-1.5 whitespace-nowrap shrink-0 rounded-xl px-4 py-2 text-xs font-semibold transition ${
                section === 'labs'
                  ? `${palette.primaryBg} text-white`
                  : 'border border-slate-200 bg-slate-50 text-slate-700 dark:border-slate-700 dark:bg-slate-800 dark:text-slate-300'
              }`}
            >
              <FlaskConical className="h-3.5 w-3.5" />
              <span>Lab Equipment &amp; Bookings ({equipment.length})</span>
            </button>
          </div>
        }
      />

      {section === 'library' ? (
        <div className="space-y-6">
          <div className="flex items-center gap-2 rounded-2xl border border-slate-200 bg-white px-4 py-2.5 dark:border-slate-800 dark:bg-slate-900">
            <Search className="h-4 w-4 text-slate-400" />
            <input
              value={search}
              onChange={(e) => setSearch(e.target.value)}
              placeholder="Search textbooks, authors, or subjects..."
              className="w-full bg-transparent text-xs text-slate-800 outline-none dark:text-slate-100"
            />
          </div>

          {isStaff && (
            <form
              onSubmit={handleAddBook}
              className="space-y-3 rounded-2xl border border-slate-200 bg-white p-5 text-xs dark:border-slate-800 dark:bg-slate-900"
            >
              <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-4">
                <input
                  required
                  value={bTitle}
                  onChange={(e) => setBTitle(e.target.value)}
                  placeholder="Book / Guide Title"
                  className="min-w-0 w-full rounded-xl border border-slate-200 px-3 py-2 dark:border-slate-700 dark:bg-slate-950"
                />
                <input
                  required
                  value={bAuthor}
                  onChange={(e) => setBAuthor(e.target.value)}
                  placeholder="Author / Department"
                  className="min-w-0 w-full rounded-xl border border-slate-200 px-3 py-2 dark:border-slate-700 dark:bg-slate-950"
                />
                <input
                  value={bCategory}
                  onChange={(e) => setBCategory(e.target.value)}
                  placeholder="Category"
                  className="min-w-0 w-full rounded-xl border border-slate-200 px-3 py-2 dark:border-slate-700 dark:bg-slate-950"
                />
                <select
                  value={bType}
                  onChange={(e) => setBType(e.target.value as LibraryBook['resourceType'])}
                  className="min-w-0 w-full rounded-xl border border-slate-200 px-3 py-2 dark:border-slate-700 dark:bg-slate-950"
                >
                  <option value="DIGITAL_TEXTBOOK">Digital Textbook</option>
                  <option value="PDF_GUIDE">PDF Study Guide</option>
                  <option value="PHYSICAL_BOOK">Physical Library Copy</option>
                </select>
                <input
                  value={bSummary}
                  onChange={(e) => setBSummary(e.target.value)}
                  placeholder="Chapter summary or key notes..."
                  className="min-w-0 w-full sm:col-span-2 lg:col-span-3 rounded-xl border border-slate-200 px-3 py-2 dark:border-slate-700 dark:bg-slate-950"
                />
                <button
                  type="submit"
                  className={`inline-flex items-center justify-center gap-1.5 whitespace-nowrap shrink-0 rounded-xl px-4 py-2 font-semibold text-white ${palette.primaryBg}`}
                >
                  <Plus className="h-3.5 w-3.5" />
                  <span>Add Resource</span>
                </button>
              </div>
              <div className="grid gap-3 sm:grid-cols-2">
                <input
                  type="url"
                  value={bookVideoUrl}
                  onChange={(e) => setBookVideoUrl(e.target.value)}
                  placeholder="Optional video link (https:// YouTube, Vimeo, Drive, MP4/WebM)..."
                  className="min-w-0 w-full rounded-xl border border-slate-200 px-3 py-2 dark:border-slate-700 dark:bg-slate-950"
                />
                <DualFileUploadPicker
                  compact
                  value={bookAttachment}
                  onChange={(item) => {
                    setBookAttachment(item);
                    if (!item) return;
                    if (!bTitle.trim()) setBTitle(item.name.replace(/\.[^.]+$/, '').slice(0, 180));
                    if (!bSummary.trim() && item.textContent) setBSummary(item.textContent.slice(0, 5800));
                    if (item.fileType === 'PDF') setBType('PDF_GUIDE');
                  }}
                  notify={notify}
                  deviceLabel="Upload Book / Guide / Video"
                  driveLabel="Attach from Google Drive"
                />
              </div>
              {bookVideoUrl.trim() && isPreviewableVideoUrl(bookVideoUrl) && (
                <InlineVideoPreviewCard
                  title={bTitle.trim() || 'Linked Video Preview'}
                  url={bookVideoUrl.trim()}
                  sourceLabel="Video Link"
                  maxVideoHeightClass="max-h-[240px]"
                  onRemove={() => setBookVideoUrl('')}
                />
              )}
            </form>
          )}

          <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-3">
            {filteredBooks.map((b) => (
              <div
                key={b.id}
                className="flex min-w-0 flex-col justify-between rounded-2xl border border-slate-200 bg-white p-5 dark:border-slate-800 dark:bg-slate-900"
              >
                <div className="min-w-0">
                  <div className="truncate text-[11px] font-semibold uppercase tracking-wider text-slate-400">
                    {b.category} · {b.resourceType.replace('_', ' ')}
                  </div>
                  <h4 className="mt-1 break-words font-display text-base font-bold text-slate-900 dark:text-white">
                    {b.title}
                  </h4>
                  <div className="truncate text-xs text-slate-500">{b.author}</div>
                  <p className="mt-2 line-clamp-2 text-xs text-slate-600 dark:text-slate-400">
                    {b.summaryMarkdown || b.description || 'EduPulse Inter-School curated reading resource.'}
                  </p>
                </div>
                <div className="mt-4 flex flex-wrap items-center justify-between gap-2 border-t border-slate-100 pt-3 text-xs dark:border-slate-800">
                  <div className="flex flex-wrap items-center gap-2.5">
                    <button
                      type="button"
                      onClick={() =>
                        setStudioResource({
                          id: `book_${b.id}`,
                          folderId: 'root',
                          classId: 'library',
                          className: b.category,
                          title: b.title,
                          fileType: inferDriveFileTypeFromBook(b),
                          url: b.resourceUrl || '',
                          driveFileId: b.driveFileId,
                          sizeLabel: 'Library Copy',
                          summaryNotes: b.summaryMarkdown || b.description || `${b.title} — ${b.author}`,
                          visibility: 'SCHOOL',
                          ownerId: b.createdBy || user.uid,
                          ownerName: b.author,
                        })
                      }
                      className="inline-flex items-center gap-1 whitespace-nowrap shrink-0 font-semibold text-indigo-600 hover:underline dark:text-indigo-400"
                    >
                      <Eye className="h-3 w-3" />
                      <span>Preview Studio</span>
                    </button>
                    <button
                      type="button"
                      onClick={() => setReadingBook(b)}
                      className="whitespace-nowrap shrink-0 font-semibold text-blue-600 hover:underline dark:text-blue-400"
                    >
                      Summary
                    </button>
                    {b.resourceUrl && (
                      <a
                        href={b.resourceUrl}
                        target="_blank"
                        rel="noopener noreferrer"
                        download={b.resourceUrl.startsWith('data:') ? b.title : undefined}
                        className="inline-flex items-center gap-1 whitespace-nowrap shrink-0 font-semibold text-emerald-600 hover:underline dark:text-emerald-400"
                      >
                        <ExternalLink className="h-3 w-3" />
                        <span>{inferDriveFileTypeFromBook(b) === 'VIDEO' ? 'Watch Source' : 'Download'}</span>
                      </a>
                    )}
                  </div>
                  <div className="flex flex-wrap items-center gap-2">
                    <button
                      type="button"
                      onClick={() => handleRequestBorrow(b)}
                      className={`whitespace-nowrap shrink-0 rounded-lg px-3 py-1.5 font-semibold text-white ${palette.primaryBg}`}
                    >
                      Request Borrow
                    </button>
                    {isStaff && (
                      <button
                        type="button"
                        onClick={() => handleDeleteBook(b)}
                        title={`Remove ${b.title}`}
                        aria-label={`Remove ${b.title}`}
                        className="inline-flex items-center gap-1 whitespace-nowrap shrink-0 rounded-lg border border-rose-200 px-2.5 py-1.5 font-semibold text-rose-600 hover:bg-rose-50 dark:border-rose-900/50 dark:text-rose-400 dark:hover:bg-rose-950/30"
                      >
                        <Trash2 className="h-3.5 w-3.5" />
                        <span>Remove</span>
                      </button>
                    )}
                  </div>
                </div>
              </div>
            ))}
            {filteredBooks.length === 0 && (
              <div className="sm:col-span-2 lg:col-span-3">
                <IllustratedEmptyState
                  scene="library"
                  title="No digital textbooks or guides match your search"
                  description="Try another subject keyword or upload a PDF study guide from your device or Google Drive."
                />
              </div>
            )}
          </div>

          {readingBook && (
            <div className="rounded-2xl border border-blue-200 bg-white p-6 dark:border-blue-900/50 dark:bg-slate-900">
              <div className="flex items-start justify-between gap-3">
                <div>
                  <h3 className="font-display text-lg font-bold text-slate-900 dark:text-white">
                    {readingBook.title}
                  </h3>
                  <p className="text-xs text-slate-500">
                    {readingBook.author} · {readingBook.category}
                  </p>
                </div>
                <div className="flex items-center gap-3">
                  {readingBook.resourceUrl && (
                    <a
                      href={readingBook.resourceUrl}
                      target="_blank"
                      rel="noreferrer"
                      download={readingBook.resourceUrl.startsWith('data:') ? readingBook.title : undefined}
                      className="inline-flex items-center gap-1 text-xs font-semibold text-blue-600 hover:underline dark:text-blue-400"
                    >
                      <ExternalLink className="h-3.5 w-3.5" />
                      <span>Open Attached File</span>
                    </a>
                  )}
                  <button
                    type="button"
                    onClick={() => setReadingBook(null)}
                    className="text-xs font-semibold text-slate-500 hover:underline"
                  >
                    Close Reader
                  </button>
                </div>
              </div>
              <div className="mt-4 rounded-xl border border-slate-200/80 bg-slate-50 p-4 dark:border-slate-800 dark:bg-slate-950">
                <FormattedAiResponse
                  text={readingBook.summaryMarkdown || readingBook.description || 'No digital summary uploaded yet.'}
                  compact
                />
              </div>
            </div>
          )}

          {/* Borrowing Records */}
          <div className="rounded-2xl border border-slate-200 bg-white p-5 dark:border-slate-800 dark:bg-slate-900">
            <h3 className="font-display text-base font-bold text-slate-900 dark:text-white">
              Borrowing & Reading Progress ({borrowings.length})
            </h3>
            <div className="mt-3 space-y-2.5">
              {borrowings.map((rec) => (
                <div
                  key={rec.id}
                  className="flex flex-wrap items-center justify-between gap-3 rounded-xl border border-slate-200/80 p-3 text-xs dark:border-slate-800"
                >
                  <div>
                    <div className="font-semibold text-slate-900 dark:text-white">{rec.bookTitle}</div>
                    <div className="text-[11px] text-slate-500">
                      {rec.studentName} · Status: <strong>{rec.status}</strong>
                      {rec.dueDate ? ` · Due ${rec.dueDate}` : ''}
                    </div>
                  </div>
                  <div className="flex flex-wrap items-center gap-3">
                    {rec.studentId === user.uid && (
                      <label className="flex items-center gap-2 text-[11px] text-slate-500">
                        <span>Progress {rec.readingProgress}%</span>
                        <input
                          type="range"
                          min={0}
                          max={100}
                          value={rec.readingProgress}
                          onChange={(e) =>
                            void updateRecord('borrowingRecords', rec.id, {
                              readingProgress: Number(e.target.value),
                            }).catch((err) =>
                              notify(err instanceof Error ? err.message : 'Unable to save reading progress.', 'error')
                            )
                          }
                        />
                      </label>
                    )}
                    {isStaff && rec.status === 'REQUESTED' && (
                      <button
                        type="button"
                        onClick={() => handleUpdateBorrowStatus(rec, 'BORROWED')}
                        className="rounded-lg bg-emerald-600 px-3 py-1.5 font-semibold text-white"
                      >
                        Approve Borrow
                      </button>
                    )}
                    {isStaff && rec.status === 'BORROWED' && (
                      <button
                        type="button"
                        onClick={() => handleUpdateBorrowStatus(rec, 'RETURNED')}
                        className="rounded-lg border border-slate-200 px-3 py-1.5 font-semibold dark:border-slate-700"
                      >
                        Mark Returned
                      </button>
                    )}
                  </div>
                </div>
              ))}
            </div>
          </div>
        </div>
      ) : section === 'resources' ? (
        <div className="space-y-6">
          <div className="flex flex-wrap items-center gap-2 rounded-2xl border border-slate-200 bg-white px-4 py-2.5 dark:border-slate-800 dark:bg-slate-900">
            <Search className="h-4 w-4 text-slate-400" />
            <input
              value={resourceSearch}
              onChange={(e) => setResourceSearch(e.target.value)}
              placeholder="Search slides, PDFs, Word docs, spreadsheets, or saved course handouts..."
              className="min-w-[200px] flex-1 bg-transparent text-xs text-slate-800 outline-none dark:text-slate-100"
            />
            <div className="flex flex-wrap gap-1">
              {(['ALL', 'SLIDE', 'PDF', 'DOC', 'CSV', 'HTML', 'IMAGE', 'VIDEO'] as const).map((ft) => (
                <button
                  key={ft}
                  type="button"
                  onClick={() => setResourceTypeFilter(ft)}
                  className={`inline-flex items-center gap-1 whitespace-nowrap shrink-0 rounded-lg px-2.5 py-1 text-[11px] font-semibold transition ${
                    resourceTypeFilter === ft
                      ? `${palette.primaryBg} text-white`
                      : 'border border-slate-200 bg-slate-50 text-slate-600 hover:bg-slate-100 dark:border-slate-700 dark:bg-slate-800 dark:text-slate-300'
                  }`}
                >
                  {ft === 'VIDEO' && <Video className="h-3 w-3" />}
                  <span>{ft === 'ALL' ? 'All Formats' : ft === 'VIDEO' ? 'Videos' : ft}</span>
                </button>
              ))}
            </div>
          </div>

          {isStaff && (
            <form
              onSubmit={handlePublishCourseResource}
              className="space-y-3 rounded-2xl border border-slate-200 bg-white p-5 text-xs dark:border-slate-800 dark:bg-slate-900"
            >
              <div className="font-display text-sm font-bold text-slate-900 dark:text-white">
                Publish Course File, Slide Deck, PDF, Workbook, or Video
              </div>
              <div className="grid gap-3 sm:grid-cols-3">
                <input
                  value={resTitle}
                  onChange={(e) => setResTitle(e.target.value)}
                  placeholder="Resource Title (e.g. Lab Demo Video.mp4 or Slides.pptx)"
                  className="rounded-xl border border-slate-200 px-3 py-2 dark:border-slate-700 dark:bg-slate-950"
                />
                <select
                  value={resClassId}
                  onChange={(e) => setResClassId(e.target.value)}
                  className="rounded-xl border border-slate-200 px-3 py-2 dark:border-slate-700 dark:bg-slate-950"
                >
                  <option value="">All Campus / General</option>
                  {classes.map((c) => (
                    <option key={c.id} value={c.id}>
                      {c.name}
                    </option>
                  ))}
                </select>
                <button
                  type="submit"
                  className={`inline-flex items-center justify-center gap-1.5 rounded-xl px-4 py-2 font-semibold text-white ${palette.primaryBg}`}
                >
                  <Plus className="h-3.5 w-3.5" />
                  <span>Publish to Course Studio</span>
                </button>
              </div>
              <div className="grid gap-3 sm:grid-cols-2">
                <input
                  type="url"
                  value={resVideoUrl}
                  onChange={(e) => setResVideoUrl(e.target.value)}
                  placeholder="Paste video link (https:// YouTube, Vimeo, Drive, MP4/WebM)..."
                  className="w-full rounded-xl border border-slate-200 px-3 py-2 dark:border-slate-700 dark:bg-slate-950"
                />
                <DualFileUploadPicker
                  compact
                  value={resAttachment}
                  onChange={(item) => {
                    setResAttachment(item);
                    if (item && !resTitle.trim()) setResTitle(item.name);
                    if (item?.textContent && !resNotes.trim()) setResNotes(item.textContent.slice(0, 4900));
                  }}
                  notify={notify}
                  deviceLabel="Upload Video / PPTX / PDF / DOC"
                  driveLabel="Import Video or File from Drive"
                />
              </div>
              {resVideoUrl.trim() && isPreviewableVideoUrl(resVideoUrl) && (
                <InlineVideoPreviewCard
                  title={resTitle.trim() || 'Linked Video Lesson Preview'}
                  url={resVideoUrl.trim()}
                  sourceLabel="Video Link"
                  maxVideoHeightClass="max-h-[240px]"
                  onRemove={() => setResVideoUrl('')}
                />
              )}
              <textarea
                rows={2}
                value={resNotes}
                onChange={(e) => setResNotes(e.target.value)}
                placeholder="Optional video description, slide markdown outline (# Slide Title ... ---), notes, or CSV rows..."
                className="w-full rounded-xl border border-slate-200 p-2.5 dark:border-slate-700 dark:bg-slate-950"
              />
            </form>
          )}

          <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-3">
            {visibleDriveResources.map((r) => (
              <div
                key={r.id}
                className="flex flex-col justify-between rounded-2xl border border-slate-200 bg-white p-4 dark:border-slate-800 dark:bg-slate-900"
              >
                <div>
                  <div className="flex items-center justify-between gap-2 text-[11px] font-semibold uppercase tracking-wider text-slate-400">
                    <span>
                      {r.fileType} · {r.sizeLabel}
                    </span>
                    <span className="truncate">{r.className || 'Campus'}</span>
                  </div>
                  <h4 className="mt-1.5 font-display text-sm font-bold text-slate-900 dark:text-white">
                    {r.title}
                  </h4>
                  <p className="mt-1 line-clamp-2 text-xs text-slate-600 dark:text-slate-400">
                    {r.summaryNotes || `Shared by ${r.ownerName}`}
                  </p>
                </div>
                <div className="mt-4 space-y-3 border-t border-slate-100 pt-3 text-xs dark:border-slate-800">
                  {inlineVideoId === r.id && r.fileType === 'VIDEO' && r.url && (
                    <div className="overflow-hidden rounded-xl border border-slate-200 dark:border-slate-700">
                      <VideoStudioPlayer
                        videoUrl={r.url}
                        title={r.title}
                        mimeType={r.mimeType}
                        sizeLabel={r.sizeLabel}
                        compact
                      />
                    </div>
                  )}
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <div className="flex flex-wrap items-center gap-2">
                      {r.fileType === 'VIDEO' && r.url && (
                        <button
                          type="button"
                          onClick={() => setInlineVideoId((prev) => (prev === r.id ? null : r.id))}
                          className="inline-flex items-center gap-1 whitespace-nowrap shrink-0 rounded-lg border border-indigo-200 bg-indigo-50 px-2.5 py-1.5 font-semibold text-indigo-700 hover:bg-indigo-100 dark:border-indigo-900/60 dark:bg-indigo-950/40 dark:text-indigo-300"
                        >
                          <Video className="h-3.5 w-3.5" />
                          <span>{inlineVideoId === r.id ? 'Hide Player' : 'Play Video'}</span>
                        </button>
                      )}
                      <button
                        type="button"
                        onClick={() => setStudioResource(r)}
                        className={`inline-flex items-center gap-1.5 whitespace-nowrap shrink-0 rounded-lg px-3 py-1.5 font-semibold text-white ${palette.primaryBg}`}
                      >
                        <Eye className="h-3.5 w-3.5" />
                        <span>Open in Studio</span>
                      </button>
                    </div>
                    <div className="flex flex-wrap items-center gap-2">
                      {r.url && (
                        <a
                          href={r.url}
                          target="_blank"
                          rel="noopener noreferrer"
                          className="inline-flex items-center gap-1 whitespace-nowrap shrink-0 font-semibold text-blue-600 hover:underline dark:text-blue-400"
                        >
                          <ExternalLink className="h-3 w-3" />
                          <span>Source</span>
                        </a>
                      )}
                      {isStaff && (
                        <button
                          type="button"
                          onClick={() => handleDeleteDriveResource(r)}
                          title={`Remove ${r.title}`}
                          aria-label={`Remove ${r.title}`}
                          className="inline-flex items-center gap-1 whitespace-nowrap shrink-0 rounded-lg border border-rose-200 px-2 py-1 font-semibold text-rose-600 hover:bg-rose-50 dark:border-rose-900/50 dark:text-rose-400 dark:hover:bg-rose-950/30"
                        >
                          <Trash2 className="h-3 w-3" />
                          <span>Remove</span>
                        </button>
                      )}
                    </div>
                  </div>
                </div>
              </div>
            ))}
            {visibleDriveResources.length === 0 && (
              <div className="sm:col-span-2 lg:col-span-3">
                <IllustratedEmptyState
                  scene="library"
                  title="No course slides, PDFs, or workbooks match this filter"
                  description="Upload a PowerPoint deck (.pptx), Word doc (.docx), PDF, or Excel workbook above to inspect it in the built-in multi-format Studio."
                />
              </div>
            )}
          </div>

          {savedCopies.length > 0 && (
            <div className="rounded-2xl border border-slate-200 bg-white p-5 dark:border-slate-800 dark:bg-slate-900">
              <h3 className="flex items-center gap-2 font-display text-sm font-bold text-slate-900 dark:text-white">
                <FileSpreadsheet className="h-4 w-4 text-emerald-600" />
                <span>Saved Offline Vault Copies ({savedCopies.length})</span>
              </h3>
              <div className="mt-3 grid gap-3 sm:grid-cols-2 lg:grid-cols-3">
                {savedCopies.map((c) => (
                  <div
                    key={c.id}
                    className="flex items-center justify-between gap-2 rounded-xl border border-slate-200/80 p-3 text-xs dark:border-slate-800"
                  >
                    <div className="min-w-0">
                      <div className="truncate font-bold text-slate-900 dark:text-white">{c.title}</div>
                      <div className="text-[11px] text-slate-500">
                        {c.fileType} · {c.sizeLabel}
                      </div>
                    </div>
                    <button
                      type="button"
                      onClick={() =>
                        setStudioResource({
                          id: c.id,
                          folderId: 'root',
                          classId: 'vault',
                          className: c.sourceNetworkName,
                          title: c.title,
                          fileType: c.fileType,
                          mimeType: c.mimeType,
                          localBlobKey: c.localBlobKey,
                          sizeLabel: c.sizeLabel,
                          summaryNotes: c.summaryNotes,
                          visibility: 'SCHOOL',
                          ownerId: c.ownerId,
                          ownerName: c.ownerName,
                        })
                      }
                      className="inline-flex shrink-0 items-center gap-1 rounded-lg border border-slate-200 px-2.5 py-1.5 font-semibold text-blue-600 hover:bg-blue-50 dark:border-slate-700 dark:text-blue-400"
                    >
                      <FileText className="h-3 w-3" />
                      <span>Preview</span>
                    </button>
                  </div>
                ))}
              </div>
            </div>
          )}
        </div>
      ) : (
        <div className="space-y-6">
          {/* Experiment Bundles */}
          <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-4">
            {EXPERIMENT_BUNDLES.map((bundle) => (
              <button
                key={bundle.name}
                type="button"
                onClick={() => {
                  const match = equipment.find((e) => e.category === bundle.category);
                  if (match) setEqId(match.id);
                  setBundleName(bundle.name);
                  setPurpose(`Experiment Bundle: ${bundle.name} (${bundle.items})`);
                  notify(`Loaded preset bundle "${bundle.name}".`, 'info');
                }}
                className="rounded-2xl border border-slate-200 bg-white p-4 text-left transition hover:border-blue-400 dark:border-slate-800 dark:bg-slate-900"
              >
                <div className="flex items-center gap-2">
                  <Sparkles className={`h-4 w-4 ${palette.primaryText}`} />
                  <span className="font-display text-sm font-bold text-slate-900 dark:text-white">
                    {bundle.name}
                  </span>
                </div>
                <p className="mt-1.5 text-[11px] text-slate-500">{bundle.items}</p>
              </button>
            ))}
          </div>

          <div className="grid gap-6 lg:grid-cols-12">
            {/* Request Reservation */}
            <form
              onSubmit={handleReserveLab}
              className="space-y-3 rounded-2xl border border-slate-200 bg-white p-5 text-xs lg:col-span-5 dark:border-slate-800 dark:bg-slate-900"
            >
              <div className="flex items-center gap-2">
                <Beaker className={`h-4 w-4 ${palette.primaryText}`} />
                <h3 className="font-display text-base font-bold text-slate-900 dark:text-white">
                  Book Lab Equipment
                </h3>
              </div>
              <select
                value={eqId || equipment[0]?.id || ''}
                onChange={(e) => setEqId(e.target.value)}
                className="w-full rounded-xl border border-slate-200 px-3 py-2 dark:border-slate-700 dark:bg-slate-950"
              >
                {equipment.map((eq) => (
                  <option key={eq.id} value={eq.id}>
                    {eq.code} — {eq.name} ({eq.availableUnits}/{eq.totalUnits} units)
                  </option>
                ))}
              </select>
              <div className="grid grid-cols-2 gap-2">
                <input
                  type="date"
                  value={resDate}
                  onChange={(e) => setResDate(e.target.value)}
                  className="rounded-xl border border-slate-200 px-3 py-2 dark:border-slate-700 dark:bg-slate-950"
                />
                <input
                  type="number"
                  min={1}
                  max={50}
                  value={qty}
                  onChange={(e) => setQty(Number(e.target.value))}
                  className="rounded-xl border border-slate-200 px-3 py-2 dark:border-slate-700 dark:bg-slate-950"
                />
              </div>
              <div className="grid grid-cols-2 gap-2">
                <input
                  type="time"
                  value={startTime}
                  onChange={(e) => setStartTime(e.target.value)}
                  className="rounded-xl border border-slate-200 px-3 py-2 dark:border-slate-700 dark:bg-slate-950"
                />
                <input
                  type="time"
                  value={endTime}
                  onChange={(e) => setEndTime(e.target.value)}
                  className="rounded-xl border border-slate-200 px-3 py-2 dark:border-slate-700 dark:bg-slate-950"
                />
              </div>
              <textarea
                rows={2}
                value={purpose}
                onChange={(e) => setPurpose(e.target.value)}
                placeholder="Experiment purpose / class lab..."
                className="w-full rounded-xl border border-slate-200 p-2.5 dark:border-slate-700 dark:bg-slate-950"
              />
              <button
                type="submit"
                className={`w-full rounded-xl py-2.5 font-semibold text-white ${palette.primaryBg}`}
              >
                Submit Booking Request
              </button>
            </form>

            {/* Reservations & Staff Add Equipment */}
            <div className="space-y-4 lg:col-span-7">
              {isStaff && (
                <form
                  onSubmit={handleAddEquipment}
                  className="grid gap-2.5 rounded-2xl border border-slate-200 bg-white p-4 text-xs sm:grid-cols-5 dark:border-slate-800 dark:bg-slate-900"
                >
                  <input
                    required
                    value={eqCode}
                    onChange={(e) => setEqCode(e.target.value)}
                    placeholder="Code (EQ-105)"
                    className="rounded-xl border border-slate-200 px-3 py-2 dark:border-slate-700 dark:bg-slate-950"
                  />
                  <input
                    required
                    value={eqName}
                    onChange={(e) => setEqName(e.target.value)}
                    placeholder="Equipment Name"
                    className="sm:col-span-2 rounded-xl border border-slate-200 px-3 py-2 dark:border-slate-700 dark:bg-slate-950"
                  />
                  <select
                    value={eqCategory}
                    onChange={(e) => setEqCategory(e.target.value as LabEquipment['category'])}
                    className="rounded-xl border border-slate-200 px-3 py-2 dark:border-slate-700 dark:bg-slate-950"
                  >
                    <option value="Biology">Biology</option>
                    <option value="Chemistry">Chemistry</option>
                    <option value="Physics">Physics</option>
                    <option value="Electronics">Electronics</option>
                  </select>
                  <div className="flex gap-1.5">
                    <input
                      type="number"
                      min={1}
                      value={eqUnits}
                      onChange={(e) => setEqUnits(Number(e.target.value))}
                      className="w-16 rounded-xl border border-slate-200 px-2 py-2 dark:border-slate-700 dark:bg-slate-950"
                    />
                    <button
                      type="submit"
                      className={`flex-1 rounded-xl px-3 py-2 font-semibold text-white ${palette.primaryBg}`}
                    >
                      Add
                    </button>
                  </div>
                </form>
              )}

              <div className="rounded-2xl border border-slate-200 bg-white p-5 dark:border-slate-800 dark:bg-slate-900">
                <h3 className="font-display text-base font-bold text-slate-900 dark:text-white">
                  Lab Reservations ({reservations.length})
                </h3>
                <div className="mt-3 space-y-2.5">
                  {reservations.map((r) => (
                    <div
                      key={r.id}
                      className="flex flex-wrap items-center justify-between gap-2 rounded-xl border border-slate-200/80 p-3 text-xs dark:border-slate-800"
                    >
                      <div>
                        <div className="font-semibold text-slate-900 dark:text-white">
                          {r.equipmentName} (x{r.quantity}) · {r.status}
                        </div>
                        <div className="text-[11px] text-slate-500">
                          {r.requesterName} · {r.date} {r.startTime}–{r.endTime}
                        </div>
                      </div>
                      <div className="flex gap-1.5">
                        {isStaff && r.status === 'PENDING' && (
                          <>
                            <button
                              type="button"
                              onClick={() =>
                                void updateRecord('labReservations', r.id, { status: 'CONFIRMED', reviewedBy: user.uid })
                                  .then(() => notify(`Confirmed reservation for ${r.equipmentName}.`, 'success'))
                                  .catch((err) => notify(err instanceof Error ? err.message : 'Failed to confirm reservation.', 'error'))
                              }
                              className="inline-flex items-center gap-1 whitespace-nowrap shrink-0 rounded-lg bg-emerald-600 px-2.5 py-1 text-[11px] font-semibold text-white"
                            >
                              <CheckCircle2 className="h-3 w-3" />
                              <span>Confirm</span>
                            </button>
                            <button
                              type="button"
                              onClick={() =>
                                void updateRecord('labReservations', r.id, { status: 'REJECTED', reviewedBy: user.uid })
                                  .then(() => notify(`Rejected reservation for ${r.equipmentName}.`, 'info'))
                                  .catch((err) => notify(err instanceof Error ? err.message : 'Failed to reject reservation.', 'error'))
                              }
                              className="inline-flex items-center gap-1 whitespace-nowrap shrink-0 rounded-lg bg-rose-600 px-2.5 py-1 text-[11px] font-semibold text-white"
                            >
                              <XCircle className="h-3 w-3" />
                              <span>Reject</span>
                            </button>
                          </>
                        )}
                        {r.requesterId === user.uid && (r.status === 'PENDING' || r.status === 'CONFIRMED') && (
                          <button
                            type="button"
                            onClick={() =>
                              askConfirm({
                                title: 'Cancel Lab Reservation',
                                description: `Cancel your reservation for ${r.equipmentName} on ${r.date}?`,
                                confirmLabel: 'Cancel Reservation',
                                variant: 'danger',
                                onConfirm: async () => {
                                  try {
                                    await updateRecord('labReservations', r.id, { status: 'CANCELLED' });
                                    notify('Lab reservation cancelled.', 'info');
                                  } catch (err: unknown) {
                                    notify(err instanceof Error ? err.message : 'Unable to cancel reservation.', 'error');
                                  }
                                },
                              })
                            }
                            className="whitespace-nowrap shrink-0 rounded-lg border border-slate-200 px-2.5 py-1 text-[11px] font-medium dark:border-slate-700"
                          >
                            Cancel
                          </button>
                        )}
                      </div>
                    </div>
                  ))}
                </div>
              </div>
            </div>
          </div>
        </div>
      )}

      {studioResource && (
        <CampusResourcePreviewModal
          resource={studioResource}
          user={user}
          canEditInCatalog={isStaff || studioResource.ownerId === user.uid}
          onClose={() => setStudioResource(null)}
          onShareToChat={
            onOpenChat
              ? () => {
                  setStudioResource(null);
                  onOpenChat();
                }
              : undefined
          }
          notify={notify}
        />
      )}
    </div>
  );
};
