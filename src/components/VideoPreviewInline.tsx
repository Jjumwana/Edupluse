import React, { useEffect, useMemo, useState } from 'react';
import { ExternalLink, Film, Loader2, Maximize2, X } from 'lucide-react';
import { AttachedUploadItem, formatBytesLabel } from '../lib/fileUpload';
import { getBlobFromVault } from '../lib/hopeDriveVault';
import {
  captureVideoPosterAndDuration,
  formatTimecode,
  isVideoLikeUrl,
  parseVideoSource,
} from '../lib/videoStudio';
import { VideoStudioPlayer, type VideoStudioPlayerProps } from './modules/VideoStudioPlayer';

const VIDEO_EXT_RE = /\.(mp4|webm|mov|m4v|ogv|ogg)(\?|#|$)/i;

export function isAttachedItemVideo(item: AttachedUploadItem | null | undefined): boolean {
  if (!item) return false;
  if (item.fileType === 'VIDEO') return true;
  if ((item.mimeType || '').toLowerCase().startsWith('video/')) return true;
  if (VIDEO_EXT_RE.test(item.name || '')) return true;
  if (item.url && isVideoLikeUrl(item.url)) return true;
  if (item.dataUrl && item.dataUrl.startsWith('data:video/')) return true;
  return false;
}

export function isPreviewableVideoUrl(rawUrl: string | null | undefined): boolean {
  const clean = String(rawUrl || '').trim();
  if (!clean) return false;
  if (clean.startsWith('blob:') || clean.startsWith('data:video/')) return true;
  if (!/^https?:\/\//i.test(clean) && !clean.startsWith('/')) return false;
  if (isVideoLikeUrl(clean)) return true;
  return /drive\.google\.com\/(?:file\/d\/|(?:open|uc)\?(?:[^#]*&)?id=)[A-Za-z0-9_-]{15,}/i.test(
    clean
  );
}

export function resolveVideoDirectUrl(options: {
  url?: string;
  dataUrl?: string;
  driveFileId?: string;
}): string {
  const { url, dataUrl, driveFileId } = options;
  if (dataUrl && dataUrl.startsWith('data:video/')) return dataUrl;
  const trimmedUrl = (url || '').trim();
  if (trimmedUrl && (isVideoLikeUrl(trimmedUrl) || trimmedUrl.startsWith('data:video/') || trimmedUrl.startsWith('blob:'))) {
    return trimmedUrl;
  }
  if (
    trimmedUrl &&
    /drive\.google\.com\/(?:file\/d\/|(?:open|uc)\?(?:[^#]*&)?id=)[A-Za-z0-9_-]{15,}/i.test(
      trimmedUrl
    )
  ) {
    return trimmedUrl;
  }
  if (driveFileId && /^[A-Za-z0-9_-]{15,}$/.test(driveFileId)) {
    return `https://drive.google.com/file/d/${driveFileId}/view`;
  }
  return trimmedUrl;
}

export interface VideoStudioModalProps extends VideoStudioPlayerProps {
  onClose: () => void;
}

export const VideoStudioModal: React.FC<VideoStudioModalProps> = ({
  onClose,
  title,
  ...playerProps
}) => {
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        e.stopPropagation();
        onClose();
      }
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [onClose]);

  return (
    <div
      role="dialog"
      aria-modal="true"
      aria-label={`Video Studio: ${title}`}
      className="fixed inset-0 z-[75] flex items-center justify-center bg-slate-950/85 p-2 backdrop-blur-xs sm:p-5"
      onClick={onClose}
    >
      <div
        onClick={(e) => e.stopPropagation()}
        className="flex h-[90vh] w-full max-w-6xl flex-col overflow-hidden rounded-2xl border border-slate-700 bg-slate-950 shadow-2xl"
      >
        <div className="flex items-center justify-between border-b border-slate-800 bg-slate-900 px-4 py-2 text-xs text-slate-200">
          <div className="flex min-w-0 items-center gap-2">
            <Film className="h-4 w-4 shrink-0 text-blue-400" />
            <span className="truncate font-semibold">EduPulse Video Studio</span>
            <span aria-hidden="true" className="text-slate-500">
              ·
            </span>
            <span className="truncate text-slate-400">{title}</span>
          </div>
          <button
            type="button"
            onClick={onClose}
            aria-label="Close Video Studio"
            className="inline-flex shrink-0 items-center gap-1 whitespace-nowrap rounded-lg border border-slate-700 bg-slate-800 px-2.5 py-1 text-[11px] font-semibold text-slate-200 hover:bg-slate-700"
          >
            <X className="h-3.5 w-3.5" />
            <span>Close</span>
          </button>
        </div>
        <div className="min-h-0 flex-1 overflow-hidden">
          <VideoStudioPlayer
            {...playerProps}
            title={title}
            compact={false}
            autoActivate
            hideDeckToggle={false}
          />
        </div>
      </div>
    </div>
  );
};

export interface InlineVideoPreviewCardProps {
  title: string;
  url?: string;
  dataUrl?: string;
  driveFileId?: string;
  localBlobKey?: string;
  file?: File | null;
  mimeType?: string;
  sizeBytes?: number;
  sizeLabel?: string;
  posterUrl?: string;
  durationSec?: number;
  sourceLabel?: string;
  maxVideoHeightClass?: string;
  notesContext?: string;
  autoActivate?: boolean;
  onDownload?: () => void;
  onExpandOverride?: () => void;
  onRemove?: () => void;
  extraActions?: React.ReactNode;
}

export const InlineVideoPreviewCard: React.FC<InlineVideoPreviewCardProps> = ({
  title,
  url,
  dataUrl,
  driveFileId,
  localBlobKey,
  file,
  mimeType = 'video/mp4',
  sizeBytes,
  sizeLabel,
  posterUrl,
  durationSec,
  sourceLabel,
  maxVideoHeightClass = 'max-h-[260px]',
  notesContext,
  autoActivate = false,
  onDownload,
  onExpandOverride,
  onRemove,
  extraActions,
}) => {
  const [resolvedUrl, setResolvedUrl] = useState<string>('');
  const [loadingSource, setLoadingSource] = useState<boolean>(false);
  const [loadError, setLoadError] = useState<string>('');
  const [autoPoster, setAutoPoster] = useState<string | undefined>(posterUrl);
  const [autoDuration, setAutoDuration] = useState<number>(durationSec || 0);
  const [studioOpen, setStudioOpen] = useState<boolean>(false);

  const directUrl = useMemo(
    () => resolveVideoDirectUrl({ url, dataUrl, driveFileId }),
    [url, dataUrl, driveFileId]
  );

  // Resolve local File or IndexedDB vault binary cleanly with object URL cleanup
  useEffect(() => {
    let cancelled = false;
    let createdObjectUrl = '';

    setLoadError('');

    const run = async () => {
      // Priority 1: Live in-memory File object for instant zero-latency preview
      if (file) {
        try {
          createdObjectUrl = URL.createObjectURL(file);
          if (!cancelled) {
            setResolvedUrl(createdObjectUrl);
            setLoadingSource(false);
          }
          return;
        } catch {
          // Fall through to vault or direct URL
        }
      }

      // Priority 2: Inline data URI / local blob / YouTube / Vimeo / direct MP4/WebM URL
      const parsedDirect = directUrl ? parseVideoSource(directUrl, mimeType) : null;
      const preferVault =
        Boolean(localBlobKey) &&
        (!directUrl ||
          (parsedDirect?.provider === 'gdrive' && !directUrl.startsWith('data:video/')));

      if (!preferVault && directUrl) {
        if (!cancelled) {
          setResolvedUrl(directUrl);
          setLoadingSource(false);
        }
        return;
      }

      // Priority 3: Local IndexedDB binary vault (fast offline playback for large uploaded videos)
      if (localBlobKey) {
        setLoadingSource(true);
        try {
          const rec = await getBlobFromVault(localBlobKey);
          if (cancelled) return;
          if (rec?.buffer) {
            const blob = new Blob([rec.buffer], {
              type: rec.mimeType || mimeType || 'video/mp4',
            });
            createdObjectUrl = URL.createObjectURL(blob);
            setResolvedUrl(createdObjectUrl);
            setLoadingSource(false);
            return;
          }
        } catch {
          // Fall back to direct URL if present
        }
        if (directUrl && !cancelled) {
          setResolvedUrl(directUrl);
          setLoadingSource(false);
          return;
        }
        if (!cancelled) {
          setResolvedUrl('');
          setLoadError('Video preview is unavailable locally. Open from Drive or re-upload.');
          setLoadingSource(false);
        }
        return;
      }

      if (!cancelled) {
        setResolvedUrl('');
        setLoadingSource(false);
        setLoadError('No playable video source found yet.');
      }
    };

    void run();

    return () => {
      cancelled = true;
      if (createdObjectUrl) {
        URL.revokeObjectURL(createdObjectUrl);
      }
    };
  }, [file, directUrl, localBlobKey, mimeType]);

  // Capture poster thumbnail & duration automatically for local native videos
  useEffect(() => {
    setAutoPoster(posterUrl);
    setAutoDuration(durationSec || 0);
    if (posterUrl && durationSec) return;
    if (!resolvedUrl) return;
    const isLocalNative =
      resolvedUrl.startsWith('blob:') || resolvedUrl.startsWith('data:video/');
    if (!isLocalNative) return;
    let cancelled = false;
    void captureVideoPosterAndDuration(resolvedUrl)
      .then((meta) => {
        if (cancelled) return;
        if (meta.posterDataUrl && !posterUrl) setAutoPoster(meta.posterDataUrl);
        if (meta.durationSec > 0 && !durationSec) setAutoDuration(meta.durationSec);
      })
      .catch(() => {});
    return () => {
      cancelled = true;
    };
  }, [resolvedUrl, posterUrl, durationSec]);

  const parsedSource = useMemo(
    () => (resolvedUrl ? parseVideoSource(resolvedUrl, mimeType) : null),
    [resolvedUrl, mimeType]
  );

  const displaySize = sizeLabel || (sizeBytes ? formatBytesLabel(sizeBytes) : '');
  const displaySource = sourceLabel || parsedSource?.label || 'Video';
  const effectivePoster = autoPoster || parsedSource?.thumbnailUrl;

  const handleOpenStudio = () => {
    if (onExpandOverride) {
      onExpandOverride();
      return;
    }
    if (resolvedUrl) setStudioOpen(true);
  };

  const handleDownload =
    onDownload ||
    (resolvedUrl && (resolvedUrl.startsWith('blob:') || resolvedUrl.startsWith('data:video/'))
      ? () => {
          const a = document.createElement('a');
          a.href = resolvedUrl;
          a.download = title || 'video.mp4';
          a.click();
        }
      : undefined);

  return (
    <div className="overflow-hidden rounded-xl border border-slate-200 bg-white dark:border-slate-700 dark:bg-slate-900">
      {/* Compact Metadata Strip */}
      <div className="flex flex-wrap items-center justify-between gap-2 border-b border-slate-200 px-3 py-2 text-xs dark:border-slate-800">
        <div className="min-w-0 flex-1">
          <div className="truncate font-semibold text-slate-900 dark:text-slate-100">{title}</div>
          <div className="mt-0.5 flex flex-wrap items-center gap-1.5 text-[11px] tabular-nums text-slate-500 dark:text-slate-400">
            <span>{displaySource}</span>
            {displaySize && (
              <>
                <span aria-hidden="true">·</span>
                <span>{displaySize}</span>
              </>
            )}
            {autoDuration > 0 && (
              <>
                <span aria-hidden="true">·</span>
                <span>{formatTimecode(autoDuration)}</span>
              </>
            )}
          </div>
        </div>

        <div className="flex flex-wrap items-center gap-1.5 shrink-0">
          {resolvedUrl && (
            <button
              type="button"
              onClick={handleOpenStudio}
              className="inline-flex items-center gap-1 whitespace-nowrap rounded-lg bg-blue-600 px-2.5 py-1 text-[11px] font-semibold text-white transition hover:bg-blue-500"
            >
              <Maximize2 className="h-3 w-3" />
              <span>Expand to Studio</span>
            </button>
          )}
          {extraActions}
          {parsedSource?.externalUrl && (
            <a
              href={parsedSource.externalUrl}
              target="_blank"
              rel="noreferrer"
              className="inline-flex items-center gap-1 whitespace-nowrap rounded-lg border border-slate-200 bg-white px-2 py-1 text-[11px] font-medium text-slate-700 hover:bg-slate-50 dark:border-slate-700 dark:bg-slate-800 dark:text-slate-200 dark:hover:bg-slate-700"
            >
              <ExternalLink className="h-3 w-3" />
              <span>Open</span>
            </a>
          )}
          {onRemove && (
            <button
              type="button"
              onClick={onRemove}
              aria-label="Remove video"
              className="rounded-lg p-1 text-slate-400 hover:bg-slate-100 hover:text-rose-600 dark:hover:bg-slate-800"
            >
              <X className="h-3.5 w-3.5" />
            </button>
          )}
        </div>
      </div>

      {/* Compact Built-In Player Stage */}
      <div className="bg-slate-950">
        {loadingSource ? (
          <div className="flex h-40 items-center justify-center gap-2 text-xs text-slate-300">
            <Loader2 className="h-4 w-4 animate-spin text-blue-400" />
            <span>Loading built-in video preview...</span>
          </div>
        ) : resolvedUrl ? (
          <VideoStudioPlayer
            title={title}
            videoUrl={resolvedUrl}
            mimeType={mimeType}
            sizeLabel={displaySize}
            posterUrl={effectivePoster}
            notesContext={notesContext}
            compact
            autoActivate={autoActivate}
            hideDeckToggle
            hideHeaderBar
            maxVideoHeightClass={maxVideoHeightClass}
            onExpandToStudio={handleOpenStudio}
            onDownload={handleDownload}
          />
        ) : (
          <div className="flex h-32 flex-col items-center justify-center gap-1.5 px-4 text-center text-xs text-slate-300">
            <Film className="h-5 w-5 text-slate-500" />
            <span>{loadError || 'Video preview ready once attached.'}</span>
          </div>
        )}
      </div>

      {studioOpen && resolvedUrl && !onExpandOverride && (
        <VideoStudioModal
          title={title}
          videoUrl={resolvedUrl}
          mimeType={mimeType}
          sizeLabel={displaySize}
          posterUrl={effectivePoster}
          notesContext={notesContext}
          onDownload={handleDownload}
          onClose={() => setStudioOpen(false)}
        />
      )}
    </div>
  );
};
