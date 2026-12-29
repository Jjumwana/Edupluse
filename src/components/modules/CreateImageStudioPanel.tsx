import React, { useMemo, useState } from 'react';
import {
  BookmarkPlus,
  Check,
  Download,
  Image as ImageIcon,
  RefreshCw,
  Sparkles,
  Trash2,
  UploadCloud,
  Wand2,
  ZoomIn,
} from 'lucide-react';
import {
  callServerAI,
  callServerAIStreamWithResult,
  connectWorkspaceScopes,
} from '../../lib/firebase';
import { createRecord, deleteRecord } from '../../lib/firestoreService';
import { uploadToGoogleDrive } from '../../lib/workspace';
import { RolePalette } from '../../lib/roleTheme';
import { AIStudioCreation, UserProfile } from '../../types/academic';
import { ImageLightboxModal } from '../ImageLightboxModal';

interface CreateImageStudioPanelProps {
  user: UserProfile;
  palette: RolePalette;
  notify: (msg: string, type?: 'success' | 'error' | 'info') => void;
  creations?: AIStudioCreation[];
  compact?: boolean;
  onInsertImage?: (item: { title: string; imageUrl: string; dataUrl?: string; prompt: string }) => void;
  insertLabel?: string;
}

const IMAGE_STYLES = [
  'Educational Diagram',
  'Photorealistic',
  'Watercolor Illustration',
  'Digital Vector Art',
  '3D Isometric Clay',
  'Historical Ink & Paper',
  'Studio Science Macro',
] as const;

const ASPECT_OPTIONS: Array<{ id: '1:1' | '16:9' | '4:3' | '3:4' | '9:16'; label: string }> = [
  { id: '16:9', label: '16:9 Wide Slide' },
  { id: '1:1', label: '1:1 Square' },
  { id: '4:3', label: '4:3 Standard' },
  { id: '3:4', label: '3:4 Portrait Poster' },
  { id: '9:16', label: '9:16 Mobile Story' },
];

const QUICK_IDEAS = [
  'Cutaway diagram of a plant cell showing chloroplasts, nucleus, and cell wall cleanly labeled, bright educational style',
  'Solar system planetary alignment orbiting a glowing sun in deep space, crisp astronomy textbook illustration',
  'Traditional terraced green hills of Rwanda at sunrise with mist in the valleys, warm photorealistic photography',
  'Clean isometric 3D chemistry laboratory bench with glass flasks, glowing solutions, and microscope',
];

export const CreateImageStudioPanel: React.FC<CreateImageStudioPanelProps> = ({
  user,
  palette,
  notify,
  creations = [],
  compact = false,
  onInsertImage,
  insertLabel = 'Insert into Note',
}) => {
  const [title, setTitle] = useState('');
  const [prompt, setPrompt] = useState('');
  const [polishedPrompt, setPolishedPrompt] = useState('');
  const [stylePreset, setStylePreset] = useState<string>('Educational Diagram');
  const [aspectRatio, setAspectRatio] = useState<'1:1' | '16:9' | '4:3' | '3:4' | '9:16'>('16:9');
  const [autoPolish, setAutoPolish] = useState(true);

  const [polishing, setPolishing] = useState(false);
  const [generating, setGenerating] = useState(false);
  const [imgLoading, setImgLoading] = useState(false);
  const [downloading, setDownloading] = useState(false);
  const [savingLibrary, setSavingLibrary] = useState(false);
  const [savingDrive, setSavingDrive] = useState(false);

  const [generatedUrl, setGeneratedUrl] = useState('');
  const [fallbackUrl, setFallbackUrl] = useState('');
  const [usingFallback, setUsingFallback] = useState(false);
  const [imgError, setImgError] = useState(false);
  const [currentSeed, setCurrentSeed] = useState<number>(() => Math.floor(100000 + Math.random() * 899999));
  const [savedFlag, setSavedFlag] = useState(false);
  const [lightboxImg, setLightboxImg] = useState<{ src: string; title: string } | null>(null);

  const savedImages = useMemo(
    () => creations.filter((c) => c.mode === 'IMAGE_RASTER' && Boolean(c.imageUrl)),
    [creations]
  );

  const handlePolishPrompt = async () => {
    const baseText = (prompt || '').trim();
    if (baseText.length < 2) {
      notify('Enter an idea first so Gemini can enhance the prompt.', 'error');
      return;
    }
    setPolishing(true);
    setPolishedPrompt('');
    try {
      const res = await callServerAIStreamWithResult<{ polishedPrompt?: string }>(
        '/api/ai/image-polish-stream',
        {
          prompt: baseText,
          stylePreset,
          aspectRatio,
        },
        {
          taskLabel: 'Writing enhanced image prompt...',
          onWriting: (accumulated) => {
            setPolishedPrompt(accumulated);
          },
        }
      );
      if (res?.polishedPrompt) {
        setPolishedPrompt(res.polishedPrompt);
      }
      notify('Prompt enhanced by Gemini!', 'success');
    } catch (err: unknown) {
      notify(err instanceof Error ? err.message : 'Unable to polish prompt right now.', 'error');
    } finally {
      setPolishing(false);
    }
  };

  const handleGenerateImage = async (customSeed?: number) => {
    const effectiveRaw = (polishedPrompt || prompt).trim();
    if (effectiveRaw.length < 2) {
      notify('Describe the image you want to create.', 'error');
      return;
    }

    const nextSeed = customSeed ?? Math.floor(100000 + Math.random() * 899999);
    setCurrentSeed(nextSeed);
    setGenerating(true);
    setImgError(false);
    setUsingFallback(false);
    setSavedFlag(false);

    try {
      let promptToRender = effectiveRaw;
      if (autoPolish && !polishedPrompt.trim()) {
        try {
          const polishRes = await callServerAIStreamWithResult<{ polishedPrompt?: string }>(
            '/api/ai/image-polish-stream',
            {
              prompt: effectiveRaw,
              stylePreset,
              aspectRatio,
            },
            {
              taskLabel: 'Writing image prompt...',
              onWriting: (accumulated) => {
                setPolishedPrompt(accumulated);
              },
            }
          );
          if (polishRes?.polishedPrompt) {
            promptToRender = polishRes.polishedPrompt;
            setPolishedPrompt(polishRes.polishedPrompt);
          }
        } catch {
          // Proceed cleanly with raw prompt if prompt polish hits transient demand
        }
      }

      const res = await callServerAI<{
        imageUrl: string;
        fallbackUrl: string;
        polishedPrompt: string;
        seed: number;
      }>('/api/ai/create-image', {
        prompt: promptToRender,
        stylePreset,
        aspectRatio,
        seed: nextSeed,
        autoPolish: false,
      });

      setGeneratedUrl(res.imageUrl);
      setFallbackUrl(res.fallbackUrl);
      setPolishedPrompt(res.polishedPrompt || promptToRender);
      setImgLoading(true);
    } catch (err: unknown) {
      notify(err instanceof Error ? err.message : 'Image generation failed.', 'error');
    } finally {
      setGenerating(false);
    }
  };

  const activeImgSrc = usingFallback && fallbackUrl ? fallbackUrl : generatedUrl;

  const fetchCorsSafeDataUrl = async (): Promise<string> => {
    if (!activeImgSrc) throw new Error('Generate an image first.');
    try {
      const proxied = await callServerAI<{ dataUrl: string }>('/api/ai/open-image-proxy', {
        url: activeImgSrc,
      });
      if (proxied?.dataUrl) return proxied.dataUrl;
    } catch {
      if (fallbackUrl && activeImgSrc !== fallbackUrl) {
        const proxiedFallback = await callServerAI<{ dataUrl: string }>('/api/ai/open-image-proxy', {
          url: fallbackUrl,
        });
        if (proxiedFallback?.dataUrl) return proxiedFallback.dataUrl;
      }
      throw new Error('Could not fetch image bytes yet; please wait for the preview to finish loading.');
    }
    throw new Error('Image download unavailable right now.');
  };

  const handleDownloadPng = async () => {
    if (!activeImgSrc) return;
    setDownloading(true);
    try {
      const dataUrl = await fetchCorsSafeDataUrl();
      const a = document.createElement('a');
      a.href = dataUrl;
      a.download = `${(title || prompt || 'edupulse-image').slice(0, 48).replace(/[^a-z0-9-_]+/gi, '-')}.png`;
      document.body.appendChild(a);
      a.click();
      document.body.removeChild(a);
      notify('Image downloaded!', 'success');
    } catch (err: unknown) {
      notify(err instanceof Error ? err.message : 'Download failed.', 'error');
    } finally {
      setDownloading(false);
    }
  };

  const handleSaveToLibrary = async () => {
    if (!activeImgSrc) return;
    setSavingLibrary(true);
    try {
      const cleanTitle = (title || prompt || 'Generated Image').trim().slice(0, 140);
      await createRecord('aiStudioCreations', {
        ownerId: user.uid,
        ownerRole: user.role,
        mode: 'IMAGE_RASTER',
        title: cleanTitle,
        prompt: (prompt || polishedPrompt).slice(0, 1800),
        polishedPrompt: polishedPrompt.slice(0, 1800),
        imageUrl: activeImgSrc.slice(0, 250000),
        aspectRatio,
        stylePreset,
      });
      setSavedFlag(true);
      notify('Saved image to AI Creations Library!', 'success');
    } catch (err: unknown) {
      notify(err instanceof Error ? err.message : 'Unable to save to AI Library.', 'error');
    } finally {
      setSavingLibrary(false);
    }
  };

  const handleSaveToGoogleDrive = async () => {
    if (!activeImgSrc) return;
    setSavingDrive(true);
    try {
      const dataUrl = await fetchCorsSafeDataUrl();
      const base64 = dataUrl.split(',')[1] || '';
      const bytes = Uint8Array.from(atob(base64), (c) => c.charCodeAt(0));
      const mimeType = dataUrl.match(/^data:([^;]+);/)?.[1] || 'image/jpeg';
      const fileName = `${(title || prompt || 'edupulse-art').slice(0, 50).replace(/[^a-z0-9-_]+/gi, '-')}.jpg`;
      try {
        await uploadToGoogleDrive({ name: fileName, content: new Blob([bytes], { type: mimeType }), mimeType });
      } catch (err: unknown) {
        if (err instanceof Error && err.message === 'WORKSPACE_AUTH_REQUIRED') {
          await connectWorkspaceScopes('picker_drive');
          await uploadToGoogleDrive({ name: fileName, content: new Blob([bytes], { type: mimeType }), mimeType });
        } else {
          throw err;
        }
      }
      notify(`Uploaded "${fileName}" to your Google Drive!`, 'success');
    } catch (err: unknown) {
      notify(err instanceof Error ? err.message : 'Unable to save to Google Drive.', 'error');
    } finally {
      setSavingDrive(false);
    }
  };

  const handleInsertAction = async () => {
    if (!onInsertImage || !activeImgSrc) return;
    let dataUrl: string | undefined;
    try {
      dataUrl = await fetchCorsSafeDataUrl();
    } catch {
      dataUrl = undefined;
    }
    onInsertImage({
      title: (title || prompt || 'Generated Visual').slice(0, 80),
      imageUrl: activeImgSrc,
      dataUrl,
      prompt: polishedPrompt || prompt,
    });
  };

  return (
    <div className="space-y-5">
      <div className={`grid gap-6 ${compact ? 'lg:grid-cols-1' : 'lg:grid-cols-12'}`}>
        {/* Left Controls */}
        <div className={`glass-card space-y-4 p-5 ${compact ? '' : 'lg:col-span-5'}`}>
          <div className="flex flex-wrap items-center justify-between gap-2">
            <div>
              <h3 className="font-display text-base font-bold text-slate-900 dark:text-white">
                Create Image Studio
              </h3>
              <p className="text-[11px] text-slate-500 dark:text-slate-400">
                Free &amp; unlimited generation across every portal · Gemini prompt polish
              </p>
            </div>
            <span className="font-mono text-[10px] font-semibold uppercase text-emerald-700 dark:text-emerald-400">
              Unlimited · Free
            </span>
          </div>

          <div className="space-y-3 text-xs">
            <input
              value={title}
              onChange={(e) => setTitle(e.target.value)}
              placeholder="Image Title (optional, e.g. Water Cycle Diagram)"
              className="glass-input w-full rounded-xl px-3 py-2 text-slate-900 dark:text-white"
            />

            <div>
              <label className="font-medium text-slate-600 dark:text-slate-300">
                Describe Your Image
              </label>
              <textarea
                rows={compact ? 3 : 4}
                value={prompt}
                onChange={(e) => {
                  setPrompt(e.target.value);
                  setPolishedPrompt('');
                }}
                placeholder="Describe any illustration, science visual, study poster, portrait, scene, or diagram..."
                className="glass-input mt-1 w-full rounded-xl p-3 text-slate-900 dark:text-white"
              />
            </div>

            <div className="flex flex-wrap gap-1.5">
              {QUICK_IDEAS.map((idea, i) => (
                <button
                  key={i}
                  type="button"
                  onClick={() => {
                    setPrompt(idea);
                    setPolishedPrompt('');
                  }}
                  className="glass-input rounded-lg px-2.5 py-1 text-[11px] font-medium text-slate-700 hover:brightness-95 dark:text-slate-300"
                >
                  Idea {i + 1}
                </button>
              ))}
            </div>

            <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
              <div className="min-w-0">
                <label className="font-medium text-slate-600 dark:text-slate-300">Art Style</label>
                <select
                  value={stylePreset}
                  onChange={(e) => setStylePreset(e.target.value)}
                  className="glass-input mt-1 w-full rounded-xl px-3 py-2 text-slate-900 dark:text-white"
                >
                  {IMAGE_STYLES.map((s) => (
                    <option key={s} value={s}>
                      {s}
                    </option>
                  ))}
                </select>
              </div>
              <div className="min-w-0">
                <label className="font-medium text-slate-600 dark:text-slate-300">Aspect Ratio</label>
                <select
                  value={aspectRatio}
                  onChange={(e) =>
                    setAspectRatio(e.target.value as '1:1' | '16:9' | '4:3' | '3:4' | '9:16')
                  }
                  className="glass-input mt-1 w-full rounded-xl px-3 py-2 text-slate-900 dark:text-white"
                >
                  {ASPECT_OPTIONS.map((ar) => (
                    <option key={ar.id} value={ar.id}>
                      {ar.label}
                    </option>
                  ))}
                </select>
              </div>
            </div>

            {/* Streamed Polished Prompt Box */}
            {(polishing || polishedPrompt) && (
              <div className="rounded-xl border border-blue-200/80 bg-blue-50/70 p-3 text-xs dark:border-blue-900/50 dark:bg-blue-950/35">
                <div className="mb-1 flex items-center justify-between gap-2 font-semibold text-blue-700 dark:text-blue-300">
                  <span className="inline-flex items-center gap-1.5">
                    {polishing && (
                      <span className="inline-block h-2 w-2 rounded-full bg-blue-600 animate-pulse motion-reduce:animate-none dark:bg-blue-400" />
                    )}
                    <span>{polishing ? 'Writing enhanced prompt...' : 'Gemini Polished Prompt'}</span>
                  </span>
                  {!polishing && (
                    <button
                      type="button"
                      onClick={() => setPolishedPrompt('')}
                      className="text-[11px] font-medium text-slate-500 hover:underline dark:text-slate-400"
                    >
                      Clear
                    </button>
                  )}
                </div>
                <textarea
                  rows={3}
                  value={polishedPrompt}
                  onChange={(e) => setPolishedPrompt(e.target.value)}
                  className="w-full rounded-lg border border-blue-100 bg-white/90 p-2 text-[11px] text-slate-800 dark:border-blue-900/40 dark:bg-slate-950 dark:text-slate-200"
                />
              </div>
            )}

            <label className="flex cursor-pointer items-center gap-2 text-[11px] font-medium text-slate-600 dark:text-slate-300">
              <input
                type="checkbox"
                checked={autoPolish}
                onChange={(e) => setAutoPolish(e.target.checked)}
                className="accent-blue-600"
              />
              <span>Auto-polish prompt with Gemini before rendering</span>
            </label>

            <div className="flex flex-wrap gap-2">
              <button
                type="button"
                disabled={polishing || generating || !prompt.trim()}
                onClick={() => void handlePolishPrompt()}
                className="glass-input inline-flex items-center justify-center gap-1.5 rounded-xl px-3.5 py-2.5 text-xs font-semibold text-slate-700 hover:brightness-95 disabled:opacity-50 dark:text-slate-200 whitespace-nowrap shrink-0"
              >
                <Wand2 className="h-3.5 w-3.5 text-blue-600 dark:text-blue-400" />
                <span>{polishing ? 'Writing...' : 'Polish Prompt'}</span>
              </button>
              <button
                type="button"
                disabled={generating || polishing || (!prompt.trim() && !polishedPrompt.trim())}
                onClick={() => void handleGenerateImage()}
                className={`inline-flex flex-1 items-center justify-center gap-1.5 rounded-xl px-4 py-2.5 text-xs font-semibold text-white disabled:opacity-50 whitespace-nowrap shrink-0 ${palette.primaryBg}`}
              >
                <Sparkles className="h-3.5 w-3.5" />
                <span>{generating ? 'Writing & Creating...' : 'Create Image'}</span>
              </button>
            </div>
          </div>
        </div>

        {/* Right Canvas Preview */}
        <div className={`glass-card flex flex-col justify-between space-y-4 p-5 ${compact ? '' : 'lg:col-span-7'}`}>
          <div className="flex flex-wrap items-center justify-between gap-2 border-b border-slate-900/10 pb-3 dark:border-white/10">
            <div>
              <h4 className="font-display text-base font-bold text-slate-900 dark:text-white">
                {title || 'Generated Image Canvas'}
              </h4>
              <p className="font-mono text-[11px] text-slate-500 dark:text-slate-400">
                Seed #{currentSeed} · {aspectRatio} · {stylePreset}
              </p>
            </div>
            {activeImgSrc && !imgError && (
              <div className="flex flex-wrap gap-2">
                <button
                  type="button"
                  disabled={generating}
                  onClick={() => void handleGenerateImage()}
                  className="glass-input inline-flex items-center gap-1 rounded-lg px-2.5 py-1.5 text-xs font-semibold text-slate-700 hover:brightness-95 dark:text-slate-200 whitespace-nowrap shrink-0"
                >
                  <RefreshCw className="h-3.5 w-3.5" />
                  <span>New Variation</span>
                </button>
                <button
                  type="button"
                  disabled={downloading}
                  onClick={() => void handleDownloadPng()}
                  className="glass-input inline-flex items-center gap-1 rounded-lg px-2.5 py-1.5 text-xs font-semibold text-slate-700 hover:brightness-95 disabled:opacity-50 dark:text-slate-200 whitespace-nowrap shrink-0"
                >
                  <Download className="h-3.5 w-3.5" />
                  <span>{downloading ? 'Saving...' : 'Download'}</span>
                </button>
                <button
                  type="button"
                  disabled={savingLibrary || savedFlag}
                  onClick={() => void handleSaveToLibrary()}
                  className="inline-flex items-center gap-1 rounded-lg bg-teal-600 px-3 py-1.5 text-xs font-semibold text-white hover:bg-teal-700 disabled:opacity-60 whitespace-nowrap shrink-0"
                >
                  {savedFlag ? <Check className="h-3.5 w-3.5" /> : <BookmarkPlus className="h-3.5 w-3.5" />}
                  <span>{savedFlag ? 'Saved' : savingLibrary ? 'Saving...' : 'Save to Library'}</span>
                </button>
                <button
                  type="button"
                  disabled={savingDrive}
                  onClick={() => void handleSaveToGoogleDrive()}
                  className="glass-input inline-flex items-center gap-1 rounded-lg px-2.5 py-1.5 text-xs font-semibold text-blue-700 hover:brightness-95 disabled:opacity-50 dark:text-blue-300 whitespace-nowrap shrink-0"
                >
                  <UploadCloud className="h-3.5 w-3.5" />
                  <span>{savingDrive ? 'Uploading...' : 'Drive'}</span>
                </button>
                {onInsertImage && (
                  <button
                    type="button"
                    onClick={() => void handleInsertAction()}
                    className={`inline-flex items-center gap-1 rounded-lg px-3 py-1.5 text-xs font-semibold text-white whitespace-nowrap shrink-0 ${palette.primaryBg}`}
                  >
                    <ImageIcon className="h-3.5 w-3.5" />
                    <span>{insertLabel}</span>
                  </button>
                )}
              </div>
            )}
          </div>

          <div className="relative flex min-h-[300px] items-center justify-center overflow-hidden rounded-2xl border border-slate-200/80 bg-slate-100/70 p-3 dark:border-slate-800 dark:bg-slate-950/70">
            {!activeImgSrc ? (
              <div className="max-w-sm space-y-2 text-center">
                <ImageIcon className="mx-auto h-10 w-10 text-slate-400" />
                <p className="text-xs font-semibold text-slate-700 dark:text-slate-200">
                  Ready to create custom illustrations, science visuals &amp; posters
                </p>
                <p className="text-[11px] text-slate-500 dark:text-slate-400">
                  Describe any idea on the left and click Create Image. Generation is free and unlimited for every student, teacher, parent, and admin.
                </p>
              </div>
            ) : imgError ? (
              <div className="max-w-sm space-y-3 text-center">
                <p className="text-xs font-semibold text-amber-800 dark:text-amber-200">
                  Image CDN took a moment to answer on Seed #{currentSeed}.
                </p>
                <button
                  type="button"
                  onClick={() => void handleGenerateImage()}
                  className={`inline-flex items-center gap-1.5 rounded-xl px-4 py-2 text-xs font-semibold text-white ${palette.primaryBg}`}
                >
                  <RefreshCw className="h-3.5 w-3.5" />
                  <span>Retry with Fresh Seed</span>
                </button>
              </div>
            ) : (
              <div className="relative w-full">
                {imgLoading && (
                  <div className="absolute inset-0 z-10 flex flex-col items-center justify-center gap-2 rounded-xl bg-slate-900/50 text-xs font-semibold text-white backdrop-blur-xs">
                    <span className="inline-block h-6 w-6 animate-spin rounded-full border-2 border-white border-t-transparent" />
                    <span>Rendering image...</span>
                  </div>
                )}
                <button
                  type="button"
                  onClick={() =>
                    setLightboxImg({ src: activeImgSrc, title: title || polishedPrompt || prompt || 'Generated Image' })
                  }
                  className="group relative block w-full overflow-hidden rounded-xl"
                >
                  <img
                    src={activeImgSrc}
                    alt={polishedPrompt || prompt || 'Generated AI visual'}
                    referrerPolicy="no-referrer"
                    onLoad={() => setImgLoading(false)}
                    onError={() => {
                      if (!usingFallback && fallbackUrl) {
                        setUsingFallback(true);
                      } else {
                        setImgLoading(false);
                        setImgError(true);
                      }
                    }}
                    className="mx-auto max-h-[460px] w-full rounded-xl object-contain"
                  />
                  <span className="absolute right-3 bottom-3 inline-flex items-center gap-1 rounded-lg bg-slate-900/75 px-2.5 py-1 text-[11px] font-semibold text-white opacity-0 transition group-hover:opacity-100">
                    <ZoomIn className="h-3 w-3" />
                    <span>Expand</span>
                  </span>
                </button>
              </div>
            )}
          </div>
        </div>
      </div>

      {/* Saved Images Library Strip */}
      {savedImages.length > 0 && (
        <div className="glass-card p-5">
          <h4 className="font-display text-sm font-bold text-slate-900 dark:text-white">
            Saved Created Images ({savedImages.length})
          </h4>
          <div className="mt-3 grid gap-3 sm:grid-cols-2 lg:grid-cols-4">
            {savedImages.slice(0, 8).map((img) => (
              <div
                key={img.id}
                className="overflow-hidden rounded-xl border border-slate-200/80 bg-white/70 dark:border-slate-800 dark:bg-slate-950/60"
              >
                <button
                  type="button"
                  onClick={() => setLightboxImg({ src: img.imageUrl!, title: img.title })}
                  className="block aspect-video w-full overflow-hidden bg-slate-100 dark:bg-slate-900"
                >
                  <img
                    src={img.imageUrl}
                    alt={img.title}
                    referrerPolicy="no-referrer"
                    className="h-full w-full object-cover transition hover:scale-105"
                  />
                </button>
                <div className="space-y-1 p-3 text-xs">
                  <div className="flex items-start justify-between gap-2">
                    <span className="line-clamp-1 font-semibold text-slate-900 dark:text-white">
                      {img.title}
                    </span>
                    <button
                      type="button"
                      onClick={() => void deleteRecord('aiStudioCreations', img.id)}
                      className="text-slate-400 hover:text-rose-600"
                      aria-label="Delete saved image"
                    >
                      <Trash2 className="h-3.5 w-3.5" />
                    </button>
                  </div>
                  <div className="text-[11px] text-slate-500 dark:text-slate-400">
                    {img.stylePreset || 'Illustration'} · {img.aspectRatio || '16:9'}
                  </div>
                  <div className="flex items-center gap-3 pt-1">
                    <button
                      type="button"
                      onClick={() => {
                        setTitle(img.title);
                        setPrompt(img.prompt);
                        setPolishedPrompt(img.polishedPrompt || '');
                        setGeneratedUrl(img.imageUrl || '');
                        setFallbackUrl('');
                        setUsingFallback(false);
                        setImgError(false);
                        setSavedFlag(true);
                      }}
                      className="font-semibold text-blue-600 hover:underline dark:text-blue-400"
                    >
                      Load in Studio
                    </button>
                    {onInsertImage && img.imageUrl && (
                      <button
                        type="button"
                        onClick={() =>
                          onInsertImage({
                            title: img.title,
                            imageUrl: img.imageUrl!,
                            prompt: img.polishedPrompt || img.prompt,
                          })
                        }
                        className="font-semibold text-emerald-700 hover:underline dark:text-emerald-400"
                      >
                        {insertLabel}
                      </button>
                    )}
                  </div>
                </div>
              </div>
            ))}
          </div>
        </div>
      )}

      {lightboxImg && (
        <ImageLightboxModal
          src={lightboxImg.src}
          title={lightboxImg.title}
          onClose={() => setLightboxImg(null)}
        />
      )}
    </div>
  );
};
