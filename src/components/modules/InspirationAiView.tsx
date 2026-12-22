import React, { useMemo, useState } from 'react';
import {
  BookmarkPlus,
  CheckCircle2,
  Heart,
  Image as ImageIcon,
  Lightbulb,
  Quote,
  RefreshCw,
  Sparkles,
} from 'lucide-react';
import { callServerAIStreamWithResult } from '../../lib/firebase';
import { createPrivateNote } from '../../lib/firestoreService';
import { cleanAiPlainText } from '../../lib/aiFormat';
import { RolePalette, ToastKind } from '../../lib/roleTheme';
import { AIStudioCreation, UserProfile } from '../../types/academic';
import { AiWritingStatus } from '../AiWritingStatus';
import { FormattedAiResponse } from '../FormattedAiResponse';
import { TabHeroBanner } from '../MemphisIllustration';
import { CreateImageStudioPanel } from './CreateImageStudioPanel';

interface InspirationEntry {
  id: string;
  theme: string;
  mood: string;
  prompt: string;
  title: string;
  quoteText: string;
  quoteAuthor: string;
  replyMarkdown: string;
  actionTips: string[];
  reflectionPrompt: string;
  affirmations: string[];
  createdAt: string;
}

const THEMES = [
  'Daily Spark',
  'Focus & Resilience',
  'Creative Breakthrough',
  'Calm Leadership',
  'Exam & Project Confidence',
] as const;

const MOODS = ['Encouraged', 'Stretched / Tired', 'Curious', 'Reflective', 'Overwhelmed'] as const;

const PARENT_STARTERS: string[] = [
  'Share an encouraging dinner-table question and mindset quote for our family.',
  'My child felt discouraged after a quiz — inspire a gentle, confidence-building response.',
  'Give me a peaceful morning affirmation for supporting curious learning at home.',
  'Help me set a calm 20-minute homework routine without evening stress.',
];

export const InspirationAiView: React.FC<{
  user: UserProfile;
  palette: RolePalette;
  notify: (message: string, kind?: ToastKind) => void;
  creations?: AIStudioCreation[];
}> = ({ user, palette, notify, creations = [] }) => {
  const [subMode, setSubMode] = useState<'REFLECT' | 'VISUAL'>('REFLECT');
  const [theme, setTheme] = useState<string>(THEMES[0]);
  const [mood, setMood] = useState<string>(MOODS[0]);
  const [subjectOrGoal, setSubjectOrGoal] = useState<string>(
    user.department || user.className || 'Family Support & Calm Focus'
  );
  const [prompt, setPrompt] = useState<string>('');
  const [busy, setBusy] = useState(false);
  const [writingText, setWritingText] = useState('');
  const [errorBanner, setErrorBanner] = useState<string | null>(null);
  const [entries, setEntries] = useState<InspirationEntry[]>([]);
  const [savedIds, setSavedIds] = useState<Record<string, boolean>>({});

  const starters = useMemo(() => PARENT_STARTERS, []);

  const handleGenerate = async (overridePrompt?: string) => {
    const q = (overridePrompt ?? prompt).trim() ||
      `Share a warm, uplifting ${theme.toLowerCase()} reflection, one inspiring quote, and 3 calm steps for parents.`;
    setBusy(true);
    setErrorBanner(null);
    setWritingText('');

    try {
      const res = await callServerAIStreamWithResult<{
        title?: string;
        quoteText?: string;
        quoteAuthor?: string;
        replyMarkdown?: string;
        actionTips?: string[];
        reflectionPrompt?: string;
        affirmations?: string[];
      }>(
        '/api/ai/inspiration',
        {
          theme,
          mood,
          subjectOrGoal: subjectOrGoal.trim() || 'Family Support & Calm Focus',
          prompt: q,
          history: entries.slice(0, 3).map((e) => ({ role: 'user', text: e.prompt })),
        },
        {
          taskLabel: 'Writing inspiration...',
          onWriting: (acc) => setWritingText(acc),
        }
      );

      const newEntry: InspirationEntry = {
        id: `insp_${Date.now()}`,
        theme,
        mood,
        prompt: q,
        title: cleanAiPlainText(res.title || `${theme} Family Reflection`),
        quoteText: cleanAiPlainText(
          res.quoteText || 'Behind every child who believes in themselves is a parent who believed first.'
        ),
        quoteAuthor: cleanAiPlainText(res.quoteAuthor || 'EduPulse Parent Guide'),
        replyMarkdown: cleanAiPlainText(
          res.replyMarkdown ||
            'Focus on one calm, encouraging conversation today — small habits build lasting student confidence.'
        ),
        actionTips: Array.isArray(res.actionTips)
          ? res.actionTips.map((t) => cleanAiPlainText(String(t))).filter(Boolean)
          : [],
        reflectionPrompt: cleanAiPlainText(
          res.reflectionPrompt || 'What one quiet effort from your child can you celebrate tonight?'
        ),
        affirmations: Array.isArray(res.affirmations)
          ? res.affirmations.map((a) => cleanAiPlainText(String(a))).filter(Boolean)
          : [],
        createdAt: new Date().toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' }),
      };

      setEntries((prev) => [newEntry, ...prev]);
      if (!overridePrompt) setPrompt('');
      notify('Inspiration reflection ready.', 'success');
    } catch (err: unknown) {
      const msg =
        err instanceof Error ? err.message : 'Unable to reach Inspiration AI right now.';
      setErrorBanner(msg);
      notify(msg, 'error');
    } finally {
      setBusy(false);
    }
  };

  const handleSaveToNotes = async (entry: InspirationEntry) => {
    if (savedIds[entry.id]) return;
    try {
      const bodyParts = [
        `"${entry.quoteText}" — ${entry.quoteAuthor}`,
        '',
        entry.replyMarkdown,
        entry.actionTips.length
          ? `\nAction Steps:\n${entry.actionTips.map((t) => `- ${t}`).join('\n')}`
          : '',
        entry.reflectionPrompt ? `\nReflection Prompt: ${entry.reflectionPrompt}` : '',
      ]
        .filter(Boolean)
        .join('\n');

      await createPrivateNote(user.uid, {
        title: entry.title.slice(0, 130),
        content: bodyParts,
        category: 'STUDY',
        pinned: false,
        subjectTag: entry.theme.slice(0, 50),
      });
      setSavedIds((prev) => ({ ...prev, [entry.id]: true }));
      notify('Saved reflection to your Private Notes Pad.', 'success');
    } catch (err: unknown) {
      notify(err instanceof Error ? err.message : 'Could not save to notes.', 'error');
    }
  };

  return (
    <div className="space-y-6">
      <TabHeroBanner
        scene="teaching"
        eyebrow="Parent Portal Exclusive · Fast Mindset Companion"
        title="Inspiration AI"
        subtitle="Instant encouragement, memorable quotes, and calm, practical family learning habits crafted exclusively for EduPulse parents and guardians."
      />

      {/* Mode Tabs */}
      <div className="flex flex-wrap items-center justify-between gap-3 rounded-2xl border border-slate-200 bg-white p-4 text-xs dark:border-slate-800 dark:bg-slate-900">
        <div className="flex flex-wrap gap-2">
          <button
            type="button"
            onClick={() => setSubMode('REFLECT')}
            className={`inline-flex items-center gap-1.5 whitespace-nowrap shrink-0 rounded-xl px-3.5 py-2 font-semibold transition ${
              subMode === 'REFLECT'
                ? `${palette.primaryBg} text-white`
                : 'border border-slate-200 bg-slate-50 text-slate-700 hover:bg-slate-100 dark:border-slate-700 dark:bg-slate-800 dark:text-slate-200'
            }`}
          >
            <Heart className="h-3.5 w-3.5" />
            <span>Parent Inspiration Coach</span>
          </button>
          <button
            type="button"
            onClick={() => setSubMode('VISUAL')}
            className={`inline-flex items-center gap-1.5 whitespace-nowrap shrink-0 rounded-xl px-3.5 py-2 font-semibold transition ${
              subMode === 'VISUAL'
                ? `${palette.primaryBg} text-white`
                : 'border border-slate-200 bg-slate-50 text-slate-700 hover:bg-slate-100 dark:border-slate-700 dark:bg-slate-800 dark:text-slate-200'
            }`}
          >
            <ImageIcon className="h-3.5 w-3.5" />
            <span>Create Visual Affirmation (Free)</span>
          </button>
        </div>
        <div className="text-[11px] font-medium text-slate-500 dark:text-slate-400">
          Fast Streaming (Flash-Lite Minimal Thinking)
        </div>
      </div>

      {subMode === 'VISUAL' ? (
        <CreateImageStudioPanel
          user={user}
          palette={palette}
          notify={notify}
          creations={creations}
        />
      ) : (
        <>
          <section className="space-y-4 rounded-2xl border border-slate-200 bg-white p-5 dark:border-slate-800 dark:bg-slate-900">
            <div className="grid gap-3 sm:grid-cols-3">
              <div>
                <label className="mb-1 block text-[11px] font-bold uppercase tracking-wider text-slate-500 dark:text-slate-400">
                  Inspiration Theme
                </label>
                <select
                  value={theme}
                  onChange={(e) => setTheme(e.target.value)}
                  className="w-full rounded-xl border border-slate-200 bg-white px-3 py-2 text-xs font-medium text-slate-900 dark:border-slate-700 dark:bg-slate-950 dark:text-white"
                >
                  {THEMES.map((t) => (
                    <option key={t} value={t}>
                      {t}
                    </option>
                  ))}
                </select>
              </div>
              <div>
                <label className="mb-1 block text-[11px] font-bold uppercase tracking-wider text-slate-500 dark:text-slate-400">
                  Current Energy / Mood
                </label>
                <select
                  value={mood}
                  onChange={(e) => setMood(e.target.value)}
                  className="w-full rounded-xl border border-slate-200 bg-white px-3 py-2 text-xs font-medium text-slate-900 dark:border-slate-700 dark:bg-slate-950 dark:text-white"
                >
                  {MOODS.map((m) => (
                    <option key={m} value={m}>
                      {m}
                    </option>
                  ))}
                </select>
              </div>
              <div>
                <label className="mb-1 block text-[11px] font-bold uppercase tracking-wider text-slate-500 dark:text-slate-400">
                  Subject, Class, or Goal
                </label>
                <input
                  value={subjectOrGoal}
                  onChange={(e) => setSubjectOrGoal(e.target.value)}
                  placeholder="e.g. Calculus Prep, Grade 10 Physics, School Assembly"
                  className="w-full rounded-xl border border-slate-200 bg-white px-3 py-2 text-xs text-slate-900 dark:border-slate-700 dark:bg-slate-950 dark:text-white"
                />
              </div>
            </div>

            <div className="flex flex-wrap gap-2">
              {starters.map((s) => (
                <button
                  key={s}
                  type="button"
                  disabled={busy}
                  onClick={() => void handleGenerate(s)}
                  className="rounded-xl border border-slate-200 bg-slate-50 px-3 py-1.5 text-left text-xs font-medium text-slate-700 transition hover:bg-slate-100 disabled:opacity-50 dark:border-slate-700 dark:bg-slate-800 dark:text-slate-200 dark:hover:bg-slate-700"
                >
                  {s}
                </button>
              ))}
            </div>

            <form
              onSubmit={(e) => {
                e.preventDefault();
                void handleGenerate();
              }}
              className="flex flex-col gap-3 sm:flex-row"
            >
              <input
                value={prompt}
                onChange={(e) => setPrompt(e.target.value)}
                placeholder="Share what you are working through today or leave blank for a tailored spark..."
                className="flex-1 rounded-xl border border-slate-200 px-3.5 py-2.5 text-xs dark:border-slate-700 dark:bg-slate-950"
              />
              <button
                type="submit"
                disabled={busy}
                className={`inline-flex items-center justify-center gap-1.5 whitespace-nowrap shrink-0 rounded-xl px-5 py-2.5 text-xs font-semibold text-white disabled:opacity-50 ${palette.primaryBg}`}
              >
                <Sparkles className="h-3.5 w-3.5" />
                <span>{busy ? 'Writing...' : 'Inspire Me'}</span>
              </button>
            </form>

            {errorBanner && (
              <div className="flex flex-wrap items-center justify-between gap-2 rounded-xl border border-rose-200 bg-rose-50 px-3.5 py-2.5 text-xs text-rose-800 dark:border-rose-900/50 dark:bg-rose-950/30 dark:text-rose-200">
                <span>{errorBanner}</span>
                <button
                  type="button"
                  onClick={() => void handleGenerate()}
                  className="inline-flex items-center gap-1 whitespace-nowrap rounded-lg border border-rose-300 bg-white px-2.5 py-1 text-[11px] font-semibold text-rose-700 hover:bg-rose-50 dark:border-rose-800 dark:bg-slate-900 dark:text-rose-300"
                >
                  <RefreshCw className="h-3 w-3" />
                  <span>Retry</span>
                </button>
              </div>
            )}

            <AiWritingStatus
              active={busy}
              writingText={writingText}
              label="Writing personalized inspiration..."
            />
          </section>

          {entries.length === 0 && !busy && (
            <div className="rounded-2xl border border-dashed border-slate-300 bg-white/70 p-8 text-center text-xs text-slate-500 dark:border-slate-700 dark:bg-slate-900/50 dark:text-slate-400">
              <Lightbulb className="mx-auto mb-2 h-6 w-6 text-amber-500" />
              <div className="font-semibold text-slate-800 dark:text-slate-200">
                Choose a theme or click any starter prompt above to receive your first Inspiration AI spark.
              </div>
            </div>
          )}

          <div className="space-y-4">
            {entries.map((entry) => (
              <article
                key={entry.id}
                className="space-y-4 rounded-2xl border border-slate-200 bg-white p-5 dark:border-slate-800 dark:bg-slate-900"
              >
                <div className="flex flex-wrap items-center justify-between gap-2 border-b border-slate-100 pb-3 text-xs dark:border-slate-800">
                  <div>
                    <h3 className="font-display text-base font-bold text-slate-900 dark:text-white">
                      {entry.title}
                    </h3>
                    <div className="mt-0.5 text-[11px] text-slate-500 dark:text-slate-400">
                      {entry.theme} · {entry.mood} · {entry.createdAt}
                    </div>
                  </div>
                  <button
                    type="button"
                    onClick={() => void handleSaveToNotes(entry)}
                    disabled={savedIds[entry.id]}
                    className="inline-flex items-center gap-1.5 whitespace-nowrap shrink-0 rounded-xl border border-slate-200 px-3 py-1.5 text-[11px] font-semibold text-slate-700 hover:bg-slate-50 disabled:opacity-60 dark:border-slate-700 dark:text-slate-200 dark:hover:bg-slate-800"
                  >
                    {savedIds[entry.id] ? (
                      <>
                        <CheckCircle2 className="h-3.5 w-3.5 text-emerald-600" />
                        <span>Saved to Notes</span>
                      </>
                    ) : (
                      <>
                        <BookmarkPlus className="h-3.5 w-3.5" />
                        <span>Save to Private Notes</span>
                      </>
                    )}
                  </button>
                </div>

                <blockquote className="flex items-start gap-2.5 rounded-xl bg-slate-50 p-4 text-xs italic text-slate-800 dark:bg-slate-800/60 dark:text-slate-100">
                  <Quote className="mt-0.5 h-4 w-4 shrink-0 text-amber-500" />
                  <div>
                    <p className="font-medium leading-relaxed">“{entry.quoteText}”</p>
                    <footer className="mt-1 text-[11px] font-semibold not-italic text-slate-500 dark:text-slate-400">
                      — {entry.quoteAuthor}
                    </footer>
                  </div>
                </blockquote>

                <FormattedAiResponse text={entry.replyMarkdown} />

                {entry.actionTips.length > 0 && (
                  <div className="border-t border-slate-100 pt-3 dark:border-slate-800">
                    <div className="mb-1.5 text-[11px] font-bold uppercase tracking-wider text-slate-500 dark:text-slate-400">
                      Momentum Steps for Today
                    </div>
                    <ul className="space-y-1.5 text-xs text-slate-700 dark:text-slate-300">
                      {entry.actionTips.map((tip, idx) => (
                        <li key={idx} className="flex items-start gap-2">
                          <span className="mt-1.5 h-1.5 w-1.5 shrink-0 rounded-full bg-emerald-500" />
                          <span>{tip}</span>
                        </li>
                      ))}
                    </ul>
                  </div>
                )}

                {entry.reflectionPrompt && (
                  <div className="rounded-xl border border-slate-200 px-3.5 py-2.5 text-xs text-slate-700 dark:border-slate-700 dark:text-slate-300">
                    <span className="font-bold text-slate-900 dark:text-white">
                      Journal Reflection:{' '}
                    </span>
                    {entry.reflectionPrompt}
                  </div>
                )}
              </article>
            ))}
          </div>
        </>
      )}
    </div>
  );
};
