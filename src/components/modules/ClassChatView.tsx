import React, { useEffect, useMemo, useRef, useState } from 'react';
import { addDoc, collection, serverTimestamp } from 'firebase/firestore';
import {
  ExternalLink,
  Eye,
  FileText,
  Globe,
  Hash,
  Image as ImageIcon,
  Languages,
  Lock,
  Paperclip,
  Send,
  ShieldAlert,
  Trash2,
  Users,
  ZoomIn,
} from 'lucide-react';
import { db, handleFirestoreError, OperationType } from '../../lib/firebase';
import { deleteRecord } from '../../lib/firestoreService';
import { SUPPORTED_LANGUAGES, translateTextWithCache } from '../../lib/globalConnectivity';
import { enqueueOfflineMutation } from '../../lib/offlineSyncEngine';
import { moderateOutgoingMessage } from '../../lib/totpAndSafety';
import { ModuleContextProps } from '../../lib/roleTheme';
import {
  ClassChatMessage,
  DriveResource,
  SchoolClass,
} from '../../types/academic';
import { AttachedUploadItem, processDeviceFile } from '../../lib/fileUpload';
import { DualFileUploadPicker } from '../DualFileUploadPicker';
import { ImageLightboxModal } from '../ImageLightboxModal';
import { IllustratedEmptyState, MemphisIllustration, TabHeroBanner } from '../MemphisIllustration';
import { CampusResourcePreviewModal } from './HopeDriveStudioViewer';

export const ClassChatView: React.FC<
  ModuleContextProps & {
    classes: SchoolClass[];
    messages: ClassChatMessage[];
    resources: DriveResource[];
    selectedClassId?: string;
    onSelectClassId?: (id: string) => void;
    allowCrossSchool?: boolean;
    lowBandwidthMode?: boolean;
  }
> = ({
  user,
  palette,
  notify,
  askConfirm,
  classes,
  messages,
  resources,
  selectedClassId = '',
  onSelectClassId,
  allowCrossSchool = true,
  lowBandwidthMode = false,
}) => {
  const isStaff = user.role === 'TEACHER' || user.role === 'ADMINISTRATOR' || user.role === 'MANAGER';

  const channels = useMemo(() => {
    const base = [
      ...(isStaff
        ? [
            {
              id: 'staff_lounge',
              name: 'Faculty & Teachers Lounge',
              subtitle: 'Staff Only · Private collaboration',
              classId: '',
              restricted: true,
              isInterschool: false,
            },
            ...(allowCrossSchool
              ? [
                  {
                    id: 'coteaching_network',
                    name: 'Global Co-Teaching Network',
                    subtitle: 'Cross-School Educators · Co-hosted lessons',
                    classId: '',
                    restricted: true,
                    isInterschool: true,
                  },
                ]
              : []),
          ]
        : []),
      {
        id: 'campus_general',
        name: 'Campus Common Room',
        subtitle: 'School-wide cohort chat',
        classId: '',
        restricted: false,
        isInterschool: false,
      },
      ...(allowCrossSchool
        ? [
            {
              id: 'global_peer_exchange',
              name: 'Interschool Exchange Room',
              subtitle: 'COPPA/GDPR Moderated · Global partner clubs',
              classId: '',
              restricted: false,
              isInterschool: true,
            },
          ]
        : []),
      ...classes.map((c) => ({
        id: c.id,
        name: c.name,
        subtitle: `${c.gradeLevel} · ${c.teacherName}`,
        classId: c.id,
        restricted: false,
        isInterschool: false,
      })),
    ];
    return base;
  }, [classes, isStaff, allowCrossSchool]);

  const [localChannelId, setLocalChannelId] = useState<string>(
    selectedClassId || (isStaff ? 'staff_lounge' : classes[0]?.id || 'campus_general')
  );
  const activeChannelId = selectedClassId || localChannelId;
  const activeChannel = channels.find((c) => c.id === activeChannelId) || channels[0];

  const [text, setText] = useState('');
  const [selectedAttachmentId, setSelectedAttachmentId] = useState('');
  const [directAttachment, setDirectAttachment] = useState<AttachedUploadItem | null>(null);
  const [sending, setSending] = useState(false);
  const [dragOver, setDragOver] = useState(false);
  const [lightbox, setLightbox] = useState<{ src: string; title: string; subtitle?: string } | null>(null);
  const [previewResource, setPreviewResource] = useState<DriveResource | null>(null);
  const [failedImgIds, setFailedImgIds] = useState<Record<string, boolean>>({});
  const [loadedLowBwImages, setLoadedLowBwImages] = useState<Record<string, boolean>>({});
  const [targetLanguage, setTargetLanguage] = useState<string>(user.preferredLanguage || 'English');
  const [translatedByMsgId, setTranslatedByMsgId] = useState<
    Record<string, { text: string; lang: string; busy?: boolean }>
  >({});
  const [safetyAlert, setSafetyAlert] = useState<{ reason: string; suggestion?: string } | null>(null);

  const messagesEndRef = useRef<HTMLDivElement | null>(null);
  const quickImageInputRef = useRef<HTMLInputElement | null>(null);

  const channelMessages = useMemo(() => {
    return messages
      .filter((m) => m.channelId === activeChannel.id)
      .slice()
      .sort((a, b) => {
        const ta = (a.createdAt as { seconds?: number } | undefined)?.seconds || 0;
        const tb = (b.createdAt as { seconds?: number } | undefined)?.seconds || 0;
        return ta - tb;
      });
  }, [messages, activeChannel.id]);

  useEffect(() => {
    messagesEndRef.current?.scrollIntoView({ behavior: 'smooth', block: 'end' });
  }, [channelMessages.length, activeChannel.id]);

  const attachableResources = useMemo(() => {
    return resources.filter((r) => isStaff || r.visibility !== 'STAFF');
  }, [resources, isStaff]);

  const handleSelectChannel = (id: string, classId: string) => {
    setLocalChannelId(id);
    if (onSelectClassId) onSelectClassId(classId);
  };

  const attachFileDirectly = async (file: File) => {
    try {
      const processed = await processDeviceFile(file, { preferDriveWhenLarge: true, maxTextChars: 6000 });
      setDirectAttachment(processed);
      setSelectedAttachmentId('');
      notify(`Attached "${processed.name}" (${processed.sizeLabel}). Ready to send.`, 'success');
    } catch (err: unknown) {
      notify(err instanceof Error ? err.message : 'Unable to attach dropped/pasted file.', 'error');
    }
  };

  const handlePaste = async (e: React.ClipboardEvent<HTMLInputElement>) => {
    const items = Array.from(e.clipboardData?.items || []);
    const fileItem = items.find((it) => it.kind === 'file');
    if (!fileItem) return;
    const pastedFile = fileItem.getAsFile();
    if (!pastedFile) return;
    e.preventDefault();
    const namedFile =
      pastedFile.name && pastedFile.name !== 'image.png'
        ? pastedFile
        : new File([pastedFile], `clipboard-${Date.now()}.png`, { type: pastedFile.type || 'image/png' });
    await attachFileDirectly(namedFile);
  };

  const handleSendMessage = async (e: React.FormEvent) => {
    e.preventDefault();
    if (user.role === 'PARENT') {
      notify('Parent accounts use Family Messages instead of live class chat channels.', 'info');
      return;
    }
    if (activeChannel.id === 'staff_lounge' && !isStaff) {
      notify('Faculty Lounge is restricted to Teachers and Administrators.', 'error');
      return;
    }
    const attached = attachableResources.find((r) => r.id === selectedAttachmentId);
    if (!text.trim() && !attached && !directAttachment) return;

    const rawUrl = directAttachment?.url || attached?.url || '';
    const isSafeUrlForMessage =
      rawUrl.length > 0 &&
      rawUrl.length <= 255000 &&
      /^(https?:\/\/|\/|data:(image|video|audio|application|text)\/)/i.test(rawUrl);

    const safeText = (
      text.trim() ||
      `Shared ${directAttachment ? (directAttachment.fileType === 'IMAGE' ? 'image' : 'file') : 'resource'}: ${directAttachment?.name || attached?.title || 'Attachment'}`
    ).slice(0, 2000);

    setSending(true);
    setSafetyAlert(null);
    try {
      const moderation = await moderateOutgoingMessage({
        user,
        text: safeText,
        channel: 'CLASS_CHAT',
        minorContext: activeChannel.isInterschool || user.role === 'STUDENT' || !activeChannel.restricted,
        allowAiCheck: Boolean(text.trim()),
      });
      if (!moderation.safe) {
        setSafetyAlert({
          reason: moderation.reason,
          suggestion: moderation.redactedSuggestion,
        });
        notify(moderation.reason, 'error');
        return;
      }
      if (moderation.severity === 'WARN') {
        notify(moderation.reason, 'info');
      }

      const safeChannelId = activeChannel.id.replace(/[^a-zA-Z0-9_-]/g, '_').slice(0, 128) || 'campus_general';
      const payload: Record<string, unknown> = {
        channelId: safeChannelId,
        channelName: (activeChannel.name || 'Campus Chat').slice(0, 120),
        senderId: user.uid,
        senderName: (user.displayName || 'EduPulse Member').slice(0, 120),
        senderRole: user.role,
        text: safeText,
        ...(user.schoolId ? { schoolId: user.schoolId } : {}),
        ...(user.schoolName ? { schoolName: user.schoolName } : {}),
        ...(activeChannel.isInterschool ? { isInterschool: true } : {}),
        languageTag: targetLanguage,
        createdAt: serverTimestamp(),
      };
      if (activeChannel.classId) {
        payload.classId = activeChannel.classId.slice(0, 128);
      }
      if (directAttachment) {
        payload.attachmentTitle = directAttachment.name.slice(0, 160);
        payload.attachmentFileType = String(directAttachment.fileType || 'DOC').slice(0, 16);
        if (isSafeUrlForMessage) {
          payload.attachmentUrl = rawUrl;
        }
      } else if (attached) {
        payload.attachmentResourceId = attached.id.slice(0, 128);
        payload.attachmentTitle = attached.title.slice(0, 160);
        payload.attachmentFileType = String(attached.fileType || 'DOC').slice(0, 16);
        if (isSafeUrlForMessage) {
          payload.attachmentUrl = rawUrl;
        }
      }
      if (typeof navigator !== 'undefined' && !navigator.onLine) {
        await enqueueOfflineMutation('CHAT_MESSAGE', `Chat: ${activeChannel.name}`, {
          channelId: safeChannelId,
          channelName: activeChannel.name,
          isInterschool: Boolean(activeChannel.isInterschool),
          text: safeText,
        });
        setText('');
        setSelectedAttachmentId('');
        setDirectAttachment(null);
        notify('Offline: message saved to Sync Outbox and will post on reconnect.', 'info');
        return;
      }

      await addDoc(collection(db, 'classMessages'), payload);
      setText('');
      setSelectedAttachmentId('');
      setDirectAttachment(null);
    } catch (err: unknown) {
      let friendly = 'Unable to send message right now. Please check your permissions or connection.';
      try {
        handleFirestoreError(err, OperationType.CREATE, 'classMessages');
      } catch (caught: unknown) {
        const msg = caught instanceof Error ? caught.message : err instanceof Error ? err.message : '';
        if (msg.toLowerCase().includes('permission') || msg.toLowerCase().includes('missing or insufficient')) {
          friendly =
            user.status !== 'ACTIVE'
              ? 'Your account is pending activation before posting to live chat.'
              : 'Message rejected by channel security rules (verify attachment size or channel access).';
        } else if (msg && !msg.startsWith('{')) {
          friendly = msg;
        }
      }
      notify(friendly, 'error');
    } finally {
      setSending(false);
    }
  };

  const handleTranslateMessage = async (msg: ClassChatMessage) => {
    if (!msg.text?.trim()) return;
    setTranslatedByMsgId((prev) => ({
      ...prev,
      [msg.id]: { text: prev[msg.id]?.text || '', lang: targetLanguage, busy: true },
    }));
    try {
      const res = await translateTextWithCache(msg.text, targetLanguage);
      setTranslatedByMsgId((prev) => ({
        ...prev,
        [msg.id]: { text: res.translatedText, lang: targetLanguage, busy: false },
      }));
    } catch (err: unknown) {
      setTranslatedByMsgId((prev) => {
        const copy = { ...prev };
        delete copy[msg.id];
        return copy;
      });
      notify(err instanceof Error ? err.message : 'Translation failed.', 'error');
    }
  };

  const handleDeleteMessage = (msg: ClassChatMessage) => {
    askConfirm({
      title: 'Delete Chat Message',
      description: 'Remove this message from the channel?',
      confirmLabel: 'Delete Message',
      variant: 'danger',
      onConfirm: async () => {
        try {
          await deleteRecord('classMessages', msg.id);
          notify('Message deleted.', 'info');
        } catch (err: unknown) {
          notify(err instanceof Error ? err.message : 'Unable to delete message.', 'error');
        }
      },
    });
  };

  const resolveChatImageUrl = (m: ClassChatMessage): string | null => {
    if (!m.attachmentUrl || failedImgIds[m.id]) return null;
    const url = m.attachmentUrl.trim();
    if (url.startsWith('data:image/') || url.startsWith('blob:')) return url;
    const driveMatch = url.match(/drive\.google\.com\/file\/d\/([a-zA-Z0-9_-]+)/i);
    if (driveMatch?.[1] && m.attachmentFileType === 'IMAGE') {
      return `https://lh3.googleusercontent.com/d/${driveMatch[1]}=w1200`;
    }
    if (
      m.attachmentFileType === 'IMAGE' ||
      /\.(png|jpe?g|webp|gif|svg)(\?|$)/i.test(url)
    ) {
      return url;
    }
    return null;
  };

  return (
    <div className="space-y-6">
      <TabHeroBanner
        scene="class_chat"
        eyebrow="Live Cohort Communication"
        title="Class Chat & Faculty Lounge"
        subtitle="Real-time cohort discussions · Staff-only lounge · Image lightbox & Course Library sharing"
        leadingVisual={
          <div className={`flex h-10 w-10 shrink-0 items-center justify-center rounded-xl ${palette.softBg}`}>
            <Users className={`h-5 w-5 ${palette.primaryText}`} />
          </div>
        }
      />

      <div className="grid items-stretch gap-4 lg:grid-cols-12">
        {/* Channels Directory */}
        <div className="flex flex-col rounded-2xl border border-slate-200 bg-white p-4 lg:col-span-4 lg:h-[620px] dark:border-slate-800 dark:bg-slate-900">
          <div className="flex items-center justify-between border-b border-slate-100 pb-3 dark:border-white/10">
            <h2 className="font-display text-sm font-bold text-slate-900 dark:text-white">
              Live Channels ({channels.length})
            </h2>
            <Users className="h-4 w-4 text-slate-400" />
          </div>
          <div className="mt-3 flex-1 space-y-1.5 overflow-y-auto text-xs">
            {channels.map((ch) => {
              const active = ch.id === activeChannel.id;
              const msgCount = messages.filter((m) => m.channelId === ch.id).length;
              return (
                <button
                  key={ch.id}
                  type="button"
                  onClick={() => handleSelectChannel(ch.id, ch.classId)}
                  className={`flex w-full items-center justify-between rounded-xl px-3 py-2.5 text-left transition ${
                    active
                      ? `${palette.primaryBg} text-white`
                      : 'text-slate-700 hover:bg-slate-100 dark:text-slate-200 dark:hover:bg-white/10'
                  }`}
                >
                  <div className="min-w-0 flex-1">
                    <div className="flex items-center gap-1.5 font-semibold">
                      {ch.restricted ? (
                        <Lock className="h-3.5 w-3.5 shrink-0 opacity-85" />
                      ) : ch.isInterschool ? (
                        <Globe className="h-3.5 w-3.5 shrink-0 opacity-85" />
                      ) : (
                        <Hash className="h-3.5 w-3.5 shrink-0 opacity-80" />
                      )}
                      <span className="truncate">{ch.name}</span>
                    </div>
                    <div
                      className={`mt-0.5 truncate text-[10px] ${
                        active ? 'text-white/80' : 'text-slate-500 dark:text-slate-400'
                      }`}
                    >
                      {ch.subtitle}
                    </div>
                  </div>
                  <span className="ml-2 font-mono text-[11px] tabular-nums opacity-80">{msgCount}</span>
                </button>
              );
            })}
          </div>
        </div>

        {/* Active Conversation Stream */}
        <div
          onDragOver={(e) => {
            e.preventDefault();
            setDragOver(true);
          }}
          onDragLeave={() => setDragOver(false)}
          onDrop={async (e) => {
            e.preventDefault();
            setDragOver(false);
            const dropped = e.dataTransfer.files?.[0];
            if (dropped) await attachFileDirectly(dropped);
          }}
          className={`flex min-h-[520px] flex-col rounded-2xl border bg-white lg:col-span-8 lg:h-[620px] dark:bg-slate-900 ${
            dragOver
              ? 'border-blue-500 ring-2 ring-blue-500/25'
              : 'border-slate-200 dark:border-slate-800'
          }`}
        >
        <div className="flex flex-col justify-between gap-4 border-b border-slate-100 px-5 py-4 sm:flex-row sm:items-center dark:border-white/10">
          <div className="min-w-0 flex-1">
            <div className="flex flex-wrap items-center gap-2">
              <h3 className="font-display text-base font-bold text-slate-900 dark:text-white">
                {activeChannel.name}
              </h3>
              {activeChannel.restricted && (
                <span className="inline-flex items-center gap-1 rounded-md bg-amber-50 px-2 py-0.5 text-[10px] font-bold text-amber-700 dark:bg-amber-950/50 dark:text-amber-300">
                  <Lock className="h-2.5 w-2.5" /> Staff Only
                </span>
              )}
              {activeChannel.isInterschool && (
                <span className="inline-flex items-center gap-1 rounded-md bg-blue-50 px-2 py-0.5 text-[10px] font-bold text-blue-700 dark:bg-blue-950/50 dark:text-blue-300">
                  <Globe className="h-2.5 w-2.5" /> Cross-School · Child-Safety Guarded
                </span>
              )}
            </div>
            <p className="text-[11px] text-slate-500 dark:text-slate-400">
              {activeChannel.subtitle} · {channelMessages.length} messages · Paste or drop images directly
            </p>
            <div className="mt-2 flex flex-wrap items-center gap-2 text-[11px]">
              <Languages className="h-3.5 w-3.5 text-slate-400" />
              <span className="text-slate-500 dark:text-slate-400">Translate to:</span>
              <select
                value={targetLanguage}
                onChange={(e) => setTargetLanguage(e.target.value)}
                aria-label="Chat translation language"
                className="rounded-lg border border-slate-200 bg-white px-2 py-1 text-[11px] font-medium dark:border-slate-700 dark:bg-slate-950"
              >
                {SUPPORTED_LANGUAGES.map((lang) => (
                  <option key={lang} value={lang}>
                    {lang}
                  </option>
                ))}
              </select>
            </div>
          </div>
          <MemphisIllustration
            scene="class_chat"
            className="aspect-[16/9] w-full shrink-0 sm:h-28 sm:w-52"
            imgClassName="h-full w-full object-cover"
          />
        </div>

        <div className="flex-1 space-y-3 overflow-y-auto p-5 text-xs">
          {channelMessages.length === 0 ? (
            <div className="py-6">
              <IllustratedEmptyState
                scene="class_chat"
                title={`No messages in ${activeChannel.name} yet`}
                description="Start a class discussion, paste a screenshot, or attach a file from your device, Google Drive, or Course Library below."
              />
            </div>
          ) : (
            channelMessages.map((m) => {
              const mine = m.senderId === user.uid;
              const resolvedImgSrc = resolveChatImageUrl(m);
              const hasInlineImage = Boolean(resolvedImgSrc);
              const translatedEntry = translatedByMsgId[m.id];
              const allowImgRender = !lowBandwidthMode || loadedLowBwImages[m.id];
              return (
                <div key={m.id} className={`flex flex-col ${mine ? 'items-end' : 'items-start'}`}>
                  <div className="mb-1 flex flex-wrap items-center gap-2 text-[10px] text-slate-500 dark:text-slate-400">
                    <span className="font-semibold">{m.senderName}</span>
                    {m.schoolName && (
                      <>
                        <span aria-hidden="true">·</span>
                        <span>{m.schoolName}</span>
                      </>
                    )}
                    <span aria-hidden="true">·</span>
                    <span>
                      {m.senderRole === 'STUDENT'
                        ? 'Student'
                        : m.senderRole === 'TEACHER'
                        ? 'Teacher'
                        : m.senderRole === 'MANAGER'
                        ? 'Manager'
                        : 'Admin'}
                    </span>
                    {m.text && (
                      <button
                        type="button"
                        disabled={translatedEntry?.busy}
                        onClick={() => void handleTranslateMessage(m)}
                        className="inline-flex items-center gap-0.5 font-semibold text-blue-600 hover:underline dark:text-blue-400"
                      >
                        <Languages className="h-2.5 w-2.5" />
                        <span>{translatedEntry?.busy ? 'Translating...' : `Translate (${targetLanguage})`}</span>
                      </button>
                    )}
                    {(mine || user.role === 'ADMINISTRATOR' || user.role === 'MANAGER') && (
                      <button
                        type="button"
                        onClick={() => handleDeleteMessage(m)}
                        aria-label="Delete message"
                        className="text-rose-500 hover:underline"
                      >
                        <Trash2 className="h-3 w-3" />
                      </button>
                    )}
                  </div>
                  <div
                    className={`max-w-[84%] rounded-2xl px-4 py-2.5 leading-relaxed ${
                      mine
                        ? 'bg-teal-700 text-white dark:bg-teal-600'
                        : 'border border-slate-200/80 bg-slate-100 text-slate-900 dark:border-slate-800 dark:bg-slate-800 dark:text-slate-100'
                    }`}
                  >
                    {m.text && <p className="whitespace-pre-wrap">{m.text}</p>}

                    {translatedEntry?.text && !translatedEntry.busy && (
                      <div
                        className={`mt-2 rounded-xl border px-2.5 py-1.5 text-[11px] ${
                          mine
                            ? 'border-white/25 bg-black/20 text-white'
                            : 'border-blue-200 bg-blue-50 text-slate-800 dark:border-blue-900/50 dark:bg-blue-950/30 dark:text-slate-100'
                        }`}
                      >
                        <div className="text-[10px] font-bold uppercase opacity-75">
                          {translatedEntry.lang} Translation
                        </div>
                        <p className="mt-0.5 whitespace-pre-wrap">{translatedEntry.text}</p>
                      </div>
                    )}

                    {hasInlineImage && resolvedImgSrc && !allowImgRender && (
                      <button
                        type="button"
                        onClick={() => setLoadedLowBwImages((prev) => ({ ...prev, [m.id]: true }))}
                        className="mt-2 inline-flex items-center gap-1.5 rounded-xl border border-current/25 px-3 py-1.5 text-[11px] font-semibold opacity-90 hover:opacity-100"
                      >
                        <ImageIcon className="h-3.5 w-3.5" />
                        <span>Data Saver: Load Image ({m.attachmentTitle || 'Image'})</span>
                      </button>
                    )}

                    {hasInlineImage && resolvedImgSrc && allowImgRender && (
                      <button
                        type="button"
                        onClick={() =>
                          setLightbox({
                            src: resolvedImgSrc,
                            title: m.attachmentTitle || 'Shared Image',
                            subtitle: `Shared by ${m.senderName} in ${activeChannel.name}`,
                          })
                        }
                        className="group relative mt-2 block overflow-hidden rounded-xl border border-white/20 bg-white/10 text-left"
                      >
                        <img
                          src={resolvedImgSrc}
                          alt={m.attachmentTitle || 'Shared chat image'}
                          referrerPolicy="no-referrer"
                          onError={() => setFailedImgIds((prev) => ({ ...prev, [m.id]: true }))}
                          className="max-h-64 max-w-full rounded-xl object-contain bg-white"
                        />
                        <span className="mt-1 flex items-center justify-between gap-2 px-1.5 pb-1 text-[10px] font-semibold opacity-90">
                          <span className="truncate">{m.attachmentTitle || 'Image'}</span>
                          <span className="inline-flex shrink-0 items-center gap-1">
                            <ZoomIn className="h-3 w-3" />
                            <span>Zoom</span>
                          </span>
                        </span>
                      </button>
                    )}

                    {m.attachmentTitle && !hasInlineImage && (
                      <div
                        className={`mt-2 flex items-center justify-between gap-2 rounded-xl px-3 py-2 text-[11px] ${
                          mine ? 'bg-black/20 text-white' : 'bg-white text-slate-800 dark:bg-slate-900 dark:text-slate-100'
                        }`}
                      >
                        <span className="flex items-center gap-1.5 truncate font-semibold">
                          <FileText className="h-3.5 w-3.5 shrink-0" />
                          <span className="truncate">
                            {m.attachmentTitle} ({m.attachmentFileType || 'FILE'})
                          </span>
                        </span>
                        <div className="flex items-center gap-2 shrink-0">
                          <button
                            type="button"
                            onClick={() => {
                              const matched = m.attachmentResourceId
                                ? resources.find((r) => r.id === m.attachmentResourceId)
                                : undefined;
                              setPreviewResource(
                                matched || {
                                  id: `chat_${m.id}`,
                                  folderId: 'root',
                                  classId: activeChannel.classId || 'chat',
                                  className: activeChannel.name,
                                  title: m.attachmentTitle || 'Shared File',
                                  fileType: m.attachmentFileType || 'DOC',
                                  url: m.attachmentUrl || '',
                                  sizeLabel: 'Attachment',
                                  summaryNotes: m.text,
                                  visibility: 'CLASS',
                                  ownerId: m.senderId,
                                  ownerName: m.senderName,
                                }
                              );
                            }}
                            className="inline-flex shrink-0 items-center gap-1 font-semibold underline"
                          >
                            <Eye className="h-3 w-3" />
                            <span>Preview</span>
                          </button>
                          {m.attachmentUrl && (
                            <a
                              href={m.attachmentUrl}
                              target="_blank"
                              rel="noreferrer"
                              download={m.attachmentUrl.startsWith('data:') ? m.attachmentTitle : undefined}
                              className="inline-flex shrink-0 items-center gap-1 underline"
                            >
                              <span>Open</span>
                              <ExternalLink className="h-3 w-3" />
                            </a>
                          )}
                        </div>
                      </div>
                    )}
                  </div>
                </div>
              );
            })
          )}
          <div ref={messagesEndRef} />
        </div>

        {/* Message, Image, Device/Drive & Course Library File Composer */}
        <form
          onSubmit={handleSendMessage}
          className="space-y-2.5 border-t border-slate-100 p-4 text-xs dark:border-white/10"
        >
          {safetyAlert && (
            <div className="flex flex-wrap items-center justify-between gap-2 rounded-xl border border-rose-200 bg-rose-50 px-3 py-2 text-[11px] text-rose-800 dark:border-rose-900/50 dark:bg-rose-950/30 dark:text-rose-200">
              <span className="flex items-center gap-1.5 font-medium">
                <ShieldAlert className="h-3.5 w-3.5 shrink-0" />
                <span>{safetyAlert.reason}</span>
              </span>
              {safetyAlert.suggestion && (
                <button
                  type="button"
                  onClick={() => {
                    setText(safetyAlert.suggestion || '');
                    setSafetyAlert(null);
                  }}
                  className="rounded-lg border border-rose-300 bg-white px-2 py-0.5 text-[10px] font-bold text-rose-700 dark:border-rose-800 dark:bg-slate-900 dark:text-rose-300"
                >
                  Use Redacted Draft
                </button>
              )}
            </div>
          )}
          <input
            ref={quickImageInputRef}
            type="file"
            accept="image/png,image/jpeg,image/webp,image/gif"
            onChange={async (e) => {
              const f = e.target.files?.[0];
              e.target.value = '';
              if (f) await attachFileDirectly(f);
            }}
            className="hidden"
          />
          <DualFileUploadPicker
            compact
            value={directAttachment}
            onChange={(item) => {
              setDirectAttachment(item);
              if (item) setSelectedAttachmentId('');
            }}
            notify={notify}
            deviceLabel="Attach File / Image"
            driveLabel="Attach from Google Drive"
            allowSaveDeviceCopyToDrive={false}
          />
          <div className="flex flex-wrap items-center gap-2">
            <Paperclip className="h-3.5 w-3.5 text-slate-400" />
            <select
              value={selectedAttachmentId}
              onChange={(e) => {
                setSelectedAttachmentId(e.target.value);
                if (e.target.value) setDirectAttachment(null);
              }}
              aria-label="Attach Course Library file"
              className="min-w-0 flex-1 rounded-xl border border-slate-200 px-3 py-1.5 text-[11px] dark:border-slate-700 dark:bg-slate-950"
            >
              <option value="">Or attach a Course Library resource...</option>
              {attachableResources.map((r) => (
                <option key={r.id} value={r.id}>
                  {r.title} ({r.fileType} · {r.sizeLabel})
                </option>
              ))}
            </select>
          </div>
          <div className="flex gap-2">
            <button
              type="button"
              onClick={() => quickImageInputRef.current?.click()}
              title="Send Photo / Screenshot"
              className="inline-flex shrink-0 items-center gap-1 rounded-xl border border-slate-200 bg-slate-50 px-3 py-2.5 font-semibold text-slate-700 hover:bg-slate-100 dark:border-slate-700 dark:bg-slate-800 dark:text-slate-200"
            >
              <ImageIcon className="h-3.5 w-3.5 text-blue-600 dark:text-blue-400" />
              <span className="hidden sm:inline">Photo</span>
            </button>
            <input
              value={text}
              onChange={(e) => setText(e.target.value)}
              onPaste={handlePaste}
              placeholder={`Message ${activeChannel.name} (or paste an image)...`}
              className="min-w-0 flex-1 rounded-xl border border-slate-200 px-3.5 py-2.5 dark:border-slate-700 dark:bg-slate-950"
            />
            <button
              type="submit"
              disabled={sending || (!text.trim() && !selectedAttachmentId && !directAttachment)}
              className={`inline-flex items-center gap-1.5 whitespace-nowrap shrink-0 rounded-xl px-4 py-2.5 font-semibold text-white disabled:opacity-50 ${palette.primaryBg}`}
            >
              <Send className="h-3.5 w-3.5" />
              <span>{sending ? 'Sending...' : 'Send'}</span>
            </button>
          </div>
        </form>
        </div>
      </div>

      {lightbox && (
        <ImageLightboxModal
          src={lightbox.src}
          title={lightbox.title}
          subtitle={lightbox.subtitle}
          onClose={() => setLightbox(null)}
        />
      )}

      {previewResource && (
        <CampusResourcePreviewModal
          resource={previewResource}
          user={user}
          onClose={() => setPreviewResource(null)}
          notify={notify}
        />
      )}
    </div>
  );
};
