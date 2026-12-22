import React from 'react';
import { Sparkles, Lightbulb, Info } from 'lucide-react';
import { InlineSegment, parseFormattedAiBlocks } from '../lib/aiFormat';

interface FormattedAiResponseProps {
  text: string;
  className?: string;
  tone?: 'light' | 'dark' | 'auto';
  compact?: boolean;
}

function renderSegments(segments: InlineSegment[], isDark: boolean) {
  return segments.map((seg, idx) => {
    if (seg.type === 'highlight') {
      return (
        <mark
          key={idx}
          className={
            isDark
              ? 'inline rounded-md bg-amber-400/20 px-1.5 py-0.5 font-semibold text-amber-200 ring-1 ring-amber-400/35'
              : 'inline rounded-md bg-amber-200/75 px-1.5 py-0.5 font-semibold text-slate-900 ring-1 ring-amber-300/80'
          }
        >
          {seg.text}
        </mark>
      );
    }
    if (seg.type === 'bold') {
      return (
        <strong
          key={idx}
          className={isDark ? 'font-bold text-white' : 'font-bold text-slate-900'}
        >
          {seg.text}
        </strong>
      );
    }
    if (seg.type === 'italic') {
      return (
        <em
          key={idx}
          className={isDark ? 'italic text-slate-200' : 'italic text-slate-700'}
        >
          {seg.text}
        </em>
      );
    }
    if (seg.type === 'code') {
      return (
        <code
          key={idx}
          className={
            isDark
              ? 'mx-0.5 rounded-md bg-slate-800 px-1.5 py-0.5 font-mono text-[0.88em] text-teal-200 ring-1 ring-slate-700'
              : 'mx-0.5 rounded-md bg-slate-100 px-1.5 py-0.5 font-mono text-[0.88em] text-teal-800 ring-1 ring-slate-200'
          }
        >
          {seg.text}
        </code>
      );
    }
    return <React.Fragment key={idx}>{seg.text}</React.Fragment>;
  });
}

export const FormattedAiResponse: React.FC<FormattedAiResponseProps> = ({
  text,
  className = '',
  tone = 'light',
  compact = false,
}) => {
  const isDark = tone === 'dark';
  const blocks = React.useMemo(() => parseFormattedAiBlocks(text), [text]);

  if (!blocks.length) return null;

  return (
    <div
      className={`${compact ? 'space-y-3 text-[13.5px] leading-relaxed' : 'space-y-4 text-[14.5px] leading-[1.7]'} ${
        isDark ? 'text-slate-100' : 'text-slate-700'
      } ${className}`}
    >
      {blocks.map((block, bIdx) => {
        if (block.type === 'divider') {
          return (
            <hr
              key={bIdx}
              className={isDark ? 'my-4 border-slate-700/70' : 'my-4 border-slate-200'}
            />
          );
        }

        if (block.type === 'heading') {
          const headingSize =
            block.level === 1
              ? 'text-base sm:text-[17px]'
              : block.level === 2
                ? 'text-[15px]'
                : 'text-[14px]';
          return (
            <div
              key={bIdx}
              className={`pt-2 first:pt-0 ${
                bIdx > 0 ? (isDark ? 'border-t border-slate-800/80 pt-4' : 'border-t border-slate-100 pt-4') : ''
              }`}
            >
              <h4
                className={`flex items-center gap-2 font-bold tracking-tight ${headingSize} ${
                  isDark ? 'text-teal-300' : 'text-slate-900'
                }`}
              >
                <span
                  className={`inline-block h-4 w-1 shrink-0 rounded-full ${
                    isDark ? 'bg-teal-400' : 'bg-teal-600'
                  }`}
                />
                <span>{renderSegments(block.segments, isDark)}</span>
              </h4>
            </div>
          );
        }

        if (block.type === 'callout') {
          const Icon =
            block.tone === 'tip' ? Lightbulb : block.tone === 'note' ? Info : Sparkles;
          const cardClasses =
            block.tone === 'tip'
              ? isDark
                ? 'border-emerald-500/35 bg-emerald-500/10 text-emerald-100'
                : 'border-emerald-200 bg-emerald-50/85 text-emerald-950'
              : block.tone === 'note'
                ? isDark
                  ? 'border-sky-500/35 bg-sky-500/10 text-sky-100'
                  : 'border-sky-200 bg-sky-50/85 text-sky-950'
                : isDark
                  ? 'border-amber-400/35 bg-amber-400/10 text-amber-100'
                  : 'border-amber-200 bg-amber-50/90 text-slate-900';

          return (
            <div
              key={bIdx}
              className={`rounded-xl border px-4 py-3 shadow-xs ${cardClasses}`}
            >
              <div className="flex items-start gap-2.5">
                <Icon
                  className={`mt-0.5 h-4 w-4 shrink-0 ${
                    block.tone === 'tip'
                      ? isDark
                        ? 'text-emerald-300'
                        : 'text-emerald-600'
                      : block.tone === 'note'
                        ? isDark
                          ? 'text-sky-300'
                          : 'text-sky-600'
                        : isDark
                          ? 'text-amber-300'
                          : 'text-amber-600'
                  }`}
                />
                <div className="min-w-0 flex-1 leading-relaxed">
                  {block.label && (
                    <span className="mr-1.5 font-bold uppercase tracking-wide text-[11px] opacity-90">
                      {block.label}:
                    </span>
                  )}
                  <span>{renderSegments(block.segments, isDark)}</span>
                </div>
              </div>
            </div>
          );
        }

        if (block.type === 'paragraph') {
          return (
            <p key={bIdx} className="leading-[1.72]">
              {renderSegments(block.segments, isDark)}
            </p>
          );
        }

        if (block.type === 'bullet-list') {
          return (
            <ul key={bIdx} className="space-y-2.5 pl-1">
              {block.items.map((item, idx) => (
                <li key={idx} className="flex items-start gap-2.5">
                  <span
                    className={`mt-[0.58em] h-1.5 w-1.5 shrink-0 rounded-full ${
                      isDark ? 'bg-teal-400' : 'bg-teal-600'
                    }`}
                  />
                  <span className="min-w-0 flex-1 leading-[1.68]">
                    {renderSegments(item, isDark)}
                  </span>
                </li>
              ))}
            </ul>
          );
        }

        if (block.type === 'numbered-list') {
          return (
            <ol key={bIdx} className="space-y-2.5 pl-0.5">
              {block.items.map((item, idx) => (
                <li key={idx} className="flex items-start gap-3">
                  <span
                    className={`mt-0.5 inline-flex h-5 min-w-5 shrink-0 items-center justify-center rounded-md px-1 text-[11px] font-bold tabular-nums ${
                      isDark
                        ? 'bg-teal-500/20 text-teal-300 ring-1 ring-teal-400/30'
                        : 'bg-teal-50 text-teal-700 ring-1 ring-teal-200'
                    }`}
                  >
                    {item.num}
                  </span>
                  <span className="min-w-0 flex-1 leading-[1.68]">
                    {renderSegments(item.segments, isDark)}
                  </span>
                </li>
              ))}
            </ol>
          );
        }

        if (block.type === 'quote') {
          return (
            <blockquote
              key={bIdx}
              className={`rounded-xl border px-4 py-3 italic ${
                isDark
                  ? 'border-teal-500/35 bg-slate-800/60 text-slate-200'
                  : 'border-teal-200 bg-teal-50/45 text-slate-700'
              }`}
            >
              {renderSegments(block.segments, isDark)}
            </blockquote>
          );
        }

        if (block.type === 'code') {
          return (
            <div
              key={bIdx}
              className={`overflow-x-auto rounded-xl border ${
                isDark
                  ? 'border-slate-700 bg-slate-950/90 text-slate-100'
                  : 'border-slate-200 bg-slate-900 text-slate-100'
              }`}
            >
              {block.language && (
                <div className="border-b border-slate-800 px-3.5 py-1.5 text-[11px] font-semibold uppercase tracking-wider text-slate-400">
                  {block.language}
                </div>
              )}
              <pre className="p-3.5 font-mono text-xs leading-relaxed whitespace-pre-wrap">
                {block.content}
              </pre>
            </div>
          );
        }

        if (block.type === 'table') {
          return (
            <div
              key={bIdx}
              className={`overflow-x-auto rounded-xl border ${
                isDark ? 'border-slate-700 bg-slate-900/60' : 'border-slate-200 bg-white'
              }`}
            >
              <table className="w-full border-collapse text-left text-xs">
                <thead>
                  <tr
                    className={
                      isDark ? 'bg-slate-800/90 text-slate-200' : 'bg-slate-50 text-slate-800'
                    }
                  >
                    {block.headers.map((head, hIdx) => (
                      <th
                        key={hIdx}
                        className={`border-b px-3.5 py-2.5 font-bold ${
                          isDark ? 'border-slate-700' : 'border-slate-200'
                        }`}
                      >
                        {renderSegments(head, isDark)}
                      </th>
                    ))}
                  </tr>
                </thead>
                <tbody>
                  {block.rows.map((row, rIdx) => (
                    <tr
                      key={rIdx}
                      className={
                        isDark
                          ? 'border-b border-slate-800 last:border-b-0'
                          : 'border-b border-slate-100 last:border-b-0'
                      }
                    >
                      {row.map((cell, cIdx) => (
                        <td key={cIdx} className="px-3.5 py-2.5 align-top leading-relaxed">
                          {renderSegments(cell, isDark)}
                        </td>
                      ))}
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          );
        }

        return null;
      })}
    </div>
  );
};
