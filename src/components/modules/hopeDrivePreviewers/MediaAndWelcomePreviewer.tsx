import React, { useEffect, useMemo, useRef, useState } from 'react';
import {
  Archive,
  ArrowDown,
  ArrowLeft,
  ArrowRight,
  ArrowUp,
  BarChart3,
  Clock,
  Crosshair,
  Download,
  Edit3,
  ExternalLink,
  Film,
  FolderArchive,
  Grid,
  ImagePlus,
  LayoutGrid,
  Layers,
  Link2,
  Maximize2,
  Minimize2,
  MonitorPlay,
  Pause,
  PictureInPicture2,
  Play,
  Plus,
  Presentation,
  Printer,
  RotateCcw,
  RotateCw,
  Save,
  Search,
  StickyNote,
  Table2,
  Trash2,
  X,
  ZoomIn,
  ZoomOut,
} from 'lucide-react';
import {
  Bar,
  BarChart,
  CartesianGrid,
  Cell,
  Legend,
  Line,
  LineChart,
  Pie,
  PieChart,
  ResponsiveContainer,
  Tooltip,
  XAxis,
  YAxis,
} from 'recharts';
import {
  isSafeSlideMediaUrl,
  ParsedPptxChart,
  ParsedPptxMediaItem,
  ParsedPptxSlide,
  ParsedZipEntry,
} from '../../../lib/hopeDriveVault';
import { getHighlightStyle } from '../../../lib/documentHighlights';
import {
  DocumentHighlightColor,
  DocumentHighlightRecord,
  DriveResource,
} from '../../../types/academic';
import { MemphisIllustration } from '../../MemphisIllustration';
import { HighlightPaletteBar } from './HighlightPaletteBar';
import { VideoStudioPlayer } from '../VideoStudioPlayer';
import type { VideoChapterItem, VideoStudyResult } from '../../../lib/videoStudio';

const CHART_PALETTE = ['#2563EB', '#0EA5E9', '#10B981', '#F59E0B', '#EC4899', '#8B5CF6'];

function isSlideDarkBackground(hex?: string, hasBgImage?: boolean): boolean {
  if (hasBgImage) return true;
  if (!hex) return false;
  const clean = hex.trim().replace('#', '');
  if (!/^[0-9A-Fa-f]{6}$/.test(clean)) return false;
  const r = parseInt(clean.slice(0, 2), 16);
  const g = parseInt(clean.slice(2, 4), 16);
  const b = parseInt(clean.slice(4, 6), 16);
  return (0.299 * r + 0.587 * g + 0.114 * b) / 255 < 0.45;
}

async function compressSlideImageFile(file: File): Promise<string> {
  const objectUrl = URL.createObjectURL(file);
  try {
    const img = await new Promise<HTMLImageElement>((resolve, reject) => {
      const el = new Image();
      el.onload = () => resolve(el);
      el.onerror = () => reject(new Error('Could not decode selected image.'));
      el.src = objectUrl;
    });
    const maxDim = 960;
    const scale = Math.min(1, maxDim / Math.max(img.width || maxDim, img.height || maxDim));
    const canvas = document.createElement('canvas');
    canvas.width = Math.max(32, Math.round((img.width || maxDim) * scale));
    canvas.height = Math.max(32, Math.round((img.height || maxDim) * scale));
    const ctx = canvas.getContext('2d');
    if (!ctx) throw new Error('Image canvas unavailable.');
    ctx.drawImage(img, 0, 0, canvas.width, canvas.height);

    let dataUrl = canvas.toDataURL('image/webp', 0.8);
    if (!dataUrl.startsWith('data:image/webp') || dataUrl.length > 155_000) {
      dataUrl = canvas.toDataURL('image/jpeg', 0.76);
    }
    if (dataUrl.length > 155_000) {
      dataUrl = canvas.toDataURL('image/jpeg', 0.55);
    }
    return dataUrl;
  } finally {
    URL.revokeObjectURL(objectUrl);
  }
}

const SlideEmbeddedChart: React.FC<{ chart: ParsedPptxChart; palette?: string[]; darkBg?: boolean }> = ({
  chart,
  palette,
  darkBg = false,
}) => {
  const colors = palette && palette.length > 0 ? palette : CHART_PALETTE;
  const chartRows = useMemo(() => {
    return chart.categories.map((cat, idx) => {
      const row: Record<string, string | number> = { name: cat || `Item ${idx + 1}` };
      chart.series.forEach((s) => {
        row[s.name] = s.values[idx] ?? 0;
      });
      return row;
    });
  }, [chart]);

  return (
    <div
      className={`rounded-xl border p-3 ${
        darkBg
          ? 'border-white/15 bg-slate-900/75 text-white'
          : 'border-slate-200/90 bg-white/95 text-slate-800 dark:border-slate-700 dark:bg-slate-900/95 dark:text-slate-100'
      }`}
    >
      {chart.title && (
        <div className="mb-2 flex items-center gap-1.5 text-xs font-bold">
          <BarChart3 className="h-3.5 w-3.5 text-blue-500" />
          <span>{chart.title}</span>
        </div>
      )}
      <div className="h-44 w-full min-w-[200px]">
        <ResponsiveContainer width="100%" height="100%">
          {chart.chartType === 'line' ? (
            <LineChart data={chartRows}>
              <CartesianGrid strokeDasharray="3 3" stroke={darkBg ? '#334155' : '#e2e8f0'} />
              <XAxis dataKey="name" tick={{ fontSize: 10, fill: darkBg ? '#cbd5e1' : '#475569' }} />
              <YAxis tick={{ fontSize: 10, fill: darkBg ? '#cbd5e1' : '#475569' }} />
              <Tooltip />
              <Legend wrapperStyle={{ fontSize: 10 }} />
              {chart.series.map((s, sIdx) => (
                <Line
                  key={s.name}
                  type="monotone"
                  dataKey={s.name}
                  stroke={colors[sIdx % colors.length]}
                  strokeWidth={2}
                  dot={{ r: 3 }}
                />
              ))}
            </LineChart>
          ) : chart.chartType === 'pie' ? (
            <PieChart>
              <Tooltip />
              <Legend wrapperStyle={{ fontSize: 10 }} />
              <Pie
                data={chartRows.map((r) => ({
                  name: String(r.name),
                  value: Number(r[chart.series[0]?.name || ''] || 0),
                }))}
                dataKey="value"
                nameKey="name"
                outerRadius={60}
              >
                {chartRows.map((_, i) => (
                  <Cell key={i} fill={colors[i % colors.length]} />
                ))}
              </Pie>
            </PieChart>
          ) : (
            <BarChart data={chartRows}>
              <CartesianGrid strokeDasharray="3 3" stroke={darkBg ? '#334155' : '#e2e8f0'} />
              <XAxis dataKey="name" tick={{ fontSize: 10, fill: darkBg ? '#cbd5e1' : '#475569' }} />
              <YAxis tick={{ fontSize: 10, fill: darkBg ? '#cbd5e1' : '#475569' }} />
              <Tooltip />
              <Legend wrapperStyle={{ fontSize: 10 }} />
              {chart.series.map((s, sIdx) => (
                <Bar
                  key={s.name}
                  dataKey={s.name}
                  fill={colors[sIdx % colors.length]}
                  radius={[4, 4, 0, 0]}
                />
              ))}
            </BarChart>
          )}
        </ResponsiveContainer>
      </div>
    </div>
  );
};

interface SlideDeckPreviewerProps {
  slides: ParsedPptxSlide[];
  activeSlideIdx: number;
  onSelectSlide: (idx: number) => void;
  canEditSlides?: boolean;
  savingSlideMedia?: boolean;
  googleEmbedUrl?: string;
  highlights?: DocumentHighlightRecord[];
  onAddHighlight?: (input: {
    targetKind: 'slide_item';
    color: DocumentHighlightColor;
    targetKey: string;
    snippet?: string;
    pageNumber?: number;
    existingId?: string;
  }) => Promise<void> | void;
  onRemoveHighlight?: (highlightId: string) => Promise<void> | void;
  onClearHighlights?: () => Promise<void> | void;
  onOpenGoogleEmbed?: () => void;
  onInsertSlideImage?: (slideIdx: number, media: ParsedPptxMediaItem) => Promise<void> | void;
  onRemoveSlideImage?: (slideIdx: number, mediaIdx: number) => Promise<void> | void;
  onAddSlide?: () => Promise<void> | void;
  onUpdateSlide?: (slideIdx: number, patch: Partial<ParsedPptxSlide>) => Promise<void> | void;
  onReorderSlide?: (fromIdx: number, toIdx: number) => Promise<void> | void;
  onDeleteSlide?: (slideIdx: number) => Promise<void> | void;
}

export const SlideDeckPreviewer: React.FC<SlideDeckPreviewerProps> = ({
  slides,
  activeSlideIdx,
  onSelectSlide,
  canEditSlides = false,
  savingSlideMedia = false,
  googleEmbedUrl,
  highlights = [],
  onAddHighlight,
  onRemoveHighlight,
  onClearHighlights,
  onOpenGoogleEmbed,
  onInsertSlideImage,
  onRemoveSlideImage,
  onAddSlide,
  onUpdateSlide,
  onReorderSlide,
  onDeleteSlide,
}) => {
  const [slideFilter, setSlideFilter] = useState('');
  const [showNotes, setShowNotes] = useState(true);
  const [theaterMode, setTheaterMode] = useState(false);
  const [gridOverview, setGridOverview] = useState(false);
  const [isPresenting, setIsPresenting] = useState(false);
  const [presenterCockpit, setPresenterCockpit] = useState(false);
  const [positionedCanvasMode, setPositionedCanvasMode] = useState(false);
  const [laserEnabled, setLaserEnabled] = useState(false);
  const [laserPos, setLaserPos] = useState<{ x: number; y: number } | null>(null);
  const [timerRunning, setTimerRunning] = useState(false);
  const [timerSeconds, setTimerSeconds] = useState(0);
  const [activeHlColor, setActiveHlColor] = useState<DocumentHighlightColor>('yellow');
  const [highlightMode, setHighlightMode] = useState(false);

  const [editingSlide, setEditingSlide] = useState(false);
  const [editTitle, setEditTitle] = useState('');
  const [editSubtitle, setEditSubtitle] = useState('');
  const [editBulletsText, setEditBulletsText] = useState('');
  const [editNotes, setEditNotes] = useState('');
  const [editLayout, setEditLayout] = useState<ParsedPptxSlide['layout']>('content');
  const [editBgColor, setEditBgColor] = useState('');

  const [urlPopoverOpen, setUrlPopoverOpen] = useState(false);
  const [imageUrlInput, setImageUrlInput] = useState('');
  const [imageCaptionInput, setImageCaptionInput] = useState('');
  const [imageErrorMsg, setImageErrorMsg] = useState('');
  const [zoomedImage, setZoomedImage] = useState<ParsedPptxMediaItem | null>(null);
  const [failedMediaKeys, setFailedMediaKeys] = useState<Record<string, boolean>>({});
  const slideImageInputRef = useRef<HTMLInputElement>(null);
  const deckStageRootRef = useRef<HTMLDivElement>(null);

  const slideHighlights = useMemo(
    () => highlights.filter((h) => h.targetKind === 'slide_item'),
    [highlights]
  );

  const slideHighlightMap = useMemo(() => {
    const map = new Map<string, DocumentHighlightRecord>();
    for (const h of slideHighlights) {
      map.set(h.targetKey, h);
    }
    return map;
  }, [slideHighlights]);

  const safeIdx = Math.min(activeSlideIdx, Math.max(0, slides.length - 1));
  const slide = slides[safeIdx];
  const nextSlide = slides[safeIdx + 1] || null;

  useEffect(() => {
    if (!slide) return;
    setEditTitle(slide.title || '');
    setEditSubtitle(slide.subtitle || '');
    setEditBulletsText((slide.bullets || []).join('\n'));
    setEditNotes(slide.notes || '');
    setEditLayout(slide.layout || 'content');
    setEditBgColor(slide.backgroundColor || '');
  }, [safeIdx, slide]);

  useEffect(() => {
    if (!timerRunning) return;
    const id = window.setInterval(() => {
      setTimerSeconds((prev) => prev + 1);
    }, 1000);
    return () => window.clearInterval(id);
  }, [timerRunning]);

  useEffect(() => {
    const onFsChange = () => {
      const fs = Boolean(document.fullscreenElement);
      setIsPresenting(fs);
      if (fs) {
        setPresenterCockpit(true);
        setTimerRunning(true);
      }
    };
    document.addEventListener('fullscreenchange', onFsChange);
    return () => document.removeEventListener('fullscreenchange', onFsChange);
  }, []);

  const handleTogglePresent = async () => {
    const el = deckStageRootRef.current;
    if (!el) return;
    if (presenterCockpit && !document.fullscreenElement) {
      setPresenterCockpit(false);
      setTheaterMode(false);
      setLaserEnabled(false);
      return;
    }
    try {
      if (document.fullscreenElement) {
        await document.exitFullscreen();
        setPresenterCockpit(false);
      } else {
        setTheaterMode(true);
        setGridOverview(false);
        setEditingSlide(false);
        setPresenterCockpit(true);
        setTimerRunning(true);
        await el.requestFullscreen();
      }
    } catch {
      setPresenterCockpit((v) => !v);
      setTheaterMode((v) => !v);
      setTimerRunning(true);
    }
  };

  useEffect(() => {
    const onKeyDown = (e: KeyboardEvent) => {
      const target = e.target as HTMLElement | null;
      const tag = target?.tagName || '';
      if (tag === 'INPUT' || tag === 'TEXTAREA' || tag === 'SELECT' || target?.isContentEditable) {
        return;
      }
      if (e.key === 'Escape') {
        if (zoomedImage) {
          setZoomedImage(null);
          return;
        }
        if (presenterCockpit && !document.fullscreenElement) {
          setPresenterCockpit(false);
          setLaserEnabled(false);
          return;
        }
      }
      if (e.key === 'ArrowRight' || e.key === ' ') {
        e.preventDefault();
        onSelectSlide(Math.min(slides.length - 1, safeIdx + 1));
      } else if (e.key === 'ArrowLeft') {
        e.preventDefault();
        onSelectSlide(Math.max(0, safeIdx - 1));
      } else if (e.key.toLowerCase() === 'g' && !e.metaKey && !e.ctrlKey) {
        setGridOverview((v) => !v);
      }
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [onSelectSlide, presenterCockpit, safeIdx, slides.length, zoomedImage]);

  const filteredSlides = useMemo(() => {
    const term = slideFilter.trim().toLowerCase();
    return slides
      .map((s, originalIdx) => ({ slide: s, originalIdx }))
      .filter(
        ({ slide: s }) =>
          !term ||
          s.title.toLowerCase().includes(term) ||
          (s.subtitle || '').toLowerCase().includes(term) ||
          s.bullets.some((b) => b.toLowerCase().includes(term)) ||
          (s.tables || []).some((tbl) => tbl.some((r) => r.some((c) => c.toLowerCase().includes(term)))) ||
          (s.notes || '').toLowerCase().includes(term)
      );
  }, [slides, slideFilter]);

  if (!slide) return null;

  const getSlideStyle = (s: ParsedPptxSlide): { style: React.CSSProperties; hasCustomBg: boolean; isDark: boolean } => {
    const hasCustomBg = Boolean(s.backgroundImageUrl || s.backgroundGradient || s.backgroundColor);
    const isDark = isSlideDarkBackground(s.backgroundColor, Boolean(s.backgroundImageUrl || s.backgroundGradient));
    const style: React.CSSProperties = {};
    if (s.backgroundImageUrl) {
      style.backgroundImage = `linear-gradient(rgba(15,23,42,0.52), rgba(15,23,42,0.62)), url("${s.backgroundImageUrl}")`;
      style.backgroundSize = 'cover';
      style.backgroundPosition = 'center';
    } else if (s.backgroundGradient) {
      style.backgroundImage = s.backgroundGradient;
    } else if (s.backgroundColor) {
      style.backgroundColor = s.backgroundColor;
    }
    return { style, hasCustomBg, isDark };
  };

  const { style: stageStyle, hasCustomBg: hasCustomSlideBg, isDark: darkStage } = getSlideStyle(slide);
  const hasMedia = Boolean(slide.mediaItems && slide.mediaItems.length > 0);
  const hasTables = Boolean(slide.tables && slide.tables.length > 0);
  const hasCharts = Boolean(slide.charts && slide.charts.length > 0);
  const hasPositionedBoxes = Boolean(slide.positionedBoxes && slide.positionedBoxes.length > 0);
  const isTitleLayout = slide.layout === 'title' && !hasTables && !hasCharts;
  const isTwoColumn = slide.layout === 'two_column' && !hasMedia && !hasTables && !hasCharts;

  const formatTimer = (sec: number) => {
    const mins = Math.floor(sec / 60);
    const rem = sec % 60;
    return `${String(mins).padStart(2, '0')}:${String(rem).padStart(2, '0')}`;
  };

  const toggleSlideItemHighlight = (itemKey: string, snippet: string) => {
    if (!highlightMode || !onAddHighlight) return;
    const key = `slide:${slide.slideNumber}:${itemKey}`;
    const existing = slideHighlightMap.get(key);
    if (existing?.color === activeHlColor && onRemoveHighlight) {
      void onRemoveHighlight(existing.id);
      return;
    }
    void onAddHighlight({
      targetKind: 'slide_item',
      color: activeHlColor,
      targetKey: key,
      pageNumber: slide.slideNumber,
      snippet: `Slide ${slide.slideNumber}: ${snippet}`.slice(0, 220),
      existingId: existing?.id,
    });
  };

  const getSlideItemHlStyle = (itemKey: string): React.CSSProperties | undefined => {
    const hl = slideHighlightMap.get(`slide:${slide.slideNumber}:${itemKey}`);
    if (!hl) return undefined;
    const st = getHighlightStyle(hl.color);
    return {
      backgroundColor: st.bgCss,
      boxShadow: `inset 0 0 0 1px ${st.borderCss}`,
      borderRadius: '6px',
    };
  };

  const handleSaveInlineSlide = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!onUpdateSlide) return;
    await onUpdateSlide(safeIdx, {
      title: editTitle.trim() || `Slide ${safeIdx + 1}`,
      subtitle: editSubtitle.trim() || undefined,
      bullets: editBulletsText
        .split('\n')
        .map((l) => l.trim())
        .filter(Boolean),
      notes: editNotes.trim(),
      layout: editLayout,
      backgroundColor: editBgColor.trim() || undefined,
    });
    setEditingSlide(false);
  };

  const handlePickedImageFile = async (file: File) => {
    if (!onInsertSlideImage) return;
    setImageErrorMsg('');
    try {
      const compressedDataUrl = await compressSlideImageFile(file);
      await onInsertSlideImage(safeIdx, {
        type: 'image',
        src: compressedDataUrl,
        name: file.name || `Slide ${safeIdx + 1} Image`,
      });
    } catch (err) {
      setImageErrorMsg(err instanceof Error ? err.message : 'Unable to add image to slide.');
    }
  };

  const handleSubmitImageUrl = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!onInsertSlideImage) return;
    const cleanUrl = imageUrlInput.trim();
    if (!isSafeSlideMediaUrl(cleanUrl)) {
      setImageErrorMsg('Enter a valid https:// image URL.');
      return;
    }
    setImageErrorMsg('');
    await onInsertSlideImage(safeIdx, {
      type: 'image',
      src: cleanUrl,
      name: imageCaptionInput.trim() || `Slide ${safeIdx + 1} Image`,
    });
    setImageUrlInput('');
    setImageCaptionInput('');
    setUrlPopoverOpen(false);
  };

  return (
    <div
      ref={deckStageRootRef}
      className={`flex h-full flex-col ${
        presenterCockpit ? 'bg-slate-950 text-slate-100' : 'bg-slate-100 dark:bg-slate-950'
      }`}
    >
      <style>{`
        @media print {
          .edupulse-slide-print-hide { display: none !important; }
          .edupulse-slide-print-only { display: block !important; }
        }
        @media screen {
          .edupulse-slide-print-only { display: none; }
        }
      `}</style>

      {/* Print Handout Section */}
      <div className="edupulse-slide-print-only space-y-6 bg-white p-6 text-slate-900">
        {slides.map((s) => (
          <div key={s.slideNumber} className="break-inside-avoid rounded-xl border border-slate-300 p-6">
            <div className="mb-2 flex items-center justify-between text-xs text-slate-500">
              <span>Slide {s.slideNumber} of {slides.length}</span>
              <span>EduPulse Slides Studio</span>
            </div>
            <h2 className="text-xl font-bold text-slate-900">{s.title}</h2>
            {s.subtitle && <p className="mt-1 text-sm text-slate-600">{s.subtitle}</p>}
            {s.bullets.length > 0 && (
              <ul className="mt-3 list-disc space-y-1 pl-5 text-sm text-slate-800">
                {s.bullets.map((b, i) => (
                  <li key={i}>{b}</li>
                ))}
              </ul>
            )}
            {s.notes && (
              <p className="mt-3 border-t border-slate-200 pt-2 text-xs text-slate-500">
                Speaker Notes: {s.notes}
              </p>
            )}
          </div>
        ))}
      </div>

      <input
        ref={slideImageInputRef}
        type="file"
        accept="image/png,image/jpeg,image/webp,image/gif"
        onChange={(e) => {
          const f = e.target.files?.[0];
          if (f) void handlePickedImageFile(f);
          e.target.value = '';
        }}
        className="hidden"
      />

      <div
        className={`edupulse-slide-print-hide flex flex-wrap items-center justify-between gap-2 border-b px-4 py-2 text-xs ${
          presenterCockpit
            ? 'border-slate-800 bg-slate-900 text-slate-100'
            : 'border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900'
        }`}
      >
        <div className="flex flex-wrap items-center gap-2">
          <span className="inline-flex items-center gap-1.5 whitespace-nowrap shrink-0 rounded-md bg-amber-50 dark:bg-amber-950/60 px-2.5 py-1 text-[11px] font-bold text-amber-800 dark:text-amber-300 border border-amber-200 dark:border-amber-800">
            <Presentation className="h-3.5 w-3.5" />
            <span>{presenterCockpit ? 'Presenter Cockpit' : 'Slides Studio (16:9)'}</span>
          </span>
          <span className="whitespace-nowrap font-mono text-[11px] text-slate-500 dark:text-slate-400 tabular-nums">
            Slide {safeIdx + 1} / {slides.length}
          </span>
          {slide.themePalette && slide.themePalette.length > 0 && (
            <div className="hidden sm:flex items-center gap-1" title="Extracted PPTX Theme Colors">
              {slide.themePalette.slice(0, 5).map((hex, i) => (
                <span
                  key={`${hex}-${i}`}
                  style={{ backgroundColor: hex }}
                  className="h-3 w-3 rounded-full border border-slate-300 dark:border-slate-700"
                />
              ))}
            </div>
          )}
        </div>

        <div className="flex flex-wrap items-center gap-1.5">
          {hasPositionedBoxes && (
            <button
              type="button"
              onClick={() => setPositionedCanvasMode((v) => !v)}
              className={`inline-flex items-center gap-1 whitespace-nowrap shrink-0 rounded-md border px-2 py-1 text-[11px] font-semibold transition ${
                positionedCanvasMode
                  ? 'border-indigo-600 bg-indigo-50 dark:bg-indigo-950/60 text-indigo-700 dark:text-indigo-300'
                  : 'border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900 text-slate-700 dark:text-slate-200'
              }`}
              title="Toggle exact PPTX positioned shapes vs clean responsive flow"
            >
              <Layers className="h-3 w-3" />
              <span>{positionedCanvasMode ? 'Positioned Canvas' : 'Clean Reader'}</span>
            </button>
          )}

          {canEditSlides && onUpdateSlide && (
            <button
              type="button"
              disabled={savingSlideMedia}
              onClick={() => setEditingSlide((v) => !v)}
              className={`inline-flex items-center gap-1 whitespace-nowrap shrink-0 rounded-md border px-2.5 py-1 text-[11px] font-semibold transition ${
                editingSlide
                  ? 'border-emerald-600 bg-emerald-600 text-white'
                  : 'border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900 text-slate-700 dark:text-slate-200 hover:bg-slate-50 dark:hover:bg-slate-800'
              }`}
            >
              <Edit3 className="h-3 w-3" />
              <span>{editingSlide ? 'Close Editor' : 'Edit Slide'}</span>
            </button>
          )}

          {canEditSlides && onInsertSlideImage && (
            <>
              <button
                type="button"
                disabled={savingSlideMedia}
                onClick={() => slideImageInputRef.current?.click()}
                className="inline-flex items-center gap-1 whitespace-nowrap shrink-0 rounded-md border border-blue-600 bg-blue-600 px-2.5 py-1 text-[11px] font-semibold text-white hover:bg-blue-700 disabled:opacity-50"
              >
                <ImagePlus className="h-3.5 w-3.5" />
                <span>{savingSlideMedia ? 'Saving...' : 'Insert Image'}</span>
              </button>
              <button
                type="button"
                disabled={savingSlideMedia}
                onClick={() => setUrlPopoverOpen((v) => !v)}
                title="Insert image by HTTPS URL"
                className="inline-flex items-center gap-1 whitespace-nowrap shrink-0 rounded-md border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900 px-2 py-1 text-[11px] font-semibold text-slate-700 dark:text-slate-200 hover:bg-slate-50 dark:hover:bg-slate-800 disabled:opacity-50"
              >
                <Link2 className="h-3 w-3" />
                <span>URL</span>
              </button>
            </>
          )}
          {canEditSlides && onAddSlide && (
            <button
              type="button"
              disabled={savingSlideMedia}
              onClick={() => void onAddSlide()}
              className="inline-flex items-center gap-1 whitespace-nowrap shrink-0 rounded-md border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900 px-2 py-1 text-[11px] font-semibold text-slate-700 dark:text-slate-200 hover:bg-slate-50 dark:hover:bg-slate-800 disabled:opacity-50"
            >
              <Plus className="h-3 w-3" />
              <span>Add Slide</span>
            </button>
          )}

          {slides.length > 1 && !presenterCockpit && (
            <div className="relative">
              <Search className="pointer-events-none absolute left-2 top-1/2 h-3 w-3 -translate-y-1/2 text-slate-400" />
              <input
                value={slideFilter}
                onChange={(e) => setSlideFilter(e.target.value)}
                placeholder="Search slides..."
                className="w-28 sm:w-36 rounded-md border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-800 py-1 pl-6 pr-2 text-[11px] text-slate-900 dark:text-slate-100 outline-none focus:border-blue-500"
              />
            </div>
          )}

          {slides.length > 1 && !presenterCockpit && (
            <button
              type="button"
              onClick={() => setGridOverview((v) => !v)}
              className={`inline-flex items-center gap-1 whitespace-nowrap rounded-md border px-2 py-1 text-[11px] font-semibold transition ${
                gridOverview
                  ? 'border-indigo-600 bg-indigo-50 dark:bg-indigo-950/60 text-indigo-700 dark:text-indigo-300'
                  : 'border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900 text-slate-600 dark:text-slate-300'
              }`}
              title="Toggle full-deck grid view (G)"
            >
              <LayoutGrid className="h-3 w-3" />
              <span>Grid</span>
            </button>
          )}

          {onAddHighlight && !presenterCockpit && (
            <HighlightPaletteBar
              activeColor={activeHlColor}
              onSelectColor={setActiveHlColor}
              highlightMode={highlightMode}
              onToggleMode={() => setHighlightMode((v) => !v)}
              highlightCount={slideHighlights.length}
              onClearAll={onClearHighlights ? () => void onClearHighlights() : undefined}
              modeLabel="Highlight"
            />
          )}

          <button
            type="button"
            onClick={() => setLaserEnabled((v) => !v)}
            className={`inline-flex items-center gap-1 whitespace-nowrap rounded-md border px-2 py-1 text-[11px] font-semibold transition ${
              laserEnabled
                ? 'border-rose-600 bg-rose-600 text-white'
                : 'border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900 text-slate-600 dark:text-slate-300'
            }`}
            title="Toggle interactive laser pointer on slide canvas"
          >
            <Crosshair className="h-3 w-3" />
            <span>Laser</span>
          </button>

          {slide.notes && (
            <button
              type="button"
              onClick={() => setShowNotes((v) => !v)}
              className={`inline-flex items-center gap-1 whitespace-nowrap rounded-md border px-2 py-1 text-[11px] font-semibold transition ${
                showNotes
                  ? 'border-blue-600 bg-blue-50 dark:bg-blue-950/50 text-blue-700 dark:text-blue-300'
                  : 'border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900 text-slate-600 dark:text-slate-300'
              }`}
            >
              <StickyNote className="h-3 w-3" />
              <span>Notes</span>
            </button>
          )}

          {googleEmbedUrl && onOpenGoogleEmbed && (
            <button
              type="button"
              onClick={onOpenGoogleEmbed}
              className="inline-flex items-center gap-1 whitespace-nowrap rounded-md border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900 px-2 py-1 text-[11px] font-semibold text-blue-600 dark:text-blue-400 hover:bg-slate-50 dark:hover:bg-slate-800"
            >
              <ExternalLink className="h-3 w-3" />
              <span>Original App Embed</span>
            </button>
          )}

          <button
            type="button"
            onClick={() => window.print()}
            className="inline-flex items-center gap-1 whitespace-nowrap rounded-md border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900 px-2 py-1 text-[11px] font-semibold text-slate-700 dark:text-slate-200 hover:bg-slate-50 dark:hover:bg-slate-800"
          >
            <Printer className="h-3 w-3" />
            <span>PDF</span>
          </button>

          {!presenterCockpit && (
            <button
              type="button"
              onClick={() => setTheaterMode((v) => !v)}
              className={`inline-flex items-center gap-1 whitespace-nowrap rounded-md border px-2 py-1 text-[11px] font-semibold transition ${
                theaterMode
                  ? 'border-amber-600 bg-amber-50 dark:bg-amber-950/50 text-amber-800 dark:text-amber-300'
                  : 'border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900 text-slate-600 dark:text-slate-300'
              }`}
            >
              {theaterMode ? <Minimize2 className="h-3 w-3" /> : <Maximize2 className="h-3 w-3" />}
              <span>{theaterMode ? 'Filmstrip' : 'Theater'}</span>
            </button>
          )}

          <button
            type="button"
            onClick={() => void handleTogglePresent()}
            className={`inline-flex items-center gap-1 whitespace-nowrap rounded-md border px-2.5 py-1 text-[11px] font-semibold transition ${
              presenterCockpit || isPresenting
                ? 'border-emerald-600 bg-emerald-600 text-white'
                : 'border-blue-600 bg-blue-600 text-white hover:bg-blue-700'
            }`}
          >
            <MonitorPlay className="h-3 w-3" />
            <span>{presenterCockpit || isPresenting ? 'Exit Presenter' : 'Presenter Mode'}</span>
          </button>

          <button
            type="button"
            disabled={safeIdx <= 0}
            onClick={() => onSelectSlide(Math.max(0, safeIdx - 1))}
            className="inline-flex h-7 w-7 items-center justify-center rounded-md border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900 text-slate-700 dark:text-slate-200 hover:bg-slate-50 dark:hover:bg-slate-800 disabled:opacity-40"
          >
            <ArrowLeft className="h-3.5 w-3.5" />
          </button>
          <button
            type="button"
            disabled={safeIdx >= slides.length - 1}
            onClick={() => onSelectSlide(Math.min(slides.length - 1, safeIdx + 1))}
            className="inline-flex h-7 w-7 items-center justify-center rounded-md border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900 text-slate-700 dark:text-slate-200 hover:bg-slate-50 dark:hover:bg-slate-800 disabled:opacity-40"
          >
            <ArrowRight className="h-3.5 w-3.5" />
          </button>
        </div>
      </div>

      {/* Inline Slide Editor Panel */}
      {editingSlide && canEditSlides && onUpdateSlide && (
        <form
          onSubmit={(e) => void handleSaveInlineSlide(e)}
          className="edupulse-slide-print-hide border-b border-slate-200 bg-emerald-50/50 p-4 text-xs dark:border-slate-800 dark:bg-slate-900"
        >
          <div className="mx-auto grid max-w-5xl gap-3 md:grid-cols-2">
            <div className="space-y-2">
              <label className="block text-[11px] font-semibold text-slate-700 dark:text-slate-200">
                Slide Title
                <input
                  value={editTitle}
                  onChange={(e) => setEditTitle(e.target.value)}
                  className="mt-1 w-full rounded-lg border border-slate-200 bg-white px-2.5 py-1.5 text-xs text-slate-900 outline-none focus:border-blue-600 dark:border-slate-700 dark:bg-slate-800 dark:text-slate-100"
                />
              </label>
              <label className="block text-[11px] font-semibold text-slate-700 dark:text-slate-200">
                Subtitle (optional)
                <input
                  value={editSubtitle}
                  onChange={(e) => setEditSubtitle(e.target.value)}
                  className="mt-1 w-full rounded-lg border border-slate-200 bg-white px-2.5 py-1.5 text-xs text-slate-900 outline-none focus:border-blue-600 dark:border-slate-700 dark:bg-slate-800 dark:text-slate-100"
                />
              </label>
              <div className="flex flex-wrap items-center gap-3">
                <label className="flex-1 text-[11px] font-semibold text-slate-700 dark:text-slate-200">
                  Layout
                  <select
                    value={editLayout || 'content'}
                    onChange={(e) => setEditLayout(e.target.value as ParsedPptxSlide['layout'])}
                    className="mt-1 w-full rounded-lg border border-slate-200 bg-white px-2.5 py-1.5 text-xs text-slate-900 dark:border-slate-700 dark:bg-slate-800 dark:text-slate-100"
                  >
                    <option value="title">Title Focus</option>
                    <option value="content">Standard Content</option>
                    <option value="two_column">Two Column</option>
                    <option value="media_focus">Media Focus</option>
                    <option value="table">Table View</option>
                  </select>
                </label>
                <label className="w-36 text-[11px] font-semibold text-slate-700 dark:text-slate-200">
                  Background Hex
                  <input
                    value={editBgColor}
                    onChange={(e) => setEditBgColor(e.target.value)}
                    placeholder="#FFFFFF or #0F172A"
                    className="mt-1 w-full rounded-lg border border-slate-200 bg-white px-2.5 py-1.5 font-mono text-xs text-slate-900 dark:border-slate-700 dark:bg-slate-800 dark:text-slate-100"
                  />
                </label>
              </div>
            </div>
            <div className="space-y-2">
              <label className="block text-[11px] font-semibold text-slate-700 dark:text-slate-200">
                Bullets (one per line)
                <textarea
                  rows={4}
                  value={editBulletsText}
                  onChange={(e) => setEditBulletsText(e.target.value)}
                  className="mt-1 w-full rounded-lg border border-slate-200 bg-white p-2 text-xs text-slate-900 outline-none focus:border-blue-600 dark:border-slate-700 dark:bg-slate-800 dark:text-slate-100"
                />
              </label>
              <label className="block text-[11px] font-semibold text-slate-700 dark:text-slate-200">
                Speaker Notes
                <input
                  value={editNotes}
                  onChange={(e) => setEditNotes(e.target.value)}
                  placeholder="Optional presenter cues..."
                  className="mt-1 w-full rounded-lg border border-slate-200 bg-white px-2.5 py-1.5 text-xs text-slate-900 outline-none focus:border-blue-600 dark:border-slate-700 dark:bg-slate-800 dark:text-slate-100"
                />
              </label>
            </div>
          </div>
          <div className="mx-auto mt-3 flex max-w-5xl items-center justify-end gap-2">
            <button
              type="button"
              onClick={() => setEditingSlide(false)}
              className="rounded-lg border border-slate-200 bg-white px-3 py-1.5 text-xs font-semibold text-slate-600 dark:border-slate-700 dark:bg-slate-800 dark:text-slate-300"
            >
              Cancel
            </button>
            <button
              type="submit"
              disabled={savingSlideMedia}
              className="inline-flex items-center gap-1.5 rounded-lg bg-emerald-600 px-3.5 py-1.5 text-xs font-semibold text-white hover:bg-emerald-700 disabled:opacity-50"
            >
              <Save className="h-3.5 w-3.5" />
              <span>{savingSlideMedia ? 'Saving...' : `Save Slide #${safeIdx + 1}`}</span>
            </button>
          </div>
        </form>
      )}

      {urlPopoverOpen && canEditSlides && onInsertSlideImage && (
        <form
          onSubmit={(e) => void handleSubmitImageUrl(e)}
          className="edupulse-slide-print-hide flex flex-wrap items-center gap-2 border-b border-slate-200 bg-blue-50/70 px-4 py-2 text-xs dark:border-slate-800 dark:bg-slate-900"
        >
          <input
            type="url"
            required
            value={imageUrlInput}
            onChange={(e) => setImageUrlInput(e.target.value)}
            placeholder="Paste https:// image URL for Slide..."
            className="min-w-[220px] flex-1 rounded-md border border-slate-200 bg-white px-2.5 py-1 text-xs text-slate-900 outline-none focus:border-blue-600 dark:border-slate-700 dark:bg-slate-800 dark:text-slate-100"
          />
          <input
            value={imageCaptionInput}
            onChange={(e) => setImageCaptionInput(e.target.value)}
            placeholder="Caption (optional)"
            className="w-40 rounded-md border border-slate-200 bg-white px-2.5 py-1 text-xs text-slate-900 outline-none focus:border-blue-600 dark:border-slate-700 dark:bg-slate-800 dark:text-slate-100"
          />
          <button
            type="submit"
            disabled={savingSlideMedia}
            className="rounded-md bg-blue-600 px-3 py-1 text-[11px] font-semibold text-white hover:bg-blue-700 disabled:opacity-50"
          >
            Attach to Slide #{safeIdx + 1}
          </button>
          <button
            type="button"
            onClick={() => setUrlPopoverOpen(false)}
            className="rounded-md border border-slate-200 bg-white px-2 py-1 text-[11px] text-slate-600 dark:border-slate-700 dark:bg-slate-800 dark:text-slate-300"
          >
            Cancel
          </button>
        </form>
      )}

      {imageErrorMsg && (
        <div className="edupulse-slide-print-hide border-b border-rose-200 bg-rose-50 px-4 py-1.5 text-[11px] font-medium text-rose-700 dark:border-rose-900/50 dark:bg-rose-950/50 dark:text-rose-300">
          {imageErrorMsg}
        </div>
      )}

      {highlightMode && !presenterCockpit && (
        <div className="edupulse-slide-print-hide flex flex-wrap items-center justify-between gap-2 border-b border-amber-200 bg-amber-50/90 px-4 py-1.5 text-[11px] text-amber-950 dark:border-amber-900/50 dark:bg-amber-950/30 dark:text-amber-200">
          <span>Click any slide heading, subtitle, bullet, shape, or table cell to toggle a persistent color highlight.</span>
          <button
            type="button"
            onClick={() => setHighlightMode(false)}
            className="rounded px-2 py-0.5 font-semibold hover:bg-amber-200/70 dark:hover:bg-amber-900/50"
          >
            Done
          </button>
        </div>
      )}

      <div className="edupulse-slide-print-hide flex min-h-0 flex-1 overflow-hidden">
        {/* Scrollable Left Visual Mini-Slide Filmstrip with Reorder Controls */}
        {!theaterMode && !gridOverview && !presenterCockpit && slides.length > 1 && (
          <aside className="hidden w-56 shrink-0 overflow-y-auto border-r border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 p-2.5 space-y-2.5 md:block">
            <div className="px-1 text-[10px] font-bold uppercase tracking-wider text-slate-400">
              Deck Slides ({filteredSlides.length})
            </div>
            {filteredSlides.map(({ slide: s, originalIdx }) => {
              const firstImg = s.mediaItems?.find((m) => m.type === 'image');
              const { style: thumbStyle, hasCustomBg: thumbCustomBg, isDark: thumbDark } = getSlideStyle(s);
              return (
                <div
                  key={`${s.slideNumber}-${originalIdx}`}
                  className={`group rounded-xl border p-1.5 transition ${
                    originalIdx === safeIdx
                      ? 'border-blue-600 bg-blue-50/70 dark:bg-blue-950/60 ring-2 ring-blue-500/20'
                      : 'border-slate-200 dark:border-slate-800 bg-slate-50/60 dark:bg-slate-950 hover:bg-slate-100 dark:hover:bg-slate-800'
                  }`}
                >
                  <button
                    type="button"
                    onClick={() => onSelectSlide(originalIdx)}
                    className="w-full text-left"
                  >
                    <div
                      style={thumbStyle}
                      className={`relative aspect-video w-full overflow-hidden rounded-lg border border-slate-200/80 dark:border-slate-700 p-2 flex flex-col justify-between ${
                        thumbCustomBg ? '' : 'bg-white dark:bg-slate-900'
                      }`}
                    >
                      <div className="flex items-start justify-between gap-1">
                        <span
                          className={`line-clamp-2 text-[9px] font-bold leading-tight ${
                            thumbDark ? 'text-white' : 'text-slate-900 dark:text-slate-100'
                          }`}
                        >
                          {s.title}
                        </span>
                        <span className="shrink-0 rounded bg-slate-900/75 px-1 py-0.5 font-mono text-[8px] font-bold text-white tabular-nums">
                          {s.slideNumber}
                        </span>
                      </div>
                      <div className="flex items-end justify-between gap-1">
                        <div className="min-w-0 flex-1 space-y-0.5">
                          {s.bullets.slice(0, 2).map((b, bi) => (
                            <div
                              key={bi}
                              className={`truncate text-[7px] ${
                                thumbDark ? 'text-slate-200' : 'text-slate-500 dark:text-slate-400'
                              }`}
                            >
                              • {b}
                            </div>
                          ))}
                        </div>
                        {firstImg && (
                          <img
                            src={firstImg.src}
                            alt={firstImg.name}
                            referrerPolicy="no-referrer"
                            className="h-6 w-9 shrink-0 rounded object-cover border border-white/50 shadow-2xs"
                          />
                        )}
                        {!firstImg && s.charts && s.charts.length > 0 && (
                          <BarChart3 className="h-3.5 w-3.5 shrink-0 text-emerald-500" />
                        )}
                        {!firstImg && (!s.charts || s.charts.length === 0) && s.tables && s.tables.length > 0 && (
                          <Table2 className="h-3.5 w-3.5 shrink-0 text-blue-500" />
                        )}
                      </div>
                    </div>
                  </button>
                  {canEditSlides && (onReorderSlide || onDeleteSlide) && (
                    <div className="mt-1 flex items-center justify-end gap-1 opacity-80 group-hover:opacity-100">
                      {onReorderSlide && (
                        <>
                          <button
                            type="button"
                            disabled={originalIdx === 0 || savingSlideMedia}
                            onClick={() => void onReorderSlide(originalIdx, originalIdx - 1)}
                            title="Move slide earlier"
                            className="rounded p-0.5 text-slate-500 hover:bg-slate-200 dark:hover:bg-slate-700 disabled:opacity-30"
                          >
                            <ArrowUp className="h-3 w-3" />
                          </button>
                          <button
                            type="button"
                            disabled={originalIdx === slides.length - 1 || savingSlideMedia}
                            onClick={() => void onReorderSlide(originalIdx, originalIdx + 1)}
                            title="Move slide later"
                            className="rounded p-0.5 text-slate-500 hover:bg-slate-200 dark:hover:bg-slate-700 disabled:opacity-30"
                          >
                            <ArrowDown className="h-3 w-3" />
                          </button>
                        </>
                      )}
                      {onDeleteSlide && slides.length > 1 && (
                        <button
                          type="button"
                          disabled={savingSlideMedia}
                          onClick={() => void onDeleteSlide(originalIdx)}
                          title="Remove slide"
                          className="rounded p-0.5 text-rose-500 hover:bg-rose-100 dark:hover:bg-rose-950/60"
                        >
                          <Trash2 className="h-3 w-3" />
                        </button>
                      )}
                    </div>
                  )}
                </div>
              );
            })}
          </aside>
        )}

        <div className="flex-1 overflow-y-auto p-4 sm:p-6">
          {gridOverview ? (
            <div className="mx-auto max-w-6xl space-y-4">
              <div className="flex items-center justify-between">
                <h3 className="font-display text-sm font-bold text-slate-900 dark:text-white">
                  All Slides Overview ({filteredSlides.length} / {slides.length})
                </h3>
                <button
                  type="button"
                  onClick={() => setGridOverview(false)}
                  className="rounded-lg border border-slate-200 bg-white px-3 py-1.5 text-xs font-semibold text-slate-700 hover:bg-slate-50 dark:border-slate-700 dark:bg-slate-900 dark:text-slate-200"
                >
                  Return to Stage
                </button>
              </div>
              <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-3">
                {filteredSlides.map(({ slide: s, originalIdx }) => {
                  const firstImg = s.mediaItems?.find((m) => m.type === 'image');
                  const { style: cardStyle, hasCustomBg: cardCustomBg, isDark: cardDark } = getSlideStyle(s);
                  return (
                    <button
                      key={`${s.slideNumber}-${originalIdx}`}
                      type="button"
                      onClick={() => {
                        onSelectSlide(originalIdx);
                        setGridOverview(false);
                      }}
                      className={`group text-left rounded-2xl border p-2 transition hover:-translate-y-0.5 ${
                        originalIdx === safeIdx
                          ? 'border-blue-600 bg-blue-50/70 dark:bg-blue-950/40 ring-2 ring-blue-500/25'
                          : 'border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 shadow-xs'
                      }`}
                    >
                      <div
                        style={cardStyle}
                        className={`relative aspect-video w-full overflow-hidden rounded-xl border border-slate-200/80 dark:border-slate-700 p-4 flex flex-col justify-between ${
                          cardCustomBg ? '' : 'bg-white dark:bg-slate-950'
                        }`}
                      >
                        <div className="flex items-start justify-between gap-2">
                          <h4
                            className={`line-clamp-2 font-display text-sm font-bold leading-snug ${
                              cardDark ? 'text-white' : 'text-slate-900 dark:text-slate-100'
                            }`}
                          >
                            {s.title}
                          </h4>
                          <span className="shrink-0 rounded-md bg-blue-600 px-1.5 py-0.5 font-mono text-[10px] font-bold text-white tabular-nums">
                            #{s.slideNumber}
                          </span>
                        </div>
                        <div className="mt-2 flex items-end justify-between gap-2">
                          <ul
                            className={`flex-1 space-y-0.5 text-[10px] ${
                              cardDark ? 'text-slate-100' : 'text-slate-600 dark:text-slate-300'
                            }`}
                          >
                            {s.bullets.slice(0, 3).map((b, bi) => (
                              <li key={bi} className="truncate">• {b}</li>
                            ))}
                          </ul>
                          {firstImg && (
                            <img
                              src={firstImg.src}
                              alt={firstImg.name}
                              referrerPolicy="no-referrer"
                              className="h-12 w-16 shrink-0 rounded-lg object-cover border border-white/50 shadow-xs"
                            />
                          )}
                        </div>
                      </div>
                    </button>
                  );
                })}
              </div>
            </div>
          ) : (
            <div className={`mx-auto ${presenterCockpit ? 'grid max-w-[1520px] gap-5 lg:grid-cols-12 items-start' : `space-y-4 ${isPresenting ? 'max-w-6xl' : theaterMode ? 'max-w-5xl' : 'max-w-4xl'}`}`}>
              {/* Main 16:9 Presentation Stage */}
              <div className={presenterCockpit ? 'lg:col-span-8 space-y-3' : 'space-y-4'}>
                <div
                  style={stageStyle}
                  onMouseMove={(e) => {
                    if (!laserEnabled) return;
                    const rect = e.currentTarget.getBoundingClientRect();
                    setLaserPos({
                      x: ((e.clientX - rect.left) / Math.max(1, rect.width)) * 100,
                      y: ((e.clientY - rect.top) / Math.max(1, rect.height)) * 100,
                    });
                  }}
                  onMouseLeave={() => setLaserPos(null)}
                  className={`relative aspect-video w-full rounded-2xl border border-slate-200 dark:border-slate-800 shadow-md overflow-hidden ${
                    laserEnabled ? 'cursor-none' : ''
                  } ${
                    positionedCanvasMode && hasPositionedBoxes
                      ? 'p-0'
                      : `p-6 sm:p-10 flex flex-col overflow-y-auto ${
                          isTitleLayout ? 'items-center justify-center text-center' : 'justify-between'
                        }`
                  } ${hasCustomSlideBg ? '' : 'bg-white dark:bg-slate-900'}`}
                >
                  {/* Laser Pointer Overlay */}
                  {laserEnabled && laserPos && (
                    <div
                      style={{ left: `${laserPos.x}%`, top: `${laserPos.y}%` }}
                      className="pointer-events-none absolute z-30 h-4 w-4 -translate-x-1/2 -translate-y-1/2 rounded-full bg-rose-500 shadow-[0_0_16px_6px_rgba(244,63,94,0.75)] ring-2 ring-white"
                    />
                  )}

                  {positionedCanvasMode && hasPositionedBoxes ? (
                    <div className="relative h-full w-full overflow-hidden">
                      {slide.positionedBoxes!.map((box, bIdx) => {
                        const boxHlStyle = getSlideItemHlStyle(`box:${bIdx}`);
                        return (
                        <div
                          key={bIdx}
                          onClick={() => toggleSlideItemHighlight(`box:${bIdx}`, box.textLines.join(' '))}
                          style={{
                            left: `${box.xPct}%`,
                            top: `${box.yPct}%`,
                            width: `${box.wPct}%`,
                            minHeight: `${box.hPct}%`,
                            backgroundColor: boxHlStyle?.backgroundColor || box.fillColor || undefined,
                            boxShadow: boxHlStyle?.boxShadow,
                            color: box.textColor || (darkStage ? '#F8FAFC' : '#0F172A'),
                            textAlign: box.align || 'left',
                          }}
                          className={`absolute overflow-hidden rounded-lg px-2.5 py-1.5 ${
                            highlightMode ? 'cursor-pointer hover:ring-2 hover:ring-amber-400' : ''
                          }`}
                        >
                          {box.textLines.map((ln, lIdx) => (
                            <p
                              key={lIdx}
                              className={`${
                                box.isTitle
                                  ? 'font-display text-lg sm:text-2xl font-bold leading-tight'
                                  : box.bold
                                  ? 'text-xs sm:text-sm font-bold'
                                  : 'text-xs sm:text-sm leading-snug'
                              }`}
                            >
                              {ln}
                            </p>
                          ))}
                        </div>
                        );
                      })}
                      {hasCharts && (
                        <div className="absolute bottom-3 right-3 z-10 w-[44%]">
                          <SlideEmbeddedChart
                            chart={slide.charts![0]}
                            palette={slide.themePalette}
                            darkBg={darkStage}
                          />
                        </div>
                      )}
                    </div>
                  ) : (
                    <>
                      {/* Top Slide Header Accent */}
                      <div className={`flex w-full items-center justify-between gap-2 ${isTitleLayout ? 'mb-auto' : ''}`}>
                        <span
                          className={`font-mono text-[11px] font-semibold uppercase tracking-wider tabular-nums ${
                            darkStage ? 'text-sky-200' : 'text-blue-600 dark:text-blue-400'
                          }`}
                        >
                          Slide {slide.slideNumber} / {slides.length}
                        </span>
                        <div
                          style={
                            slide.accentColor
                              ? { backgroundColor: slide.accentColor }
                              : undefined
                          }
                          className="h-1.5 w-20 rounded-full bg-gradient-to-r from-blue-600 via-sky-500 to-indigo-500 opacity-85"
                        />
                      </div>

                      {/* Slide Title & Content Body */}
                      <div className={`my-auto w-full ${isTitleLayout ? 'max-w-2xl py-4' : 'py-3'}`}>
                        <h2
                          onClick={() => toggleSlideItemHighlight('title', slide.title)}
                          style={getSlideItemHlStyle('title')}
                          className={`font-display font-bold leading-tight ${
                            getSlideItemHlStyle('title') ? 'px-2 py-1' : ''
                          } ${highlightMode ? 'cursor-pointer hover:ring-2 hover:ring-amber-400 rounded-md' : ''} ${
                            isTitleLayout ? 'text-2xl sm:text-4xl' : 'text-xl sm:text-2xl'
                          } ${
                            darkStage
                              ? 'text-white'
                              : hasCustomSlideBg
                              ? 'text-slate-950'
                              : 'text-slate-900 dark:text-slate-100'
                          }`}
                        >
                          {slide.title}
                        </h2>

                        {slide.subtitle && (
                          <p
                            onClick={() => toggleSlideItemHighlight('subtitle', slide.subtitle || '')}
                            style={getSlideItemHlStyle('subtitle')}
                            className={`mt-2 text-sm sm:text-base font-medium leading-relaxed ${
                              getSlideItemHlStyle('subtitle') ? 'px-2 py-0.5' : ''
                            } ${highlightMode ? 'cursor-pointer hover:ring-2 hover:ring-amber-400 rounded-md' : ''} ${
                              darkStage ? 'text-sky-100' : 'text-slate-600 dark:text-slate-300'
                            }`}
                          >
                            {slide.subtitle}
                          </p>
                        )}

                        <div className={`mt-5 grid gap-5 ${(hasMedia || hasCharts) && !isTitleLayout ? 'md:grid-cols-12 items-start' : ''}`}>
                          {(slide.bullets.length > 0 || hasTables) && (
                            <div className={`${(hasMedia || hasCharts) && !isTitleLayout ? 'md:col-span-6 lg:col-span-7' : ''} space-y-4`}>
                              {slide.bullets.length > 0 && (
                                <ul
                                  className={`text-sm sm:text-[15px] leading-relaxed ${
                                    isTitleLayout
                                      ? 'list-none space-y-1.5 text-center'
                                      : isTwoColumn
                                      ? 'grid gap-x-6 gap-y-2 list-disc pl-5 md:grid-cols-2 text-left'
                                      : 'space-y-2 list-disc pl-5 text-left'
                                  } ${
                                    darkStage
                                      ? 'text-slate-100'
                                      : hasCustomSlideBg
                                      ? 'text-slate-800'
                                      : 'text-slate-700 dark:text-slate-300'
                                  }`}
                                >
                                  {slide.bullets.map((b, i) => {
                                    const bHl = getSlideItemHlStyle(`bullet:${i}`);
                                    return (
                                      <li
                                        key={i}
                                        onClick={() => toggleSlideItemHighlight(`bullet:${i}`, b)}
                                        style={bHl}
                                        className={`${bHl ? 'px-1.5 py-0.5' : ''} ${
                                          highlightMode ? 'cursor-pointer hover:ring-2 hover:ring-amber-400 rounded' : ''
                                        }`}
                                      >
                                        {b}
                                      </li>
                                    );
                                  })}
                                </ul>
                              )}

                              {hasTables &&
                                slide.tables!.map((tbl, tIdx) => (
                                  <div
                                    key={tIdx}
                                    className="overflow-x-auto rounded-xl border border-slate-200/90 bg-white/95 shadow-xs dark:border-slate-700 dark:bg-slate-950/90"
                                  >
                                    <table className="w-full border-collapse text-left text-xs">
                                      {tbl.length > 1 && (
                                        <thead className="bg-slate-100 text-[11px] font-bold text-slate-900 dark:bg-slate-800 dark:text-slate-100">
                                          <tr>
                                            {tbl[0].map((cell, cIdx) => (
                                              <th key={cIdx} className="border-b border-slate-200 px-3 py-2 dark:border-slate-700">
                                                {cell}
                                              </th>
                                            ))}
                                          </tr>
                                        </thead>
                                      )}
                                      <tbody className="divide-y divide-slate-100 text-slate-700 dark:divide-slate-800 dark:text-slate-300">
                                        {(tbl.length > 1 ? tbl.slice(1) : tbl).map((row, rIdx) => (
                                          <tr key={rIdx} className="hover:bg-slate-50/70 dark:hover:bg-slate-900/60">
                                            {row.map((cell, cIdx) => {
                                              const tblKey = `tbl:${tIdx}:${rIdx}:${cIdx}`;
                                              const cellHl = getSlideItemHlStyle(tblKey);
                                              return (
                                                <td
                                                  key={cIdx}
                                                  onClick={() => toggleSlideItemHighlight(tblKey, cell)}
                                                  style={cellHl}
                                                  className={`px-3 py-2 ${
                                                    highlightMode ? 'cursor-pointer hover:ring-1 hover:ring-amber-400' : ''
                                                  }`}
                                                >
                                                  {cell}
                                                </td>
                                              );
                                            })}
                                          </tr>
                                        ))}
                                      </tbody>
                                    </table>
                                  </div>
                                ))}
                            </div>
                          )}

                          {(hasMedia || hasCharts) && (
                            <div
                              className={`${
                                (slide.bullets.length > 0 || hasTables) && !isTitleLayout
                                  ? 'md:col-span-6 lg:col-span-5'
                                  : 'md:col-span-12'
                              } grid gap-3 ${
                                (slide.bullets.length === 0 || isTitleLayout) &&
                                ((slide.mediaItems?.length || 0) + (slide.charts?.length || 0)) > 1
                                  ? 'sm:grid-cols-2'
                                  : ''
                              }`}
                            >
                              {hasCharts &&
                                slide.charts!.map((ch, cIdx) => (
                                  <SlideEmbeddedChart
                                    key={`chart_${cIdx}`}
                                    chart={ch}
                                    palette={slide.themePalette}
                                    darkBg={darkStage}
                                  />
                                ))}
                              {slide.mediaItems?.map((item, mIdx) => {
                                const failKey = `${safeIdx}_${mIdx}_${item.src.slice(0, 32)}`;
                                if (item.type === 'video') {
                                  return (
                                    <div
                                      key={`${item.name}_${mIdx}`}
                                      className="group relative overflow-hidden rounded-xl border border-white/20 bg-slate-950 shadow-sm"
                                    >
                                      <VideoStudioPlayer
                                        compact
                                        title={item.name}
                                        videoUrl={item.src}
                                      />
                                      {canEditSlides && onRemoveSlideImage && (
                                        <button
                                          type="button"
                                          onClick={() => void onRemoveSlideImage(safeIdx, mIdx)}
                                          title="Remove media from slide"
                                          className="absolute right-2 top-11 z-10 inline-flex h-7 w-7 items-center justify-center rounded-lg bg-slate-950/80 text-white opacity-0 transition hover:bg-rose-600 group-hover:opacity-100"
                                        >
                                          <Trash2 className="h-3.5 w-3.5" />
                                        </button>
                                      )}
                                    </div>
                                  );
                                }
                                return (
                                  <div
                                    key={`${item.name}_${mIdx}`}
                                    className="group relative overflow-hidden rounded-xl border border-slate-200/80 bg-white/95 p-1.5 shadow-xs dark:border-slate-700 dark:bg-slate-900/95"
                                  >
                                    {failedMediaKeys[failKey] ? (
                                      <div className="flex h-36 flex-col items-center justify-center rounded-lg bg-slate-50 px-3 text-center text-[11px] text-slate-500 dark:bg-slate-950 dark:text-slate-400">
                                        <span className="font-semibold text-slate-700 dark:text-slate-200">
                                          {item.name}
                                        </span>
                                        <span className="mt-1">External image blocked or expired</span>
                                      </div>
                                    ) : (
                                      <button
                                        type="button"
                                        onClick={() => setZoomedImage(item)}
                                        className="block w-full cursor-zoom-in overflow-hidden rounded-lg"
                                        title="Click to inspect full image"
                                      >
                                        <img
                                          src={item.src}
                                          alt={item.name}
                                          referrerPolicy="no-referrer"
                                          onError={() =>
                                            setFailedMediaKeys((prev) => ({ ...prev, [failKey]: true }))
                                          }
                                          className="max-h-64 w-full rounded-lg object-contain"
                                        />
                                      </button>
                                    )}
                                    <div className="mt-1 flex items-center justify-between gap-2 px-1 text-[10px] text-slate-500 dark:text-slate-400">
                                      <span className="truncate">{item.name}</span>
                                      {canEditSlides && onRemoveSlideImage && (
                                        <button
                                          type="button"
                                          onClick={() => void onRemoveSlideImage(safeIdx, mIdx)}
                                          className="inline-flex shrink-0 items-center gap-0.5 rounded px-1.5 py-0.5 font-semibold text-rose-600 hover:bg-rose-50 dark:text-rose-400 dark:hover:bg-rose-950/60"
                                        >
                                          <Trash2 className="h-3 w-3" />
                                          <span>Remove</span>
                                        </button>
                                      )}
                                    </div>
                                  </div>
                                );
                              })}
                            </div>
                          )}
                        </div>
                      </div>

                      {/* Slide Footer Bar */}
                      <div
                        className={`mt-auto flex w-full items-center justify-between pt-3 text-[10px] font-medium ${
                          darkStage ? 'text-slate-200/80' : 'text-slate-400 dark:text-slate-500'
                        }`}
                      >
                        <span>EduPulse Presentation Stage</span>
                        <span className="font-mono tabular-nums">{safeIdx + 1} / {slides.length}</span>
                      </div>
                    </>
                  )}
                </div>

                {!presenterCockpit && slides.length > 1 && (
                  <div className="flex flex-wrap items-center gap-1.5 rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 p-2.5 md:hidden">
                    {filteredSlides.map(({ slide: s, originalIdx }) => (
                      <button
                        key={`${s.slideNumber}-${originalIdx}`}
                        type="button"
                        onClick={() => onSelectSlide(originalIdx)}
                        className={`rounded-md px-2.5 py-1 font-mono text-[11px] font-semibold transition ${
                          originalIdx === safeIdx
                            ? 'bg-blue-600 text-white'
                            : 'bg-slate-100 text-slate-700 hover:bg-slate-200 dark:bg-slate-800 dark:text-slate-300 dark:hover:bg-slate-700'
                        }`}
                      >
                        {originalIdx + 1}. {s.title.slice(0, 18)}
                      </button>
                    ))}
                  </div>
                )}

                {!presenterCockpit && slide.notes && showNotes && (
                  <div className="rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 p-4 text-xs text-slate-600 dark:text-slate-300">
                    <span className="font-bold text-slate-800 dark:text-slate-100">Speaker Notes: </span>
                    {slide.notes}
                  </div>
                )}
              </div>

              {/* Presenter Mode Side Cockpit (Timer, Next Slide Preview, Speaker Notes) */}
              {presenterCockpit && (
                <aside className="lg:col-span-4 space-y-4">
                  {/* Live Speaker Timer */}
                  <div className="rounded-2xl border border-slate-800 bg-slate-900 p-4 text-slate-100">
                    <div className="flex items-center justify-between">
                      <span className="inline-flex items-center gap-1.5 text-xs font-bold uppercase tracking-wider text-slate-400">
                        <Clock className="h-3.5 w-3.5 text-emerald-400" />
                        <span>Presenter Timer</span>
                      </span>
                      <span className="font-mono text-2xl font-bold text-white tabular-nums">
                        {formatTimer(timerSeconds)}
                      </span>
                    </div>
                    <div className="mt-3 flex items-center gap-2">
                      <button
                        type="button"
                        onClick={() => setTimerRunning((v) => !v)}
                        className="inline-flex flex-1 items-center justify-center gap-1.5 rounded-lg bg-emerald-600 px-3 py-1.5 text-xs font-semibold text-white hover:bg-emerald-700"
                      >
                        {timerRunning ? <Pause className="h-3.5 w-3.5" /> : <Play className="h-3.5 w-3.5" />}
                        <span>{timerRunning ? 'Pause' : 'Start'}</span>
                      </button>
                      <button
                        type="button"
                        onClick={() => {
                          setTimerRunning(false);
                          setTimerSeconds(0);
                        }}
                        className="rounded-lg border border-slate-700 bg-slate-800 px-3 py-1.5 text-xs font-semibold text-slate-200 hover:bg-slate-700"
                      >
                        Reset
                      </button>
                    </div>
                  </div>

                  {/* Next Slide Preview */}
                  <div className="rounded-2xl border border-slate-800 bg-slate-900 p-4">
                    <div className="mb-2 flex items-center justify-between text-[11px] font-bold uppercase tracking-wider text-slate-400">
                      <span>Next Slide</span>
                      <span className="font-mono tabular-nums">
                        {nextSlide ? `${safeIdx + 2} / ${slides.length}` : 'End of Deck'}
                      </span>
                    </div>
                    {nextSlide ? (
                      <button
                        type="button"
                        onClick={() => onSelectSlide(safeIdx + 1)}
                        className="w-full rounded-xl border border-slate-700 bg-slate-950 p-3 text-left transition hover:border-blue-500"
                      >
                        <div className="text-xs font-bold text-white">{nextSlide.title}</div>
                        <ul className="mt-1.5 space-y-0.5 text-[11px] text-slate-400">
                          {nextSlide.bullets.slice(0, 3).map((b, i) => (
                            <li key={i} className="truncate">• {b}</li>
                          ))}
                        </ul>
                      </button>
                    ) : (
                      <p className="text-xs text-slate-500">You are on the final slide.</p>
                    )}
                  </div>

                  {/* Speaker Notes Drawer */}
                  <div className="rounded-2xl border border-slate-800 bg-slate-900 p-4">
                    <div className="mb-2 flex items-center justify-between">
                      <span className="text-[11px] font-bold uppercase tracking-wider text-slate-400">
                        Speaker Notes
                      </span>
                      <button
                        type="button"
                        onClick={() => setShowNotes((v) => !v)}
                        className="text-[11px] font-semibold text-sky-400 hover:underline"
                      >
                        {showNotes ? 'Collapse' : 'Expand'}
                      </button>
                    </div>
                    {showNotes && (
                      <div className="max-h-56 overflow-y-auto text-sm leading-relaxed text-slate-200">
                        {slide.notes || 'No speaker notes recorded for this slide.'}
                      </div>
                    )}
                  </div>
                </aside>
              )}
            </div>
          )}
        </div>
      </div>

      {zoomedImage && (
        <div
          className="fixed inset-0 z-50 flex items-center justify-center bg-slate-950/80 p-4 backdrop-blur-xs"
          onClick={() => setZoomedImage(null)}
        >
          <div
            className="relative max-h-[90vh] max-w-4xl overflow-hidden rounded-2xl border border-slate-700 bg-slate-900 p-3 shadow-2xl"
            onClick={(e) => e.stopPropagation()}
          >
            <div className="mb-2 flex items-center justify-between gap-3 px-1 text-xs text-slate-200">
              <span className="truncate font-semibold">{zoomedImage.name}</span>
              <button
                type="button"
                onClick={() => setZoomedImage(null)}
                className="inline-flex h-7 w-7 items-center justify-center rounded-lg bg-slate-800 text-slate-200 hover:bg-slate-700"
              >
                <X className="h-4 w-4" />
              </button>
            </div>
            <img
              src={zoomedImage.src}
              alt={zoomedImage.name}
              referrerPolicy="no-referrer"
              className="max-h-[78vh] w-auto max-w-full rounded-xl bg-white object-contain"
            />
          </div>
        </div>
      )}
    </div>
  );
};

interface ArchivePreviewerProps {
  entries: ParsedZipEntry[];
  onExtractEntry: (path: string) => void;
}

export const ArchivePreviewer: React.FC<ArchivePreviewerProps> = ({
  entries,
  onExtractEntry,
}) => (
  <div className="flex h-full flex-col bg-slate-50 dark:bg-slate-950 p-4 sm:p-6 overflow-y-auto">
    <div className="mx-auto w-full max-w-3xl rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 p-5 shadow-xs">
      <div className="mb-4 flex items-center justify-between gap-2 border-b border-slate-100 dark:border-slate-800 pb-3">
        <div className="flex items-center gap-2">
          <FolderArchive className="h-4 w-4 text-slate-600 dark:text-slate-300" />
          <h3 className="font-display text-sm font-bold text-slate-900 dark:text-slate-100">
            Archive Contents ({entries.filter((e) => !e.dir).length} files)
          </h3>
        </div>
      </div>
      <div className="divide-y divide-slate-100 dark:divide-slate-800">
        {entries.map((entry) => (
          <div key={entry.path} className="flex items-center justify-between gap-3 py-2 text-xs">
            <div className="flex min-w-0 items-center gap-2">
              <Archive className="h-3.5 w-3.5 shrink-0 text-slate-400" />
              <span className="truncate font-mono text-slate-800 dark:text-slate-200">{entry.path}</span>
            </div>
            {!entry.dir && (
              <button
                type="button"
                onClick={() => onExtractEntry(entry.path)}
                className="inline-flex items-center gap-1 whitespace-nowrap shrink-0 rounded-md border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-800 px-2.5 py-1 text-[11px] font-semibold text-blue-700 dark:text-blue-300 hover:bg-blue-50 dark:hover:bg-blue-950/60"
              >
                <Download className="h-3 w-3" />
                <span>Extract</span>
              </button>
            )}
          </div>
        ))}
      </div>
    </div>
  </div>
);

interface ImagePreviewerProps {
  title: string;
  imageUrl: string;
  zoom: 'fit' | number;
  rotation: number;
  onZoomChange: (z: 'fit' | number) => void;
  onRotateChange: (deg: number) => void;
}

export const ImagePreviewer: React.FC<ImagePreviewerProps> = ({
  title,
  imageUrl,
  zoom,
  rotation,
  onZoomChange,
  onRotateChange,
}) => {
  const [checkeredBg, setCheckeredBg] = useState(false);
  const [imageError, setImageError] = useState(false);

  useEffect(() => {
    setImageError(false);
  }, [imageUrl]);

  return (
    <div className="flex h-full flex-col bg-slate-100 dark:bg-slate-950">
      <div className="flex flex-wrap items-center justify-between gap-2 border-b border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 px-4 py-2 text-xs">
        <span className="font-semibold text-slate-700 dark:text-slate-200">Image Inspector</span>
        <div className="flex flex-wrap items-center gap-1.5">
          {(
            [
              { label: 'Fit', val: 'fit' as const },
              { label: '50%', val: 0.5 },
              { label: '100%', val: 1 },
              { label: '150%', val: 1.5 },
              { label: '200%', val: 2 },
            ]
          ).map((preset) => {
            const active = zoom === preset.val;
            return (
              <button
                key={preset.label}
                type="button"
                onClick={() => onZoomChange(preset.val)}
                className={`whitespace-nowrap rounded-md border px-2 py-1 font-mono text-[11px] font-semibold transition ${
                  active
                    ? 'border-blue-600 bg-blue-50 dark:bg-blue-950/60 text-blue-700 dark:text-blue-300'
                    : 'border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900 text-slate-700 dark:text-slate-200 hover:bg-slate-50 dark:hover:bg-slate-800'
                }`}
              >
                {preset.label}
              </button>
            );
          })}
          <button
            type="button"
            onClick={() => onZoomChange(Math.max(0.25, (zoom === 'fit' ? 1 : zoom) - 0.2))}
            aria-label="Zoom out image"
            className="inline-flex h-7 w-7 items-center justify-center rounded-md border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900 text-slate-700 dark:text-slate-200 hover:bg-slate-50 dark:hover:bg-slate-800"
          >
            <ZoomOut className="h-3.5 w-3.5" />
          </button>
          <button
            type="button"
            onClick={() => onZoomChange(Math.min(3, (zoom === 'fit' ? 1 : zoom) + 0.2))}
            aria-label="Zoom in image"
            className="inline-flex h-7 w-7 items-center justify-center rounded-md border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900 text-slate-700 dark:text-slate-200 hover:bg-slate-50 dark:hover:bg-slate-800"
          >
            <ZoomIn className="h-3.5 w-3.5" />
          </button>
          <button
            type="button"
            onClick={() => onRotateChange((rotation - 90 + 360) % 360)}
            aria-label="Rotate counterclockwise"
            className="inline-flex h-7 w-7 items-center justify-center rounded-md border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900 text-slate-700 dark:text-slate-200 hover:bg-slate-50 dark:hover:bg-slate-800"
          >
            <RotateCcw className="h-3.5 w-3.5" />
          </button>
          <button
            type="button"
            onClick={() => onRotateChange((rotation + 90) % 360)}
            aria-label="Rotate clockwise"
            className="inline-flex h-7 w-7 items-center justify-center rounded-md border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900 text-slate-700 dark:text-slate-200 hover:bg-slate-50 dark:hover:bg-slate-800"
          >
            <RotateCw className="h-3.5 w-3.5" />
          </button>
          <button
            type="button"
            onClick={() => setCheckeredBg((v) => !v)}
            className={`inline-flex items-center gap-1 whitespace-nowrap rounded-md border px-2 py-1 text-[11px] font-semibold transition ${
              checkeredBg
                ? 'border-blue-600 bg-blue-50 dark:bg-blue-950/60 text-blue-700 dark:text-blue-300'
                : 'border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900 text-slate-600 dark:text-slate-300'
            }`}
          >
            <Grid className="h-3 w-3" />
            <span>{checkeredBg ? 'Checkered' : 'Clean'}</span>
          </button>
          <button
            type="button"
            onClick={() => {
              onZoomChange('fit');
              onRotateChange(0);
            }}
            className="whitespace-nowrap rounded-md border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900 px-2 py-1 text-[11px] font-semibold text-slate-600 dark:text-slate-300 hover:bg-slate-50 dark:hover:bg-slate-800"
          >
            Reset View
          </button>
        </div>
      </div>
      <div
        className={`flex flex-1 items-center justify-center overflow-auto p-6 ${
          checkeredBg
            ? 'bg-[radial-gradient(#cbd5e1_1px,transparent_1px)] [background-size:16px_16px] dark:bg-[radial-gradient(#334155_1px,transparent_1px)]'
            : ''
        }`}
      >
        {imageError ? (
          <div className="max-w-sm rounded-2xl border border-slate-200 bg-white p-6 text-center text-xs text-slate-600 shadow-xs dark:border-slate-800 dark:bg-slate-900 dark:text-slate-300">
            <p className="font-semibold text-slate-900 dark:text-white">{title}</p>
            <p className="mt-1">Unable to display this image inline (source expired or blocked by browser).</p>
            <button
              type="button"
              onClick={() => setImageError(false)}
              className="mt-3 rounded-lg bg-blue-600 px-3 py-1.5 font-semibold text-white hover:bg-blue-700"
            >
              Retry Preview
            </button>
          </div>
        ) : (
          <img
            src={imageUrl}
            alt={title}
            referrerPolicy="no-referrer"
            onError={() => setImageError(true)}
            style={{
              transform: `rotate(${rotation}deg) scale(${zoom === 'fit' ? 1 : zoom})`,
            }}
            className="max-h-full max-w-full rounded-xl border border-slate-200 dark:border-slate-700 bg-white object-contain shadow-sm transition-transform"
          />
        )}
      </div>
    </div>
  );
};

interface VideoPreviewerProps {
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

export const VideoPreviewer: React.FC<VideoPreviewerProps> = (props) => (
  <VideoStudioPlayer {...props} />
);

interface OriginalAppEmbedPreviewerProps {
  title: string;
  embedUrl?: string;
  srcDoc?: string;
  fallbackSrcDoc?: string;
  fallbackProviderLabel?: string;
  sandbox?: string;
  providerLabel?: string;
  externalUrl?: string;
  onSwitchToNative?: () => void;
  onSyncToGoogleDrive?: () => void;
  syncButtonLabel?: string;
  syncingToGoogleDrive?: boolean;
}

export const OriginalAppEmbedPreviewer: React.FC<OriginalAppEmbedPreviewerProps> = ({
  title,
  embedUrl,
  srcDoc,
  fallbackSrcDoc,
  fallbackProviderLabel = 'Instant Inline Fallback Viewer',
  sandbox,
  providerLabel = 'Original app interactive frame',
  externalUrl,
  onSwitchToNative,
  onSyncToGoogleDrive,
  syncButtonLabel = 'Sync Live Google Docs Embed',
  syncingToGoogleDrive = false,
}) => {
  const [reloadNonce, setReloadNonce] = useState(0);
  const [useInlineFallback, setUseInlineFallback] = useState(false);
  const [iframeLoaded, setIframeLoaded] = useState(false);

  const canFallback = Boolean(embedUrl && !srcDoc && fallbackSrcDoc);
  const activeSrcDoc = srcDoc || (useInlineFallback ? fallbackSrcDoc : undefined);
  const activeLabel = useInlineFallback ? fallbackProviderLabel : providerLabel;

  useEffect(() => {
    setUseInlineFallback(false);
    setIframeLoaded(false);
  }, [embedUrl, srcDoc, reloadNonce]);

  useEffect(() => {
    if (!canFallback || useInlineFallback || iframeLoaded) return;
    const timer = window.setTimeout(() => {
      setUseInlineFallback(true);
    }, 5500);
    return () => window.clearTimeout(timer);
  }, [canFallback, useInlineFallback, iframeLoaded, embedUrl, reloadNonce]);

  return (
    <div className="flex h-full flex-col bg-slate-100 dark:bg-slate-950 p-3 sm:p-4">
      <div className="mb-2.5 flex flex-wrap items-center justify-between gap-2 rounded-lg border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 px-3.5 py-2 text-xs text-slate-600 dark:text-slate-300">
        <div className="flex items-center gap-2 min-w-0">
          <MonitorPlay className="h-3.5 w-3.5 shrink-0 text-blue-600 dark:text-blue-400" />
          <span className="truncate font-semibold text-slate-800 dark:text-slate-100">
            {activeLabel}
          </span>
          {!activeSrcDoc && embedUrl && !iframeLoaded && (
            <span className="hidden sm:inline font-mono text-[10px] text-slate-500 dark:text-slate-400">
              Loading live embed…
            </span>
          )}
        </div>
        <div className="flex flex-wrap items-center gap-1.5">
          {canFallback && (
            <button
              type="button"
              onClick={() => {
                setUseInlineFallback((prev) => !prev);
                setIframeLoaded(false);
              }}
              className="inline-flex items-center gap-1 whitespace-nowrap shrink-0 rounded-md border border-blue-200 dark:border-blue-800 bg-blue-50/80 dark:bg-blue-950/40 px-2.5 py-1 text-[11px] font-semibold text-blue-700 dark:text-blue-300 hover:bg-blue-100 dark:hover:bg-blue-900/50"
            >
              <span>{useInlineFallback ? 'Try Live Embed' : 'Inline Fallback Viewer'}</span>
            </button>
          )}
          {onSwitchToNative && (
            <button
              type="button"
              onClick={onSwitchToNative}
              className="inline-flex items-center gap-1 whitespace-nowrap shrink-0 rounded-md border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-800 px-2.5 py-1 text-[11px] font-semibold text-slate-700 dark:text-slate-200 hover:bg-slate-100 dark:hover:bg-slate-700"
            >
              <span>Native Rich Preview</span>
            </button>
          )}
          <button
            type="button"
            onClick={() => {
              setUseInlineFallback(false);
              setIframeLoaded(false);
              setReloadNonce((n) => n + 1);
            }}
            className="inline-flex items-center gap-1 whitespace-nowrap shrink-0 rounded-md border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900 px-2.5 py-1 text-[11px] font-semibold text-slate-700 dark:text-slate-200 hover:bg-slate-50 dark:hover:bg-slate-800"
          >
            <RotateCw className="h-3 w-3" />
            <span>Reload Frame</span>
          </button>
          {onSyncToGoogleDrive && (
            <button
              type="button"
              disabled={syncingToGoogleDrive}
              onClick={onSyncToGoogleDrive}
              className="inline-flex items-center gap-1 whitespace-nowrap shrink-0 rounded-md bg-blue-600 px-2.5 py-1 text-[11px] font-semibold text-white hover:bg-blue-700 disabled:opacity-50"
            >
              <span>{syncingToGoogleDrive ? 'Converting...' : syncButtonLabel}</span>
            </button>
          )}
          {externalUrl && !externalUrl.startsWith('data:') && (
            <a
              href={externalUrl}
              target="_blank"
              rel="noreferrer"
              className="inline-flex items-center gap-1 whitespace-nowrap shrink-0 rounded-md border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900 px-2.5 py-1 text-[11px] font-semibold text-blue-600 dark:text-blue-400 hover:bg-slate-50 dark:hover:bg-slate-800"
            >
              <span>Open Original Tab</span>
              <ExternalLink className="h-3 w-3" />
            </a>
          )}
        </div>
      </div>

      <iframe
        key={`${reloadNonce}_${useInlineFallback ? 'fallback' : 'live'}_${embedUrl || 'srcdoc'}`}
        src={activeSrcDoc ? undefined : embedUrl}
        srcDoc={activeSrcDoc}
        onLoad={() => setIframeLoaded(true)}
        onError={() => {
          if (fallbackSrcDoc && !useInlineFallback) {
            setUseInlineFallback(true);
          }
        }}
        title={title}
        className="min-h-[480px] w-full flex-1 rounded-xl border border-slate-200 dark:border-slate-800 bg-white shadow-xs"
        sandbox={sandbox || 'allow-same-origin allow-scripts allow-popups allow-forms allow-presentation'}
        allowFullScreen
      />
    </div>
  );
};

interface WelcomePreviewerProps {
  resource: DriveResource;
  workspaceBusy: boolean;
  googleKind: 'doc' | 'slide' | 'sheet' | 'form' | 'drive' | null;
  diagnosticMessage?: string;
  originalEmbedAvailable?: boolean;
  onOpenOriginalEmbed?: () => void;
  onLoadGoogleWorkspace: () => void;
  onDownload: () => void;
}

export const WelcomePreviewer: React.FC<WelcomePreviewerProps> = ({
  resource,
  workspaceBusy,
  googleKind,
  diagnosticMessage,
  originalEmbedAvailable = false,
  onOpenOriginalEmbed,
  onLoadGoogleWorkspace,
  onDownload,
}) => (
  <div className="flex h-full items-center justify-center overflow-y-auto bg-slate-50 dark:bg-slate-950 p-6">
    <div className="max-w-md rounded-2xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 p-7 text-center shadow-xs">
      <MemphisIllustration
        scene="teaching"
        className="mx-auto mb-4 h-40 w-64"
        imgClassName="h-full w-full object-cover"
      />
      <h3 className="font-display text-base font-bold text-slate-900 dark:text-slate-100">
        {resource.title}
      </h3>
      {diagnosticMessage && (
        <p className="mt-2 rounded-lg border border-amber-200 bg-amber-50 px-3 py-2 text-[11px] leading-relaxed text-amber-900 dark:border-amber-800 dark:bg-amber-950/40 dark:text-amber-200">
          {diagnosticMessage}
        </p>
      )}
      <p className="mt-1.5 text-xs leading-relaxed text-slate-600 dark:text-slate-300">
        {resource.summaryNotes ||
          'Ready to preview directly inside EduPulse Document Studio. Connect Google Workspace, switch to Original Embedded View, or download an offline copy below.'}
      </p>
      <div className="mt-5 flex flex-wrap justify-center gap-2">
        {googleKind && (
          <button
            type="button"
            disabled={workspaceBusy}
            onClick={onLoadGoogleWorkspace}
            className="inline-flex items-center gap-1.5 whitespace-nowrap shrink-0 rounded-lg bg-blue-600 px-3.5 py-2 text-xs font-semibold text-white hover:bg-blue-700 disabled:opacity-50"
          >
            <span>{workspaceBusy ? 'Connecting Google...' : 'Load Live Google File'}</span>
          </button>
        )}
        {originalEmbedAvailable && onOpenOriginalEmbed && (
          <button
            type="button"
            onClick={onOpenOriginalEmbed}
            className="inline-flex items-center gap-1.5 whitespace-nowrap shrink-0 rounded-lg border border-blue-200 bg-blue-50 px-3.5 py-2 text-xs font-semibold text-blue-700 hover:bg-blue-100 dark:border-blue-800 dark:bg-blue-950/40 dark:text-blue-300"
          >
            <MonitorPlay className="h-3.5 w-3.5" />
            <span>Open Original Embed</span>
          </button>
        )}
        <button
          type="button"
          onClick={onDownload}
          className="inline-flex items-center gap-1.5 whitespace-nowrap shrink-0 rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900 px-3.5 py-2 text-xs font-semibold text-slate-700 dark:text-slate-200 hover:bg-slate-50 dark:hover:bg-slate-800"
        >
          <Download className="h-3.5 w-3.5" />
          <span>Download Copy</span>
        </button>
        {resource.url && !resource.url.startsWith('data:') && (
          <a
            href={resource.url}
            target="_blank"
            rel="noreferrer"
            className="inline-flex items-center gap-1.5 whitespace-nowrap shrink-0 rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900 px-3.5 py-2 text-xs font-semibold text-blue-600 dark:text-blue-400 hover:bg-slate-50 dark:hover:bg-slate-800"
          >
            <span>Open Link</span>
            <ExternalLink className="h-3.5 w-3.5" />
          </a>
        )}
      </div>
    </div>
  </div>
);
