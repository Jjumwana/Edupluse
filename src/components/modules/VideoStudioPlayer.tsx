import React, { useEffect, useMemo, useRef, useState } from 'react';
import {
  BookmarkPlus,
  Camera,
  Captions,
  Download,
  ExternalLink,
  Film,
  ListVideo,
  Loader2,
  Maximize2,
  Minimize2,
  Pause,
  PictureInPicture2,
  Play,
  Plus,
  Repeat,
  RotateCcw,
  RotateCw,
  Send,
  Sparkles,
  Trash2,
  Upload,
  Volume2,
  VolumeX,
} from 'lucide-react';
import { callServerAIStreamWithResult, getAiErrorInfo } from '../../lib/firebase';
import {
  buildWebVttBlobUrl,
  captureVideoFrameDataUrl,
  extractVideoKeyframes,
  formatTimecode,
  normalizeToWebVtt,
  parseVideoSource,
  parseVttCues,
  type VideoCaptionCue,
  type VideoChapterItem,
  type VideoStudyResult,
} from '../../lib/videoStudio';
import { AiWritingStatus } from '../AiWritingStatus';
import { FormattedAiResponse } from '../FormattedAiResponse';

export interface VideoStudioPlayerProps {
  title: string;
  videoUrl: string;
  mimeType?: string;
  sizeLabel?: string;
  posterUrl?: string;
  initialChapters?: VideoChapterItem[];
  initialCaptionsVtt?: string;
  notesContext?: string;
  compact?: boolean;
  onDownload?: () => void;
  onCaptureScreenshotToNote?: (dataUrl: string, timeSec: number) => void;
  onSaveChapters?: (chapters: VideoChapterItem[]) => void;
  onSaveCaptions?: (vttText: string) => void;
  onSaveStudyNotesToNote?: (study: VideoStudyResult) => void;
  onRegisterVideoElement?: (el: HTMLVideoElement | null) => void;
}

const SPEED_OPTIONS = [0.5, 0.75, 1, 1.25, 1.5, 2];

export const VideoStudioPlayer: React.FC<VideoStudioPlayerProps> = ({
  title,
  videoUrl,
  mimeType,
  sizeLabel,
  posterUrl,
  initialChapters = [],
  initialCaptionsVtt = '',
  notesContext = '',
  compact = false,
  onDownload,
  onCaptureScreenshotToNote,
  onSaveChapters,
  onSaveCaptions,
  onSaveStudyNotesToNote,
  onRegisterVideoElement,
}) => {
  const stageWrapRef = useRef<HTMLDivElement | null>(null);
  const videoRef = useRef<HTMLVideoElement | null>(null);

  const source = useMemo(() => parseVideoSource(videoUrl, mimeType), [videoUrl, mimeType]);

  const [isPlaying, setIsPlaying] = useState(false);
  const [currentTime, setCurrentTime] = useState(0);
  const [duration, setDuration] = useState(0);
  const [rate, setRate] = useState(1);
  const [volume, setVolume] = useState(1);
  const [isMuted, setIsMuted] = useState(false);
  const [isLooping, setIsLooping] = useState(false);
  const [loopA, setLoopA] = useState<number | null>(null);
  const [loopB, setLoopB] = useState<number | null>(null);
  const [theaterMode, setTheaterMode] = useState(false);
  const [captionsEnabled, setCaptionsEnabled] = useState(true);
  const [captionsText, setCaptionsText] = useState(initialCaptionsVtt);
  const [chapters, setChapters] = useState<VideoChapterItem[]>(initialChapters);
  const [newChapterLabel, setNewChapterLabel] = useState('');
  const [videoError, setVideoError] = useState(false);
  const [snapshotToast, setSnapshotToast] = useState<string | null>(null);

  const [deckTab, setDeckTab] = useState<'chapters' | 'captions' | 'ai'>('chapters');
  const [showDeck, setShowDeck] = useState(!compact);
  const [aiQuestion, setAiQuestion] = useState('');
  const [aiBusy, setAiBusy] = useState(false);
  const [aiWritingText, setAiWritingText] = useState('');
  const [aiError, setAiError] = useState<string | null>(null);
  const [studyResult, setStudyResult] = useState<VideoStudyResult | null>(null);
  const [embedStartSec, setEmbedStartSec] = useState<number>(0);

  useEffect(() => {
    setChapters(initialChapters);
  }, [initialChapters]);

  useEffect(() => {
    setCaptionsText(initialCaptionsVtt);
  }, [initialCaptionsVtt]);

  useEffect(() => {
    setVideoError(false);
    setIsPlaying(false);
    setCurrentTime(0);
    setDuration(0);
    setLoopA(null);
    setLoopB(null);
    setEmbedStartSec(0);
  }, [videoUrl]);

  useEffect(() => {
    onRegisterVideoElement?.(videoRef.current);
    return () => {
      onRegisterVideoElement?.(null);
    };
  }, [onRegisterVideoElement, source.provider, videoUrl]);

  const cues = useMemo<VideoCaptionCue[]>(() => parseVttCues(captionsText), [captionsText]);
  const vttBlobUrl = useMemo(() => buildWebVttBlobUrl(captionsText), [captionsText]);

  useEffect(() => {
    return () => {
      if (vttBlobUrl) {
        URL.revokeObjectURL(vttBlobUrl);
      }
    };
  }, [vttBlobUrl]);

  const activeCue = useMemo(() => {
    if (!captionsEnabled || cues.length === 0) return null;
    return cues.find((c) => currentTime >= c.startSec && currentTime <= c.endSec) || null;
  }, [captionsEnabled, cues, currentTime]);

  const showToast = (msg: string) => {
    setSnapshotToast(msg);
    window.setTimeout(() => setSnapshotToast(null), 2600);
  };

  const togglePlay = () => {
    const el = videoRef.current;
    if (!el || source.provider !== 'native') return;
    if (el.paused) {
      el.play().catch(() => {});
    } else {
      el.pause();
    }
  };

  const seekTo = (targetSec: number) => {
    const safeSec = Math.max(0, Number.isFinite(duration) && duration > 0 ? Math.min(duration, targetSec) : targetSec);
    if (source.provider === 'native' && videoRef.current) {
      videoRef.current.currentTime = safeSec;
      setCurrentTime(safeSec);
      return;
    }
    if (source.provider === 'youtube') {
      setEmbedStartSec(Math.floor(safeSec));
    }
  };

  const handleSeekOffset = (deltaSeconds: number) => {
    const el = videoRef.current;
    if (!el || source.provider !== 'native') return;
    const maxD = Number.isFinite(el.duration) ? el.duration : el.currentTime + 60;
    const next = Math.max(0, Math.min(maxD, el.currentTime + deltaSeconds));
    el.currentTime = next;
    setCurrentTime(next);
  };

  const handleRateChange = (nextRate: number) => {
    setRate(nextRate);
    if (videoRef.current) {
      videoRef.current.playbackRate = nextRate;
    }
  };

  const handleVolumeChange = (nextVol: number) => {
    const clamped = Math.max(0, Math.min(1, nextVol));
    setVolume(clamped);
    setIsMuted(clamped === 0);
    if (videoRef.current) {
      videoRef.current.volume = clamped;
      videoRef.current.muted = clamped === 0;
    }
  };

  const toggleMute = () => {
    const nextMuted = !isMuted;
    setIsMuted(nextMuted);
    if (videoRef.current) {
      videoRef.current.muted = nextMuted;
    }
  };

  const handleTogglePiP = async () => {
    const el = videoRef.current;
    if (!el || source.provider !== 'native') return;
    try {
      if (document.pictureInPictureElement) {
        await document.exitPictureInPicture();
      } else if (typeof el.requestPictureInPicture === 'function') {
        await el.requestPictureInPicture();
      }
    } catch {
      showToast('Picture-in-Picture is not permitted by this browser frame.');
    }
  };

  const handleToggleFullscreen = async () => {
    const el = stageWrapRef.current || videoRef.current;
    if (!el) return;
    try {
      if (document.fullscreenElement) {
        await document.exitFullscreen();
      } else {
        await el.requestFullscreen();
      }
    } catch {
      setTheaterMode((t) => !t);
    }
  };

  const handleCaptureScreenshot = (attachToNoteOnly = false) => {
    const el = videoRef.current;
    if (!el || source.provider !== 'native') {
      showToast('Frame capture works on uploaded or direct MP4/WebM videos.');
      return;
    }
    const dataUrl = captureVideoFrameDataUrl(el, 1280, 0.9);
    if (!dataUrl) {
      showToast('Cannot capture frame due to cross-origin stream restrictions.');
      return;
    }
    const sec = Math.round(el.currentTime || 0);
    if (onCaptureScreenshotToNote) {
      onCaptureScreenshotToNote(dataUrl, sec);
      showToast(`Captured frame at ${formatTimecode(sec)} into your Note.`);
      if (attachToNoteOnly) return;
    }
    const link = document.createElement('a');
    link.href = dataUrl;
    link.download = `${title.replace(/[^a-zA-Z0-9_-]/g, '_').slice(0, 48)}_${formatTimecode(sec).replace(':', '-')}.jpg`;
    document.body.appendChild(link);
    link.click();
    link.remove();
    if (!onCaptureScreenshotToNote) {
      showToast(`Saved frame at ${formatTimecode(sec)}`);
    }
  };

  const handleAddChapter = () => {
    const timeSec = Math.max(0, Math.round(currentTime));
    const label = newChapterLabel.trim() || `Bookmark ${formatTimecode(timeSec)}`;
    const next = [...chapters, { id: `ch_${Date.now().toString(36)}`, timeSec, label }].sort(
      (a, b) => a.timeSec - b.timeSec
    );
    setChapters(next);
    setNewChapterLabel('');
    onSaveChapters?.(next);
  };

  const handleDeleteChapter = (id: string) => {
    const next = chapters.filter((c) => c.id !== id);
    setChapters(next);
    onSaveChapters?.(next);
  };

  const handleUploadCaptionsFile = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    e.target.value = '';
    if (!file) return;
    const raw = await file.text();
    const vtt = normalizeToWebVtt(raw);
    setCaptionsText(vtt);
    setCaptionsEnabled(true);
    onSaveCaptions?.(vtt);
    showToast(`Loaded captions (${file.name})`);
  };

  const handleRunVideoStudyAI = async (customQuestion?: string) => {
    setAiBusy(true);
    setAiWritingText('');
    setAiError(null);
    setShowDeck(true);
    setDeckTab('ai');
    try {
      const keyframes =
        source.provider === 'native'
          ? await extractVideoKeyframes(source.playableUrl, duration || 0, 4)
          : [];
      const activeFrame =
        keyframes.length === 0 && videoRef.current
          ? (() => {
              const d = captureVideoFrameDataUrl(videoRef.current, 512, 0.72);
              return d ? [{ timeSec: Math.round(currentTime), dataUrl: d }] : [];
            })()
          : keyframes;

      const data = await callServerAIStreamWithResult<{ study?: VideoStudyResult }>(
        '/api/ai/video-study',
        {
          videoTitle: title,
          durationSec: Math.round(duration || 0),
          mimeType: mimeType || 'video/mp4',
          videoUrl: source.externalUrl || (source.playableUrl.startsWith('http') ? source.playableUrl : ''),
          notesContext,
          captionsText: captionsText.slice(0, 5000),
          question: (customQuestion ?? aiQuestion).trim(),
          frames: activeFrame,
        },
        {
          taskLabel: 'Writing video study notes...',
          onWriting: (acc) => setAiWritingText(acc),
        }
      );

      if (data.study) {
        setStudyResult(data.study);
        if (Array.isArray(data.study.chapters) && data.study.chapters.length > 0 && chapters.length === 0) {
          const mapped: VideoChapterItem[] = data.study.chapters.map((c, idx) => ({
            id: `ai_ch_${idx}_${c.timeSec}`,
            timeSec: c.timeSec,
            label: c.label,
            summary: c.summary,
          }));
          setChapters(mapped);
          onSaveChapters?.(mapped);
        }
        if (data.study.captionsVtt && !captionsText.trim()) {
          const normalized = normalizeToWebVtt(data.study.captionsVtt);
          setCaptionsText(normalized);
          onSaveCaptions?.(normalized);
        }
      }
    } catch (err: unknown) {
      const info = getAiErrorInfo(err);
      setAiError(`${info.message} ${info.hint}`);
    } finally {
      setAiBusy(false);
    }
  };

  const handleKeyDown = (e: React.KeyboardEvent<HTMLDivElement>) => {
    const tag = (e.target as HTMLElement)?.tagName?.toLowerCase();
    if (tag === 'input' || tag === 'textarea') return;
    if (e.key === ' ' || e.key.toLowerCase() === 'k') {
      e.preventDefault();
      togglePlay();
    } else if (e.key === 'ArrowLeft' || e.key.toLowerCase() === 'j') {
      e.preventDefault();
      handleSeekOffset(-10);
    } else if (e.key === 'ArrowRight' || e.key.toLowerCase() === 'l') {
      e.preventDefault();
      handleSeekOffset(10);
    } else if (e.key.toLowerCase() === 'm') {
      e.preventDefault();
      toggleMute();
    } else if (e.key.toLowerCase() === 'c') {
      e.preventDefault();
      setCaptionsEnabled((v) => !v);
    } else if (e.key.toLowerCase() === 'f') {
      e.preventDefault();
      void handleToggleFullscreen();
    } else if (e.key.toLowerCase() === 's') {
      e.preventDefault();
      handleCaptureScreenshot();
    }
  };

  const resolvedIframeUrl = useMemo(() => {
    if (!source.embedUrl) return '';
    if (source.provider === 'youtube' && embedStartSec > 0) {
      const sep = source.embedUrl.includes('?') ? '&' : '?';
      return `${source.embedUrl}${sep}start=${embedStartSec}&autoplay=1`;
    }
    return source.embedUrl;
  }, [source, embedStartSec]);

  const progressPct = duration > 0 ? Math.min(100, Math.max(0, (currentTime / duration) * 100)) : 0;

  return (
    <div
      ref={stageWrapRef}
      tabIndex={0}
      onKeyDown={handleKeyDown}
      className={`flex flex-col bg-slate-950 text-slate-100 outline-none ${
        theaterMode ? 'fixed inset-0 z-50' : 'h-full'
      }`}
    >
      {/* Top Studio Bar */}
      <div className="flex flex-wrap items-center justify-between gap-2 border-b border-slate-800 bg-slate-900/95 px-3.5 py-2 text-xs">
        <div className="flex min-w-0 items-center gap-2">
          <Film className="h-4 w-4 shrink-0 text-blue-400" />
          <span className="truncate font-semibold text-slate-100">{title}</span>
          <span className="hidden sm:inline text-slate-500">·</span>
          <span className="hidden sm:inline whitespace-nowrap text-[11px] text-slate-400">
            {source.label}
            {sizeLabel ? ` · ${sizeLabel}` : ''}
          </span>
        </div>

        <div className="flex flex-wrap items-center gap-1.5">
          <button
            type="button"
            onClick={() => void handleRunVideoStudyAI()}
            disabled={aiBusy}
            className="inline-flex items-center gap-1 whitespace-nowrap rounded-md bg-blue-600 px-2.5 py-1 text-[11px] font-semibold text-white transition hover:bg-blue-500 disabled:opacity-60"
          >
            {aiBusy ? <Loader2 className="h-3 w-3 animate-spin" /> : <Sparkles className="h-3 w-3" />}
            <span>AI Video Notes</span>
          </button>

          {source.provider === 'native' && (
            <>
              <button
                type="button"
                onClick={() => handleCaptureScreenshot(Boolean(onCaptureScreenshotToNote))}
                title="Capture Video Frame (S)"
                className="inline-flex items-center gap-1 whitespace-nowrap rounded-md border border-slate-700 bg-slate-800 px-2 py-1 text-[11px] font-medium text-slate-200 hover:bg-slate-700"
              >
                <Camera className="h-3 w-3 text-amber-400" />
                <span className="hidden sm:inline">
                  {onCaptureScreenshotToNote ? 'Snap to Note' : 'Screenshot'}
                </span>
              </button>
              <button
                type="button"
                onClick={() => void handleTogglePiP()}
                title="Picture-in-Picture"
                className="inline-flex items-center gap-1 whitespace-nowrap rounded-md border border-slate-700 bg-slate-800 px-2 py-1 text-[11px] font-medium text-slate-200 hover:bg-slate-700"
              >
                <PictureInPicture2 className="h-3 w-3" />
                <span className="hidden md:inline">PiP</span>
              </button>
            </>
          )}

          <button
            type="button"
            onClick={() => setShowDeck((s) => !s)}
            className={`inline-flex items-center gap-1 whitespace-nowrap rounded-md border px-2 py-1 text-[11px] font-medium transition ${
              showDeck
                ? 'border-blue-500/60 bg-blue-950/60 text-blue-200'
                : 'border-slate-700 bg-slate-800 text-slate-200 hover:bg-slate-700'
            }`}
          >
            <ListVideo className="h-3 w-3" />
            <span>Study Deck</span>
          </button>

          <button
            type="button"
            onClick={() => setTheaterMode((t) => !t)}
            title="Theater Mode"
            className="inline-flex items-center gap-1 whitespace-nowrap rounded-md border border-slate-700 bg-slate-800 px-2 py-1 text-[11px] font-medium text-slate-200 hover:bg-slate-700"
          >
            {theaterMode ? <Minimize2 className="h-3 w-3" /> : <Maximize2 className="h-3 w-3" />}
            <span className="hidden lg:inline">{theaterMode ? 'Exit Theater' : 'Theater'}</span>
          </button>

          {source.externalUrl && (
            <a
              href={source.externalUrl}
              target="_blank"
              rel="noopener noreferrer"
              className="inline-flex items-center gap-1 whitespace-nowrap rounded-md border border-slate-700 bg-slate-800 px-2 py-1 text-[11px] font-medium text-slate-200 hover:bg-slate-700"
            >
              <ExternalLink className="h-3 w-3" />
              <span className="hidden md:inline">Open</span>
            </a>
          )}

          {onDownload && (
            <button
              type="button"
              onClick={onDownload}
              className="inline-flex items-center gap-1 whitespace-nowrap rounded-md border border-slate-700 bg-slate-800 px-2 py-1 text-[11px] font-medium text-slate-200 hover:bg-slate-700"
            >
              <Download className="h-3 w-3" />
              <span className="hidden sm:inline">Download</span>
            </button>
          )}
        </div>
      </div>

      {/* Main Split Body */}
      <div className={`flex flex-1 min-h-0 flex-col ${showDeck ? 'lg:flex-row' : ''}`}>
        {/* Video Cinema Stage */}
        <div className="relative flex flex-1 flex-col justify-between bg-black min-w-0">
          <div className="relative flex flex-1 items-center justify-center p-2 sm:p-4 min-h-[240px]">
            {source.provider === 'native' ? (
              videoError ? (
                <div className="max-w-md rounded-xl border border-slate-800 bg-slate-900 p-5 text-center">
                  <Film className="mx-auto mb-2 h-8 w-8 text-slate-400" />
                  <p className="text-sm font-semibold text-slate-100">
                    Unable to decode video stream directly
                  </p>
                  <p className="mt-1 text-xs text-slate-400">
                    Try reloading the stream or opening it in an external player if the codec is restricted.
                  </p>
                  <div className="mt-4 flex flex-wrap justify-center gap-2">
                    <button
                      type="button"
                      onClick={() => {
                        setVideoError(false);
                        videoRef.current?.load();
                      }}
                      className="rounded-md bg-blue-600 px-3 py-1.5 text-xs font-semibold text-white hover:bg-blue-500"
                    >
                      Retry Playback
                    </button>
                    {source.externalUrl && (
                      <a
                        href={source.externalUrl}
                        target="_blank"
                        rel="noopener noreferrer"
                        className="rounded-md border border-slate-700 bg-slate-800 px-3 py-1.5 text-xs font-semibold text-slate-200 hover:bg-slate-700"
                      >
                        Open Original Link
                      </a>
                    )}
                  </div>
                </div>
              ) : (
                <div className="relative flex w-full max-w-5xl items-center justify-center">
                  <video
                    ref={videoRef}
                    src={source.playableUrl}
                    poster={posterUrl}
                    playsInline
                    preload="metadata"
                    loop={isLooping && loopA === null}
                    onClick={togglePlay}
                    onPlay={() => setIsPlaying(true)}
                    onPause={() => setIsPlaying(false)}
                    onLoadedMetadata={(e) => {
                      const el = e.currentTarget;
                      setDuration(Number.isFinite(el.duration) ? el.duration : 0);
                      el.playbackRate = rate;
                      el.volume = volume;
                      el.muted = isMuted;
                    }}
                    onTimeUpdate={(e) => {
                      const el = e.currentTarget;
                      setCurrentTime(el.currentTime);
                      if (loopA !== null && loopB !== null && loopB > loopA && el.currentTime >= loopB) {
                        el.currentTime = loopA;
                      }
                    }}
                    onError={() => setVideoError(true)}
                    aria-label={title}
                    className={`w-full rounded-xl border border-slate-800/80 bg-black object-contain shadow-2xl ${
                      theaterMode ? 'max-h-[76vh]' : compact ? 'max-h-[42vh]' : 'max-h-[62vh]'
                    }`}
                  >
                    {vttBlobUrl && captionsEnabled && (
                      <track kind="subtitles" src={vttBlobUrl} srcLang="en" label="Captions" default />
                    )}
                  </video>

                  {/* Accessible Scrimmed Caption Overlay */}
                  {activeCue && captionsEnabled && (
                    <div className="pointer-events-none absolute bottom-4 left-1/2 max-w-[90%] -translate-x-1/2 rounded-md bg-slate-950/85 px-3 py-1.5 text-center text-xs sm:text-sm font-medium text-white shadow-lg ring-1 ring-white/15">
                      {activeCue.text}
                    </div>
                  )}

                  {/* Center Play Overlay when paused */}
                  {!isPlaying && (
                    <button
                      type="button"
                      onClick={togglePlay}
                      aria-label="Play video"
                      className="absolute flex h-14 w-14 items-center justify-center rounded-full bg-slate-950/75 text-white ring-1 ring-white/25 backdrop-blur-sm transition hover:scale-105 hover:bg-blue-600/90"
                    >
                      <Play className="ml-0.5 h-6 w-6 fill-current" />
                    </button>
                  )}
                </div>
              )
            ) : (
              <div className="w-full max-w-5xl">
                <div className="aspect-video w-full overflow-hidden rounded-xl border border-slate-800 bg-black shadow-2xl">
                  <iframe
                    src={resolvedIframeUrl}
                    title={title}
                    allow="accelerometer; autoplay; clipboard-write; encrypted-media; gyroscope; picture-in-picture; fullscreen"
                    allowFullScreen
                    referrerPolicy="strict-origin-when-cross-origin"
                    className="h-full w-full border-0"
                  />
                </div>
              </div>
            )}

            {snapshotToast && (
              <div className="pointer-events-none absolute top-3 right-3 rounded-md border border-slate-700 bg-slate-900/95 px-3 py-1.5 text-xs font-medium text-emerald-300 shadow-lg">
                {snapshotToast}
              </div>
            )}
          </div>

          {/* Custom Native Transport Control Deck */}
          {source.provider === 'native' && !videoError && (
            <div className="border-t border-slate-800/90 bg-slate-900/95 px-3.5 py-2.5">
              {/* Scrubbing Bar + Chapter Markers + A-B Loop Overlay */}
              <div className="relative mb-2 flex items-center">
                <div className="relative h-2 w-full rounded-full bg-slate-800">
                  {loopA !== null && loopB !== null && duration > 0 && loopB > loopA && (
                    <div
                      className="absolute top-0 bottom-0 rounded-full bg-emerald-500/40"
                      style={{
                        left: `${(loopA / duration) * 100}%`,
                        width: `${((loopB - loopA) / duration) * 100}%`,
                      }}
                    />
                  )}
                  <div
                    className="absolute top-0 left-0 bottom-0 rounded-full bg-blue-500"
                    style={{ width: `${progressPct}%` }}
                  />
                  {duration > 0 &&
                    chapters.map((ch) => (
                      <button
                        key={ch.id}
                        type="button"
                        onClick={() => seekTo(ch.timeSec)}
                        title={`${formatTimecode(ch.timeSec)} · ${ch.label}`}
                        style={{ left: `${Math.min(100, (ch.timeSec / duration) * 100)}%` }}
                        className="absolute top-1/2 h-3 w-1.5 -translate-x-1/2 -translate-y-1/2 rounded-sm bg-amber-400 hover:scale-125"
                      />
                    ))}
                  <input
                    type="range"
                    min={0}
                    max={duration > 0 ? duration : 100}
                    step={0.1}
                    value={Math.min(currentTime, duration > 0 ? duration : 100)}
                    onChange={(e) => seekTo(Number(e.target.value))}
                    aria-label="Seek video timeline"
                    className="absolute inset-0 h-full w-full cursor-pointer opacity-0"
                  />
                </div>
              </div>

              <div className="flex flex-wrap items-center justify-between gap-2 text-xs">
                {/* Left Transport */}
                <div className="flex items-center gap-1.5">
                  <button
                    type="button"
                    onClick={togglePlay}
                    className="inline-flex h-7 w-7 items-center justify-center rounded-md bg-slate-800 text-white hover:bg-slate-700"
                    title="Play / Pause (Space)"
                  >
                    {isPlaying ? <Pause className="h-3.5 w-3.5" /> : <Play className="h-3.5 w-3.5" />}
                  </button>
                  <button
                    type="button"
                    onClick={() => handleSeekOffset(-10)}
                    className="inline-flex items-center gap-0.5 rounded-md border border-slate-800 bg-slate-800/80 px-1.5 py-1 text-[11px] font-medium text-slate-200 hover:bg-slate-700"
                    title="Back 10s (J)"
                  >
                    <RotateCcw className="h-3 w-3" />
                    <span className="tabular-nums">10</span>
                  </button>
                  <button
                    type="button"
                    onClick={() => handleSeekOffset(10)}
                    className="inline-flex items-center gap-0.5 rounded-md border border-slate-800 bg-slate-800/80 px-1.5 py-1 text-[11px] font-medium text-slate-200 hover:bg-slate-700"
                    title="Forward 10s (L)"
                  >
                    <span className="tabular-nums">10</span>
                    <RotateCw className="h-3 w-3" />
                  </button>

                  <span className="ml-1 font-mono text-[11px] tabular-nums text-slate-300">
                    {formatTimecode(currentTime)} <span className="text-slate-500">/</span>{' '}
                    {formatTimecode(duration)}
                  </span>

                  {/* Volume */}
                  <div className="hidden sm:flex items-center gap-1 ml-2">
                    <button
                      type="button"
                      onClick={toggleMute}
                      className="rounded p-1 text-slate-300 hover:bg-slate-800"
                      title="Mute / Unmute (M)"
                    >
                      {isMuted || volume === 0 ? (
                        <VolumeX className="h-3.5 w-3.5 text-rose-400" />
                      ) : (
                        <Volume2 className="h-3.5 w-3.5" />
                      )}
                    </button>
                    <input
                      type="range"
                      min={0}
                      max={1}
                      step={0.05}
                      value={isMuted ? 0 : volume}
                      onChange={(e) => handleVolumeChange(Number(e.target.value))}
                      aria-label="Volume"
                      className="h-1 w-14 accent-blue-500 cursor-pointer"
                    />
                  </div>
                </div>

                {/* Right Precision Controls */}
                <div className="flex flex-wrap items-center gap-1.5">
                  {/* Speed */}
                  <div className="flex items-center rounded-md border border-slate-800 bg-slate-950/60 p-0.5">
                    {SPEED_OPTIONS.map((r) => (
                      <button
                        key={r}
                        type="button"
                        onClick={() => handleRateChange(r)}
                        className={`rounded px-1.5 py-0.5 font-mono text-[10px] font-semibold tabular-nums transition ${
                          rate === r
                            ? 'bg-blue-600 text-white'
                            : 'text-slate-400 hover:text-slate-200'
                        }`}
                      >
                        {r}x
                      </button>
                    ))}
                  </div>

                  {/* Loop & A-B Loop */}
                  <button
                    type="button"
                    onClick={() => {
                      setIsLooping((l) => !l);
                      setLoopA(null);
                      setLoopB(null);
                    }}
                    title="Loop full video"
                    className={`inline-flex items-center gap-1 rounded-md border px-2 py-1 text-[11px] font-medium ${
                      isLooping && loopA === null
                        ? 'border-blue-500/60 bg-blue-950/70 text-blue-200'
                        : 'border-slate-800 bg-slate-800/80 text-slate-300 hover:bg-slate-700'
                    }`}
                  >
                    <Repeat className="h-3 w-3" />
                    <span>Loop</span>
                  </button>

                  <button
                    type="button"
                    onClick={() => {
                      if (loopA === null) {
                        setLoopA(currentTime);
                      } else if (loopB === null) {
                        if (currentTime > loopA) {
                          setLoopB(currentTime);
                        } else {
                          setLoopA(currentTime);
                        }
                      } else {
                        setLoopA(null);
                        setLoopB(null);
                      }
                    }}
                    title="Set A-B Segment Loop"
                    className={`rounded-md border px-2 py-1 font-mono text-[10px] font-semibold tabular-nums ${
                      loopA !== null
                        ? 'border-emerald-500/60 bg-emerald-950/60 text-emerald-200'
                        : 'border-slate-800 bg-slate-800/80 text-slate-300 hover:bg-slate-700'
                    }`}
                  >
                    {loopA === null
                      ? 'A-B'
                      : loopB === null
                      ? `A ${formatTimecode(loopA)} → Set B`
                      : `A-B ${formatTimecode(loopA)}–${formatTimecode(loopB)} ×`}
                  </button>

                  <button
                    type="button"
                    onClick={() => setCaptionsEnabled((c) => !c)}
                    title="Toggle Captions (C)"
                    className={`inline-flex items-center gap-1 rounded-md border px-2 py-1 text-[11px] font-medium ${
                      captionsEnabled
                        ? 'border-amber-500/60 bg-amber-950/50 text-amber-200'
                        : 'border-slate-800 bg-slate-800/80 text-slate-300 hover:bg-slate-700'
                    }`}
                  >
                    <Captions className="h-3 w-3" />
                    <span>CC</span>
                  </button>

                  <button
                    type="button"
                    onClick={() => void handleToggleFullscreen()}
                    title="Fullscreen (F)"
                    className="inline-flex items-center rounded-md border border-slate-800 bg-slate-800/80 p-1.5 text-slate-200 hover:bg-slate-700"
                  >
                    <Maximize2 className="h-3 w-3" />
                  </button>
                </div>
              </div>
            </div>
          )}
        </div>

        {/* Collapsible Study, Chapters & Captions Deck */}
        {showDeck && (
          <aside className="flex w-full shrink-0 flex-col border-t lg:border-t-0 lg:border-l border-slate-800 bg-slate-900/95 lg:w-80 xl:w-96 max-h-[340px] lg:max-h-none">
            <div className="flex border-b border-slate-800 text-xs font-semibold">
              <button
                type="button"
                onClick={() => setDeckTab('chapters')}
                className={`flex-1 py-2.5 text-center transition ${
                  deckTab === 'chapters'
                    ? 'border-b-2 border-blue-500 text-blue-300 bg-slate-900'
                    : 'text-slate-400 hover:text-slate-200'
                }`}
              >
                Chapters ({chapters.length})
              </button>
              <button
                type="button"
                onClick={() => setDeckTab('captions')}
                className={`flex-1 py-2.5 text-center transition ${
                  deckTab === 'captions'
                    ? 'border-b-2 border-blue-500 text-blue-300 bg-slate-900'
                    : 'text-slate-400 hover:text-slate-200'
                }`}
              >
                Captions ({cues.length})
              </button>
              <button
                type="button"
                onClick={() => setDeckTab('ai')}
                className={`flex-1 py-2.5 text-center transition ${
                  deckTab === 'ai'
                    ? 'border-b-2 border-blue-500 text-blue-300 bg-slate-900'
                    : 'text-slate-400 hover:text-slate-200'
                }`}
              >
                AI Study
              </button>
            </div>

            <div className="flex-1 overflow-y-auto p-3.5 space-y-3 text-xs">
              {deckTab === 'chapters' && (
                <>
                  <div className="flex gap-1.5">
                    <input
                      type="text"
                      value={newChapterLabel}
                      onChange={(e) => setNewChapterLabel(e.target.value)}
                      onKeyDown={(e) => {
                        if (e.key === 'Enter') {
                          e.preventDefault();
                          handleAddChapter();
                        }
                      }}
                      placeholder={`Label at ${formatTimecode(currentTime)}...`}
                      className="flex-1 rounded-md border border-slate-700 bg-slate-950 px-2.5 py-1.5 text-xs text-slate-100 placeholder:text-slate-500 focus:border-blue-500 focus:outline-none"
                    />
                    <button
                      type="button"
                      onClick={handleAddChapter}
                      className="inline-flex items-center gap-1 rounded-md bg-blue-600 px-2.5 py-1.5 font-semibold text-white hover:bg-blue-500"
                    >
                      <BookmarkPlus className="h-3.5 w-3.5" />
                      <span>Mark</span>
                    </button>
                  </div>

                  {chapters.length === 0 ? (
                    <div className="rounded-lg border border-dashed border-slate-800 bg-slate-950/60 p-4 text-center text-slate-400">
                      No chapters yet. Mark key moments as you watch or click{' '}
                      <span className="font-semibold text-blue-300">AI Video Notes</span> to generate clickable study timestamps automatically.
                    </div>
                  ) : (
                    <div className="space-y-1.5">
                      {chapters.map((ch) => (
                        <div
                          key={ch.id}
                          className="group flex items-start justify-between gap-2 rounded-lg border border-slate-800 bg-slate-950/80 p-2.5 transition hover:border-blue-500/50"
                        >
                          <button
                            type="button"
                            onClick={() => seekTo(ch.timeSec)}
                            className="flex-1 text-left"
                          >
                            <div className="flex items-center gap-2">
                              <span className="rounded bg-blue-950 px-1.5 py-0.5 font-mono text-[10px] font-bold tabular-nums text-blue-300 border border-blue-800/70">
                                {formatTimecode(ch.timeSec)}
                              </span>
                              <span className="font-semibold text-slate-100 group-hover:text-blue-300">
                                {ch.label}
                              </span>
                            </div>
                            {ch.summary && (
                              <p className="mt-1 text-[11px] leading-relaxed text-slate-400">
                                {ch.summary}
                              </p>
                            )}
                          </button>
                          <button
                            type="button"
                            onClick={() => handleDeleteChapter(ch.id)}
                            title="Delete chapter"
                            className="rounded p-1 text-slate-500 hover:bg-slate-800 hover:text-rose-400"
                          >
                            <Trash2 className="h-3 w-3" />
                          </button>
                        </div>
                      ))}
                    </div>
                  )}
                </>
              )}

              {deckTab === 'captions' && (
                <>
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <label className="inline-flex cursor-pointer items-center gap-1.5 rounded-md border border-slate-700 bg-slate-800 px-2.5 py-1.5 font-medium text-slate-200 hover:bg-slate-700">
                      <Upload className="h-3 w-3" />
                      <span>Upload .VTT / .SRT</span>
                      <input
                        type="file"
                        accept=".vtt,.srt,.txt"
                        onChange={handleUploadCaptionsFile}
                        className="hidden"
                      />
                    </label>
                    <button
                      type="button"
                      onClick={() => void handleRunVideoStudyAI()}
                      disabled={aiBusy}
                      className="inline-flex items-center gap-1 rounded-md border border-blue-700/70 bg-blue-950/60 px-2.5 py-1.5 font-medium text-blue-200 hover:bg-blue-900/60 disabled:opacity-50"
                    >
                      <Sparkles className="h-3 w-3" />
                      <span>AI Draft Cues</span>
                    </button>
                  </div>

                  {cues.length > 0 && (
                    <div className="max-h-48 space-y-1 overflow-y-auto rounded-lg border border-slate-800 bg-slate-950/80 p-2">
                      {cues.map((cue) => {
                        const isActive =
                          currentTime >= cue.startSec && currentTime <= cue.endSec;
                        return (
                          <button
                            key={cue.id}
                            type="button"
                            onClick={() => seekTo(cue.startSec)}
                            className={`block w-full rounded px-2 py-1 text-left transition ${
                              isActive
                                ? 'bg-blue-950/80 text-blue-100 ring-1 ring-blue-500/50'
                                : 'text-slate-300 hover:bg-slate-800'
                            }`}
                          >
                            <span className="mr-2 font-mono text-[10px] tabular-nums text-blue-400">
                              {formatTimecode(cue.startSec)}
                            </span>
                            <span>{cue.text}</span>
                          </button>
                        );
                      })}
                    </div>
                  )}

                  <div>
                    <div className="mb-1 flex items-center justify-between text-[11px] text-slate-400">
                      <span>Edit WebVTT / Timestamped Transcript</span>
                      {onSaveCaptions && (
                        <button
                          type="button"
                          onClick={() => {
                            const normalized = normalizeToWebVtt(captionsText);
                            setCaptionsText(normalized);
                            onSaveCaptions(normalized);
                            showToast('Captions saved to note.');
                          }}
                          className="font-semibold text-blue-400 hover:text-blue-300"
                        >
                          Save Captions
                        </button>
                      )}
                    </div>
                    <textarea
                      value={captionsText}
                      onChange={(e) => setCaptionsText(e.target.value)}
                      rows={5}
                      placeholder={'WEBVTT\n\n00:00:01.000 --> 00:00:06.000\nWelcome to the lesson overview.'}
                      className="w-full rounded-lg border border-slate-800 bg-slate-950 p-2 font-mono text-[11px] text-slate-200 placeholder:text-slate-600 focus:border-blue-500 focus:outline-none"
                    />
                  </div>
                </>
              )}

              {deckTab === 'ai' && (
                <>
                  <form
                    onSubmit={(e) => {
                      e.preventDefault();
                      void handleRunVideoStudyAI();
                    }}
                    className="flex gap-1.5"
                  >
                    <input
                      type="text"
                      value={aiQuestion}
                      onChange={(e) => setAiQuestion(e.target.value)}
                      placeholder="Ask about a diagram or concept in this video..."
                      className="flex-1 rounded-md border border-slate-700 bg-slate-950 px-2.5 py-1.5 text-xs text-slate-100 placeholder:text-slate-500 focus:border-blue-500 focus:outline-none"
                    />
                    <button
                      type="submit"
                      disabled={aiBusy}
                      className="inline-flex items-center gap-1 rounded-md bg-blue-600 px-2.5 py-1.5 font-semibold text-white hover:bg-blue-500 disabled:opacity-50"
                    >
                      {aiBusy ? <Loader2 className="h-3.5 w-3.5 animate-spin" /> : <Send className="h-3.5 w-3.5" />}
                    </button>
                  </form>

                  <AiWritingStatus
                    active={aiBusy}
                    writingText={aiWritingText}
                    label="Writing video study companion..."
                    compact
                  />

                  {aiError && (
                    <div className="rounded-lg border border-rose-800/70 bg-rose-950/60 p-2.5 text-rose-200">
                      <p className="text-[11px] leading-relaxed">{aiError}</p>
                      <button
                        type="button"
                        onClick={() => void handleRunVideoStudyAI()}
                        className="mt-2 rounded bg-rose-700 px-2.5 py-1 text-[11px] font-semibold text-white hover:bg-rose-600"
                      >
                        Retry Analysis
                      </button>
                    </div>
                  )}

                  {!studyResult && !aiBusy && !aiError && (
                    <div className="rounded-lg border border-dashed border-slate-800 bg-slate-950/60 p-4 text-center">
                      <Sparkles className="mx-auto mb-1.5 h-5 w-5 text-blue-400" />
                      <p className="font-semibold text-slate-200">Multimodal Video Study Companion</p>
                      <p className="mt-1 text-[11px] text-slate-400">
                        Samples key visual frames and captions to build chapters, crisp study takeaways, and flashcards.
                      </p>
                      <button
                        type="button"
                        onClick={() => void handleRunVideoStudyAI()}
                        className="mt-3 inline-flex items-center gap-1.5 rounded-md bg-blue-600 px-3 py-1.5 text-xs font-semibold text-white hover:bg-blue-500"
                      >
                        <Sparkles className="h-3.5 w-3.5" />
                        <span>Analyze Video Now</span>
                      </button>
                    </div>
                  )}

                  {studyResult && (
                    <div className="space-y-3">
                      {studyResult.answer && (
                        <div className="rounded-lg border border-blue-800/70 bg-blue-950/40 p-2.5">
                          <div className="mb-1 text-[10px] font-bold uppercase tracking-wider text-blue-300">
                            Video Answer
                          </div>
                          <FormattedAiResponse text={studyResult.answer} compact />
                        </div>
                      )}

                      <div className="rounded-lg border border-slate-800 bg-slate-950/80 p-2.5">
                        <div className="mb-1 flex items-center justify-between">
                          <span className="text-[10px] font-bold uppercase tracking-wider text-slate-400">
                            Summary
                          </span>
                          {onSaveStudyNotesToNote && (
                            <button
                              type="button"
                              onClick={() => {
                                onSaveStudyNotesToNote(studyResult);
                                showToast('Added AI video study notes into active note.');
                              }}
                              className="inline-flex items-center gap-1 rounded bg-emerald-600 px-2 py-0.5 text-[10px] font-semibold text-white hover:bg-emerald-500"
                            >
                              <Plus className="h-3 w-3" />
                              <span>Save to Note</span>
                            </button>
                          )}
                        </div>
                        <FormattedAiResponse text={studyResult.summary} compact />
                      </div>

                      {studyResult.chapters.length > 0 && (
                        <div className="space-y-1">
                          <div className="text-[10px] font-bold uppercase tracking-wider text-slate-400">
                            Key Timestamps
                          </div>
                          {studyResult.chapters.map((c, idx) => (
                            <button
                              key={`${c.timeSec}_${idx}`}
                              type="button"
                              onClick={() => seekTo(c.timeSec)}
                              className="flex w-full items-start gap-2 rounded-md border border-slate-800 bg-slate-950/80 px-2 py-1.5 text-left hover:border-blue-500/60"
                            >
                              <span className="shrink-0 rounded bg-blue-950 px-1.5 py-0.5 font-mono text-[10px] font-bold tabular-nums text-blue-300">
                                {formatTimecode(c.timeSec)}
                              </span>
                              <span className="text-slate-200">{c.label}</span>
                            </button>
                          ))}
                        </div>
                      )}

                      {studyResult.studyNotes.length > 0 && (
                        <div className="rounded-lg border border-slate-800 bg-slate-950/80 p-2.5">
                          <div className="mb-1.5 text-[10px] font-bold uppercase tracking-wider text-slate-400">
                            Study Takeaways
                          </div>
                          <ul className="space-y-1 text-[11px] text-slate-200 list-disc pl-4">
                            {studyResult.studyNotes.map((pt, i) => (
                              <li key={i}>{pt}</li>
                            ))}
                          </ul>
                        </div>
                      )}

                      {studyResult.flashcards.length > 0 && (
                        <div className="space-y-1.5">
                          <div className="text-[10px] font-bold uppercase tracking-wider text-slate-400">
                            Quick Flashcards
                          </div>
                          {studyResult.flashcards.map((fc, i) => (
                            <details
                              key={i}
                              className="rounded-md border border-slate-800 bg-slate-950/80 px-2.5 py-1.5"
                            >
                              <summary className="cursor-pointer font-semibold text-slate-200">
                                {fc.front}
                              </summary>
                              <p className="mt-1 border-t border-slate-800 pt-1 text-[11px] text-emerald-300">
                                {fc.back}
                              </p>
                            </details>
                          ))}
                        </div>
                      )}
                    </div>
                  )}
                </>
              )}
            </div>
          </aside>
        )}
      </div>
    </div>
  );
};
