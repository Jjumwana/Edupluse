import React from 'react';
import { Eraser, Highlighter } from 'lucide-react';
import { DOCUMENT_HIGHLIGHT_PALETTE } from '../../../lib/documentHighlights';
import { DocumentHighlightColor } from '../../../types/academic';

interface HighlightPaletteBarProps {
  activeColor: DocumentHighlightColor;
  onSelectColor: (color: DocumentHighlightColor) => void;
  highlightMode?: boolean;
  onToggleMode?: () => void;
  highlightCount?: number;
  onClearAll?: () => void;
  modeLabel?: string;
  compact?: boolean;
}

export const HighlightPaletteBar: React.FC<HighlightPaletteBarProps> = ({
  activeColor,
  onSelectColor,
  highlightMode,
  onToggleMode,
  highlightCount = 0,
  onClearAll,
  modeLabel = 'Highlight',
  compact = false,
}) => {
  return (
    <div className="inline-flex flex-wrap items-center gap-1 rounded-md border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-800/90 px-1.5 py-0.5">
      {onToggleMode && (
        <button
          type="button"
          onClick={onToggleMode}
          title={highlightMode ? 'Turn off Highlight Mode' : `Turn on ${modeLabel} Mode`}
          className={`inline-flex items-center gap-1 whitespace-nowrap rounded px-2 py-0.5 text-[11px] font-semibold transition ${
            highlightMode
              ? 'bg-amber-400/90 text-slate-950 shadow-2xs dark:bg-amber-400'
              : 'text-slate-700 hover:bg-slate-200/70 dark:text-slate-200 dark:hover:bg-slate-700'
          }`}
        >
          <Highlighter className="h-3 w-3" />
          {!compact && <span>{highlightMode ? `${modeLabel} On` : modeLabel}</span>}
        </button>
      )}

      {!onToggleMode && (
        <span className="inline-flex items-center gap-1 px-1 text-[10px] font-semibold text-slate-500 dark:text-slate-400">
          <Highlighter className="h-3 w-3" />
          {!compact && <span>Color</span>}
        </span>
      )}

      <div className="flex items-center gap-1 px-0.5">
        {DOCUMENT_HIGHLIGHT_PALETTE.map((opt) => {
          const isSelected = opt.id === activeColor;
          return (
            <button
              key={opt.id}
              type="button"
              onClick={() => onSelectColor(opt.id)}
              title={`Select ${opt.label}`}
              aria-label={`Select ${opt.label} highlighter`}
              style={{ backgroundColor: opt.swatchHex }}
              className={`h-3.5 w-3.5 rounded-full border transition ${
                isSelected
                  ? 'scale-110 border-slate-900 ring-2 ring-slate-900/30 dark:border-white dark:ring-white/40'
                  : 'border-slate-400/60 opacity-85 hover:opacity-100'
              }`}
            />
          );
        })}
      </div>

      {highlightCount > 0 && (
        <span className="rounded bg-white/90 dark:bg-slate-900 px-1.5 py-0.2 font-mono text-[10px] font-semibold text-slate-600 dark:text-slate-300 tabular-nums">
          {highlightCount}
        </span>
      )}

      {onClearAll && highlightCount > 0 && (
        <button
          type="button"
          onClick={onClearAll}
          title="Clear all saved highlights in this document"
          aria-label="Clear saved highlights"
          className="inline-flex items-center gap-0.5 rounded px-1 py-0.5 text-[10px] font-medium text-rose-600 hover:bg-rose-50 dark:text-rose-400 dark:hover:bg-rose-950/60"
        >
          <Eraser className="h-3 w-3" />
        </button>
      )}
    </div>
  );
};
