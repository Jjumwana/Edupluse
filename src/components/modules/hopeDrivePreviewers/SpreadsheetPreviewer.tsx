import React, { useEffect, useMemo, useState } from 'react';
import {
  ArrowUpDown,
  BarChart3,
  Columns2,
  Download,
  ExternalLink,
  FileSpreadsheet,
  Filter,
  Info,
  Plus,
  Save,
  Search,
  X,
} from 'lucide-react';
import {
  Bar,
  BarChart,
  CartesianGrid,
  Legend,
  Line,
  LineChart,
  ResponsiveContainer,
  Tooltip,
  XAxis,
  YAxis,
} from 'recharts';
import {
  exportWorkbookToXlsxArrayBuffer,
  ParsedWorkbookSheet,
  serializeSheetsToCsv,
} from '../../../lib/hopeDriveVault';
import { getHighlightStyle } from '../../../lib/documentHighlights';
import {
  DocumentHighlightColor,
  DocumentHighlightRecord,
  DriveResource,
} from '../../../types/academic';
import { HighlightPaletteBar } from './HighlightPaletteBar';

interface SpreadsheetPreviewerProps {
  resource: DriveResource;
  sheets: ParsedWorkbookSheet[];
  canEditSheet?: boolean;
  googleEmbedUrl?: string;
  originalEmbedAvailable?: boolean;
  highlights?: DocumentHighlightRecord[];
  onAddHighlight?: (input: {
    targetKind: 'sheet_cell';
    color: DocumentHighlightColor;
    targetKey: string;
    snippet?: string;
    existingId?: string;
  }) => Promise<void> | void;
  onRemoveHighlight?: (highlightId: string) => Promise<void> | void;
  onClearHighlights?: () => Promise<void> | void;
  onOpenGoogleEmbed?: () => void;
  onSaveWorkbook?: (nextSheets: ParsedWorkbookSheet[]) => Promise<void> | void;
}

const CHART_COLORS = ['#2563EB', '#10B981', '#F59E0B', '#EC4899'];

function escapeRegExp(str: string): string {
  return str.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
}

function colIndexToLetter(idx: number): string {
  let n = idx;
  let res = '';
  while (n >= 0) {
    res = String.fromCharCode((n % 26) + 65) + res;
    n = Math.floor(n / 26) - 1;
  }
  return res;
}

function renderHighlightedCell(cell: string, query: string) {
  const q = query.trim();
  if (!q || !cell) return cell;
  const parts = cell.split(new RegExp(`(${escapeRegExp(q)})`, 'gi'));
  return parts.map((part, idx) =>
    part.toLowerCase() === q.toLowerCase() ? (
      <mark key={idx} className="rounded bg-amber-200 px-0.5 text-slate-950 dark:bg-amber-400/80">
        {part}
      </mark>
    ) : (
      part
    )
  );
}

function matchesColumnFilter(cellValue: string, filterExpr: string): boolean {
  const expr = filterExpr.trim();
  if (!expr) return true;
  const numMatch = expr.match(/^(>=|<=|>|<|=)\s*(-?\d+(?:\.\d+)?)$/);
  if (numMatch) {
    const op = numMatch[1];
    const target = Number(numMatch[2]);
    const numericCell = Number(cellValue.replace(/[$€£¥%,\s]/g, ''));
    if (!Number.isFinite(numericCell) || cellValue.trim() === '') return false;
    if (op === '>') return numericCell > target;
    if (op === '>=') return numericCell >= target;
    if (op === '<') return numericCell < target;
    if (op === '<=') return numericCell <= target;
    return numericCell === target;
  }
  return cellValue.toLowerCase().includes(expr.toLowerCase());
}

export const SpreadsheetPreviewer: React.FC<SpreadsheetPreviewerProps> = ({
  resource,
  sheets,
  canEditSheet = false,
  googleEmbedUrl,
  originalEmbedAvailable = false,
  highlights = [],
  onAddHighlight,
  onRemoveHighlight,
  onClearHighlights,
  onOpenGoogleEmbed,
  onSaveWorkbook,
}) => {
  const [editableSheets, setEditableSheets] = useState<ParsedWorkbookSheet[]>(sheets);
  const [activeSheetIdx, setActiveSheetIdx] = useState(0);
  const [search, setSearch] = useState('');
  const [sortState, setSortState] = useState<{ colIdx: number; dir: 'asc' | 'desc' } | null>(null);
  const [colFilters, setColFilters] = useState<Record<number, string>>({});
  const [openFilterCol, setOpenFilterCol] = useState<number | null>(null);
  const [freezeFirstCol, setFreezeFirstCol] = useState(true);
  const [showInspector, setShowInspector] = useState(true);
  const [showChart, setShowChart] = useState(false);
  const [chartType, setChartType] = useState<'bar' | 'line'>('bar');
  const [selectedCell, setSelectedCell] = useState<{ row: number; col: number }>({ row: 0, col: 0 });
  const [editingCell, setEditingCell] = useState<{ row: number; col: number } | null>(null);
  const [formulaBarInput, setFormulaBarInput] = useState('');
  const [dirty, setDirty] = useState(false);
  const [savingSheet, setSavingSheet] = useState(false);
  const [activeHlColor, setActiveHlColor] = useState<DocumentHighlightColor>('yellow');

  useEffect(() => {
    setEditableSheets(sheets);
    setDirty(false);
    setActiveSheetIdx(0);
    setColFilters({});
  }, [sheets]);

  const safeSheetIdx = Math.min(activeSheetIdx, Math.max(0, editableSheets.length - 1));
  const currentSheet = editableSheets[safeSheetIdx] || { sheetName: 'Sheet1', headers: [], rows: [] };

  useEffect(() => {
    const r = selectedCell.row;
    const c = selectedCell.col;
    const f = currentSheet.formulas?.[r]?.[c];
    const v = currentSheet.rows?.[r]?.[c] ?? '';
    setFormulaBarInput(f || v);
  }, [currentSheet, selectedCell.col, selectedCell.row]);

  const indexedRows = useMemo(() => {
    const q = search.trim().toLowerCase();
    let list = currentSheet.rows.map((row, origIdx) => ({ row, origIdx }));
    if (q) {
      list = list.filter(({ row }) => row.some((cell) => cell.toLowerCase().includes(q)));
    }
    const activeFilterEntries = Object.entries(colFilters).filter(([, expr]) => expr.trim().length > 0);
    if (activeFilterEntries.length > 0) {
      list = list.filter(({ row }) =>
        activeFilterEntries.every(([cKey, expr]) => matchesColumnFilter(row[Number(cKey)] ?? '', expr))
      );
    }
    if (sortState) {
      const { colIdx, dir } = sortState;
      list = [...list].sort((a, b) => {
        const va = a.row[colIdx] ?? '';
        const vb = b.row[colIdx] ?? '';
        const na = Number(va.replace(/[%,$+\s]/g, ''));
        const nb = Number(vb.replace(/[%,$+\s]/g, ''));
        if (va !== '' && vb !== '' && Number.isFinite(na) && Number.isFinite(nb)) {
          return dir === 'asc' ? na - nb : nb - na;
        }
        return dir === 'asc' ? va.localeCompare(vb) : vb.localeCompare(va);
      });
    }
    return list;
  }, [currentSheet.rows, search, colFilters, sortState]);

  const numericSummaries = useMemo(() => {
    return currentSheet.headers.map((_, colIdx) => {
      let nonEmpty = 0;
      const nums: number[] = [];
      for (const { row } of indexedRows) {
        const raw = (row[colIdx] ?? '').trim();
        if (!raw) continue;
        nonEmpty += 1;
        const cleaned = raw.replace(/[$€£¥%,\s]/g, '');
        const parsed = Number(cleaned);
        if (cleaned !== '' && Number.isFinite(parsed)) {
          nums.push(parsed);
        }
      }
      if (nums.length === 0 || nums.length < Math.ceil(nonEmpty * 0.6)) {
        return null;
      }
      const sum = nums.reduce((acc, n) => acc + n, 0);
      return {
        count: nums.length,
        sum,
        avg: sum / nums.length,
        min: Math.min(...nums),
        max: Math.max(...nums),
      };
    });
  }, [currentSheet.headers, indexedRows]);

  const hasAnyNumericSummary = useMemo(
    () => numericSummaries.some(Boolean),
    [numericSummaries]
  );

  const chartNumericCols = useMemo(
    () =>
      currentSheet.headers
        .map((h, idx) => ({ name: h, idx, stat: numericSummaries[idx] }))
        .filter((x) => Boolean(x.stat))
        .slice(0, 4),
    [currentSheet.headers, numericSummaries]
  );

  const labelColIdx = useMemo(() => {
    const firstTextIdx = numericSummaries.findIndex((s) => s === null);
    return firstTextIdx >= 0 ? firstTextIdx : 0;
  }, [numericSummaries]);

  const chartData = useMemo(() => {
    return indexedRows.slice(0, 35).map(({ row, origIdx }) => {
      const point: Record<string, string | number> = {
        label: (row[labelColIdx] || `Row ${origIdx + 2}`).slice(0, 22),
      };
      chartNumericCols.forEach((col) => {
        const raw = (row[col.idx] ?? '').replace(/[$€£¥%,\s]/g, '');
        const n = Number(raw);
        point[col.name] = Number.isFinite(n) ? n : 0;
      });
      return point;
    });
  }, [indexedRows, labelColIdx, chartNumericCols]);

  const handleToggleSort = (colIdx: number) => {
    setSortState((prev) => {
      if (!prev || prev.colIdx !== colIdx) return { colIdx, dir: 'asc' };
      if (prev.dir === 'asc') return { colIdx, dir: 'desc' };
      return null;
    });
  };

  const commitCellEdit = (rowIdx: number, colIdx: number, nextInput: string) => {
    if (!canEditSheet) return;
    setEditableSheets((prev) =>
      prev.map((sh, sIdx) => {
        if (sIdx !== safeSheetIdx) return sh;
        const nextRows = sh.rows.map((r, rI) =>
          rI === rowIdx ? r.map((c, cI) => (cI === colIdx ? nextInput : c)) : r
        );
        const nextFormulas = sh.formulas
          ? sh.formulas.map((fRow, rI) =>
              rI === rowIdx
                ? fRow.map((f, cI) => (cI === colIdx ? (nextInput.startsWith('=') ? nextInput : '') : f))
                : fRow
            )
          : undefined;
        return { ...sh, rows: nextRows, ...(nextFormulas ? { formulas: nextFormulas } : {}) };
      })
    );
    setDirty(true);
    setEditingCell(null);
  };

  const handleAddRow = () => {
    if (!canEditSheet) return;
    setEditableSheets((prev) =>
      prev.map((sh, sIdx) =>
        sIdx === safeSheetIdx
          ? {
              ...sh,
              rows: [...sh.rows, sh.headers.map(() => '')],
            }
          : sh
      )
    );
    setDirty(true);
  };

  const handleAddColumn = () => {
    if (!canEditSheet) return;
    const nextColLetter = colIndexToLetter(currentSheet.headers.length);
    setEditableSheets((prev) =>
      prev.map((sh, sIdx) =>
        sIdx === safeSheetIdx
          ? {
              ...sh,
              headers: [...sh.headers, `Column ${nextColLetter}`],
              rows: sh.rows.map((r) => [...r, '']),
            }
          : sh
      )
    );
    setDirty(true);
  };

  const handleSaveChanges = async () => {
    if (!onSaveWorkbook) return;
    setSavingSheet(true);
    try {
      await onSaveWorkbook(editableSheets);
      setDirty(false);
    } finally {
      setSavingSheet(false);
    }
  };

  const handleExportCsv = () => {
    const filteredSheet: ParsedWorkbookSheet = {
      ...currentSheet,
      rows: indexedRows.map((x) => x.row),
    };
    const csvLines = serializeSheetsToCsv(filteredSheet);
    const blob = new Blob([csvLines], { type: 'text/csv;charset=utf-8' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = `${resource.title.replace(/\.[^.]+$/, '')}-${currentSheet.sheetName}.csv`;
    a.click();
    window.setTimeout(() => URL.revokeObjectURL(url), 1000);
  };

  const handleExportXlsx = () => {
    const buf = exportWorkbookToXlsxArrayBuffer(editableSheets);
    const blob = new Blob([buf], {
      type: 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',
    });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = `${resource.title.replace(/\.[^.]+$/, '')}.xlsx`;
    a.click();
    window.setTimeout(() => URL.revokeObjectURL(url), 1000);
  };

  const selectedCoord = `${colIndexToLetter(selectedCell.col)}${selectedCell.row + 2}`;
  const selectedVal = currentSheet.rows?.[selectedCell.row]?.[selectedCell.col] ?? '';
  const selectedFormula = currentSheet.formulas?.[selectedCell.row]?.[selectedCell.col] || '';
  const selectedFormat = currentSheet.numFormats?.[selectedCell.row]?.[selectedCell.col] || 'General';
  const selectedColStat = numericSummaries[selectedCell.col];
  const activeColFilterCount = Object.values(colFilters).filter((v) => v.trim()).length;

  const sheetHighlights = useMemo(
    () => highlights.filter((h) => h.targetKind === 'sheet_cell'),
    [highlights]
  );

  const cellHighlightMap = useMemo(() => {
    const map = new Map<string, DocumentHighlightRecord>();
    for (const h of sheetHighlights) {
      map.set(h.targetKey, h);
    }
    return map;
  }, [sheetHighlights]);

  const selectedCellKey = `${currentSheet.sheetName}!${selectedCoord}`;
  const selectedCellHighlight = cellHighlightMap.get(selectedCellKey);

  const handleToggleCellHighlight = (color: DocumentHighlightColor) => {
    setActiveHlColor(color);
    if (!onAddHighlight) return;
    if (selectedCellHighlight?.color === color && onRemoveHighlight) {
      void onRemoveHighlight(selectedCellHighlight.id);
      return;
    }
    void onAddHighlight({
      targetKind: 'sheet_cell',
      color,
      targetKey: selectedCellKey,
      snippet: `${selectedCoord}: ${selectedVal || '(empty)'}`.slice(0, 200),
      existingId: selectedCellHighlight?.id,
    });
  };

  return (
    <div className="flex h-full flex-col bg-slate-50 dark:bg-slate-950">
      {/* Spreadsheet Toolbar & Sheet Tabs */}
      <div className="flex flex-wrap items-center justify-between gap-2 border-b border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 px-4 py-2 text-xs">
        <div className="flex flex-wrap items-center gap-1.5">
          <span className="inline-flex items-center gap-1 whitespace-nowrap shrink-0 rounded-md bg-emerald-50 dark:bg-emerald-950/60 px-2 py-1 text-[11px] font-bold text-emerald-700 dark:text-emerald-300 border border-emerald-200 dark:border-emerald-800">
            <FileSpreadsheet className="h-3.5 w-3.5" />
            <span>Workbook</span>
          </span>
          {editableSheets.map((s, idx) => (
            <button
              key={s.sheetName + idx}
              type="button"
              onClick={() => {
                setActiveSheetIdx(idx);
                setSortState(null);
                setColFilters({});
                setSelectedCell({ row: 0, col: 0 });
              }}
              className={`whitespace-nowrap shrink-0 rounded-md border px-2.5 py-1 text-[11px] font-semibold transition ${
                safeSheetIdx === idx
                  ? 'border-blue-600 bg-blue-50 dark:bg-blue-950/60 text-blue-700 dark:text-blue-300'
                  : 'border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900 text-slate-600 dark:text-slate-300 hover:bg-slate-50 dark:hover:bg-slate-800'
              }`}
            >
              {s.sheetName}
            </button>
          ))}
        </div>

        <div className="flex flex-wrap items-center gap-1.5">
          <div className="relative flex items-center">
            <Search className="pointer-events-none absolute left-2 h-3 w-3 text-slate-400" />
            <input
              value={search}
              onChange={(e) => setSearch(e.target.value)}
              placeholder="Search grid..."
              className="h-7 w-32 sm:w-40 rounded-md border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-950 pl-6 pr-6 text-[11px] text-slate-800 dark:text-slate-100 outline-none focus:border-blue-600 focus:bg-white dark:focus:bg-slate-900"
            />
            {search && (
              <button
                type="button"
                aria-label="Clear search"
                onClick={() => setSearch('')}
                className="absolute right-1.5 text-slate-400 hover:text-slate-700 dark:hover:text-slate-200"
              >
                <X className="h-3 w-3" />
              </button>
            )}
          </div>

          {activeColFilterCount > 0 && (
            <button
              type="button"
              onClick={() => setColFilters({})}
              className="inline-flex items-center gap-1 whitespace-nowrap rounded-md border border-amber-300 bg-amber-50 px-2 py-1 text-[11px] font-semibold text-amber-800 dark:border-amber-800 dark:bg-amber-950/60 dark:text-amber-300"
            >
              <X className="h-3 w-3" />
              <span>Clear {activeColFilterCount} Filter</span>
            </button>
          )}

          <button
            type="button"
            onClick={() => setFreezeFirstCol((v) => !v)}
            className={`inline-flex items-center gap-1 whitespace-nowrap rounded-md border px-2 py-1 text-[11px] font-semibold transition ${
              freezeFirstCol
                ? 'border-blue-600 bg-blue-50 dark:bg-blue-950/60 text-blue-700 dark:text-blue-300'
                : 'border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900 text-slate-600 dark:text-slate-300'
            }`}
          >
            <Columns2 className="h-3 w-3" />
            <span>Freeze Col A</span>
          </button>

          {chartNumericCols.length > 0 && (
            <button
              type="button"
              onClick={() => setShowChart((v) => !v)}
              className={`inline-flex items-center gap-1 whitespace-nowrap rounded-md border px-2 py-1 text-[11px] font-semibold transition ${
                showChart
                  ? 'border-indigo-600 bg-indigo-50 dark:bg-indigo-950/60 text-indigo-700 dark:text-indigo-300'
                  : 'border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900 text-slate-600 dark:text-slate-300'
              }`}
            >
              <BarChart3 className="h-3 w-3" />
              <span>Chart</span>
            </button>
          )}

          {onAddHighlight && (
            <HighlightPaletteBar
              activeColor={selectedCellHighlight?.color || activeHlColor}
              onSelectColor={handleToggleCellHighlight}
              highlightCount={sheetHighlights.length}
              onClearAll={onClearHighlights ? () => void onClearHighlights() : undefined}
              modeLabel="Cell Color"
              compact
            />
          )}

          <button
            type="button"
            onClick={() => setShowInspector((v) => !v)}
            className={`inline-flex items-center gap-1 whitespace-nowrap rounded-md border px-2 py-1 text-[11px] font-semibold transition ${
              showInspector
                ? 'border-slate-700 bg-slate-100 dark:bg-slate-800 text-slate-900 dark:text-slate-100'
                : 'border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900 text-slate-600 dark:text-slate-300'
            }`}
          >
            <Info className="h-3 w-3" />
            <span>Inspector</span>
          </button>

          {canEditSheet && (
            <>
              <button
                type="button"
                onClick={handleAddRow}
                className="inline-flex items-center gap-1 whitespace-nowrap rounded-md border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900 px-2 py-1 text-[11px] font-semibold text-slate-700 dark:text-slate-200 hover:bg-slate-50"
              >
                <Plus className="h-3 w-3" />
                <span>Row</span>
              </button>
              <button
                type="button"
                onClick={handleAddColumn}
                className="inline-flex items-center gap-1 whitespace-nowrap rounded-md border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900 px-2 py-1 text-[11px] font-semibold text-slate-700 dark:text-slate-200 hover:bg-slate-50"
              >
                <Plus className="h-3 w-3" />
                <span>Col</span>
              </button>
              {onSaveWorkbook && (
                <button
                  type="button"
                  disabled={!dirty || savingSheet}
                  onClick={() => void handleSaveChanges()}
                  className="inline-flex items-center gap-1 whitespace-nowrap rounded-md bg-emerald-600 px-2.5 py-1 text-[11px] font-semibold text-white hover:bg-emerald-700 disabled:opacity-45"
                >
                  <Save className="h-3 w-3" />
                  <span>{savingSheet ? 'Saving...' : dirty ? 'Save XLSX' : 'Saved'}</span>
                </button>
              )}
            </>
          )}

          {(googleEmbedUrl || originalEmbedAvailable) && onOpenGoogleEmbed && (
            <button
              type="button"
              onClick={onOpenGoogleEmbed}
              className="inline-flex items-center gap-1 whitespace-nowrap rounded-md border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900 px-2 py-1 text-[11px] font-semibold text-blue-600 dark:text-blue-400 hover:bg-slate-50"
            >
              <ExternalLink className="h-3 w-3" />
              <span>{googleEmbedUrl ? 'Google Sheets' : 'Original App Embed'}</span>
            </button>
          )}

          <button
            type="button"
            onClick={handleExportXlsx}
            className="inline-flex items-center gap-1 whitespace-nowrap shrink-0 rounded-md border border-emerald-600 bg-emerald-600 px-2.5 py-1 text-[11px] font-semibold text-white hover:bg-emerald-700"
          >
            <Download className="h-3 w-3" />
            <span>XLSX</span>
          </button>
          <button
            type="button"
            onClick={handleExportCsv}
            className="inline-flex items-center gap-1 whitespace-nowrap shrink-0 rounded-md border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900 px-2 py-1 text-[11px] font-semibold text-slate-700 dark:text-slate-200 hover:bg-slate-50 dark:hover:bg-slate-800"
          >
            <Download className="h-3 w-3" />
            <span>CSV</span>
          </button>
        </div>
      </div>

      {/* Excel Formula Bar (fx) */}
      <div className="flex flex-wrap items-center gap-2 border-b border-slate-200 dark:border-slate-800 bg-slate-50/90 dark:bg-slate-900/95 px-4 py-1.5 text-xs">
        <span className="inline-flex min-w-[52px] items-center justify-center rounded border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-800 px-2 py-0.5 font-mono text-[11px] font-bold text-slate-800 dark:text-slate-100 tabular-nums">
          {selectedCoord}
        </span>
        <span className="font-serif text-xs font-bold italic text-blue-600 dark:text-blue-400">
          fx
        </span>
        <form
          onSubmit={(e) => {
            e.preventDefault();
            if (canEditSheet) commitCellEdit(selectedCell.row, selectedCell.col, formulaBarInput);
          }}
          className="min-w-0 flex-1 flex items-center gap-2"
        >
          <input
            value={formulaBarInput}
            readOnly={!canEditSheet}
            onChange={(e) => setFormulaBarInput(e.target.value)}
            onBlur={() => {
              if (canEditSheet && formulaBarInput !== (selectedFormula || selectedVal)) {
                commitCellEdit(selectedCell.row, selectedCell.col, formulaBarInput);
              }
            }}
            placeholder={canEditSheet ? 'Enter value or formula (=SUM(...))' : 'Read-only formula / value'}
            className="w-full rounded border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-950 px-2.5 py-1 font-mono text-[11px] text-slate-800 dark:text-slate-100 outline-none focus:border-blue-600"
          />
        </form>
        <span className="hidden sm:inline-block whitespace-nowrap font-mono text-[10px] text-slate-500 dark:text-slate-400 tabular-nums">
          {indexedRows.length} rows × {currentSheet.headers.length} cols
        </span>
      </div>

      {/* Instant Chart Visualizer Panel */}
      {showChart && chartNumericCols.length > 0 && (
        <div className="border-b border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 p-4">
          <div className="mb-2 flex flex-wrap items-center justify-between gap-2">
            <div className="flex items-center gap-2 text-xs font-bold text-slate-800 dark:text-slate-100">
              <BarChart3 className="h-4 w-4 text-indigo-600 dark:text-indigo-400" />
              <span>Instant Numeric Chart ({chartData.length} plotted rows)</span>
            </div>
            <div className="flex items-center gap-1">
              <button
                type="button"
                onClick={() => setChartType('bar')}
                className={`rounded px-2.5 py-1 text-[11px] font-semibold ${
                  chartType === 'bar'
                    ? 'bg-indigo-600 text-white'
                    : 'bg-slate-100 text-slate-600 dark:bg-slate-800 dark:text-slate-300'
                }`}
              >
                Bar Chart
              </button>
              <button
                type="button"
                onClick={() => setChartType('line')}
                className={`rounded px-2.5 py-1 text-[11px] font-semibold ${
                  chartType === 'line'
                    ? 'bg-indigo-600 text-white'
                    : 'bg-slate-100 text-slate-600 dark:bg-slate-800 dark:text-slate-300'
                }`}
              >
                Line Chart
              </button>
            </div>
          </div>
          <div className="h-52 w-full">
            <ResponsiveContainer width="100%" height="100%">
              {chartType === 'line' ? (
                <LineChart data={chartData}>
                  <CartesianGrid strokeDasharray="3 3" stroke="#e2e8f0" />
                  <XAxis dataKey="label" tick={{ fontSize: 10 }} />
                  <YAxis tick={{ fontSize: 10 }} />
                  <Tooltip />
                  <Legend wrapperStyle={{ fontSize: 11 }} />
                  {chartNumericCols.map((col, idx) => (
                    <Line
                      key={col.name}
                      type="monotone"
                      dataKey={col.name}
                      stroke={CHART_COLORS[idx % CHART_COLORS.length]}
                      strokeWidth={2}
                      dot={{ r: 2.5 }}
                    />
                  ))}
                </LineChart>
              ) : (
                <BarChart data={chartData}>
                  <CartesianGrid strokeDasharray="3 3" stroke="#e2e8f0" />
                  <XAxis dataKey="label" tick={{ fontSize: 10 }} />
                  <YAxis tick={{ fontSize: 10 }} />
                  <Tooltip />
                  <Legend wrapperStyle={{ fontSize: 11 }} />
                  {chartNumericCols.map((col, idx) => (
                    <Bar
                      key={col.name}
                      dataKey={col.name}
                      fill={CHART_COLORS[idx % CHART_COLORS.length]}
                      radius={[4, 4, 0, 0]}
                    />
                  ))}
                </BarChart>
              )}
            </ResponsiveContainer>
          </div>
        </div>
      )}

      {/* Main Split: Data Grid + Optional Cell Inspector */}
      <div className="flex min-h-0 flex-1 overflow-hidden">
        <div className="flex-1 overflow-auto p-4">
          <div className="overflow-auto rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 shadow-xs max-h-full">
            <table className="w-full border-collapse text-left text-xs">
              <thead className="sticky top-0 z-20 bg-slate-50 dark:bg-slate-800/95">
                <tr>
                  <th className="sticky left-0 z-30 w-10 border-b border-r border-slate-200 dark:border-slate-700 bg-slate-100 dark:bg-slate-800 px-2.5 py-2 text-center font-mono text-[10px] font-semibold text-slate-500">
                    #
                  </th>
                  {currentSheet.headers.map((header, idx) => {
                    const isSorted = sortState?.colIdx === idx;
                    const hasFilter = Boolean((colFilters[idx] || '').trim());
                    const stickyCol = freezeFirstCol && idx === 0;
                    return (
                      <th
                        key={`${header}-${idx}`}
                        style={{ minWidth: `${currentSheet.colWidths?.[idx] || 132}px` }}
                        className={`${
                          stickyCol
                            ? 'sticky left-10 z-20 bg-slate-100 dark:bg-slate-800'
                            : ''
                        } relative border-b border-r border-slate-200 dark:border-slate-700 px-2.5 py-2 font-semibold text-slate-800 dark:text-slate-100 last:border-r-0`}
                      >
                        <div className="flex items-center justify-between gap-1.5">
                          <button
                            type="button"
                            onClick={() => handleToggleSort(idx)}
                            className="flex min-w-0 flex-1 items-center gap-1.5 text-left hover:text-blue-700 dark:hover:text-blue-300"
                          >
                            <span className="font-mono text-[10px] text-slate-400">
                              {colIndexToLetter(idx)}
                            </span>
                            <span className="truncate">{header}</span>
                            <ArrowUpDown
                              className={`h-3 w-3 shrink-0 ${
                                isSorted ? 'text-blue-600 dark:text-blue-400' : 'text-slate-400'
                              }`}
                            />
                          </button>
                          <button
                            type="button"
                            onClick={() => setOpenFilterCol((prev) => (prev === idx ? null : idx))}
                            title={`Filter ${header}`}
                            className={`rounded p-1 transition ${
                              hasFilter
                                ? 'bg-amber-100 text-amber-800 dark:bg-amber-900/60 dark:text-amber-200'
                                : 'text-slate-400 hover:bg-slate-200 dark:hover:bg-slate-700'
                            }`}
                          >
                            <Filter className="h-3 w-3" />
                          </button>
                        </div>
                        {openFilterCol === idx && (
                          <div className="mt-1.5 flex items-center gap-1 rounded-md border border-slate-300 bg-white p-1 dark:border-slate-600 dark:bg-slate-900">
                            <input
                              autoFocus
                              value={colFilters[idx] || ''}
                              onChange={(e) =>
                                setColFilters((prev) => ({ ...prev, [idx]: e.target.value }))
                              }
                              placeholder="text or >50"
                              className="w-full bg-transparent px-1 text-[11px] font-normal text-slate-900 outline-none dark:text-slate-100"
                            />
                            {colFilters[idx] && (
                              <button
                                type="button"
                                onClick={() => setColFilters((prev) => ({ ...prev, [idx]: '' }))}
                                className="text-slate-400 hover:text-slate-700"
                              >
                                <X className="h-3 w-3" />
                              </button>
                            )}
                          </div>
                        )}
                      </th>
                    );
                  })}
                </tr>
              </thead>
              <tbody>
                {indexedRows.length === 0 ? (
                  <tr>
                    <td
                      colSpan={Math.max(1, currentSheet.headers.length + 1)}
                      className="px-4 py-8 text-center text-xs text-slate-500 dark:text-slate-400"
                    >
                      No matching rows found in &ldquo;{currentSheet.sheetName}&rdquo;.
                    </td>
                  </tr>
                ) : (
                  indexedRows.map(({ row, origIdx }, viewIdx) => (
                    <tr
                      key={origIdx}
                      className="border-b border-slate-100 dark:border-slate-800 hover:bg-blue-50/40 dark:hover:bg-blue-950/30 last:border-b-0"
                    >
                      <td className="sticky left-0 z-10 border-r border-slate-200 dark:border-slate-800 bg-slate-50 dark:bg-slate-900 px-2.5 py-2 text-center font-mono text-[10px] text-slate-400 tabular-nums">
                        {viewIdx + 1}
                      </td>
                      {currentSheet.headers.map((_, cIdx) => {
                        const isSelected = selectedCell.row === origIdx && selectedCell.col === cIdx;
                        const isEditing = editingCell?.row === origIdx && editingCell?.col === cIdx;
                        const hasFormula = Boolean(currentSheet.formulas?.[origIdx]?.[cIdx]);
                        const stickyCol = freezeFirstCol && cIdx === 0;
                        const cellCoord = `${colIndexToLetter(cIdx)}${origIdx + 2}`;
                        const cellHl = cellHighlightMap.get(`${currentSheet.sheetName}!${cellCoord}`);
                        const cellHlStyle = cellHl ? getHighlightStyle(cellHl.color) : null;
                        return (
                          <td
                            key={cIdx}
                            onClick={() => setSelectedCell({ row: origIdx, col: cIdx })}
                            onDoubleClick={() => {
                              if (canEditSheet) setEditingCell({ row: origIdx, col: cIdx });
                            }}
                            style={
                              cellHlStyle
                                ? { boxShadow: `inset 3px 0 0 ${cellHlStyle.borderCss}` }
                                : undefined
                            }
                            className={`${
                              cellHlStyle
                                ? `${cellHlStyle.cellClass} ${stickyCol ? 'sticky left-10 z-10 font-medium' : ''}`
                                : stickyCol
                                ? 'sticky left-10 z-10 bg-slate-50/95 dark:bg-slate-900/95 font-medium'
                                : ''
                            } ${
                              isSelected
                                ? 'ring-2 ring-inset ring-blue-600' + (cellHlStyle ? '' : ' bg-blue-50/50 dark:bg-blue-950/40')
                                : ''
                            } max-w-[280px] cursor-pointer border-r border-slate-100 dark:border-slate-800 px-3 py-2 text-slate-700 dark:text-slate-200 last:border-r-0 [overflow-wrap:break-word] tabular-nums`}
                          >
                            {isEditing ? (
                              <input
                                autoFocus
                                defaultValue={currentSheet.formulas?.[origIdx]?.[cIdx] || row[cIdx] || ''}
                                onBlur={(e) => commitCellEdit(origIdx, cIdx, e.target.value)}
                                onKeyDown={(e) => {
                                  if (e.key === 'Enter') {
                                    commitCellEdit(origIdx, cIdx, e.currentTarget.value);
                                  } else if (e.key === 'Escape') {
                                    setEditingCell(null);
                                  }
                                }}
                                className="w-full rounded border border-blue-500 bg-white px-1.5 py-0.5 font-mono text-xs text-slate-900 outline-none dark:bg-slate-950 dark:text-slate-100"
                              />
                            ) : (
                              <div className="flex items-center justify-between gap-1">
                                <span>{renderHighlightedCell(row[cIdx] ?? '', search)}</span>
                                {hasFormula && (
                                  <span className="font-mono text-[9px] font-bold text-blue-600 dark:text-blue-400">
                                    fx
                                  </span>
                                )}
                              </div>
                            )}
                          </td>
                        );
                      })}
                    </tr>
                  ))
                )}
              </tbody>
              {hasAnyNumericSummary && indexedRows.length > 0 && (
                <tfoot className="border-t-2 border-slate-200 bg-slate-50/95 font-mono text-[11px] dark:border-slate-700 dark:bg-slate-800/80">
                  <tr>
                    <td className="sticky left-0 z-10 border-r border-slate-200 bg-slate-100 px-2.5 py-2 text-center font-bold text-slate-500 dark:border-slate-700 dark:bg-slate-800 dark:text-slate-400">
                      Σ
                    </td>
                    {numericSummaries.map((stat, idx) => (
                      <td
                        key={idx}
                        className="border-r border-slate-200 px-3 py-2 text-slate-700 last:border-r-0 tabular-nums dark:border-slate-700 dark:text-slate-200"
                      >
                        {stat ? (
                          <div className="space-y-0.5">
                            <div>
                              <span className="text-slate-400">Sum:</span>{' '}
                              <strong>{stat.sum.toLocaleString(undefined, { maximumFractionDigits: 2 })}</strong>
                            </div>
                            <div className="text-[10px] text-slate-500 dark:text-slate-400">
                              Avg {stat.avg.toLocaleString(undefined, { maximumFractionDigits: 2 })} · n={stat.count}
                            </div>
                          </div>
                        ) : (
                          <span className="text-[10px] text-slate-400">—</span>
                        )}
                      </td>
                    ))}
                  </tr>
                </tfoot>
              )}
            </table>
          </div>
        </div>

        {/* Collapsible Cell Inspector Side Panel */}
        {showInspector && (
          <aside className="hidden w-64 shrink-0 overflow-y-auto border-l border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 p-4 text-xs lg:block">
            <div className="mb-3 flex items-center justify-between border-b border-slate-100 dark:border-slate-800 pb-2">
              <span className="font-display text-xs font-bold text-slate-900 dark:text-slate-100">
                Cell Inspector · {selectedCoord}
              </span>
              <button
                type="button"
                onClick={() => setShowInspector(false)}
                className="text-slate-400 hover:text-slate-700"
              >
                <X className="h-3.5 w-3.5" />
              </button>
            </div>
            <div className="space-y-3">
              <div>
                <div className="text-[10px] font-bold uppercase tracking-wider text-slate-400">Column</div>
                <div className="mt-0.5 font-semibold text-slate-800 dark:text-slate-200">
                  {currentSheet.headers[selectedCell.col] || '—'}
                </div>
              </div>
              <div>
                <div className="text-[10px] font-bold uppercase tracking-wider text-slate-400">Display Value</div>
                <div className="mt-0.5 rounded-lg border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-950 p-2 font-mono text-[11px] text-slate-800 dark:text-slate-100 [overflow-wrap:break-word]">
                  {selectedVal || '(empty)'}
                </div>
              </div>
              {selectedFormula && (
                <div>
                  <div className="text-[10px] font-bold uppercase tracking-wider text-blue-600 dark:text-blue-400">
                    Excel Formula
                  </div>
                  <div className="mt-0.5 rounded-lg border border-blue-200 dark:border-blue-900/60 bg-blue-50/70 dark:bg-blue-950/30 p-2 font-mono text-[11px] text-blue-800 dark:text-blue-200">
                    {selectedFormula}
                  </div>
                </div>
              )}
              <div>
                <div className="text-[10px] font-bold uppercase tracking-wider text-slate-400">Number Format</div>
                <div className="mt-0.5 font-mono text-[11px] text-slate-600 dark:text-slate-300">
                  {selectedFormat}
                </div>
              </div>

              {onAddHighlight && (
                <div>
                  <div className="text-[10px] font-bold uppercase tracking-wider text-slate-400">
                    Cell Highlight ({selectedCoord})
                  </div>
                  <div className="mt-1.5 flex flex-wrap items-center gap-1.5">
                    <HighlightPaletteBar
                      activeColor={selectedCellHighlight?.color || activeHlColor}
                      onSelectColor={handleToggleCellHighlight}
                      compact
                    />
                    {selectedCellHighlight && onRemoveHighlight && (
                      <button
                        type="button"
                        onClick={() => void onRemoveHighlight(selectedCellHighlight.id)}
                        className="rounded border border-slate-200 px-2 py-0.5 text-[10px] font-semibold text-rose-600 hover:bg-rose-50 dark:border-slate-700 dark:text-rose-400 dark:hover:bg-rose-950/50"
                      >
                        Clear
                      </button>
                    )}
                  </div>
                </div>
              )}

              {selectedColStat && (
                <div className="rounded-xl border border-slate-200 dark:border-slate-800 bg-slate-50/70 dark:bg-slate-950/70 p-3 space-y-1.5">
                  <div className="text-[10px] font-bold uppercase tracking-wider text-slate-500">
                    Column Statistics
                  </div>
                  <div className="flex justify-between font-mono text-[11px] tabular-nums">
                    <span className="text-slate-500">Count</span>
                    <span className="font-semibold text-slate-800 dark:text-slate-100">{selectedColStat.count}</span>
                  </div>
                  <div className="flex justify-between font-mono text-[11px] tabular-nums">
                    <span className="text-slate-500">Sum</span>
                    <span className="font-semibold text-slate-800 dark:text-slate-100">
                      {selectedColStat.sum.toLocaleString(undefined, { maximumFractionDigits: 2 })}
                    </span>
                  </div>
                  <div className="flex justify-between font-mono text-[11px] tabular-nums">
                    <span className="text-slate-500">Avg</span>
                    <span className="font-semibold text-slate-800 dark:text-slate-100">
                      {selectedColStat.avg.toLocaleString(undefined, { maximumFractionDigits: 2 })}
                    </span>
                  </div>
                  <div className="flex justify-between font-mono text-[11px] tabular-nums">
                    <span className="text-slate-500">Min / Max</span>
                    <span className="font-semibold text-slate-800 dark:text-slate-100">
                      {selectedColStat.min} / {selectedColStat.max}
                    </span>
                  </div>
                </div>
              )}
            </div>
          </aside>
        )}
      </div>
    </div>
  );
};
