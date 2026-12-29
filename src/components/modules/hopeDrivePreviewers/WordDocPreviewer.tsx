import React, { useMemo, useRef, useState } from 'react';
import {
  BookOpen,
  ChevronDown,
  ChevronUp,
  ClipboardCopy,
  Columns2,
  Edit3,
  ExternalLink,
  FileText,
  Film,
  Highlighter,
  ListTree,
  Printer,
  Save,
  ScrollText,
  Search,
  Trash2,
  X,
} from 'lucide-react';
import {
  DocHeadingItem,
  renderMarkdownToSanitizedHtml,
  sanitizeRenderedHtml,
} from '../../../lib/hopeDriveVault';
import { sanitizeCssUrlValue } from '../../../lib/urlSafety';
import { getHighlightStyle } from '../../../lib/documentHighlights';
import {
  DocumentHighlightColor,
  DocumentHighlightRecord,
  DriveResource,
} from '../../../types/academic';
import { HighlightPaletteBar } from './HighlightPaletteBar';
import { VideoStudioPlayer } from '../VideoStudioPlayer';

export interface EmbeddedDocVideo {
  name: string;
  src: string;
}

interface WordDocPreviewerProps {
  resource: DriveResource;
  docHtml: string;
  docHeadings: DocHeadingItem[];
  plainText: string;
  backgroundColor?: string;
  bodyStyle?: string;
  embeddedVideos?: EmbeddedDocVideo[];
  canEditDoc?: boolean;
  googleEmbedUrl?: string;
  originalEmbedAvailable?: boolean;
  highlights?: DocumentHighlightRecord[];
  onAddHighlight?: (input: {
    targetKind: 'doc_text';
    color: DocumentHighlightColor;
    targetKey: string;
    snippet: string;
  }) => Promise<void> | void;
  onRemoveHighlight?: (highlightId: string) => Promise<void> | void;
  onClearHighlights?: () => Promise<void> | void;
  onOpenGoogleEmbed?: () => void;
  onOpenOriginalEmbed?: () => void;
  onSaveDocEdit?: (
    nextMarkdownOrText: string,
    nextHtml: string,
    nextHeadings: DocHeadingItem[]
  ) => Promise<void> | void;
  onCopyText: (text: string) => void;
}

function escapeRegExp(str: string): string {
  return str.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
}

function escapeHtmlAttr(str: string): string {
  return str
    .replace(/&/g, '&amp;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&#39;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;');
}

function applySavedDocTextHighlights(
  html: string,
  highlights: DocumentHighlightRecord[]
): string {
  const textHighlights = highlights
    .filter((h) => h.targetKind === 'doc_text' && h.snippet && h.snippet.trim().length >= 2)
    .sort((a, b) => (b.snippet?.length || 0) - (a.snippet?.length || 0));
  if (!html || textHighlights.length === 0) return html;

  let current = html;
  for (const hl of textHighlights) {
    const snippet = hl.snippet!.trim();
    const regex = new RegExp(`(${escapeRegExp(snippet)})`, 'gi');
    const style = getHighlightStyle(hl.color);
    let insideSavedMark = false;
    const parts = current.split(/(<[^>]+>)/g);
    current = parts
      .map((part) => {
        if (part.startsWith('<')) {
          if (/^<mark\b[^>]*data-doc-hl-id=/i.test(part)) insideSavedMark = true;
          else if (/^<\/mark>/i.test(part)) insideSavedMark = false;
          return part;
        }
        if (insideSavedMark || !part.trim()) return part;
        return part.replace(
          regex,
          `<mark data-doc-hl-id="${escapeHtmlAttr(hl.id)}" data-doc-hl-color="${escapeHtmlAttr(
            hl.color
          )}" title="Saved highlight (${escapeHtmlAttr(
            style.label
          )}) — turn on Highlight Mode and click to remove" class="rounded px-0.5 ${
            style.markClass
          } cursor-pointer">$1</mark>`
        );
      })
      .join('');
  }
  return current;
}

function highlightDocHtml(html: string, query: string): string {
  const q = query.trim();
  if (!q || !html) return html;
  const regex = new RegExp(`(${escapeRegExp(q)})`, 'gi');
  let hitCounter = 0;
  return html
    .split(/(<[^>]+>)/g)
    .map((part) => {
      if (part.startsWith('<')) return part;
      return part.replace(regex, (m) => {
        const idx = hitCounter;
        hitCounter += 1;
        return `<mark data-find-hit="${idx}" class="rounded bg-amber-200 px-0.5 text-slate-900 dark:bg-amber-400/80">${m}</mark>`;
      });
    })
    .join('');
}

function splitHtmlIntoPages(html: string): string[] {
  if (!html) return ['<p>(Empty document)</p>'];
  try {
    const doc = new DOMParser().parseFromString(html, 'text/html');
    const nodes = Array.from(doc.body.children);
    if (nodes.length === 0) return [html];
    const pages: string[] = [];
    let currentChunk: string[] = [];
    let currentWeight = 0;

    for (const el of nodes) {
      const textLen = (el.textContent || '').trim().length;
      const isTable = el.tagName.toLowerCase() === 'table';
      const isHeading = /^h[12]$/i.test(el.tagName);
      const itemWeight = Math.max(80, textLen + (isTable ? 480 : 0) + (el.querySelector('img') ? 650 : 0));

      if (currentChunk.length > 0 && ((isHeading && currentWeight >= 1300) || currentWeight + itemWeight > 2350)) {
        pages.push(currentChunk.join('\n'));
        currentChunk = [];
        currentWeight = 0;
      }
      currentChunk.push(el.outerHTML);
      currentWeight += itemWeight;
    }
    if (currentChunk.length > 0) {
      pages.push(currentChunk.join('\n'));
    }
    return pages.length > 0 ? pages : [html];
  } catch {
    return [html];
  }
}

function isDarkHexColor(hex?: string): boolean {
  if (!hex) return false;
  const clean = hex.trim().replace('#', '');
  if (!/^[0-9A-Fa-f]{6}$/.test(clean)) return false;
  const r = parseInt(clean.slice(0, 2), 16);
  const g = parseInt(clean.slice(2, 4), 16);
  const b = parseInt(clean.slice(4, 6), 16);
  const luminance = (0.299 * r + 0.587 * g + 0.114 * b) / 255;
  return luminance < 0.45;
}

function parseSafeBodyStyle(rawCss?: string): React.CSSProperties {
  const result: React.CSSProperties = {};
  if (!rawCss) return result;
  const decls = rawCss.split(';');
  for (const decl of decls) {
    const colonIdx = decl.indexOf(':');
    if (colonIdx <= 0) continue;
    const prop = decl.slice(0, colonIdx).trim().toLowerCase();
    const val = decl.slice(colonIdx + 1).trim();
    if (!val || /javascript:|vbscript:|expression\s*\(|@import/i.test(val)) continue;
    if (prop === 'background') {
      if (!/url\s*\(/i.test(val)) result.background = val;
    } else if (prop === 'background-color') {
      result.backgroundColor = val;
    } else if (prop === 'background-image') {
      const safeBg = sanitizeCssUrlValue(val);
      if (safeBg) result.backgroundImage = safeBg;
    } else if (prop === 'background-size') {
      result.backgroundSize = val;
    } else if (prop === 'background-position') {
      result.backgroundPosition = val;
    } else if (prop === 'color') {
      result.color = val;
    } else if (prop === 'font-family') {
      result.fontFamily = val;
    } else if (prop === 'line-height') {
      result.lineHeight = val;
    }
  }
  return result;
}

export const WordDocPreviewer: React.FC<WordDocPreviewerProps> = ({
  resource,
  docHtml,
  docHeadings,
  plainText,
  backgroundColor,
  bodyStyle,
  embeddedVideos = [],
  canEditDoc = false,
  googleEmbedUrl,
  originalEmbedAvailable = false,
  highlights = [],
  onAddHighlight,
  onRemoveHighlight,
  onClearHighlights,
  onOpenGoogleEmbed,
  onOpenOriginalEmbed,
  onSaveDocEdit,
  onCopyText,
}) => {
  const [fontScale, setFontScale] = useState<'compact' | 'comfort' | 'large'>('comfort');
  const [layoutMode, setLayoutMode] = useState<'pages' | 'continuous'>('pages');
  const [showOutline, setShowOutline] = useState(true);
  const [findQuery, setFindQuery] = useState('');
  const [activeHit, setActiveHit] = useState(0);
  const [editMode, setEditMode] = useState(false);
  const [draftText, setDraftText] = useState(plainText || resource.summaryNotes || '');
  const [savingDoc, setSavingDoc] = useState(false);
  const [zoomedImgSrc, setZoomedImgSrc] = useState<string | null>(null);
  const [activeHlColor, setActiveHlColor] = useState<DocumentHighlightColor>('yellow');
  const [highlightMode, setHighlightMode] = useState(false);
  const [showHighlightsTray, setShowHighlightsTray] = useState(false);

  const paperRef = useRef<HTMLDivElement | null>(null);
  const editorRef = useRef<HTMLTextAreaElement | null>(null);

  const docHighlights = useMemo(
    () => highlights.filter((h) => h.targetKind === 'doc_text'),
    [highlights]
  );

  const wordStats = useMemo(() => {
    const clean = (editMode ? draftText : plainText || '').trim();
    const words = clean ? clean.split(/\s+/).length : 0;
    const readMins = Math.max(1, Math.ceil(words / 200));
    return { words, readMins };
  }, [editMode, draftText, plainText]);

  const liveEditedPreview = useMemo(() => {
    if (!editMode) return null;
    return renderMarkdownToSanitizedHtml(draftText);
  }, [editMode, draftText]);

  const baseHtml = useMemo(
    () =>
      (editMode && liveEditedPreview ? liveEditedPreview.html : docHtml) ||
      `<p>${escapeHtmlAttr(plainText || resource.summaryNotes || resource.title).replace(/\n/g, '<br/>')}</p>`,
    [editMode, liveEditedPreview, docHtml, plainText, resource.summaryNotes, resource.title]
  );

  const effectiveHeadings = editMode && liveEditedPreview ? liveEditedPreview.headings : docHeadings;

  const renderedHtml = useMemo(() => {
    const withSavedHl = editMode ? baseHtml : applySavedDocTextHighlights(baseHtml, docHighlights);
    return highlightDocHtml(withSavedHl, findQuery);
  }, [baseHtml, docHighlights, editMode, findQuery]);

  const paginatedPages = useMemo(
    () => (layoutMode === 'pages' ? splitHtmlIntoPages(renderedHtml) : [renderedHtml]),
    [layoutMode, renderedHtml]
  );

  const highlightedCount = useMemo(() => {
    const q = findQuery.trim().toLowerCase();
    const haystack = (editMode ? draftText : plainText).toLowerCase();
    if (!q || !haystack) return 0;
    let count = 0;
    let idx = 0;
    while ((idx = haystack.indexOf(q, idx)) !== -1) {
      count += 1;
      idx += q.length;
    }
    return count;
  }, [findQuery, plainText, draftText, editMode]);

  const captureSelectedText = (overrideColor?: DocumentHighlightColor) => {
    if (editMode || !onAddHighlight) return false;
    const sel = window.getSelection();
    if (!sel || sel.isCollapsed) return false;
    const container = paperRef.current;
    if (!container || !sel.anchorNode || !container.contains(sel.anchorNode)) return false;
    const snippet = sel.toString().replace(/\s+/g, ' ').trim();
    if (snippet.length < 2) return false;
    void onAddHighlight({
      targetKind: 'doc_text',
      color: overrideColor || activeHlColor,
      targetKey: `text:${Date.now().toString(36)}`,
      snippet: snippet.slice(0, 400),
    });
    sel.removeAllRanges();
    return true;
  };

  const stepHit = (delta: number) => {
    const container = paperRef.current;
    if (!container) return;
    const marks = Array.from(container.querySelectorAll<HTMLElement>('mark[data-find-hit]'));
    if (marks.length === 0) return;
    const nextIdx = (activeHit + delta + marks.length) % marks.length;
    setActiveHit(nextIdx);
    marks.forEach((m, i) => {
      m.classList.toggle('ring-2', i === nextIdx);
      m.classList.toggle('ring-blue-600', i === nextIdx);
    });
    marks[nextIdx]?.scrollIntoView({ behavior: 'smooth', block: 'center' });
  };

  const proseSizeCls =
    fontScale === 'compact'
      ? 'text-[13px] leading-6'
      : fontScale === 'large'
      ? 'text-[16px] leading-8'
      : 'text-[14.5px] leading-7';

  const docProseClass = `max-w-none [overflow-wrap:break-word] [&_h1]:mt-5 [&_h1]:font-display [&_h1]:text-xl [&_h1]:font-bold [&_h2]:mt-5 [&_h2]:font-display [&_h2]:text-base [&_h2]:font-bold [&_h3]:mt-4 [&_h3]:text-sm [&_h3]:font-bold [&_p]:my-2.5 [&_ul]:my-2 [&_ul]:list-disc [&_ul]:pl-5 [&_ol]:my-2 [&_ol]:list-decimal [&_ol]:pl-5 [&_li]:my-1 [&_img]:my-4 [&_img]:max-w-full [&_img]:h-auto [&_img]:cursor-zoom-in [&_img]:rounded-xl [&_img]:border [&_img]:border-slate-200/80 [&_img]:shadow-xs [&_video]:my-4 [&_video]:w-full [&_video]:max-h-[420px] [&_video]:rounded-xl [&_video]:bg-black [&_table]:my-4 [&_table]:w-full [&_table]:border-collapse [&_table]:overflow-hidden [&_table]:rounded-lg [&_th]:border [&_th]:border-slate-200 dark:[&_th]:border-slate-700 [&_th]:bg-slate-100/90 dark:[&_th]:bg-slate-800 [&_th]:px-3 [&_th]:py-2 [&_th]:text-left [&_th]:text-xs [&_th]:font-bold [&_td]:border [&_td]:border-slate-200 dark:[&_td]:border-slate-700 [&_td]:px-3 [&_td]:py-2 [&_td]:text-xs [&_tr:nth-child(even)_td]:bg-slate-50/50 dark:[&_tr:nth-child(even)_td]:bg-slate-800/30 [&_blockquote]:my-4 [&_blockquote]:rounded-xl [&_blockquote]:border [&_blockquote]:border-blue-200 dark:[&_blockquote]:border-blue-900/60 [&_blockquote]:bg-blue-50/60 dark:[&_blockquote]:bg-blue-950/30 [&_blockquote]:px-4 [&_blockquote]:py-3 [&_blockquote]:text-slate-700 dark:[&_blockquote]:text-slate-200 [&_code]:rounded [&_code]:bg-slate-100 dark:[&_code]:bg-slate-800 [&_code]:px-1.5 [&_code]:py-0.5 [&_code]:font-mono [&_code]:text-[0.9em] ${proseSizeCls}`;

  const scrollToHeading = (headingId: string) => {
    const container = paperRef.current;
    if (!container) return;
    const target = container.querySelector<HTMLElement>(`#${CSS.escape(headingId)}`);
    target?.scrollIntoView({ behavior: 'smooth', block: 'start' });
  };

  const insertSnippet = (snippet: string) => {
    const ta = editorRef.current;
    if (!ta) {
      setDraftText((prev) => `${prev}\n${snippet}`);
      return;
    }
    const start = ta.selectionStart ?? draftText.length;
    const end = ta.selectionEnd ?? draftText.length;
    const next = draftText.slice(0, start) + snippet + draftText.slice(end);
    setDraftText(next);
    window.setTimeout(() => {
      ta.focus();
      ta.setSelectionRange(start + snippet.length, start + snippet.length);
    }, 0);
  };

  const handleSave = async () => {
    if (!onSaveDocEdit) return;
    setSavingDoc(true);
    try {
      const rendered = renderMarkdownToSanitizedHtml(draftText);
      await onSaveDocEdit(draftText, rendered.html, rendered.headings);
      setEditMode(false);
    } finally {
      setSavingDoc(false);
    }
  };

  const parsedBodyCss = useMemo(() => parseSafeBodyStyle(bodyStyle), [bodyStyle]);

  const hasCustomBg = Boolean(
    (backgroundColor &&
      backgroundColor.trim().toUpperCase() !== '#FFFFFF' &&
      backgroundColor.trim().toUpperCase() !== '#FFF') ||
      parsedBodyCss.background ||
      parsedBodyCss.backgroundColor ||
      parsedBodyCss.backgroundImage
  );
  const darkCustomBg = isDarkHexColor(backgroundColor);

  const articleInlineStyle: React.CSSProperties | undefined = useMemo(() => {
    if (!hasCustomBg && Object.keys(parsedBodyCss).length === 0) return undefined;
    const styleObj: React.CSSProperties = { ...parsedBodyCss };
    if (backgroundColor && backgroundColor.trim().toUpperCase() !== '#FFFFFF' && backgroundColor.trim().toUpperCase() !== '#FFF') {
      styleObj.backgroundColor = styleObj.backgroundColor || backgroundColor;
      if (!styleObj.color) {
        styleObj.color = darkCustomBg ? '#F8FAFC' : '#0F172A';
      }
    }
    return styleObj;
  }, [hasCustomBg, parsedBodyCss, backgroundColor, darkCustomBg]);

  return (
    <div className="flex h-full flex-col bg-slate-100 dark:bg-slate-950">
      {/* Document Toolbar */}
      <div className="flex flex-wrap items-center justify-between gap-2 border-b border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 px-4 py-2 text-xs">
        <div className="flex flex-wrap items-center gap-2">
          {effectiveHeadings.length > 0 && (
            <button
              type="button"
              onClick={() => setShowOutline((v) => !v)}
              className={`inline-flex items-center gap-1.5 whitespace-nowrap shrink-0 rounded-md border px-2.5 py-1 text-[11px] font-semibold transition ${
                showOutline
                  ? 'border-blue-600 bg-blue-50 dark:bg-blue-950/60 text-blue-700 dark:text-blue-300'
                  : 'border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-800 text-slate-700 dark:text-slate-200 hover:bg-slate-100 dark:hover:bg-slate-700'
              }`}
            >
              <ListTree className="h-3.5 w-3.5" />
              <span>Outline ({effectiveHeadings.length})</span>
            </button>
          )}

          <div className="inline-flex items-center rounded-md border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-800 p-0.5">
            <button
              type="button"
              onClick={() => setLayoutMode('pages')}
              className={`inline-flex items-center gap-1 whitespace-nowrap rounded px-2 py-0.5 text-[11px] font-semibold transition ${
                layoutMode === 'pages'
                  ? 'bg-white dark:bg-slate-900 text-blue-700 dark:text-blue-300 shadow-xs'
                  : 'text-slate-600 dark:text-slate-300'
              }`}
            >
              <Columns2 className="h-3 w-3" />
              <span>Pages ({paginatedPages.length})</span>
            </button>
            <button
              type="button"
              onClick={() => setLayoutMode('continuous')}
              className={`inline-flex items-center gap-1 whitespace-nowrap rounded px-2 py-0.5 text-[11px] font-semibold transition ${
                layoutMode === 'continuous'
                  ? 'bg-white dark:bg-slate-900 text-blue-700 dark:text-blue-300 shadow-xs'
                  : 'text-slate-600 dark:text-slate-300'
              }`}
            >
              <ScrollText className="h-3 w-3" />
              <span>Continuous</span>
            </button>
          </div>

          <div className="inline-flex items-center rounded-md border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-800 p-0.5">
            {(['compact', 'comfort', 'large'] as const).map((sz) => (
              <button
                key={sz}
                type="button"
                onClick={() => setFontScale(sz)}
                className={`whitespace-nowrap shrink-0 rounded px-2 py-0.5 text-[11px] font-medium capitalize transition ${
                  fontScale === sz
                    ? 'bg-white dark:bg-slate-900 font-semibold text-slate-900 dark:text-slate-100 shadow-xs'
                    : 'text-slate-600 dark:text-slate-300 hover:text-slate-900 dark:hover:text-white'
                }`}
              >
                {sz}
              </button>
            ))}
          </div>

          {onAddHighlight && !editMode && (
            <div className="flex flex-wrap items-center gap-1.5">
              <HighlightPaletteBar
                activeColor={activeHlColor}
                onSelectColor={(c) => {
                  setActiveHlColor(c);
                  captureSelectedText(c);
                }}
                highlightMode={highlightMode}
                onToggleMode={() => setHighlightMode((v) => !v)}
                highlightCount={docHighlights.length}
                onClearAll={onClearHighlights ? () => void onClearHighlights() : undefined}
                modeLabel="Highlight"
              />
              <button
                type="button"
                onClick={() => captureSelectedText()}
                title="Highlight currently selected text"
                className="inline-flex items-center gap-1 whitespace-nowrap rounded-md border border-slate-200 bg-white px-2 py-1 text-[11px] font-semibold text-slate-700 hover:bg-slate-50 dark:border-slate-700 dark:bg-slate-900 dark:text-slate-200 dark:hover:bg-slate-800"
              >
                <Highlighter className="h-3 w-3 text-amber-500" />
                <span>Mark Selection</span>
              </button>
              {docHighlights.length > 0 && (
                <button
                  type="button"
                  onClick={() => setShowHighlightsTray((v) => !v)}
                  className={`inline-flex items-center gap-1 whitespace-nowrap rounded-md border px-2 py-1 text-[11px] font-semibold transition ${
                    showHighlightsTray
                      ? 'border-amber-500 bg-amber-50 text-amber-900 dark:bg-amber-950/60 dark:text-amber-200'
                      : 'border-slate-200 bg-white text-slate-700 hover:bg-slate-50 dark:border-slate-700 dark:bg-slate-900 dark:text-slate-200'
                  }`}
                >
                  <span>Saved ({docHighlights.length})</span>
                </button>
              )}
            </div>
          )}

          <span className="whitespace-nowrap font-mono text-[11px] text-slate-500 dark:text-slate-400 tabular-nums">
            {wordStats.words.toLocaleString()} words · ~{wordStats.readMins} min read
          </span>
        </div>

        <div className="flex flex-wrap items-center gap-1.5">
          {canEditDoc && onSaveDocEdit && (
            <>
              <button
                type="button"
                onClick={() => {
                  if (!editMode) setDraftText(plainText || resource.summaryNotes || '');
                  setEditMode((v) => !v);
                }}
                className={`inline-flex items-center gap-1 whitespace-nowrap shrink-0 rounded-md border px-2.5 py-1 text-[11px] font-semibold transition ${
                  editMode
                    ? 'border-amber-600 bg-amber-50 dark:bg-amber-950/60 text-amber-800 dark:text-amber-300'
                    : 'border-blue-600 bg-blue-600 text-white hover:bg-blue-700'
                }`}
              >
                <Edit3 className="h-3 w-3" />
                <span>{editMode ? 'Preview Only' : 'Edit Doc'}</span>
              </button>
              {editMode && (
                <button
                  type="button"
                  disabled={savingDoc}
                  onClick={() => void handleSave()}
                  className="inline-flex items-center gap-1 whitespace-nowrap shrink-0 rounded-md bg-emerald-600 px-2.5 py-1 text-[11px] font-semibold text-white hover:bg-emerald-700 disabled:opacity-50"
                >
                  <Save className="h-3 w-3" />
                  <span>{savingDoc ? 'Saving...' : 'Save Changes'}</span>
                </button>
              )}
            </>
          )}

          <div className="relative flex items-center">
            <Search className="pointer-events-none absolute left-2 h-3 w-3 text-slate-400" />
            <input
              value={findQuery}
              onChange={(e) => {
                setFindQuery(e.target.value);
                setActiveHit(0);
              }}
              onKeyDown={(e) => {
                if (e.key === 'Enter' && findQuery.trim()) {
                  e.preventDefault();
                  stepHit(e.shiftKey ? -1 : 1);
                }
              }}
              placeholder="Search document..."
              className="h-7 w-36 sm:w-40 rounded-md border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-950 pl-6 pr-6 text-[11px] text-slate-800 dark:text-slate-100 outline-none focus:border-blue-600 focus:bg-white dark:focus:bg-slate-900"
            />
            {findQuery && (
              <button
                type="button"
                aria-label="Clear document search"
                onClick={() => setFindQuery('')}
                className="absolute right-1.5 text-slate-400 hover:text-slate-700 dark:hover:text-slate-200"
              >
                <X className="h-3 w-3" />
              </button>
            )}
          </div>
          {findQuery.trim() && (
            <div className="flex items-center gap-1">
              <span className="whitespace-nowrap font-mono text-[10px] text-blue-700 dark:text-blue-400 tabular-nums">
                {highlightedCount} hit{highlightedCount === 1 ? '' : 's'}
              </span>
              {highlightedCount > 0 && (
                <>
                  <button
                    type="button"
                    aria-label="Previous match"
                    onClick={() => stepHit(-1)}
                    className="inline-flex h-6 w-6 items-center justify-center rounded border border-slate-200 bg-white text-slate-700 hover:bg-slate-50 dark:border-slate-700 dark:bg-slate-800 dark:text-slate-200"
                  >
                    <ChevronUp className="h-3 w-3" />
                  </button>
                  <button
                    type="button"
                    aria-label="Next match"
                    onClick={() => stepHit(1)}
                    className="inline-flex h-6 w-6 items-center justify-center rounded border border-slate-200 bg-white text-slate-700 hover:bg-slate-50 dark:border-slate-700 dark:bg-slate-800 dark:text-slate-200"
                  >
                    <ChevronDown className="h-3 w-3" />
                  </button>
                </>
              )}
            </div>
          )}

          {(onOpenOriginalEmbed || (googleEmbedUrl && onOpenGoogleEmbed)) && (originalEmbedAvailable || Boolean(googleEmbedUrl)) && (
            <button
              type="button"
              onClick={onOpenOriginalEmbed || onOpenGoogleEmbed}
              className="inline-flex items-center gap-1 whitespace-nowrap shrink-0 rounded-md border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900 px-2.5 py-1 text-[11px] font-semibold text-blue-600 dark:text-blue-400 hover:bg-slate-50 dark:hover:bg-slate-800"
            >
              <ExternalLink className="h-3 w-3" />
              <span>Original App Embed</span>
            </button>
          )}

          <button
            type="button"
            onClick={() => window.print()}
            className="inline-flex items-center gap-1 whitespace-nowrap shrink-0 rounded-md border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900 px-2.5 py-1 text-[11px] font-semibold text-slate-700 dark:text-slate-200 hover:bg-slate-50 dark:hover:bg-slate-800"
          >
            <Printer className="h-3 w-3" />
            <span>Print / PDF</span>
          </button>
          <button
            type="button"
            onClick={() => onCopyText(editMode ? draftText : plainText)}
            className="inline-flex items-center gap-1 whitespace-nowrap shrink-0 rounded-md border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900 px-2.5 py-1 text-[11px] font-semibold text-slate-700 dark:text-slate-200 hover:bg-slate-50 dark:hover:bg-slate-800"
          >
            <ClipboardCopy className="h-3 w-3" />
            <span>Copy</span>
          </button>
        </div>
      </div>

      {highlightMode && !editMode && (
        <div className="flex flex-wrap items-center justify-between gap-2 border-b border-amber-200 bg-amber-50/90 px-4 py-1.5 text-[11px] text-amber-950 dark:border-amber-900/50 dark:bg-amber-950/30 dark:text-amber-200">
          <span>
            Highlight Mode active: drag across any sentence to save a highlight, or click a highlighted passage to remove it.
          </span>
          <button
            type="button"
            onClick={() => setHighlightMode(false)}
            className="rounded px-2 py-0.5 font-semibold hover:bg-amber-200/70 dark:hover:bg-amber-900/50"
          >
            Done
          </button>
        </div>
      )}

      {/* Collapsible Outline + Split/Paginated Surface + Optional Highlights Tray */}
      <div className="flex min-h-0 flex-1 overflow-hidden">
        {showOutline && effectiveHeadings.length > 0 && (
          <aside className="hidden w-56 shrink-0 overflow-y-auto border-r border-slate-200 dark:border-slate-800 bg-white/95 dark:bg-slate-900/95 p-3 md:block">
            <div className="mb-2 flex items-center justify-between text-[11px] font-bold uppercase tracking-wider text-slate-500 dark:text-slate-400">
              <span className="flex items-center gap-1.5">
                <BookOpen className="h-3.5 w-3.5 text-blue-600 dark:text-blue-400" />
                <span>Table of Contents</span>
              </span>
            </div>
            <nav className="space-y-1">
              {effectiveHeadings.map((h) => (
                <button
                  key={h.id}
                  type="button"
                  onClick={() => scrollToHeading(h.id)}
                  style={{ paddingLeft: `${Math.min(3, Math.max(0, h.level - 1)) * 10 + 8}px` }}
                  className="block w-full truncate rounded-md py-1 pr-2 text-left text-xs text-slate-700 dark:text-slate-300 hover:bg-blue-50 dark:hover:bg-blue-950/60 hover:text-blue-700 dark:hover:text-blue-300"
                  title={h.text}
                >
                  {h.text}
                </button>
              ))}
            </nav>
          </aside>
        )}

        {editMode && (
          <div className="flex w-full md:w-[46%] shrink-0 flex-col border-r border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900">
            <div className="flex flex-wrap items-center gap-1 border-b border-slate-200 dark:border-slate-800 bg-slate-50 dark:bg-slate-800/70 px-3 py-1.5 text-[11px]">
              <button
                type="button"
                onClick={() => insertSnippet('\n# Heading 1\n')}
                className="rounded px-2 py-0.5 font-bold text-slate-700 hover:bg-slate-200 dark:text-slate-200 dark:hover:bg-slate-700"
              >
                H1
              </button>
              <button
                type="button"
                onClick={() => insertSnippet('\n## Section Title\n')}
                className="rounded px-2 py-0.5 font-bold text-slate-700 hover:bg-slate-200 dark:text-slate-200 dark:hover:bg-slate-700"
              >
                H2
              </button>
              <button
                type="button"
                onClick={() => insertSnippet('**important text**')}
                className="rounded px-2 py-0.5 font-bold text-slate-700 hover:bg-slate-200 dark:text-slate-200 dark:hover:bg-slate-700"
              >
                Bold
              </button>
              <button
                type="button"
                onClick={() => insertSnippet('\n- Bullet point\n')}
                className="rounded px-2 py-0.5 text-slate-700 hover:bg-slate-200 dark:text-slate-200 dark:hover:bg-slate-700"
              >
                Bullets
              </button>
              <button
                type="button"
                onClick={() => insertSnippet('\n> Key Note: Write a highlighted callout here.\n')}
                className="rounded px-2 py-0.5 text-slate-700 hover:bg-slate-200 dark:text-slate-200 dark:hover:bg-slate-700"
              >
                Callout
              </button>
              <button
                type="button"
                onClick={() => insertSnippet('\n| Column A | Column B |\n| --- | --- |\n| Value 1 | Value 2 |\n')}
                className="rounded px-2 py-0.5 text-slate-700 hover:bg-slate-200 dark:text-slate-200 dark:hover:bg-slate-700"
              >
                Table
              </button>
            </div>
            <textarea
              ref={editorRef}
              value={draftText}
              onChange={(e) => setDraftText(e.target.value)}
              spellCheck
              placeholder="Edit document Markdown or rich sections..."
              className="flex-1 resize-none bg-white p-4 font-mono text-xs leading-relaxed text-slate-900 outline-none dark:bg-slate-950 dark:text-slate-100"
            />
          </div>
        )}

        <div
          ref={paperRef}
          onMouseUp={() => {
            if (highlightMode && !editMode) {
              captureSelectedText();
            }
          }}
          onErrorCapture={(e) => {
            const target = e.target as HTMLElement | null;
            if (target?.tagName === 'IMG') {
              const img = target as HTMLImageElement;
              if (img.dataset.fallbackHandled === '1') return;
              img.dataset.fallbackHandled = '1';
              img.style.display = 'none';
              const placeholder = document.createElement('div');
              placeholder.className =
                'my-3 rounded-xl border border-slate-200 bg-slate-50 px-3 py-2 text-xs text-slate-500 dark:border-slate-700 dark:bg-slate-800/70 dark:text-slate-300';
              placeholder.textContent = img.alt
                ? `Embedded image could not load (${img.alt})`
                : 'Embedded image could not be displayed inline.';
              img.insertAdjacentElement('afterend', placeholder);
            }
          }}
          onClick={(e) => {
            const target = e.target as HTMLElement | null;
            const hlEl = target?.closest<HTMLElement>('mark[data-doc-hl-id]');
            if (hlEl && highlightMode && onRemoveHighlight) {
              const hlId = hlEl.dataset.docHlId;
              if (hlId) {
                void onRemoveHighlight(hlId);
                return;
              }
            }
            if (target?.tagName === 'IMG') {
              const src = (target as HTMLImageElement).src;
              if (src) setZoomedImgSrc(src);
            }
          }}
          className="flex-1 space-y-6 overflow-y-auto p-4 sm:p-8"
        >
          {paginatedPages.map((pageHtml, pageIdx) => (
            <article
              key={pageIdx}
              style={articleInlineStyle}
              className={`mx-auto max-w-[780px] rounded-xl border border-slate-200 dark:border-slate-800 p-7 sm:p-10 shadow-xs ${
                layoutMode === 'pages' ? 'min-h-[680px] flex flex-col justify-between' : ''
              } ${hasCustomBg ? '' : 'bg-white dark:bg-slate-900'}`}
            >
              <div>
                <div
                  className={`mb-5 flex flex-wrap items-center justify-between gap-2 border-b pb-3 ${
                    darkCustomBg
                      ? 'border-white/20 text-slate-200'
                      : 'border-slate-200 dark:border-slate-800'
                  }`}
                >
                  <span className="inline-flex items-center gap-1.5 rounded-md bg-blue-50 dark:bg-blue-950/60 px-2 py-0.5 text-[11px] font-semibold text-blue-700 dark:text-blue-300 border border-blue-200 dark:border-blue-800">
                    <FileText className="h-3.5 w-3.5" />
                    <span>{layoutMode === 'pages' ? `${resource.title} · Page ${pageIdx + 1}` : 'Document Reader'}</span>
                  </span>
                  <span
                    className={`text-[11px] ${
                      darkCustomBg ? 'text-slate-300' : 'text-slate-500 dark:text-slate-400'
                    }`}
                  >
                    {resource.className || 'Campus Resource'} · {resource.ownerName}
                  </span>
                </div>

                <div
                  className={`${
                    darkCustomBg
                      ? 'text-slate-100 [&_h1]:text-white [&_h2]:text-white [&_h3]:text-slate-100'
                      : hasCustomBg
                      ? 'text-slate-900 [&_h1]:text-slate-950 [&_h2]:text-slate-900 [&_h3]:text-slate-900'
                      : 'text-slate-800 dark:text-slate-200 [&_h1]:text-slate-900 dark:[&_h1]:text-slate-100 [&_h2]:text-slate-900 dark:[&_h2]:text-slate-100 dark:[&_h3]:text-slate-100'
                  } ${docProseClass}`}
                  dangerouslySetInnerHTML={{ __html: sanitizeRenderedHtml(pageHtml) }}
                />

                {pageIdx === paginatedPages.length - 1 && embeddedVideos.length > 0 && (
                  <div className="mt-6 space-y-4 border-t border-slate-200/70 dark:border-slate-800 pt-5">
                    <div className="flex items-center gap-1.5 text-xs font-bold uppercase tracking-wider text-purple-700 dark:text-purple-300">
                      <Film className="h-3.5 w-3.5" />
                      <span>Embedded Document Videos ({embeddedVideos.length})</span>
                    </div>
                    <div className="grid gap-4">
                      {embeddedVideos.map((vid, vIdx) => (
                        <div
                          key={`${vid.name}_${vIdx}`}
                          className="overflow-hidden rounded-xl border border-slate-200 dark:border-slate-700 bg-slate-950"
                        >
                          <VideoStudioPlayer
                            compact
                            title={vid.name}
                            videoUrl={vid.src}
                          />
                        </div>
                      ))}
                    </div>
                  </div>
                )}
              </div>

              {layoutMode === 'pages' && (
                <div className="mt-8 flex items-center justify-between border-t border-slate-100 dark:border-slate-800 pt-3 text-[11px] text-slate-400">
                  <span>EduPulse Docs &amp; DOCX Studio</span>
                  <span className="font-mono tabular-nums">Page {pageIdx + 1} of {paginatedPages.length}</span>
                </div>
              )}
            </article>
          ))}
        </div>

        {showHighlightsTray && docHighlights.length > 0 && (
          <aside className="hidden w-64 shrink-0 overflow-y-auto border-l border-slate-200 bg-white p-3 text-xs lg:block dark:border-slate-800 dark:bg-slate-900">
            <div className="mb-2.5 flex items-center justify-between border-b border-slate-100 pb-2 dark:border-slate-800">
              <span className="font-display text-xs font-bold text-slate-900 dark:text-slate-100">
                Saved Highlights ({docHighlights.length})
              </span>
              <button
                type="button"
                onClick={() => setShowHighlightsTray(false)}
                className="text-slate-400 hover:text-slate-700 dark:hover:text-slate-200"
              >
                <X className="h-3.5 w-3.5" />
              </button>
            </div>
            <div className="space-y-2">
              {docHighlights.map((hl) => {
                const st = getHighlightStyle(hl.color);
                return (
                  <div
                    key={hl.id}
                    className="rounded-lg border border-slate-200 bg-slate-50/80 p-2 dark:border-slate-800 dark:bg-slate-950"
                  >
                    <div className="mb-1 flex items-center justify-between gap-2">
                      <span className="inline-flex items-center gap-1 text-[10px] font-semibold text-slate-500 dark:text-slate-400">
                        <span
                          className="h-2.5 w-2.5 rounded-full"
                          style={{ backgroundColor: st.swatchHex }}
                        />
                        <span>{st.label}</span>
                      </span>
                      {onRemoveHighlight && (
                        <button
                          type="button"
                          onClick={() => void onRemoveHighlight(hl.id)}
                          aria-label="Remove highlight"
                          className="rounded p-0.5 text-slate-400 hover:bg-rose-50 hover:text-rose-600 dark:hover:bg-rose-950/60"
                        >
                          <Trash2 className="h-3 w-3" />
                        </button>
                      )}
                    </div>
                    <p className="line-clamp-3 text-[11px] leading-snug text-slate-700 dark:text-slate-200">
                      &ldquo;{hl.snippet}&rdquo;
                    </p>
                  </div>
                );
              })}
            </div>
          </aside>
        )}
      </div>

      {zoomedImgSrc && (
        <div
          className="fixed inset-0 z-50 flex items-center justify-center bg-slate-950/80 p-4 backdrop-blur-xs"
          onClick={() => setZoomedImgSrc(null)}
        >
          <div
            className="relative max-h-[90vh] max-w-4xl overflow-hidden rounded-2xl border border-slate-700 bg-slate-900 p-3 shadow-2xl"
            onClick={(e) => e.stopPropagation()}
          >
            <button
              type="button"
              onClick={() => setZoomedImgSrc(null)}
              className="mb-2 ml-auto flex h-7 w-7 items-center justify-center rounded-lg bg-slate-800 text-slate-200 hover:bg-slate-700"
            >
              <X className="h-4 w-4" />
            </button>
            <img
              src={zoomedImgSrc}
              alt="Document media zoom"
              referrerPolicy="no-referrer"
              className="max-h-[78vh] w-auto max-w-full rounded-xl bg-white object-contain"
            />
          </div>
        </div>
      )}
    </div>
  );
};
