import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  Cpu,
  Flame,
  HelpCircle,
  KeyRound,
  Maximize2,
  Minimize2,
  Orbit,
  Play,
  RotateCcw,
  Sparkles,
  Timer,
  Trophy,
  Zap,
} from 'lucide-react';
import { arcadeAudio } from '../../lib/arcadeAudio';
import { RolePalette } from '../../lib/roleTheme';

export interface MiniGameResultSummary {
  score: number;
  streak: number;
  moves: number;
  perfectClear?: boolean;
}

interface SharedMiniGameProps {
  palette: RolePalette;
  muted: boolean;
  onComplete: (result: MiniGameResultSummary) => void;
  isFullscreen?: boolean;
  onToggleFullscreen?: () => void;
}

// =============================================================================
// 1. LOGIC CIRCUIT LAB (Interactive Digital Gate Puzzles)
// =============================================================================
type GateOp = 'AND' | 'OR' | 'XOR' | 'NAND' | 'NOR' | 'NOT';

interface CircuitPuzzle {
  id: string;
  title: string;
  brief: string;
  inputs: string[];
  gates: Array<{
    id: string;
    op: GateOp;
    in1: string;
    in2?: string;
    label: string;
  }>;
  outputSource: string;
  targetOutput: 0 | 1;
  points: number;
}

function evalGate(op: GateOp, a: 0 | 1, b: 0 | 1 = 0): 0 | 1 {
  switch (op) {
    case 'AND':
      return a && b ? 1 : 0;
    case 'OR':
      return a || b ? 1 : 0;
    case 'XOR':
      return a !== b ? 1 : 0;
    case 'NAND':
      return !(a && b) ? 1 : 0;
    case 'NOR':
      return !(a || b) ? 1 : 0;
    case 'NOT':
      return a === 1 ? 0 : 1;
  }
}

const CIRCUIT_PUZZLES: CircuitPuzzle[] = [
  {
    id: 'c1',
    title: 'Dual Safety Interlock',
    brief: 'Activate the Quantum Relay (Q = 1) using an AND gate.',
    inputs: ['A', 'B'],
    gates: [{ id: 'G1', op: 'AND', in1: 'A', in2: 'B', label: 'G1 · AND' }],
    outputSource: 'G1',
    targetOutput: 1,
    points: 25,
  },
  {
    id: 'c2',
    title: 'Exclusive Parity Lock',
    brief: 'Power Q = 1 through an XOR parity comparator (inputs must differ).',
    inputs: ['A', 'B'],
    gates: [{ id: 'G1', op: 'XOR', in1: 'A', in2: 'B', label: 'G1 · XOR' }],
    outputSource: 'G1',
    targetOutput: 1,
    points: 30,
  },
  {
    id: 'c3',
    title: 'Inverter Shield Bypass',
    brief: 'Combine OR and NOT gates to set the final vault pin Q = 0.',
    inputs: ['A', 'B'],
    gates: [
      { id: 'G1', op: 'OR', in1: 'A', in2: 'B', label: 'G1 · OR' },
      { id: 'G2', op: 'NOT', in1: 'G1', label: 'G2 · NOT' },
    ],
    outputSource: 'G2',
    targetOutput: 1,
    points: 35,
  },
  {
    id: 'c4',
    title: 'Three-Pin NAND Synthesizer',
    brief: 'Route A, B, and C cleanly so output Q equals 1.',
    inputs: ['A', 'B', 'C'],
    gates: [
      { id: 'G1', op: 'NAND', in1: 'A', in2: 'B', label: 'G1 · NAND' },
      { id: 'G2', op: 'AND', in1: 'G1', in2: 'C', label: 'G2 · AND' },
    ],
    outputSource: 'G2',
    targetOutput: 1,
    points: 45,
  },
  {
    id: 'c5',
    title: 'Half-Adder Carry & Parity Core',
    brief: 'Balance A, B, and C across XOR + NOR + AND to achieve Q = 1.',
    inputs: ['A', 'B', 'C'],
    gates: [
      { id: 'G1', op: 'XOR', in1: 'A', in2: 'B', label: 'G1 · XOR' },
      { id: 'G2', op: 'NOR', in1: 'B', in2: 'C', label: 'G2 · NOR' },
      { id: 'G3', op: 'AND', in1: 'G1', in2: 'G2', label: 'G3 · AND' },
    ],
    outputSource: 'G3',
    targetOutput: 1,
    points: 55,
  },
  {
    id: 'c6',
    title: 'Obsidian Reactor Multiplexer',
    brief: 'Master 4-input combinational logic (D must flip high into G3 while A/B/C feed G1 & G2).',
    inputs: ['A', 'B', 'C', 'D'],
    gates: [
      { id: 'G1', op: 'AND', in1: 'A', in2: 'B', label: 'G1 · AND' },
      { id: 'G2', op: 'XOR', in1: 'C', in2: 'D', label: 'G2 · XOR' },
      { id: 'G3', op: 'NOR', in1: 'G1', in2: 'G2', label: 'G3 · NOR' },
      { id: 'G4', op: 'AND', in1: 'G3', in2: 'D', label: 'G4 · AND' },
    ],
    outputSource: 'G4',
    targetOutput: 1,
    points: 70,
  },
];

export const LogicCircuitLabGame: React.FC<SharedMiniGameProps> = ({
  palette,
  muted,
  onComplete,
  isFullscreen,
  onToggleFullscreen,
}) => {
  const [phase, setPhase] = useState<'MENU' | 'PLAYING' | 'DONE'>('MENU');
  const [stageIdx, setStageIdx] = useState(0);
  const [pins, setPins] = useState<Record<string, 0 | 1>>({ A: 0, B: 0, C: 0, D: 0 });
  const [score, setScore] = useState(0);
  const [combo, setCombo] = useState(0);
  const [bestCombo, setBestCombo] = useState(0);
  const [toggles, setToggles] = useState(0);
  const [flashMsg, setFlashMsg] = useState('');

  const puzzle = CIRCUIT_PUZZLES[stageIdx] || CIRCUIT_PUZZLES[0];

  const signals = useMemo(() => {
    const values: Record<string, 0 | 1> = { ...pins };
    for (const g of puzzle.gates) {
      const v1 = values[g.in1] ?? 0;
      const v2 = g.in2 ? (values[g.in2] ?? 0) : 0;
      values[g.id] = evalGate(g.op, v1, v2);
    }
    return values;
  }, [pins, puzzle]);

  const currentOutput = signals[puzzle.outputSource] ?? 0;
  const outputMatches = currentOutput === puzzle.targetOutput;

  const startLab = () => {
    setPhase('PLAYING');
    setStageIdx(0);
    setPins({ A: 0, B: 0, C: 0, D: 0 });
    setScore(0);
    setCombo(0);
    setBestCombo(0);
    setToggles(0);
    setFlashMsg('');
    arcadeAudio.play('tap', muted);
  };

  const togglePin = (pin: string) => {
    setPins((prev) => ({ ...prev, [pin]: prev[pin] === 1 ? 0 : 1 }));
    setToggles((t) => t + 1);
    arcadeAudio.play('gate_on', muted);
  };

  const handleLockCircuit = () => {
    if (!outputMatches) {
      setCombo(0);
      setFlashMsg(`Signal Q = ${currentOutput}, target is Q = ${puzzle.targetOutput}. Adjust pins.`);
      arcadeAudio.play('miss', muted);
      return;
    }
    const nextCombo = combo + 1;
    const nextBest = Math.max(bestCombo, nextCombo);
    const gained = puzzle.points + nextCombo * 12;
    const nextScore = score + gained;
    setCombo(nextCombo);
    setBestCombo(nextBest);
    setScore(nextScore);
    setFlashMsg(`Circuit verified! +${gained} pts (${nextCombo}x streak)`);
    arcadeAudio.play(nextCombo >= 3 ? 'combo' : 'hit', muted, nextCombo);

    if (stageIdx + 1 >= CIRCUIT_PUZZLES.length) {
      arcadeAudio.play('win', muted, nextCombo);
      setPhase('DONE');
      onComplete({
        score: nextScore,
        streak: nextBest,
        moves: toggles + 1,
        perfectClear: nextBest >= CIRCUIT_PUZZLES.length,
      });
    } else {
      setStageIdx((i) => i + 1);
      setPins({ A: 0, B: 0, C: 0, D: 0 });
    }
  };

  return (
    <div className="space-y-4 rounded-2xl border border-slate-200/80 bg-slate-50/70 p-4 dark:border-slate-800 dark:bg-slate-950/60">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div className="flex items-center gap-2 font-display text-base font-bold text-slate-900 dark:text-white">
          <Cpu className="h-5 w-5 text-cyan-600 dark:text-cyan-400" />
          <span>Logic Circuit Lab — Combinational Gates</span>
        </div>
        {onToggleFullscreen && (
          <button
            type="button"
            onClick={onToggleFullscreen}
            className="inline-flex items-center gap-1 rounded-xl border border-slate-200 bg-white px-2.5 py-1.5 text-[11px] font-semibold text-slate-700 hover:bg-slate-100 dark:border-slate-700 dark:bg-slate-900 dark:text-slate-200"
          >
            {isFullscreen ? <Minimize2 className="h-3.5 w-3.5" /> : <Maximize2 className="h-3.5 w-3.5" />}
            <span>{isFullscreen ? 'Exit Fullscreen' : 'Fullscreen'}</span>
          </button>
        )}
      </div>

      {phase === 'MENU' && (
        <div className="space-y-3 py-4 text-center">
          <p className="mx-auto max-w-md text-xs text-slate-600 dark:text-slate-300">
            Toggle digital input switches (0 / 1) across 6 escalating AND, OR, XOR, NAND, and NOR gate networks to energize the target relay output.
          </p>
          <button
            type="button"
            onClick={startLab}
            className={`inline-flex min-h-[44px] items-center gap-2 rounded-xl px-6 py-2.5 text-xs font-semibold text-white ${palette.primaryBg}`}
          >
            <Play className="h-4 w-4" />
            <span>Launch 6-Stage Circuit Lab</span>
          </button>
        </div>
      )}

      {phase === 'PLAYING' && (
        <div className="space-y-4">
          <div className="flex flex-wrap items-center justify-between gap-2 text-xs">
            <div>
              <span className="font-bold text-slate-900 dark:text-white">
                Stage {stageIdx + 1}/{CIRCUIT_PUZZLES.length}: {puzzle.title}
              </span>
              <p className="text-[11px] text-slate-500 dark:text-slate-400">{puzzle.brief}</p>
            </div>
            <div className="flex items-center gap-3 font-mono font-bold tabular-nums">
              <span className="inline-flex items-center gap-1 text-amber-600 dark:text-amber-400">
                <Flame className="h-3.5 w-3.5" />
                {combo}x
              </span>
              <span className="text-emerald-600 dark:text-emerald-400">{score} pts</span>
            </div>
          </div>

          <div className="grid gap-4 rounded-2xl border border-slate-200 bg-white p-4 dark:border-slate-800 dark:bg-slate-900 lg:grid-cols-12">
            {/* Input Pin Toggles */}
            <div className="space-y-2 lg:col-span-4">
              <div className="text-[11px] font-bold uppercase tracking-wider text-slate-400">
                Input Switches
              </div>
              <div className="grid grid-cols-2 gap-2">
                {puzzle.inputs.map((pin) => {
                  const high = pins[pin] === 1;
                  return (
                    <button
                      key={pin}
                      type="button"
                      onClick={() => togglePin(pin)}
                      className={`flex min-h-[52px] items-center justify-between rounded-xl border px-3 py-2 font-mono text-xs font-bold transition ${
                        high
                          ? 'border-emerald-500 bg-emerald-500/15 text-emerald-700 dark:text-emerald-300'
                          : 'border-slate-200 bg-slate-50 text-slate-600 dark:border-slate-700 dark:bg-slate-950 dark:text-slate-300'
                      }`}
                    >
                      <span>Pin {pin}</span>
                      <span
                        className={`rounded-md px-2 py-0.5 text-[11px] ${
                          high ? 'bg-emerald-600 text-white' : 'bg-slate-200 text-slate-700 dark:bg-slate-800 dark:text-slate-300'
                        }`}
                      >
                        {high ? '1 · HIGH' : '0 · LOW'}
                      </span>
                    </button>
                  );
                })}
              </div>
            </div>

            {/* Live Gate Chain Trace */}
            <div className="space-y-2 lg:col-span-5">
              <div className="text-[11px] font-bold uppercase tracking-wider text-slate-400">
                Gate Cascade Trace
              </div>
              <div className="space-y-2">
                {puzzle.gates.map((g) => {
                  const v1 = signals[g.in1] ?? 0;
                  const v2 = g.in2 ? (signals[g.in2] ?? 0) : null;
                  const out = signals[g.id] ?? 0;
                  return (
                    <div
                      key={g.id}
                      className={`flex items-center justify-between rounded-xl border px-3 py-2 font-mono text-xs ${
                        out === 1
                          ? 'border-cyan-400 bg-cyan-50/70 dark:border-cyan-700 dark:bg-cyan-950/30'
                          : 'border-slate-200 bg-slate-50 dark:border-slate-800 dark:bg-slate-950'
                      }`}
                    >
                      <span className="font-bold text-slate-900 dark:text-white">{g.label}</span>
                      <span className="text-[11px] text-slate-600 dark:text-slate-300">
                        {g.in1}={v1}
                        {g.in2 ? ` , ${g.in2}=${v2}` : ''}
                      </span>
                      <span
                        className={`rounded px-2 py-0.5 font-bold ${
                          out === 1 ? 'bg-cyan-600 text-white' : 'bg-slate-200 text-slate-700 dark:bg-slate-800 dark:text-slate-300'
                        }`}
                      >
                        OUT: {out}
                      </span>
                    </div>
                  );
                })}
              </div>
            </div>

            {/* Target Output Probe */}
            <div className="flex flex-col justify-between gap-3 rounded-xl border border-slate-200 bg-slate-50 p-3 dark:border-slate-800 dark:bg-slate-950 lg:col-span-3">
              <div>
                <div className="text-[11px] font-bold uppercase tracking-wider text-slate-400">
                  Target Output
                </div>
                <div className="mt-1 font-mono text-lg font-bold text-slate-900 dark:text-white">
                  Q = {currentOutput}{' '}
                  <span className="text-xs font-normal text-slate-500">
                    (Goal: {puzzle.targetOutput})
                  </span>
                </div>
                <div
                  className={`mt-1 text-[11px] font-bold ${
                    outputMatches ? 'text-emerald-600 dark:text-emerald-400' : 'text-amber-600 dark:text-amber-400'
                  }`}
                >
                  {outputMatches ? 'RELAY ENERGIZED · READY' : 'INSUFFICIENT SIGNAL'}
                </div>
              </div>

              <button
                type="button"
                onClick={handleLockCircuit}
                className={`min-h-[44px] w-full rounded-xl px-4 py-2 text-xs font-bold text-white transition ${
                  outputMatches ? 'bg-emerald-600 hover:bg-emerald-700' : 'bg-slate-500 hover:bg-slate-600'
                }`}
              >
                Verify Gate Output
              </button>
            </div>
          </div>

          {flashMsg && (
            <div className="rounded-xl bg-blue-500/10 px-3 py-2 text-xs font-semibold text-blue-700 dark:text-blue-300">
              {flashMsg}
            </div>
          )}
        </div>
      )}

      {phase === 'DONE' && (
        <div className="space-y-3 py-4 text-center">
          <Trophy className="mx-auto h-9 w-9 text-amber-500" />
          <div className="font-display text-lg font-bold text-slate-900 dark:text-white">
            All 6 Logic Circuits Verified!
          </div>
          <div className="text-xs text-slate-600 dark:text-slate-300">
            Score: <strong className="font-mono text-emerald-600">{score} pts</strong> · Best Streak:{' '}
            <strong>{bestCombo}x</strong> · Gate Toggles: <strong>{toggles}</strong>
          </div>
          <button
            type="button"
            onClick={startLab}
            className={`inline-flex min-h-[44px] items-center gap-1.5 rounded-xl px-5 py-2 text-xs font-semibold text-white ${palette.primaryBg}`}
          >
            <RotateCcw className="h-3.5 w-3.5" />
            <span>Replay Circuit Lab</span>
          </button>
        </div>
      )}
    </div>
  );
};

// =============================================================================
// 2. ARCANE CIPHER BREAKER (Timed Cryptography Decryption Race)
// =============================================================================
interface CipherChallenge {
  kind: 'CAESAR' | 'ATBASH' | 'BINARY' | 'KEYWORD';
  cipherText: string;
  plainText: string;
  clue: string;
  shiftHint?: number;
}

function caesarEncode(text: string, shift: number): string {
  return text
    .toUpperCase()
    .split('')
    .map((ch) => {
      const code = ch.charCodeAt(0);
      if (code < 65 || code > 90) return ch;
      return String.fromCharCode(((code - 65 + shift + 26) % 26) + 65);
    })
    .join('');
}

function atbashEncode(text: string): string {
  return text
    .toUpperCase()
    .split('')
    .map((ch) => {
      const code = ch.charCodeAt(0);
      if (code < 65 || code > 90) return ch;
      return String.fromCharCode(90 - (code - 65));
    })
    .join('');
}

function binaryEncode(text: string): string {
  return text
    .toUpperCase()
    .split('')
    .map((ch) => ch.charCodeAt(0).toString(2).padStart(8, '0'))
    .join(' ');
}

const CRYPTO_DECK: CipherChallenge[] = [
  {
    kind: 'CAESAR',
    cipherText: caesarEncode('PROTON', 3),
    plainText: 'PROTON',
    clue: 'Caesar +3 · Positive subatomic nucleon',
    shiftHint: 3,
  },
  {
    kind: 'ATBASH',
    cipherText: atbashEncode('ATOM'),
    plainText: 'ATOM',
    clue: 'Atbash Mirror (A↔Z) · Smallest chemical unit',
  },
  {
    kind: 'BINARY',
    cipherText: binaryEncode('DNA'),
    plainText: 'DNA',
    clue: '8-Bit ASCII Binary (65 = A, 68 = D, 78 = N)',
  },
  {
    kind: 'CAESAR',
    cipherText: caesarEncode('ORBIT', 4),
    plainText: 'ORBIT',
    clue: 'Caesar +4 · Curved gravitational path',
    shiftHint: 4,
  },
  {
    kind: 'ATBASH',
    cipherText: atbashEncode('CELL'),
    plainText: 'CELL',
    clue: 'Atbash Mirror (A↔Z) · Basic unit of life',
  },
  {
    kind: 'CAESAR',
    cipherText: caesarEncode('LASER', 6),
    plainText: 'LASER',
    clue: 'Caesar +6 · Coherent stimulated photon beam',
    shiftHint: 6,
  },
  {
    kind: 'BINARY',
    cipherText: binaryEncode('CPU'),
    plainText: 'CPU',
    clue: '8-Bit ASCII Binary (67 = C, 80 = P, 85 = U)',
  },
  {
    kind: 'KEYWORD',
    cipherText: caesarEncode('PHOTON', 7),
    plainText: 'PHOTON',
    clue: 'Arcane Shift +7 · Massless packet of light energy',
    shiftHint: 7,
  },
];

export const CipherBreakerGame: React.FC<SharedMiniGameProps> = ({
  palette,
  muted,
  onComplete,
  isFullscreen,
  onToggleFullscreen,
}) => {
  const [phase, setPhase] = useState<'MENU' | 'PLAYING' | 'DONE'>('MENU');
  const [secondsLeft, setSecondsLeft] = useState(60);
  const [idx, setIdx] = useState(0);
  const [guess, setGuess] = useState('');
  const [score, setScore] = useState(0);
  const [combo, setCombo] = useState(0);
  const [bestCombo, setBestCombo] = useState(0);
  const [solved, setSolved] = useState(0);
  const [helperShift, setHelperShift] = useState(3);
  const [hintRevealed, setHintRevealed] = useState(false);
  const [feedback, setFeedback] = useState<{ ok: boolean; text: string } | null>(null);

  const scoreRef = useRef(score);
  scoreRef.current = score;
  const bestComboRef = useRef(bestCombo);
  bestComboRef.current = bestCombo;
  const solvedRef = useRef(solved);
  solvedRef.current = solved;

  const current = CRYPTO_DECK[idx % CRYPTO_DECK.length];

  useEffect(() => {
    if (phase !== 'PLAYING') return;
    const timer = window.setInterval(() => {
      setSecondsLeft((prev) => {
        if (prev <= 1) {
          setPhase('DONE');
          arcadeAudio.play('win', muted, bestComboRef.current);
          onComplete({
            score: scoreRef.current,
            streak: bestComboRef.current,
            moves: solvedRef.current,
          });
          return 0;
        }
        return prev - 1;
      });
    }, 1000);
    return () => window.clearInterval(timer);
  }, [phase, muted, onComplete]);

  const startCipherRace = () => {
    setPhase('PLAYING');
    setSecondsLeft(60);
    setIdx(0);
    setGuess('');
    setScore(0);
    setCombo(0);
    setBestCombo(0);
    setSolved(0);
    setHelperShift(3);
    setHintRevealed(false);
    setFeedback(null);
    arcadeAudio.play('tap', muted);
  };

  const handleSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    if (phase !== 'PLAYING' || !guess.trim()) return;
    if (guess.trim().toUpperCase() === current.plainText) {
      const nextCombo = combo + 1;
      const nextBest = Math.max(bestCombo, nextCombo);
      const pts = Math.max(10, 28 * Math.min(4, 1 + Math.floor(nextCombo / 2)) - (hintRevealed ? 6 : 0));
      const nextScore = score + pts;
      const nextSolved = solved + 1;
      setScore(nextScore);
      setCombo(nextCombo);
      setBestCombo(nextBest);
      setSolved(nextSolved);
      setFeedback({ ok: true, text: `Decrypted ${current.plainText}! +${pts} pts (${nextCombo}x streak)` });
      arcadeAudio.play(nextCombo >= 2 ? 'combo' : 'hit', muted, nextCombo);
      setIdx((i) => i + 1);
      setGuess('');
      setHintRevealed(false);
    } else {
      setCombo(0);
      setFeedback({ ok: false, text: 'Decryption mismatch — test another shift or binary byte.' });
      arcadeAudio.play('miss', muted);
    }
  };

  const handleFinishEarly = () => {
    setPhase('DONE');
    onComplete({ score, streak: bestCombo, moves: solved });
  };

  return (
    <div className="space-y-4 rounded-2xl border border-slate-200/80 bg-slate-50/70 p-4 dark:border-slate-800 dark:bg-slate-950/60">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div className="flex items-center gap-2 font-display text-base font-bold text-slate-900 dark:text-white">
          <KeyRound className="h-5 w-5 text-violet-600 dark:text-violet-400" />
          <span>Arcane Cipher Breaker — 60s Cryptography Race</span>
        </div>
        {onToggleFullscreen && (
          <button
            type="button"
            onClick={onToggleFullscreen}
            className="inline-flex items-center gap-1 rounded-xl border border-slate-200 bg-white px-2.5 py-1.5 text-[11px] font-semibold text-slate-700 hover:bg-slate-100 dark:border-slate-700 dark:bg-slate-900 dark:text-slate-200"
          >
            {isFullscreen ? <Minimize2 className="h-3.5 w-3.5" /> : <Maximize2 className="h-3.5 w-3.5" />}
            <span>{isFullscreen ? 'Exit Fullscreen' : 'Fullscreen'}</span>
          </button>
        )}
      </div>

      {phase === 'MENU' && (
        <div className="space-y-3 py-4 text-center">
          <p className="mx-auto max-w-md text-xs text-slate-600 dark:text-slate-300">
            Break Caesar shifts, Atbash mirror codes, and 8-bit ASCII binary transmissions against a 60-second clock. Consecutive solves ignite combo multipliers!
          </p>
          <button
            type="button"
            onClick={startCipherRace}
            className={`inline-flex min-h-[44px] items-center gap-2 rounded-xl px-6 py-2.5 text-xs font-semibold text-white ${palette.primaryBg}`}
          >
            <Zap className="h-4 w-4" />
            <span>Start 60s Cipher Race</span>
          </button>
        </div>
      )}

      {phase === 'PLAYING' && (
        <div className="space-y-4">
          <div className="flex flex-wrap items-center justify-between gap-2 text-xs">
            <span className="font-semibold text-slate-700 dark:text-slate-200">
              Transmission #{idx + 1} · Mode: {current.kind} · Solved: {solved}
            </span>
            <div className="flex items-center gap-3 font-mono font-bold tabular-nums">
              <span className="inline-flex items-center gap-1 text-rose-600 dark:text-rose-400">
                <Timer className="h-3.5 w-3.5" />
                {secondsLeft}s
              </span>
              <span className="inline-flex items-center gap-1 text-amber-600 dark:text-amber-400">
                <Flame className="h-3.5 w-3.5" />
                {combo}x
              </span>
              <span className="text-emerald-600 dark:text-emerald-400">{score} pts</span>
            </div>
          </div>

          <div className="rounded-xl border border-slate-200 bg-white p-3 text-xs text-slate-600 dark:border-slate-800 dark:bg-slate-900 dark:text-slate-300">
            <strong>Intercept Clue:</strong> {current.clue}
          </div>

          <div className="rounded-xl bg-slate-900 p-4 text-center font-mono text-xl font-bold tracking-[0.22em] text-amber-300 shadow-xs">
            {current.cipherText}
          </div>

          {/* Interactive Caesar Decoder Scratchpad */}
          {(current.kind === 'CAESAR' || current.kind === 'KEYWORD') && (
            <div className="flex flex-wrap items-center justify-between gap-2 rounded-xl border border-slate-200 bg-white px-3 py-2 text-xs dark:border-slate-800 dark:bg-slate-900">
              <div className="flex items-center gap-2">
                <span className="font-semibold text-slate-600 dark:text-slate-300">Shift Dial (-{helperShift}):</span>
                <input
                  type="range"
                  min={1}
                  max={12}
                  value={helperShift}
                  onChange={(e) => setHelperShift(Number(e.target.value))}
                  aria-label="Caesar shift test dial"
                />
              </div>
              <div className="font-mono font-bold text-blue-600 dark:text-blue-400">
                Preview: {caesarEncode(current.cipherText, -helperShift)}
              </div>
            </div>
          )}

          {hintRevealed && (
            <div className="rounded-xl bg-amber-500/15 px-3 py-2 text-xs font-semibold text-amber-800 dark:text-amber-300">
              First two characters: <span className="font-mono">{current.plainText.slice(0, 2)}...</span>
            </div>
          )}

          {feedback && (
            <div
              className={`rounded-xl px-3 py-2 text-xs font-semibold ${
                feedback.ok
                  ? 'bg-emerald-500/15 text-emerald-700 dark:text-emerald-300'
                  : 'bg-rose-500/15 text-rose-700 dark:text-rose-300'
              }`}
            >
              {feedback.text}
            </div>
          )}

          <form onSubmit={handleSubmit} className="flex flex-wrap gap-2 text-xs">
            <input
              value={guess}
              onChange={(e) => setGuess(e.target.value)}
              placeholder="Enter plaintext word..."
              className="min-h-[44px] flex-1 rounded-xl border border-slate-200 bg-white px-3.5 py-2 font-mono uppercase dark:border-slate-700 dark:bg-slate-900"
            />
            <button
              type="button"
              onClick={() => {
                setHintRevealed(true);
                arcadeAudio.play('tap', muted);
              }}
              className="inline-flex min-h-[44px] items-center gap-1 rounded-xl border border-slate-200 bg-white px-3 py-2 font-semibold text-slate-700 dark:border-slate-700 dark:bg-slate-900 dark:text-slate-200"
            >
              <HelpCircle className="h-3.5 w-3.5" />
              <span>Peek (-6 pts)</span>
            </button>
            <button
              type="submit"
              className={`min-h-[44px] rounded-xl px-5 py-2 font-semibold text-white ${palette.primaryBg}`}
            >
              Decrypt
            </button>
            <button
              type="button"
              onClick={handleFinishEarly}
              className="min-h-[44px] rounded-xl border border-slate-200 px-3 py-2 font-semibold text-slate-600 dark:border-slate-700 dark:text-slate-300"
            >
              Finish
            </button>
          </form>
        </div>
      )}

      {phase === 'DONE' && (
        <div className="space-y-3 py-4 text-center">
          <Trophy className="mx-auto h-9 w-9 text-amber-500" />
          <div className="font-display text-lg font-bold text-slate-900 dark:text-white">
            Cipher Transmission Complete!
          </div>
          <div className="text-xs text-slate-600 dark:text-slate-300">
            Score: <strong className="font-mono text-emerald-600">{score} pts</strong> · Decrypted:{' '}
            <strong>{solved}</strong> · Best Streak: <strong>{bestCombo}x</strong>
          </div>
          <button
            type="button"
            onClick={startCipherRace}
            className={`inline-flex min-h-[44px] items-center gap-1.5 rounded-xl px-5 py-2 text-xs font-semibold text-white ${palette.primaryBg}`}
          >
            <RotateCcw className="h-3.5 w-3.5" />
            <span>Race Again</span>
          </button>
        </div>
      )}
    </div>
  );
};

// =============================================================================
// 3. ORBITAL PHYSICS SLINGSHOT (Real-Time Canvas Newtonian Gravity Challenge)
// =============================================================================
interface GravityStage {
  name: string;
  planets: Array<{ x: number; y: number; r: number; gm: number; color: string }>;
  target: { x: number; y: number; r: number };
}

const ORBITAL_STAGES: GravityStage[] = [
  {
    name: 'Sanctuary Moon Slingshot',
    planets: [{ x: 0.5, y: 0.5, r: 28, gm: 4600, color: '#8b5cf6' }],
    target: { x: 0.86, y: 0.34, r: 20 },
  },
  {
    name: 'Amber Sun Gravity Well',
    planets: [{ x: 0.48, y: 0.42, r: 34, gm: 6400, color: '#f59e0b' }],
    target: { x: 0.87, y: 0.72, r: 19 },
  },
  {
    name: 'Twin Lagrange Corridor',
    planets: [
      { x: 0.42, y: 0.32, r: 24, gm: 3800, color: '#38bdf8' },
      { x: 0.62, y: 0.68, r: 26, gm: 4300, color: '#a855f7' },
    ],
    target: { x: 0.88, y: 0.48, r: 18 },
  },
  {
    name: 'Reverse Binary Whip',
    planets: [
      { x: 0.46, y: 0.56, r: 28, gm: 5200, color: '#ec4899' },
      { x: 0.68, y: 0.30, r: 24, gm: 4100, color: '#14b8a6' },
    ],
    target: { x: 0.88, y: 0.22, r: 17 },
  },
  {
    name: 'Grandmaster Singularity Arc',
    planets: [
      { x: 0.38, y: 0.46, r: 26, gm: 5100, color: '#f97316' },
      { x: 0.65, y: 0.54, r: 30, gm: 5900, color: '#6366f1' },
    ],
    target: { x: 0.89, y: 0.65, r: 16 },
  },
];

export const OrbitalSlingshotGame: React.FC<SharedMiniGameProps> = ({
  palette,
  muted,
  onComplete,
  isFullscreen,
  onToggleFullscreen,
}) => {
  const [phase, setPhase] = useState<'MENU' | 'PLAYING' | 'DONE'>('MENU');
  const [stageIdx, setStageIdx] = useState(0);
  const [angleDeg, setAngleDeg] = useState(-22);
  const [power, setPower] = useState(215);
  const [score, setScore] = useState(0);
  const [combo, setCombo] = useState(0);
  const [bestCombo, setBestCombo] = useState(0);
  const [shotsTaken, setShotsTaken] = useState(0);
  const [statusMsg, setStatusMsg] = useState('Adjust angle & thrust, then launch your probe around the planet gravity well!');

  const canvasRef = useRef<HTMLCanvasElement | null>(null);
  const stage = ORBITAL_STAGES[stageIdx] || ORBITAL_STAGES[0];
  const simRef = useRef<{
    flying: boolean;
    x: number;
    y: number;
    vx: number;
    vy: number;
    trail: Array<{ x: number; y: number }>;
  }>({ flying: false, x: 0, y: 0, vx: 0, vy: 0, trail: [] });

  const angleRef = useRef(angleDeg);
  angleRef.current = angleDeg;
  const powerRef = useRef(power);
  powerRef.current = power;
  const stageRef = useRef(stage);
  stageRef.current = stage;
  const stageIdxRef = useRef(stageIdx);
  stageIdxRef.current = stageIdx;
  const scoreRef = useRef(score);
  scoreRef.current = score;
  const comboRef = useRef(combo);
  comboRef.current = combo;
  const bestComboRef = useRef(bestCombo);
  bestComboRef.current = bestCombo;
  const shotsRef = useRef(shotsTaken);
  shotsRef.current = shotsTaken;

  const launchProbe = useCallback(() => {
    const canvas = canvasRef.current;
    if (!canvas || simRef.current.flying) return;
    const w = canvas.clientWidth || 640;
    const h = canvas.clientHeight || 340;
    const startX = w * 0.1;
    const startY = h * 0.5;
    const rad = (angleRef.current * Math.PI) / 180;
    simRef.current = {
      flying: true,
      x: startX,
      y: startY,
      vx: Math.cos(rad) * powerRef.current,
      vy: Math.sin(rad) * powerRef.current,
      trail: [{ x: startX, y: startY }],
    };
    setShotsTaken((s) => s + 1);
    setStatusMsg('Probe launched — tracking Newtonian gravitational curve...');
    arcadeAudio.play('launch', muted);
  }, [muted]);

  useEffect(() => {
    if (phase !== 'PLAYING') return;
    const canvas = canvasRef.current;
    if (!canvas) return;
    const ctx = canvas.getContext('2d');
    if (!ctx) return;

    const resize = () => {
      const dpr = Math.min(window.devicePixelRatio || 1, 2);
      const cw = Math.max(300, canvas.clientWidth || 640);
      const ch = Math.max(240, canvas.clientHeight || 340);
      canvas.width = Math.round(cw * dpr);
      canvas.height = Math.round(ch * dpr);
      ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
    };
    resize();
    const ro = new ResizeObserver(resize);
    ro.observe(canvas);

    let rafId = 0;
    let lastTs = performance.now();
    let disposed = false;

    const stepPhysics = (dt: number, w: number, h: number) => {
      const sim = simRef.current;
      if (!sim.flying) return;

      const curStage = stageRef.current;
      // Sub-step integration (4 sub-steps per frame) for smooth Newtonian curves
      const subSteps = 4;
      const hStep = dt / subSteps;

      for (let s = 0; s < subSteps; s += 1) {
        let ax = 0;
        let ay = 0;
        for (const p of curStage.planets) {
          const px = p.x * w;
          const py = p.y * h;
          const dx = px - sim.x;
          const dy = py - sim.y;
          const distSq = Math.max(320, dx * dx + dy * dy);
          const dist = Math.sqrt(distSq);
          if (dist <= p.r + 5) {
            // Planet impact
            sim.flying = false;
            setCombo(0);
            setStatusMsg('Impact with planet atmosphere! Adjust your trajectory angle.');
            arcadeAudio.play('miss', muted);
            return;
          }
          const accel = (p.gm * 42) / distSq;
          ax += (accel * dx) / dist;
          ay += (accel * dy) / dist;
        }
        sim.vx += ax * hStep;
        sim.vy += ay * hStep;
        sim.x += sim.vx * hStep;
        sim.y += sim.vy * hStep;

        const tx = curStage.target.x * w;
        const ty = curStage.target.y * h;
        if (Math.hypot(tx - sim.x, ty - sim.y) <= curStage.target.r + 7) {
          sim.flying = false;
          const nextCombo = comboRef.current + 1;
          const nextBest = Math.max(bestComboRef.current, nextCombo);
          const pts = 55 + nextCombo * 20;
          const nextScore = scoreRef.current + pts;
          setCombo(nextCombo);
          setBestCombo(nextBest);
          setScore(nextScore);
          arcadeAudio.play(nextCombo >= 2 ? 'combo' : 'hit', muted, nextCombo);

          if (stageIdxRef.current + 1 >= ORBITAL_STAGES.length) {
            arcadeAudio.play('win', muted, nextCombo);
            setPhase('DONE');
            onComplete({
              score: nextScore,
              streak: nextBest,
              moves: shotsRef.current,
              perfectClear: shotsRef.current <= ORBITAL_STAGES.length + 1,
            });
          } else {
            setStatusMsg(`Beacon intercepted! +${pts} pts (${nextCombo}x streak)`);
            setStageIdx((i) => i + 1);
            simRef.current = { flying: false, x: 0, y: 0, vx: 0, vy: 0, trail: [] };
          }
          return;
        }

        if (sim.x < -30 || sim.x > w + 30 || sim.y < -30 || sim.y > h + 30) {
          sim.flying = false;
          setCombo(0);
          setStatusMsg('Probe drifted into deep space. Tune impulse power and relaunch.');
          arcadeAudio.play('miss', muted);
          return;
        }
      }

      sim.trail.push({ x: sim.x, y: sim.y });
      if (sim.trail.length > 90) sim.trail.shift();
    };

    const draw = (now: number) => {
      if (disposed) return;
      const dt = Math.min(0.04, Math.max(0.005, (now - lastTs) / 1000));
      lastTs = now;

      const w = canvas.clientWidth || 640;
      const h = canvas.clientHeight || 340;
      stepPhysics(dt, w, h);

      // Deep space background
      ctx.fillStyle = '#090d16';
      ctx.fillRect(0, 0, w, h);

      // Subtle starfield
      for (let i = 0; i < 48; i += 1) {
        const sx = ((i * 197 + 41) % 997) / 997 * w;
        const sy = ((i * 311 + 19) % 991) / 991 * h;
        ctx.fillStyle = i % 4 === 0 ? 'rgba(251, 191, 36, 0.5)' : 'rgba(203, 213, 225, 0.35)';
        ctx.fillRect(sx, sy, 2, 2);
      }

      const curStage = stageRef.current;
      const startX = w * 0.1;
      const startY = h * 0.5;

      // Dashed predicted trajectory arc when idle
      if (!simRef.current.flying) {
        const rad = (angleRef.current * Math.PI) / 180;
        let px = startX;
        let py = startY;
        let pvx = Math.cos(rad) * powerRef.current;
        let pvy = Math.sin(rad) * powerRef.current;
        ctx.beginPath();
        ctx.setLineDash([4, 5]);
        ctx.strokeStyle = 'rgba(251, 191, 36, 0.45)';
        ctx.lineWidth = 1.6;
        ctx.moveTo(px, py);
        for (let step = 0; step < 34; step += 1) {
          let ax = 0;
          let ay = 0;
          for (const pl of curStage.planets) {
            const dx = pl.x * w - px;
            const dy = pl.y * h - py;
            const d2 = Math.max(320, dx * dx + dy * dy);
            const dist = Math.sqrt(d2);
            const a = (pl.gm * 42) / d2;
            ax += (a * dx) / dist;
            ay += (a * dy) / dist;
          }
          pvx += ax * 0.025;
          pvy += ay * 0.025;
          px += pvx * 0.025;
          py += pvy * 0.025;
          ctx.lineTo(px, py);
        }
        ctx.stroke();
        ctx.setLineDash([]);
      }

      // Draw Gravitating Planets + Well Rings
      for (const p of curStage.planets) {
        const px = p.x * w;
        const py = p.y * h;
        ctx.beginPath();
        ctx.arc(px, py, p.r + 18, 0, Math.PI * 2);
        ctx.strokeStyle = 'rgba(148, 163, 184, 0.16)';
        ctx.lineWidth = 1.5;
        ctx.stroke();

        ctx.beginPath();
        ctx.arc(px, py, p.r, 0, Math.PI * 2);
        ctx.fillStyle = p.color;
        ctx.fill();
      }

      // Draw Target Beacon
      const tx = curStage.target.x * w;
      const ty = curStage.target.y * h;
      ctx.beginPath();
      ctx.arc(tx, ty, curStage.target.r + 5, 0, Math.PI * 2);
      ctx.strokeStyle = '#fbbf24';
      ctx.lineWidth = 2;
      ctx.stroke();
      ctx.beginPath();
      ctx.arc(tx, ty, curStage.target.r - 4, 0, Math.PI * 2);
      ctx.fillStyle = '#34d399';
      ctx.fill();

      // Launch Pad
      ctx.beginPath();
      ctx.arc(startX, startY, 8, 0, Math.PI * 2);
      ctx.fillStyle = '#38bdf8';
      ctx.fill();

      // Active Probe & Trail
      const sim = simRef.current;
      if (sim.trail.length > 1) {
        ctx.beginPath();
        ctx.strokeStyle = '#38bdf8';
        ctx.lineWidth = 2.4;
        ctx.moveTo(sim.trail[0].x, sim.trail[0].y);
        for (let i = 1; i < sim.trail.length; i += 1) {
          ctx.lineTo(sim.trail[i].x, sim.trail[i].y);
        }
        ctx.stroke();
      }
      if (sim.flying) {
        ctx.beginPath();
        ctx.arc(sim.x, sim.y, 6, 0, Math.PI * 2);
        ctx.fillStyle = '#fde047';
        ctx.fill();
      }

      rafId = window.requestAnimationFrame(draw);
    };

    rafId = window.requestAnimationFrame(draw);
    return () => {
      disposed = true;
      window.cancelAnimationFrame(rafId);
      ro.disconnect();
    };
  }, [phase, muted, onComplete]);

  const startOrbital = () => {
    setPhase('PLAYING');
    setStageIdx(0);
    setScore(0);
    setCombo(0);
    setBestCombo(0);
    setShotsTaken(0);
    simRef.current = { flying: false, x: 0, y: 0, vx: 0, vy: 0, trail: [] };
    setStatusMsg('Adjust angle & thrust, then launch your probe around the planet gravity well!');
    arcadeAudio.play('tap', muted);
  };

  return (
    <div className="space-y-4 rounded-2xl border border-slate-200/80 bg-slate-50/70 p-4 dark:border-slate-800 dark:bg-slate-950/60">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div className="flex items-center gap-2 font-display text-base font-bold text-slate-900 dark:text-white">
          <Orbit className="h-5 w-5 text-sky-600 dark:text-sky-400" />
          <span>Orbital Physics Slingshot — Gravity Simulation</span>
        </div>
        {onToggleFullscreen && (
          <button
            type="button"
            onClick={onToggleFullscreen}
            className="inline-flex items-center gap-1 rounded-xl border border-slate-200 bg-white px-2.5 py-1.5 text-[11px] font-semibold text-slate-700 hover:bg-slate-100 dark:border-slate-700 dark:bg-slate-900 dark:text-slate-200"
          >
            {isFullscreen ? <Minimize2 className="h-3.5 w-3.5" /> : <Maximize2 className="h-3.5 w-3.5" />}
            <span>{isFullscreen ? 'Exit Fullscreen' : 'Fullscreen'}</span>
          </button>
        )}
      </div>

      {phase === 'MENU' && (
        <div className="space-y-3 py-4 text-center">
          <p className="mx-auto max-w-md text-xs text-slate-600 dark:text-slate-300">
            Use real-time inverse-square Newtonian gravity wells to curve research probes around planets into target orbital beacons across 5 stages.
          </p>
          <button
            type="button"
            onClick={startOrbital}
            className={`inline-flex min-h-[44px] items-center gap-2 rounded-xl px-6 py-2.5 text-xs font-semibold text-white ${palette.primaryBg}`}
          >
            <Sparkles className="h-4 w-4" />
            <span>Launch Orbital Challenge</span>
          </button>
        </div>
      )}

      {phase === 'PLAYING' && (
        <div className="space-y-3">
          <div className="flex flex-wrap items-center justify-between gap-2 text-xs">
            <span className="font-semibold text-slate-700 dark:text-slate-200">
              Sector {stageIdx + 1}/{ORBITAL_STAGES.length}: {stage.name}
            </span>
            <div className="flex items-center gap-3 font-mono font-bold tabular-nums">
              <span className="inline-flex items-center gap-1 text-amber-600 dark:text-amber-400">
                <Flame className="h-3.5 w-3.5" />
                {combo}x
              </span>
              <span className="text-slate-500">Probes: {shotsTaken}</span>
              <span className="text-emerald-600 dark:text-emerald-400">{score} pts</span>
            </div>
          </div>

          <div className="overflow-hidden rounded-2xl border border-slate-800 bg-[#090d16]">
            <canvas
              ref={canvasRef}
              className={`block w-full ${isFullscreen ? 'h-[calc(100vh-300px)] min-h-[340px]' : 'h-[320px] sm:h-[360px]'}`}
            />
          </div>

          <div className="grid gap-3 rounded-xl border border-slate-200 bg-white p-3 text-xs sm:grid-cols-12 dark:border-slate-800 dark:bg-slate-900">
            <label className="sm:col-span-4">
              <div className="mb-1 flex justify-between font-semibold text-slate-700 dark:text-slate-200">
                <span>Launch Angle</span>
                <span className="font-mono tabular-nums">{angleDeg}°</span>
              </div>
              <input
                type="range"
                min={-75}
                max={75}
                value={angleDeg}
                onChange={(e) => setAngleDeg(Number(e.target.value))}
                className="w-full"
              />
            </label>
            <label className="sm:col-span-4">
              <div className="mb-1 flex justify-between font-semibold text-slate-700 dark:text-slate-200">
                <span>Impulse Thrust</span>
                <span className="font-mono tabular-nums">{power} m/s</span>
              </div>
              <input
                type="range"
                min={140}
                max={340}
                value={power}
                onChange={(e) => setPower(Number(e.target.value))}
                className="w-full"
              />
            </label>
            <div className="flex items-end gap-2 sm:col-span-4">
              <button
                type="button"
                onClick={launchProbe}
                className={`min-h-[42px] flex-1 rounded-xl px-4 py-2 font-bold text-white ${palette.primaryBg}`}
              >
                Launch Probe
              </button>
            </div>
          </div>

          <div className="rounded-xl bg-slate-900/5 px-3 py-2 text-xs font-medium text-slate-700 dark:bg-slate-800/70 dark:text-slate-200">
            {statusMsg}
          </div>
        </div>
      )}

      {phase === 'DONE' && (
        <div className="space-y-3 py-4 text-center">
          <Trophy className="mx-auto h-9 w-9 text-amber-500" />
          <div className="font-display text-lg font-bold text-slate-900 dark:text-white">
            All 5 Orbital Sectors Cleared!
          </div>
          <div className="text-xs text-slate-600 dark:text-slate-300">
            Score: <strong className="font-mono text-emerald-600">{score} pts</strong> · Probes Launched:{' '}
            <strong>{shotsTaken}</strong> · Best Streak: <strong>{bestCombo}x</strong>
          </div>
          <button
            type="button"
            onClick={startOrbital}
            className={`inline-flex min-h-[44px] items-center gap-1.5 rounded-xl px-5 py-2 text-xs font-semibold text-white ${palette.primaryBg}`}
          >
            <RotateCcw className="h-3.5 w-3.5" />
            <span>Relaunch Sector Challenge</span>
          </button>
        </div>
      )}
    </div>
  );
};
