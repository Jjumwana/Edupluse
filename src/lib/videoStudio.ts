export type ResolvedVideoProvider = 'native' | 'youtube' | 'vimeo' | 'gdrive' | 'iframe';

export interface VideoChapterItem {
  id: string;
  timeSec: number;
  label: string;
  summary?: string;
}

export interface VideoCaptionCue {
  id: string;
  startSec: number;
  endSec: number;
  text: string;
}

export interface ResolvedVideoSource {
  provider: ResolvedVideoProvider;
  label: string;
  playableUrl: string;
  embedUrl?: string;
  externalUrl?: string;
  thumbnailUrl?: string;
  canControlPlayback: boolean;
  canCaptureCanvas: boolean;
}

export interface VideoStudyResult {
  summary: string;
  answer?: string;
  chapters: Array<{ timeSec: number; label: string; summary: string }>;
  studyNotes: string[];
  flashcards: Array<{ front: string; back: string }>;
  suggestedTodos: string[];
  captionsVtt?: string;
}

export function formatTimecode(seconds: number): string {
  const safe = Math.max(0, Math.floor(Number.isFinite(seconds) ? seconds : 0));
  const hrs = Math.floor(safe / 3600);
  const mins = Math.floor((safe % 3600) / 60);
  const secs = safe % 60;
  const pad = (n: number) => String(n).padStart(2, '0');
  return hrs > 0 ? `${hrs}:${pad(mins)}:${pad(secs)}` : `${pad(mins)}:${pad(secs)}`;
}

export function parseTimecodeToSeconds(raw: string): number | null {
  const clean = String(raw || '').trim().replace(/[\[\]()]/g, '');
  const match = /^(\d{1,2}):(\d{2})(?::(\d{2})(?:[.,]\d+)?)?$/.exec(clean);
  if (!match) return null;
  if (match[3] !== undefined) {
    const h = Number(match[1]);
    const m = Number(match[2]);
    const s = Number(match[3]);
    return h * 3600 + m * 60 + s;
  }
  const m = Number(match[1]);
  const s = Number(match[2]);
  return m * 60 + s;
}

export function isVideoLikeUrl(rawUrl: string): boolean {
  const clean = String(rawUrl || '').trim();
  if (!clean) return false;
  if (/^(blob:|data:video\/)/i.test(clean)) return true;
  if (/\.(mp4|webm|mov|m4v|ogv|ogg)(\?|#|$)/i.test(clean)) return true;
  if (/(youtube\.com\/(watch|embed|shorts|live)|youtu\.be\/|vimeo\.com\/|player\.vimeo\.com\/)/i.test(clean)) {
    return true;
  }
  return false;
}

export function parseVideoSource(rawUrl: string, mimeType = ''): ResolvedVideoSource {
  const clean = String(rawUrl || '').trim();
  if (!clean) {
    return {
      provider: 'native',
      label: 'Local Video',
      playableUrl: '',
      canControlPlayback: false,
      canCaptureCanvas: false,
    };
  }

  if (clean.startsWith('blob:') || clean.startsWith('data:video/')) {
    return {
      provider: 'native',
      label: clean.startsWith('blob:') ? 'Offline Vault Video' : 'Embedded Video',
      playableUrl: clean,
      canControlPlayback: true,
      canCaptureCanvas: true,
    };
  }

  // YouTube (watch, youtu.be, shorts, embed)
  const ytMatch =
    /(?:youtube\.com\/(?:watch\?(?:.*&)?v=|embed\/|shorts\/|live\/)|youtu\.be\/)([A-Za-z0-9_-]{11})/i.exec(
      clean
    );
  if (ytMatch?.[1]) {
    const id = ytMatch[1];
    return {
      provider: 'youtube',
      label: 'YouTube Video',
      playableUrl: clean,
      embedUrl: `https://www.youtube-nocookie.com/embed/${id}?rel=0&modestbranding=1`,
      externalUrl: `https://www.youtube.com/watch?v=${id}`,
      thumbnailUrl: `https://i.ytimg.com/vi/${id}/hqdefault.jpg`,
      canControlPlayback: false,
      canCaptureCanvas: false,
    };
  }

  // Vimeo
  const vimeoMatch = /(?:vimeo\.com\/(?:video\/)?|player\.vimeo\.com\/video\/)(\d{6,12})/i.exec(clean);
  if (vimeoMatch?.[1]) {
    const id = vimeoMatch[1];
    return {
      provider: 'vimeo',
      label: 'Vimeo Video',
      playableUrl: clean,
      embedUrl: `https://player.vimeo.com/video/${id}`,
      externalUrl: `https://vimeo.com/${id}`,
      canControlPlayback: false,
      canCaptureCanvas: false,
    };
  }

  // Google Drive preview (file/d/<id>, open?id=<id>, uc?id=<id>, uc?export=download&id=<id>)
  const driveMatch =
    /(?:drive\.google\.com\/file\/d\/|drive\.google\.com\/(?:open|uc)\?(?:[^#]*&)?id=)([A-Za-z0-9_-]{15,})/i.exec(
      clean
    );
  if (driveMatch?.[1]) {
    const id = driveMatch[1];
    return {
      provider: 'gdrive',
      label: 'Google Drive Video',
      playableUrl: clean,
      embedUrl: `https://drive.google.com/file/d/${id}/preview`,
      externalUrl: `https://drive.google.com/file/d/${id}/view`,
      canControlPlayback: false,
      canCaptureCanvas: false,
    };
  }

  const looksNativeExt = /\.(mp4|webm|mov|m4v|ogv|ogg)(\?|#|$)/i.test(clean);
  const looksVideoMime = mimeType.toLowerCase().startsWith('video/');
  if (looksNativeExt || looksVideoMime || clean.startsWith('/')) {
    return {
      provider: 'native',
      label: 'Direct Video Stream',
      playableUrl: clean,
      externalUrl: /^https?:\/\//i.test(clean) ? clean : undefined,
      canControlPlayback: true,
      canCaptureCanvas: clean.startsWith('/'),
    };
  }

  // Default to native video attempt with external link fallback
  return {
    provider: 'native',
    label: 'Web Video',
    playableUrl: clean,
    externalUrl: /^https?:\/\//i.test(clean) ? clean : undefined,
    canControlPlayback: true,
    canCaptureCanvas: false,
  };
}

function parseVttTimestamp(raw: string): number | null {
  const clean = raw.trim().replace(',', '.');
  const match = /^(?:(\d{1,2}):)?(\d{1,2}):(\d{2})(?:\.(\d{1,3}))?$/.exec(clean);
  if (!match) return null;
  const h = match[1] ? Number(match[1]) : 0;
  const m = Number(match[2]);
  const s = Number(match[3]);
  const ms = match[4] ? Number(match[4].padEnd(3, '0')) / 1000 : 0;
  return h * 3600 + m * 60 + s + ms;
}

export function normalizeToWebVtt(rawText: string): string {
  const input = String(rawText || '').replace(/\r\n/g, '\n').trim();
  if (!input) return '';
  if (/^WEBVTT/i.test(input)) {
    return input.replace(/(\d{2}:\d{2}:\d{2}),(\d{3})/g, '$1.$2');
  }
  // Convert .srt timestamps (comma milliseconds) to .vtt
  if (/-->/.test(input)) {
    const converted = input.replace(/(\d{1,2}:\d{2}:\d{2}),(\d{3})/g, '$1.$2');
    return `WEBVTT\n\n${converted}`;
  }
  // Convert plain "[MM:SS] caption line" lines into 5-second WebVTT cues
  const lines = input
    .split('\n')
    .map((l) => l.trim())
    .filter(Boolean);
  const cues: string[] = ['WEBVTT', ''];
  lines.forEach((line, idx) => {
    const m = /^\[?(\d{1,2}:\d{2}(?::\d{2})?)\]?\s+(.+)$/.exec(line);
    if (m) {
      const start = parseTimecodeToSeconds(m[1]) ?? idx * 8;
      const end = start + 6;
      cues.push(`${formatVttTime(start)} --> ${formatVttTime(end)}`);
      cues.push(m[2]);
      cues.push('');
    } else {
      const start = idx * 6;
      const end = start + 6;
      cues.push(`${formatVttTime(start)} --> ${formatVttTime(end)}`);
      cues.push(line);
      cues.push('');
    }
  });
  return cues.join('\n');
}

function formatVttTime(totalSec: number): string {
  const safe = Math.max(0, totalSec);
  const hrs = Math.floor(safe / 3600);
  const mins = Math.floor((safe % 3600) / 60);
  const secs = Math.floor(safe % 60);
  const ms = Math.round((safe - Math.floor(safe)) * 1000);
  const pad = (n: number, len = 2) => String(n).padStart(len, '0');
  return `${pad(hrs)}:${pad(mins)}:${pad(secs)}.${pad(ms, 3)}`;
}

export function parseVttCues(rawInput: string): VideoCaptionCue[] {
  const normalized = normalizeToWebVtt(rawInput);
  if (!normalized) return [];
  const blocks = normalized.split(/\n{2,}/);
  const cues: VideoCaptionCue[] = [];
  for (let i = 0; i < blocks.length; i += 1) {
    const lines = blocks[i]
      .split('\n')
      .map((l) => l.trim())
      .filter(Boolean);
    if (lines.length === 0) continue;
    if (/^(WEBVTT|NOTE|STYLE|REGION)/i.test(lines[0])) continue;
    const arrowLineIdx = lines.findIndex((l) => l.includes('-->'));
    if (arrowLineIdx < 0) continue;
    const [startRaw, endRawPart] = lines[arrowLineIdx].split('-->');
    const endRaw = (endRawPart || '').trim().split(/\s+/)[0] || '';
    const startSec = parseVttTimestamp(startRaw);
    const endSec = parseVttTimestamp(endRaw);
    if (startSec === null || endSec === null) continue;
    const cueText = lines
      .slice(arrowLineIdx + 1)
      .join(' ')
      .replace(/<[^>]+>/g, '')
      .trim();
    if (!cueText) continue;
    cues.push({
      id: `cue_${i}_${Math.round(startSec * 10)}`,
      startSec,
      endSec: Math.max(endSec, startSec + 0.5),
      text: cueText,
    });
  }
  return cues;
}

export function buildWebVttBlobUrl(rawInput: string): string | null {
  const normalized = normalizeToWebVtt(rawInput);
  if (!normalized || typeof URL === 'undefined') return null;
  try {
    const blob = new Blob([normalized], { type: 'text/vtt;charset=utf-8' });
    return URL.createObjectURL(blob);
  } catch {
    return null;
  }
}

export function captureVideoFrameDataUrl(
  videoEl: HTMLVideoElement | null,
  maxDim = 768,
  quality = 0.84
): string | null {
  if (!videoEl || videoEl.readyState < 2 || videoEl.videoWidth === 0 || videoEl.videoHeight === 0) {
    return null;
  }
  try {
    const scale = Math.min(1, maxDim / Math.max(videoEl.videoWidth, videoEl.videoHeight));
    const width = Math.max(1, Math.round(videoEl.videoWidth * scale));
    const height = Math.max(1, Math.round(videoEl.videoHeight * scale));
    const canvas = document.createElement('canvas');
    canvas.width = width;
    canvas.height = height;
    const ctx = canvas.getContext('2d');
    if (!ctx) return null;
    ctx.drawImage(videoEl, 0, 0, width, height);
    return canvas.toDataURL('image/jpeg', quality);
  } catch {
    // Tainted cross-origin canvas returns null cleanly
    return null;
  }
}

export async function captureVideoPosterAndDuration(
  videoUrl: string
): Promise<{ durationSec: number; posterDataUrl?: string }> {
  if (typeof document === 'undefined' || !videoUrl) {
    return { durationSec: 0 };
  }
  return new Promise((resolve) => {
    const video = document.createElement('video');
    let settled = false;
    const finish = (durationSec: number, posterDataUrl?: string) => {
      if (settled) return;
      settled = true;
      window.clearTimeout(timeout);
      video.removeAttribute('src');
      video.load();
      resolve({ durationSec, posterDataUrl });
    };

    const timeout = window.setTimeout(() => {
      finish(Number.isFinite(video.duration) ? Math.round(video.duration) : 0);
    }, 5500);

    video.preload = 'metadata';
    video.muted = true;
    video.playsInline = true;
    if (/^https?:\/\//i.test(videoUrl)) {
      video.crossOrigin = 'anonymous';
    }

    video.onloadedmetadata = () => {
      const dur = Number.isFinite(video.duration) ? Math.round(video.duration) : 0;
      const targetTime = dur > 3 ? Math.min(2, dur * 0.15) : 0.1;
      try {
        video.currentTime = targetTime;
      } catch {
        finish(dur);
      }
    };

    video.onseeked = () => {
      const dur = Number.isFinite(video.duration) ? Math.round(video.duration) : 0;
      const poster = captureVideoFrameDataUrl(video, 360, 0.72) || undefined;
      finish(dur, poster);
    };

    video.onerror = () => {
      finish(0);
    };

    video.src = videoUrl;
  });
}

export async function extractVideoKeyframes(
  videoUrl: string,
  knownDurationSec?: number,
  maxFrames = 4
): Promise<Array<{ timeSec: number; dataUrl: string }>> {
  if (typeof document === 'undefined' || !videoUrl) return [];
  const source = parseVideoSource(videoUrl);
  if (source.provider !== 'native') return [];

  return new Promise((resolve) => {
    const video = document.createElement('video');
    let done = false;
    const finish = (frames: Array<{ timeSec: number; dataUrl: string }>) => {
      if (done) return;
      done = true;
      window.clearTimeout(timer);
      video.removeAttribute('src');
      video.load();
      resolve(frames);
    };

    const timer = window.setTimeout(() => finish([]), 8500);
    video.preload = 'auto';
    video.muted = true;
    video.playsInline = true;
    if (/^https?:\/\//i.test(videoUrl)) {
      video.crossOrigin = 'anonymous';
    }

    video.onloadeddata = async () => {
      const duration =
        Number.isFinite(video.duration) && video.duration > 0
          ? video.duration
          : knownDurationSec || 12;
      const fractions =
        maxFrames <= 2 ? [0.2, 0.7] : [0.1, 0.35, 0.65, 0.85].slice(0, maxFrames);
      const out: Array<{ timeSec: number; dataUrl: string }> = [];

      for (const frac of fractions) {
        const target = Math.max(0.1, Math.min(Math.max(0.2, duration - 0.2), duration * frac));
        await new Promise<void>((resSeek) => {
          const onSeeked = () => {
            video.removeEventListener('seeked', onSeeked);
            resSeek();
          };
          video.addEventListener('seeked', onSeeked);
          window.setTimeout(() => {
            video.removeEventListener('seeked', onSeeked);
            resSeek();
          }, 1200);
          try {
            video.currentTime = target;
          } catch {
            resSeek();
          }
        });
        const frameUrl = captureVideoFrameDataUrl(video, 512, 0.7);
        if (frameUrl) {
          out.push({ timeSec: Math.round(target), dataUrl: frameUrl });
        } else {
          // Canvas tainted or unreadable; abort early
          break;
        }
      }
      finish(out);
    };

    video.onerror = () => finish([]);
    video.src = videoUrl;
  });
}

export function parseChaptersFromText(text: string): VideoChapterItem[] {
  const lines = String(text || '').split('\n');
  const out: VideoChapterItem[] = [];
  for (let i = 0; i < lines.length; i += 1) {
    const m = /^[-*\d.)\s]*\[?(\d{1,2}:\d{2}(?::\d{2})?)\]?\s*[-–—:]?\s*(.+)$/.exec(
      lines[i].trim()
    );
    if (!m) continue;
    const sec = parseTimecodeToSeconds(m[1]);
    if (sec === null) continue;
    out.push({
      id: `ch_${i}_${sec}`,
      timeSec: sec,
      label: m[2].slice(0, 80),
    });
  }
  return out;
}
