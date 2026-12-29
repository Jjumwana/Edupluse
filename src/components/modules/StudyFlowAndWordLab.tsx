import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  Award,
  Brain,
  Calculator,
  CheckCircle2,
  Cpu,
  Crown,
  Flame,
  Gamepad2,
  HelpCircle,
  KeyRound,
  Layers,
  ListTodo,
  Lock,
  Maximize2,
  Medal,
  Minimize2,
  Orbit,
  Pause,
  Play,
  Plus,
  RefreshCw,
  RotateCcw,
  Shield,
  Sparkles,
  Timer,
  Trash2,
  Trophy,
  Unlock,
  UploadCloud,
  Volume2,
  VolumeX,
  Wand2,
  Zap,
} from 'lucide-react';
import { FormattedAiResponse } from '../FormattedAiResponse';
import { cleanAiPlainText } from '../../lib/aiFormat';
import { Bar, BarChart, CartesianGrid, ResponsiveContainer, Tooltip, XAxis, YAxis } from 'recharts';
import { arcadeAudio } from '../../lib/arcadeAudio';
import { callServerAIStreamWithResult, connectWorkspaceScopes } from '../../lib/firebase';
import { AiWritingStatus } from '../AiWritingStatus';
import {
  createRecord,
  deleteRecord,
  recordArcadeProgression,
  updateRecord,
  upsertArcadeScore,
} from '../../lib/firestoreService';
import { todayIso } from '../../lib/holidays';
import { anonymizeLeaderboardDisplayName } from '../../lib/policyEngine';
import { ModuleContextProps } from '../../lib/roleTheme';
import {
  createGoogleTask,
  deleteGoogleTask,
  GoogleTaskItem,
  GoogleTaskList,
  listGoogleTaskLists,
  listGoogleTasks,
  updateGoogleTask,
} from '../../lib/workspace';
import {
  ArcadeBadgeId,
  ArcadeDifficulty,
  ArcadeGameKey,
  ArcadeProfile,
  ArcadeScore,
  EffectivePermissions,
  StudyPlan,
} from '../../types/academic';
import { IllustratedEmptyState, MemphisIllustration, TabHeroBanner } from '../MemphisIllustration';
import { CipherBreakerGame, LogicCircuitLabGame, OrbitalSlingshotGame } from './ArcadeMiniGames';
import { lazyWithRetry } from '../../lib/lazyWithRetry';

const MarbleCheckers3D = lazyWithRetry(() =>
  import('./MarbleCheckers3D').then((m) => ({ default: m.MarbleCheckers3D }))
);
const WizardChess3D = lazyWithRetry(() =>
  import('./WizardChess3D').then((m) => ({ default: m.WizardChess3D }))
);

type WordTier = 'Foundation' | 'Standard' | 'Mastery';
type GamePhase = 'TITLE_MENU' | 'PLAYING' | 'ROUND_SUMMARY';

interface WordPuzzle {
  word: string;
  hint: string;
  subject: string;
  tier: WordTier;
}

const STEM_WORDS: WordPuzzle[] = [
  { word: 'ATOM', hint: 'Smallest unit of ordinary matter retaining element properties', subject: 'Chemistry', tier: 'Foundation' },
  { word: 'CELL', hint: 'Basic structural and functional unit of living organisms', subject: 'Biology', tier: 'Foundation' },
  { word: 'FORCE', hint: 'Push or pull equal to mass times acceleration', subject: 'Physics', tier: 'Foundation' },
  { word: 'LOOP', hint: 'Programming control structure that repeats a block', subject: 'Computing', tier: 'Foundation' },
  { word: 'PRISM', hint: 'Transparent optical element that refracts white light', subject: 'Physics', tier: 'Foundation' },
  { word: 'OSMOSIS', hint: 'Water diffusion across a semi-permeable membrane', subject: 'Biology', tier: 'Standard' },
  { word: 'QUADRATIC', hint: 'Degree-2 polynomial equation in algebra', subject: 'Mathematics', tier: 'Standard' },
  { word: 'CAPACITOR', hint: 'Electronic component storing electric charge in a field', subject: 'Physics', tier: 'Standard' },
  { word: 'ALGORITHM', hint: 'Step-by-step finite problem-solving procedure', subject: 'Computing', tier: 'Standard' },
  { word: 'CATALYST', hint: 'Substance increasing reaction rate without being consumed', subject: 'Chemistry', tier: 'Standard' },
  { word: 'PHOTOSYNTHESIS', hint: 'Process converting sunlight into chemical glucose energy', subject: 'Biology', tier: 'Mastery' },
  { word: 'CHLOROPLAST', hint: 'Plant organelle where light-dependent reactions occur', subject: 'Biology', tier: 'Mastery' },
  { word: 'THERMODYNAMICS', hint: 'Branch of physics studying heat, work, and entropy', subject: 'Physics', tier: 'Mastery' },
  { word: 'ELECTROLYSIS', hint: 'Using direct electric current to drive a chemical reaction', subject: 'Chemistry', tier: 'Mastery' },
  { word: 'POLYMORPHISM', hint: 'Object-oriented principle allowing one interface for many types', subject: 'Computing', tier: 'Mastery' },
];

interface MathQuestion {
  prompt: string;
  answer: number;
  choices: number[];
  topic: string;
}

function generateMathQuestion(level: number): MathQuestion {
  const mode = Math.floor(Math.random() * 4);
  let prompt = '';
  let answer = 0;
  let topic = 'Arithmetic';

  if (mode === 0) {
    const a = 12 + Math.floor(Math.random() * (18 + level * 4));
    const b = 4 + Math.floor(Math.random() * 14);
    const c = 2 + Math.floor(Math.random() * 6);
    prompt = `(${a} + ${b}) × ${c} = ?`;
    answer = (a + b) * c;
    topic = 'Mental Arithmetic';
  } else if (mode === 1) {
    const x = 3 + Math.floor(Math.random() * (9 + level));
    const m = 2 + Math.floor(Math.random() * 5);
    const k = 4 + Math.floor(Math.random() * 12);
    const rhs = m * x + k;
    prompt = `Solve for x: ${m}x + ${k} = ${rhs}`;
    answer = x;
    topic = 'Algebra';
  } else if (mode === 2) {
    const pctChoices = [10, 15, 20, 25, 30, 50];
    const pct = pctChoices[Math.floor(Math.random() * pctChoices.length)];
    const base = (4 + Math.floor(Math.random() * 16)) * 20;
    prompt = `What is ${pct}% of ${base}?`;
    answer = Math.round((pct / 100) * base);
    topic = 'Ratios & Percent';
  } else {
    const current = 2 + Math.floor(Math.random() * 8);
    const resistance = 3 + Math.floor(Math.random() * 12);
    prompt = `Ohm's Law (V = I × R): I = ${current}A, R = ${resistance}Ω → V = ?`;
    answer = current * resistance;
    topic = 'Physics Formula';
  }

  const distractors = new Set<number>([answer]);
  while (distractors.size < 4) {
    const offset = (Math.floor(Math.random() * 7) - 3) * (answer > 40 ? 5 : 2) || 3;
    const candidate = Math.max(1, answer + offset);
    distractors.add(candidate);
  }
  const choices = Array.from(distractors).sort((a, b) => a - b);
  return { prompt, answer, choices, topic };
}

interface FlashcardItem {
  id: string;
  subject: string;
  question: string;
  answer: string;
  hint?: string;
}

const STEM_FLASHCARDS: FlashcardItem[] = [
  {
    id: 'fc_1',
    subject: 'Biology',
    question: 'Which cellular organelle synthesizes ATP through aerobic respiration?',
    answer: 'Mitochondria — inner cristae host the electron transport chain and ATP synthase.',
  },
  {
    id: 'fc_2',
    subject: 'Physics',
    question: "State Newton's Second Law of Motion and its SI units.",
    answer: 'F = m × a (Force in Newtons = Mass in kg × Acceleration in m/s²).',
  },
  {
    id: 'fc_3',
    subject: 'Chemistry',
    question: 'What distinguishes an ionic bond from a covalent bond?',
    answer: 'Ionic bonds transfer valence electrons between ions; covalent bonds share electron pairs.',
  },
  {
    id: 'fc_4',
    subject: 'Computing',
    question: 'What is the time complexity of Binary Search on a sorted array of size n?',
    answer: 'O(log n) — the search interval halves on every comparison.',
  },
  {
    id: 'fc_5',
    subject: 'Mathematics',
    question: 'What is the quadratic formula for solving ax² + bx + c = 0?',
    answer: 'x = (-b ± √(b² - 4ac)) / (2a), where (b² - 4ac) is the discriminant.',
  },
  {
    id: 'fc_6',
    subject: 'Earth Science',
    question: 'Why do ocean currents moderate coastal campus climates?',
    answer: 'Water has a high specific heat capacity, absorbing and releasing thermal energy slowly.',
  },
];

interface MemoryPair {
  pairId: string;
  term: string;
  clue: string;
}

const MEMORY_PAIRS: MemoryPair[] = [
  { pairId: 'm1', term: 'MITOSIS', clue: 'Produces 2 identical daughter cells' },
  { pairId: 'm2', term: 'V = I × R', clue: "Ohm's Law for electric circuits" },
  { pairId: 'm3', term: 'BIG-O O(1)', clue: 'Constant-time hash lookup' },
  { pairId: 'm4', term: 'COVALENT', clue: 'Shared pair of valence electrons' },
  { pairId: 'm5', term: 'PHOTON', clue: 'Massless quantum of light energy' },
  { pairId: 'm6', term: 'pH = 7.0', clue: 'Neutral aqueous solution at 25°C' },
];

interface MemoryCard {
  uid: string;
  pairId: string;
  label: string;
  kind: 'TERM' | 'CLUE';
}

const GAME_META: Array<{
  key: ArcadeGameKey;
  title: string;
  subtitle: string;
  icon: React.FC<{ className?: string }>;
}> = [
  {
    key: 'word_lab',
    title: 'Word Lab',
    subtitle: 'Tiered STEM unscramble + tiles',
    icon: Gamepad2,
  },
  {
    key: 'math_sprint',
    title: 'STEM Math Sprint',
    subtitle: '45s speed algebra & physics',
    icon: Calculator,
  },
  {
    key: 'flashcards',
    title: 'Quiz Flashcards',
    subtitle: 'Active recall + AI deck builder',
    icon: Layers,
  },
  {
    key: 'memory_match',
    title: 'Memory Match',
    subtitle: 'Science & coding combo pairs',
    icon: Brain,
  },
  {
    key: 'wizard_chess',
    title: '3D Wizard Chess',
    subtitle: 'Obsidian sanctuary AI + PvP',
    icon: Crown,
  },
  {
    key: 'marble_checkers',
    title: '3D Marble Checkers',
    subtitle: 'Temple crown captures + PvP',
    icon: Shield,
  },
  {
    key: 'logic_circuits',
    title: 'Logic Circuit Lab',
    subtitle: 'Live digital gate puzzles',
    icon: Cpu,
  },
  {
    key: 'cipher_breaker',
    title: 'Cipher Breaker',
    subtitle: '60s Caesar & binary decoding',
    icon: KeyRound,
  },
  {
    key: 'orbital_slingshot',
    title: 'Orbital Slingshot',
    subtitle: 'Newtonian gravity target lab',
    icon: Orbit,
  },
];

const BADGE_CATALOG: Array<{
  id: ArcadeBadgeId;
  label: string;
  desc: string;
}> = [
  { id: 'FIRST_VICTORY', label: 'First Spark', desc: 'Complete any STEM Arcade round' },
  { id: 'STREAK_3_DAYS', label: '3-Day Habit', desc: 'Maintain a 3-day arcade streak' },
  { id: 'STREAK_7_DAYS', label: '7-Day Scholar', desc: 'Maintain a 7-day arcade streak' },
  { id: 'COMBO_MASTER', label: 'Combo Master', desc: 'Reach a 5x+ combo multiplier' },
  { id: 'SANCTUARY_CHESS', label: 'Sanctuary Victor', desc: 'Win a 3D Wizard Chess match' },
  { id: 'CHECKERS_CROWN', label: 'Crown Tactician', desc: 'Win a 3D Marble Checkers match' },
  { id: 'CIRCUIT_ARCHITECT', label: 'Circuit Architect', desc: 'Solve Logic Circuit Lab stages' },
  { id: 'CIPHER_ACE', label: 'Cipher Ace', desc: 'Break codes in Cipher Breaker' },
  { id: 'ORBITAL_NAVIGATOR', label: 'Orbital Pilot', desc: 'Hit targets in Orbital Slingshot' },
  { id: 'ARCADE_SCHOLAR_500', label: 'Arcade Scholar', desc: 'Reach 500+ total Arcade XP' },
  { id: 'ARCADE_MASTER_1500', label: 'Grandmaster', desc: 'Reach 1,500+ total Arcade XP' },
];

export const StudyFlowAndWordLab: React.FC<
  ModuleContextProps & {
    studyPlans: StudyPlan[];
    arcadeScores?: ArcadeScore[];
    arcadeProfile?: ArcadeProfile | null;
    permissions?: EffectivePermissions;
  }
> = ({ user, palette, notify, askConfirm, studyPlans, arcadeScores = [], arcadeProfile = null, permissions }) => {
  const [title, setTitle] = useState('');
  const [subject, setSubject] = useState('Mathematics');
  const [targetDate, setTargetDate] = useState(todayIso());
  const [dailyMinutes, setDailyMinutes] = useState(45);
  const [saving, setSaving] = useState(false);

  // Pomodoro Timer
  const [activePlanId, setActivePlanId] = useState<string>('');
  const [isBreak, setIsBreak] = useState(false);
  const [secondsLeft, setSecondsLeft] = useState(25 * 60);
  const [running, setRunning] = useState(false);

  // STEM Learning Arcade Controls & Fullscreen Theater Mode
  const [activeGame, setActiveGame] = useState<ArcadeGameKey>('word_lab');
  const [muted, setMuted] = useState(false);
  const [isFullscreen, setIsFullscreen] = useState(false);
  const [showBadges, setShowBadges] = useState(false);
  const arcadeContainerRef = useRef<HTMLDivElement | null>(null);
  const nativeFsRef = useRef(false);
  const [leaderboardFilter, setLeaderboardFilter] = useState<ArcadeGameKey | 'ALL'>('ALL');
  const [savingScore, setSavingScore] = useState(false);

  // 1. Word Lab state
  const [wordTier, setWordTier] = useState<WordTier>('Standard');
  const [wordPhase, setWordPhase] = useState<GamePhase>('TITLE_MENU');
  const [wordRoundIdx, setWordRoundIdx] = useState(0);
  const [wordGuess, setWordGuess] = useState('');
  const [wordScore, setWordScore] = useState(0);
  const [wordStreak, setWordStreak] = useState(0);
  const [wordBestStreak, setWordBestStreak] = useState(0);
  const [wordSolvedCount, setWordSolvedCount] = useState(0);
  const [revealedHints, setRevealedHints] = useState(0);
  const [wordFeedback, setWordFeedback] = useState<{ ok: boolean; text: string } | null>(null);

  // 2. STEM Math Sprint state
  const [mathPhase, setMathPhase] = useState<GamePhase>('TITLE_MENU');
  const [mathSeconds, setMathSeconds] = useState(45);
  const [mathScore, setMathScore] = useState(0);
  const [mathStreak, setMathStreak] = useState(0);
  const [mathBestStreak, setMathBestStreak] = useState(0);
  const [mathAnswered, setMathAnswered] = useState(0);
  const [mathQuestion, setMathQuestion] = useState<MathQuestion>(() => generateMathQuestion(1));
  const [mathFeedback, setMathFeedback] = useState<{ ok: boolean; text: string } | null>(null);

  // 3. Quiz Flashcards state (supports both default STEM deck and Gemini AI generated decks)
  const [flashcardsDeck, setFlashcardsDeck] = useState<FlashcardItem[]>(STEM_FLASHCARDS);
  const [flashcardDeckTitle, setFlashcardDeckTitle] = useState('STEM Active Recall Deck');
  const [aiCardTopic, setAiCardTopic] = useState('');
  const [aiCardSubject, setAiCardSubject] = useState('Biology');
  const [aiCardCount, setAiCardCount] = useState(6);
  const [aiCardNotes, setAiCardNotes] = useState('');
  const [aiCardBusy, setAiCardBusy] = useState(false);
  const [aiCardWritingText, setAiCardWritingText] = useState('');
  const [showCardHint, setShowCardHint] = useState(false);
  const [cardPhase, setCardPhase] = useState<GamePhase>('TITLE_MENU');
  const [cardIndex, setCardIndex] = useState(0);
  const [cardFlipped, setCardFlipped] = useState(false);
  const [cardScore, setCardScore] = useState(0);
  const [cardMastered, setCardMastered] = useState(0);
  const [cardStreak, setCardStreak] = useState(0);
  const [cardBestStreak, setCardBestStreak] = useState(0);

  // Personalized Study Coach state
  const [coachTopic, setCoachTopic] = useState('');
  const [coachSubject, setCoachSubject] = useState('Mathematics');
  const [coachNotes, setCoachNotes] = useState('');
  const [coachBusy, setCoachBusy] = useState(false);
  const [coachWritingText, setCoachWritingText] = useState('');
  const [coachResult, setCoachResult] = useState<{
    coachSummary: string;
    recommendedMinutesPerDay: number;
    actionSteps: string[];
    selfCheckQuestions: string[];
  } | null>(null);

  // 4. Memory Match state
  const [memPhase, setMemPhase] = useState<GamePhase>('TITLE_MENU');
  const [memCards, setMemCards] = useState<MemoryCard[]>([]);
  const [memOpen, setMemOpen] = useState<string[]>([]);
  const [memMatched, setMemMatched] = useState<string[]>([]);
  const [memMoves, setMemMoves] = useState(0);
  const [memScore, setMemScore] = useState(0);
  const [memCombo, setMemCombo] = useState(0);
  const [memBestCombo, setMemBestCombo] = useState(0);
  const [memLocked, setMemLocked] = useState(false);

  // Google Tasks Sync
  const [taskLists, setTaskLists] = useState<GoogleTaskList[]>([]);
  const [selectedListId, setSelectedListId] = useState('@default');
  const [googleTasks, setGoogleTasks] = useState<GoogleTaskItem[]>([]);
  const [tasksLoading, setTasksLoading] = useState(false);
  const [tasksError, setTasksError] = useState<string | null>(null);
  const [newGTaskTitle, setNewGTaskTitle] = useState('');

  const toggleFullscreen = useCallback(() => {
    setIsFullscreen((prev) => {
      const next = !prev;
      if (next) {
        const el = arcadeContainerRef.current;
        if (el && typeof el.requestFullscreen === 'function') {
          el.requestFullscreen().catch(() => {
            // CSS theater fallback remains active inside sandboxed iframes
          });
        }
      } else {
        if (typeof document !== 'undefined' && document.fullscreenElement) {
          document.exitFullscreen().catch(() => {});
        }
        nativeFsRef.current = false;
      }
      return next;
    });
  }, []);

  useEffect(() => {
    if (typeof document === 'undefined') return;
    const handleFsChange = () => {
      const activeEl = document.fullscreenElement;
      if (activeEl && activeEl === arcadeContainerRef.current) {
        nativeFsRef.current = true;
        setIsFullscreen(true);
      } else if (!activeEl && nativeFsRef.current) {
        nativeFsRef.current = false;
        setIsFullscreen(false);
      }
    };
    const handleKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape' && isFullscreen && !document.fullscreenElement) {
        setIsFullscreen(false);
        return;
      }
      if ((e.key === 'f' || e.key === 'F') && !e.ctrlKey && !e.metaKey && !e.altKey) {
        const active = document.activeElement as HTMLElement | null;
        const tag = active?.tagName;
        if (tag === 'INPUT' || tag === 'TEXTAREA' || tag === 'SELECT' || active?.isContentEditable) {
          return;
        }
        e.preventDefault();
        toggleFullscreen();
      }
    };
    document.addEventListener('fullscreenchange', handleFsChange);
    window.addEventListener('keydown', handleKeyDown);
    return () => {
      document.removeEventListener('fullscreenchange', handleFsChange);
      window.removeEventListener('keydown', handleKeyDown);
    };
  }, [isFullscreen, toggleFullscreen]);

  const persistRoundScore = async (
    gameKey: ArcadeGameKey,
    score: number,
    streak: number,
    difficulty?: ArcadeDifficulty,
    moves?: number,
    candidateBadges: ArcadeBadgeId[] = []
  ) => {
    if (score <= 0 && candidateBadges.length === 0) return;
    setSavingScore(true);
    try {
      const prevLevel = arcadeProfile?.level ?? 1;
      const prevBadges = new Set<ArcadeBadgeId>(arcadeProfile?.badges ?? []);
      if (score > 0) {
        await upsertArcadeScore(user, { gameKey, difficulty, score, streak, moves });
      }
      const updated = await recordArcadeProgression(user, {
        xpEarned: Math.max(15, Math.round(score / 4)),
        comboStreak: streak,
        candidateBadges,
      });
      if (updated) {
        const newBadges = updated.badges.filter((b) => !prevBadges.has(b));
        if (updated.level > prevLevel) {
          arcadeAudio.play('win', muted, streak);
          notify(`Level Up! You reached Arcade Level ${updated.level} (${updated.currentStreakDays}d streak).`, 'success');
        } else if (newBadges.length > 0) {
          const badgeLabels = newBadges
            .map((id) => BADGE_CATALOG.find((b) => b.id === id)?.label || id)
            .join(', ');
          notify(`Unlocked Arcade Badge: ${badgeLabels}!`, 'success');
        }
      }
    } catch {
      // Offline / local arcade practice should remain usable without blocking UX
    } finally {
      setSavingScore(false);
    }
  };

  const tierWords = useMemo(
    () => STEM_WORDS.filter((w) => w.tier === wordTier),
    [wordTier]
  );

  const currentWord = tierWords[wordRoundIdx % tierWords.length] || STEM_WORDS[0];

  const scrambledTiles = useMemo(() => {
    const letters = currentWord.word.split('');
    return letters
      .map((ch, i) => ({
        id: `${currentWord.word}-${wordRoundIdx}-${i}`,
        ch,
        sort: (i * 7 + wordRoundIdx * 3 + 5) % (letters.length + 2),
      }))
      .sort((a, b) => a.sort - b.sort);
  }, [currentWord, wordRoundIdx]);

  // Pomodoro effect
  useEffect(() => {
    if (!running) return;
    const id = window.setInterval(() => {
      setSecondsLeft((prev) => {
        if (prev <= 1) {
          setRunning(false);
          if (!isBreak && activePlanId) {
            const plan = studyPlans.find((p) => p.id === activePlanId);
            if (plan) {
              updateRecord('studyPlans', plan.id, {
                pomodoroMinutes: (plan.pomodoroMinutes || 0) + 25,
              }).catch(() => {});
            }
          }
          notify(
            isBreak ? '5-minute break complete! Ready for focus.' : '25-minute Pomodoro focus complete!',
            'success'
          );
          const nextBreak = !isBreak;
          setIsBreak(nextBreak);
          return nextBreak ? 5 * 60 : 25 * 60;
        }
        return prev - 1;
      });
    }, 1000);
    return () => window.clearInterval(id);
  }, [running, isBreak, activePlanId, studyPlans, notify]);

  // Math Sprint timer effect
  useEffect(() => {
    if (mathPhase !== 'PLAYING') return;
    const id = window.setInterval(() => {
      setMathSeconds((prev) => {
        if (prev <= 1) {
          setMathPhase('ROUND_SUMMARY');
          arcadeAudio.play('win', muted);
          return 0;
        }
        return prev - 1;
      });
    }, 1000);
    return () => window.clearInterval(id);
  }, [mathPhase, muted]);

  // Save Math Sprint score when round ends
  useEffect(() => {
    if (mathPhase === 'ROUND_SUMMARY' && mathScore > 0) {
      void persistRoundScore('math_sprint', mathScore, mathBestStreak, 'STANDARD');
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [mathPhase]);

  const startWordRound = () => {
    setWordPhase('PLAYING');
    setWordRoundIdx(0);
    setWordScore(0);
    setWordStreak(0);
    setWordBestStreak(0);
    setWordSolvedCount(0);
    setRevealedHints(0);
    setWordGuess('');
    setWordFeedback(null);
    arcadeAudio.play('tap', muted);
  };

  const checkWordGuess = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!wordGuess.trim()) return;
    if (wordGuess.trim().toUpperCase() === currentWord.word) {
      const nextStreak = wordStreak + 1;
      const multiplier = 1 + Math.floor(nextStreak / 2);
      const basePts = wordTier === 'Mastery' ? 20 : wordTier === 'Standard' ? 15 : 10;
      const gained = Math.max(5, basePts * multiplier - revealedHints * 2);
      const nextScore = wordScore + gained;
      const nextBest = Math.max(wordBestStreak, nextStreak);
      setWordScore(nextScore);
      setWordStreak(nextStreak);
      setWordBestStreak(nextBest);
      setWordSolvedCount((c) => c + 1);
      setWordFeedback({ ok: true, text: `Correct! +${gained} pts (${multiplier}x streak)` });
      arcadeAudio.play(nextStreak >= 2 ? 'combo' : 'hit', muted, nextStreak);

      const wordDifficulty: ArcadeDifficulty =
        wordTier === 'Mastery' ? 'MASTERY' : wordTier === 'Foundation' ? 'FOUNDATION' : 'STANDARD';
      if (wordRoundIdx + 1 >= tierWords.length) {
        setWordPhase('ROUND_SUMMARY');
        arcadeAudio.play('win', muted, nextBest);
        await persistRoundScore('word_lab', nextScore, nextBest, wordDifficulty);
      } else {
        setWordRoundIdx((i) => i + 1);
        setWordGuess('');
        setRevealedHints(0);
      }
    } else {
      setWordStreak(0);
      setWordFeedback({ ok: false, text: 'Not a match yet — check the clue or reveal a starting letter.' });
      arcadeAudio.play('miss', muted);
    }
  };

  const handleRevealHintLetter = () => {
    const nextReveal = Math.min(currentWord.word.length, revealedHints + 1);
    setRevealedHints(nextReveal);
    setWordGuess(currentWord.word.slice(0, nextReveal));
    arcadeAudio.play('tap', muted);
  };

  const handleFinishWordEarly = async () => {
    const wordDifficulty: ArcadeDifficulty =
      wordTier === 'Mastery' ? 'MASTERY' : wordTier === 'Foundation' ? 'FOUNDATION' : 'STANDARD';
    setWordPhase('ROUND_SUMMARY');
    await persistRoundScore('word_lab', wordScore, wordBestStreak, wordDifficulty);
  };

  const startMathSprint = () => {
    setMathPhase('PLAYING');
    setMathSeconds(45);
    setMathScore(0);
    setMathStreak(0);
    setMathBestStreak(0);
    setMathAnswered(0);
    setMathQuestion(generateMathQuestion(1));
    setMathFeedback(null);
    arcadeAudio.play('tap', muted);
  };

  const answerMathChoice = (choice: number) => {
    if (mathPhase !== 'PLAYING') return;
    if (choice === mathQuestion.answer) {
      const nextStreak = mathStreak + 1;
      const nextBest = Math.max(mathBestStreak, nextStreak);
      const pts = 12 + Math.min(20, nextStreak * 3);
      setMathScore((s) => s + pts);
      setMathStreak(nextStreak);
      setMathBestStreak(nextBest);
      setMathAnswered((a) => a + 1);
      setMathFeedback({ ok: true, text: `Correct! +${pts} pts` });
      arcadeAudio.play(nextStreak >= 2 ? 'combo' : 'hit', muted, nextStreak);
    } else {
      setMathStreak(0);
      setMathFeedback({ ok: false, text: `Answer was ${mathQuestion.answer}. Streak reset.` });
      arcadeAudio.play('miss', muted);
    }
    setMathQuestion(generateMathQuestion(1 + Math.floor(mathAnswered / 3)));
  };

  const startFlashcards = () => {
    setCardPhase('PLAYING');
    setCardIndex(0);
    setCardFlipped(false);
    setShowCardHint(false);
    setCardScore(0);
    setCardMastered(0);
    setCardStreak(0);
    setCardBestStreak(0);
    arcadeAudio.play('tap', muted);
  };

  const handleGenerateAIFlashcards = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!aiCardTopic.trim()) {
      notify('Enter a topic to generate AI flashcards.', 'error');
      return;
    }
    if (permissions?.canUseAiStudio === false) {
      notify('AI Study Coach & Flashcards are disabled by your school policy.', 'error');
      return;
    }
    setAiCardBusy(true);
    setAiCardWritingText('');
    try {
      const res = await callServerAIStreamWithResult<{
        deckTitle: string;
        cards: FlashcardItem[];
      }>(
        '/api/ai/student-coach',
        {
          mode: 'flashcards',
          topic: aiCardTopic.trim(),
          subject: aiCardSubject,
          count: aiCardCount,
          notes: aiCardNotes.trim(),
        },
        { onWriting: (text) => setAiCardWritingText(text) }
      );
      if (!Array.isArray(res.cards) || res.cards.length === 0) {
        notify('AI could not create flashcards for that topic. Try adding a few notes.', 'error');
        return;
      }
      setFlashcardsDeck(res.cards);
      setFlashcardDeckTitle(res.deckTitle || `${aiCardTopic.trim()} — AI Deck`);
      setCardPhase('PLAYING');
      setCardIndex(0);
      setCardFlipped(false);
      setShowCardHint(false);
      setCardScore(0);
      setCardMastered(0);
      setCardStreak(0);
      setCardBestStreak(0);
      arcadeAudio.play('hit', muted);
      notify(`Generated ${res.cards.length} AI flashcards for "${aiCardTopic.trim()}"!`, 'success');
    } catch (err: unknown) {
      notify(err instanceof Error ? err.message : 'Unable to generate AI flashcards.', 'error');
    } finally {
      setAiCardBusy(false);
    }
  };

  const handleGenerateStudyCoach = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!coachTopic.trim()) {
      notify('Enter an exam goal or topic for your AI Study Coach.', 'error');
      return;
    }
    if (permissions?.canUseAiStudio === false) {
      notify('AI Study Coach is disabled by your school policy.', 'error');
      return;
    }
    setCoachBusy(true);
    setCoachWritingText('');
    try {
      const res = await callServerAIStreamWithResult<{
        coaching: {
          coachSummary: string;
          recommendedMinutesPerDay: number;
          actionSteps: string[];
          selfCheckQuestions: string[];
        };
      }>(
        '/api/ai/student-coach',
        {
          mode: 'study_coach',
          topic: coachTopic.trim(),
          subject: coachSubject,
          notes: coachNotes.trim(),
        },
        { onWriting: (text) => setCoachWritingText(text) }
      );
      setCoachResult(res.coaching);
      notify('Personalized AI Study Coach plan ready!', 'success');
    } catch (err: unknown) {
      notify(err instanceof Error ? err.message : 'AI Study Coach failed.', 'error');
    } finally {
      setCoachBusy(false);
    }
  };

  const handleSaveCoachAsGoal = async () => {
    if (!coachResult || !coachTopic.trim()) return;
    try {
      await createRecord('studyPlans', {
        studentId: user.uid,
        title: `Coach Plan: ${coachTopic.trim()}`,
        subject: coachSubject,
        targetDate,
        dailyMinutes: coachResult.recommendedMinutesPerDay || 35,
        pomodoroMinutes: 0,
        completed: false,
      });
      notify('Saved AI Study Coach plan into your StudyFlow Goals!', 'success');
    } catch (err: unknown) {
      notify(err instanceof Error ? err.message : 'Unable to save study goal.', 'error');
    }
  };

  const handleGradeFlashcard = async (mastered: boolean) => {
    const nextStreak = mastered ? cardStreak + 1 : 0;
    const nextBest = Math.max(cardBestStreak, nextStreak);
    const nextScore = cardScore + (mastered ? 15 + nextStreak * 2 : 5);
    const nextMastered = cardMastered + (mastered ? 1 : 0);
    setCardScore(nextScore);
    setCardMastered(nextMastered);
    setCardStreak(nextStreak);
    setCardBestStreak(nextBest);
    arcadeAudio.play(mastered ? (nextStreak >= 2 ? 'combo' : 'hit') : 'tap', muted, nextStreak);

    if (cardIndex + 1 >= flashcardsDeck.length) {
      setCardPhase('ROUND_SUMMARY');
      arcadeAudio.play('win', muted, nextBest);
      await persistRoundScore('flashcards', nextScore, nextBest, 'STANDARD');
    } else {
      setCardIndex((i) => i + 1);
      setCardFlipped(false);
      setShowCardHint(false);
    }
  };

  const startMemoryMatch = () => {
    const deck: MemoryCard[] = [];
    MEMORY_PAIRS.forEach((p) => {
      deck.push({ uid: `${p.pairId}_t`, pairId: p.pairId, label: p.term, kind: 'TERM' });
      deck.push({ uid: `${p.pairId}_c`, pairId: p.pairId, label: p.clue, kind: 'CLUE' });
    });
    for (let i = deck.length - 1; i > 0; i--) {
      const j = Math.floor(Math.random() * (i + 1));
      [deck[i], deck[j]] = [deck[j], deck[i]];
    }
    setMemCards(deck);
    setMemOpen([]);
    setMemMatched([]);
    setMemMoves(0);
    setMemScore(0);
    setMemCombo(0);
    setMemBestCombo(0);
    setMemLocked(false);
    setMemPhase('PLAYING');
    arcadeAudio.play('tap', muted);
  };

  const handleFlipMemoryCard = (card: MemoryCard) => {
    if (memPhase !== 'PLAYING' || memLocked) return;
    if (memOpen.includes(card.uid) || memMatched.includes(card.pairId)) return;

    arcadeAudio.play('tap', muted);
    const nextOpen = [...memOpen, card.uid];
    setMemOpen(nextOpen);

    if (nextOpen.length === 2) {
      setMemLocked(true);
      const nextMoves = memMoves + 1;
      setMemMoves(nextMoves);
      const first = memCards.find((c) => c.uid === nextOpen[0]);
      const second = memCards.find((c) => c.uid === nextOpen[1]);

      if (first && second && first.pairId === second.pairId) {
        const nextMatched = [...memMatched, first.pairId];
        const nextCombo = memCombo + 1;
        const nextBestCombo = Math.max(memBestCombo, nextCombo);
        const comboBonus = 15 + nextCombo * 5;
        const nextRunningScore = memScore + comboBonus;
        setTimeout(async () => {
          setMemMatched(nextMatched);
          setMemOpen([]);
          setMemCombo(nextCombo);
          setMemBestCombo(nextBestCombo);
          setMemLocked(false);
          arcadeAudio.play(nextCombo >= 2 ? 'combo' : 'hit', muted, nextCombo);
          if (nextMatched.length === MEMORY_PAIRS.length) {
            const finalScore = Math.max(80, nextRunningScore + Math.max(0, 140 - nextMoves * 6));
            setMemScore(finalScore);
            setMemPhase('ROUND_SUMMARY');
            arcadeAudio.play('win', muted, nextBestCombo);
            await persistRoundScore(
              'memory_match',
              finalScore,
              nextBestCombo,
              'STANDARD',
              nextMoves
            );
          } else {
            setMemScore(nextRunningScore);
          }
        }, 320);
      } else {
        setTimeout(() => {
          setMemOpen([]);
          setMemCombo(0);
          setMemLocked(false);
          arcadeAudio.play('miss', muted);
        }, 700);
      }
    }
  };

  const visibleLeaderboard = useMemo(() => {
    const allowCross = permissions?.allowCrossSchoolSharing !== false;
    return arcadeScores
      .filter((s) => allowCross || s.uid === user.uid || !user.schoolId || s.schoolId === user.schoolId)
      .filter((s) => leaderboardFilter === 'ALL' || s.gameKey === leaderboardFilter)
      .sort((a, b) => b.bestScore - a.bestScore)
      .slice(0, 8);
  }, [arcadeScores, leaderboardFilter, permissions?.allowCrossSchoolSharing, user.schoolId, user.uid]);

  const handleAddPlan = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!title.trim()) return;
    setSaving(true);
    try {
      await createRecord('studyPlans', {
        studentId: user.uid,
        title: title.trim(),
        subject: subject.trim(),
        targetDate,
        dailyMinutes: Number(dailyMinutes) || 30,
        pomodoroMinutes: 0,
        completed: false,
      });
      setTitle('');
      notify('Study plan created.', 'success');
    } catch (err: unknown) {
      notify(err instanceof Error ? err.message : 'Unable to save study plan.', 'error');
    } finally {
      setSaving(false);
    }
  };

  const formatTimer = (sec: number) => {
    const m = Math.floor(sec / 60);
    const s = sec % 60;
    return `${String(m).padStart(2, '0')}:${String(s).padStart(2, '0')}`;
  };

  const chartData = useMemo(
    () =>
      studyPlans.slice(0, 6).map((p) => ({
        name: p.subject.slice(0, 12),
        goal: p.dailyMinutes,
        logged: p.pomodoroMinutes || 0,
      })),
    [studyPlans]
  );

  const handleLoadGoogleTasks = async (listId = selectedListId) => {
    setTasksLoading(true);
    setTasksError(null);
    try {
      const lists = await listGoogleTaskLists();
      setTaskLists(lists);
      const effectiveList = lists.some((l) => l.id === listId)
        ? listId
        : lists[0]?.id || '@default';
      setSelectedListId(effectiveList);
      const items = await listGoogleTasks(effectiveList);
      setGoogleTasks(items);
      notify(`Loaded ${items.length} Google Tasks.`, 'success');
    } catch (err: unknown) {
      const msg = err instanceof Error ? err.message : 'Unable to fetch Google Tasks.';
      setTasksError(
        msg === 'WORKSPACE_AUTH_REQUIRED'
          ? 'Google Tasks permission not connected yet. Connect Google Tasks below.'
          : msg
      );
    } finally {
      setTasksLoading(false);
    }
  };

  const handleConnectTasks = async () => {
    try {
      await connectWorkspaceScopes('tasks');
      await handleLoadGoogleTasks();
    } catch (err: unknown) {
      notify(err instanceof Error ? err.message : 'Google Tasks consent cancelled.', 'error');
    }
  };

  const handlePushStudyPlanToTasks = (plan: StudyPlan) => {
    askConfirm({
      title: 'Push Revision Goal to Google Tasks',
      description: `Create Google Task "${plan.title}" (${plan.subject}) due ${plan.targetDate}?`,
      confirmLabel: 'Create Google Task',
      onConfirm: async () => {
        try {
          await createGoogleTask({
            taskListId: selectedListId,
            title: `${plan.subject}: ${plan.title}`,
            notes: `StudyFlow goal (${plan.dailyMinutes} mins daily target)`,
            dueDate: plan.targetDate,
          });
          notify(`Added "${plan.title}" to Google Tasks.`, 'success');
          await handleLoadGoogleTasks(selectedListId);
        } catch (err: unknown) {
          notify(
            err instanceof Error && err.message === 'WORKSPACE_AUTH_REQUIRED'
              ? 'Connect Google Tasks permissions first.'
              : err instanceof Error
              ? err.message
              : 'Failed to create Google Task.',
            'error'
          );
        }
      },
    });
  };

  const handleCreateDirectGoogleTask = (e: React.FormEvent) => {
    e.preventDefault();
    if (!newGTaskTitle.trim()) return;
    askConfirm({
      title: 'Create Google Task',
      description: `Add "${newGTaskTitle.trim()}" to your selected Google Tasks list?`,
      confirmLabel: 'Add Task',
      onConfirm: async () => {
        try {
          await createGoogleTask({
            taskListId: selectedListId,
            title: newGTaskTitle.trim(),
            dueDate: targetDate,
          });
          setNewGTaskTitle('');
          notify('Task added to Google Tasks.', 'success');
          await handleLoadGoogleTasks(selectedListId);
        } catch (err: unknown) {
          notify(err instanceof Error ? err.message : 'Unable to create task.', 'error');
        }
      },
    });
  };

  const handleToggleGoogleTask = (task: GoogleTaskItem) => {
    const nextStatus = task.status === 'completed' ? 'needsAction' : 'completed';
    askConfirm({
      title: nextStatus === 'completed' ? 'Mark Google Task Complete' : 'Reopen Google Task',
      description: `Update "${task.title}" status in Google Tasks to ${nextStatus === 'completed' ? 'Completed' : 'Needs Action'}?`,
      confirmLabel: 'Update Task',
      onConfirm: async () => {
        try {
          await updateGoogleTask({
            taskListId: selectedListId,
            taskId: task.id,
            status: nextStatus,
          });
          await handleLoadGoogleTasks(selectedListId);
        } catch (err: unknown) {
          notify(err instanceof Error ? err.message : 'Unable to update Google Task.', 'error');
        }
      },
    });
  };

  const handleDeleteGoogleTask = (task: GoogleTaskItem) => {
    askConfirm({
      title: 'Delete Google Task',
      description: `Permanently delete "${task.title}" from Google Tasks?`,
      confirmLabel: 'Delete Task',
      variant: 'danger',
      onConfirm: async () => {
        try {
          await deleteGoogleTask({ taskListId: selectedListId, taskId: task.id });
          await handleLoadGoogleTasks(selectedListId);
        } catch (err: unknown) {
          notify(err instanceof Error ? err.message : 'Unable to delete Google Task.', 'error');
        }
      },
    });
  };

  return (
    <div className="space-y-6">
      <TabHeroBanner
        scene="arcade"
        eyebrow="Focus Timer · STEM Arcade"
        title="StudyFlow Planner, AI Study Coach & STEM Learning Arcade"
        subtitle="Goal tracking · 25/5 Focus Timer · AI Study Coach & Flashcards · 9 STEM Games & 3D Arenas · Google Tasks Sync"
      />

      {/* Pomodoro + Study Goal Tracker */}
      <div className="grid gap-6 lg:grid-cols-12">
        <div className="rounded-2xl border border-slate-200 bg-white p-5 lg:col-span-5 dark:border-slate-800 dark:bg-slate-900">
          <div className="flex items-center justify-between">
            <div className="flex items-center gap-2">
              <Timer className={`h-5 w-5 ${palette.primaryText}`} />
              <h3 className="font-display text-base font-bold text-slate-900 dark:text-white">
                {isBreak ? 'Rest Break (5m)' : 'Focus Session (25m)'}
              </h3>
            </div>
            <button
              type="button"
              onClick={() => {
                setRunning(false);
                const next = !isBreak;
                setIsBreak(next);
                setSecondsLeft(next ? 5 * 60 : 25 * 60);
              }}
              className="text-xs font-semibold text-blue-600 hover:underline dark:text-blue-400"
            >
              Switch to {isBreak ? 'Focus' : 'Break'}
            </button>
          </div>

          <div className="my-6 text-center font-mono text-5xl font-bold tracking-tight text-slate-900 tabular-nums dark:text-white">
            {formatTimer(secondsLeft)}
          </div>

          <select
            value={activePlanId}
            onChange={(e) => setActivePlanId(e.target.value)}
            className="mb-3 w-full rounded-xl border border-slate-200 px-3 py-2 text-xs dark:border-slate-700 dark:bg-slate-950"
          >
            <option value="">Link focus minutes to a study goal (optional)...</option>
            {studyPlans.map((p) => (
              <option key={p.id} value={p.id}>
                {p.title} ({p.subject})
              </option>
            ))}
          </select>

          <div className="flex gap-2">
            <button
              type="button"
              onClick={() => setRunning((r) => !r)}
              className={`inline-flex flex-1 items-center justify-center gap-1.5 rounded-xl py-2.5 text-xs font-semibold text-white ${palette.primaryBg}`}
            >
              {running ? <Pause className="h-4 w-4" /> : <Play className="h-4 w-4" />}
              <span>{running ? 'Pause' : 'Start Focus'}</span>
            </button>
            <button
              type="button"
              onClick={() => {
                setRunning(false);
                setSecondsLeft(isBreak ? 5 * 60 : 25 * 60);
              }}
              className="inline-flex items-center justify-center rounded-xl border border-slate-200 px-3.5 py-2.5 text-xs font-semibold dark:border-slate-700"
              aria-label="Reset timer"
            >
              <RotateCcw className="h-4 w-4" />
            </button>
          </div>
        </div>

        <div className="space-y-4 rounded-2xl border border-slate-200 bg-white p-5 lg:col-span-7 dark:border-slate-800 dark:bg-slate-900">
          <form onSubmit={handleAddPlan} className="grid gap-3 text-xs sm:grid-cols-4">
            <input
              required
              value={title}
              onChange={(e) => setTitle(e.target.value)}
              placeholder="Study goal (e.g. Revise Osmosis)"
              className="sm:col-span-2 rounded-xl border border-slate-200 px-3 py-2 dark:border-slate-700 dark:bg-slate-950"
            />
            <input
              value={subject}
              onChange={(e) => setSubject(e.target.value)}
              placeholder="Subject"
              className="rounded-xl border border-slate-200 px-3 py-2 dark:border-slate-700 dark:bg-slate-950"
            />
            <input
              type="number"
              min={5}
              max={480}
              value={dailyMinutes}
              onChange={(e) => setDailyMinutes(Number(e.target.value))}
              className="rounded-xl border border-slate-200 px-3 py-2 dark:border-slate-700 dark:bg-slate-950"
            />
            <input
              type="date"
              value={targetDate}
              onChange={(e) => setTargetDate(e.target.value)}
              className="rounded-xl border border-slate-200 px-3 py-2 dark:border-slate-700 dark:bg-slate-950"
            />
            <button
              type="submit"
              disabled={saving}
              className={`inline-flex items-center justify-center gap-1.5 rounded-xl px-4 py-2 font-semibold text-white sm:col-span-3 ${palette.primaryBg}`}
            >
              <Plus className="h-3.5 w-3.5" />
              <span>{saving ? 'Adding...' : 'Add Revision Goal'}</span>
            </button>
          </form>

          <div className="h-48 w-full pt-2">
            {chartData.length === 0 ? (
              <div className="flex h-full items-center justify-center rounded-xl border border-dashed border-slate-200 text-xs text-slate-400 dark:border-slate-800">
                Add study goals to track target vs. completed Pomodoro minutes.
              </div>
            ) : (
              <ResponsiveContainer width="100%" height="100%">
                <BarChart data={chartData}>
                  <CartesianGrid strokeDasharray="3 3" vertical={false} />
                  <XAxis dataKey="name" tick={{ fontSize: 11 }} />
                  <YAxis tick={{ fontSize: 11 }} />
                  <Tooltip />
                  <Bar dataKey="goal" name="Goal (mins)" fill="#94a3b8" radius={[6, 6, 0, 0]} />
                  <Bar dataKey="logged" name="Focus Logged" fill="#2563EB" radius={[6, 6, 0, 0]} />
                </BarChart>
              </ResponsiveContainer>
            )}
          </div>
        </div>
      </div>

      {/* Personalized AI Study Coach */}
      <div className="rounded-2xl border border-slate-200 bg-white p-5 dark:border-slate-800 dark:bg-slate-900">
        <div className="flex flex-wrap items-center justify-between gap-3 border-b border-slate-100 pb-4 dark:border-slate-800">
          <div className="flex items-center gap-3">
            <div>
              <div className="flex items-center gap-2">
                <Sparkles className={`h-4 w-4 ${palette.primaryText}`} />
                <h3 className="font-display text-base font-bold text-slate-900 dark:text-white">
                  Personalized AI Study Coach
                </h3>
              </div>
              <p className="text-xs text-slate-500 dark:text-slate-400">
                Get a tailored daily Pomodoro pacing roadmap, action checkpoints, and self-test questions for any exam or topic.
              </p>
            </div>
          </div>
        </div>

        <form onSubmit={handleGenerateStudyCoach} className="mt-4 grid gap-3 text-xs sm:grid-cols-12">
          <input
            required
            value={coachTopic}
            onChange={(e) => setCoachTopic(e.target.value)}
            placeholder="Exam or topic goal (e.g. Organic Chemistry Alcohols & Esters Quiz)"
            className="sm:col-span-5 rounded-xl border border-slate-200 px-3 py-2.5 dark:border-slate-700 dark:bg-slate-950"
          />
          <input
            value={coachSubject}
            onChange={(e) => setCoachSubject(e.target.value)}
            placeholder="Subject"
            className="sm:col-span-2 rounded-xl border border-slate-200 px-3 py-2.5 dark:border-slate-700 dark:bg-slate-950"
          />
          <input
            value={coachNotes}
            onChange={(e) => setCoachNotes(e.target.value)}
            placeholder="Weak spots or syllabus notes (optional)"
            className="sm:col-span-3 rounded-xl border border-slate-200 px-3 py-2.5 dark:border-slate-700 dark:bg-slate-950"
          />
          <button
            type="submit"
            disabled={coachBusy || permissions?.canUseAiStudio === false}
            className={`sm:col-span-2 inline-flex min-h-[42px] items-center justify-center gap-1.5 whitespace-nowrap shrink-0 rounded-xl px-4 py-2 font-semibold text-white disabled:opacity-50 ${palette.primaryBg}`}
          >
            <Wand2 className="h-3.5 w-3.5" />
            <span>{coachBusy ? 'Coaching...' : 'Build Coach Plan'}</span>
          </button>
        </form>

        {coachBusy && (
          <div className="mt-3">
            <AiWritingStatus active={coachBusy} writingText={coachWritingText} label="Writing coaching plan" compact />
          </div>
        )}

        {coachResult && (
          <div className="mt-4 space-y-4 rounded-2xl border border-blue-200/80 bg-blue-50/40 p-4.5 text-xs dark:border-blue-900/50 dark:bg-blue-950/20">
            <div className="flex flex-wrap items-start justify-between gap-3">
              <div className="min-w-0 flex-1 space-y-1.5">
                <FormattedAiResponse text={coachResult.coachSummary} compact />
                <div className="inline-flex items-center rounded-lg bg-blue-100/80 px-2.5 py-1 font-mono text-[11px] font-semibold tabular-nums text-blue-800 dark:bg-blue-950/60 dark:text-blue-300">
                  Recommended Daily Focus: {coachResult.recommendedMinutesPerDay} mins/day
                </div>
              </div>
              <button
                type="button"
                onClick={handleSaveCoachAsGoal}
                className="inline-flex items-center gap-1.5 whitespace-nowrap shrink-0 rounded-xl bg-emerald-600 px-3.5 py-2 text-[11px] font-semibold text-white hover:bg-emerald-700"
              >
                <Plus className="h-3.5 w-3.5" />
                <span>Save as StudyFlow Goal</span>
              </button>
            </div>
            <div className="grid gap-3 md:grid-cols-2">
              <div className="rounded-xl border border-slate-200/80 bg-white p-3.5 dark:border-slate-800 dark:bg-slate-900">
                <div className="mb-2 font-bold text-slate-900 dark:text-white">Action Checkpoints</div>
                <ul className="space-y-1.5 pl-1 text-slate-600 dark:text-slate-300">
                  {coachResult.actionSteps.map((step, idx) => (
                    <li key={idx} className="flex items-start gap-2">
                      <span className="mt-1.5 h-1.5 w-1.5 shrink-0 rounded-full bg-teal-600 dark:bg-teal-400" />
                      <span>{cleanAiPlainText(step)}</span>
                    </li>
                  ))}
                </ul>
              </div>
              <div className="rounded-xl border border-slate-200/80 bg-white p-3.5 dark:border-slate-800 dark:bg-slate-900">
                <div className="mb-2 font-bold text-slate-900 dark:text-white">Self-Test Prompts</div>
                <ul className="space-y-1.5 pl-1 text-slate-600 dark:text-slate-300">
                  {coachResult.selfCheckQuestions.map((q, idx) => (
                    <li key={idx} className="flex items-start gap-2">
                      <span className="mt-1.5 h-1.5 w-1.5 shrink-0 rounded-full bg-indigo-600 dark:bg-indigo-400" />
                      <span>{cleanAiPlainText(q)}</span>
                    </li>
                  ))}
                </ul>
              </div>
            </div>
          </div>
        )}
      </div>

      {/* Evolved STEM Learning Arcade & Campus Leaderboard */}
      <div className="grid gap-6 lg:grid-cols-12">
        <div
          ref={arcadeContainerRef}
          className={
            isFullscreen
              ? 'fixed inset-0 z-50 overflow-y-auto bg-white p-4 sm:p-6 dark:bg-slate-950'
              : 'space-y-4 rounded-2xl border border-slate-200 bg-white p-5 lg:col-span-8 dark:border-slate-800 dark:bg-slate-900'
          }
        >
          <div className={isFullscreen ? 'mx-auto max-w-6xl space-y-4' : 'space-y-4'}>
            <div className="flex flex-wrap items-center justify-between gap-3 border-b border-slate-100 pb-4 dark:border-slate-800">
              <div className="flex flex-col gap-3 sm:flex-row sm:items-center">
                {!isFullscreen && (
                  <MemphisIllustration
                    scene="arcade_legacy"
                    className="aspect-[16/9] w-full shrink-0 sm:h-28 sm:w-48"
                    imgClassName="h-full w-full object-cover bg-white"
                  />
                )}
                <div>
                  <h3 className="font-display text-base font-bold text-slate-900 dark:text-white">
                    STEM Learning Arcade {isFullscreen ? '· Theater Mode' : ''}
                  </h3>
                  <p className="text-xs text-slate-500 dark:text-slate-400">
                    9 interactive arenas · Web Audio combo feedback · Daily XP streaks &amp; achievement badges
                  </p>
                </div>
              </div>
              <div className="flex flex-wrap items-center gap-2">
                <button
                  type="button"
                  onClick={() => setMuted((m) => !m)}
                  className="inline-flex min-h-[44px] items-center gap-1.5 whitespace-nowrap shrink-0 rounded-xl border border-slate-200 px-3 py-2 text-xs font-semibold text-slate-700 hover:bg-slate-50 dark:border-slate-700 dark:text-slate-200 dark:hover:bg-slate-800"
                >
                  {muted ? <VolumeX className="h-4 w-4 text-slate-400" /> : <Volume2 className="h-4 w-4 text-emerald-600" />}
                  <span>{muted ? 'Audio Muted' : 'Sound On'}</span>
                </button>
                <button
                  type="button"
                  onClick={toggleFullscreen}
                  title="Toggle Fullscreen Theater Mode (Shortcut: F)"
                  className={`inline-flex min-h-[44px] items-center gap-1.5 whitespace-nowrap shrink-0 rounded-xl border px-3 py-2 text-xs font-semibold transition ${
                    isFullscreen
                      ? 'border-amber-500/60 bg-amber-500/10 text-amber-700 hover:bg-amber-500/20 dark:text-amber-300'
                      : 'border-slate-200 text-slate-700 hover:bg-slate-50 dark:border-slate-700 dark:text-slate-200 dark:hover:bg-slate-800'
                  }`}
                >
                  {isFullscreen ? <Minimize2 className="h-4 w-4" /> : <Maximize2 className="h-4 w-4" />}
                  <span>{isFullscreen ? 'Exit Fullscreen (Esc)' : 'Fullscreen (F)'}</span>
                </button>
              </div>
            </div>

            {/* Daily Streak, Level/XP Bar & Badges HUD */}
            {user.role !== 'PARENT' && (
              <div className="rounded-2xl border border-slate-200/80 bg-slate-50/80 p-3.5 dark:border-slate-800 dark:bg-slate-950/60">
                <div className="flex flex-wrap items-center justify-between gap-3">
                  <div className="flex flex-wrap items-center gap-3">
                    <span className={`inline-flex items-center gap-1.5 rounded-xl px-3 py-1.5 font-mono text-xs font-bold text-white ${palette.primaryBg}`}>
                      <Trophy className="h-3.5 w-3.5" />
                      Level {arcadeProfile?.level ?? 1}
                    </span>
                    <div className="min-w-[150px] space-y-1">
                      <div className="flex items-center justify-between text-[11px] font-semibold text-slate-600 dark:text-slate-300">
                        <span>Arcade XP</span>
                        <span className="font-mono tabular-nums">
                          {(arcadeProfile?.xp ?? 0) % 250} / 250 ({arcadeProfile?.xp ?? 0} total)
                        </span>
                      </div>
                      <div className="h-2 w-full overflow-hidden rounded-full bg-slate-200 dark:bg-slate-800">
                        <div
                          className="h-full rounded-full bg-gradient-to-r from-blue-600 to-emerald-500 transition-all duration-500"
                          style={{ width: `${Math.min(100, (((arcadeProfile?.xp ?? 0) % 250) / 250) * 100)}%` }}
                        />
                      </div>
                    </div>
                  </div>

                  <div className="flex flex-wrap items-center gap-2 text-xs">
                    <span className="inline-flex items-center gap-1 rounded-xl border border-amber-300/70 bg-amber-50 px-2.5 py-1.5 font-mono font-bold text-amber-800 tabular-nums dark:border-amber-800 dark:bg-amber-950/40 dark:text-amber-300">
                      <Flame className="h-3.5 w-3.5 text-amber-500" />
                      {arcadeProfile?.currentStreakDays ?? 0}d streak
                    </span>
                    <span className="inline-flex items-center gap-1 rounded-xl border border-slate-200 bg-white px-2.5 py-1.5 font-mono font-bold text-slate-700 tabular-nums dark:border-slate-700 dark:bg-slate-900 dark:text-slate-200">
                      <Zap className="h-3.5 w-3.5 text-blue-600" />
                      {arcadeProfile?.bestCombo ?? 0}x best combo
                    </span>
                    <button
                      type="button"
                      onClick={() => setShowBadges((s) => !s)}
                      className="inline-flex items-center gap-1.5 rounded-xl border border-slate-200 bg-white px-3 py-1.5 font-semibold text-slate-700 hover:bg-slate-100 dark:border-slate-700 dark:bg-slate-900 dark:text-slate-200"
                    >
                      <Medal className="h-3.5 w-3.5 text-emerald-600" />
                      <span>
                        Badges ({arcadeProfile?.badges?.length ?? 0}/{BADGE_CATALOG.length})
                      </span>
                    </button>
                  </div>
                </div>

                {showBadges && (
                  <div className="mt-3 grid gap-2 border-t border-slate-200/80 pt-3 sm:grid-cols-2 lg:grid-cols-3 dark:border-slate-800">
                    {BADGE_CATALOG.map((badge) => {
                      const earned = arcadeProfile?.badges?.includes(badge.id) ?? false;
                      return (
                        <div
                          key={badge.id}
                          className={`flex items-start gap-2 rounded-xl border p-2.5 text-xs ${
                            earned
                              ? 'border-emerald-300 bg-emerald-50/70 text-emerald-950 dark:border-emerald-800 dark:bg-emerald-950/30 dark:text-emerald-100'
                              : 'border-slate-200 bg-white/70 text-slate-500 dark:border-slate-800 dark:bg-slate-900/60 dark:text-slate-400'
                          }`}
                        >
                          {earned ? (
                            <Unlock className="mt-0.5 h-3.5 w-3.5 shrink-0 text-emerald-600" />
                          ) : (
                            <Lock className="mt-0.5 h-3.5 w-3.5 shrink-0 text-slate-400" />
                          )}
                          <div className="min-w-0">
                            <div className="flex items-center gap-1.5 font-bold">
                              <span className="truncate">{badge.label}</span>
                              <span className="text-[10px] font-semibold uppercase tracking-wide opacity-75">
                                {earned ? 'Unlocked' : 'Locked'}
                              </span>
                            </div>
                            <div className="text-[10px] leading-snug opacity-85">{badge.desc}</div>
                          </div>
                        </div>
                      );
                    })}
                  </div>
                )}
              </div>
            )}

            {/* 9-Game Selector */}
            <div className="grid gap-2 sm:grid-cols-2 md:grid-cols-3">
              {GAME_META.map((g) => {
                const selected = activeGame === g.key;
                return (
                  <button
                    key={g.key}
                    type="button"
                    onClick={() => {
                      setActiveGame(g.key);
                      arcadeAudio.play('tap', muted);
                    }}
                    className={`flex min-h-[44px] items-start gap-2.5 rounded-xl border p-3 text-left transition ${
                      selected
                        ? `${palette.primaryBg} border-transparent text-white shadow-xs`
                        : 'border-slate-200 bg-slate-50/70 text-slate-800 hover:bg-slate-100 dark:border-slate-800 dark:bg-slate-950/60 dark:text-slate-200 dark:hover:bg-slate-800'
                    }`}
                  >
                    <g.icon className="mt-0.5 h-4 w-4 shrink-0" />
                    <div className="min-w-0">
                      <div className="text-xs font-bold">{g.title}</div>
                      <div className={`text-[10px] ${selected ? 'text-white/85' : 'text-slate-500 dark:text-slate-400'}`}>
                        {g.subtitle}
                      </div>
                    </div>
                  </button>
                );
              })}
            </div>

            {/* GAME 1: WORD LAB */}
            {activeGame === 'word_lab' && (
              <div className="rounded-2xl border border-slate-200/80 bg-slate-50/70 p-4 dark:border-slate-800 dark:bg-slate-950/60">
                {wordPhase === 'TITLE_MENU' && (
                  <div className="space-y-4 py-3 text-center">
                    <div className="font-display text-lg font-bold text-slate-900 dark:text-white">
                      Word Lab: Tiered STEM Unscramble
                    </div>
                    <p className="mx-auto max-w-md text-xs text-slate-600 dark:text-slate-300">
                      Tap scrambled letter tiles or type the scientific term directly to build your streak multiplier. Select a difficulty tier to begin.
                    </p>
                    <div className="flex flex-wrap justify-center gap-2">
                      {(['Foundation', 'Standard', 'Mastery'] as WordTier[]).map((tier) => (
                        <button
                          key={tier}
                          type="button"
                          onClick={() => setWordTier(tier)}
                          className={`min-h-[44px] rounded-xl border px-4 py-2 text-xs font-semibold ${
                            wordTier === tier
                              ? 'border-blue-600 bg-blue-600 text-white'
                              : 'border-slate-200 bg-white text-slate-700 dark:border-slate-700 dark:bg-slate-900 dark:text-slate-200'
                          }`}
                        >
                          {tier} ({STEM_WORDS.filter((w) => w.tier === tier).length} terms)
                        </button>
                      ))}
                    </div>
                    <button
                      type="button"
                      onClick={startWordRound}
                      className={`inline-flex min-h-[44px] items-center gap-2 rounded-xl px-6 py-2.5 text-xs font-semibold text-white ${palette.primaryBg}`}
                    >
                      <Play className="h-4 w-4" />
                      <span>Start {wordTier} Round</span>
                    </button>
                  </div>
                )}

                {wordPhase === 'PLAYING' && (
                  <div className="space-y-4">
                    <div className="flex flex-wrap items-center justify-between gap-2 text-xs">
                      <div className="font-semibold text-slate-700 dark:text-slate-200">
                        Word {wordRoundIdx + 1} / {tierWords.length} · Subject: {currentWord.subject} ({wordTier})
                      </div>
                      <div className="flex items-center gap-3 font-mono font-bold tabular-nums">
                        {wordStreak >= 2 && (
                          <span className="inline-flex items-center gap-1 rounded-lg bg-amber-500/20 px-2 py-0.5 text-[11px] font-bold text-amber-700 transition-transform duration-200 dark:text-amber-300">
                            <Flame className="h-3.5 w-3.5" />
                            {1 + Math.floor(wordStreak / 2)}x COMBO
                          </span>
                        )}
                        <span className="inline-flex items-center gap-1 text-amber-600 dark:text-amber-400">
                          Streak {wordStreak}
                        </span>
                        <span className="text-emerald-600 dark:text-emerald-400">Score: {wordScore}</span>
                      </div>
                    </div>
                    <div className="h-1.5 w-full overflow-hidden rounded-full bg-slate-200 dark:bg-slate-800">
                      <div
                        className="h-full rounded-full bg-blue-600 transition-all duration-300"
                        style={{ width: `${((wordRoundIdx + 1) / tierWords.length) * 100}%` }}
                      />
                    </div>
                    <div className="rounded-xl border border-slate-200 bg-white p-3 text-xs text-slate-600 dark:border-slate-800 dark:bg-slate-900 dark:text-slate-300">
                      <strong>Scientific Clue:</strong> {currentWord.hint}
                    </div>
                    <div className="flex flex-wrap justify-center gap-2 rounded-xl bg-white p-4 shadow-xs dark:bg-slate-900">
                      {scrambledTiles.map((tile) => (
                        <button
                          key={tile.id}
                          type="button"
                          onClick={() => {
                            if (wordGuess.length < currentWord.word.length) {
                              setWordGuess((prev) => `${prev}${tile.ch}`);
                              arcadeAudio.play('tap', muted);
                            }
                          }}
                          className="flex h-11 w-10 items-center justify-center rounded-xl border border-slate-200 bg-slate-50 font-mono text-lg font-bold text-slate-900 transition hover:-translate-y-0.5 hover:border-blue-500 hover:bg-blue-50 dark:border-slate-700 dark:bg-slate-800 dark:text-white dark:hover:bg-slate-700"
                        >
                          {tile.ch}
                        </button>
                      ))}
                    </div>
                    {wordFeedback && (
                      <div
                        className={`flex items-center gap-2 rounded-xl px-3 py-2 text-xs font-semibold ${
                          wordFeedback.ok
                            ? 'bg-emerald-500/15 text-emerald-800 dark:text-emerald-300'
                            : 'bg-amber-500/15 text-amber-800 dark:text-amber-300'
                        }`}
                      >
                        <CheckCircle2 className="h-4 w-4 shrink-0" />
                        <span>{wordFeedback.text}</span>
                      </div>
                    )}
                    <form onSubmit={checkWordGuess} className="flex flex-wrap gap-2 text-xs">
                      <input
                        value={wordGuess}
                        onChange={(e) => setWordGuess(e.target.value)}
                        placeholder="Click tiles above or type term..."
                        className="min-h-[44px] flex-1 rounded-xl border border-slate-200 bg-white px-3.5 py-2 font-mono uppercase dark:border-slate-700 dark:bg-slate-900"
                      />
                      <button
                        type="button"
                        onClick={() => {
                          setWordGuess((g) => g.slice(0, -1));
                          arcadeAudio.play('tap', muted);
                        }}
                        className="min-h-[44px] rounded-xl border border-slate-200 bg-white px-3 py-2 font-semibold text-slate-700 hover:bg-slate-100 dark:border-slate-700 dark:bg-slate-900 dark:text-slate-200"
                      >
                        Backspace
                      </button>
                      <button
                        type="button"
                        onClick={handleRevealHintLetter}
                        className="inline-flex min-h-[44px] items-center gap-1 rounded-xl border border-slate-200 bg-white px-3.5 py-2 font-semibold text-slate-700 hover:bg-slate-100 dark:border-slate-700 dark:bg-slate-900 dark:text-slate-200"
                      >
                        <HelpCircle className="h-3.5 w-3.5" />
                        <span>Hint (-2 pts)</span>
                      </button>
                      <button
                        type="submit"
                        className={`min-h-[44px] rounded-xl px-5 py-2 font-semibold text-white ${palette.primaryBg}`}
                      >
                        Submit
                      </button>
                      <button
                        type="button"
                        onClick={handleFinishWordEarly}
                        className="min-h-[44px] rounded-xl border border-slate-200 px-3.5 py-2 font-semibold text-slate-600 dark:border-slate-700 dark:text-slate-300"
                      >
                        Finish
                      </button>
                    </form>
                  </div>
                )}

                {wordPhase === 'ROUND_SUMMARY' && (
                  <div className="space-y-3 py-3 text-center">
                    <Award className="mx-auto h-9 w-9 text-emerald-600" />
                    <div className="font-display text-lg font-bold text-slate-900 dark:text-white">
                      Word Lab Round Complete
                    </div>
                    <div className="text-xs text-slate-600 dark:text-slate-300">
                      Final Score: <strong className="font-mono text-emerald-600">{wordScore} pts</strong> · Solved:{' '}
                      <strong>{wordSolvedCount}/{tierWords.length}</strong> · Best Streak:{' '}
                      <strong>{wordBestStreak}x</strong>
                    </div>
                    <div className="flex flex-wrap justify-center gap-2 pt-1">
                      <button
                        type="button"
                        onClick={startWordRound}
                        className={`inline-flex min-h-[44px] items-center gap-1.5 rounded-xl px-5 py-2 text-xs font-semibold text-white ${palette.primaryBg}`}
                      >
                        <RotateCcw className="h-3.5 w-3.5" />
                        <span>Play Again</span>
                      </button>
                      <button
                        type="button"
                        onClick={() => setWordPhase('TITLE_MENU')}
                        className="min-h-[44px] rounded-xl border border-slate-200 bg-white px-4 py-2 text-xs font-semibold text-slate-700 dark:border-slate-700 dark:bg-slate-900 dark:text-slate-200"
                      >
                        Change Tier
                      </button>
                    </div>
                  </div>
                )}
              </div>
            )}

            {/* GAME 2: STEM MATH SPRINT */}
            {activeGame === 'math_sprint' && (
              <div className="rounded-2xl border border-slate-200/80 bg-slate-50/70 p-4 dark:border-slate-800 dark:bg-slate-950/60">
                {mathPhase === 'TITLE_MENU' && (
                  <div className="space-y-3 py-4 text-center">
                    <Calculator className="mx-auto h-9 w-9 text-blue-600" />
                    <div className="font-display text-lg font-bold text-slate-900 dark:text-white">
                      STEM Math &amp; Physics 45s Sprint
                    </div>
                    <p className="mx-auto max-w-md text-xs text-slate-600 dark:text-slate-300">
                      Rapid-fire mental arithmetic, linear algebra, percentages, and Ohm&apos;s Law problems. Build consecutive streaks for bonus points.
                    </p>
                    <button
                      type="button"
                      onClick={startMathSprint}
                      className={`inline-flex min-h-[44px] items-center gap-2 rounded-xl px-6 py-2.5 text-xs font-semibold text-white ${palette.primaryBg}`}
                    >
                      <Zap className="h-4 w-4" />
                      <span>Start 45s Sprint</span>
                    </button>
                  </div>
                )}

                {mathPhase === 'PLAYING' && (
                  <div className="space-y-4">
                    <div className="flex flex-wrap items-center justify-between gap-2 text-xs">
                      <span className="font-semibold text-slate-700 dark:text-slate-200">
                        Topic: {mathQuestion.topic} · Solved: {mathAnswered}
                      </span>
                      <div className="flex items-center gap-3 font-mono font-bold tabular-nums">
                        {mathStreak >= 2 && (
                          <span className="inline-flex items-center gap-1 rounded-lg bg-amber-500/20 px-2 py-0.5 text-[11px] font-bold text-amber-700 dark:text-amber-300">
                            <Flame className="h-3.5 w-3.5" />
                            {mathStreak}x COMBO
                          </span>
                        )}
                        <span className="text-rose-600 dark:text-rose-400">Time: {mathSeconds}s</span>
                        <span className="text-emerald-600 dark:text-emerald-400">Score: {mathScore}</span>
                      </div>
                    </div>
                    <div className="h-2 w-full overflow-hidden rounded-full bg-slate-200 dark:bg-slate-800">
                      <div
                        className={`h-full rounded-full transition-all duration-500 ${
                          mathSeconds <= 10 ? 'bg-rose-500' : 'bg-blue-600'
                        }`}
                        style={{ width: `${(mathSeconds / 45) * 100}%` }}
                      />
                    </div>
                    <div className="rounded-xl bg-white py-5 text-center font-display text-xl font-bold text-slate-900 shadow-xs dark:bg-slate-900 dark:text-white">
                      {mathQuestion.prompt}
                    </div>
                    {mathFeedback && (
                      <div
                        className={`rounded-xl px-3 py-1.5 text-center text-xs font-semibold ${
                          mathFeedback.ok
                            ? 'bg-emerald-500/15 text-emerald-700 dark:text-emerald-300'
                            : 'bg-rose-500/15 text-rose-700 dark:text-rose-300'
                        }`}
                      >
                        {mathFeedback.text}
                      </div>
                    )}
                    <div className="grid grid-cols-2 gap-3 sm:grid-cols-4">
                      {mathQuestion.choices.map((ch) => (
                        <button
                          key={ch}
                          type="button"
                          onClick={() => answerMathChoice(ch)}
                          className="min-h-[48px] rounded-xl border border-slate-200 bg-white font-mono text-base font-bold text-slate-900 transition hover:-translate-y-0.5 hover:border-blue-500 hover:bg-blue-50 dark:border-slate-700 dark:bg-slate-900 dark:text-white dark:hover:bg-slate-800"
                        >
                          {ch}
                        </button>
                      ))}
                    </div>
                  </div>
                )}

                {mathPhase === 'ROUND_SUMMARY' && (
                  <div className="space-y-3 py-4 text-center">
                    <Trophy className="mx-auto h-9 w-9 text-amber-500" />
                    <div className="font-display text-lg font-bold text-slate-900 dark:text-white">
                      Sprint Time&apos;s Up!
                    </div>
                    <div className="text-xs text-slate-600 dark:text-slate-300">
                      Score: <strong className="font-mono text-emerald-600">{mathScore} pts</strong> · Correct:{' '}
                      <strong>{mathAnswered}</strong> · Best Streak: <strong>{mathBestStreak}x</strong>
                    </div>
                    <button
                      type="button"
                      onClick={startMathSprint}
                      className={`inline-flex min-h-[44px] items-center gap-1.5 rounded-xl px-5 py-2 text-xs font-semibold text-white ${palette.primaryBg}`}
                    >
                      <RotateCcw className="h-3.5 w-3.5" />
                      <span>Sprint Again</span>
                    </button>
                  </div>
                )}
              </div>
            )}

            {/* GAME 3: QUIZ FLASHCARDS + AI DECK GENERATOR */}
            {activeGame === 'flashcards' && (
              <div className="rounded-2xl border border-slate-200/80 bg-slate-50/70 p-4 dark:border-slate-800 dark:bg-slate-950/60">
                {cardPhase === 'TITLE_MENU' && (
                  <div className="space-y-4 py-3">
                    <div className="space-y-2 text-center">
                      <Layers className="mx-auto h-9 w-9 text-emerald-600" />
                      <div className="font-display text-lg font-bold text-slate-900 dark:text-white">
                        {flashcardDeckTitle}
                      </div>
                      <p className="mx-auto max-w-md text-xs text-slate-600 dark:text-slate-300">
                        Practice active recall with the active {flashcardsDeck.length}-card deck or generate a custom Gemini AI flashcard deck from your topic or class notes.
                      </p>
                      <div className="flex flex-wrap justify-center gap-2 pt-1">
                        <button
                          type="button"
                          onClick={startFlashcards}
                          className={`inline-flex min-h-[44px] items-center gap-2 rounded-xl px-6 py-2.5 text-xs font-semibold text-white ${palette.primaryBg}`}
                        >
                          <Play className="h-4 w-4" />
                          <span>Start {flashcardsDeck.length}-Card Deck</span>
                        </button>
                        {flashcardsDeck !== STEM_FLASHCARDS && (
                          <button
                            type="button"
                            onClick={() => {
                              setFlashcardsDeck(STEM_FLASHCARDS);
                              setFlashcardDeckTitle('STEM Active Recall Deck');
                            }}
                            className="min-h-[44px] rounded-xl border border-slate-200 bg-white px-4 py-2 text-xs font-semibold text-slate-700 dark:border-slate-700 dark:bg-slate-900 dark:text-slate-200"
                          >
                            Reset Default STEM Deck
                          </button>
                        )}
                      </div>
                    </div>

                    <form
                      onSubmit={handleGenerateAIFlashcards}
                      className="space-y-2.5 rounded-xl border border-slate-200 bg-white p-3.5 text-xs dark:border-slate-800 dark:bg-slate-900"
                    >
                      <div className="flex items-center gap-1.5 font-bold text-slate-900 dark:text-white">
                        <Sparkles className="h-3.5 w-3.5 text-blue-600 dark:text-blue-400" />
                        <span>AI Flashcards Generator (Gemini)</span>
                      </div>
                      <div className="grid gap-2 sm:grid-cols-4">
                        <input
                          required
                          value={aiCardTopic}
                          onChange={(e) => setAiCardTopic(e.target.value)}
                          placeholder="Topic (e.g. Photosynthesis Calvin Cycle)"
                          className="sm:col-span-2 rounded-xl border border-slate-200 px-3 py-2 dark:border-slate-700 dark:bg-slate-950"
                        />
                        <input
                          value={aiCardSubject}
                          onChange={(e) => setAiCardSubject(e.target.value)}
                          placeholder="Subject"
                          className="rounded-xl border border-slate-200 px-3 py-2 dark:border-slate-700 dark:bg-slate-950"
                        />
                        <select
                          value={aiCardCount}
                          onChange={(e) => setAiCardCount(Number(e.target.value))}
                          className="rounded-xl border border-slate-200 bg-white px-3 py-2 dark:border-slate-700 dark:bg-slate-950"
                        >
                          <option value={4}>4 Cards</option>
                          <option value={6}>6 Cards</option>
                          <option value={8}>8 Cards</option>
                          <option value={10}>10 Cards</option>
                        </select>
                      </div>
                      <div className="flex flex-wrap gap-2">
                        <input
                          value={aiCardNotes}
                          onChange={(e) => setAiCardNotes(e.target.value)}
                          placeholder="Optional syllabus notes to turn into flashcards..."
                          className="min-w-0 flex-1 rounded-xl border border-slate-200 px-3 py-2 dark:border-slate-700 dark:bg-slate-950"
                        />
                        <button
                          type="submit"
                          disabled={aiCardBusy || permissions?.canUseAiStudio === false}
                          className="inline-flex min-h-[40px] items-center gap-1.5 whitespace-nowrap shrink-0 rounded-xl bg-blue-600 px-4 py-2 font-semibold text-white hover:bg-blue-700 disabled:opacity-50"
                        >
                          <Sparkles className="h-3.5 w-3.5" />
                          <span>{aiCardBusy ? 'Generating Deck...' : 'Generate & Play AI Deck'}</span>
                        </button>
                      </div>
                      {aiCardBusy && (
                        <AiWritingStatus active={aiCardBusy} writingText={aiCardWritingText} label="Writing flashcards" compact />
                      )}
                    </form>
                  </div>
                )}

                {cardPhase === 'PLAYING' && (
                  <div className="space-y-4">
                    <div className="flex flex-wrap items-center justify-between gap-2 text-xs">
                      <span className="font-semibold text-slate-700 dark:text-slate-200">
                        Card {cardIndex + 1} / {flashcardsDeck.length} · {flashcardsDeck[cardIndex]?.subject || 'STEM'}
                      </span>
                      <div className="flex items-center gap-2 font-mono font-bold tabular-nums">
                        {cardStreak >= 2 && (
                          <span className="inline-flex items-center gap-1 rounded-lg bg-amber-500/20 px-2 py-0.5 text-[11px] font-bold text-amber-700 dark:text-amber-300">
                            <Flame className="h-3.5 w-3.5" />
                            {cardStreak}x STREAK
                          </span>
                        )}
                        <span className="text-emerald-600 dark:text-emerald-400">
                          Score: {cardScore} · Mastered: {cardMastered}
                        </span>
                      </div>
                    </div>
                    <div className="h-1.5 w-full overflow-hidden rounded-full bg-slate-200 dark:bg-slate-800">
                      <div
                        className="h-full rounded-full bg-emerald-600 transition-all duration-300"
                        style={{ width: `${((cardIndex + 1) / flashcardsDeck.length) * 100}%` }}
                      />
                    </div>
                    <div
                      className={`rounded-2xl border p-5 text-center shadow-xs transition-all duration-300 ${
                        cardFlipped
                          ? 'border-emerald-300 bg-emerald-50/40 dark:border-emerald-800 dark:bg-emerald-950/20'
                          : 'border-slate-200 bg-white dark:border-slate-800 dark:bg-slate-900'
                      }`}
                    >
                      <div
                        className={`text-[11px] font-bold uppercase tracking-wider ${
                          cardFlipped ? 'text-emerald-700 dark:text-emerald-400' : 'text-blue-600 dark:text-blue-400'
                        }`}
                      >
                        {cardFlipped ? 'Model Answer & Explanation' : 'Prompt Question'}
                      </div>
                      <div className="mt-2 text-sm font-semibold leading-relaxed text-slate-900 dark:text-white">
                        {cardFlipped
                          ? flashcardsDeck[cardIndex]?.answer
                          : flashcardsDeck[cardIndex]?.question}
                      </div>
                      {!cardFlipped && showCardHint && flashcardsDeck[cardIndex]?.hint && (
                        <div className="mt-3 rounded-xl bg-amber-50 px-3 py-2 text-xs text-amber-800 dark:bg-amber-950/30 dark:text-amber-300">
                          <strong>Hint:</strong> {flashcardsDeck[cardIndex]?.hint}
                        </div>
                      )}
                    </div>
                    <div className="flex flex-wrap justify-center gap-2">
                      {!cardFlipped ? (
                        <>
                          {flashcardsDeck[cardIndex]?.hint && !showCardHint && (
                            <button
                              type="button"
                              onClick={() => setShowCardHint(true)}
                              className="inline-flex min-h-[44px] items-center gap-1.5 rounded-xl border border-slate-200 bg-white px-4 py-2 text-xs font-semibold text-slate-700 hover:bg-slate-50 dark:border-slate-700 dark:bg-slate-900 dark:text-slate-200"
                            >
                              <HelpCircle className="h-3.5 w-3.5" />
                              <span>Show Hint</span>
                            </button>
                          )}
                          <button
                            type="button"
                            onClick={() => {
                              setCardFlipped(true);
                              arcadeAudio.play('tap', muted);
                            }}
                            className={`min-h-[44px] rounded-xl px-6 py-2 text-xs font-semibold text-white ${palette.primaryBg}`}
                          >
                            Flip Card to Check Answer
                          </button>
                        </>
                      ) : (
                        <>
                          <button
                            type="button"
                            onClick={() => handleGradeFlashcard(false)}
                            className="min-h-[44px] rounded-xl border border-amber-300 bg-amber-50 px-5 py-2 text-xs font-semibold text-amber-800 hover:bg-amber-100 dark:border-amber-800 dark:bg-amber-950/40 dark:text-amber-300"
                          >
                            Needs Review (+5 pts)
                          </button>
                          <button
                            type="button"
                            onClick={() => handleGradeFlashcard(true)}
                            className="min-h-[44px] rounded-xl bg-emerald-600 px-5 py-2 text-xs font-semibold text-white hover:bg-emerald-700"
                          >
                            Mastered Concept (+15+ pts)
                          </button>
                        </>
                      )}
                    </div>
                  </div>
                )}

                {cardPhase === 'ROUND_SUMMARY' && (
                  <div className="space-y-3 py-4 text-center">
                    <CheckCircle2 className="mx-auto h-9 w-9 text-emerald-600" />
                    <div className="font-display text-lg font-bold text-slate-900 dark:text-white">
                      Flashcard Session Complete
                    </div>
                    <div className="text-xs text-slate-600 dark:text-slate-300">
                      Score: <strong className="font-mono text-emerald-600">{cardScore} pts</strong> · Mastered:{' '}
                      <strong>{cardMastered}/{flashcardsDeck.length}</strong> · Best Streak: <strong>{cardBestStreak}x</strong>
                    </div>
                    <div className="flex flex-wrap justify-center gap-2">
                      <button
                        type="button"
                        onClick={startFlashcards}
                        className={`inline-flex min-h-[44px] items-center gap-1.5 rounded-xl px-5 py-2 text-xs font-semibold text-white ${palette.primaryBg}`}
                      >
                        <RotateCcw className="h-3.5 w-3.5" />
                        <span>Review Deck Again</span>
                      </button>
                      <button
                        type="button"
                        onClick={() => setCardPhase('TITLE_MENU')}
                        className="min-h-[44px] rounded-xl border border-slate-200 bg-white px-4 py-2 text-xs font-semibold text-slate-700 dark:border-slate-700 dark:bg-slate-900 dark:text-slate-200"
                      >
                        Generate New AI Deck
                      </button>
                    </div>
                  </div>
                )}
              </div>
            )}

            {/* GAME 4: MEMORY MATCH */}
            {activeGame === 'memory_match' && (
              <div className="rounded-2xl border border-slate-200/80 bg-slate-50/70 p-4 dark:border-slate-800 dark:bg-slate-950/60">
                {memPhase === 'TITLE_MENU' && (
                  <div className="space-y-3 py-4 text-center">
                    <Brain className="mx-auto h-9 w-9 text-violet-600" />
                    <div className="font-display text-lg font-bold text-slate-900 dark:text-white">
                      Science &amp; Coding Memory Match
                    </div>
                    <p className="mx-auto max-w-md text-xs text-slate-600 dark:text-slate-300">
                      Match all 6 scientific and computer science terms with their definitions. Chain consecutive matches for escalating combo multipliers!
                    </p>
                    <button
                      type="button"
                      onClick={startMemoryMatch}
                      className={`inline-flex min-h-[44px] items-center gap-2 rounded-xl px-6 py-2.5 text-xs font-semibold text-white ${palette.primaryBg}`}
                    >
                      <Play className="h-4 w-4" />
                      <span>Deal 12-Card Board</span>
                    </button>
                  </div>
                )}

                {memPhase === 'PLAYING' && (
                  <div className="space-y-3">
                    <div className="flex flex-wrap items-center justify-between gap-2 text-xs">
                      <span className="font-semibold text-slate-700 dark:text-slate-200">
                        Matched Pairs: {memMatched.length} / {MEMORY_PAIRS.length}
                      </span>
                      <div className="flex items-center gap-3 font-mono font-bold tabular-nums">
                        {memCombo >= 2 && (
                          <span className="inline-flex items-center gap-1 rounded-lg bg-amber-500/20 px-2 py-0.5 text-[11px] font-bold text-amber-700 dark:text-amber-300">
                            <Flame className="h-3.5 w-3.5" />
                            {memCombo}x COMBO
                          </span>
                        )}
                        <span className="text-emerald-600 dark:text-emerald-400">Score: {memScore}</span>
                        <span className="text-slate-600 dark:text-slate-300">Moves: {memMoves}</span>
                        <button
                          type="button"
                          onClick={startMemoryMatch}
                          className="font-sans font-semibold text-blue-600 hover:underline dark:text-blue-400"
                        >
                          Restart
                        </button>
                      </div>
                    </div>
                    <div className="grid grid-cols-2 gap-2.5 sm:grid-cols-3 lg:grid-cols-4">
                      {memCards.map((card) => {
                        const isMatched = memMatched.includes(card.pairId);
                        const isFlipped = isMatched || memOpen.includes(card.uid);
                        return (
                          <button
                            key={card.uid}
                            type="button"
                            disabled={isMatched}
                            onClick={() => handleFlipMemoryCard(card)}
                            className={`flex min-h-[78px] items-center justify-center rounded-xl border p-2.5 text-center text-[11px] font-semibold transition duration-200 ${
                              isMatched
                                ? 'scale-[0.98] border-emerald-300 bg-emerald-50 text-emerald-900 dark:border-emerald-800 dark:bg-emerald-950/40 dark:text-emerald-200'
                                : isFlipped
                                ? 'border-blue-400 bg-white text-slate-900 shadow-xs dark:border-blue-600 dark:bg-slate-900 dark:text-white'
                                : 'border-slate-200 bg-slate-800 text-slate-200 hover:-translate-y-0.5 hover:bg-slate-700 dark:border-slate-700 dark:bg-slate-900 dark:hover:bg-slate-800'
                            }`}
                          >
                            {isFlipped ? (
                              <span>{card.label}</span>
                            ) : (
                              <span className="font-mono text-xs tracking-widest opacity-80">EDUPULSE</span>
                            )}
                          </button>
                        );
                      })}
                    </div>
                  </div>
                )}

                {memPhase === 'ROUND_SUMMARY' && (
                  <div className="space-y-3 py-4 text-center">
                    <Trophy className="mx-auto h-9 w-9 text-emerald-600" />
                    <div className="font-display text-lg font-bold text-slate-900 dark:text-white">
                      All Pairs Matched!
                    </div>
                    <div className="text-xs text-slate-600 dark:text-slate-300">
                      Score: <strong className="font-mono text-emerald-600">{memScore} pts</strong> · Completed in{' '}
                      <strong>{memMoves} moves</strong> · Best Combo: <strong>{memBestCombo}x</strong>
                    </div>
                    <button
                      type="button"
                      onClick={startMemoryMatch}
                      className={`inline-flex min-h-[44px] items-center gap-1.5 rounded-xl px-5 py-2 text-xs font-semibold text-white ${palette.primaryBg}`}
                    >
                      <RotateCcw className="h-3.5 w-3.5" />
                      <span>Shuffle &amp; Replay</span>
                    </button>
                  </div>
                )}
              </div>
            )}

            {/* GAME 5: 3D STATUESQUE WIZARD CHESS */}
            {activeGame === 'wizard_chess' && (
              <React.Suspense
                fallback={
                  <div className="flex h-80 items-center justify-center rounded-2xl border border-slate-200 bg-slate-50 text-xs font-medium text-slate-600 dark:border-slate-800 dark:bg-slate-900 dark:text-slate-300">
                    Loading 3D Wizard Chess engine...
                  </div>
                }
              >
                <WizardChess3D
                  palette={palette}
                  muted={muted}
                  notify={notify}
                  isFullscreen={isFullscreen}
                  onToggleFullscreen={toggleFullscreen}
                  onMatchComplete={(summary) => {
                    const diffMap: Record<typeof summary.difficulty, ArcadeDifficulty> = {
                      APPRENTICE: 'FOUNDATION',
                      SCHOLAR: 'STANDARD',
                      GRANDMASTER: 'MASTERY',
                    };
                    void persistRoundScore(
                      'wizard_chess',
                      summary.score,
                      summary.streak,
                      diffMap[summary.difficulty],
                      summary.moves,
                      summary.outcome === 'WIN' ? ['SANCTUARY_CHESS'] : []
                    );
                    notify(
                      summary.outcome === 'WIN'
                        ? `Wizard Chess Victory! +${summary.score} pts synced to Campus Leaderboard.`
                        : `Wizard Chess match recorded (${summary.score} pts).`,
                      summary.outcome === 'WIN' ? 'success' : 'info'
                    );
                  }}
                />
              </React.Suspense>
            )}

            {/* GAME 6: 3D MARBLE CHECKERS */}
            {activeGame === 'marble_checkers' && (
              <React.Suspense
                fallback={
                  <div className="flex h-80 items-center justify-center rounded-2xl border border-slate-200 bg-slate-50 text-xs font-medium text-slate-600 dark:border-slate-800 dark:bg-slate-900 dark:text-slate-300">
                    Loading 3D Marble Checkers engine...
                  </div>
                }
              >
                <MarbleCheckers3D
                  palette={palette}
                  muted={muted}
                  notify={notify}
                  isFullscreen={isFullscreen}
                  onToggleFullscreen={toggleFullscreen}
                  onMatchComplete={(summary) => {
                    const diffMap: Record<typeof summary.difficulty, ArcadeDifficulty> = {
                      APPRENTICE: 'FOUNDATION',
                      SCHOLAR: 'STANDARD',
                      GRANDMASTER: 'MASTERY',
                    };
                    void persistRoundScore(
                      'marble_checkers',
                      summary.score,
                      summary.streak,
                      diffMap[summary.difficulty],
                      summary.moves,
                      summary.outcome === 'WIN' ? ['CHECKERS_CROWN'] : []
                    );
                    notify(
                      summary.outcome === 'WIN'
                        ? `Marble Checkers Victory! +${summary.score} pts synced to Campus Leaderboard.`
                        : `Marble Checkers match recorded (${summary.score} pts).`,
                      summary.outcome === 'WIN' ? 'success' : 'info'
                    );
                  }}
                />
              </React.Suspense>
            )}

            {/* GAME 7: LOGIC CIRCUIT LAB */}
            {activeGame === 'logic_circuits' && (
              <LogicCircuitLabGame
                palette={palette}
                muted={muted}
                isFullscreen={isFullscreen}
                onToggleFullscreen={toggleFullscreen}
                onComplete={(res) => {
                  void persistRoundScore(
                    'logic_circuits',
                    res.score,
                    res.streak,
                    'STANDARD',
                    res.moves,
                    ['CIRCUIT_ARCHITECT']
                  );
                  notify(`Logic Circuit Lab complete! +${res.score} pts synced.`, 'success');
                }}
              />
            )}

            {/* GAME 8: ARCANE CIPHER BREAKER */}
            {activeGame === 'cipher_breaker' && (
              <CipherBreakerGame
                palette={palette}
                muted={muted}
                isFullscreen={isFullscreen}
                onToggleFullscreen={toggleFullscreen}
                onComplete={(res) => {
                  void persistRoundScore(
                    'cipher_breaker',
                    res.score,
                    res.streak,
                    'STANDARD',
                    res.moves,
                    ['CIPHER_ACE']
                  );
                  notify(`Cipher Breaker run complete! +${res.score} pts synced.`, 'success');
                }}
              />
            )}

            {/* GAME 9: ORBITAL PHYSICS SLINGSHOT */}
            {activeGame === 'orbital_slingshot' && (
              <OrbitalSlingshotGame
                palette={palette}
                muted={muted}
                isFullscreen={isFullscreen}
                onToggleFullscreen={toggleFullscreen}
                onComplete={(res) => {
                  void persistRoundScore(
                    'orbital_slingshot',
                    res.score,
                    res.streak,
                    'STANDARD',
                    res.moves,
                    ['ORBITAL_NAVIGATOR']
                  );
                  notify(`Orbital Slingshot mission complete! +${res.score} pts synced.`, 'success');
                }}
              />
            )}
          </div>
        </div>

        {/* Campus Leaderboard */}
        <div className="rounded-2xl border border-slate-200 bg-white p-5 lg:col-span-4 dark:border-slate-800 dark:bg-slate-900">
          <div className="flex items-center justify-between gap-2">
            <div className="flex items-center gap-2">
              <Trophy className="h-5 w-5 text-amber-500" />
              <h3 className="font-display text-base font-bold text-slate-900 dark:text-white">
                Campus Leaderboard
              </h3>
            </div>
            {savingScore && <span className="text-[11px] text-slate-400">Syncing...</span>}
          </div>
          <p className="mt-0.5 text-[11px] text-slate-500 dark:text-slate-400">
            {permissions?.allowCrossSchoolSharing === false
              ? 'Scoped to your campus only by organization policy (zero email/PII shown).'
              : 'Top verified scores across participating campuses (zero email/PII shown).'}
          </p>

          <select
            value={leaderboardFilter}
            onChange={(e) => setLeaderboardFilter(e.target.value as ArcadeGameKey | 'ALL')}
            className="mt-3 w-full rounded-xl border border-slate-200 bg-white px-3 py-2 text-xs dark:border-slate-700 dark:bg-slate-950"
          >
            <option value="ALL">All Arcade Games</option>
            <option value="word_lab">Word Lab</option>
            <option value="math_sprint">STEM Math Sprint</option>
            <option value="flashcards">Quiz Flashcards</option>
            <option value="memory_match">Memory Match</option>
            <option value="wizard_chess">3D Wizard Chess</option>
            <option value="marble_checkers">3D Marble Checkers</option>
            <option value="logic_circuits">Logic Circuit Lab</option>
            <option value="cipher_breaker">Cipher Breaker</option>
            <option value="orbital_slingshot">Orbital Slingshot</option>
          </select>

          <div className="mt-3 space-y-2">
            {visibleLeaderboard.map((entry, idx) => {
              const safeDisplay = anonymizeLeaderboardDisplayName(entry.displayName, entry.uid);
              return (
              <div
                key={entry.id}
                className="flex items-center justify-between gap-2 rounded-xl border border-slate-200/80 px-3 py-2 text-xs dark:border-slate-800"
              >
                <div className="flex min-w-0 items-center gap-2.5">
                  <span
                    className={`flex h-6 w-6 shrink-0 items-center justify-center rounded-lg font-mono text-[11px] font-bold ${
                      idx === 0
                        ? 'bg-amber-500 text-white'
                        : idx === 1
                        ? 'bg-slate-400 text-white'
                        : idx === 2
                        ? 'bg-amber-700 text-white'
                        : 'bg-slate-100 text-slate-600 dark:bg-slate-800 dark:text-slate-300'
                    }`}
                  >
                    {idx + 1}
                  </span>
                  <div className="flex h-7 w-7 shrink-0 items-center justify-center rounded-full bg-slate-100 text-[11px] font-bold text-slate-700 dark:bg-slate-800 dark:text-slate-200">
                    {(safeDisplay || 'S').slice(0, 1).toUpperCase()}
                  </div>
                  <div className="min-w-0">
                    <div className="truncate font-semibold text-slate-900 dark:text-white">
                      {safeDisplay}
                    </div>
                    <div className="truncate text-[10px] text-slate-500">
                      {entry.schoolName} · {entry.gameKey.replace(/_/g, ' ')}
                    </div>
                  </div>
                </div>
                <div className="shrink-0 text-right font-mono">
                  <div className="font-bold text-emerald-600 dark:text-emerald-400">{entry.bestScore}</div>
                  <div className="text-[10px] text-slate-400">{entry.bestStreak}x streak</div>
                </div>
              </div>
              );
            })}
            {visibleLeaderboard.length === 0 && (
              <p className="rounded-xl border border-dashed border-slate-200 p-4 text-center text-xs text-slate-400 dark:border-slate-800">
                Complete any STEM Arcade round to post your first verified score on the Campus Leaderboard.
              </p>
            )}
          </div>
        </div>
      </div>

      {/* Study Plans List */}
      <div className="rounded-2xl border border-slate-200 bg-white p-5 dark:border-slate-800 dark:bg-slate-900">
        <h3 className="font-display text-base font-bold text-slate-900 dark:text-white">
          Active Study Plans ({studyPlans.length})
        </h3>
        <div className="mt-3 space-y-2.5">
          {studyPlans.map((p) => (
            <div
              key={p.id}
              className="flex items-center justify-between gap-3 rounded-xl border border-slate-200/80 p-3 text-xs dark:border-slate-800"
            >
              <div className="flex items-center gap-3">
                <button
                  type="button"
                  onClick={() => updateRecord('studyPlans', p.id, { completed: !p.completed })}
                  className={`rounded-lg p-1 ${
                    p.completed ? 'text-emerald-600' : 'text-slate-300 hover:text-slate-500'
                  }`}
                  aria-label="Toggle completed"
                >
                  <CheckCircle2 className="h-4 w-4" />
                </button>
                <div>
                  <div
                    className={`font-semibold ${
                      p.completed ? 'line-through text-slate-400' : 'text-slate-900 dark:text-white'
                    }`}
                  >
                    {p.title}
                  </div>
                  <div className="text-[11px] text-slate-500">
                    {p.subject} · Target {p.targetDate} · {p.pomodoroMinutes || 0}/{p.dailyMinutes} mins logged
                  </div>
                </div>
              </div>
              <div className="flex items-center gap-1.5">
                <button
                  type="button"
                  onClick={() => handlePushStudyPlanToTasks(p)}
                  className="inline-flex items-center gap-1 rounded-lg border border-slate-200 px-2 py-1 text-[11px] font-medium text-slate-600 hover:bg-slate-50 dark:border-slate-700 dark:text-slate-300"
                  title="Push to Google Tasks"
                >
                  <UploadCloud className="h-3 w-3 text-blue-600" />
                  <span>+ Task</span>
                </button>
                <button
                  type="button"
                  onClick={() => deleteRecord('studyPlans', p.id)}
                  className="text-slate-400 hover:text-rose-600"
                  aria-label="Delete study plan"
                >
                  <Trash2 className="h-3.5 w-3.5" />
                </button>
              </div>
            </div>
          ))}
          {studyPlans.length === 0 && (
            <IllustratedEmptyState
              scene="study"
              title="No active study plans yet"
              description="Create a revision goal above to link your 25-minute Pomodoro timer and sync deadlines with Google Tasks."
            />
          )}
        </div>
      </div>

      {/* Google Tasks Sync Card */}
      <div className="rounded-2xl border border-slate-200 bg-white p-5 dark:border-slate-800 dark:bg-slate-900">
        <div className="flex flex-wrap items-center justify-between gap-3 border-b border-slate-100 pb-4 dark:border-slate-800">
          <div className="flex items-center gap-2.5">
            <ListTodo className={`h-5 w-5 ${palette.primaryText}`} />
            <div>
              <h3 className="font-display text-base font-bold text-slate-900 dark:text-white">
                Google Tasks Synchronization
              </h3>
              <p className="text-xs text-slate-500 dark:text-slate-400">
                View your Google Tasks lists, push StudyFlow revision goals, and manage deadlines cleanly.
              </p>
            </div>
          </div>

          <div className="flex flex-wrap items-center gap-2">
            {taskLists.length > 0 && (
              <select
                value={selectedListId}
                onChange={(e) => {
                  setSelectedListId(e.target.value);
                  handleLoadGoogleTasks(e.target.value);
                }}
                className="rounded-xl border border-slate-200 px-3 py-1.5 text-xs dark:border-slate-700 dark:bg-slate-950"
              >
                {taskLists.map((l) => (
                  <option key={l.id} value={l.id}>
                    {l.title}
                  </option>
                ))}
              </select>
            )}
            <button
              type="button"
              onClick={() => handleLoadGoogleTasks()}
              disabled={tasksLoading}
              className="inline-flex items-center gap-1.5 rounded-xl border border-slate-200 bg-slate-50 px-3.5 py-2 text-xs font-semibold text-slate-700 hover:bg-slate-100 disabled:opacity-50 dark:border-slate-700 dark:bg-slate-800 dark:text-slate-200"
            >
              <RefreshCw className={`h-3.5 w-3.5 ${tasksLoading ? 'animate-spin' : ''}`} />
              <span>Sync Google Tasks</span>
            </button>
          </div>
        </div>

        {tasksError && (
          <div className="mt-4 rounded-xl border border-amber-200 bg-amber-50 p-3.5 text-xs text-amber-800 dark:border-amber-900/50 dark:bg-amber-950/30 dark:text-amber-300">
            <p>{tasksError}</p>
            <button
              type="button"
              onClick={handleConnectTasks}
              className="mt-2 rounded-lg bg-amber-600 px-3 py-1.5 text-[11px] font-semibold text-white hover:bg-amber-700"
            >
              Connect Google Tasks
            </button>
          </div>
        )}

        <form onSubmit={handleCreateDirectGoogleTask} className="mt-4 flex flex-wrap gap-2 text-xs">
          <input
            value={newGTaskTitle}
            onChange={(e) => setNewGTaskTitle(e.target.value)}
            placeholder="Add a task directly to Google Tasks..."
            className="flex-1 rounded-xl border border-slate-200 px-3 py-2 dark:border-slate-700 dark:bg-slate-950"
          />
          <button
            type="submit"
            disabled={!newGTaskTitle.trim()}
            className={`inline-flex items-center gap-1.5 rounded-xl px-4 py-2 font-semibold text-white disabled:opacity-50 ${palette.primaryBg}`}
          >
            <Plus className="h-3.5 w-3.5" />
            <span>Add to Google Tasks</span>
          </button>
        </form>

        <div className="mt-4 space-y-2">
          {googleTasks.length === 0 && !tasksError ? (
            <p className="rounded-xl border border-dashed border-slate-200 p-4 text-center text-xs text-slate-400 dark:border-slate-800">
              Click <strong>Sync Google Tasks</strong> to load your Google Tasks items or push any StudyFlow goal above.
            </p>
          ) : (
            googleTasks.map((t) => (
              <div
                key={t.id}
                className="flex items-center justify-between gap-3 rounded-xl border border-slate-200/80 p-3 text-xs dark:border-slate-800"
              >
                <div className="flex items-center gap-2.5">
                  <button
                    type="button"
                    onClick={() => handleToggleGoogleTask(t)}
                    className={`rounded-lg p-1 ${
                      t.status === 'completed' ? 'text-emerald-600' : 'text-slate-300 hover:text-slate-500'
                    }`}
                    aria-label="Toggle Google Task status"
                  >
                    <CheckCircle2 className="h-4 w-4" />
                  </button>
                  <div>
                    <div
                      className={`font-semibold ${
                        t.status === 'completed' ? 'line-through text-slate-400' : 'text-slate-900 dark:text-white'
                      }`}
                    >
                      {t.title}
                    </div>
                    {(t.due || t.notes) && (
                      <div className="text-[11px] text-slate-500">
                        {t.due ? `Due ${t.due.slice(0, 10)}` : ''} {t.notes ? `· ${t.notes.slice(0, 80)}` : ''}
                      </div>
                    )}
                  </div>
                </div>
                <button
                  type="button"
                  onClick={() => handleDeleteGoogleTask(t)}
                  className="text-slate-400 hover:text-rose-600"
                  aria-label="Delete Google Task"
                >
                  <Trash2 className="h-3.5 w-3.5" />
                </button>
              </div>
            ))
          )}
        </div>
      </div>
    </div>
  );
};
