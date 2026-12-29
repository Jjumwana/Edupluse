import React, { useMemo, useState } from 'react';
import {
  BookmarkPlus,
  Command,
  Copy,
  Download,
  Play,
  Search,
  Trash2,
  X,
} from 'lucide-react';
import { exportToCsv } from '../../lib/exportUtils';

export interface TerminalTablePayload {
  title: string;
  headers: string[];
  rows: Array<Array<string | number | boolean>>;
  exportName: string;
}

export interface TerminalCatalogItem {
  cmd: string;
  category: 'Releases' | 'Directory' | 'Sync & Diag' | 'Maintenance' | 'Workspace' | 'Core';
  description: string;
  mutating?: boolean;
  templateOnly?: boolean;
}

export interface TerminalMacro {
  id: string;
  name: string;
  commands: string[];
}

export const TERMINAL_COMMAND_CATALOG: TerminalCatalogItem[] = [
  { cmd: 'releases list', category: 'Releases', description: 'List all app releases (active & archived) in a table' },
  { cmd: 'releases active', category: 'Releases', description: 'List currently active portal releases' },
  { cmd: 'releases check', category: 'Releases', description: 'Check live server version and pending updates now' },
  { cmd: 'releases publish ', category: 'Releases', description: 'Publish release: releases publish <title> | <summary>', mutating: true, templateOnly: true },
  { cmd: 'releases rebroadcast ', category: 'Releases', description: 'Re-notify all portals for a release ID', mutating: true, templateOnly: true },
  { cmd: 'releases archive ', category: 'Releases', description: 'Archive an active release by ID', mutating: true, templateOnly: true },
  { cmd: 'school search ', category: 'Directory', description: 'Search schools by name, code, domain, or country', templateOnly: true },
  { cmd: 'user lookup ', category: 'Directory', description: 'Find user profiles by email, name, or school', templateOnly: true },
  { cmd: 'roles summary', category: 'Directory', description: 'Breakdown of user accounts by portal role' },
  { cmd: 'roles audit', category: 'Directory', description: 'Flag pending, unlinked, or suspended accounts' },
  { cmd: 'sync status', category: 'Sync & Diag', description: 'Inspect online status, outbox count, and offline preferences' },
  { cmd: 'sync flush', category: 'Sync & Diag', description: 'Flush queued offline mutations to Firestore', mutating: true },
  { cmd: 'sync snapshot', category: 'Sync & Diag', description: 'Inspect queued offline outbox entries in a table' },
  { cmd: 'diag', category: 'Sync & Diag', description: 'Run combined runtime, DB, listener, sync, and update diagnostics' },
  { cmd: 'diag errors', category: 'Sync & Diag', description: 'Show Firestore listener health errors in a table' },
  { cmd: 'export csv schools', category: 'Sync & Diag', description: 'Download schools directory CSV' },
  { cmd: 'export csv users', category: 'Sync & Diag', description: 'Download users directory CSV' },
  { cmd: 'export csv releases', category: 'Sync & Diag', description: 'Download app releases CSV' },
  { cmd: 'export json releases', category: 'Sync & Diag', description: 'Download app releases JSON bundle' },
  { cmd: 'export json schools', category: 'Sync & Diag', description: 'Download schools directory JSON bundle' },
  { cmd: 'notes summary', category: 'Maintenance', description: 'Count your own cloud-synced private notes' },
  { cmd: 'announce ', category: 'Maintenance', description: 'Post announcement: announce <title> | <message>', mutating: true, templateOnly: true },
  { cmd: 'maint check', category: 'Maintenance', description: 'Run full operational maintenance checklist table' },
  { cmd: 'maint stage-update', category: 'Maintenance', description: 'Check and stage offline-ready app updates now' },
  { cmd: 'maint clear-logs', category: 'Maintenance', description: 'Clear client caches and console buffer', mutating: true },
  { cmd: 'ws status', category: 'Workspace', description: 'Inspect Google Workspace OAuth scopes and sync health' },
  { cmd: 'health', category: 'Core', description: 'Probe API health, Firestore latency, and active listeners' },
  { cmd: 'audit 20', category: 'Core', description: 'Tail latest 20 governance audit entries' },
  { cmd: 'help', category: 'Core', description: 'Display complete allowlisted command reference' },
];

export const DEFAULT_TERMINAL_MACROS: TerminalMacro[] = [
  {
    id: 'macro_morning_check',
    name: 'Morning Health Sweep',
    commands: ['maint check', 'releases active', 'sync status', 'roles summary'],
  },
  {
    id: 'macro_audit_brief',
    name: 'Security & Role Audit',
    commands: ['roles audit', 'diag errors', 'audit 10'],
  },
];

const MACROS_STORAGE_KEY = 'edupulse_manager_macros_v1';

export function loadSavedMacros(): TerminalMacro[] {
  try {
    const raw = window.localStorage.getItem(MACROS_STORAGE_KEY);
    if (!raw) return DEFAULT_TERMINAL_MACROS;
    const parsed = JSON.parse(raw) as unknown;
    if (!Array.isArray(parsed)) return DEFAULT_TERMINAL_MACROS;
    const clean = parsed
      .filter(
        (m): m is TerminalMacro =>
          Boolean(m) &&
          typeof m === 'object' &&
          typeof (m as TerminalMacro).id === 'string' &&
          typeof (m as TerminalMacro).name === 'string' &&
          Array.isArray((m as TerminalMacro).commands)
      )
      .map((m) => ({
        id: m.id.slice(0, 64),
        name: m.name.trim().slice(0, 60),
        commands: m.commands.map((c) => String(c).trim()).filter(Boolean).slice(0, 12),
      }))
      .filter((m) => m.name && m.commands.length > 0);
    return clean.length > 0 ? clean : DEFAULT_TERMINAL_MACROS;
  } catch {
    return DEFAULT_TERMINAL_MACROS;
  }
}

export function saveMacros(macros: TerminalMacro[]): void {
  try {
    window.localStorage.setItem(MACROS_STORAGE_KEY, JSON.stringify(macros.slice(0, 24)));
  } catch {
    // Ignore storage quota errors
  }
}

export const TerminalDataTable: React.FC<{
  table: TerminalTablePayload;
  notify: (msg: string, type?: 'success' | 'error' | 'info') => void;
}> = ({ table, notify }) => {
  const handleCopyTsv = async () => {
    const tsv = [
      table.headers.join('\t'),
      ...table.rows.map((r) => r.map((c) => String(c ?? '').replace(/[\t\r\n]+/g, ' ')).join('\t')),
    ].join('\n');
    try {
      await navigator.clipboard.writeText(tsv);
      notify(`Copied "${table.title}" (${table.rows.length} rows).`, 'success');
    } catch {
      notify('Clipboard unavailable. Use Export CSV instead.', 'error');
    }
  };

  return (
    <div className="mt-1.5 overflow-hidden rounded-lg border border-slate-800 bg-slate-900/90">
      <div className="flex flex-wrap items-center justify-between gap-2 border-b border-slate-800 px-3 py-1.5">
        <span className="text-[11px] font-semibold text-slate-200">
          {table.title}
          <span className="ml-2 font-mono text-[10px] font-normal tabular-nums text-slate-400">
            {table.rows.length} {table.rows.length === 1 ? 'row' : 'rows'}
          </span>
        </span>
        <div className="flex items-center gap-1.5">
          <button
            type="button"
            onClick={() => void handleCopyTsv()}
            className="inline-flex items-center gap-1 whitespace-nowrap shrink-0 rounded border border-slate-700 bg-slate-800 px-2 py-0.5 text-[10px] font-medium text-slate-200 hover:bg-slate-700"
          >
            <Copy className="h-3 w-3" />
            <span>Copy</span>
          </button>
          <button
            type="button"
            onClick={() => {
              exportToCsv(`${table.exportName}.csv`, table.headers, table.rows);
              notify(`Exported ${table.exportName}.csv.`, 'success');
            }}
            className="inline-flex items-center gap-1 whitespace-nowrap shrink-0 rounded border border-indigo-700/70 bg-indigo-950/70 px-2 py-0.5 text-[10px] font-medium text-indigo-200 hover:bg-indigo-900/70"
          >
            <Download className="h-3 w-3" />
            <span>CSV</span>
          </button>
        </div>
      </div>
      <div className="overflow-x-auto">
        <table className="w-full text-left font-mono text-[11px] tabular-nums">
          <thead className="border-b border-slate-800 bg-slate-950/70 text-[10px] uppercase tracking-wider text-slate-400">
            <tr>
              {table.headers.map((h) => (
                <th key={h} className="whitespace-nowrap px-3 py-1.5 font-semibold">
                  {h}
                </th>
              ))}
            </tr>
          </thead>
          <tbody className="divide-y divide-slate-800/70 text-slate-200">
            {table.rows.length === 0 ? (
              <tr>
                <td colSpan={table.headers.length} className="px-3 py-2 text-slate-500">
                  No records matched.
                </td>
              </tr>
            ) : (
              table.rows.map((row, rIdx) => (
                <tr key={rIdx} className="hover:bg-slate-800/40">
                  {row.map((cell, cIdx) => (
                    <td key={cIdx} className="max-w-[260px] truncate px-3 py-1.5" title={String(cell ?? '')}>
                      {String(cell ?? '')}
                    </td>
                  ))}
                </tr>
              ))
            )}
          </tbody>
        </table>
      </div>
    </div>
  );
};

export const TerminalCommandPalette: React.FC<{
  open: boolean;
  history: string[];
  onClose: () => void;
  onSelect: (cmd: string, runImmediately: boolean) => void;
}> = ({ open, history, onClose, onSelect }) => {
  const [query, setQuery] = useState('');

  const filteredCatalog = useMemo(() => {
    const q = query.trim().toLowerCase();
    if (!q) return TERMINAL_COMMAND_CATALOG;
    return TERMINAL_COMMAND_CATALOG.filter(
      (item) =>
        item.cmd.toLowerCase().includes(q) ||
        item.description.toLowerCase().includes(q) ||
        item.category.toLowerCase().includes(q)
    );
  }, [query]);

  const filteredHistory = useMemo(() => {
    const unique = Array.from(new Set([...history].reverse()));
    const q = query.trim().toLowerCase();
    return (q ? unique.filter((h) => h.toLowerCase().includes(q)) : unique).slice(0, 6);
  }, [history, query]);

  if (!open) return null;

  return (
    <div
      className="fixed inset-0 z-50 flex items-start justify-center bg-slate-950/60 px-4 pt-20 backdrop-blur-[2px]"
      role="dialog"
      aria-modal="true"
      aria-label="Command and history palette"
      onClick={onClose}
    >
      <div
        className="w-full max-w-xl overflow-hidden rounded-2xl border border-slate-700 bg-slate-900 text-slate-100 shadow-2xl"
        onClick={(e) => e.stopPropagation()}
      >
        <div className="flex items-center gap-2 border-b border-slate-800 px-4 py-3">
          <Search className="h-4 w-4 shrink-0 text-slate-400" />
          <input
            autoFocus
            type="text"
            value={query}
            onChange={(e) => setQuery(e.target.value)}
            onKeyDown={(e) => {
              if (e.key === 'Escape') onClose();
              if (e.key === 'Enter' && filteredCatalog[0]) {
                onSelect(filteredCatalog[0].cmd, !filteredCatalog[0].templateOnly);
                onClose();
              }
            }}
            placeholder="Search commands, categories, or history..."
            className="min-w-0 flex-1 bg-transparent font-mono text-xs text-white placeholder-slate-500 outline-none"
          />
          <button
            type="button"
            onClick={onClose}
            aria-label="Close command palette"
            className="rounded-lg p-1 text-slate-400 hover:bg-slate-800 hover:text-white"
          >
            <X className="h-4 w-4" />
          </button>
        </div>

        <div className="max-h-[420px] space-y-3 overflow-y-auto p-3">
          {filteredHistory.length > 0 && (
            <div>
              <div className="px-2 pb-1 text-[10px] font-semibold uppercase tracking-wider text-slate-500">
                Recent History
              </div>
              <div className="space-y-1">
                {filteredHistory.map((h) => (
                  <button
                    key={h}
                    type="button"
                    onClick={() => {
                      onSelect(h, true);
                      onClose();
                    }}
                    className="flex w-full items-center justify-between gap-2 rounded-lg px-2.5 py-1.5 text-left font-mono text-xs text-slate-300 hover:bg-slate-800"
                  >
                    <span className="truncate">{h}</span>
                    <span className="shrink-0 text-[10px] text-slate-500">Run</span>
                  </button>
                ))}
              </div>
            </div>
          )}

          <div>
            <div className="px-2 pb-1 text-[10px] font-semibold uppercase tracking-wider text-slate-500">
              Commands ({filteredCatalog.length})
            </div>
            <div className="space-y-1">
              {filteredCatalog.map((item) => (
                <button
                  key={item.cmd}
                  type="button"
                  onClick={() => {
                    onSelect(item.cmd, !item.templateOnly);
                    onClose();
                  }}
                  className="flex w-full items-center justify-between gap-3 rounded-lg px-2.5 py-2 text-left hover:bg-slate-800"
                >
                  <div className="min-w-0">
                    <div className="flex items-center gap-2">
                      <span className="truncate font-mono text-xs font-semibold text-indigo-300">
                        {item.cmd}
                      </span>
                      <span className="shrink-0 text-[10px] text-slate-500">
                        {item.category}
                        {item.mutating ? ' · Confirm' : ''}
                      </span>
                    </div>
                    <div className="truncate text-[11px] text-slate-400">{item.description}</div>
                  </div>
                  <span className="shrink-0 text-[10px] font-medium text-slate-400">
                    {item.templateOnly ? 'Fill' : 'Run'}
                  </span>
                </button>
              ))}
            </div>
          </div>
        </div>

        <div className="flex items-center justify-between border-t border-slate-800 bg-slate-950/60 px-4 py-2 text-[10px] text-slate-500">
          <span className="inline-flex items-center gap-1">
            <Command className="h-3 w-3" />
            <span>Shortcut: Ctrl+K or Cmd+K</span>
          </span>
          <span>Esc to close</span>
        </div>
      </div>
    </div>
  );
};

export const TerminalSidePanel: React.FC<{
  busy: boolean;
  macros: TerminalMacro[];
  onRunCommand: (cmd: string) => void;
  onFillCommand: (cmd: string) => void;
  onRunMacro: (macro: TerminalMacro) => void;
  onSaveMacro: (name: string, commandsText: string) => void;
  onDeleteMacro: (id: string) => void;
}> = ({
  busy,
  macros,
  onRunCommand,
  onFillCommand,
  onRunMacro,
  onSaveMacro,
  onDeleteMacro,
}) => {
  const [macroName, setMacroName] = useState('');
  const [macroCommands, setMacroCommands] = useState('');
  const [showCreator, setShowCreator] = useState(false);

  const groups: Array<{
    title: string;
    items: Array<{ label: string; cmd: string; fillOnly?: boolean }>;
  }> = [
    {
      title: 'Releases & Updates',
      items: [
        { label: 'List All Releases', cmd: 'releases list' },
        { label: 'Active Releases', cmd: 'releases active' },
        { label: 'Check Server Update', cmd: 'releases check' },
        { label: 'Publish Release...', cmd: 'releases publish ', fillOnly: true },
      ],
    },
    {
      title: 'Schools & Users',
      items: [
        { label: 'Roles Summary', cmd: 'roles summary' },
        { label: 'Audit Accounts', cmd: 'roles audit' },
        { label: 'Search School...', cmd: 'school search ', fillOnly: true },
        { label: 'Lookup User...', cmd: 'user lookup ', fillOnly: true },
      ],
    },
    {
      title: 'Sync & Diagnostics',
      items: [
        { label: 'Full Diagnostics', cmd: 'diag' },
        { label: 'Offline Sync Status', cmd: 'sync status' },
        { label: 'Listener Errors', cmd: 'diag errors' },
        { label: 'Flush Outbox', cmd: 'sync flush' },
      ],
    },
    {
      title: 'Ops & Maintenance',
      items: [
        { label: 'Maintenance Check', cmd: 'maint check' },
        { label: 'My Notes Count', cmd: 'notes summary' },
        { label: 'Stage Update', cmd: 'maint stage-update' },
        { label: 'Post Notice...', cmd: 'announce ', fillOnly: true },
      ],
    },
  ];

  return (
    <div className="flex flex-col gap-3 rounded-xl border border-slate-200 bg-white p-3.5 text-xs dark:border-slate-800 dark:bg-slate-900">
      <div className="space-y-3">
        {groups.map((group) => (
          <div key={group.title}>
            <div className="mb-1.5 text-[10px] font-semibold uppercase tracking-wider text-slate-500 dark:text-slate-400">
              {group.title}
            </div>
            <div className="grid grid-cols-2 gap-1.5">
              {group.items.map((item) => (
                <button
                  key={item.cmd}
                  type="button"
                  disabled={busy}
                  onClick={() => (item.fillOnly ? onFillCommand(item.cmd) : onRunCommand(item.cmd))}
                  className="truncate rounded-lg border border-slate-200 bg-slate-50 px-2 py-1.5 text-left text-[11px] font-medium text-slate-700 transition-colors hover:border-indigo-300 hover:bg-indigo-50/60 disabled:opacity-50 dark:border-slate-700 dark:bg-slate-950 dark:text-slate-200 dark:hover:border-indigo-700 dark:hover:bg-indigo-950/40"
                  title={item.cmd}
                >
                  {item.label}
                </button>
              ))}
            </div>
          </div>
        ))}
      </div>

      <div className="border-t border-slate-200 pt-3 dark:border-slate-800">
        <div className="mb-2 flex items-center justify-between gap-2">
          <span className="text-[10px] font-semibold uppercase tracking-wider text-slate-500 dark:text-slate-400">
            Saved Macros ({macros.length})
          </span>
          <button
            type="button"
            onClick={() => setShowCreator((s) => !s)}
            className="inline-flex items-center gap-1 whitespace-nowrap shrink-0 text-[11px] font-semibold text-indigo-600 hover:underline dark:text-indigo-400"
          >
            <BookmarkPlus className="h-3.5 w-3.5" />
            <span>{showCreator ? 'Cancel' : 'New'}</span>
          </button>
        </div>

        {showCreator && (
          <form
            onSubmit={(e) => {
              e.preventDefault();
              if (!macroName.trim() || !macroCommands.trim()) return;
              onSaveMacro(macroName, macroCommands);
              setMacroName('');
              setMacroCommands('');
              setShowCreator(false);
            }}
            className="mb-2.5 space-y-2 rounded-lg border border-slate-200 bg-slate-50 p-2.5 dark:border-slate-700 dark:bg-slate-950"
          >
            <input
              type="text"
              value={macroName}
              onChange={(e) => setMacroName(e.target.value)}
              placeholder="Macro name (e.g. Daily Check)"
              className="w-full rounded-md border border-slate-200 bg-white px-2.5 py-1.5 text-[11px] text-slate-900 dark:border-slate-700 dark:bg-slate-900 dark:text-slate-100"
            />
            <textarea
              rows={3}
              value={macroCommands}
              onChange={(e) => setMacroCommands(e.target.value)}
              placeholder={'One command per line\nmaint check\nreleases active'}
              className="w-full rounded-md border border-slate-200 bg-white px-2.5 py-1.5 font-mono text-[11px] text-slate-900 dark:border-slate-700 dark:bg-slate-900 dark:text-slate-100"
            />
            <button
              type="submit"
              className="w-full rounded-md bg-indigo-600 px-3 py-1.5 text-[11px] font-semibold text-white hover:bg-indigo-700"
            >
              Save Macro
            </button>
          </form>
        )}

        <div className="space-y-1.5">
          {macros.map((macro) => (
            <div
              key={macro.id}
              className="flex items-center justify-between gap-2 rounded-lg border border-slate-200 bg-slate-50/70 px-2.5 py-1.5 dark:border-slate-800 dark:bg-slate-950/60"
            >
              <div className="min-w-0">
                <div className="truncate text-[11px] font-semibold text-slate-800 dark:text-slate-100">
                  {macro.name}
                </div>
                <div className="truncate font-mono text-[10px] text-slate-500 tabular-nums">
                  {macro.commands.length} steps
                </div>
              </div>
              <div className="flex shrink-0 items-center gap-1">
                <button
                  type="button"
                  disabled={busy}
                  onClick={() => onRunMacro(macro)}
                  className="inline-flex items-center gap-1 whitespace-nowrap rounded-md bg-indigo-600 px-2 py-1 text-[10px] font-semibold text-white hover:bg-indigo-700 disabled:opacity-40"
                >
                  <Play className="h-2.5 w-2.5" />
                  <span>Run</span>
                </button>
                <button
                  type="button"
                  onClick={() => onDeleteMacro(macro.id)}
                  aria-label={`Delete macro ${macro.name}`}
                  className="rounded-md p-1 text-slate-400 hover:bg-rose-50 hover:text-rose-600 dark:hover:bg-rose-950/40"
                >
                  <Trash2 className="h-3 w-3" />
                </button>
              </div>
            </div>
          ))}
        </div>
      </div>
    </div>
  );
};
