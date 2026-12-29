import React, { useEffect, useMemo, useRef, useState } from 'react';
import type { PDFDocumentProxy } from 'pdfjs-dist';
import {
  Bot,
  Columns2,
  Download,
  ExternalLink,
  HardDrive,
  Maximize,
  Maximize2,
  Minimize,
  Minimize2,
  PanelRightClose,
  PanelRightOpen,
  RefreshCw,
  RotateCw,
  Send,
  Sparkles,
  X,
} from 'lucide-react';
import {
  AiTransportErrorCode,
  callServerAI,
  callServerAIStream,
  connectWorkspaceScopes,
  getAiErrorInfo,
} from '../../lib/firebase';
import { FormattedAiResponse } from '../FormattedAiResponse';
import { cleanAiPlainText } from '../../lib/aiFormat';
import { optimizeScanImageDataUrl } from '../../lib/imageOptimizer';
import { captureVideoFrameDataUrl, isVideoLikeUrl } from '../../lib/videoStudio';
import {
  DocHeadingItem,
  computeSha256Hex,
  dataUrlToArrayBuffer,
  decodeSafeTextBuffer,
  detectBinaryFileKind,
  exportWorkbookToXlsxArrayBuffer,
  extractHtmlHeadings,
  extractPdfTextPreview,
  extractReadableTextFromOle2Doc,
  extractZipEntryBlob,
  getBlobFromVault,
  inspectZipArrayBuffer,
  loadPdfDocumentFromSource,
  parseDocxArrayBuffer,
  parseHopeDriveSlideDeck,
  parsePptxArrayBuffer,
  parseWorkbookArrayBuffer,
  ParsedFormDefinition,
  ParsedPptxMediaItem,
  ParsedPptxSlide,
  ParsedWorkbookSheet,
  ParsedZipEntry,
  renderMarkdownToSanitizedHtml,
  renderPlainTextToDocHtml,
  sanitizeRenderedHtmlRich,
  saveBlobToVault,
  serializeHopeDriveSlideDeck,
  tryParseFormDefinition,
} from '../../lib/hopeDriveVault';
import {
  convertFileToGoogleDoc,
  convertWorkbookToGoogleSheet,
  createGooglePresentation,
  readGoogleDocRichHtml,
  readGoogleDriveFileBuffer,
  readGoogleFormFull,
  readGooglePresentation,
  readGoogleSpreadsheetValues,
  uploadBinaryToGoogleDrive,
} from '../../lib/workspace';
import { updateRecord } from '../../lib/firestoreService';
import { formatBytesLabel } from '../../lib/fileUpload';
import { isPersonalDomain } from '../../lib/policyEngine';
import {
  clearDocumentHighlightsForResource,
  removeDocumentHighlight,
  saveDocumentHighlight,
  subscribeDocumentHighlights,
} from '../../lib/documentHighlights';
import {
  DocumentHighlightColor,
  DocumentHighlightRecord,
  DocumentHighlightTargetKind,
  DriveResource,
  UserProfile,
} from '../../types/academic';
import { FlatArtPreviewLoader, MemphisIllustration } from '../MemphisIllustration';
import { FillableFormPreviewer } from './hopeDrivePreviewers/FillableFormPreviewer';
import { HtmlSandboxPreviewer } from './hopeDrivePreviewers/HtmlSandboxPreviewer';
import {
  ArchivePreviewer,
  ImagePreviewer,
  OriginalAppEmbedPreviewer,
  SlideDeckPreviewer,
  VideoPreviewer,
  WelcomePreviewer,
} from './hopeDrivePreviewers/MediaAndWelcomePreviewer';
import { PdfCanvasPreviewer } from './hopeDrivePreviewers/PdfCanvasPreviewer';
import { SpreadsheetPreviewer } from './hopeDrivePreviewers/SpreadsheetPreviewer';
import { TextCodePreviewer } from './hopeDrivePreviewers/TextCodePreviewer';
import { EmbeddedDocVideo, WordDocPreviewer } from './hopeDrivePreviewers/WordDocPreviewer';

type StudioKind =
  | 'pdf'
  | 'workbook'
  | 'document'
  | 'form'
  | 'html'
  | 'code'
  | 'slide'
  | 'archive'
  | 'image'
  | 'video'
  | 'welcome';

export interface HopeDriveStudioViewerProps {
  resource: DriveResource;
  initialMode?: 'preview' | 'edit';
  /** 'modal' = Normal full-screen reader; 'inline-split' = Embedded Split-Screen beside resource list */
  presentation?: 'modal' | 'inline-split';
  onTogglePresentation?: () => void;
  user: UserProfile;
  isStaff: boolean;
  canEditInCatalog: boolean;
  aiConsentEnabled: boolean;
  onClose: () => void;
  onDownload: (res: DriveResource) => Promise<void>;
  onSaveToGoogleDrive: () => void;
  exportingToGDrive: boolean;
  onShareToChat?: (res: DriveResource) => void;
  onSaveTextEdit: (
    resource: DriveResource,
    newText: string
  ) => Promise<{ localBlobKey: string; contentHash: string; sizeBytes: number; sizeLabel: string }>;
  onExtractZipEntry: (buffer: ArrayBuffer, entryPath: string) => Promise<void>;
  notify: (msg: string, type?: 'success' | 'error' | 'info') => void;
}

function extractGoogleId(
  url?: string,
  driveFileId?: string
): { kind: 'doc' | 'slide' | 'sheet' | 'form' | 'drive' | null; id: string } {
  const cleanUrl = url || '';
  const formMatch = cleanUrl.match(/docs\.google\.com\/forms\/d\/([a-zA-Z0-9_-]+)/i);
  if (formMatch?.[1]) return { kind: 'form', id: formMatch[1] };
  const slideMatch = cleanUrl.match(/docs\.google\.com\/presentation\/d\/([a-zA-Z0-9_-]+)/i);
  if (slideMatch?.[1]) return { kind: 'slide', id: slideMatch[1] };
  const sheetMatch = cleanUrl.match(/docs\.google\.com\/spreadsheets\/d\/([a-zA-Z0-9_-]+)/i);
  if (sheetMatch?.[1]) return { kind: 'sheet', id: sheetMatch[1] };
  const docMatch = cleanUrl.match(/docs\.google\.com\/document\/d\/([a-zA-Z0-9_-]+)/i);
  if (docMatch?.[1]) return { kind: 'doc', id: docMatch[1] };
  if (driveFileId) return { kind: 'drive', id: driveFileId };
  const driveMatch = cleanUrl.match(/drive\.google\.com\/file\/d\/([a-zA-Z0-9_-]+)/i);
  if (driveMatch?.[1]) return { kind: 'drive', id: driveMatch[1] };
  return { kind: null, id: '' };
}

function buildGoogleEmbedUrl(kind: 'doc' | 'slide' | 'sheet' | 'form' | 'drive' | null, id: string): string {
  if (!kind || !id) return '';
  const safeId = encodeURIComponent(id);
  if (kind === 'doc') return `https://docs.google.com/document/d/${safeId}/edit?embedded=true`;
  if (kind === 'slide') return `https://docs.google.com/presentation/d/${safeId}/preview`;
  if (kind === 'sheet') return `https://docs.google.com/spreadsheets/d/${safeId}/edit?embedded=true`;
  if (kind === 'form') return `https://docs.google.com/forms/d/${safeId}/viewform?embedded=true`;
  return `https://drive.google.com/file/d/${safeId}/preview`;
}

function escapeHtmlAttr(str: string): string {
  return String(str || '')
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;');
}

function buildColLetterLabel(idx: number): string {
  let n = idx;
  let res = '';
  while (n >= 0) {
    res = String.fromCharCode((n % 26) + 65) + res;
    n = Math.floor(n / 26) - 1;
  }
  return res;
}

function buildSpreadsheetOriginalEmbedSrcDoc(
  title: string,
  parsedSheets: ParsedWorkbookSheet[]
): string {
  const safeSheets = (parsedSheets.length > 0
    ? parsedSheets
    : [{ sheetName: 'Sheet1', headers: ['Column A'], rows: [] }]
  ).slice(0, 6);

  const tabRadios = safeSheets
    .map(
      (_, i) =>
        `<input class="tab-radio" type="radio" name="sheetTab" id="tab_${i}"${i === 0 ? ' checked' : ''} />`
    )
    .join('');

  const tabLabels = safeSheets
    .map(
      (s, i) =>
        `<label class="tab-btn" for="tab_${i}">${escapeHtmlAttr(s.sheetName || `Sheet ${i + 1}`)}</label>`
    )
    .join('');

  const tabPanels = safeSheets
    .map((s, i) => {
      const colCount = Math.max(
        s.headers.length,
        ...s.rows.slice(0, 200).map((r) => r.length),
        1
      );
      const colLetters = Array.from({ length: colCount }, (_, c) => `<th>${buildColLetterLabel(c)}</th>`).join('');
      const headerCells = Array.from({ length: colCount }, (_, c) => {
        const val = s.headers[c] ?? '';
        return `<th>${escapeHtmlAttr(val || buildColLetterLabel(c))}</th>`;
      }).join('');

      const rowsHtml = (s.rows || [])
        .slice(0, 250)
        .map((row, rIdx) => {
          const cells = Array.from({ length: colCount }, (_, c) => {
            const raw = row[c] ?? '';
            const isNum = /^-?\d[\d,.]*%?$/.test(raw.trim());
            return `<td${isNum ? ' class="num"' : ''}>${escapeHtmlAttr(raw)}</td>`;
          }).join('');
          return `<tr><td class="row-num">${rIdx + 2}</td>${cells}</tr>`;
        })
        .join('');

      return `<div class="sheet-panel" id="panel_${i}">
        <div class="sheet-scroll">
          <table>
            <thead>
              <tr class="col-letters"><th class="corner">#</th>${colLetters}</tr>
              <tr class="header-row"><th class="row-num">1</th>${headerCells}</tr>
            </thead>
            <tbody>${rowsHtml || `<tr><td class="row-num">2</td><td colspan="${colCount}">Empty sheet</td></tr>`}</tbody>
          </table>
        </div>
      </div>`;
    })
    .join('');

  const tabCssRules = safeSheets
    .map(
      (_, i) =>
        `#tab_${i}:checked ~ .sheet-bar label[for="tab_${i}"] { background: #ffffff; color: #0f766e; border-bottom-color: #ffffff; font-weight: 700; }
         #tab_${i}:checked ~ .panels #panel_${i} { display: block; }`
    )
    .join('\n');

  return `<!doctype html>
<html lang="en">
<head>
<meta charset="utf-8" />
<meta name="viewport" content="width=device-width, initial-scale=1" />
<style>
  * { box-sizing: border-box; }
  body { margin: 0; font-family: 'Inter', system-ui, -apple-system, sans-serif; color: #0f172a; background: #f8fafc; display: flex; flex-direction: column; height: 100vh; }
  .tab-radio { position: absolute; opacity: 0; pointer-events: none; }
  .top-strip { display: flex; align-items: center; justify-content: space-between; padding: 8px 14px; background: #ecfdf5; border-bottom: 1px solid #d1fae5; font-size: 12px; color: #065f46; }
  .sheet-bar { display: flex; gap: 4px; padding: 6px 12px 0; background: #f1f5f9; border-bottom: 1px solid #cbd5e1; overflow-x: auto; }
  .tab-btn { padding: 6px 12px; font-size: 11px; border: 1px solid #cbd5e1; border-bottom: 2px solid transparent; border-radius: 6px 6px 0 0; cursor: pointer; background: #e2e8f0; color: #475569; white-space: nowrap; }
  .panels { flex: 1; min-height: 0; position: relative; background: #ffffff; }
  .sheet-panel { display: none; height: 100%; }
  .sheet-scroll { height: 100%; overflow: auto; }
  table { border-collapse: collapse; width: max-content; min-width: 100%; font-size: 12px; font-variant-numeric: tabular-nums; }
  th, td { border: 1px solid #e2e8f0; padding: 6px 10px; max-width: 280px; white-space: nowrap; overflow: hidden; text-overflow: ellipsis; text-align: left; }
  thead .col-letters th { position: sticky; top: 0; z-index: 3; background: #f1f5f9; color: #64748b; font-size: 10px; text-align: center; font-weight: 700; }
  thead .header-row th { position: sticky; top: 23px; z-index: 2; background: #f8fafc; color: #0f172a; font-weight: 700; }
  .row-num, .corner { background: #f1f5f9 !important; color: #64748b; text-align: center !important; width: 42px; min-width: 42px; font-weight: 600; position: sticky; left: 0; z-index: 1; }
  thead .corner { z-index: 4; }
  tbody tr:hover td:not(.row-num) { background: #f0f9ff; }
  td.num { text-align: right; }
  ${tabCssRules}
</style>
</head>
<body>
  ${tabRadios}
  <div class="top-strip">
    <strong>${escapeHtmlAttr(title)}</strong>
    <span>${safeSheets.length} sheet tab(s) · Interactive Workbook Frame</span>
  </div>
  <div class="sheet-bar">${tabLabels}</div>
  <div class="panels">${tabPanels}</div>
</body>
</html>`;
}

export const HopeDriveStudioViewer: React.FC<HopeDriveStudioViewerProps> = ({
  resource,
  initialMode = 'preview',
  presentation = 'modal',
  onTogglePresentation,
  user,
  isStaff,
  canEditInCatalog,
  aiConsentEnabled,
  onClose,
  onDownload,
  onSaveToGoogleDrive,
  exportingToGDrive,
  onShareToChat,
  onSaveTextEdit,
  onExtractZipEntry,
  notify,
}) => {
  const [loading, setLoading] = useState(true);
  const [studioKind, setStudioKind] = useState<StudioKind>('welcome');
  const [copilotOpen, setCopilotOpen] = useState(true);

  const [buffer, setBuffer] = useState<ArrayBuffer | null>(null);
  const [extractedText, setExtractedText] = useState(resource.summaryNotes || '');

  // PDF state
  const [pdfDoc, setPdfDoc] = useState<PDFDocumentProxy | null>(null);
  const [pdfEmbedFallbackUrl, setPdfEmbedFallbackUrl] = useState('');

  // Workbook state
  const [sheets, setSheets] = useState<ParsedWorkbookSheet[]>([]);

  // Document state
  const [docHtml, setDocHtml] = useState('');
  const [docHeadings, setDocHeadings] = useState<DocHeadingItem[]>([]);
  const [docBackgroundColor, setDocBackgroundColor] = useState<string | undefined>(undefined);
  const [docBodyStyle, setDocBodyStyle] = useState<string | undefined>(undefined);
  const [docEmbeddedVideos, setDocEmbeddedVideos] = useState<EmbeddedDocVideo[]>([]);

  // Form state
  const [formDef, setFormDef] = useState<ParsedFormDefinition | null>(null);

  // HTML / Code / Slides / Archive / Image / Video state
  const [htmlSrc, setHtmlSrc] = useState('');
  const [textSrc, setTextSrc] = useState('');
  const [slides, setSlides] = useState<ParsedPptxSlide[]>([]);
  const [activeSlideIdx, setActiveSlideIdx] = useState(0);
  const [zipEntries, setZipEntries] = useState<ParsedZipEntry[]>([]);
  const [imageUrl, setImageUrl] = useState('');
  const [imageZoom, setImageZoom] = useState<'fit' | number>('fit');
  const [imageRotation, setImageRotation] = useState(0);
  const [videoUrl, setVideoUrl] = useState('');
  const activeVideoElementRef = useRef<HTMLVideoElement | null>(null);
  const [googleViewMode, setGoogleViewMode] = useState<'native' | 'embed'>('native');
  const [convertedCloudEmbed, setConvertedCloudEmbed] = useState<{
    embedUrl: string;
    externalUrl: string;
    providerLabel: string;
    kind: 'doc' | 'sheet';
  } | null>(null);
  const [convertingToCloud, setConvertingToCloud] = useState(false);
  const [pendingCloudConvertKind, setPendingCloudConvertKind] = useState<'doc' | 'sheet' | null>(null);
  const [previewDiagnostic, setPreviewDiagnostic] = useState('');
  const [docHighlights, setDocHighlights] = useState<DocumentHighlightRecord[]>([]);

  const [workspaceBusy, setWorkspaceBusy] = useState(false);
  const [savingSlideMedia, setSavingSlideMedia] = useState(false);

  // EduPulse AI Copilot state
  const [copilotQuestion, setCopilotQuestion] = useState('');
  const [copilotBusy, setCopilotBusy] = useState(false);
  const [copilotMessages, setCopilotMessages] = useState<
    Array<{
      role: 'user' | 'ai';
      text: string;
      keyPoints?: string[];
      failed?: boolean;
      errorText?: string;
      errorHint?: string;
      errorCode?: AiTransportErrorCode;
      retryQuestion?: string;
    }>
  >([]);

  const googleRef = useMemo(
    () => extractGoogleId(resource.url, resource.driveFileId),
    [resource.url, resource.driveFileId]
  );
  const googleEmbedUrl = useMemo(
    () => buildGoogleEmbedUrl(googleRef.kind, googleRef.id),
    [googleRef.kind, googleRef.id]
  );

  const originalEmbedSpec = useMemo<{
    embedUrl?: string;
    srcDoc?: string;
    fallbackSrcDoc?: string;
    fallbackProviderLabel?: string;
    sandbox?: string;
    providerLabel: string;
    externalUrl?: string;
    convertTarget?: 'doc' | 'sheet';
  } | null>(() => {
    const buildInlineDocFallbackHtml = (heading: string, subtitle: string) => {
      const inlineBg = docBackgroundColor ? `background:${docBackgroundColor};` : '';
      const safeStyle = (docBodyStyle || '').replace(/"/g, '&quot;');
      const escapedText = escapeHtmlAttr(extractedText || resource.summaryNotes || '');
      const bodyContent = docHtml
        ? docHtml
        : slides.length > 0
        ? slides
            .map(
              (sl, idx) =>
                `<section style="margin-bottom:20px;padding:16px;border:1px solid #e2e8f0;border-radius:10px;background:#f8fafc"><h3>Slide ${idx + 1}: ${escapeHtmlAttr(sl.title || '')}</h3><p>${escapeHtmlAttr((sl.bullets || []).join(' · ') || '')}</p></section>`
            )
            .join('')
        : escapedText
        ? `<pre style="white-space:pre-wrap;font-family:inherit;line-height:1.68">${escapedText}</pre>`
        : `<p style="color:#475569">${escapeHtmlAttr(subtitle)}</p>`;

      return `<!doctype html>
<html lang="en">
<head>
<meta charset="utf-8" />
<meta name="viewport" content="width=device-width, initial-scale=1" />
<style>
  * { box-sizing: border-box; }
  body { margin: 20px auto; max-width: 820px; padding: 36px 40px; font-family: 'Inter', system-ui, sans-serif; line-height: 1.65; color: #0f172a; background: #ffffff; border: 1px solid #e2e8f0; border-radius: 10px; ${inlineBg} }
  .banner { margin-bottom: 20px; padding-bottom: 12px; border-bottom: 1px solid #e2e8f0; }
  .banner h1 { margin: 0 0 4px; font-size: 18px; color: #0f172a; }
  .banner p { margin: 0; font-size: 12px; color: #64748b; }
  img { max-width: 100%; height: auto; border-radius: 8px; }
  table { border-collapse: collapse; width: 100%; margin: 16px 0; }
  th, td { border: 1px solid #cbd5e1; padding: 8px 10px; text-align: left; }
  th { background: #f8fafc; }
</style>
</head>
<body${safeStyle ? ` style="${safeStyle}"` : ''}>
  <div class="banner">
    <h1>${escapeHtmlAttr(heading)}</h1>
    <p>${escapeHtmlAttr(subtitle)}</p>
  </div>
  ${bodyContent}
</body>
</html>`;
    };

    const buildInlineWorkbookFallbackHtml = () => {
      if (sheets.length > 0 || extractedText) {
        const parsedForFrame: ParsedWorkbookSheet[] =
          sheets.length > 0
            ? sheets
            : [
                {
                  sheetName: 'Sheet1',
                  headers: (extractedText.split('\n')[0] || 'Data').split(','),
                  rows: extractedText
                    .split('\n')
                    .slice(1)
                    .filter(Boolean)
                    .map((line) => line.split(',')),
                },
              ];
        return buildSpreadsheetOriginalEmbedSrcDoc(resource.title, parsedForFrame);
      }
      return buildInlineDocFallbackHtml(
        resource.title,
        'Inline Spreadsheet Fallback Viewer — use Native Rich Preview or Open Original Tab for live Workspace editing.'
      );
    };

    if (convertedCloudEmbed) {
      return {
        embedUrl: convertedCloudEmbed.embedUrl,
        fallbackSrcDoc:
          convertedCloudEmbed.kind === 'sheet'
            ? buildInlineWorkbookFallbackHtml()
            : buildInlineDocFallbackHtml(
                resource.title,
                'Instant Inline Document Viewer (remote Google Docs frame blocked by browser policy or offline).'
              ),
        fallbackProviderLabel:
          convertedCloudEmbed.kind === 'sheet'
            ? 'Sheets Inline Fallback Viewer'
            : 'Docs Inline Fallback Viewer',
        providerLabel: convertedCloudEmbed.providerLabel,
        externalUrl: convertedCloudEmbed.externalUrl,
      };
    }

    if (googleEmbedUrl) {
      const label =
        googleRef.kind === 'slide'
          ? 'Google Slides Original Embed'
          : googleRef.kind === 'doc'
          ? 'Google Docs Original Embed'
          : googleRef.kind === 'sheet'
          ? 'Google Sheets Original Embed'
          : googleRef.kind === 'form'
          ? 'Google Forms Original Embed'
          : 'Google Workspace Original Embed';
      const fallbackSrcDoc =
        googleRef.kind === 'sheet'
          ? buildInlineWorkbookFallbackHtml()
          : buildInlineDocFallbackHtml(
              resource.title,
              `${label} inline preview — click Open Original Tab if your browser restricts third-party frames.`
            );
      return {
        embedUrl: googleEmbedUrl,
        fallbackSrcDoc,
        fallbackProviderLabel: `${label} · Inline Fallback`,
        providerLabel: label,
        externalUrl: resource.url,
      };
    }

    const cleanUrl = (resource.url || '').trim();
    const isHttpUrl = /^https?:\/\//i.test(cleanUrl);
    if (
      studioKind === 'workbook' ||
      resource.fileType === 'CSV' ||
      /\.(xlsx?|csv|ods)$/i.test(resource.title)
    ) {
      if (isHttpUrl && /\.(xlsx?|ods)(\?|#|$)/i.test(cleanUrl)) {
        return {
          embedUrl: `https://view.officeapps.live.com/op/embed.aspx?src=${encodeURIComponent(cleanUrl)}`,
          fallbackSrcDoc: buildInlineWorkbookFallbackHtml(),
          fallbackProviderLabel: 'Excel Inline Fallback Viewer',
          providerLabel: 'Microsoft Excel Online Original Embed',
          externalUrl: cleanUrl,
          convertTarget: 'sheet',
        };
      }
      if (sheets.length > 0 || extractedText) {
        return {
          srcDoc: buildInlineWorkbookFallbackHtml(),
          sandbox: 'allow-popups allow-forms',
          providerLabel: /\.(csv)$/i.test(resource.title)
            ? 'Sheets / CSV Original App Frame'
            : 'Excel / Google Sheets Original App Frame',
          externalUrl: isHttpUrl ? cleanUrl : undefined,
          convertTarget: 'sheet',
        };
      }
    }

    if (
      studioKind === 'document' ||
      resource.fileType === 'DOC' ||
      /\.(doc|docx|md|rtf)$/i.test(resource.title)
    ) {
      if (isHttpUrl && /\.(doc|docx)(\?|#|$)/i.test(cleanUrl)) {
        return {
          embedUrl: `https://view.officeapps.live.com/op/embed.aspx?src=${encodeURIComponent(cleanUrl)}`,
          fallbackSrcDoc: buildInlineDocFallbackHtml(
            resource.title,
            'Word Inline Fallback Viewer — click Native Rich Preview to edit or highlight.'
          ),
          fallbackProviderLabel: 'Word Inline Fallback Viewer',
          providerLabel: 'Microsoft Word Online Original Embed',
          externalUrl: cleanUrl,
          convertTarget: 'doc',
        };
      }
      if (docHtml || extractedText) {
        const inlineBg = docBackgroundColor ? `background:${docBackgroundColor};` : '';
        const safeStyle = (docBodyStyle || '').replace(/"/g, '&quot;');
        const escapedFallback = (extractedText || resource.title).replace(/</g, '&lt;');
        const bodyContent = docHtml || `<pre style="white-space:pre-wrap">${escapedFallback}</pre>`;
        const srcDoc = `<!doctype html>
<html lang="en">
<head>
<meta charset="utf-8" />
<meta name="viewport" content="width=device-width, initial-scale=1" />
<style>
  * { box-sizing: border-box; }
  body { margin: 20px auto; max-width: 820px; padding: 40px 44px; font-family: 'Georgia', 'Inter', system-ui, sans-serif; line-height: 1.68; color: #0f172a; background: #ffffff; border: 1px solid #e2e8f0; border-radius: 8px; ${inlineBg} }
  img { max-width: 100%; height: auto; border-radius: 8px; }
  table { border-collapse: collapse; width: 100%; margin: 16px 0; }
  th, td { border: 1px solid #cbd5e1; padding: 8px 10px; text-align: left; }
  th { background: #f8fafc; }
  h1, h2, h3 { color: #0f172a; margin-top: 1.3em; }
  pre, code { background: #f1f5f9; border-radius: 6px; padding: 2px 6px; font-family: ui-monospace, monospace; }
</style>
</head>
<body${safeStyle ? ` style="${safeStyle}"` : ''}>${bodyContent}</body>
</html>`;
        return {
          srcDoc,
          sandbox: 'allow-popups allow-forms',
          providerLabel: /\.docx(\?|#|$)/i.test(resource.title)
            ? 'Word (DOCX) Original App Frame'
            : 'Google Docs Original App Frame',
          externalUrl: isHttpUrl ? cleanUrl : undefined,
          convertTarget: 'doc',
        };
      }
    }

    if (studioKind === 'html' || resource.fileType === 'HTML' || /\.(html|htm)$/i.test(resource.title)) {
      const rawHtml = (htmlSrc || extractedText || '<p>Empty HTML file.</p>').trim();
      const hasFullShell = /<!doctype\b|<html\b/i.test(rawHtml);
      const srcDoc = hasFullShell
        ? rawHtml
        : `<!doctype html><html lang="en"><head><meta charset="utf-8" /><meta name="viewport" content="width=device-width, initial-scale=1" /></head><body>${rawHtml}</body></html>`;
      return {
        srcDoc,
        sandbox: 'allow-scripts allow-forms allow-popups allow-modals',
        providerLabel: 'Original HTML App Embed',
        externalUrl: isHttpUrl ? cleanUrl : undefined,
      };
    }

    return null;
  }, [
    convertedCloudEmbed,
    googleEmbedUrl,
    googleRef.kind,
    resource.url,
    resource.fileType,
    resource.title,
    resource.summaryNotes,
    studioKind,
    sheets,
    slides,
    docHtml,
    extractedText,
    docBackgroundColor,
    docBodyStyle,
    htmlSrc,
  ]);

  const executeCloudConversion = async (target: 'doc' | 'sheet') => {
    setPendingCloudConvertKind(null);
    setConvertingToCloud(true);
    try {
      if (target === 'sheet') {
        const parsedForSheet = (sheets.length > 0
          ? sheets
          : [
              {
                sheetName: 'Sheet1',
                headers: (extractedText.split('\n')[0] || 'Column A').split(','),
                rows: extractedText
                  .split('\n')
                  .slice(1)
                  .filter(Boolean)
                  .map((r) => r.split(',')),
              },
            ]
        ).map((s) => ({
          name: s.sheetName || 'Sheet1',
          rows: [s.headers, ...s.rows],
        }));

        const created = await convertWorkbookToGoogleSheet({
          title: resource.title,
          sheets: parsedForSheet,
          xlsxBuffer: buffer || undefined,
          sourceMimeType: resource.mimeType,
        });
        setConvertedCloudEmbed({
          embedUrl: created.embedUrl,
          externalUrl: created.url,
          providerLabel: 'Live Google Sheets Original Embed',
          kind: 'sheet',
        });
        const isRealDriveDoc =
          Boolean(resource.id) &&
          !resource.id.startsWith('temp_') &&
          !resource.id.startsWith('book_') &&
          !resource.id.startsWith('saved_') &&
          !resource.id.startsWith('net_') &&
          resource.classId !== 'library' &&
          resource.classId !== 'saved' &&
          resource.folderId !== 'saved' &&
          resource.folderId !== 'saved_copies';
        if (isRealDriveDoc && canEditInCatalog) {
          await updateRecord('driveResources', resource.id, { url: created.url }).catch(() => {});
        } else if (resource.id.startsWith('book_') && isStaff) {
          await updateRecord('books', resource.id.slice(5), { resourceUrl: created.url }).catch(() => {});
        }
        setGoogleViewMode('embed');
        notify(`Converted "${resource.title}" into an interactive Google Sheet.`, 'success');
      } else {
        const created = await convertFileToGoogleDoc({
          title: resource.title,
          plainText: extractedText,
          htmlContent: docHtml || undefined,
          docxBuffer: buffer || undefined,
          sourceMimeType: resource.mimeType,
        });
        setConvertedCloudEmbed({
          embedUrl: created.embedUrl,
          externalUrl: created.url,
          providerLabel: 'Live Google Docs Original Embed',
          kind: 'doc',
        });
        const isRealDriveDoc =
          Boolean(resource.id) &&
          !resource.id.startsWith('temp_') &&
          !resource.id.startsWith('book_') &&
          !resource.id.startsWith('saved_') &&
          !resource.id.startsWith('net_') &&
          resource.classId !== 'library' &&
          resource.classId !== 'saved' &&
          resource.folderId !== 'saved' &&
          resource.folderId !== 'saved_copies';
        if (isRealDriveDoc && canEditInCatalog) {
          await updateRecord('driveResources', resource.id, { url: created.url }).catch(() => {});
        } else if (resource.id.startsWith('book_') && isStaff) {
          await updateRecord('books', resource.id.slice(5), { resourceUrl: created.url }).catch(() => {});
        }
        setGoogleViewMode('embed');
        notify(`Converted "${resource.title}" into an interactive Google Doc.`, 'success');
      }
    } catch (err: unknown) {
      if (err instanceof Error && err.message === 'WORKSPACE_AUTH_REQUIRED') {
        try {
          await connectWorkspaceScopes(target === 'sheet' ? 'sheets' : 'docs_forms');
          notify(
            `Google Workspace authorized — click "${
              target === 'sheet' ? 'Convert to Live Google Sheets' : 'Convert to Live Google Docs'
            }" once more to open the live editor.`,
            'info'
          );
          return;
        } catch (authErr: unknown) {
          notify(
            authErr instanceof Error ? authErr.message : 'Workspace authorization cancelled.',
            'error'
          );
          return;
        }
      }
      notify(err instanceof Error ? err.message : 'Could not convert file to Google Workspace.', 'error');
    } finally {
      setConvertingToCloud(false);
    }
  };

  useEffect(() => {
    setGoogleViewMode('native');
    setConvertedCloudEmbed(null);
    setPendingCloudConvertKind(null);
  }, [resource.id]);

  useEffect(() => {
    if (presentation !== 'modal') return;
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') onClose();
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [onClose, presentation]);

  useEffect(() => {
    return () => {
      if (imageUrl.startsWith('blob:')) URL.revokeObjectURL(imageUrl);
      if (videoUrl.startsWith('blob:')) URL.revokeObjectURL(videoUrl);
      if (pdfEmbedFallbackUrl.startsWith('blob:')) URL.revokeObjectURL(pdfEmbedFallbackUrl);
    };
  }, [imageUrl, videoUrl, pdfEmbedFallbackUrl]);

  useEffect(() => {
    const unsub = subscribeDocumentHighlights(user.uid, resource.id, setDocHighlights);
    return () => unsub();
  }, [user.uid, resource.id]);

  const handleAddHighlight = async (input: {
    targetKind: DocumentHighlightTargetKind;
    color: DocumentHighlightColor;
    targetKey: string;
    snippet?: string;
    pageNumber?: number;
    xPct?: number;
    yPct?: number;
    wPct?: number;
    hPct?: number;
    existingId?: string;
  }) => {
    await saveDocumentHighlight({
      ownerId: user.uid,
      resourceId: resource.id,
      resourceTitle: resource.title,
      ...input,
    });
  };

  const handleRemoveHighlight = async (highlightId: string) => {
    await removeDocumentHighlight(user.uid, resource.id, highlightId);
  };

  const handleClearHighlights = async () => {
    await clearDocumentHighlightsForResource(user.uid, resource.id, docHighlights);
    notify('Cleared highlights on this document.', 'info');
  };

  // Decode file into its dedicated previewer
  useEffect(() => {
    let cancelled = false;
    let activePdf: PDFDocumentProxy | null = null;

    const loadResource = async () => {
      setLoading(true);
      setPdfDoc(null);
      setPdfEmbedFallbackUrl('');
      setSheets([]);
      setDocHtml('');
      setDocHeadings([]);
      setDocBackgroundColor(undefined);
      setDocBodyStyle(undefined);
      setDocEmbeddedVideos([]);
      setFormDef(null);
      setHtmlSrc('');
      setTextSrc('');
      setSlides([]);
      setActiveSlideIdx(0);
      setZipEntries([]);
      setImageUrl('');
      setImageZoom('fit');
      setImageRotation(0);
      setVideoUrl('');
      setGoogleViewMode('native');
      setPreviewDiagnostic('');
      setCopilotMessages([]);
      setCopilotQuestion('');

      try {
        const vaultRecord = resource.localBlobKey
          ? await getBlobFromVault(resource.localBlobKey)
          : null;
        let buf: ArrayBuffer | null = vaultRecord?.buffer || null;
        if (!buf && resource.url?.startsWith('data:')) {
          buf = dataUrlToArrayBuffer(resource.url);
        }
        if (cancelled) return;
        setBuffer(buf);

        const lowerTitle = resource.title.toLowerCase();
        const mime = (resource.mimeType || vaultRecord?.mimeType || '').toLowerCase();
        const rawNotes = resource.summaryNotes || vaultRecord?.textPreview || '';
        const binaryKind = detectBinaryFileKind(buf);
        const decodedFromBuf = decodeSafeTextBuffer(buf);
        const bestText = decodedFromBuf || rawNotes;

        // 1. Interactive Fillable Form
        const looksLikeForm =
          lowerTitle.endsWith('.form.json') ||
          mime.includes('google-apps.form') ||
          googleRef.kind === 'form';
        const parsedForm =
          looksLikeForm || lowerTitle.endsWith('.json')
            ? tryParseFormDefinition(bestText, resource.title)
            : null;
        if (parsedForm) {
          setFormDef(parsedForm);
          setTextSrc(bestText);
          setExtractedText(
            `${parsedForm.title}\n${parsedForm.description}\n` +
              parsedForm.questions
                .map((q, i) => `${i + 1}. ${q.title} (${q.options.join(', ')})`)
                .join('\n')
          );
          setStudioKind('form');
          return;
        }
        if (looksLikeForm) {
          setExtractedText(rawNotes);
          setStudioKind('welcome');
          return;
        }

        // 2. PDF Engine (extension, MIME, or magic %PDF- signature)
        if (
          resource.fileType === 'PDF' ||
          lowerTitle.endsWith('.pdf') ||
          mime.includes('application/pdf') ||
          binaryKind === 'pdf'
        ) {
          const isRealBinaryUrl = Boolean(
            resource.url &&
              !resource.url.includes('drive.google.com') &&
              !resource.url.includes('edupulse.edu')
          );
          if (buf || isRealBinaryUrl) {
            try {
              const doc = await loadPdfDocumentFromSource({
                buffer: buf,
                url: !buf ? resource.url : undefined,
              });
              if (cancelled) {
                await Promise.resolve(
                  (doc as unknown as { destroy?: () => Promise<void> }).destroy?.()
                ).catch(() => {});
                return;
              }
              activePdf = doc;
              setPdfDoc(doc);
              setStudioKind('pdf');
              const extracted = await extractPdfTextPreview(doc, 12);
              if (!cancelled) {
                setExtractedText(extracted || rawNotes || resource.title);
              }
              return;
            } catch {
              setPreviewDiagnostic(
                'PDF canvas engine encountered a decoding error; using structured document fallback instead.'
              );
            }
          }
          if (buf) {
            setPdfEmbedFallbackUrl(
              URL.createObjectURL(new Blob([buf], { type: 'application/pdf' }))
            );
          } else if (resource.driveFileId) {
            setPdfEmbedFallbackUrl(
              `https://drive.google.com/file/d/${encodeURIComponent(resource.driveFileId)}/preview`
            );
          }
          setExtractedText(rawNotes || resource.title);
          setStudioKind('pdf');
          return;
        }

        // 3. Excel / Sheets / CSV / TSV Engine
        const isWorkbook =
          resource.fileType === 'CSV' ||
          /\.(xlsx|xls|xlsm|ods|csv|tsv)$/i.test(lowerTitle) ||
          mime.includes('spreadsheet') ||
          mime.includes('excel') ||
          mime.includes('csv');
        if (isWorkbook) {
          const parsedWb = parseWorkbookArrayBuffer(buf, resource.title, rawNotes);
          if (parsedWb.sheets.length > 0) {
            setSheets(parsedWb.sheets);
            setExtractedText(parsedWb.fullText || rawNotes || resource.title);
            setStudioKind('workbook');
            return;
          }
        }

        // 4. Image Engine (extension, MIME, or magic image bytes)
        if (resource.fileType === 'IMAGE' || mime.startsWith('image/') || binaryKind === 'image') {
          if (buf) {
            setImageUrl(
              URL.createObjectURL(new Blob([buf], { type: mime || 'image/png' }))
            );
            setExtractedText(rawNotes || resource.title);
            setStudioKind('image');
            return;
          }
          if (resource.url) {
            setImageUrl(resource.url);
            setExtractedText(rawNotes || resource.title);
            setStudioKind('image');
            return;
          }
        }

        // 4b. Video Engine (.mp4, .webm, .mov, standalone files, YouTube/Vimeo, or Drive media)
        const isVideo =
          resource.fileType === 'VIDEO' ||
          mime.startsWith('video/') ||
          /\.(mp4|webm|mov|m4v|ogv)$/i.test(lowerTitle) ||
          isVideoLikeUrl(resource.url || '');
        if (isVideo) {
          if (buf) {
            setVideoUrl(
              URL.createObjectURL(new Blob([buf], { type: mime || 'video/mp4' }))
            );
            setExtractedText(rawNotes || resource.title);
            setStudioKind('video');
            return;
          }
          if (resource.url) {
            setVideoUrl(resource.url);
            setExtractedText(rawNotes || resource.title);
            setStudioKind('video');
            return;
          }
          if (resource.driveFileId) {
            setVideoUrl(`https://drive.google.com/file/d/${encodeURIComponent(resource.driveFileId)}/view`);
            setExtractedText(rawNotes || resource.title);
            setStudioKind('video');
            return;
          }
        }

        // 5. Sandboxed HTML Engine
        if (
          resource.fileType === 'HTML' ||
          /\.(html|htm)$/i.test(lowerTitle) ||
          (mime.includes('text/html') && resource.fileType !== 'DOC')
        ) {
          if (bestText.trim()) {
            setHtmlSrc(bestText);
            setExtractedText(bestText.replace(/<[^>]+>/g, ' ').replace(/\s+/g, ' ').trim());
            setStudioKind('html');
            return;
          }
        }

        // 6. Slide Deck (JSON Slide Deck / PPTX / Markdown Slides with preserved images)
        if (resource.fileType === 'SLIDE' || /\.(pptx|ppt|odp)$/i.test(lowerTitle)) {
          const looksStructuredSlideJson =
            bestText.trim().startsWith('{') && bestText.includes('edupulse-slide-deck');
          if (looksStructuredSlideJson) {
            const deckSlides = parseHopeDriveSlideDeck(bestText, resource.title);
            if (deckSlides.length > 0) {
              setSlides(deckSlides);
              setExtractedText(
                deckSlides
                  .map((s) => `Slide ${s.slideNumber}: ${s.title}\n${s.bullets.join('\n')}`)
                  .join('\n\n')
              );
              setStudioKind('slide');
              return;
            }
          }
          if (buf && lowerTitle.endsWith('.pptx')) {
            try {
              const deck = await parsePptxArrayBuffer(buf);
              if (!cancelled && deck.slides.length > 0) {
                setSlides(deck.slides);
                setExtractedText(deck.fullText || rawNotes);
                setStudioKind('slide');
                return;
              }
            } catch {
              // Fall through to authored slide deck parser below
            }
          }
          const fallbackText = bestText.trim() || rawNotes.trim();
          if (fallbackText) {
            const parsedSlides = parseHopeDriveSlideDeck(fallbackText, resource.title);
            if (parsedSlides.length > 0) {
              setSlides(parsedSlides);
              setExtractedText(
                parsedSlides
                  .map((s) => `Slide ${s.slideNumber}: ${s.title}\n${s.bullets.join('\n')}`)
                  .join('\n\n')
              );
              setStudioKind('slide');
              return;
            }
          }
        }

        // 7. Archive (.zip)
        if (resource.fileType === 'ARCHIVE' || lowerTitle.endsWith('.zip')) {
          if (buf) {
            try {
              const entries = await inspectZipArrayBuffer(buf);
              if (!cancelled && entries.length > 0) {
                setZipEntries(entries);
                setExtractedText(entries.map((e) => e.path).join('\n'));
                setStudioKind('archive');
                return;
              }
            } catch {
              // Fall through
            }
          }
        }

        // 8. Word / Docs / Markdown (preserving backgrounds, inline images & videos)
        const isDocx = lowerTitle.endsWith('.docx') || mime.includes('wordprocessingml');
        const tryDocxBuffer = async (targetBuf: ArrayBuffer): Promise<boolean> => {
          try {
            const converted = await parseDocxArrayBuffer(targetBuf);
            if (!cancelled) {
              const withHeadings = extractHtmlHeadings(converted.html);
              setDocHtml(withHeadings.html);
              setDocHeadings(withHeadings.headings);
              setDocBackgroundColor(converted.backgroundColor);
              setDocEmbeddedVideos(converted.embeddedVideos || []);
              setExtractedText(converted.text || rawNotes);
              setStudioKind('document');
              return true;
            }
          } catch {
            // Handled below
          }
          return false;
        };

        if (isDocx && buf) {
          if (await tryDocxBuffer(buf)) return;
          setPreviewDiagnostic(
            'Could not parse full DOCX styling; showing extracted text and recovery options.'
          );
        }

        // Handle Zip-sniffed OOXML files lacking .docx/.xlsx/.pptx extension
        if (buf && binaryKind === 'zip') {
          try {
            const entries = await inspectZipArrayBuffer(buf);
            const names = entries.map((e) => e.path.toLowerCase());
            if (names.includes('word/document.xml') && (await tryDocxBuffer(buf))) {
              return;
            }
            if (names.includes('ppt/presentation.xml')) {
              const deck = await parsePptxArrayBuffer(buf);
              if (!cancelled && deck.slides.length > 0) {
                setSlides(deck.slides);
                setExtractedText(deck.fullText || rawNotes);
                setStudioKind('slide');
                return;
              }
            }
            if (names.includes('xl/workbook.xml')) {
              const wb = parseWorkbookArrayBuffer(buf, `${resource.title}.xlsx`, rawNotes);
              if (!cancelled && wb.sheets.length > 0) {
                setSheets(wb.sheets);
                setExtractedText(wb.fullText || rawNotes || resource.title);
                setStudioKind('workbook');
                return;
              }
            }
            if (!cancelled && entries.length > 0) {
              setZipEntries(entries);
              setExtractedText(entries.map((e) => e.path).join('\n'));
              setStudioKind('archive');
              return;
            }
          } catch {
            // Continue fallback
          }
        }

        // Legacy binary .doc (OLE2 compound file) -> extract clean text runs instead of UTF-8 binary noise
        if (buf && binaryKind === 'ole2') {
          const oleText = extractReadableTextFromOle2Doc(buf);
          const cleanFallback = oleText || rawNotes;
          if (cleanFallback.trim()) {
            const rendered = renderPlainTextToDocHtml(cleanFallback);
            setDocHtml(rendered.html);
            setDocHeadings(rendered.headings);
            setTextSrc(cleanFallback);
            setExtractedText(cleanFallback);
            setPreviewDiagnostic(
              'Legacy Word .doc binary opened with clean text extraction. Re-save as .docx for full embedded image layout.'
            );
            setStudioKind('document');
            return;
          }
          setPreviewDiagnostic(
            'Legacy binary .doc file could not be decoded in-browser. Use Download Offline Copy to inspect or convert to .docx.'
          );
          setExtractedText(rawNotes || resource.title);
          setStudioKind('welcome');
          return;
        }

        const isMarkdownOrDoc =
          resource.fileType === 'DOC' ||
          /\.(md|markdown|doc|docx|rtf)$/i.test(lowerTitle) ||
          mime.includes('markdown') ||
          mime.includes('google-apps.document') ||
          mime.includes('msword');
        if (isMarkdownOrDoc) {
          if (bestText.trim()) {
            const looksRichHtml =
              mime.includes('text/html') ||
              /<(article|div|section|img|video|h1|h2|p|table|figure)\b/i.test(bestText);
            if (looksRichHtml) {
              const rich = sanitizeRenderedHtmlRich(bestText);
              const withHeadings = extractHtmlHeadings(rich.html);
              const bgMatch = rich.bodyStyle.match(/background(?:-color)?\s*:\s*([^;]+)/i);
              setDocHtml(withHeadings.html);
              setDocHeadings(withHeadings.headings);
              setDocBackgroundColor(bgMatch?.[1]?.trim());
              setDocBodyStyle(rich.bodyStyle || undefined);
              setTextSrc(bestText);
              setExtractedText(
                bestText.replace(/<[^>]+>/g, ' ').replace(/\s+/g, ' ').trim() || resource.title
              );
              setStudioKind('document');
              return;
            }
            const looksMarkdown =
              lowerTitle.endsWith('.md') ||
              lowerTitle.endsWith('.markdown') ||
              /^#{1,4}\s/m.test(bestText) ||
              /!\[[^\]]*\]\([^)]+\)/.test(bestText);
            const rendered = looksMarkdown
              ? renderMarkdownToSanitizedHtml(bestText)
              : renderPlainTextToDocHtml(bestText);
            setDocHtml(rendered.html);
            setDocHeadings(rendered.headings);
            setTextSrc(bestText);
            setExtractedText(bestText);
            setStudioKind('document');
            return;
          }
        }

        // 9. Plain Text / Code (never render raw binary streams)
        if (bestText.trim()) {
          setTextSrc(bestText);
          setExtractedText(bestText);
          setStudioKind('code');
          return;
        }

        if (buf && binaryKind === 'binary') {
          setPreviewDiagnostic(
            'Binary file format detected without a direct browser codec. Use Download below to inspect locally.'
          );
        }

        // 10. Welcome / External Workspace Connector
        setExtractedText(rawNotes || resource.title);
        setStudioKind('welcome');
      } finally {
        if (!cancelled) setLoading(false);
      }
    };

    void loadResource();
    return () => {
      cancelled = true;
      if (activePdf) {
        void Promise.resolve(
          (activePdf as unknown as { destroy?: () => Promise<void> }).destroy?.()
        ).catch(() => {});
      }
    };
  }, [resource, googleRef.kind]);

  const handleLoadFromWorkspace = async () => {
    setWorkspaceBusy(true);
    try {
      if (googleRef.kind === 'form') {
        try {
          await readGoogleFormFull(googleRef.id);
        } catch (err) {
          if (err instanceof Error && err.message === 'WORKSPACE_AUTH_REQUIRED') {
            await connectWorkspaceScopes('docs_forms');
          } else {
            throw err;
          }
        }
        const form = await readGoogleFormFull(googleRef.id);
        const mapped: ParsedFormDefinition = {
          title: form.title,
          description: form.description || 'Live Google Form loaded into EduPulse Form Studio.',
          isQuiz: Boolean(form.isQuiz),
          responderUri: form.responderUri,
          questions: form.questions.map((q) => ({
            id: q.id || `gq_${Math.random().toString(36).slice(2, 6)}`,
            title: q.title,
            type:
              q.type === 'checkbox'
                ? 'checkbox'
                : q.type === 'choice'
                ? 'choice'
                : 'text',
            options: q.options || [],
            required: q.required,
          })),
        };
        setFormDef(mapped);
        setStudioKind('form');
        notify(`Loaded live Google Form "${form.title}".`, 'success');
        return;
      }

      if (googleRef.kind === 'doc') {
        try {
          await readGoogleDocRichHtml(googleRef.id);
        } catch (err) {
          if (err instanceof Error && err.message === 'WORKSPACE_AUTH_REQUIRED') {
            await connectWorkspaceScopes('picker_drive');
          } else {
            throw err;
          }
        }
        const docData = await readGoogleDocRichHtml(googleRef.id);
        const rich = sanitizeRenderedHtmlRich(docData.html);
        const withHeadings = extractHtmlHeadings(rich.html);
        const bgMatch = rich.bodyStyle.match(/background(?:-color)?\s*:\s*([^;]+)/i);
        setDocHtml(withHeadings.html);
        setDocHeadings(withHeadings.headings);
        setDocBackgroundColor(bgMatch?.[1]?.trim());
        setDocBodyStyle(rich.bodyStyle || undefined);
        setExtractedText(docData.text);
        setStudioKind('document');
        notify('Loaded rich Google Doc preview.', 'success');
        return;
      }

      if (googleRef.kind === 'sheet' && googleRef.id) {
        try {
          let sheetData;
          try {
            sheetData = await readGoogleSpreadsheetValues(googleRef.id);
          } catch (err) {
            if (err instanceof Error && err.message === 'WORKSPACE_AUTH_REQUIRED') {
              await connectWorkspaceScopes('sheets');
              sheetData = await readGoogleSpreadsheetValues(googleRef.id);
            } else {
              throw err;
            }
          }
          const rows = sheetData.values || [];
          const headers = rows[0] ? rows[0].map((c) => String(c ?? '')) : ['Column A'];
          const dataRows = rows.slice(1).map((r) => headers.map((_, i) => String(r[i] ?? '')));
          setSheets([{ sheetName: sheetData.title || 'Sheet1', headers, rows: dataRows }]);
          setExtractedText(
            rows
              .slice(0, 40)
              .map((r) => r.join(' | '))
              .join('\n')
              .slice(0, 12000) || resource.title
          );
          setStudioKind('workbook');
          notify('Loaded live Google Sheet.', 'success');
          return;
        } catch {
          // Fall back to Drive binary export below
        }
      }

      if (googleRef.kind === 'slide' && googleRef.id) {
        try {
          let deckData;
          try {
            deckData = await readGooglePresentation(googleRef.id);
          } catch (err) {
            if (err instanceof Error && err.message === 'WORKSPACE_AUTH_REQUIRED') {
              await connectWorkspaceScopes('slides');
              deckData = await readGooglePresentation(googleRef.id);
            } else {
              throw err;
            }
          }
          const mappedSlides: ParsedPptxSlide[] = (deckData.slides || []).map((s, idx) => ({
            slideNumber: idx + 1,
            title: s.title || `Slide ${idx + 1}`,
            bullets: s.bodyLines.flatMap((line) =>
              line
                .split('\n')
                .map((l) => l.trim())
                .filter(Boolean)
            ),
            notes: s.notes || '',
            backgroundColor: s.backgroundColor,
            backgroundImageUrl: s.backgroundImageUrl,
            mediaItems: s.mediaItems,
          }));
          if (mappedSlides.length > 0) {
            setSlides(mappedSlides);
            setActiveSlideIdx(0);
            setExtractedText(
              mappedSlides
                .map((s) => `${s.title}\n${s.bullets.join('\n')}`)
                .join('\n\n')
                .slice(0, 12000)
            );
            setStudioKind('slide');
            notify('Loaded live Google Slides deck.', 'success');
            return;
          }
        } catch {
          // Fall back to Drive PDF/PPTX export below
        }
      }

      if (googleRef.kind && googleRef.id) {
        const mimeHint =
          googleRef.kind === 'slide'
            ? 'application/vnd.google-apps.presentation'
            : googleRef.kind === 'sheet'
            ? 'application/vnd.google-apps.spreadsheet'
            : resource.mimeType || '';
        let fileRes: { buffer: ArrayBuffer; mimeType: string };
        try {
          fileRes = await readGoogleDriveFileBuffer(googleRef.id, mimeHint);
        } catch (err) {
          if (err instanceof Error && err.message === 'WORKSPACE_AUTH_REQUIRED') {
            await connectWorkspaceScopes('picker_drive');
            fileRes = await readGoogleDriveFileBuffer(googleRef.id, mimeHint);
          } else {
            throw err;
          }
        }
        setBuffer(fileRes.buffer);
        if (fileRes.mimeType.includes('pdf')) {
          const doc = await loadPdfDocumentFromSource({ buffer: fileRes.buffer });
          setPdfDoc(doc);
          setStudioKind('pdf');
        } else if (fileRes.mimeType.includes('spreadsheet')) {
          const wb = parseWorkbookArrayBuffer(fileRes.buffer, `${resource.title}.xlsx`);
          setSheets(wb.sheets);
          setStudioKind('workbook');
        } else if (fileRes.mimeType.includes('presentation') || googleRef.kind === 'slide') {
          const deck = await parsePptxArrayBuffer(fileRes.buffer);
          setSlides(deck.slides);
          setExtractedText(deck.fullText || resource.title);
          setStudioKind('slide');
        } else if (fileRes.mimeType.includes('wordprocessingml')) {
          const converted = await parseDocxArrayBuffer(fileRes.buffer);
          const withHeadings = extractHtmlHeadings(converted.html);
          setDocHtml(withHeadings.html);
          setDocHeadings(withHeadings.headings);
          setDocBackgroundColor(converted.backgroundColor);
          setDocEmbeddedVideos(converted.embeddedVideos || []);
          setExtractedText(converted.text || resource.title);
          setStudioKind('document');
        } else {
          const text = decodeSafeTextBuffer(fileRes.buffer);
          if (text.trim()) {
            setTextSrc(text);
            setExtractedText(text.slice(0, 10000));
            setStudioKind('code');
          } else {
            setPreviewDiagnostic('Downloaded Drive file uses a binary format; download offline to inspect.');
            setStudioKind('welcome');
          }
        }
        notify('Downloaded live file from Google Drive.', 'success');
      }
    } catch (err) {
      notify(err instanceof Error ? err.message : 'Unable to load Google Workspace file.', 'error');
    } finally {
      setWorkspaceBusy(false);
    }
  };

  const handleCopyText = async (val: string) => {
    try {
      await navigator.clipboard.writeText(val);
      notify('Copied to clipboard.', 'success');
    } catch {
      notify('Clipboard unavailable.', 'error');
    }
  };

  const captureVisualSnapshotForAI = async (): Promise<string | undefined> => {
    try {
      if (studioKind === 'image' && imageUrl) {
        if (imageUrl.startsWith('data:image/')) {
          return await optimizeScanImageDataUrl(imageUrl, { maxDim: 896, quality: 0.68 });
        }
        const img = await new Promise<HTMLImageElement>((resolve, reject) => {
          const el = new Image();
          el.crossOrigin = 'anonymous';
          el.onload = () => resolve(el);
          el.onerror = () => reject(new Error('Image snapshot load failed'));
          el.src = imageUrl;
        });
        const maxDim = 896;
        const scale = Math.min(1, maxDim / Math.max(img.naturalWidth || 1, img.naturalHeight || 1));
        const canvas = document.createElement('canvas');
        canvas.width = Math.max(1, Math.round((img.naturalWidth || 512) * scale));
        canvas.height = Math.max(1, Math.round((img.naturalHeight || 512) * scale));
        const ctx = canvas.getContext('2d');
        if (!ctx) return undefined;
        ctx.drawImage(img, 0, 0, canvas.width, canvas.height);
        return canvas.toDataURL('image/jpeg', 0.68);
      }

      if (studioKind === 'video' && activeVideoElementRef.current) {
        const frame = captureVideoFrameDataUrl(activeVideoElementRef.current, 768, 0.72);
        if (frame) return frame;
      }

      if (studioKind === 'pdf' && pdfDoc && (!extractedText || extractedText.trim().length < 220)) {
        const page = await pdfDoc.getPage(1);
        const rawViewport = page.getViewport({ scale: 1 });
        const scale = Math.min(1.35, 896 / Math.max(rawViewport.width, rawViewport.height));
        const viewport = page.getViewport({ scale });
        const canvas = document.createElement('canvas');
        canvas.width = Math.max(1, Math.round(viewport.width));
        canvas.height = Math.max(1, Math.round(viewport.height));
        const ctx = canvas.getContext('2d');
        if (!ctx) return undefined;
        await page.render({ canvasContext: ctx, viewport, canvas }).promise;
        return canvas.toDataURL('image/jpeg', 0.68);
      }
    } catch {
      // Cross-origin canvas taint or render failure; proceed with text-only context
    }
    return undefined;
  };

  const handleAskCopilot = async (questionOverride?: string) => {
    const q = (questionOverride ?? copilotQuestion).trim();
    if (!q || copilotBusy) return;
    if (!aiConsentEnabled) {
      notify('AI assistance is disabled by campus policy.', 'info');
      return;
    }
    if (!questionOverride) setCopilotQuestion('');
    setCopilotBusy(true);

    let streamedBubbleCreated = false;
    const insertOrAppendAssistant = (delta: string) => {
      if (!delta) return;
      if (!streamedBubbleCreated) {
        streamedBubbleCreated = true;
        setCopilotMessages((prev) => [...prev, { role: 'ai', text: delta, retryQuestion: q }]);
      } else {
        setCopilotMessages((prev) => {
          const copy = [...prev];
          const lastIdx = copy.length - 1;
          if (lastIdx >= 0 && copy[lastIdx].role === 'ai') {
            copy[lastIdx] = { ...copy[lastIdx], text: copy[lastIdx].text + delta, failed: false };
          }
          return copy;
        });
      }
    };

    setCopilotMessages((prev) => [...prev, { role: 'user', text: q }]);

    try {
      const imageDataUrl = await captureVisualSnapshotForAI();
      await callServerAIStream(
        '/api/ai/hope-drive-stream',
        {
          action: 'summarize_qa',
          fileTitle: resource.title,
          fileType: resource.fileType,
          question: q,
          fileContent: (extractedText || resource.summaryNotes || resource.title).slice(0, 12000),
          ...(imageDataUrl ? { imageDataUrl } : {}),
        },
        {
          suppressGlobalVideo: true,
          taskLabel: 'Writing file response...',
          onDelta: insertOrAppendAssistant,
        }
      );
    } catch (err) {
      const info = getAiErrorInfo(err);
      if (!streamedBubbleCreated) {
        setCopilotMessages((prev) => [
          ...prev,
          {
            role: 'ai',
            text: '',
            failed: true,
            errorText: info.message,
            errorHint: info.hint,
            errorCode: info.code,
            retryQuestion: q,
          },
        ]);
      } else {
        setCopilotMessages((prev) => {
          const copy = [...prev];
          const lastIdx = copy.length - 1;
          if (lastIdx >= 0 && copy[lastIdx].role === 'ai') {
            copy[lastIdx] = {
              ...copy[lastIdx],
              failed: true,
              errorText: info.message,
              errorHint: info.hint,
              errorCode: info.code,
              retryQuestion: q,
            };
          }
          return copy;
        });
      }
    } finally {
      setCopilotBusy(false);
    }
  };

  const viewerContainerRef = useRef<HTMLDivElement>(null);
  const [isNativeFullscreen, setIsNativeFullscreen] = useState(false);

  useEffect(() => {
    const onFsChange = () => {
      setIsNativeFullscreen(Boolean(document.fullscreenElement));
    };
    document.addEventListener('fullscreenchange', onFsChange);
    return () => document.removeEventListener('fullscreenchange', onFsChange);
  }, []);

  const handleToggleNativeFullscreen = async () => {
    try {
      if (document.fullscreenElement) {
        await document.exitFullscreen();
      } else if (viewerContainerRef.current?.requestFullscreen) {
        await viewerContainerRef.current.requestFullscreen();
      }
    } catch {
      notify('Fullscreen mode is not allowed by this browser frame.', 'info');
    }
  };

  const canEditCode =
    canEditInCatalog &&
    (isStaff || resource.ownerId === user.uid) &&
    (studioKind === 'code' || studioKind === 'html');

  const canEditSlides =
    canEditInCatalog &&
    isStaff &&
    (user.role === 'ADMINISTRATOR' || user.role === 'MANAGER' || resource.ownerId === user.uid) &&
    studioKind === 'slide';

  const canEditDoc =
    canEditInCatalog &&
    isStaff &&
    (user.role === 'ADMINISTRATOR' || user.role === 'MANAGER' || resource.ownerId === user.uid) &&
    studioKind === 'document';

  const canEditSheet =
    canEditInCatalog &&
    isStaff &&
    (user.role === 'ADMINISTRATOR' || user.role === 'MANAGER' || resource.ownerId === user.uid) &&
    studioKind === 'workbook';

  const persistSlidesDeck = async (nextSlides: ParsedPptxSlide[], successMsg: string) => {
    const normalized = nextSlides.map((s, i) => ({ ...s, slideNumber: i + 1 }));
    setSlides(normalized);
    setExtractedText(
      normalized
        .map((s) => `Slide ${s.slideNumber}: ${s.title}\n${s.bullets.join('\n')}`)
        .join('\n\n')
    );
    if (!canEditSlides) return;
    setSavingSlideMedia(true);
    try {
      await onSaveTextEdit(resource, serializeHopeDriveSlideDeck(normalized));
      notify(successMsg, 'success');
    } catch (err) {
      notify(err instanceof Error ? err.message : 'Unable to persist slide update.', 'error');
    } finally {
      setSavingSlideMedia(false);
    }
  };

  const handleInsertSlideImage = async (slideIdx: number, media: ParsedPptxMediaItem) => {
    const nextSlides = slides.map((s, idx) =>
      idx === slideIdx
        ? {
            ...s,
            mediaItems: [...(s.mediaItems || []), media],
          }
        : s
    );
    await persistSlidesDeck(nextSlides, `Saved image onto Slide #${slideIdx + 1}.`);
  };

  const handleRemoveSlideImage = async (slideIdx: number, mediaIdx: number) => {
    const nextSlides = slides.map((s, idx) => {
      if (idx !== slideIdx) return s;
      const remaining = (s.mediaItems || []).filter((_, i) => i !== mediaIdx);
      return {
        ...s,
        mediaItems: remaining.length > 0 ? remaining : undefined,
      };
    });
    await persistSlidesDeck(nextSlides, `Updated media on Slide #${slideIdx + 1}.`);
  };

  const handleAddSlide = async () => {
    const nextNumber = slides.length + 1;
    const nextSlides: ParsedPptxSlide[] = [
      ...slides,
      {
        slideNumber: nextNumber,
        title: `Slide ${nextNumber}`,
        bullets: ['Click "Edit Slide" above to customize headings, bullets, notes, or attach media.'],
        notes: '',
      },
    ];
    setActiveSlideIdx(nextSlides.length - 1);
    await persistSlidesDeck(nextSlides, `Added Slide #${nextNumber} to deck.`);
  };

  const handleUpdateSlide = async (slideIdx: number, patch: Partial<ParsedPptxSlide>) => {
    const nextSlides = slides.map((s, idx) => (idx === slideIdx ? { ...s, ...patch } : s));
    await persistSlidesDeck(nextSlides, `Saved Slide #${slideIdx + 1}.`);
  };

  const handleReorderSlide = async (fromIdx: number, toIdx: number) => {
    if (toIdx < 0 || toIdx >= slides.length || fromIdx === toIdx) return;
    const copy = [...slides];
    const [moved] = copy.splice(fromIdx, 1);
    copy.splice(toIdx, 0, moved);
    setActiveSlideIdx(toIdx);
    await persistSlidesDeck(copy, `Moved slide to position #${toIdx + 1}.`);
  };

  const handleDeleteSlide = async (slideIdx: number) => {
    if (slides.length <= 1) return;
    const nextSlides = slides.filter((_, idx) => idx !== slideIdx);
    setActiveSlideIdx(Math.max(0, Math.min(slideIdx, nextSlides.length - 1)));
    await persistSlidesDeck(nextSlides, 'Removed slide from deck.');
  };

  const handleSaveDocEdit = async (
    nextText: string,
    nextHtml: string,
    nextHeadings: DocHeadingItem[]
  ) => {
    await onSaveTextEdit(resource, nextText);
    setDocHtml(nextHtml);
    setDocHeadings(nextHeadings);
    setTextSrc(nextText);
    setExtractedText(nextText);
    notify(`Saved changes to "${resource.title}".`, 'success');
  };

  const handleSaveWorkbook = async (nextSheets: ParsedWorkbookSheet[]) => {
    const xlsxBuf = exportWorkbookToXlsxArrayBuffer(nextSheets);
    const contentHash = await computeSha256Hex(xlsxBuf);
    const localBlobKey =
      resource.localBlobKey || `blob_${Date.now().toString(36)}_${Math.random().toString(36).slice(2, 7)}`;
    const sizeBytes = xlsxBuf.byteLength;
    const sizeLabel = formatBytesLabel(sizeBytes);
    const summaryPreview = nextSheets
      .slice(0, 3)
      .map((s) => `${s.sheetName}: ${s.headers.join(' | ')}\n${s.rows.slice(0, 12).map((r) => r.join(' | ')).join('\n')}`)
      .join('\n\n')
      .slice(0, 4800);

    await saveBlobToVault({
      key: localBlobKey,
      name: resource.title,
      mimeType: resource.mimeType || 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',
      sizeBytes,
      contentHash,
      buffer: xlsxBuf,
      textPreview: summaryPreview,
    });

    const isRealDriveDoc =
      Boolean(resource.id) &&
      !resource.id.startsWith('temp_') &&
      !resource.id.startsWith('book_') &&
      !resource.id.startsWith('saved_') &&
      !resource.id.startsWith('net_') &&
      resource.classId !== 'library' &&
      resource.classId !== 'saved' &&
      resource.folderId !== 'saved' &&
      resource.folderId !== 'saved_copies';
    if (isRealDriveDoc && canEditInCatalog) {
      await updateRecord('driveResources', resource.id, {
        localBlobKey,
        contentHash,
        sizeBytes,
        sizeLabel,
        summaryNotes: summaryPreview,
      }).catch(() => {});
    } else if (resource.id.startsWith('book_') && isStaff) {
      await updateRecord('books', resource.id.slice(5), {
        summaryMarkdown: summaryPreview.slice(0, 5800),
      }).catch(() => {});
    }

    setSheets(nextSheets);
    setBuffer(xlsxBuf);
    setExtractedText(summaryPreview);
    notify(`Saved "${resource.title}" workbook.`, 'success');
  };

  const containerCls = isNativeFullscreen
    ? 'flex h-screen w-screen flex-col overflow-hidden bg-white dark:bg-slate-900'
    : presentation === 'modal'
    ? 'fixed inset-0 z-50 flex items-center justify-center bg-slate-900/55 dark:bg-slate-950/75 p-2 sm:p-4 backdrop-blur-[2px]'
    : 'flex h-[calc(100vh-12rem)] min-h-[620px] max-h-[920px] w-full flex-col overflow-hidden rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 shadow-xs';

  const innerCls = isNativeFullscreen
    ? 'flex h-full w-full flex-col overflow-hidden bg-white dark:bg-slate-900'
    : presentation === 'modal'
    ? 'flex h-full max-h-[95vh] w-full max-w-[1680px] flex-col overflow-hidden rounded-2xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 shadow-2xl'
    : 'flex h-full w-full flex-col overflow-hidden bg-white dark:bg-slate-900';

  const body = (
    <div className={innerCls}>
      {/* Unified Studio Header Toolbar */}
      <header className="flex flex-wrap items-center justify-between gap-2 border-b border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 px-4 py-2.5">
        <div className="flex min-w-0 flex-1 items-center gap-2.5">
          <span className="inline-flex h-8 w-8 shrink-0 items-center justify-center rounded-lg bg-blue-50 dark:bg-blue-950/60 text-blue-700 dark:text-blue-300 border border-blue-200 dark:border-blue-800">
            <HardDrive className="h-4 w-4" />
          </span>
          <div className="min-w-0">
            <h2 className="truncate font-display text-sm font-bold text-slate-900 dark:text-slate-100">
              {resource.title}
            </h2>
            <p className="truncate text-[11px] text-slate-500 dark:text-slate-400">
              {resource.fileType} · {resource.sizeLabel} · {resource.className || 'Campus Library'}
            </p>
          </div>
        </div>

        <div className="flex flex-wrap items-center gap-1.5">
          {originalEmbedSpec && (
            <div className="inline-flex items-center rounded-lg border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-800 p-0.5 text-[11px]">
              <button
                type="button"
                onClick={() => setGoogleViewMode('native')}
                className={`whitespace-nowrap rounded-md px-2.5 py-1 font-semibold transition ${
                  googleViewMode === 'native'
                    ? 'bg-white dark:bg-slate-900 text-blue-700 dark:text-blue-300 shadow-xs'
                    : 'text-slate-600 dark:text-slate-300'
                }`}
              >
                Native Rich Preview
              </button>
              <button
                type="button"
                onClick={() => setGoogleViewMode('embed')}
                className={`whitespace-nowrap rounded-md px-2.5 py-1 font-semibold transition ${
                  googleViewMode === 'embed'
                    ? 'bg-white dark:bg-slate-900 text-blue-700 dark:text-blue-300 shadow-xs'
                    : 'text-slate-600 dark:text-slate-300'
                }`}
              >
                Original App Embed
              </button>
            </div>
          )}
          {onTogglePresentation && (
            <button
              type="button"
              onClick={onTogglePresentation}
              className="inline-flex items-center gap-1.5 whitespace-nowrap shrink-0 rounded-lg border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-800 px-2.5 py-1.5 text-xs font-semibold text-slate-700 dark:text-slate-200 hover:bg-slate-100 dark:hover:bg-slate-700"
            >
              {presentation === 'modal' ? (
                <>
                  <Columns2 className="h-3.5 w-3.5 text-blue-600 dark:text-blue-400" />
                  <span>Split Screen</span>
                </>
              ) : (
                <>
                  <Maximize2 className="h-3.5 w-3.5 text-blue-600 dark:text-blue-400" />
                  <span>Full Reader</span>
                </>
              )}
            </button>
          )}
          <button
            type="button"
            onClick={() => void handleToggleNativeFullscreen()}
            title={isNativeFullscreen ? 'Exit Browser Fullscreen' : 'Enter Browser Fullscreen'}
            className="inline-flex items-center gap-1.5 whitespace-nowrap shrink-0 rounded-lg border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-800 px-2.5 py-1.5 text-xs font-semibold text-slate-700 dark:text-slate-200 hover:bg-slate-100 dark:hover:bg-slate-700"
          >
            {isNativeFullscreen ? (
              <>
                <Minimize className="h-3.5 w-3.5 text-indigo-600 dark:text-indigo-400" />
                <span>Exit Fullscreen</span>
              </>
            ) : (
              <>
                <Maximize className="h-3.5 w-3.5 text-indigo-600 dark:text-indigo-400" />
                <span>Fullscreen</span>
              </>
            )}
          </button>
          <button
            type="button"
            onClick={() => void onDownload(resource)}
            className="inline-flex items-center gap-1.5 whitespace-nowrap shrink-0 rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900 px-2.5 py-1.5 text-xs font-semibold text-slate-700 dark:text-slate-200 hover:bg-slate-50 dark:hover:bg-slate-800"
          >
            <Download className="h-3.5 w-3.5" />
            <span>Download</span>
          </button>
          <button
            type="button"
            disabled={exportingToGDrive}
            onClick={onSaveToGoogleDrive}
            className="inline-flex items-center gap-1.5 whitespace-nowrap shrink-0 rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900 px-2.5 py-1.5 text-xs font-semibold text-slate-700 dark:text-slate-200 hover:bg-slate-50 dark:hover:bg-slate-800 disabled:opacity-50"
          >
            <ExternalLink className="h-3.5 w-3.5" />
            <span>{exportingToGDrive ? 'Saving...' : 'Save to Google Drive'}</span>
          </button>
          {onShareToChat && (
            <button
              type="button"
              onClick={() => onShareToChat(resource)}
              className="inline-flex items-center gap-1.5 whitespace-nowrap shrink-0 rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900 px-2.5 py-1.5 text-xs font-semibold text-slate-700 dark:text-slate-200 hover:bg-slate-50 dark:hover:bg-slate-800"
            >
              <Send className="h-3.5 w-3.5" />
              <span>Share</span>
            </button>
          )}
          <button
            type="button"
            onClick={() => setCopilotOpen((v) => !v)}
            className={`inline-flex items-center gap-1.5 whitespace-nowrap shrink-0 rounded-lg border px-2.5 py-1.5 text-xs font-semibold transition ${
              copilotOpen
                ? 'border-blue-600 bg-blue-50 dark:bg-blue-950/60 text-blue-700 dark:text-blue-300'
                : 'border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900 text-slate-700 dark:text-slate-200 hover:bg-slate-50 dark:hover:bg-slate-800'
            }`}
          >
            {copilotOpen ? (
              <PanelRightClose className="h-3.5 w-3.5" />
            ) : (
              <PanelRightOpen className="h-3.5 w-3.5" />
            )}
            <span>EduPulse AI</span>
          </button>
          <button
            type="button"
            onClick={onClose}
            aria-label="Close file previewer"
            className="inline-flex h-8 w-8 shrink-0 items-center justify-center rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900 text-slate-600 dark:text-slate-300 hover:bg-slate-100 dark:hover:bg-slate-800 hover:text-slate-900 dark:hover:text-white"
          >
            {presentation === 'modal' ? <X className="h-4 w-4" /> : <Minimize2 className="h-4 w-4" />}
          </button>
        </div>
      </header>

      {/* Main Split Body: Built-In Previewer + Optional EduPulse AI Copilot */}
      <div
        className={`flex min-h-0 flex-1 overflow-hidden ${
          presentation === 'inline-split' ? 'flex-col xl:flex-row' : 'flex-col md:flex-row'
        }`}
      >
        <div className="flex min-w-0 flex-1 flex-col overflow-hidden">
          {previewDiagnostic && (
            <div className="flex items-center justify-between gap-2 border-b border-amber-200 bg-amber-50 px-4 py-2 text-xs text-amber-900 dark:border-amber-900/50 dark:bg-amber-950/30 dark:text-amber-200">
              <span>{previewDiagnostic}</span>
              <button
                type="button"
                onClick={() => setPreviewDiagnostic('')}
                className="rounded px-1.5 py-0.5 text-[11px] font-semibold hover:bg-amber-100 dark:hover:bg-amber-900/50"
              >
                Dismiss
              </button>
            </div>
          )}
          <div className="min-h-0 flex-1 overflow-hidden">
          {loading ? (
            <FlatArtPreviewLoader
              title={`Opening ${resource.title}...`}
              subtitle="Preparing built-in reader and side-by-side EduPulse AI study assistant..."
            />
          ) : googleViewMode === 'embed' && originalEmbedSpec ? (
            <OriginalAppEmbedPreviewer
              title={resource.title}
              embedUrl={originalEmbedSpec.embedUrl}
              srcDoc={originalEmbedSpec.srcDoc}
              fallbackSrcDoc={originalEmbedSpec.fallbackSrcDoc}
              fallbackProviderLabel={originalEmbedSpec.fallbackProviderLabel}
              sandbox={originalEmbedSpec.sandbox}
              providerLabel={originalEmbedSpec.providerLabel}
              externalUrl={originalEmbedSpec.externalUrl}
              onSwitchToNative={() => setGoogleViewMode('native')}
              onSyncToGoogleDrive={
                originalEmbedSpec.convertTarget && !googleEmbedUrl && !convertedCloudEmbed
                  ? () => setPendingCloudConvertKind(originalEmbedSpec.convertTarget!)
                  : undefined
              }
              syncButtonLabel={
                originalEmbedSpec.convertTarget === 'sheet'
                  ? 'Convert to Live Google Sheets'
                  : 'Convert to Live Google Docs'
              }
              syncingToGoogleDrive={convertingToCloud || exportingToGDrive}
            />
          ) : studioKind === 'form' && formDef ? (
            <FillableFormPreviewer
              resource={resource}
              formDef={formDef}
              user={user}
              notify={notify}
            />
          ) : studioKind === 'pdf' ? (
            <PdfCanvasPreviewer
              resource={resource}
              pdfDoc={pdfDoc}
              fallbackText={extractedText}
              embedFallbackUrl={pdfEmbedFallbackUrl}
              highlights={docHighlights}
              onAddHighlight={handleAddHighlight}
              onRemoveHighlight={handleRemoveHighlight}
              onClearHighlights={handleClearHighlights}
              onDownload={() => void onDownload(resource)}
            />
          ) : studioKind === 'workbook' && sheets.length > 0 ? (
            <SpreadsheetPreviewer
              resource={resource}
              sheets={sheets}
              canEditSheet={canEditSheet}
              googleEmbedUrl={convertedCloudEmbed?.embedUrl || googleEmbedUrl}
              originalEmbedAvailable={Boolean(originalEmbedSpec)}
              highlights={docHighlights}
              onAddHighlight={handleAddHighlight}
              onRemoveHighlight={handleRemoveHighlight}
              onClearHighlights={handleClearHighlights}
              onOpenGoogleEmbed={() => setGoogleViewMode('embed')}
              onSaveWorkbook={handleSaveWorkbook}
            />
          ) : studioKind === 'document' ? (
            <WordDocPreviewer
              resource={resource}
              docHtml={docHtml}
              docHeadings={docHeadings}
              plainText={extractedText}
              backgroundColor={docBackgroundColor}
              bodyStyle={docBodyStyle}
              embeddedVideos={docEmbeddedVideos}
              canEditDoc={canEditDoc}
              googleEmbedUrl={googleEmbedUrl}
              originalEmbedAvailable={Boolean(originalEmbedSpec)}
              highlights={docHighlights}
              onAddHighlight={handleAddHighlight}
              onRemoveHighlight={handleRemoveHighlight}
              onClearHighlights={handleClearHighlights}
              onOpenGoogleEmbed={() => setGoogleViewMode('embed')}
              onOpenOriginalEmbed={() => setGoogleViewMode('embed')}
              onSaveDocEdit={handleSaveDocEdit}
              onCopyText={(t) => void handleCopyText(t)}
            />
          ) : studioKind === 'html' ? (
            <HtmlSandboxPreviewer
              title={resource.title}
              htmlSrc={htmlSrc}
              externalUrl={resource.url}
              onOpenOriginalEmbed={() => setGoogleViewMode('embed')}
            />
          ) : studioKind === 'code' ? (
            <TextCodePreviewer
              resource={resource}
              textSrc={textSrc}
              canEdit={canEditCode}
              initialMode={initialMode}
              highlights={docHighlights}
              onAddHighlight={handleAddHighlight}
              onRemoveHighlight={handleRemoveHighlight}
              onClearHighlights={handleClearHighlights}
              onSaveEdit={async (newText) => {
                await onSaveTextEdit(resource, newText);
                setTextSrc(newText);
                setExtractedText(newText);
              }}
              onCopyText={(t) => void handleCopyText(t)}
            />
          ) : studioKind === 'slide' && slides.length > 0 ? (
            <SlideDeckPreviewer
              slides={slides}
              activeSlideIdx={activeSlideIdx}
              onSelectSlide={setActiveSlideIdx}
              canEditSlides={canEditSlides}
              savingSlideMedia={savingSlideMedia}
              googleEmbedUrl={googleEmbedUrl}
              highlights={docHighlights}
              onAddHighlight={handleAddHighlight}
              onRemoveHighlight={handleRemoveHighlight}
              onClearHighlights={handleClearHighlights}
              onOpenGoogleEmbed={() => setGoogleViewMode('embed')}
              onInsertSlideImage={handleInsertSlideImage}
              onRemoveSlideImage={handleRemoveSlideImage}
              onAddSlide={handleAddSlide}
              onUpdateSlide={handleUpdateSlide}
              onReorderSlide={handleReorderSlide}
              onDeleteSlide={handleDeleteSlide}
            />
          ) : studioKind === 'archive' && zipEntries.length > 0 ? (
            <ArchivePreviewer
              entries={zipEntries}
              onExtractEntry={async (entryPath) => {
                if (!buffer) return;
                const extracted = await extractZipEntryBlob(buffer, entryPath);
                if (extracted) {
                  await onExtractZipEntry(await extracted.arrayBuffer(), entryPath);
                }
              }}
            />
          ) : studioKind === 'image' && imageUrl ? (
            <ImagePreviewer
              title={resource.title}
              imageUrl={imageUrl}
              zoom={imageZoom}
              rotation={imageRotation}
              onZoomChange={setImageZoom}
              onRotateChange={setImageRotation}
            />
          ) : studioKind === 'video' && videoUrl ? (
            <VideoPreviewer
              title={resource.title}
              videoUrl={videoUrl}
              mimeType={resource.mimeType}
              sizeLabel={resource.sizeLabel}
              notesContext={extractedText}
              onDownload={() => void onDownload(resource)}
              onRegisterVideoElement={(el) => {
                activeVideoElementRef.current = el;
              }}
            />
          ) : (
            <WelcomePreviewer
              resource={resource}
              workspaceBusy={workspaceBusy}
              googleKind={googleRef.kind}
              diagnosticMessage={previewDiagnostic || undefined}
              originalEmbedAvailable={Boolean(originalEmbedSpec)}
              onOpenOriginalEmbed={() => setGoogleViewMode('embed')}
              onLoadGoogleWorkspace={() => void handleLoadFromWorkspace()}
              onDownload={() => void onDownload(resource)}
            />
          )}
          </div>
        </div>

        {/* EduPulse AI Copilot Side Pane */}
        {copilotOpen && (
          <aside
            className={`flex shrink-0 flex-col border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 ${
              presentation === 'inline-split'
                ? 'h-64 w-full border-t xl:h-auto xl:w-72 xl:border-t-0 xl:border-l'
                : 'h-72 w-full border-t md:h-auto md:w-80 md:border-t-0 md:border-l'
            }`}
          >
            <div className="flex items-center justify-between border-b border-slate-200 dark:border-slate-800 px-4 py-3">
              <div className="flex items-center gap-2 min-w-0">
                <Sparkles className="h-4 w-4 shrink-0 text-blue-600 dark:text-blue-400" />
                <span className="truncate font-display text-xs font-bold text-slate-900 dark:text-slate-100">
                  EduPulse AI Reader Copilot
                </span>
              </div>
              <button
                type="button"
                onClick={() => setCopilotOpen(false)}
                className="text-slate-400 hover:text-slate-700 dark:hover:text-slate-200"
                aria-label="Hide EduPulse AI panel"
              >
                <X className="h-3.5 w-3.5" />
              </button>
            </div>

            <div className="flex-1 space-y-3 overflow-y-auto p-4 text-xs">
              {copilotMessages.length === 0 ? (
                <div className="space-y-3 text-center">
                  <MemphisIllustration
                    scene="library"
                    alt="EduPulse AI document study assistant in Alegria Corporate Memphis flat art"
                    className="mx-auto h-32 w-56"
                    imgClassName="h-full w-full object-cover"
                  />
                  <p className="text-xs leading-relaxed text-slate-600 dark:text-slate-300">
                    Ask EduPulse AI to summarize key points, build revision flashcards, or explain formulas from this file.
                  </p>
                  <div className="flex flex-wrap justify-center gap-1.5">
                    {(studioKind === 'workbook'
                      ? [
                          'Summarize sheet trends & metrics',
                          'Spot outliers or missing entries',
                          'Explain calculations & formulas',
                        ]
                      : studioKind === 'slide'
                      ? [
                          'Summarize deck takeaways',
                          'Draft presenter talking points',
                          'Create 3 slide quiz questions',
                        ]
                      : studioKind === 'code' || studioKind === 'html'
                      ? [
                          'Explain logic step by step',
                          'Find bugs or improvements',
                          'Summarize structure & APIs',
                        ]
                      : studioKind === 'image'
                      ? [
                          'Describe visual diagram clearly',
                          'Extract labeled concepts',
                          'Create 3 visual quiz questions',
                        ]
                      : studioKind === 'video'
                      ? [
                          'Summarize key takeaways & timestamps',
                          'Generate study notes & definitions',
                          'Create 3 quiz questions from this video',
                        ]
                      : [
                          'Summarize key takeaways',
                          'Create 3 practice questions',
                          'Explain technical terms',
                        ]
                    ).map((prompt) => (
                      <button
                        key={prompt}
                        type="button"
                        onClick={() => void handleAskCopilot(prompt)}
                        className="rounded-lg border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-800 px-2.5 py-1.5 text-[11px] font-medium text-slate-700 dark:text-slate-200 hover:border-blue-300 dark:hover:border-blue-700 hover:bg-blue-50 dark:hover:bg-blue-950/60 hover:text-blue-700 dark:hover:text-blue-300"
                      >
                        {prompt}
                      </button>
                    ))}
                  </div>
                </div>
              ) : (
                copilotMessages.map((msg, idx) => (
                  <div
                    key={idx}
                    className={`rounded-xl p-3 leading-relaxed ${
                      msg.role === 'user'
                        ? 'ml-4 bg-blue-600 text-white'
                        : 'mr-2 border border-slate-200 dark:border-slate-800 bg-slate-50 dark:bg-slate-950 text-slate-800 dark:text-slate-200'
                    }`}
                  >
                    <div className="mb-1 flex items-center gap-1.5 text-[10px] font-bold uppercase opacity-75">
                      {msg.role === 'ai' && <Bot className="h-3 w-3 text-blue-600 dark:text-blue-400" />}
                      <span>{msg.role === 'user' ? user.displayName : 'EduPulse AI'}</span>
                    </div>
                    {msg.role === 'ai' ? (
                      <>
                        {msg.text.trim().length > 0 && <FormattedAiResponse text={msg.text} compact />}
                        {msg.failed && msg.retryQuestion && (
                          <div className="mt-2 space-y-2 rounded-lg border border-amber-200 bg-amber-50/85 px-2.5 py-2 text-[11px] text-amber-950 dark:border-amber-900/50 dark:bg-amber-950/35 dark:text-amber-200">
                            <p className="font-semibold">
                              {msg.errorText || 'Response interrupted before finishing.'}
                            </p>
                            {msg.errorHint && (
                              <p className="text-[10px] leading-snug opacity-85">{msg.errorHint}</p>
                            )}
                            <div className="flex flex-wrap items-center gap-1.5">
                              <button
                                type="button"
                                disabled={copilotBusy}
                                onClick={() => void handleAskCopilot(msg.retryQuestion)}
                                className="inline-flex items-center gap-1 whitespace-nowrap shrink-0 rounded-md bg-blue-600 px-2.5 py-1 text-[10px] font-semibold text-white hover:bg-blue-700 disabled:opacity-50"
                              >
                                <RotateCw className="h-3 w-3" />
                                <span>Retry</span>
                              </button>
                              {(msg.errorCode === 'PROXY_AUTH_REDIRECT' || msg.errorCode === 'SW_INTERCEPT') && (
                                <button
                                  type="button"
                                  onClick={() => window.location.reload()}
                                  className="inline-flex items-center gap-1 whitespace-nowrap shrink-0 rounded-md border border-amber-300 bg-white px-2.5 py-1 text-[10px] font-semibold text-amber-900 hover:bg-amber-50 dark:border-amber-700 dark:bg-slate-900 dark:text-amber-200"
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
                      <p className="whitespace-pre-wrap [overflow-wrap:break-word]">{msg.text}</p>
                    )}
                    {msg.keyPoints && msg.keyPoints.length > 0 && (
                      <div className="mt-3 rounded-xl border border-teal-200/80 bg-teal-50/60 p-3 dark:border-teal-800/60 dark:bg-teal-950/30">
                        <div className="mb-1.5 text-[10px] font-bold uppercase tracking-wider text-teal-700 dark:text-teal-300">
                          Key Takeaways
                        </div>
                        <ul className="space-y-1.5 text-[12px]">
                          {msg.keyPoints.map((kp, kIdx) => (
                            <li key={kIdx} className="flex items-start gap-2">
                              <span className="mt-1.5 h-1.5 w-1.5 shrink-0 rounded-full bg-teal-600 dark:bg-teal-400" />
                              <span>{cleanAiPlainText(kp)}</span>
                            </li>
                          ))}
                        </ul>
                      </div>
                    )}
                  </div>
                ))
              )}
              {copilotBusy && (copilotMessages[copilotMessages.length - 1]?.role !== 'ai') && (
                <div className="mr-2 flex items-center gap-2 rounded-xl border border-blue-200/80 dark:border-blue-900/60 bg-blue-50/50 dark:bg-blue-950/30 px-3 py-2.5 text-[11px] text-slate-600 dark:text-slate-300">
                  <span className="inline-block h-2 w-2 rounded-full bg-blue-600 animate-pulse motion-reduce:animate-none dark:bg-blue-400" />
                  <span>Writing response...</span>
                </div>
              )}
            </div>

            <form
              onSubmit={(e) => {
                e.preventDefault();
                void handleAskCopilot();
              }}
              className="border-t border-slate-200 dark:border-slate-800 p-3"
            >
              <div className="flex gap-1.5">
                <input
                  value={copilotQuestion}
                  onChange={(e) => setCopilotQuestion(e.target.value)}
                  placeholder="Ask about this file..."
                  className="min-w-0 flex-1 rounded-lg border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-950 px-3 py-2 text-xs text-slate-900 dark:text-slate-100 outline-none focus:border-blue-600 focus:bg-white dark:focus:bg-slate-900"
                />
                <button
                  type="submit"
                  disabled={copilotBusy || !copilotQuestion.trim()}
                  className="inline-flex shrink-0 items-center justify-center rounded-lg bg-blue-600 px-3 py-2 text-xs font-semibold text-white hover:bg-blue-700 disabled:opacity-50"
                >
                  <Send className="h-3.5 w-3.5" />
                </button>
              </div>
            </form>
          </aside>
        )}
      </div>
    </div>
  );

  return (
    <div ref={viewerContainerRef} className={containerCls}>
      {body}
      {pendingCloudConvertKind && (
        <div
          className="fixed inset-0 z-[80] flex items-center justify-center bg-slate-950/60 p-4 backdrop-blur-xs"
          role="dialog"
          aria-modal="true"
        >
          <div className="w-full max-w-md rounded-2xl border border-slate-200 bg-white p-5 text-xs shadow-xl dark:border-slate-700 dark:bg-slate-900">
            <h3 className="font-display text-sm font-bold text-slate-900 dark:text-white">
              {pendingCloudConvertKind === 'sheet'
                ? 'Convert to Live Google Sheets?'
                : 'Convert to Live Google Docs?'}
            </h3>
            <p className="mt-2 leading-relaxed text-slate-600 dark:text-slate-300">
              This will upload and convert “{resource.title}” into your personal Google Drive as a live editable{' '}
              {pendingCloudConvertKind === 'sheet' ? 'Google Spreadsheet' : 'Google Document'} and open it inside the Original App Embed frame.
            </p>
            <div className="mt-4 flex justify-end gap-2">
              <button
                type="button"
                onClick={() => setPendingCloudConvertKind(null)}
                className="rounded-xl border border-slate-200 px-3.5 py-2 font-semibold text-slate-700 hover:bg-slate-50 dark:border-slate-700 dark:text-slate-200 dark:hover:bg-slate-800"
              >
                Cancel
              </button>
              <button
                type="button"
                disabled={convertingToCloud}
                onClick={() => void executeCloudConversion(pendingCloudConvertKind)}
                className="rounded-xl bg-blue-600 px-4 py-2 font-semibold text-white hover:bg-blue-700 disabled:opacity-50"
              >
                {convertingToCloud
                  ? 'Converting...'
                  : pendingCloudConvertKind === 'sheet'
                  ? 'Convert & Open Sheets'
                  : 'Convert & Open Docs'}
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
};

/**
 * Drop-in Full-Screen Document, Slide, Workbook, Form, PDF & Media Studio Modal
 * Embedded directly across Digital Library, Assignments, Classes, Assessments, Class Chat, and AI Studio.
 */
export interface CampusResourcePreviewModalProps {
  resource: DriveResource;
  initialMode?: 'preview' | 'edit';
  user: UserProfile;
  aiConsentEnabled?: boolean;
  canEditInCatalog?: boolean;
  onClose: () => void;
  onShareToChat?: (res: DriveResource) => void;
  notify: (msg: string, type?: 'success' | 'error' | 'info') => void;
}

export const CampusResourcePreviewModal: React.FC<CampusResourcePreviewModalProps> = ({
  resource,
  initialMode = 'preview',
  user,
  aiConsentEnabled = true,
  canEditInCatalog = false,
  onClose,
  onShareToChat,
  notify,
}) => {
  const [activeResource, setActiveResource] = useState<DriveResource>(resource);
  const [exportingToGDrive, setExportingToGDrive] = useState(false);

  useEffect(() => {
    setActiveResource(resource);
  }, [resource]);

  const isStaff = user.role === 'TEACHER' || user.role === 'ADMINISTRATOR' || user.role === 'MANAGER';

  const handleDownload = async (res: DriveResource) => {
    try {
      const vault = res.localBlobKey ? await getBlobFromVault(res.localBlobKey) : null;
      let blob: Blob | null = null;
      if (vault?.buffer) {
        blob = new Blob([vault.buffer], { type: vault.mimeType || res.mimeType || 'application/octet-stream' });
      } else if (res.url?.startsWith('data:')) {
        const buf = dataUrlToArrayBuffer(res.url);
        if (buf) blob = new Blob([buf], { type: res.mimeType || 'application/octet-stream' });
      } else if (res.summaryNotes && !res.url) {
        blob = new Blob([res.summaryNotes], { type: 'text/plain;charset=utf-8' });
      }

      if (blob) {
        const dlUrl = URL.createObjectURL(blob);
        const a = document.createElement('a');
        a.href = dlUrl;
        a.download = res.title || 'edupulse-resource';
        document.body.appendChild(a);
        a.click();
        a.remove();
        setTimeout(() => URL.revokeObjectURL(dlUrl), 1500);
        notify(`Downloaded "${res.title}".`, 'success');
        return;
      }

      if (res.url) {
        const a = document.createElement('a');
        a.href = res.url;
        a.target = '_blank';
        a.rel = 'noreferrer';
        a.click();
        return;
      }
      notify('No downloadable payload attached to this item.', 'info');
    } catch (err) {
      notify(err instanceof Error ? err.message : 'Unable to download resource.', 'error');
    }
  };

  const handleSaveToGoogleDrive = async () => {
    setExportingToGDrive(true);
    try {
      if (activeResource.fileType === 'SLIDE') {
        const parsedSlides = parseHopeDriveSlideDeck(activeResource.summaryNotes || '', activeResource.title);
        const created = await createGooglePresentation({
          title: activeResource.title,
          slides: parsedSlides.map((s) => ({
            title: s.title,
            body: [s.subtitle, ...s.bullets].filter(Boolean).join('\n'),
          })),
        });
        notify(`Exported "${activeResource.title}" to Google Slides.`, 'success');
        if (created.url) {
          setActiveResource((prev) => ({ ...prev, url: created.url }));
        }
        return;
      }

      const vault = activeResource.localBlobKey ? await getBlobFromVault(activeResource.localBlobKey) : null;
      const buf =
        vault?.buffer ||
        (activeResource.url?.startsWith('data:') ? dataUrlToArrayBuffer(activeResource.url) : null) ||
        new TextEncoder().encode(activeResource.summaryNotes || activeResource.title).buffer;

      const mimeType = activeResource.mimeType || 'text/plain';
      const uploadFile = new File([buf], activeResource.title, { type: mimeType });
      await uploadBinaryToGoogleDrive(uploadFile);
      notify(`Saved "${activeResource.title}" to your Google Drive.`, 'success');
    } catch (err) {
      if (err instanceof Error && err.message === 'WORKSPACE_AUTH_REQUIRED') {
        try {
          await connectWorkspaceScopes(activeResource.fileType === 'SLIDE' ? 'slides' : 'picker_drive');
          notify('Workspace authorized — click Save to Google Drive once more to complete export.', 'info');
          return;
        } catch (authErr) {
          notify(authErr instanceof Error ? authErr.message : 'Google Workspace authorization cancelled.', 'error');
          return;
        }
      }
      notify(err instanceof Error ? err.message : 'Unable to save file to Google Drive.', 'error');
    } finally {
      setExportingToGDrive(false);
    }
  };

  const handleSaveTextEdit = async (res: DriveResource, newText: string) => {
    const buffer = new TextEncoder().encode(newText).buffer;
    const contentHash = await computeSha256Hex(buffer);
    const localBlobKey = res.localBlobKey || `blob_${Date.now().toString(36)}_${Math.random().toString(36).slice(2, 7)}`;
    const sizeBytes = buffer.byteLength;
    const sizeLabel = formatBytesLabel(sizeBytes);

    await saveBlobToVault({
      key: localBlobKey,
      name: res.title,
      mimeType: res.mimeType || 'text/plain',
      sizeBytes,
      contentHash,
      buffer,
      textPreview: newText.slice(0, 4000),
    });

    const isRealDriveDoc =
      Boolean(res.id) &&
      !res.id.startsWith('temp_') &&
      !res.id.startsWith('book_') &&
      !res.id.startsWith('saved_') &&
      !res.id.startsWith('net_') &&
      res.classId !== 'library' &&
      res.classId !== 'saved' &&
      res.folderId !== 'saved' &&
      res.folderId !== 'saved_copies';
    if (isRealDriveDoc && (canEditInCatalog || user.role === 'ADMINISTRATOR' || user.role === 'MANAGER' || (isStaff && res.ownerId === user.uid))) {
      await updateRecord('driveResources', res.id, {
        localBlobKey,
        contentHash,
        sizeBytes,
        sizeLabel,
        summaryNotes: newText.slice(0, 4900),
      }).catch(() => {});
    } else if (res.id.startsWith('book_') && isStaff) {
      await updateRecord('books', res.id.slice(5), {
        summaryMarkdown: newText.slice(0, 5800),
      }).catch(() => {});
    }

    setActiveResource((prev) => ({
      ...prev,
      localBlobKey,
      contentHash,
      sizeBytes,
      sizeLabel,
      summaryNotes: newText.slice(0, 4900),
    }));

    return { localBlobKey, contentHash, sizeBytes, sizeLabel };
  };

  const handleExtractZipEntry = async (entryBuffer: ArrayBuffer, entryPath: string) => {
    const cleanName = entryPath.split('/').pop() || 'extracted-file';
    const blob = new Blob([entryBuffer], { type: 'application/octet-stream' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = cleanName;
    document.body.appendChild(a);
    a.click();
    a.remove();
    setTimeout(() => URL.revokeObjectURL(url), 1500);
    notify(`Extracted "${cleanName}" from archive.`, 'success');
  };

  return (
    <HopeDriveStudioViewer
      resource={activeResource}
      initialMode={initialMode}
      presentation="modal"
      user={user}
      isStaff={isStaff}
      canEditInCatalog={canEditInCatalog}
      aiConsentEnabled={aiConsentEnabled}
      onClose={onClose}
      onDownload={handleDownload}
      onSaveToGoogleDrive={() => void handleSaveToGoogleDrive()}
      exportingToGDrive={exportingToGDrive}
      onShareToChat={onShareToChat}
      onSaveTextEdit={handleSaveTextEdit}
      onExtractZipEntry={handleExtractZipEntry}
      notify={notify}
    />
  );
};

