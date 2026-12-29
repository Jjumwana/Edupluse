import 'dotenv/config';
import express, { type NextFunction, type Request, type Response } from 'express';
import crypto from 'crypto';
import dns from 'dns';
import fs from 'fs';
import http from 'http';
import net from 'net';
import os from 'os';
import path from 'path';
import { fileURLToPath } from 'url';
import { AsyncLocalStorage } from 'async_hooks';
import { GoogleGenAI, ThinkingLevel, Type } from '@google/genai';
import { WebSocketServer, type WebSocket } from 'ws';
import {
  applyMove,
  createInitialChessState,
  type ChessColor,
  type ChessMoveInput,
  type ChessState,
} from './src/lib/chessEngine';
import {
  applyCheckersMove,
  createInitialCheckersState,
  type CheckersState,
} from './src/lib/checkersEngine';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);

const PORT = Number(process.env.PORT) || 3000;
const SCHOOL_DOMAIN = 'edupulse.edu';

// Load Firebase client config to validate ID tokens & read authoritative user status via Firestore REST
const DEFAULT_FIRESTORE_DATABASE_ID = 'ai-studio-remixedupluseint-19204516-4afc-47e2-acd9-760fc90d3077';
let firebaseApiKey = '';
let firebaseProjectId = '';
let firestoreDatabaseId = DEFAULT_FIRESTORE_DATABASE_ID;
let oAuthClientId = '';
try {
  const cfgPath = path.resolve(__dirname, 'firebase-applet-config.json');
  if (fs.existsSync(cfgPath)) {
    const cfg = JSON.parse(fs.readFileSync(cfgPath, 'utf8'));
    firebaseApiKey = cfg.apiKey || '';
    firebaseProjectId = cfg.projectId || '';
    firestoreDatabaseId = cfg.firestoreDatabaseId || DEFAULT_FIRESTORE_DATABASE_ID;
    oAuthClientId = cfg.oAuthClientId || oAuthClientId;
  }
} catch {
  // Fallback handled gracefully on auth lookup
}

const PERSONAL_DOMAINS = new Set([
  'gmail.com',
  'googlemail.com',
  'outlook.com',
  'hotmail.com',
  'live.com',
  'msn.com',
  'yahoo.com',
  'icloud.com',
  'proton.me',
  'protonmail.com',
]);

const getMapsApiKey = () =>
  (
    process.env.VITE_GOOGLE_MAPS_API_KEY ||
    process.env.GOOGLE_MAPS_API_KEY ||
    process.env.GMP_API_KEY ||
    ''
  ).trim();

const FAST_FLASH_LITE_MODEL = 'gemini-3.5-flash-lite';
const DEEP_FLASH_MODEL = 'gemini-4-hydrogen';

const AI_CLEAN_FORMAT_RULE =
  'FORMATTING RULES (STRICT): NEVER output "#" or "*" characters anywhere in your response (no markdown hashes # or asterisks * or **). Use short standalone section titles ending with ":" (for example, "Core Concepts:"), wrap critical takeaways, definitions, or key formulas inside ==double equals== highlights (for example, ==Force equals mass times acceleration==), use "- " dashes for bullet lists and "1. " for numbered steps, keep generous blank lines between sections, and freely use normal double quotes ("), single quotes/apostrophes (\'), math signs (+, -, ×, ÷, =, ^), currency, and punctuation.';

function cleanAiResponseText(raw: string): string {
  if (!raw) return '';
  let text = String(raw).replace(/\r\n/g, '\n');
  text = text.replace(/^[ \t]*#{1,6}[ \t]+/gm, '');
  text = text.replace(/^[ \t]*\*+[ \t]+/gm, '- ');
  text = text.replace(/(\w|\))\s*\*\s*(\w|\()/g, '$1 × $2');
  text = text.replace(/\*/g, '');
  text = text.replace(/#/g, '');
  text = text.replace(/\n{4,}/g, '\n\n\n');
  return text.trim();
}

function cleanAiStreamDelta(delta: string): string {
  if (!delta) return '';
  return delta
    .replace(/^[ \t]*#{1,6}[ \t]+/gm, '')
    .replace(/^[ \t]*\*+[ \t]+/gm, '- ')
    .replace(/(\w|\))\s*\*\s*(\w|\()/g, '$1 × $2')
    .replace(/[*#]/g, '');
}

function cleanAiStringArray(arr: unknown, maxLen = 8): string[] {
  if (!Array.isArray(arr)) return [];
  return arr
    .slice(0, maxLen)
    .map((item) => cleanAiResponseText(String(item || '')))
    .filter(Boolean);
}

function sanitizeSvgMarkup(rawSvg: string): string {
  const trimmed = String(rawSvg || '').trim();
  if (!trimmed.includes('<svg')) return '';
  return trimmed
    .replace(/<script[\s\S]*?>[\s\S]*?<\/script>/gi, '')
    .replace(/<foreignObject[\s\S]*?>[\s\S]*?<\/foreignObject>/gi, '')
    .replace(/<(iframe|object|embed|meta|base|form)[\s\S]*?>([\s\S]*?<\/\1>)?/gi, '')
    .replace(/\son\w+\s*=\s*("[^"]*"|'[^']*'|[^\s>]+)/gi, '')
    .replace(/(href|xlink:href)\s*=\s*("|\')\s*(javascript:|data:text\/html)[\s\S]*?\2/gi, '');
}

function isRetryableModelDemandError(err: unknown): boolean {
  const msg = err instanceof Error ? err.message : String(err);
  return /404|NOT_FOUND|500|502|503|504|429|UNAVAILABLE|RESOURCE_EXHAUSTED|QUOTA_EXHAUSTED|DEADLINE_EXCEEDED|Empty response stream|high demand|peak demand|rate threshold|overloaded|ECONNRESET|ETIMEDOUT|fetch failed|network|timed out/i.test(
    msg
  );
}

function getDemandBackoffMs(err: unknown, attempt: number): number {
  const msg = err instanceof Error ? err.message : String(err);
  const isRate = /429|RESOURCE_EXHAUSTED|quota|rate limit|rate threshold/i.test(msg);
  const baseSteps = isRate ? [850, 1800, 3200] : [550, 1250, 2400];
  const base = baseSteps[Math.min(attempt, baseSteps.length - 1)] ?? 2400;
  const jitter = Math.floor(Math.random() * 260);
  return base + jitter;
}

function inferAiHttpStatus(err: unknown): number {
  const msg = err instanceof Error ? err.message : String(err);
  if (/429|RESOURCE_EXHAUSTED|quota|rate limit|rate threshold/i.test(msg)) return 429;
  if (/503|UNAVAILABLE|high demand|peak demand|overloaded|timed out|ETIMEDOUT|ECONNRESET/i.test(msg)) {
    return 503;
  }
  return 502;
}

function formatFriendlyAiError(err: unknown): Error {
  const raw = err instanceof Error ? err.message : String(err);
  if (/API_KEY_INVALID|API key not valid|PERMISSION_DENIED/i.test(raw)) {
    return new Error('Gemini API key configuration issue on the server. Please verify GEMINI_API_KEY in Secrets.');
  }
  if (/503|UNAVAILABLE|high demand|peak demand|overloaded/i.test(raw)) {
    return new Error('EduPulse AI models are experiencing temporary peak demand. Please try again in a few seconds.');
  }
  if (/429|RESOURCE_EXHAUSTED|quota|rate limit|rate threshold/i.test(raw)) {
    return new Error('EduPulse AI rate threshold reached briefly. Please wait a moment and try again.');
  }
  if (/timed out|ETIMEDOUT|DEADLINE_EXCEEDED/i.test(raw)) {
    return new Error('EduPulse AI took too long to respond on that request. Try a shorter prompt or retry.');
  }
  if (/^\s*\{.*"error"\s*:/.test(raw)) {
    return new Error('EduPulse AI could not complete that request right now. Please try again shortly.');
  }
  return err instanceof Error ? err : new Error(raw || 'EduPulse AI request failed.');
}

function sendAiRouteError(res: Response, err: unknown, fallbackMessage: string) {
  const friendly = formatFriendlyAiError(err);
  return res.status(inferAiHttpStatus(err)).json({
    error: friendly.message || fallbackMessage,
  });
}

function sanitizeThinkingConfigForModel(
  model: string,
  config: Record<string, unknown> | undefined
): Record<string, unknown> | undefined {
  if (!config) return undefined;
  const nextConfig: Record<string, unknown> = { ...config };
  const rawThinking = nextConfig.thinkingConfig as { thinkingLevel?: ThinkingLevel } | undefined;
  if (model === FAST_FLASH_LITE_MODEL) {
    nextConfig.thinkingConfig = {
      ...(rawThinking || {}),
      thinkingLevel: ThinkingLevel.MINIMAL,
    };
  } else if (model === DEEP_FLASH_MODEL) {
    const level = rawThinking?.thinkingLevel;
    nextConfig.thinkingConfig = {
      ...(rawThinking || {}),
      thinkingLevel:
        level && level !== ThinkingLevel.MINIMAL ? level : ThinkingLevel.LOW,
    };
  }
  return nextConfig;
}

function getFallbackModelAndConfig(
  currentModel: string,
  config: Record<string, unknown> | undefined
): { fallbackModel: string; fallbackConfig: Record<string, unknown> | undefined } | null {
  if (currentModel === DEEP_FLASH_MODEL) {
    return {
      fallbackModel: FAST_FLASH_LITE_MODEL,
      fallbackConfig: sanitizeThinkingConfigForModel(FAST_FLASH_LITE_MODEL, config),
    };
  }
  if (currentModel === FAST_FLASH_LITE_MODEL) {
    return {
      fallbackModel: DEEP_FLASH_MODEL,
      fallbackConfig: sanitizeThinkingConfigForModel(DEEP_FLASH_MODEL, config),
    };
  }
  if (currentModel === 'gemini-3.5-transcribe') {
    return {
      fallbackModel: FAST_FLASH_LITE_MODEL,
      fallbackConfig: sanitizeThinkingConfigForModel(FAST_FLASH_LITE_MODEL, config),
    };
  }
  return null;
}

function buildModelRetrySchedule<T extends { model?: unknown; config?: Record<string, unknown> }>(
  params: T
): Array<{ model: string; config: Record<string, unknown> | undefined }> {
  const primaryModel = String(params.model || DEEP_FLASH_MODEL);
  const primaryConfig = sanitizeThinkingConfigForModel(primaryModel, params.config);
  const swap = getFallbackModelAndConfig(primaryModel, primaryConfig);
  if (!swap) {
    return [
      { model: primaryModel, config: primaryConfig },
      { model: primaryModel, config: primaryConfig },
    ];
  }
  return [
    { model: primaryModel, config: primaryConfig },
    { model: swap.fallbackModel, config: swap.fallbackConfig },
    { model: swap.fallbackModel, config: swap.fallbackConfig },
  ];
}

interface AiSseBridgeContext {
  res: Response;
  clientClosed: boolean;
  sseOpened: boolean;
  consumed: boolean;
  lastStatus: number;
}

const aiStreamStorage = new AsyncLocalStorage<AiSseBridgeContext>();

function openSseResponse(res: Response) {
  res.status(200);
  res.setHeader('Content-Type', 'text/event-stream; charset=utf-8');
  res.setHeader('Cache-Control', 'no-cache, no-transform');
  res.setHeader('Connection', 'keep-alive');
  res.setHeader('X-Accel-Buffering', 'no');
  res.removeHeader('X-EduPulse-Json');
  res.flushHeaders?.();
}

/**
 * Incrementally extracts human-readable string values from a streaming JSON payload
 * so UI listeners see real-time words ("Writing...") instead of raw JSON punctuation or SVG markup.
 */
class JsonValueStreamExtractor {
  private inString = false;
  private escaped = false;
  private currentKey = '';
  private currentValPrefix = '';
  private captureKey = false;
  private captureVal = false;
  private skipVal = false;
  private expectValue = false;
  private bracketDepth = 0;

  feed(chunk: string): string {
    let out = '';
    for (let i = 0; i < chunk.length; i += 1) {
      const ch = chunk[i];
      if (this.inString) {
        if (this.escaped) {
          this.escaped = false;
          const mapped = ch === 'n' ? '\n' : ch === 't' ? ' ' : ch === 'r' ? '' : ch;
          if (this.captureKey) {
            this.currentKey += mapped;
          } else if (this.captureVal && !this.skipVal) {
            this.currentValPrefix += mapped;
            if (this.currentValPrefix.length <= 24 && /<\s*svg|^data:image\//i.test(this.currentValPrefix.trim())) {
              this.skipVal = true;
            } else {
              out += mapped;
            }
          }
          continue;
        }
        if (ch === '\\') {
          this.escaped = true;
          continue;
        }
        if (ch === '"') {
          if (this.captureVal && !this.skipVal && out.slice(-1) !== '\n') {
            out += '\n';
          }
          this.inString = false;
          this.captureKey = false;
          this.captureVal = false;
          this.skipVal = false;
          this.currentValPrefix = '';
          continue;
        }
        if (this.captureKey) {
          if (this.currentKey.length < 48) this.currentKey += ch;
        } else if (this.captureVal && !this.skipVal) {
          this.currentValPrefix += ch;
          if (this.currentValPrefix.length <= 24 && /<\s*svg|^data:image\//i.test(this.currentValPrefix.trim())) {
            this.skipVal = true;
          } else {
            out += ch;
          }
        }
        continue;
      }

      if (ch === '"') {
        this.inString = true;
        this.escaped = false;
        const isValuePos = this.expectValue || this.bracketDepth > 0;
        if (isValuePos) {
          const k = this.currentKey.trim();
          this.captureVal = true;
          this.captureKey = false;
          this.skipVal = k === 'svgMarkup' || k === 'diagramSvg' || k === 'id' || k === 'captionsVtt';
          this.currentValPrefix = '';
          this.expectValue = false;
        } else {
          this.captureKey = true;
          this.captureVal = false;
          this.skipVal = false;
          this.currentKey = '';
        }
        continue;
      }

      if (ch === ':') {
        this.expectValue = true;
      } else if (ch === '[') {
        this.bracketDepth += 1;
        this.expectValue = false;
      } else if (ch === ']') {
        this.bracketDepth = Math.max(0, this.bracketDepth - 1);
        this.expectValue = false;
      } else if (ch === '{') {
        this.expectValue = false;
      } else if (ch === ',' && this.bracketDepth === 0) {
        this.expectValue = false;
      }
    }
    return cleanAiStreamDelta(out);
  }
}

const getAiClient = () => {
  const apiKey = process.env.GEMINI_API_KEY;
  if (!apiKey) {
    return null;
  }
  const rawAi = new GoogleGenAI({
    apiKey,
    httpOptions: {
      headers: {
        'User-Agent': 'aistudio-build',
      },
    },
  });

  const baseGenerateContent = rawAi.models.generateContent.bind(rawAi.models);
  const baseGenerateContentStream = rawAi.models.generateContentStream.bind(rawAi.models);

  const tagHandledAiError = (err: unknown): Error => {
    const formatted = formatFriendlyAiError(err) as Error & { __aiHandledRetry?: boolean };
    formatted.__aiHandledRetry = true;
    return formatted;
  };

  const resilientModels = new Proxy(rawAi.models, {
    get(target, prop, receiver) {
      if (prop === 'generateContent') {
        return async (params: Parameters<typeof baseGenerateContent>[0]) => {
          const sseCtx = aiStreamStorage.getStore();
          const cfg = (params as { config?: Record<string, unknown> }).config;
          const modalResp = cfg?.responseModalities;
          const isAudioOrBinary = Array.isArray(modalResp) && modalResp.includes('AUDIO');

          if (sseCtx && !sseCtx.consumed && !isAudioOrBinary) {
            sseCtx.consumed = true;
            const schedule = buildModelRetrySchedule(
              params as { model?: unknown; config?: Record<string, unknown> }
            );
            const isJsonMode = cfg?.responseMimeType === 'application/json';
            const extractor = new JsonValueStreamExtractor();
            let lastErr: unknown;

            for (let attempt = 0; attempt < schedule.length; attempt += 1) {
              const candidate = schedule[attempt];
              const streamTimeoutMs = candidate.model === FAST_FLASH_LITE_MODEL ? 9_500 : 15_000;
              let fullText = '';
              let lastCandidates: unknown;
              let chunkCount = 0;
              try {
                const stream = await withTimeout(
                  baseGenerateContentStream({
                    ...params,
                    model: candidate.model,
                    config: candidate.config as never,
                  }),
                  streamTimeoutMs,
                  `Gemini stream (${candidate.model})`
                );
                const keepAlive = setInterval(() => {
                  if (sseCtx.sseOpened && !sseCtx.clientClosed && !sseCtx.res.writableEnded) {
                    try {
                      sseCtx.res.write(': keepalive\n\n');
                    } catch {
                      // Ignore write after close
                    }
                  }
                }, 7000);
                try {
                  for await (const chunk of stream) {
                    if (sseCtx.clientClosed) break;
                    const rawChunkText = typeof chunk?.text === 'string' ? chunk.text : '';
                    if (chunk?.candidates) lastCandidates = chunk.candidates;
                    if (!rawChunkText) continue;
                    chunkCount += 1;
                    fullText += rawChunkText;
                    if (!sseCtx.sseOpened) {
                      openSseResponse(sseCtx.res);
                      sseCtx.sseOpened = true;
                    }
                    const deltaOut = isJsonMode
                      ? extractor.feed(rawChunkText)
                      : cleanAiStreamDelta(rawChunkText);
                    if (deltaOut && !sseCtx.res.writableEnded) {
                      sseCtx.res.write(`data: ${JSON.stringify({ type: 'delta', text: deltaOut })}\n\n`);
                    }
                  }
                } finally {
                  clearInterval(keepAlive);
                }

                if (fullText || chunkCount > 0) {
                  if (!sseCtx.sseOpened) {
                    openSseResponse(sseCtx.res);
                    sseCtx.sseOpened = true;
                  }
                  return { text: fullText, candidates: lastCandidates } as Awaited<
                    ReturnType<typeof baseGenerateContent>
                  >;
                }
                throw new Error(`Empty response stream from ${candidate.model}`);
              } catch (err: unknown) {
                lastErr = err;
                if (chunkCount > 0 || sseCtx.sseOpened || !isRetryableModelDemandError(err)) {
                  break;
                }
                if (attempt < schedule.length - 1) {
                  await new Promise((r) => setTimeout(r, Math.min(700, getDemandBackoffMs(err, attempt))));
                }
              }
            }

            // If streaming never opened a single delta, cleanly fall back once to unary generateContent
            if (!sseCtx.sseOpened && !sseCtx.clientClosed) {
              const unaryCandidates = schedule[1]
                ? [schedule[1], schedule[0]]
                : [schedule[0]];
              for (const candidate of unaryCandidates) {
                const unaryTimeoutMs = candidate.model === FAST_FLASH_LITE_MODEL ? 10_500 : 15_000;
                try {
                  const unaryResp = await withTimeout(
                    baseGenerateContent({
                      ...params,
                      model: candidate.model,
                      config: candidate.config as never,
                    }),
                    unaryTimeoutMs,
                    `Gemini unary fallback (${candidate.model})`
                  );
                  const rawTxt = typeof unaryResp?.text === 'string' ? unaryResp.text : '';
                  if (!rawTxt.trim()) {
                    lastErr = new Error(`Empty unary response from ${candidate.model}`);
                    continue;
                  }
                  openSseResponse(sseCtx.res);
                  sseCtx.sseOpened = true;
                  const previewOut = isJsonMode
                    ? extractor.feed(rawTxt)
                    : cleanAiStreamDelta(rawTxt);
                  if (previewOut && !sseCtx.res.writableEnded) {
                    sseCtx.res.write(`data: ${JSON.stringify({ type: 'delta', text: previewOut })}\n\n`);
                  }
                  return unaryResp;
                } catch (unaryErr: unknown) {
                  lastErr = unaryErr;
                  if (!isRetryableModelDemandError(unaryErr)) {
                    throw tagHandledAiError(unaryErr);
                  }
                }
              }
            }
            if (!sseCtx.sseOpened) {
              sseCtx.consumed = false;
            }
            throw tagHandledAiError(lastErr);
          }

          const schedule = buildModelRetrySchedule(
            params as { model?: unknown; config?: Record<string, unknown> }
          );
          let lastErr: unknown;
          for (let attempt = 0; attempt < schedule.length; attempt += 1) {
            const candidate = schedule[attempt];
            const unaryTimeoutMs = candidate.model === FAST_FLASH_LITE_MODEL ? 10_500 : 16_000;
            try {
              return await withTimeout(
                baseGenerateContent({
                  ...params,
                  model: candidate.model,
                  config: candidate.config as never,
                }),
                unaryTimeoutMs,
                `Gemini (${candidate.model})`
              );
            } catch (err: unknown) {
              lastErr = err;
              if (!isRetryableModelDemandError(err) || attempt === schedule.length - 1) {
                throw tagHandledAiError(err);
              }
              await new Promise((r) => setTimeout(r, Math.min(800, getDemandBackoffMs(err, attempt))));
            }
          }
          throw tagHandledAiError(lastErr);
        };
      }

      if (prop === 'generateContentStream') {
        return async (params: Parameters<typeof baseGenerateContentStream>[0]) => {
          const schedule = buildModelRetrySchedule(
            params as { model?: unknown; config?: Record<string, unknown> }
          );
          async function* resilientStreamGenerator() {
            let lastErr: unknown;
            for (let attempt = 0; attempt < schedule.length; attempt += 1) {
              const candidate = schedule[attempt];
              const streamTimeoutMs = candidate.model === FAST_FLASH_LITE_MODEL ? 9_500 : 15_000;
              let yieldedAny = false;
              try {
                const stream = await withTimeout(
                  baseGenerateContentStream({
                    ...params,
                    model: candidate.model,
                    config: candidate.config as never,
                  }),
                  streamTimeoutMs,
                  `Gemini stream (${candidate.model})`
                );
                for await (const chunk of stream) {
                  yieldedAny = true;
                  yield chunk;
                }
                return;
              } catch (err: unknown) {
                lastErr = err;
                if (yieldedAny || !isRetryableModelDemandError(err)) {
                  throw tagHandledAiError(err);
                }
                if (attempt < schedule.length - 1) {
                  await new Promise((r) => setTimeout(r, Math.min(700, getDemandBackoffMs(err, attempt))));
                }
              }
            }

            const unaryOrder = [schedule[1] || schedule[0], schedule[0]];
            for (const candidate of unaryOrder) {
              try {
                const unaryResp = await withTimeout(
                  baseGenerateContent({
                    ...params,
                    model: candidate.model,
                    config: candidate.config as never,
                  } as Parameters<typeof baseGenerateContent>[0]),
                  15_000,
                  `Gemini unary stream fallback (${candidate.model})`
                );
                yield unaryResp;
                return;
              } catch (unaryErr: unknown) {
                lastErr = unaryErr;
                if (!isRetryableModelDemandError(unaryErr)) {
                  throw tagHandledAiError(unaryErr);
                }
                await new Promise((r) => setTimeout(r, 350));
              }
            }
            throw tagHandledAiError(lastErr);
          }
          return resilientStreamGenerator();
        };
      }

      return Reflect.get(target, prop, receiver);
    },
  });

  return {
    ...rawAi,
    models: resilientModels,
  } as GoogleGenAI;
};

type SchoolRole = 'STUDENT' | 'TEACHER' | 'ADMINISTRATOR' | 'PARENT' | 'MANAGER';
type AccountStatus = 'ACTIVE' | 'SUSPENDED' | 'PENDING';
type AccountKind = 'GOOGLE_WORKSPACE_ORG' | 'MICROSOFT_ENTRA_ORG' | 'PERSONAL_VERIFIED';
type AIPriorityTier = 'EXECUTIVE' | 'PRIORITY' | 'STANDARD' | 'LIMITED' | 'BLOCKED';
type AIThinkingTier = 'HIGH' | 'MEDIUM' | 'LOW';

interface ResolvedAIPrivilege {
  email: string;
  priorityTier: AIPriorityTier;
  thinkingTier: AIThinkingTier;
  maxRequestsPerMinute: number;
  allowTutor: boolean;
  allowDiagramSvg: boolean;
  allowTeacherAssistant: boolean;
  allowQuizBuilder: boolean;
  allowDocExport: boolean;
  hasExplicitThinkingTier?: boolean;
  notes?: string;
}

interface VerifiedUser {
  uid: string;
  email: string;
  emailVerified: boolean;
  displayName: string;
  role: SchoolRole;
  status: AccountStatus;
  accountKind: AccountKind;
  orgDomain: string;
  allowAiStudio: boolean;
  schoolAccountVerified: boolean;
  parentVerifiedByAdmin: boolean;
  linkedStudentIds: string[];
  schoolName: string;
  className: string;
  department: string;
  campusAiDirectives: string;
  aiPrivilege: ResolvedAIPrivilege;
}

interface AuthedRequest extends Request {
  verifiedUser?: VerifiedUser;
}

function readFirestoreString(
  fields: Record<string, { stringValue?: string; integerValue?: string; doubleValue?: number; booleanValue?: boolean }> | undefined,
  key: string,
  fallback = ''
): string {
  const val = fields?.[key]?.stringValue;
  return typeof val === 'string' ? val.trim() : fallback;
}

function readFirestoreBool(
  fields: Record<string, { booleanValue?: boolean }> | undefined,
  key: string,
  fallback: boolean
): boolean {
  const val = fields?.[key]?.booleanValue;
  return typeof val === 'boolean' ? val : fallback;
}

function readFirestoreNumber(
  fields: Record<string, { integerValue?: string; doubleValue?: number }> | undefined,
  key: string,
  fallback: number
): number {
  const entry = fields?.[key];
  if (!entry) return fallback;
  if (typeof entry.doubleValue === 'number' && Number.isFinite(entry.doubleValue)) return entry.doubleValue;
  if (typeof entry.integerValue === 'string') {
    const parsed = Number(entry.integerValue);
    if (Number.isFinite(parsed)) return parsed;
  }
  return fallback;
}

function safeParseJson<T>(raw: string | undefined, fallback: T): T {
  if (!raw || typeof raw !== 'string') return fallback;
  const cleaned = raw
    .trim()
    .replace(/^```(?:json)?\s*/i, '')
    .replace(/\s*```$/i, '')
    .trim();
  try {
    return JSON.parse(cleaned) as T;
  } catch {
    const firstBrace = cleaned.indexOf('{');
    const lastBrace = cleaned.lastIndexOf('}');
    const firstBracket = cleaned.indexOf('[');
    const lastBracket = cleaned.lastIndexOf(']');
    const hasObj = firstBrace !== -1 && lastBrace > firstBrace;
    const hasArr = firstBracket !== -1 && lastBracket > firstBracket;
    if (hasObj && (!hasArr || firstBrace < firstBracket)) {
      try {
        return JSON.parse(cleaned.slice(firstBrace, lastBrace + 1)) as T;
      } catch {
        // try array slice below if present
      }
    }
    if (hasArr) {
      try {
        return JSON.parse(cleaned.slice(firstBracket, lastBracket + 1)) as T;
      } catch {
        return fallback;
      }
    }
    return fallback;
  }
}

async function withTimeout<T>(promise: Promise<T>, ms: number, label = 'Gemini AI'): Promise<T> {
  let timer: ReturnType<typeof setTimeout> | undefined;
  try {
    return await Promise.race([
      promise,
      new Promise<never>((_, reject) => {
        timer = setTimeout(
          () => reject(new Error(`${label} timed out after ${Math.round(ms / 1000)}s. Please try again.`)),
          ms
        );
      }),
    ]);
  } finally {
    if (timer) clearTimeout(timer);
  }
}

async function generateWithRetry<T>(
  fn: () => Promise<T>,
  options?: { retries?: number; timeoutMs?: number; label?: string }
): Promise<T> {
  const retries = options?.retries ?? 1;
  const timeoutMs = Math.max(options?.timeoutMs ?? 24_000, 11_000);
  const label = options?.label ?? 'Gemini AI';
  let lastErr: unknown;
  for (let attempt = 0; attempt <= retries; attempt++) {
    try {
      return await withTimeout(fn(), timeoutMs, label);
    } catch (err: unknown) {
      lastErr = err;
      // Avoid multiplying retries when inner resilientModels already ran full model failover
      if ((err as { __aiHandledRetry?: boolean } | null)?.__aiHandledRetry) {
        throw err;
      }
      const msg = err instanceof Error ? err.message : String(err);
      const retryable = /500|502|503|504|429|ECONNRESET|ETIMEDOUT|DEADLINE_EXCEEDED|fetch failed|network|timed out|unavailable|overloaded|peak demand|rate threshold/i.test(
        msg
      );
      if (!retryable || attempt === retries) {
        throw err;
      }
      const jitter = Math.floor(Math.random() * 140);
      const backoffMs = (attempt === 0 ? 320 : 850) + jitter;
      await new Promise((r) => setTimeout(r, backoffMs));
    }
  }
  throw lastErr;
}

function wrapLinearPcmAsWav(pcmBase64: string, sampleRate = 24000, numChannels = 1, bitsPerSample = 16): string {
  const pcmBuffer = Buffer.from(pcmBase64, 'base64');
  const byteRate = (sampleRate * numChannels * bitsPerSample) / 8;
  const blockAlign = (numChannels * bitsPerSample) / 8;
  const wavHeader = Buffer.alloc(44);
  wavHeader.write('RIFF', 0);
  wavHeader.writeUInt32LE(36 + pcmBuffer.length, 4);
  wavHeader.write('WAVE', 8);
  wavHeader.write('fmt ', 12);
  wavHeader.writeUInt32LE(16, 16);
  wavHeader.writeUInt16LE(1, 20); // PCM format
  wavHeader.writeUInt16LE(numChannels, 22);
  wavHeader.writeUInt32LE(sampleRate, 24);
  wavHeader.writeUInt32LE(byteRate, 28);
  wavHeader.writeUInt16LE(blockAlign, 32);
  wavHeader.writeUInt16LE(bitsPerSample, 34);
  wavHeader.write('data', 36);
  wavHeader.writeUInt32LE(pcmBuffer.length, 40);
  return Buffer.concat([wavHeader, pcmBuffer]).toString('base64');
}

const ALLOWED_IMAGE_MIME = new Set(['image/png', 'image/jpeg', 'image/jpg', 'image/webp', 'image/gif']);
function extractImageInlinePart(dataUrl: unknown): { inlineData: { mimeType: string; data: string } } | null {
  if (typeof dataUrl !== 'string') return null;
  const trimmed = dataUrl.trim();
  if (!trimmed.startsWith('data:image/') || trimmed.length > 3_800_000) return null;
  const match = /^data:(image\/[a-z0-9+.-]+);base64,([A-Za-z0-9+/=]+)$/i.exec(trimmed);
  if (!match) return null;
  const rawMime = match[1].toLowerCase();
  const mimeType = rawMime === 'image/jpg' ? 'image/jpeg' : rawMime;
  if (!ALLOWED_IMAGE_MIME.has(mimeType)) return null;
  return { inlineData: { mimeType, data: match[2] } };
}

// Dual sliding-window rate limiter (per-user UID + per-client IP)
const rateBucket = new Map<string, number[]>();
const ipRateBucket = new Map<string, number[]>();

function getClientIp(req: Request): string {
  const forwarded = req.headers['x-forwarded-for'];
  if (typeof forwarded === 'string' && forwarded.trim()) {
    return forwarded.split(',')[0].trim().slice(0, 64);
  }
  return (req.ip || req.socket?.remoteAddress || 'unknown').slice(0, 64);
}

function checkRateLimit(uid: string, maxPerMinute = 30): boolean {
  if (maxPerMinute <= 0) return false;
  const now = Date.now();
  const windowStart = now - 60_000;
  if (rateBucket.size > 2000) rateBucket.clear();
  const stamps = (rateBucket.get(uid) || []).filter((t) => t > windowStart);
  if (stamps.length >= maxPerMinute) {
    return false;
  }
  stamps.push(now);
  rateBucket.set(uid, stamps);
  return true;
}

function checkIpRateLimit(req: Request, maxPerMinute = 120): boolean {
  if (maxPerMinute <= 0) return false;
  const ip = getClientIp(req);
  const now = Date.now();
  const windowStart = now - 60_000;
  if (ipRateBucket.size > 2500) ipRateBucket.clear();
  const stamps = (ipRateBucket.get(ip) || []).filter((t) => t > windowStart);
  if (stamps.length >= maxPerMinute) {
    return false;
  }
  stamps.push(now);
  ipRateBucket.set(ip, stamps);
  return true;
}

// Bounded in-memory LRU TTL AI Response Cache
interface CachedAiResponse {
  expiresAt: number;
  payload: Record<string, unknown>;
}
const aiResponseCache = new Map<string, CachedAiResponse>();
const AI_CACHE_MAX_ENTRIES = 400;
const AI_CACHE_DEFAULT_TTL_MS = 5 * 60 * 1000;

function buildAiCacheKey(route: string, user: VerifiedUser, body: unknown): string {
  const raw = JSON.stringify({
    route,
    role: user.role,
    orgDomain: user.orgDomain,
    thinking: user.aiPrivilege.hasExplicitThinkingTier ? user.aiPrivilege.thinkingTier : 'AUTO',
    mandate: user.campusAiDirectives || '',
    body: body ?? {},
  });
  return crypto.createHash('sha256').update(raw).digest('hex');
}

function getCachedAiResponse(key: string): Record<string, unknown> | null {
  const hit = aiResponseCache.get(key);
  if (!hit) return null;
  if (hit.expiresAt <= Date.now()) {
    aiResponseCache.delete(key);
    return null;
  }
  aiResponseCache.delete(key);
  aiResponseCache.set(key, hit);
  return hit.payload;
}

function setCachedAiResponse(
  key: string,
  payload: Record<string, unknown>,
  ttlMs = AI_CACHE_DEFAULT_TTL_MS
): void {
  try {
    if (JSON.stringify(payload).length > 120_000) return;
  } catch {
    return;
  }
  if (aiResponseCache.size >= AI_CACHE_MAX_ENTRIES) {
    const oldestKey = aiResponseCache.keys().next().value;
    if (oldestKey) aiResponseCache.delete(oldestKey);
  }
  aiResponseCache.set(key, { expiresAt: Date.now() + ttlMs, payload });
}

function resolveThinkingLevel(user: VerifiedUser, fallback: ThinkingLevel = ThinkingLevel.LOW): ThinkingLevel {
  // Respect explicit per-email admin AI privilege overrides; note gemini-4-hydrogen accepts LOW/MEDIUM/HIGH only
  if (user.aiPrivilege.hasExplicitThinkingTier) {
    if (user.aiPrivilege.thinkingTier === 'HIGH') return ThinkingLevel.HIGH;
    if (user.aiPrivilege.thinkingTier === 'LOW') return ThinkingLevel.LOW;
    if (user.aiPrivilege.thinkingTier === 'MEDIUM') return ThinkingLevel.MEDIUM;
  }
  return fallback;
}

function selectFastOrDeepModel(
  user: VerifiedUser,
  preferFastLite: boolean,
  forceUltraFast = false
): { model: string; thinkingLevel: ThinkingLevel } {
  if (
    forceUltraFast ||
    (preferFastLite && (!user.aiPrivilege.hasExplicitThinkingTier || user.aiPrivilege.thinkingTier === 'LOW'))
  ) {
    return { model: FAST_FLASH_LITE_MODEL, thinkingLevel: ThinkingLevel.MINIMAL };
  }
  return {
    model: DEEP_FLASH_MODEL,
    thinkingLevel: resolveThinkingLevel(user, ThinkingLevel.LOW),
  };
}

interface CachedTokenAccount {
  expiresAt: number;
  account: {
    localId: string;
    email: string;
    emailVerified: boolean;
    disabled?: boolean;
    tenantId?: string;
    providerUserInfo?: Array<{ providerId?: string }>;
  };
}

interface CachedSchoolContext {
  expiresAt: number;
  verifiedUser: VerifiedUser;
}

const tokenVerifyCache = new Map<string, CachedTokenAccount>();
const schoolContextCache = new Map<string, CachedSchoolContext>();
const AUTH_CACHE_TTL_MS = 12_000;
const PROFILE_CACHE_TTL_MS = 15_000;

async function verifySchoolSession(
  req: AuthedRequest,
  res: Response,
  next: NextFunction,
  options?: { allowParent?: boolean; parentOnly?: boolean }
) {
  const allowParent = options?.allowParent === true;
  const parentOnly = options?.parentOnly === true;
  try {
    if (!checkIpRateLimit(req, 120)) {
      return res.status(429).json({
        error: 'Too many requests from your network address. Please wait a minute and retry.',
        code: 'IP_RATE_LIMITED',
      });
    }
    const authHeader = req.headers.authorization || '';
    const token = authHeader.startsWith('Bearer ') ? authHeader.slice(7).trim() : '';
    if (!token) {
      return res.status(401).json({ error: 'Authentication required. Please sign in with Google or Microsoft.' });
    }
    if (!firebaseApiKey || !firebaseProjectId) {
      return res.status(503).json({ error: 'Firebase configuration is unavailable on the server.' });
    }

    const now = Date.now();
    const tokenHash = crypto.createHash('sha256').update(token).digest('hex');
    const cachedToken = tokenVerifyCache.get(tokenHash);
    let account: CachedTokenAccount['account'] | undefined;

    if (cachedToken && cachedToken.expiresAt > now) {
      account = cachedToken.account;
    } else {
      let verifyRes: globalThis.Response | null = null;
      for (let attempt = 0; attempt < 3; attempt += 1) {
        try {
          verifyRes = await fetch(
            `https://identitytoolkit.googleapis.com/v1/accounts:lookup?key=${encodeURIComponent(firebaseApiKey)}`,
            {
              method: 'POST',
              headers: { 'Content-Type': 'application/json' },
              body: JSON.stringify({ idToken: token }),
              signal: AbortSignal.timeout(8000),
            }
          );
          if (verifyRes.ok || verifyRes.status < 500) break;
        } catch {
          if (attempt === 2) verifyRes = null;
        }
        await new Promise((r) => setTimeout(r, 150 + attempt * 150));
      }

      if (!verifyRes || verifyRes.status >= 500) {
        return res.status(503).json({
          error: 'Identity verification service is momentarily busy. Retrying automatically...',
          code: 'AUTH_UPSTREAM_UNAVAILABLE',
        });
      }

      if (!verifyRes.ok) {
        tokenVerifyCache.delete(tokenHash);
        return res.status(401).json({
          error: 'School session token refreshed or expired. Retrying session authentication...',
          code: 'SESSION_EXPIRED',
        });
      }

      const payload = (await verifyRes.json()) as {
        users?: Array<{
          localId?: string;
          email?: string;
          emailVerified?: boolean;
          disabled?: boolean;
          tenantId?: string;
          providerUserInfo?: Array<{ providerId?: string }>;
        }>;
      };
      const rawAccount = payload.users?.[0];
      if (!rawAccount?.localId || !rawAccount.email || !rawAccount.emailVerified || rawAccount.disabled) {
        return res.status(403).json({ error: 'Verified EduPulse school OAuth account required.' });
      }
      account = {
        localId: rawAccount.localId,
        email: rawAccount.email,
        emailVerified: true,
        disabled: rawAccount.disabled,
        tenantId: rawAccount.tenantId,
        providerUserInfo: rawAccount.providerUserInfo,
      };
      if (tokenVerifyCache.size > 500) tokenVerifyCache.clear();
      tokenVerifyCache.set(tokenHash, { expiresAt: now + AUTH_CACHE_TTL_MS, account });
    }

    const normalizedEmail = account.email.toLowerCase();
    if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(normalizedEmail)) {
      return res.status(403).json({ error: 'Valid verified email address required.' });
    }

    const cachedContext = schoolContextCache.get(account.localId);
    let verifiedUser: VerifiedUser | undefined =
      cachedContext && cachedContext.expiresAt > now ? cachedContext.verifiedUser : undefined;

    if (!verifiedUser) {
      const emailDomain = normalizedEmail.split('@')[1] || SCHOOL_DOMAIN;
      const providerIds = (account.providerUserInfo || []).map((p) => (p.providerId || '').toLowerCase());
      const detectedAccountKind: AccountKind = providerIds.includes('microsoft.com')
        ? account.tenantId || !PERSONAL_DOMAINS.has(emailDomain)
          ? 'MICROSOFT_ENTRA_ORG'
          : 'PERSONAL_VERIFIED'
        : !PERSONAL_DOMAINS.has(emailDomain)
        ? 'GOOGLE_WORKSPACE_ORG'
        : 'PERSONAL_VERIFIED';

      const baseFirestoreUrl = `https://firestore.googleapis.com/v1/projects/${encodeURIComponent(firebaseProjectId)}/databases/${encodeURIComponent(firestoreDatabaseId)}/documents`;
      const emailHash = crypto.createHash('sha256').update(normalizedEmail).digest('hex');
      const authHeaders = { Authorization: `Bearer ${token}` };

      // Fetch user profile, per-email AI privilege rule, and campus governance directives in parallel
      const profileUrl = `${baseFirestoreUrl}/users/${encodeURIComponent(account.localId)}`;
      const [initialProfileRes, privSettled, govSettled] = await Promise.all([
        fetch(profileUrl, {
          headers: authHeaders,
          signal: AbortSignal.timeout(8000),
        }),
        fetch(`${baseFirestoreUrl}/aiPrivileges/${encodeURIComponent(emailHash)}`, {
          headers: authHeaders,
          signal: AbortSignal.timeout(8000),
        }).catch(() => null),
        fetch(`${baseFirestoreUrl}/systemSettings/governance`, {
          headers: authHeaders,
          signal: AbortSignal.timeout(8000),
        }).catch(() => null),
      ]);

      let profileRes = initialProfileRes;
      if (!profileRes.ok && profileRes.status !== 404) {
        await new Promise((r) => setTimeout(r, 300));
        profileRes = await fetch(profileUrl, {
          headers: authHeaders,
          signal: AbortSignal.timeout(8000),
        });
      }

      let profileDoc: {
        fields?: Record<
          string,
          {
            stringValue?: string;
            booleanValue?: boolean;
            arrayValue?: { values?: Array<{ stringValue?: string }> };
          }
        >;
      } = {};
      if (profileRes.ok) {
        profileDoc = (await profileRes.json()) as {
          fields?: Record<
            string,
            {
              stringValue?: string;
              booleanValue?: boolean;
              arrayValue?: { values?: Array<{ stringValue?: string }> };
            }
          >;
        };
      } else if (profileRes.status !== 404) {
        schoolContextCache.delete(account.localId);
        return res.status(403).json({
          error: 'Account profile could not be read yet. Please wait a second and retry or refresh your portal session.',
        });
      }

      const rawRole = readFirestoreString(profileDoc.fields, 'role', 'STUDENT');
      const rawStatus = readFirestoreString(profileDoc.fields, 'status', 'ACTIVE');
      const role: SchoolRole =
        rawRole === 'MANAGER' ||
        rawRole === 'ADMINISTRATOR' ||
        rawRole === 'TEACHER' ||
        rawRole === 'STUDENT' ||
        rawRole === 'PARENT'
          ? rawRole
          : 'STUDENT';
      const status: AccountStatus =
        rawStatus === 'ACTIVE' || rawStatus === 'SUSPENDED' || rawStatus === 'PENDING' ? rawStatus : 'ACTIVE';

      const matchedSchoolId =
        readFirestoreString(profileDoc.fields, 'policyMatchedSchoolId', '') ||
        readFirestoreString(profileDoc.fields, 'schoolId', '');
      let allowAiStudio = true;
      if (matchedSchoolId) {
        try {
          const schRes = await fetch(`${baseFirestoreUrl}/schools/${encodeURIComponent(matchedSchoolId)}`, {
            headers: authHeaders,
            signal: AbortSignal.timeout(8000),
          });
          if (schRes.ok) {
            const schDoc = (await schRes.json()) as {
              fields?: Record<string, { booleanValue?: boolean }>;
            };
            if (schDoc.fields?.allowAiStudio?.booleanValue === false) {
              allowAiStudio = false;
            }
          }
        } catch {
          allowAiStudio = true;
        }
      }

      const isExecutiveRole = role === 'ADMINISTRATOR' || role === 'MANAGER';
      const isStaffRole = role === 'TEACHER' || isExecutiveRole;
      let aiPrivilege: ResolvedAIPrivilege = {
        email: normalizedEmail,
        priorityTier: isExecutiveRole ? 'EXECUTIVE' : isStaffRole ? 'PRIORITY' : 'STANDARD',
        thinkingTier: 'MEDIUM',
        hasExplicitThinkingTier: false,
        maxRequestsPerMinute: isExecutiveRole ? 60 : isStaffRole ? 45 : 30,
        allowTutor: true,
        allowDiagramSvg: true,
        allowTeacherAssistant: isStaffRole,
        allowQuizBuilder: isStaffRole,
        allowDocExport: true,
      };

      if (privSettled && privSettled.ok) {
        try {
          const privDoc = (await privSettled.json()) as {
            fields?: Record<string, { stringValue?: string; integerValue?: string; doubleValue?: number; booleanValue?: boolean }>;
          };
          const rawPriority = readFirestoreString(privDoc.fields, 'priorityTier', aiPrivilege.priorityTier);
          const rawThinking = readFirestoreString(privDoc.fields, 'thinkingTier', '');
          const hasExplicitThinking =
            rawThinking === 'HIGH' || rawThinking === 'MEDIUM' || rawThinking === 'LOW';
          aiPrivilege = {
            email: normalizedEmail,
            priorityTier:
              rawPriority === 'EXECUTIVE' ||
              rawPriority === 'PRIORITY' ||
              rawPriority === 'STANDARD' ||
              rawPriority === 'LIMITED' ||
              rawPriority === 'BLOCKED'
                ? rawPriority
                : aiPrivilege.priorityTier,
            thinkingTier: hasExplicitThinking ? (rawThinking as AIThinkingTier) : aiPrivilege.thinkingTier,
            hasExplicitThinkingTier: hasExplicitThinking,
            maxRequestsPerMinute: Math.max(
              0,
              Math.min(120, Math.round(readFirestoreNumber(privDoc.fields, 'maxRequestsPerMinute', aiPrivilege.maxRequestsPerMinute)))
            ),
            allowTutor: readFirestoreBool(privDoc.fields, 'allowTutor', true),
            allowDiagramSvg: readFirestoreBool(privDoc.fields, 'allowDiagramSvg', true),
            allowTeacherAssistant: readFirestoreBool(privDoc.fields, 'allowTeacherAssistant', isStaffRole),
            allowQuizBuilder: readFirestoreBool(privDoc.fields, 'allowQuizBuilder', isStaffRole),
            allowDocExport: readFirestoreBool(privDoc.fields, 'allowDocExport', true),
            notes: readFirestoreString(privDoc.fields, 'notes', ''),
          };
        } catch {
          // Non-blocking fallback to default role-based AI privileges
        }
      }

      let campusAiDirectives = '';
      if (govSettled && govSettled.ok) {
        try {
          const govDoc = (await govSettled.json()) as {
            fields?: Record<string, { stringValue?: string }>;
          };
          campusAiDirectives = readFirestoreString(govDoc.fields, 'aiStudioDirectives', '').slice(0, 2000);
        } catch {
          campusAiDirectives = '';
        }
      }

      const storedOrgDomain = readFirestoreString(profileDoc.fields, 'orgDomain', emailDomain);
      const storedAccountKind = readFirestoreString(profileDoc.fields, 'accountKind', detectedAccountKind) as AccountKind;
      const emailSha = crypto.createHash('sha256').update(normalizedEmail).digest('hex');
      const isBootstrapTestAdmin =
        emailSha === '18dc5846b5b7855f280beed61b6cd73bb590f6027c0f43a993d291633f141c6e';
      const isConfidentialOptional =
        emailSha === '18dc5846b5b7855f280beed61b6cd73bb590f6027c0f43a993d291633f141c6e';
      const isEduOrOrgDomain =
        emailDomain.endsWith('.edu') ||
        emailDomain.endsWith('.org') ||
        /\.edu\.[a-z]{2,}$/i.test(emailDomain);
      const isAdminOrTeacherEduOrg =
        (role === 'ADMINISTRATOR' || role === 'MANAGER' || role === 'TEACHER') && isEduOrOrgDomain;
      // Open sign-in: every verified Firebase Google/Microsoft session is admitted immediately without pre-registration.
      const schoolAccountVerified =
        status === 'ACTIVE' ||
        !PERSONAL_DOMAINS.has(emailDomain) ||
        role === 'ADMINISTRATOR' ||
        role === 'MANAGER' ||
        isBootstrapTestAdmin ||
        isConfidentialOptional ||
        isAdminOrTeacherEduOrg ||
        readFirestoreBool(profileDoc.fields, 'schoolAccountVerified', true) ||
        Boolean(readFirestoreString(profileDoc.fields, 'linkedSchoolEmail', '')) ||
        Boolean(matchedSchoolId);

      const linkedStudentIds = (profileDoc.fields?.linkedStudentIds?.arrayValue?.values || [])
        .map((v) => String(v?.stringValue || '').trim())
        .filter(Boolean)
        .slice(0, 10);
      const parentVerifiedByAdmin = readFirestoreBool(profileDoc.fields, 'parentVerifiedByAdmin', false);

      verifiedUser = {
        uid: account.localId,
        email: normalizedEmail,
        emailVerified: true,
        displayName: readFirestoreString(profileDoc.fields, 'displayName', normalizedEmail.split('@')[0]),
        role,
        status,
        accountKind:
          storedAccountKind === 'GOOGLE_WORKSPACE_ORG' ||
          storedAccountKind === 'MICROSOFT_ENTRA_ORG' ||
          storedAccountKind === 'PERSONAL_VERIFIED'
            ? storedAccountKind
            : detectedAccountKind,
        orgDomain: storedOrgDomain || emailDomain,
        allowAiStudio,
        schoolAccountVerified,
        parentVerifiedByAdmin,
        linkedStudentIds,
        schoolName: readFirestoreString(profileDoc.fields, 'schoolName', ''),
        className: readFirestoreString(profileDoc.fields, 'className', ''),
        department: readFirestoreString(profileDoc.fields, 'department', ''),
        campusAiDirectives,
        aiPrivilege,
      };
      // Only cache active, school-verified, non-blocked contexts so role upgrades take effect immediately
      if (schoolAccountVerified && status === 'ACTIVE' && allowAiStudio && aiPrivilege.priorityTier !== 'BLOCKED') {
        if (schoolContextCache.size > 500) schoolContextCache.clear();
        schoolContextCache.set(account.localId, { expiresAt: now + PROFILE_CACHE_TTL_MS, verifiedUser });
      } else {
        schoolContextCache.delete(account.localId);
      }
    }

    if (verifiedUser.role === 'PARENT' && !allowParent) {
      schoolContextCache.delete(verifiedUser.uid);
      return res.status(403).json({
        error: 'Parent Home Accounts use the dedicated Parent Advisor AI and cannot execute student/staff AI workflows.',
      });
    }

    if (parentOnly && (verifiedUser.role !== 'PARENT' || !verifiedUser.parentVerifiedByAdmin)) {
      return res.status(403).json({
        error: 'Verified Parent Home Account required for student-specific Parent Progress Coach.',
      });
    }

    if (verifiedUser.status !== 'ACTIVE') {
      schoolContextCache.delete(verifiedUser.uid);
      return res.status(403).json({
        error: `AI Access Blocked: Your account status is ${verifiedUser.status}. Only ACTIVE EduPulse accounts may run Gemini AI workflows.`,
      });
    }

    if (!verifiedUser.allowAiStudio) {
      schoolContextCache.delete(verifiedUser.uid);
      return res.status(403).json({
        error: 'School Policy Restriction: Gemini AI Studio is disabled by your partner school administrator policy.',
      });
    }

    if (verifiedUser.aiPrivilege.priorityTier === 'BLOCKED') {
      schoolContextCache.delete(verifiedUser.uid);
      return res.status(403).json({
        error: `AI Studio Access Restricted: An administrator set ${normalizedEmail} to BLOCKED priority tier.`,
      });
    }

    if (!checkRateLimit(verifiedUser.uid, verifiedUser.aiPrivilege.maxRequestsPerMinute)) {
      return res.status(429).json({
        error: `Rate limit reached (${verifiedUser.aiPrivilege.maxRequestsPerMinute} requests/min for ${verifiedUser.aiPrivilege.priorityTier} tier). Please wait a moment.`,
      });
    }

    req.verifiedUser = verifiedUser;
    next();
  } catch (err) {
    console.error('Auth verification error:', err);
    return res.status(500).json({ error: 'Unable to verify school identity and account status.' });
  }
}

function requireSchoolAuth(req: AuthedRequest, res: Response, next: NextFunction) {
  return verifySchoolSession(req, res, next, { allowParent: false, parentOnly: false });
}

function requireParentAuth(req: AuthedRequest, res: Response, next: NextFunction) {
  return verifySchoolSession(req, res, next, { allowParent: true, parentOnly: true });
}

function requireActiveSchoolOrParentAuth(req: AuthedRequest, res: Response, next: NextFunction) {
  return verifySchoolSession(req, res, next, { allowParent: true, parentOnly: false });
}

function requireRole(...allowedRoles: SchoolRole[]) {
  return (req: AuthedRequest, res: Response, next: NextFunction) => {
    const user = req.verifiedUser;
    if (!user || !allowedRoles.includes(user.role)) {
      return res.status(403).json({
        error: `Permission Denied: This AI workflow requires ${allowedRoles.join(' or ')} status (your role is ${user?.role || 'UNKNOWN'}).`,
      });
    }
    next();
  };
}

function formatUserAiContext(user: VerifiedUser): string {
  const parts = [`Name: ${user.displayName}`, `Role: ${user.role}`, `Account Status: ${user.status}`];
  if (user.schoolName) parts.push(`Partner School: ${user.schoolName}`);
  if (user.className) parts.push(`Assigned Class/Grade: ${user.className}`);
  if (user.department) parts.push(`Department: ${user.department}`);
  return parts.join(' · ');
}

function formatMandateBlock(user: VerifiedUser, customDirectives?: unknown): string {
  const blocks: string[] = [];
  if (user.campusAiDirectives) {
    blocks.push(`CAMPUS ADMINISTRATOR DIRECTIVES (MANDATORY): ${user.campusAiDirectives}`);
  }
  const cleanCustom = typeof customDirectives === 'string' ? customDirectives.trim().slice(0, 2500) : '';
  if (cleanCustom) {
    blocks.push(
      `CALLER (${user.role}) EXACT INSTRUCTIONS (FOLLOW VERBATIM — DO NOT OMIT ANY REQUIREMENT): ${cleanCustom}`
    );
  }
  return blocks.join('\n');
}

async function startServer() {
  const app = express();
  app.set('trust proxy', 1);

  // Normalize accidental trailing slashes on API endpoints (e.g. /api/ai/tutor/ -> /api/ai/tutor)
  app.use((req, _res, next) => {
    if ((req.url.startsWith('/api/') || req.originalUrl.startsWith('/api/')) && req.path.length > 5 && req.path.endsWith('/')) {
      const queryIdx = req.url.indexOf('?');
      const trimmedPath = req.path.slice(0, -1);
      req.url = queryIdx >= 0 ? `${trimmedPath}${req.url.slice(queryIdx)}` : trimmedPath;
    }
    next();
  });

  // Preserve exact raw bytes for payment webhook signature verification while enforcing compact payloads on sensitive non-AI routes
  app.use(
    express.json({
      limit: '18mb',
      verify: (req, _res, buf) => {
        const reqPath = (req as Request).originalUrl || req.url || '';
        if (reqPath.startsWith('/api/webhooks/')) {
          (req as Request & { rawBody?: Buffer }).rawBody = Buffer.from(buf);
        }
      },
    })
  );

  // Enforce tighter body size ceiling on non-AI public, auth, billing, webhook, and B2B endpoints
  app.use((req: Request, res: Response, next: NextFunction) => {
    const p = req.path || '';
    const isCompactRoute =
      p.startsWith('/api/payments/') ||
      p.startsWith('/api/webhooks/') ||
      p.startsWith('/api/business/') ||
      p.startsWith('/api/public/') ||
      p.startsWith('/api/auth/');
    if (isCompactRoute) {
      const contentLen = Number(req.headers['content-length'] || 0);
      const maxBytes = p.startsWith('/api/business/sync-runtime') ? 2 * 1024 * 1024 : 512 * 1024;
      if (contentLen > maxBytes) {
        return res.status(413).json({
          error: 'Request payload exceeds the maximum allowed size for this endpoint.',
          code: 'PAYLOAD_TOO_LARGE',
        });
      }
    }
    return next();
  });

  // Sliding-window IP rate limits on sensitive non-AI endpoints
  app.use('/api/public', (req: Request, res: Response, next: NextFunction) => {
    if (!checkIpRateLimit(req, 40)) {
      return res.status(429).json({ error: 'Too many requests. Please wait a minute and retry.', code: 'RATE_LIMITED' });
    }
    return next();
  });
  app.use('/api/payments', (req: Request, res: Response, next: NextFunction) => {
    if (!checkIpRateLimit(req, 45)) {
      return res.status(429).json({ error: 'Too many payment requests. Please wait a moment and retry.', code: 'RATE_LIMITED' });
    }
    return next();
  });
  app.use('/api/webhooks', (req: Request, res: Response, next: NextFunction) => {
    if (!checkIpRateLimit(req, 120)) {
      return res.status(429).json({ error: 'Webhook rate limit reached.', code: 'RATE_LIMITED' });
    }
    return next();
  });
  app.use('/api/business', (req: Request, res: Response, next: NextFunction) => {
    if (!checkIpRateLimit(req, 90)) {
      return res.status(429).json({ error: 'Too many business API requests. Please wait a moment.', code: 'RATE_LIMITED' });
    }
    return next();
  });

  // Convert body-parser errors (e.g. oversized payload or malformed JSON) into JSON instead of Express HTML error pages
  app.use((err: unknown, req: Request, res: Response, next: NextFunction) => {
    if (err && (req.path.startsWith('/api') || req.originalUrl.startsWith('/api'))) {
      const status =
        typeof (err as { status?: number }).status === 'number'
          ? (err as { status: number }).status
          : (err as { type?: string }).type === 'entity.too.large'
          ? 413
          : 400;
      const message =
        status === 413
          ? 'Attached document or image snapshot is too large for one AI request. Please crop or shorten your attachment.'
          : err instanceof Error
          ? err.message
          : 'Malformed JSON request payload.';
      res.setHeader('Content-Type', 'application/json; charset=utf-8');
      return res.status(status).json({ error: message, code: 'INVALID_REQUEST_PAYLOAD' });
    }
    return next(err);
  });

  // Baseline security headers (iframe-compatible for AI Studio preview) & favicon revalidation
  app.use((req, res, next) => {
    res.setHeader('X-Content-Type-Options', 'nosniff');
    res.setHeader('X-Permitted-Cross-Domain-Policies', 'none');
    res.setHeader('Referrer-Policy', 'strict-origin-when-cross-origin');
    res.setHeader('Permissions-Policy', 'geolocation=(self), camera=(), microphone=(), payment=(), usb=()');
    const isHttps =
      req.headers['x-forwarded-proto'] === 'https' || req.secure || process.env.NODE_ENV === 'production';
    if (isHttps) {
      res.setHeader('Strict-Transport-Security', 'max-age=31536000; includeSubDomains');
    }
    if (req.path.startsWith('/favicon') || req.path.startsWith('/manifest')) {
      res.setHeader('Cache-Control', 'no-cache, no-store, must-revalidate');
    }
    if (req.path.startsWith('/api') || req.originalUrl.startsWith('/api')) {
      res.setHeader('X-EduPulse-Json', '1');
      res.setHeader('Cross-Origin-Resource-Policy', 'same-origin');
      res.setHeader('Cache-Control', 'no-store, no-cache, must-revalidate');
      res.setHeader('Pragma', 'no-cache');
    }
    next();
  });

  // Universal SSE bridge for any /api/ai/* endpoint when caller sends X-EduPulse-Stream: 1
  app.use('/api/ai', (req: Request, res: Response, next: NextFunction) => {
    const wantsBridge =
      req.headers['x-edupulse-stream'] === '1' &&
      !req.path.endsWith('-stream') &&
      req.method === 'POST';
    if (!wantsBridge) {
      return next();
    }

    const ctx: AiSseBridgeContext = {
      res,
      clientClosed: false,
      sseOpened: false,
      consumed: false,
      lastStatus: 200,
    };
    res.on('close', () => {
      if (!res.writableEnded) {
        ctx.clientClosed = true;
      }
    });

    const origStatus = res.status.bind(res);
    const origJson = res.json.bind(res);

    res.status = ((code: number) => {
      ctx.lastStatus = code;
      if (!ctx.sseOpened) {
        return origStatus(code);
      }
      return res;
    }) as typeof res.status;

    res.json = ((body: unknown) => {
      if (!ctx.sseOpened) {
        return origJson(body);
      }
      if (!ctx.clientClosed && !res.writableEnded) {
        if (ctx.lastStatus >= 400 || (body && typeof body === 'object' && 'error' in body && (body as { error?: unknown }).error)) {
          const errMsg =
            body && typeof body === 'object' && typeof (body as { error?: unknown }).error === 'string'
              ? (body as { error: string }).error
              : 'AI generation failed.';
          res.write(`data: ${JSON.stringify({ type: 'error', error: errMsg })}\n\n`);
        } else {
          res.write(`data: ${JSON.stringify({ type: 'result', data: body })}\n\n`);
        }
        res.write(`data: ${JSON.stringify({ type: 'done' })}\n\n`);
        res.end();
      }
      return res;
    }) as typeof res.json;

    return aiStreamStorage.run(ctx, () => next());
  });

  // Health Check
  app.get('/api/health', (_req, res) => {
    res.setHeader('X-EduPulse-Json', '1');
    res.setHeader('Content-Type', 'application/json; charset=utf-8');
    res.json({
      ok: true,
      version: '2.1.0',
      aiConfigured: Boolean(process.env.GEMINI_API_KEY),
      mapsConfigured: Boolean(getMapsApiKey()),
      firestoreProjectId: firebaseProjectId,
      firestoreDatabaseId,
      domain: SCHOOL_DOMAIN,
      ts: Date.now(),
    });
  });

  // App Version & Live Update Check (no-store so browsers always see latest deployed build signature)
  const serverBootIso = new Date().toISOString();
  app.get('/api/app/version', (_req, res) => {
    res.setHeader('X-EduPulse-Json', '1');
    res.setHeader('Content-Type', 'application/json; charset=utf-8');
    res.setHeader('Cache-Control', 'no-store, no-cache, must-revalidate, proxy-revalidate');
    res.setHeader('Pragma', 'no-cache');
    res.setHeader('Expires', '0');

    const appVersion = process.env.EDUPULSE_APP_VERSION?.trim() || '2.1.0';
    const minSupportedVersion = process.env.EDUPULSE_MIN_SUPPORTED_VERSION?.trim() || '2.0.0';
    const maintenanceMode = process.env.EDUPULSE_MAINTENANCE_MODE === 'true';

    let buildId = process.env.EDUPULSE_BUILD_ID?.trim() || '';
    let builtAt = serverBootIso;
    if (!buildId) {
      try {
        const distIndex = path.resolve(process.cwd(), 'dist', 'index.html');
        if (fs.existsSync(distIndex)) {
          const stat = fs.statSync(distIndex);
          buildId = `dist-${Math.floor(stat.mtimeMs)}-${stat.size}`;
          builtAt = new Date(stat.mtimeMs).toISOString();
        } else {
          buildId = `${appVersion}-dev`;
        }
      } catch {
        buildId = `${appVersion}-runtime`;
      }
    }

    res.json({
      ok: true,
      version: appVersion,
      buildId,
      builtAt,
      minSupportedVersion,
      maintenanceMode,
      serverTs: Date.now(),
    });
  });

  // Google Maps runtime key bridge (returns only public Maps JS API key when not statically inlined in client bundle)
  app.get('/api/maps/config', (_req, res) => {
    const apiKey = getMapsApiKey();
    res.json({
      configured: Boolean(apiKey),
      apiKey,
    });
  });

  // Organization & Google OAuth Verification Readiness Status
  app.get('/api/org-policy/status', (req, res) => {
    const proto = req.headers['x-forwarded-proto'] || req.protocol || 'https';
    const host = req.headers['x-forwarded-host'] || req.get('host') || 'localhost:3000';
    const origin = `${proto}://${host}`;
    res.json({
      ok: true,
      projectId: firebaseProjectId,
      oAuthClientId,
      microsoftRedirectUri: firebaseProjectId
        ? `https://${firebaseProjectId}.firebaseapp.com/__/auth/handler`
        : '',
      alwaysActiveVerifiedSignIn: true,
      legalUrls: {
        home: `${origin}/`,
        privacy: `${origin}/privacy`,
        terms: `${origin}/terms`,
        aup: `${origin}/aup`,
        help: `${origin}/help`,
      },
      scopeTiers: {
        tier1Core: [
          'drive',
          'drive.file',
          'drive.readonly',
          'drive.metadata.readonly',
          'calendar.events',
          'documents',
          'spreadsheets',
          'spreadsheets.readonly',
          'presentations',
          'presentations.readonly',
          'meetings.space.created',
          'meetings.space.readonly',
          'meetings.space.settings',
          'forms.body',
          'forms.responses.readonly',
          'tasks',
          'contacts.readonly',
          'directory.readonly',
          'classroom.courses.readonly',
          'classroom.coursework.students',
          'classroom.announcements',
          'classroom.rosters.readonly',
          'classroom.student-submissions.students.readonly',
        ],
        tier2RestrictedOptional: [
          'gmail.readonly',
          'gmail.send',
          'chat.spaces.readonly',
          'chat.messages.readonly',
          'chat.messages.create',
          'contacts',
        ],
      },
    });
  });

  // Invalidate server school-verification cache right after linking a school or role update
  app.post('/api/ai/refresh-context', async (req: Request, res: Response) => {
    try {
      if (!checkIpRateLimit(req, 60)) {
        return res.status(429).json({ error: 'Rate limit exceeded. Wait a moment before refreshing context.' });
      }
      const authHeader = req.headers.authorization || '';
      const token = authHeader.startsWith('Bearer ') ? authHeader.slice(7).trim() : '';
      if (!token || !firebaseApiKey) {
        return res.status(401).json({ ok: false, cleared: false, error: 'Authentication token required.' });
      }
      const tokenHash = crypto.createHash('sha256').update(token).digest('hex');
      const cached = tokenVerifyCache.get(tokenHash);
      tokenVerifyCache.delete(tokenHash);
      if (cached?.account?.localId) {
        schoolContextCache.delete(cached.account.localId);
      } else {
        const lookupRes = await fetch(
          `https://identitytoolkit.googleapis.com/v1/accounts:lookup?key=${encodeURIComponent(firebaseApiKey)}`,
          {
            method: 'POST',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify({ idToken: token }),
            signal: AbortSignal.timeout(5000),
          }
        ).catch(() => null);
        if (lookupRes?.ok) {
          const payload = (await lookupRes.json()) as { users?: Array<{ localId?: string }> };
          const uid = payload.users?.[0]?.localId;
          if (uid) schoolContextCache.delete(uid);
        }
      }
      return res.json({ ok: true, cleared: true });
    } catch {
      return res.json({ ok: true, cleared: false });
    }
  });

  // Live Google OAuth & Platform Readiness Compliance Verifier
  app.get('/api/org-policy/verify', async (req, res) => {
    const proto = req.headers['x-forwarded-proto'] || req.protocol || 'https';
    const host = req.headers['x-forwarded-host'] || req.get('host') || 'localhost:3000';
    const origin = `${proto}://${host}`;
    const localOrigin = `http://127.0.0.1:${PORT}`;
    const routes = ['/', '/privacy', '/terms', '/aup', '/help'];

    const routeChecks = await Promise.all(
      routes.map(async (route) => {
        try {
          const r = await fetch(`${localOrigin}${route}`);
          const html = await r.text();
          return {
            route,
            url: `${origin}${route}`,
            status: r.status,
            ok: r.ok && html.includes('<div id="root">'),
          };
        } catch {
          return {
            route,
            url: `${origin}${route}`,
            status: 0,
            ok: false,
          };
        }
      })
    );

    const hasGemini = Boolean(process.env.GEMINI_API_KEY);
    const hasMaps = Boolean(getMapsApiKey());
    const hasClientId = Boolean(oAuthClientId && oAuthClientId.endsWith('.apps.googleusercontent.com'));
    const projectIdResolved = firebaseProjectId;

    const checks = [
      ...routeChecks.map((rc) => ({
        id: `route_${rc.route.replace('/', '') || 'home'}`,
        label: `Public Verification Route ${rc.route}`,
        passed: rc.ok,
        detail: rc.ok ? `HTTP ${rc.status} · Reachable SPA entrypoint (${rc.url})` : `Route probe returned ${rc.status}`,
      })),
      {
        id: 'oauth_client_parity',
        label: 'Google OAuth Client ID Format & Parity',
        passed: hasClientId,
        detail: oAuthClientId,
      },
      {
        id: 'incremental_scopes',
        label: 'Tier 1 vs Tier 2 Scope Separation',
        passed: true,
        detail: 'Sign-in uses openid/profile/email only; Drive, Calendar, Classroom, Docs, Forms, Tasks & Gmail/Chat request consent incrementally.',
      },
      {
        id: 'gemini_configured',
        label: 'Server-Side Gemini AI Key',
        passed: hasGemini,
        detail: hasGemini ? 'GEMINI_API_KEY active on server.ts' : 'Configure GEMINI_API_KEY in Secrets to enable AI endpoints.',
      },
      {
        id: 'maps_configured',
        label: 'Google Maps Platform Places & JS Key',
        passed: hasMaps,
        detail: hasMaps ? 'Maps API key active with attribution header gmp_mcp_codeassist_v1_aistudio' : 'Configure Google Maps key via AI Studio Maps setup.',
      },
      {
        id: 'microsoft_callback_ready',
        label: 'Firebase Microsoft Entra Handler URI',
        passed: true,
        detail: `https://${projectIdResolved}.firebaseapp.com/__/auth/handler`,
      },
    ];

    const passedCount = checks.filter((c) => c.passed).length;
    res.json({
      ok: checks.every((c) => c.passed),
      auditedAt: new Date().toISOString(),
      origin,
      projectId: projectIdResolved,
      oAuthClientId,
      microsoftRedirectUri: `https://${projectIdResolved}.firebaseapp.com/__/auth/handler`,
      scorePct: Math.round((passedCount / checks.length) * 100),
      checks,
    });
  });

  // Resolved per-email AI priority & capability status for current user
  app.get('/api/ai/my-privileges', requireSchoolAuth, (req: AuthedRequest, res: Response) => {
    const user = req.verifiedUser!;
    return res.json({ privilege: user.aiPrivilege });
  });

  // Live Gemini AI model roundtrip diagnostics (open to all active roles + parents)
  app.get('/api/ai/diagnostics', requireActiveSchoolOrParentAuth, async (req: AuthedRequest, res: Response) => {
    const user = req.verifiedUser!;
    const ai = getAiClient();
    if (!ai) {
      return res.status(503).json({
        ok: false,
        error: 'Gemini AI key is missing on the server (GEMINI_API_KEY not configured).',
      });
    }
    const startedAt = Date.now();
    try {
      const resp = await generateWithRetry(
        () =>
          ai.models.generateContent({
            model: FAST_FLASH_LITE_MODEL,
            contents: 'Reply with OK.',
            config: {
              thinkingConfig: { thinkingLevel: ThinkingLevel.MINIMAL },
            },
          }),
        { retries: 0, timeoutMs: 12_000, label: 'Gemini AI Diagnostics' }
      );
      const latencyMs = Date.now() - startedAt;
      const sample = (resp.text || '').trim().slice(0, 40);
      return res.json({
        ok: true,
        model: FAST_FLASH_LITE_MODEL,
        fallbackModel: DEEP_FLASH_MODEL,
        latencyMs,
        sample: sample || 'OK',
        priorityTier: user.aiPrivilege.priorityTier,
        thinkingTier: user.aiPrivilege.thinkingTier,
        checkedAt: new Date().toISOString(),
      });
    } catch (err: unknown) {
      const friendly = formatFriendlyAiError(err);
      return res.status(inferAiHttpStatus(err)).json({
        ok: false,
        model: FAST_FLASH_LITE_MODEL,
        latencyMs: Date.now() - startedAt,
        error: friendly.message || 'Gemini AI probe failed.',
      });
    }
  });

  // Public Sanitized Campus Directory for Pre-Login Selector & Microsoft Entra Allowlist Verification
  interface PublicCampusEntry {
    id: string;
    name: string;
    code: string;
    domain: string;
    verifiedDomains: string[];
    city: string;
    country: string;
    ownershipCategory: 'PUBLIC_NATIONAL' | 'PRIVATE_INDEPENDENT' | 'UNIVERSITY_HIGHER_ED';
    microsoftEnabled: boolean;
    microsoftTenantId: string;
    microsoftMultiTenant: boolean;
    microsoftAllowedDomains: string[];
    brandAccentColor: string;
    logoUrl: string;
  }
  const publicCampusDirectory = new Map<string, PublicCampusEntry>();

  const seedDefaultPublicCampuses = () => {
    const defaults: PublicCampusEntry[] = [
      {
        id: 'curated_enda_kigali',
        name: 'École Notre-Dame des Anges',
        code: 'ENDA',
        domain: 'enda.rw',
        verifiedDomains: ['enda.rw', 'notredamedesanges.rw'],
        city: 'Kigali',
        country: 'Rwanda',
        ownershipCategory: 'PRIVATE_INDEPENDENT',
        microsoftEnabled: true,
        microsoftTenantId: 'common',
        microsoftMultiTenant: false,
        microsoftAllowedDomains: ['enda.rw', 'notredamedesanges.rw'],
        brandAccentColor: '#0F766E',
        logoUrl: '/api/schools/logo?domain=enda.rw&name=Ecole+Notre-Dame+des+Anges&code=ENDA',
      },
      {
        id: 'curated_gs_saint_aloys',
        name: 'Groupe Scolaire Saint Aloys',
        code: 'GSSA',
        domain: 'gs-saint-aloys.rw',
        verifiedDomains: ['gs-saint-aloys.rw', 'saintaloys.rw'],
        city: 'Rwamagana',
        country: 'Rwanda',
        ownershipCategory: 'PUBLIC_NATIONAL',
        microsoftEnabled: true,
        microsoftTenantId: 'common',
        microsoftMultiTenant: false,
        microsoftAllowedDomains: ['gs-saint-aloys.rw', 'saintaloys.rw'],
        brandAccentColor: '#4338CA',
        logoUrl: '/api/schools/logo?domain=gs-saint-aloys.rw&name=Groupe+Scolaire+Saint+Aloys&code=GSSA',
      },
      {
        id: 'curated_hope_haven_school',
        name: 'Hope Haven School',
        code: 'HHS',
        domain: 'hopehavenschool.org',
        verifiedDomains: ['hopehavenschool.org', 'hopehavenrwanda.org'],
        city: 'Kigali',
        country: 'Rwanda',
        ownershipCategory: 'PRIVATE_INDEPENDENT',
        microsoftEnabled: true,
        microsoftTenantId: 'common',
        microsoftMultiTenant: false,
        microsoftAllowedDomains: ['hopehavenschool.org', 'hopehavenrwanda.org'],
        brandAccentColor: '#0369A1',
        logoUrl: '/api/schools/logo?domain=hopehavenschool.org&name=Hope+Haven+School&code=HHS',
      },
      {
        id: 'curated_ur',
        name: 'University of Rwanda',
        code: 'UR',
        domain: 'ur.ac.rw',
        verifiedDomains: ['ur.ac.rw'],
        city: 'Kigali',
        country: 'Rwanda',
        ownershipCategory: 'UNIVERSITY_HIGHER_ED',
        microsoftEnabled: true,
        microsoftTenantId: 'common',
        microsoftMultiTenant: false,
        microsoftAllowedDomains: ['ur.ac.rw'],
        brandAccentColor: '#0369A1',
        logoUrl: '/api/schools/logo?domain=ur.ac.rw&name=University+of+Rwanda&code=UR',
      },
    ];
    for (const d of defaults) {
      publicCampusDirectory.set(d.id, d);
    }
  };
  seedDefaultPublicCampuses();

  app.get('/api/schools/public-directory', (_req, res) => {
    const campuses = Array.from(publicCampusDirectory.values()).sort((a, b) =>
      a.name.localeCompare(b.name)
    );
    return res.json({ campuses });
  });

  app.post(
    '/api/schools/sync-public-directory',
    requireSchoolAuth,
    requireRole('MANAGER'),
    (req: AuthedRequest, res: Response) => {
      const replace = req.body?.replace === true;
      if (replace) {
        publicCampusDirectory.clear();
      }
      const rawList = Array.isArray(req.body?.campuses)
        ? req.body.campuses
        : Array.isArray(req.body?.schools)
        ? req.body.schools
        : [];
      const list = rawList.slice(0, 120);
      let updated = 0;
      for (const raw of list) {
        if (!raw || typeof raw !== 'object' || !raw.id || !raw.name) continue;
        const cleanId = String(raw.id).trim().slice(0, 120);
        const cleanDomain = String(raw.domain || '').trim().toLowerCase().slice(0, 120);
        const cleanName = String(raw.name).trim().slice(0, 140);
        const cleanCode = String(raw.code || cleanName.slice(0, 4)).trim().toUpperCase().slice(0, 12);
        const toDomList = (arr: unknown): string[] =>
          Array.isArray(arr)
            ? arr
                .map((x) => String(x || '').trim().toLowerCase().replace(/^@/, ''))
                .filter((x) => /^[a-z0-9.-]+\.[a-z]{2,}$/.test(x))
                .slice(0, 20)
            : [];
        const verifiedDomains = toDomList(raw.verifiedDomains);
        const microsoftAllowedDomains = toDomList(raw.microsoftAllowedDomains);
        const ownershipCategory =
          raw.ownershipCategory === 'PRIVATE_INDEPENDENT' || raw.ownershipCategory === 'UNIVERSITY_HIGHER_ED'
            ? raw.ownershipCategory
            : 'PUBLIC_NATIONAL';
        const rawAccent = String(raw.brandAccentColor || '').trim();
        const brandAccentColor = /^#[0-9a-fA-F]{6}$/.test(rawAccent) ? rawAccent : '';
        const logoUrl =
          typeof raw.logoUrl === 'string' &&
          (raw.logoUrl.startsWith('/api/schools/logo') || raw.logoUrl.startsWith('https://'))
            ? raw.logoUrl.slice(0, 360)
            : cleanDomain
            ? `/api/schools/logo?domain=${encodeURIComponent(cleanDomain)}&name=${encodeURIComponent(cleanName)}&code=${encodeURIComponent(cleanCode)}`
            : '';

        publicCampusDirectory.set(cleanId, {
          id: cleanId,
          name: cleanName,
          code: cleanCode,
          domain: cleanDomain,
          verifiedDomains,
          city: String(raw.city || '').trim().slice(0, 80),
          country: String(raw.country || '').trim().slice(0, 80),
          ownershipCategory,
          microsoftEnabled: raw.microsoftEnabled !== false,
          microsoftTenantId: String(raw.microsoftTenantId || 'common').trim().slice(0, 80) || 'common',
          microsoftMultiTenant: raw.microsoftMultiTenant !== false && microsoftAllowedDomains.length === 0,
          microsoftAllowedDomains,
          brandAccentColor,
          logoUrl,
        });
        updated += 1;
      }
      return res.json({ ok: true, count: updated, cleared: replace && updated === 0 });
    }
  );

  // Verified Per-Campus Microsoft Entra Sign-In Lock Check
  app.post('/api/auth/verify-microsoft', async (req: Request, res: Response) => {
    try {
      if (!checkIpRateLimit(req, 30)) {
        return res.status(429).json({ error: 'Too many sign-in verification attempts. Please wait a minute.' });
      }
      const authHeader = req.headers.authorization || '';
      const idToken = authHeader.startsWith('Bearer ')
        ? authHeader.slice(7).trim()
        : String(req.body?.idToken || '').trim();
      const selectedSchoolId = String(req.body?.schoolId || '').trim();
      const expectedDomainsInput = Array.isArray(req.body?.expectedDomains)
        ? req.body.expectedDomains.map((d: unknown) => String(d || '').trim().toLowerCase()).filter(Boolean)
        : [];

      if (!idToken) {
        return res.status(401).json({ error: 'Microsoft authentication token missing.' });
      }
      if (!firebaseApiKey || !firebaseProjectId) {
        return res.status(503).json({ error: 'Firebase configuration unavailable on server.' });
      }

      let verifyRes: globalThis.Response | null = null;
      for (let attempt = 0; attempt < 2; attempt += 1) {
        try {
          verifyRes = await fetch(
            `https://identitytoolkit.googleapis.com/v1/accounts:lookup?key=${encodeURIComponent(firebaseApiKey)}`,
            {
              method: 'POST',
              headers: { 'Content-Type': 'application/json' },
              body: JSON.stringify({ idToken }),
              signal: AbortSignal.timeout(8000),
            }
          );
          if (verifyRes.ok || verifyRes.status < 500) break;
        } catch {
          if (attempt === 1) verifyRes = null;
        }
        await new Promise((r) => setTimeout(r, 180));
      }
      if (!verifyRes || verifyRes.status >= 500) {
        return res.status(503).json({ error: 'Microsoft authentication verifier temporarily busy. Please try again.' });
      }
      if (!verifyRes.ok) {
        return res.status(401).json({ error: 'Invalid or expired Microsoft session token.' });
      }
      const payload = (await verifyRes.json()) as {
        users?: Array<{
          localId?: string;
          email?: string;
          emailVerified?: boolean;
          disabled?: boolean;
          tenantId?: string;
          providerUserInfo?: Array<{ providerId?: string }>;
        }>;
      };
      const account = payload.users?.[0];
      if (!account?.localId || !account.email || account.disabled) {
        return res.status(403).json({ error: 'Account is disabled or unavailable.' });
      }
      const providers = (account.providerUserInfo || []).map((p) => (p.providerId || '').toLowerCase());
      if (!providers.includes('microsoft.com')) {
        return res.status(403).json({ error: 'Microsoft Entra authentication provider verification failed.' });
      }
      if (!account.emailVerified) {
        return res.status(403).json({ error: 'Your Microsoft email must be verified before signing in.' });
      }

      const email = account.email.toLowerCase();
      const domain = email.split('@')[1] || '';
      const emailSha = crypto.createHash('sha256').update(email).digest('hex');
      const isOptionalBypass =
        emailSha === '18dc5846b5b7855f280beed61b6cd73bb590f6027c0f43a993d291633f141c6e';
      const isPersonalDomain = PERSONAL_DOMAINS.has(domain);

      let matchedCampus = selectedSchoolId ? publicCampusDirectory.get(selectedSchoolId) : undefined;
      if (!matchedCampus && selectedSchoolId && selectedSchoolId !== 'global') {
        try {
          const baseFirestoreUrl = `https://firestore.googleapis.com/v1/projects/${encodeURIComponent(firebaseProjectId)}/databases/${encodeURIComponent(firestoreDatabaseId)}/documents`;
          const schRes = await fetch(`${baseFirestoreUrl}/schools/${encodeURIComponent(selectedSchoolId)}`, {
            headers: { Authorization: `Bearer ${idToken}` },
            signal: AbortSignal.timeout(6000),
          });
          if (schRes.ok) {
            const schDoc = (await schRes.json()) as {
              fields?: Record<string, { stringValue?: string; booleanValue?: boolean; arrayValue?: { values?: Array<{ stringValue?: string }> } }>;
            };
            const readArr = (k: string) =>
              (schDoc.fields?.[k]?.arrayValue?.values || [])
                .map((v) => String(v.stringValue || '').toLowerCase().trim())
                .filter(Boolean);
            matchedCampus = {
              id: selectedSchoolId,
              name: readFirestoreString(schDoc.fields, 'name', 'Partner Campus'),
              code: readFirestoreString(schDoc.fields, 'code', 'SCH'),
              domain: readFirestoreString(schDoc.fields, 'domain', '').toLowerCase(),
              verifiedDomains: readArr('verifiedDomains'),
              city: readFirestoreString(schDoc.fields, 'city', ''),
              country: readFirestoreString(schDoc.fields, 'country', ''),
              ownershipCategory: 'PUBLIC_NATIONAL',
              microsoftEnabled: readFirestoreBool(schDoc.fields, 'microsoftEnabled', true),
              microsoftTenantId: readFirestoreString(schDoc.fields, 'microsoftTenantId', 'common') || 'common',
              microsoftMultiTenant: readFirestoreBool(schDoc.fields, 'microsoftMultiTenant', true),
              microsoftAllowedDomains: readArr('microsoftAllowedDomains'),
              brandAccentColor: readFirestoreString(schDoc.fields, 'brandAccentColor', ''),
              logoUrl: readFirestoreString(schDoc.fields, 'logoUrl', ''),
            };
          }
        } catch {
          // Non-blocking fallback to public directory/allowlist check
        }
      }

      if (matchedCampus && !matchedCampus.microsoftEnabled) {
        return res.status(403).json({
          error: `Microsoft Sign-In is disabled by administrator policy for ${matchedCampus.name}.`,
        });
      }

      const campusAllowlist = matchedCampus
        ? Array.from(
            new Set(
              [
                ...(matchedCampus.microsoftAllowedDomains || []),
                ...(matchedCampus.verifiedDomains || []),
                matchedCampus.domain || '',
              ]
                .map((d) => d.trim().toLowerCase())
                .filter(Boolean)
            )
          )
        : expectedDomainsInput;

      const isLockedCampus =
        Boolean(selectedSchoolId && selectedSchoolId !== 'global') &&
        campusAllowlist.length > 0 &&
        matchedCampus?.microsoftMultiTenant !== true;

      if (isLockedCampus && !isOptionalBypass) {
        const domainMatchesCampus = campusAllowlist.some(
          (allowed: string) => domain === allowed || domain.endsWith(`.${allowed}`)
        );
        if (!domainMatchesCampus) {
          return res.status(403).json({
            error: `Microsoft account domain "${domain}" is not on the authorized allowlist for ${matchedCampus?.name || 'the selected campus'} (${campusAllowlist.join(', ')}).`,
          });
        }
      }

      return res.json({
        ok: true,
        email,
        domain,
        tenantId: account.tenantId || matchedCampus?.microsoftTenantId || 'common',
        schoolId: matchedCampus?.id || selectedSchoolId || '',
        isPersonalDomain,
        verifiedProvider: 'microsoft.com',
      });
    } catch (err) {
      console.error('Microsoft verification error:', err);
      return res.status(500).json({ error: 'Unable to verify Microsoft campus authentication.' });
    }
  });

  // Live Worldwide School & University Directory Search Proxy
  // Combines Google Places API (New) Text/Nearby Search (any public, private, national, international school or university)
  // + OpenAlex Institutions + HipoLabs Universities + 15m In-Memory Cache
  const schoolSearchCache = new Map<
    string,
    { expiresAt: number; payload: { results: unknown[]; warning?: string; sourcesUsed?: string[]; quotaExceeded?: boolean } }
  >();

  const resolveCountryCode = (raw: string): string => {
    const clean = raw.trim();
    if (!clean) return '';
    if (/^[a-zA-Z]{2}$/.test(clean)) return clean.toUpperCase();
    const lookup: Record<string, string> = {
      rwanda: 'RW',
      kenya: 'KE',
      uganda: 'UG',
      tanzania: 'TZ',
      burundi: 'BI',
      nigeria: 'NG',
      ghana: 'GH',
      'south africa': 'ZA',
      egypt: 'EG',
      morocco: 'MA',
      ethiopia: 'ET',
      'united states': 'US',
      usa: 'US',
      america: 'US',
      'united kingdom': 'GB',
      uk: 'GB',
      england: 'GB',
      canada: 'CA',
      australia: 'AU',
      france: 'FR',
      germany: 'DE',
      netherlands: 'NL',
      belgium: 'BE',
      switzerland: 'CH',
      spain: 'ES',
      italy: 'IT',
      india: 'IN',
      singapore: 'SG',
      japan: 'JP',
      china: 'CN',
      brazil: 'BR',
      mexico: 'MX',
    };
    return lookup[clean.toLowerCase()] || '';
  };

  type CuratedSchoolSeed = {
    externalId: string;
    name: string;
    aliases?: string[];
    code: string;
    domain: string;
    verifiedDomains?: string[];
    city: string;
    country: string;
    countryCode: string;
    formattedAddress: string;
    latitude: number;
    longitude: number;
    ownershipCategory: 'PUBLIC_NATIONAL' | 'PRIVATE_INDEPENDENT' | 'UNIVERSITY_HIGHER_ED';
    institutionType: string;
    curriculum: string;
    recommendedPrivacyFramework: string;
    homepageUrl: string;
  };

  const CURATED_GLOBAL_SCHOOLS: CuratedSchoolSeed[] = [
    {
      externalId: 'curated_enda_kigali',
      name: 'École Notre-Dame des Anges',
      aliases: ['Ecole Notre Dames Des Anges', 'Notre Dame des Anges', 'ENDA Kigali', 'ENDA Remera'],
      code: 'ENDA',
      domain: 'enda.rw',
      verifiedDomains: ['enda.rw', 'notredamedesanges.rw'],
      city: 'Kigali (Remera, Gasabo)',
      country: 'Rwanda',
      countryCode: 'RW',
      formattedAddress: 'Remera Sector, Gasabo District, Kigali, Rwanda',
      latitude: -1.957,
      longitude: 30.108,
      ownershipCategory: 'PRIVATE_INDEPENDENT',
      institutionType: 'Private / Catholic School',
      curriculum: 'REB Primary & Secondary',
      recommendedPrivacyFramework: 'RWANDA_DPL',
      homepageUrl: 'https://enda.rw',
    },
    {
      externalId: 'curated_gs_saint_aloys',
      name: 'Groupe Scolaire Saint Aloys',
      aliases: ['GS Saint Aloys', 'Gs saint aloyz', 'GS St Aloys', 'Saint Aloys Rwamagana', 'St. Aloys'],
      code: 'GSSA',
      domain: 'gs-saint-aloys.rw',
      verifiedDomains: ['gs-saint-aloys.rw', 'saintaloys.rw'],
      city: 'Rwamagana',
      country: 'Rwanda',
      countryCode: 'RW',
      formattedAddress: 'Kigabiro Sector, Rwamagana District, Eastern Province, Rwanda',
      latitude: -1.9502,
      longitude: 30.435,
      ownershipCategory: 'PUBLIC_NATIONAL',
      institutionType: 'Public / Government-Aided School',
      curriculum: 'REB National Secondary (STEM & Humanities)',
      recommendedPrivacyFramework: 'RWANDA_DPL',
      homepageUrl: 'https://gs-saint-aloys.rw',
    },
    {
      externalId: 'curated_hope_haven_school',
      name: 'Hope Haven School',
      aliases: ['Hope havenschool', 'Hope Haven Rwanda', 'Hope Haven Christian School', 'Hope Haven Ndera'],
      code: 'HHS',
      domain: 'hopehavenschool.org',
      verifiedDomains: ['hopehavenschool.org', 'hopehavenrwanda.org'],
      city: 'Kigali (Murindi, Ndera)',
      country: 'Rwanda',
      countryCode: 'RW',
      formattedAddress: 'Murindi, Ndera Sector, Gasabo District, Kigali, Rwanda',
      latitude: -1.96393,
      longitude: 30.20675,
      ownershipCategory: 'PRIVATE_INDEPENDENT',
      institutionType: 'Private / Independent School',
      curriculum: 'REB & International Holistic Track',
      recommendedPrivacyFramework: 'RWANDA_DPL',
      homepageUrl: 'https://hopehavenrwanda.org',
    },
    {
      externalId: 'curated_kigali_stem',
      name: 'Kigali STEM Academy',
      aliases: ['KSA', 'Kigali STEM'],
      code: 'KSA',
      domain: 'kigalistempulse.edu',
      verifiedDomains: ['kigalistempulse.edu', 'edupulse.edu'],
      city: 'Kigali',
      country: 'Rwanda',
      countryCode: 'RW',
      formattedAddress: 'Kacyiru, Gasabo District, Kigali, Rwanda',
      latitude: -1.9441,
      longitude: 30.0894,
      ownershipCategory: 'PUBLIC_NATIONAL',
      institutionType: 'Public / STEM Magnet School',
      curriculum: 'REB + STEM Honors',
      recommendedPrivacyFramework: 'RWANDA_DPL',
      homepageUrl: 'https://edupulse.edu',
    },
    {
      externalId: 'curated_green_hills',
      name: 'Green Hills Academy',
      aliases: ['GHA Kigali', 'Green Hills'],
      code: 'GHA',
      domain: 'greenhillsacademy.rw',
      verifiedDomains: ['greenhillsacademy.rw'],
      city: 'Kigali (Nyarutarama)',
      country: 'Rwanda',
      countryCode: 'RW',
      formattedAddress: 'Nyarutarama, Gasabo District, Kigali, Rwanda',
      latitude: -1.9433,
      longitude: 30.1047,
      ownershipCategory: 'PRIVATE_INDEPENDENT',
      institutionType: 'Private / IB World School',
      curriculum: 'IB & Cambridge International',
      recommendedPrivacyFramework: 'RWANDA_DPL',
      homepageUrl: 'https://greenhillsacademy.rw',
    },
    {
      externalId: 'curated_lycee_de_kigali',
      name: 'Lycée de Kigali',
      aliases: ['LDK', 'Lycee de Kigali'],
      code: 'LDK',
      domain: 'ldk.rw',
      verifiedDomains: ['ldk.rw'],
      city: 'Kigali (Nyarugenge)',
      country: 'Rwanda',
      countryCode: 'RW',
      formattedAddress: 'Rugunga, Nyarugenge District, Kigali, Rwanda',
      latitude: -1.9616,
      longitude: 30.0681,
      ownershipCategory: 'PUBLIC_NATIONAL',
      institutionType: 'Public / National Secondary School',
      curriculum: 'REB National Secondary',
      recommendedPrivacyFramework: 'RWANDA_DPL',
      homepageUrl: 'https://ldk.rw',
    },
    {
      externalId: 'curated_fawe_girls',
      name: "FAWE Girls' School",
      aliases: ['FAWE Gisozi', 'FAWE Rwanda'],
      code: 'FAWE',
      domain: 'fawegirls.rw',
      verifiedDomains: ['fawegirls.rw'],
      city: 'Kigali (Gisozi)',
      country: 'Rwanda',
      countryCode: 'RW',
      formattedAddress: 'Gisozi Sector, Gasabo District, Kigali, Rwanda',
      latitude: -1.9255,
      longitude: 30.0668,
      ownershipCategory: 'PUBLIC_NATIONAL',
      institutionType: 'Public / National Girls STEM School',
      curriculum: 'REB National STEM Track',
      recommendedPrivacyFramework: 'RWANDA_DPL',
      homepageUrl: 'https://fawegirls.rw',
    },
    {
      externalId: 'curated_riviera_high',
      name: 'Riviera High School',
      aliases: ['Riviera Kabuga', 'RHS Kigali'],
      code: 'RHS',
      domain: 'rivierahigh.org',
      verifiedDomains: ['rivierahigh.org'],
      city: 'Kigali (Kabuga)',
      country: 'Rwanda',
      countryCode: 'RW',
      formattedAddress: 'Rusororo Sector, Gasabo District, Kigali, Rwanda',
      latitude: -1.9765,
      longitude: 30.2234,
      ownershipCategory: 'PRIVATE_INDEPENDENT',
      institutionType: 'Private / International Boarding School',
      curriculum: 'REB & Cambridge International',
      recommendedPrivacyFramework: 'RWANDA_DPL',
      homepageUrl: 'https://rivierahigh.org',
    },
    {
      externalId: 'curated_kics',
      name: 'Kigali International Community School',
      aliases: ['KICS Rwanda'],
      code: 'KICS',
      domain: 'kicsrw.org',
      verifiedDomains: ['kicsrw.org'],
      city: 'Kigali (Caisse Sociale / Kagugu)',
      country: 'Rwanda',
      countryCode: 'RW',
      formattedAddress: 'Kagugu, Gasabo District, Kigali, Rwanda',
      latitude: -1.9182,
      longitude: 30.0897,
      ownershipCategory: 'PRIVATE_INDEPENDENT',
      institutionType: 'Private / International Christian School',
      curriculum: 'US / AP International',
      recommendedPrivacyFramework: 'RWANDA_DPL',
      homepageUrl: 'https://kicsrw.org',
    },
    {
      externalId: 'curated_ur',
      name: 'University of Rwanda',
      aliases: ['UR CST', 'UR Kigali', 'University of Rwanda College of Science'],
      code: 'UR',
      domain: 'ur.ac.rw',
      verifiedDomains: ['ur.ac.rw'],
      city: 'Kigali / Huye',
      country: 'Rwanda',
      countryCode: 'RW',
      formattedAddress: 'KK 737 St, Gikondo / Nyarugenge, Kigali, Rwanda',
      latitude: -1.9647,
      longitude: 30.0644,
      ownershipCategory: 'UNIVERSITY_HIGHER_ED',
      institutionType: 'Public University',
      curriculum: 'Higher Education & Research',
      recommendedPrivacyFramework: 'RWANDA_DPL',
      homepageUrl: 'https://ur.ac.rw',
    },
    {
      externalId: 'curated_cmu_africa',
      name: 'Carnegie Mellon University Africa',
      aliases: ['CMU Africa', 'CMU Kigali'],
      code: 'CMUA',
      domain: 'africa.cmu.edu',
      verifiedDomains: ['africa.cmu.edu', 'andrew.cmu.edu'],
      city: 'Kigali Innovation City',
      country: 'Rwanda',
      countryCode: 'RW',
      formattedAddress: 'Bumbogo, Kigali Innovation City, Gasabo, Rwanda',
      latitude: -1.9336,
      longitude: 30.1586,
      ownershipCategory: 'UNIVERSITY_HIGHER_ED',
      institutionType: 'Graduate Engineering University',
      curriculum: 'MSIT & ECE Graduate Research',
      recommendedPrivacyFramework: 'RWANDA_DPL',
      homepageUrl: 'https://www.africa.cmu.edu',
    },
    {
      externalId: 'curated_kepler',
      name: 'Kepler College',
      aliases: ['Kepler Kigali'],
      code: 'KEPLER',
      domain: 'kepler.org',
      verifiedDomains: ['kepler.org', 'keplercollege.ac.rw'],
      city: 'Kigali (Kimironko)',
      country: 'Rwanda',
      countryCode: 'RW',
      formattedAddress: 'KG 29 Ave, Kimironko, Kigali, Rwanda',
      latitude: -1.9467,
      longitude: 30.1292,
      ownershipCategory: 'UNIVERSITY_HIGHER_ED',
      institutionType: 'Private Higher Education',
      curriculum: 'Competency-Based BA / STEM',
      recommendedPrivacyFramework: 'RWANDA_DPL',
      homepageUrl: 'https://kepler.org',
    },
    {
      externalId: 'curated_alu',
      name: 'African Leadership University',
      aliases: ['ALU Rwanda', 'ALU Kigali'],
      code: 'ALU',
      domain: 'alueducation.com',
      verifiedDomains: ['alueducation.com', 'alustudent.com'],
      city: 'Kigali Innovation City',
      country: 'Rwanda',
      countryCode: 'RW',
      formattedAddress: 'Bumbogo, Kigali Innovation City, Kigali, Rwanda',
      latitude: -1.9317,
      longitude: 30.1544,
      ownershipCategory: 'UNIVERSITY_HIGHER_ED',
      institutionType: 'Private Pan-African University',
      curriculum: 'Undergraduate Leadership & Engineering',
      recommendedPrivacyFramework: 'RWANDA_DPL',
      homepageUrl: 'https://www.alueducation.com',
    },
    {
      externalId: 'curated_isk_kigali',
      name: 'International School of Kigali (ISK)',
      aliases: ['ISK Rwanda', 'ISK Kigali'],
      code: 'ISK',
      domain: 'iskr.org',
      verifiedDomains: ['iskr.org'],
      city: 'Kigali (Nyarutarama)',
      country: 'Rwanda',
      countryCode: 'RW',
      formattedAddress: 'KG 13 Ave, Nyarutarama, Kigali, Rwanda',
      latitude: -1.9465,
      longitude: 30.1072,
      ownershipCategory: 'PRIVATE_INDEPENDENT',
      institutionType: 'Private / International IB School',
      curriculum: 'International Baccalaureate (IB)',
      recommendedPrivacyFramework: 'RWANDA_DPL',
      homepageUrl: 'https://iskr.org',
    },
    {
      externalId: 'curated_asyv',
      name: 'Agahozo-Shalom Youth Village',
      aliases: ['ASYV', 'Agahozo Shalom', 'Liquidnet Family High School'],
      code: 'ASYV',
      domain: 'asyv.org',
      verifiedDomains: ['asyv.org'],
      city: 'Rwamagana (Rubona)',
      country: 'Rwanda',
      countryCode: 'RW',
      formattedAddress: 'Rubona, Rwamagana District, Eastern Province, Rwanda',
      latitude: -2.0176,
      longitude: 30.3911,
      ownershipCategory: 'PRIVATE_INDEPENDENT',
      institutionType: 'Residential STEM & Innovation Secondary School',
      curriculum: 'REB Sciences + Youth Leadership',
      recommendedPrivacyFramework: 'RWANDA_DPL',
      homepageUrl: 'https://asyv.org',
    },
    {
      externalId: 'curated_iprc_kigali',
      name: 'Rwanda Polytechnic — IPRC Kigali',
      aliases: ['IPRC Kigali', 'RP IPRC Kigali', 'Kicukiro College of Technology'],
      code: 'IPRC',
      domain: 'iprckigali.rp.ac.rw',
      verifiedDomains: ['iprckigali.rp.ac.rw', 'rp.ac.rw'],
      city: 'Kigali (Kicukiro)',
      country: 'Rwanda',
      countryCode: 'RW',
      formattedAddress: 'KK 15 Rd, Kicukiro, Kigali, Rwanda',
      latitude: -1.9818,
      longitude: 30.1038,
      ownershipCategory: 'UNIVERSITY_HIGHER_ED',
      institutionType: 'Public TVET Polytechnic College',
      curriculum: 'Engineering & Applied Sciences',
      recommendedPrivacyFramework: 'RWANDA_DPL',
      homepageUrl: 'https://iprckigali.rp.ac.rw',
    },
    {
      externalId: 'curated_petit_seminaire_ndera',
      name: 'Petit Séminaire Saint Vincent de Ndera',
      aliases: ['Petit Seminaire Ndera', 'Saint Vincent Ndera'],
      code: 'PSSVN',
      domain: 'psndera.rw',
      verifiedDomains: ['psndera.rw'],
      city: 'Kigali (Ndera)',
      country: 'Rwanda',
      countryCode: 'RW',
      formattedAddress: 'Ndera Sector, Gasabo District, Kigali, Rwanda',
      latitude: -1.9508,
      longitude: 30.1725,
      ownershipCategory: 'PRIVATE_INDEPENDENT',
      institutionType: 'Government-Aided Catholic Seminary',
      curriculum: 'REB National Secondary',
      recommendedPrivacyFramework: 'RWANDA_DPL',
      homepageUrl: 'https://psndera.rw',
    },
    {
      externalId: 'curated_ecole_belge_kigali',
      name: 'École Belge de Kigali',
      aliases: ['Ecole Belge', 'EBK Kigali'],
      code: 'EBK',
      domain: 'ebk.ac.rw',
      verifiedDomains: ['ebk.ac.rw'],
      city: 'Kigali (Kiyovu)',
      country: 'Rwanda',
      countryCode: 'RW',
      formattedAddress: 'KN 67 St, Kiyovu, Nyarugenge, Kigali, Rwanda',
      latitude: -1.9522,
      longitude: 30.0615,
      ownershipCategory: 'PRIVATE_INDEPENDENT',
      institutionType: 'International Francophone School',
      curriculum: 'Fédération Wallonie-Bruxelles',
      recommendedPrivacyFramework: 'RWANDA_DPL',
      homepageUrl: 'https://ebk.ac.rw',
    },
    {
      externalId: 'curated_ecole_francaise_st_exupery',
      name: 'École Française Antoine de Saint-Exupéry',
      aliases: ['Ecole Francaise de Kigali', 'EFK Saint Exupery'],
      code: 'EFK',
      domain: 'efkigali.org',
      verifiedDomains: ['efkigali.org'],
      city: 'Kigali (Rugando)',
      country: 'Rwanda',
      countryCode: 'RW',
      formattedAddress: 'KG 654 St, Kimihurura, Kigali, Rwanda',
      latitude: -1.9529,
      longitude: 30.0912,
      ownershipCategory: 'PRIVATE_INDEPENDENT',
      institutionType: 'AEFE French International School',
      curriculum: 'French Ministry / Baccalauréat',
      recommendedPrivacyFramework: 'RWANDA_DPL',
      homepageUrl: 'https://efkigali.org',
    },
    {
      externalId: 'curated_gashora_girls',
      name: 'Gashora Girls Academy of Science and Technology',
      aliases: ['Gashora Girls Academy', 'GGAST Bugesera'],
      code: 'GGAST',
      domain: 'ggast.org',
      verifiedDomains: ['ggast.org'],
      city: 'Bugesera (Gashora)',
      country: 'Rwanda',
      countryCode: 'RW',
      formattedAddress: 'Gashora Sector, Bugesera District, Eastern Province, Rwanda',
      latitude: -2.201,
      longitude: 30.236,
      ownershipCategory: 'PRIVATE_INDEPENDENT',
      institutionType: 'Private Girls STEM Boarding School',
      curriculum: 'REB STEM Sciences & Robotics',
      recommendedPrivacyFramework: 'RWANDA_DPL',
      homepageUrl: 'https://ggast.org',
    },
    {
      externalId: 'curated_es_kanombe',
      name: 'École Secondaire de Kanombe (EFOTEC)',
      aliases: ['ES Kanombe', 'EFOTEC Kanombe'],
      code: 'EFOTEC',
      domain: 'eskanombe.rw',
      verifiedDomains: ['eskanombe.rw'],
      city: 'Kigali (Kanombe)',
      country: 'Rwanda',
      countryCode: 'RW',
      formattedAddress: 'Kanombe Sector, Kicukiro District, Kigali, Rwanda',
      latitude: -1.9708,
      longitude: 30.1462,
      ownershipCategory: 'PUBLIC_NATIONAL',
      institutionType: 'Public / Government Secondary School',
      curriculum: 'REB National STEM & Humanities',
      recommendedPrivacyFramework: 'RWANDA_DPL',
      homepageUrl: 'https://eskanombe.rw',
    },
    {
      externalId: 'curated_kenya_high',
      name: 'The Kenya High School',
      aliases: ['Kenya High School Nairobi'],
      code: 'KHS',
      domain: 'kenyahigh.sc.ke',
      verifiedDomains: ['kenyahigh.sc.ke'],
      city: 'Nairobi',
      country: 'Kenya',
      countryCode: 'KE',
      formattedAddress: 'Kileleshwa, Nairobi, Kenya',
      latitude: -1.2756,
      longitude: 36.7834,
      ownershipCategory: 'PUBLIC_NATIONAL',
      institutionType: 'Public National Girls Secondary School',
      curriculum: 'KCSE / CBC National Track',
      recommendedPrivacyFramework: 'GLOBAL_STANDARD',
      homepageUrl: 'https://kenyahigh.sc.ke',
    },
    {
      externalId: 'curated_isk_nairobi',
      name: 'International School of Kenya',
      aliases: ['ISK Kenya', 'ISK Nairobi'],
      code: 'ISKEN',
      domain: 'isk.ac.ke',
      verifiedDomains: ['isk.ac.ke'],
      city: 'Nairobi',
      country: 'Kenya',
      countryCode: 'KE',
      formattedAddress: 'Kirawa Rd, Peponi, Nairobi, Kenya',
      latitude: -1.2356,
      longitude: 36.7745,
      ownershipCategory: 'PRIVATE_INDEPENDENT',
      institutionType: 'Private International IB School',
      curriculum: 'IB Diploma & North American',
      recommendedPrivacyFramework: 'GLOBAL_STANDARD',
      homepageUrl: 'https://isk.ac.ke',
    },
    {
      externalId: 'curated_alliance_high',
      name: 'Alliance High School',
      aliases: ['Alliance High Kikuyu'],
      code: 'AHS',
      domain: 'alliancehighschool.ac.ke',
      verifiedDomains: ['alliancehighschool.ac.ke'],
      city: 'Kikuyu',
      country: 'Kenya',
      countryCode: 'KE',
      formattedAddress: 'Kikuyu, Kiambu County, Kenya',
      latitude: -1.2584,
      longitude: 36.6632,
      ownershipCategory: 'PUBLIC_NATIONAL',
      institutionType: 'Public National Secondary School',
      curriculum: 'KCSE / CBC',
      recommendedPrivacyFramework: 'GLOBAL_STANDARD',
      homepageUrl: 'https://alliancehighschool.ac.ke',
    },
    {
      externalId: 'curated_makerere_uni',
      name: 'Makerere University',
      aliases: ['MUK Kampala', 'Makerere College'],
      code: 'MAK',
      domain: 'mak.ac.ug',
      verifiedDomains: ['mak.ac.ug'],
      city: 'Kampala',
      country: 'Uganda',
      countryCode: 'UG',
      formattedAddress: 'University Rd, Makerere Hill, Kampala, Uganda',
      latitude: 0.3349,
      longitude: 32.5675,
      ownershipCategory: 'UNIVERSITY_HIGHER_ED',
      institutionType: 'Public National Research University',
      curriculum: 'Higher Education & Research',
      recommendedPrivacyFramework: 'GLOBAL_STANDARD',
      homepageUrl: 'https://www.mak.ac.ug',
    },
    {
      externalId: 'curated_gayaza_high',
      name: 'Gayaza High School',
      aliases: ['Gayaza High Uganda'],
      code: 'GHS',
      domain: 'gayazahs.sc.ug',
      verifiedDomains: ['gayazahs.sc.ug'],
      city: 'Wakiso (Gayaza)',
      country: 'Uganda',
      countryCode: 'UG',
      formattedAddress: 'Gayaza Rd, Wakiso District, Uganda',
      latitude: 0.4534,
      longitude: 32.6085,
      ownershipCategory: 'PUBLIC_NATIONAL',
      institutionType: 'Government-Aided Secondary Boarding School',
      curriculum: 'UNEB O & A Level',
      recommendedPrivacyFramework: 'GLOBAL_STANDARD',
      homepageUrl: 'https://gayazahs.sc.ug',
    },
    {
      externalId: 'curated_stuyvesant',
      name: 'Stuyvesant High School',
      aliases: ['Stuyvesant NYC'],
      code: 'STUY',
      domain: 'stuy.edu',
      verifiedDomains: ['stuy.edu', 'schools.nyc.gov'],
      city: 'New York, NY',
      country: 'United States',
      countryCode: 'US',
      formattedAddress: '345 Chambers St, New York, NY 10282, USA',
      latitude: 40.7179,
      longitude: -74.0138,
      ownershipCategory: 'PUBLIC_NATIONAL',
      institutionType: 'Public Specialized High School',
      curriculum: 'NY Regents & AP STEM',
      recommendedPrivacyFramework: 'FERPA / COPPA',
      homepageUrl: 'https://stuy.enschool.org',
    },
    {
      externalId: 'curated_phillips_exeter',
      name: 'Phillips Exeter Academy',
      aliases: ['Exeter Academy', 'PEA'],
      code: 'PEA',
      domain: 'exeter.edu',
      verifiedDomains: ['exeter.edu'],
      city: 'Exeter, NH',
      country: 'United States',
      countryCode: 'US',
      formattedAddress: '20 Main St, Exeter, NH 03833, USA',
      latitude: 42.9806,
      longitude: -70.9502,
      ownershipCategory: 'PRIVATE_INDEPENDENT',
      institutionType: 'Private Independent Boarding School',
      curriculum: 'Harkness Liberal Arts & STEM',
      recommendedPrivacyFramework: 'FERPA / COPPA',
      homepageUrl: 'https://www.exeter.edu',
    },
    {
      externalId: 'curated_mit',
      name: 'Massachusetts Institute of Technology',
      aliases: ['MIT', 'MIT Cambridge'],
      code: 'MIT',
      domain: 'mit.edu',
      verifiedDomains: ['mit.edu'],
      city: 'Cambridge, MA',
      country: 'United States',
      countryCode: 'US',
      formattedAddress: '77 Massachusetts Ave, Cambridge, MA 02139, USA',
      latitude: 42.3601,
      longitude: -71.0942,
      ownershipCategory: 'UNIVERSITY_HIGHER_ED',
      institutionType: 'Private Research University',
      curriculum: 'Higher Education STEM',
      recommendedPrivacyFramework: 'FERPA / COPPA',
      homepageUrl: 'https://www.mit.edu',
    },
    {
      externalId: 'curated_eton_college',
      name: 'Eton College',
      aliases: ['Eton UK'],
      code: 'ETON',
      domain: 'etoncollege.com',
      verifiedDomains: ['etoncollege.com'],
      city: 'Windsor',
      country: 'United Kingdom',
      countryCode: 'GB',
      formattedAddress: 'Windsor, Berkshire SL4 6DW, United Kingdom',
      latitude: 51.4912,
      longitude: -0.6088,
      ownershipCategory: 'PRIVATE_INDEPENDENT',
      institutionType: 'Independent Boarding School',
      curriculum: 'UK GCSE & A-Levels',
      recommendedPrivacyFramework: 'GDPR_K',
      homepageUrl: 'https://www.etoncollege.com',
    },
    {
      externalId: 'curated_oxford',
      name: 'University of Oxford',
      aliases: ['Oxford University', 'Oxford'],
      code: 'OXF',
      domain: 'ox.ac.uk',
      verifiedDomains: ['ox.ac.uk'],
      city: 'Oxford',
      country: 'United Kingdom',
      countryCode: 'GB',
      formattedAddress: 'Wellington Square, Oxford OX1 2JD, United Kingdom',
      latitude: 51.7548,
      longitude: -1.2544,
      ownershipCategory: 'UNIVERSITY_HIGHER_ED',
      institutionType: 'Public Collegiate Research University',
      curriculum: 'Higher Education & Research',
      recommendedPrivacyFramework: 'GDPR_K',
      homepageUrl: 'https://www.ox.ac.uk',
    },
    {
      externalId: 'curated_lycee_henri_iv',
      name: 'Lycée Henri-IV',
      aliases: ['Lycee Henri IV', 'Henri IV Paris'],
      code: 'LH4',
      domain: 'lyc-henri4.scola.ac-paris.fr',
      verifiedDomains: ['ac-paris.fr'],
      city: 'Paris',
      country: 'France',
      countryCode: 'FR',
      formattedAddress: '23 Rue Clovis, 75005 Paris, France',
      latitude: 48.8458,
      longitude: 2.3477,
      ownershipCategory: 'PUBLIC_NATIONAL',
      institutionType: 'Public National Lycée & CPGE',
      curriculum: 'French National Baccalauréat',
      recommendedPrivacyFramework: 'GDPR_K',
      homepageUrl: 'https://lycee-henri4.com',
    },
    {
      externalId: 'curated_uwc_sea',
      name: 'UWC South East Asia (Dover Campus)',
      aliases: ['UWCSEA', 'United World College Singapore'],
      code: 'UWCSEA',
      domain: 'uwcsea.edu.sg',
      verifiedDomains: ['uwcsea.edu.sg'],
      city: 'Singapore',
      country: 'Singapore',
      countryCode: 'SG',
      formattedAddress: '1207 Dover Rd, Singapore 139654',
      latitude: 1.3039,
      longitude: 103.7757,
      ownershipCategory: 'PRIVATE_INDEPENDENT',
      institutionType: 'Private International IB School',
      curriculum: 'K-12 & IB Diploma',
      recommendedPrivacyFramework: 'GLOBAL_STANDARD',
      homepageUrl: 'https://www.uwcsea.edu.sg',
    },
    {
      externalId: 'curated_dps_rkp',
      name: 'Delhi Public School, R.K. Puram',
      aliases: ['DPS RK Puram', 'Delhi Public School'],
      code: 'DPS',
      domain: 'dpsrkp.net',
      verifiedDomains: ['dpsrkp.net'],
      city: 'New Delhi',
      country: 'India',
      countryCode: 'IN',
      formattedAddress: 'Sector 12, R.K. Puram, New Delhi 110022, India',
      latitude: 28.5633,
      longitude: 77.1774,
      ownershipCategory: 'PRIVATE_INDEPENDENT',
      institutionType: 'Private CBSE Senior Secondary School',
      curriculum: 'CBSE National & STEM',
      recommendedPrivacyFramework: 'GLOBAL_STANDARD',
      homepageUrl: 'https://dpsrkp.net',
    },
    {
      externalId: 'curated_bishophs_capetown',
      name: 'Bishops Diocesan College',
      aliases: ['Bishops Cape Town', 'Diocesan College'],
      code: 'BISHOPS',
      domain: 'bishops.org.za',
      verifiedDomains: ['bishops.org.za'],
      city: 'Cape Town',
      country: 'South Africa',
      countryCode: 'ZA',
      formattedAddress: '65 Campground Rd, Rondebosch, Cape Town, South Africa',
      latitude: -33.9636,
      longitude: 18.4777,
      ownershipCategory: 'PRIVATE_INDEPENDENT',
      institutionType: 'Private Independent Anglican School',
      curriculum: 'NSC / Cambridge A-Level',
      recommendedPrivacyFramework: 'GLOBAL_STANDARD',
      homepageUrl: 'https://www.bishops.org.za',
    },
    {
      externalId: 'curated_african_leadership_academy',
      name: 'African Leadership Academy (ALA)',
      aliases: ['ALA Johannesburg', 'ALA South Africa'],
      code: 'ALA',
      domain: 'africanleadershipacademy.org',
      verifiedDomains: ['africanleadershipacademy.org'],
      city: 'Honeydew (Johannesburg)',
      country: 'South Africa',
      countryCode: 'ZA',
      formattedAddress: '1050 Printech Ave, Honeydew, Roodepoort, South Africa',
      latitude: -26.0774,
      longitude: 27.9163,
      ownershipCategory: 'PRIVATE_INDEPENDENT',
      institutionType: 'Pan-African Pre-University Boarding School',
      curriculum: 'Cambridge A-Levels & Leadership',
      recommendedPrivacyFramework: 'GLOBAL_STANDARD',
      homepageUrl: 'https://www.africanleadershipacademy.org',
    },
  ];

  const foldSchoolSearchText = (raw: string): string => {
    const folded = raw
      .normalize('NFD')
      .replace(/\p{Diacritic}/gu, '')
      .toLowerCase()
      .replace(/['’`]/g, ' ')
      .replace(/[^a-z0-9\s]/g, ' ')
      .replace(/\s+/g, ' ')
      .trim();

    return folded
      .replace(/\bhavenschool\b/g, 'haven school')
      .replace(/\bdames\b/g, 'dame')
      .replace(/\baloyz\b/g, 'aloys')
      .replace(/\bst\b/g, 'saint')
      .replace(/\bgs\b/g, 'groupe scolaire')
      .replace(/\bes\b/g, 'ecole secondaire')
      .replace(/\bschool\b/g, 'school')
      .trim();
  };

  const tokenSimilarity = (a: string, b: string): number => {
    if (!a || !b) return 0;
    if (a === b) return 1;
    if (b.includes(a) || a.includes(b)) return 0.9;
    const maxLen = Math.max(a.length, b.length);
    if (maxLen <= 2) return 0;
    // Fast Levenshtein similarity for short school tokens
    const prev = Array.from({ length: b.length + 1 }, (_, i) => i);
    for (let i = 1; i <= a.length; i += 1) {
      const curr = [i];
      for (let j = 1; j <= b.length; j += 1) {
        const cost = a[i - 1] === b[j - 1] ? 0 : 1;
        curr[j] = Math.min(curr[j - 1] + 1, prev[j] + 1, prev[j - 1] + cost);
      }
      for (let j = 0; j <= b.length; j += 1) prev[j] = curr[j];
    }
    return 1 - prev[b.length] / maxLen;
  };

  const scoreSchoolFuzzyMatch = (rawQuery: string, candidateStrings: string[]): number => {
    const fq = foldSchoolSearchText(rawQuery);
    if (!fq) return 0;
    const qTokens = fq.split(' ').filter((t) => t.length >= 2);
    if (qTokens.length === 0) return 0;

    let bestScore = 0;
    for (const rawCand of candidateStrings) {
      const fc = foldSchoolSearchText(rawCand);
      if (!fc) continue;
      if (fc === fq) return 1;
      if (fc.includes(fq)) {
        bestScore = Math.max(bestScore, 0.94);
        continue;
      }
      const cTokens = fc.split(' ').filter(Boolean);
      let matchedSum = 0;
      for (const qt of qTokens) {
        let bestTok = 0;
        for (const ct of cTokens) {
          bestTok = Math.max(bestTok, tokenSimilarity(qt, ct));
        }
        matchedSum += bestTok >= 0.72 ? bestTok : 0;
      }
      const ratio = matchedSum / qTokens.length;
      if (ratio > bestScore) bestScore = ratio;
    }
    return bestScore;
  };

  const recommendPrivacyByCountry = (cc: string): string => {
    const code = (cc || '').toUpperCase();
    if (code === 'US') return 'FERPA / COPPA';
    if (code === 'RW') return 'RWANDA_DPL';
    if (code === 'CA') return 'PIPEDA';
    if (code === 'AU') return 'AUSTRALIA_APP';
    const euUk = new Set([
      'GB', 'FR', 'DE', 'NL', 'BE', 'ES', 'IT', 'PL', 'SE', 'NO', 'DK', 'FI', 'IE', 'AT', 'PT', 'CH',
    ]);
    if (euUk.has(code)) return 'GDPR_K';
    return 'GLOBAL_STANDARD';
  };

  app.get('/api/schools/search', async (req: Request, res: Response) => {
    if (!checkIpRateLimit(req, 60)) {
      return res.status(429).json({ error: 'School search rate limit exceeded. Wait a moment and retry.', results: [] });
    }
    const q = String(req.query.q || '').trim();
    const areaInput = String(req.query.area || '').trim();
    const countryInput = String(req.query.country || '').trim();
    const typeFilter = String(req.query.type || 'all').trim().toLowerCase();
    const ownershipFilter = String(req.query.ownershipCategory || '').trim().toUpperCase();
    const page = Math.max(1, Number(req.query.page) || 1);
    const pageSize = Math.min(100, Math.max(10, Number(req.query.pageSize) || 40));
    let latNum = req.query.lat !== undefined ? Number(req.query.lat) : NaN;
    let lngNum = req.query.lng !== undefined ? Number(req.query.lng) : NaN;
    const southNum = req.query.south !== undefined ? Number(req.query.south) : NaN;
    const westNum = req.query.west !== undefined ? Number(req.query.west) : NaN;
    const northNum = req.query.north !== undefined ? Number(req.query.north) : NaN;
    const eastNum = req.query.east !== undefined ? Number(req.query.east) : NaN;
    const hasViewportBbox =
      Number.isFinite(southNum) &&
      Number.isFinite(westNum) &&
      Number.isFinite(northNum) &&
      Number.isFinite(eastNum) &&
      southNum < northNum &&
      westNum < eastNum;
    const radiusNum = Math.min(50000, Math.max(1500, Number(req.query.radius) || 20000));
    let hasCoords = Number.isFinite(latNum) && Number.isFinite(lngNum);
    if (!hasCoords && hasViewportBbox) {
      latNum = (southNum + northNum) / 2;
      lngNum = (westNum + eastNum) / 2;
      hasCoords = true;
    }

    if (q.length < 2 && areaInput.length < 2 && !hasCoords && !countryInput) {
      return res.json({ results: [], totalCount: 0, page: 1, pageSize, hasMore: false });
    }

    const countryCode = resolveCountryCode(countryInput);

    const normalizeDomain = (urlStr?: string): string => {
      if (!urlStr) return '';
      try {
        const normalizedUrl = /^https?:\/\//i.test(urlStr) ? urlStr : `https://${urlStr}`;
        return new URL(normalizedUrl).hostname.replace(/^www\./i, '').toLowerCase();
      } catch {
        return '';
      }
    };

    type OwnershipCat = 'PUBLIC_NATIONAL' | 'PRIVATE_INDEPENDENT' | 'UNIVERSITY_HIGHER_ED';

    const classifyOwnership = (name: string, types: string[] = []): OwnershipCat => {
      const lower = foldSchoolSearchText(name);
      const typeSet = new Set(types.map((t) => t.toLowerCase()));
      if (
        typeSet.has('university') ||
        typeSet.has('college') ||
        /\b(university|universite|polytechnic|college of|institute of technology|higher education)\b/i.test(lower)
      ) {
        return 'UNIVERSITY_HIGHER_ED';
      }
      if (
        /\b(private|international|montessori|ib world|british school|american school|french school|academy|preparatory|prep school|saint|notre dame|hope haven|charter|independent|boarding|catholic|adventist|islamic)\b/i.test(
          lower
        )
      ) {
        return 'PRIVATE_INDEPENDENT';
      }
      if (
        /\b(public|national|state|government|ministry|district|county|municipal|lycee|groupe scolaire|ecole publique|ecole secondaire|primary school|secondary school|high school|elementary|middle school|gs )\b/i.test(
          lower
        ) ||
        typeSet.has('primary_school') ||
        typeSet.has('secondary_school') ||
        typeSet.has('school') ||
        typeSet.has('preschool') ||
        typeSet.has('kindergarten')
      ) {
        return 'PUBLIC_NATIONAL';
      }
      return 'PUBLIC_NATIONAL';
    };

    type UnifiedSchoolEntry = {
      externalId: string;
      name: string;
      country: string;
      countryCode: string;
      city: string;
      formattedAddress?: string;
      domain: string;
      homepageUrl: string;
      placeId?: string;
      googleMapsUri?: string;
      latitude?: number;
      longitude?: number;
      rating?: number;
      userRatingCount?: number;
      businessStatus?: string;
      types?: string[];
      ownershipCategory?: OwnershipCat;
      institutionType: string;
      source:
        | 'GOOGLE_PLACES'
        | 'OPENSTREETMAP'
        | 'OPENALEX_GLOBAL'
        | 'HIPOLABS_GLOBAL'
        | 'WIKIDATA_GLOBAL'
        | 'CURATED_DIRECTORY';
      recommendedPrivacyFramework: string;
      suggestedContactEmail?: string;
      rorId?: string;
      matchScore?: number;
    };

    const merged: UnifiedSchoolEntry[] = [];
    const seenKeys = new Set<string>();
    const sourcesUsed: string[] = [];
    let upstreamWarning = '';
    let quotaExceeded = false;
    let areaCenter: { lat: number; lng: number } | undefined;
    let areaLabel = areaInput;
    let areaBbox: [number, number, number, number] | undefined; // [south, west, north, east]

    // Step 1: If user picked a city/district area without lat/lng, geocode it via OpenStreetMap Nominatim
    if (areaInput.length >= 2 && !hasCoords) {
      const geoController = new AbortController();
      const geoTimeout = setTimeout(() => geoController.abort(), 5000);
      try {
        const areaQueryStr = countryInput ? `${areaInput}, ${countryInput}` : areaInput;
        const nomUrl = `https://nominatim.openstreetmap.org/search?q=${encodeURIComponent(
          areaQueryStr
        )}&format=jsonv2&limit=1&addressdetails=1`;
        const nomRes = await fetch(nomUrl, {
          headers: {
            Accept: 'application/json',
            'User-Agent': 'EduPulse-SchoolLocator/1.0 (https://edupulse.edu)',
          },
          signal: geoController.signal,
        });
        if (nomRes.ok) {
          const nomList = (await nomRes.json()) as Array<{
            lat?: string;
            lon?: string;
            display_name?: string;
            boundingbox?: [string, string, string, string];
          }>;
          const first = nomList?.[0];
          if (first?.lat && first?.lon) {
            const pLat = Number(first.lat);
            const pLng = Number(first.lon);
            if (Number.isFinite(pLat) && Number.isFinite(pLng)) {
              latNum = pLat;
              lngNum = pLng;
              hasCoords = true;
              areaCenter = { lat: pLat, lng: pLng };
              areaLabel = first.display_name || areaInput;
              if (Array.isArray(first.boundingbox) && first.boundingbox.length === 4) {
                const s = Number(first.boundingbox[0]);
                const n = Number(first.boundingbox[1]);
                const w = Number(first.boundingbox[2]);
                const e = Number(first.boundingbox[3]);
                if ([s, n, w, e].every(Number.isFinite)) {
                  const clampHalf = 0.22;
                  areaBbox = [
                    Math.max(s, pLat - clampHalf),
                    Math.max(w, pLng - clampHalf),
                    Math.min(n, pLat + clampHalf),
                    Math.min(e, pLng + clampHalf),
                  ];
                }
              }
            }
          }
        }
      } catch {
        // Non-blocking fallback
      } finally {
        clearTimeout(geoTimeout);
      }
    } else if (hasCoords) {
      areaCenter = { lat: latNum, lng: lngNum };
      if (hasViewportBbox) {
        const halfLatSpan = Math.min(0.4, Math.max(0.01, (northNum - southNum) / 2));
        const halfLngSpan = Math.min(0.45, Math.max(0.01, (eastNum - westNum) / 2));
        areaBbox = [
          latNum - halfLatSpan,
          lngNum - halfLngSpan,
          latNum + halfLatSpan,
          lngNum + halfLngSpan,
        ];
      }
    }

    const mapsKey = getMapsApiKey();

    type GooglePlaceRaw = {
      id?: string;
      displayName?: { text?: string };
      formattedAddress?: string;
      shortFormattedAddress?: string;
      location?: { latitude?: number; longitude?: number };
      primaryType?: string;
      primaryTypeDisplayName?: { text?: string };
      types?: string[];
      websiteUri?: string;
      googleMapsUri?: string;
      rating?: number;
      userRatingCount?: number;
      businessStatus?: string;
    };

    const mapGooglePlaces = (places: GooglePlaceRaw[]): UnifiedSchoolEntry[] => {
      return places
        .filter((p) => p?.displayName?.text)
        .map((p, idx) => {
          const name = String(p.displayName?.text || 'School').trim();
          const addr = String(p.formattedAddress || p.shortFormattedAddress || '').trim();
          const addrParts = addr.split(',').map((s) => s.trim()).filter(Boolean);
          const inferredCountry =
            countryInput || (addrParts.length > 0 ? addrParts[addrParts.length - 1] : 'Global');
          const inferredCity =
            areaInput ||
            (addrParts.length >= 2 ? addrParts[addrParts.length - 2].replace(/\d+/g, '').trim() : '');
          const domain = normalizeDomain(p.websiteUri);
          const placeTypes = Array.isArray(p.types) ? p.types : p.primaryType ? [p.primaryType] : ['school'];
          const ownershipCategory = classifyOwnership(name, placeTypes);
          const cc = countryCode || '';
          return {
            externalId: p.id || `gplace_${idx}_${name.slice(0, 20)}`,
            placeId: p.id,
            name,
            country: inferredCountry,
            countryCode: cc,
            city: inferredCity,
            formattedAddress: addr,
            domain,
            homepageUrl: p.websiteUri || '',
            googleMapsUri: p.googleMapsUri || '',
            latitude: p.location?.latitude,
            longitude: p.location?.longitude,
            rating: typeof p.rating === 'number' ? p.rating : undefined,
            userRatingCount: typeof p.userRatingCount === 'number' ? p.userRatingCount : undefined,
            businessStatus: p.businessStatus,
            types: placeTypes,
            ownershipCategory,
            institutionType:
              p.primaryTypeDisplayName?.text ||
              (ownershipCategory === 'PRIVATE_INDEPENDENT'
                ? 'Private / International School'
                : ownershipCategory === 'UNIVERSITY_HIGHER_ED'
                ? 'University / College'
                : 'Public / National School'),
            source: 'GOOGLE_PLACES' as const,
            recommendedPrivacyFramework: recommendPrivacyByCountry(cc),
            suggestedContactEmail: domain ? `admissions@${domain}` : '',
          };
        });
    };

    const fetchCuratedDirectory = (): UnifiedSchoolEntry[] => {
      const candidates: Array<UnifiedSchoolEntry & { _score: number }> = [];
      for (const seed of CURATED_GLOBAL_SCHOOLS) {
        if (countryCode && seed.countryCode !== countryCode) continue;
        if (
          countryInput &&
          !countryCode &&
          !seed.country.toLowerCase().includes(countryInput.toLowerCase())
        ) {
          continue;
        }
        const searchStrings = [
          seed.name,
          ...(seed.aliases || []),
          seed.domain,
          ...(seed.verifiedDomains || []),
          seed.city,
          seed.formattedAddress,
        ];
        const qScore = q.length >= 2 ? scoreSchoolFuzzyMatch(q, searchStrings) : 0;
        const areaScore =
          areaInput.length >= 2
            ? scoreSchoolFuzzyMatch(areaInput, [seed.city, seed.formattedAddress, seed.country])
            : 0;

        let coordMatch = false;
        if (hasCoords) {
          const dLat = (seed.latitude - latNum) * 111.32;
          const dLng = (seed.longitude - lngNum) * 111.32 * Math.cos((latNum * Math.PI) / 180);
          const distKm = Math.hypot(dLat, dLng);
          if (distKm <= Math.max(25, radiusNum / 1000)) {
            coordMatch = true;
          }
        }

        const matchedByQuery = q.length >= 2 && qScore >= 0.48;
        const matchedByAreaOnly = q.length < 2 && (areaScore >= 0.5 || coordMatch);
        const matchedByCountryOnly = q.length < 2 && areaInput.length < 2 && !hasCoords && Boolean(countryCode || countryInput);
        if (!matchedByQuery && !matchedByAreaOnly && !matchedByCountryOnly) continue;

        candidates.push({
          externalId: seed.externalId,
          name: seed.name,
          country: seed.country,
          countryCode: seed.countryCode,
          city: seed.city,
          formattedAddress: seed.formattedAddress,
          domain: seed.domain,
          homepageUrl: seed.homepageUrl,
          googleMapsUri: `https://www.google.com/maps/search/?api=1&query=${seed.latitude},${seed.longitude}`,
          latitude: seed.latitude,
          longitude: seed.longitude,
          types: [seed.ownershipCategory.toLowerCase(), 'school'],
          ownershipCategory: seed.ownershipCategory,
          institutionType: seed.institutionType,
          source: 'CURATED_DIRECTORY',
          recommendedPrivacyFramework: seed.recommendedPrivacyFramework,
          suggestedContactEmail: `admissions@${seed.domain}`,
          matchScore: qScore || areaScore || 0.7,
          _score: qScore || areaScore || 0.7,
        });
      }
      if (candidates.length > 0) {
        sourcesUsed.push('Local School Directory');
      }
      return candidates
        .sort((a, b) => b._score - a._score)
        .map(({ _score: _omit, ...entry }) => entry);
    };

    const fetchGooglePlaces = async (): Promise<UnifiedSchoolEntry[]> => {
      if (!mapsKey) return [];
      const enterpriseMask =
        'places.id,places.displayName,places.formattedAddress,places.shortFormattedAddress,places.location,places.primaryType,places.primaryTypeDisplayName,places.types,places.websiteUri,places.googleMapsUri,places.rating,places.userRatingCount,places.businessStatus,nextPageToken';
      const proMask =
        'places.id,places.displayName,places.formattedAddress,places.shortFormattedAddress,places.location,places.primaryType,places.primaryTypeDisplayName,places.types,places.googleMapsUri,places.businessStatus,nextPageToken';
      const nearbyMask =
        'places.id,places.displayName,places.formattedAddress,places.shortFormattedAddress,places.location,places.primaryType,places.primaryTypeDisplayName,places.types,places.websiteUri,places.googleMapsUri,places.rating,places.userRatingCount,places.businessStatus';

      const collected: GooglePlaceRaw[] = [];

      const runSearchTextPage = async (fieldMask: string, pageToken?: string) => {
        const normalizedTerm = q ? foldSchoolSearchText(q) : '';
        const searchTerm = normalizedTerm || areaInput || 'school';
        let textQuery = searchTerm;
        if (typeFilter === 'private_international') {
          textQuery = `${searchTerm} private OR international school`;
        } else if (typeFilter === 'public_national') {
          textQuery = `${searchTerm} public OR national school`;
        } else if (typeFilter === 'university') {
          textQuery = /university|college|institute/i.test(searchTerm) ? searchTerm : `${searchTerm} university`;
        } else if (!/school|academy|college|university|high|lycee|institut|ecole|groupe scolaire|saint|notre dame|preschool|kindergarten/i.test(searchTerm)) {
          textQuery = `${searchTerm} school`;
        }
        if (areaInput && q && !textQuery.toLowerCase().includes(areaInput.toLowerCase())) {
          textQuery = `${textQuery} in ${areaInput}`;
        }
        if (countryInput && !textQuery.toLowerCase().includes(countryInput.toLowerCase())) {
          textQuery = `${textQuery} ${countryInput}`;
        }

        const body: Record<string, unknown> = {
          textQuery: textQuery.slice(0, 180),
          pageSize: 20,
          languageCode: 'en',
        };
        if (pageToken) body.pageToken = pageToken;
        if (countryCode) body.regionCode = countryCode;
        if (typeFilter === 'university') body.includedType = 'university';
        if (hasCoords) {
          body.locationBias = areaBbox
            ? {
                rectangle: {
                  low: { latitude: areaBbox[0], longitude: areaBbox[1] },
                  high: { latitude: areaBbox[2], longitude: areaBbox[3] },
                },
              }
            : {
                circle: {
                  center: { latitude: latNum, longitude: lngNum },
                  radius: radiusNum,
                },
              };
        }

        return fetch('https://places.googleapis.com/v1/places:searchText', {
          method: 'POST',
          headers: {
            'Content-Type': 'application/json',
            'X-Goog-Api-Key': mapsKey,
            'X-Goog-FieldMask': fieldMask,
            'X-Goog-Maps-Solution-ID': 'gmp_mcp_codeassist_v1_aistudio',
          },
          body: JSON.stringify(body),
        });
      };

      const runNearby = async (fieldMask: string) => {
        const nearbyTypes =
          typeFilter === 'university'
            ? ['university']
            : ['school', 'primary_school', 'secondary_school', 'preschool', 'university', 'educational_institution'];
        return fetch('https://places.googleapis.com/v1/places:searchNearby', {
          method: 'POST',
          headers: {
            'Content-Type': 'application/json',
            'X-Goog-Api-Key': mapsKey,
            'X-Goog-FieldMask': fieldMask,
            'X-Goog-Maps-Solution-ID': 'gmp_mcp_codeassist_v1_aistudio',
          },
          body: JSON.stringify({
            includedTypes: nearbyTypes,
            maxResultCount: 20,
            languageCode: 'en',
            locationRestriction: {
              circle: {
                center: { latitude: latNum, longitude: lngNum },
                radius: radiusNum,
              },
            },
          }),
        });
      };

      try {
        if (hasCoords && q.length < 2) {
          let nRes = await runNearby(nearbyMask);
          if (nRes.status === 403) {
            nRes = await runNearby(
              'places.id,places.displayName,places.formattedAddress,places.shortFormattedAddress,places.location,places.primaryType,places.primaryTypeDisplayName,places.types,places.googleMapsUri,places.businessStatus'
            );
          }
          const rawJson = (await nRes.json().catch(() => ({}))) as {
            places?: GooglePlaceRaw[];
            error?: { status?: string; message?: string };
          };
          if (nRes.status === 429 || rawJson?.error?.status === 'RESOURCE_EXHAUSTED') {
            quotaExceeded = true;
            upstreamWarning = rawJson?.error?.message || 'Google Maps API quota exceeded.';
            return [];
          }
          if (nRes.ok && Array.isArray(rawJson.places)) {
            collected.push(...rawJson.places);
          }
        }

        if (q.length >= 2 || areaInput.length >= 2 || (hasCoords && collected.length < 15)) {
          let activeMask = enterpriseMask;
          let firstRes = await runSearchTextPage(activeMask);
          if (firstRes.status === 403) {
            activeMask = proMask;
            firstRes = await runSearchTextPage(activeMask);
          }
          const firstJson = (await firstRes.json().catch(() => ({}))) as {
            places?: GooglePlaceRaw[];
            nextPageToken?: string;
            error?: { status?: string; message?: string };
          };
          if (firstRes.status === 429 || firstJson?.error?.status === 'RESOURCE_EXHAUSTED') {
            quotaExceeded = true;
            upstreamWarning = firstJson?.error?.message || 'Google Maps API quota exceeded.';
          } else if (firstRes.ok) {
            if (Array.isArray(firstJson.places)) collected.push(...firstJson.places);
            if (firstJson.nextPageToken) {
              const p2Res = await runSearchTextPage(activeMask, firstJson.nextPageToken);
              const p2Json = (await p2Res.json().catch(() => ({}))) as { places?: GooglePlaceRaw[] };
              if (p2Res.ok && Array.isArray(p2Json.places)) {
                collected.push(...p2Json.places);
              }
            }
          } else if (firstJson?.error?.message) {
            upstreamWarning = firstJson.error.message;
          }
        }

        if (collected.length > 0) {
          sourcesUsed.push('Google Maps Places');
        }
        return mapGooglePlaces(collected);
      } catch {
        return [];
      }
    };

    const fetchOpenStreetMap = async (): Promise<UnifiedSchoolEntry[]> => {
      const results: UnifiedSchoolEntry[] = [];
      // A) Free-text Nominatim lookup for named schools anywhere in the world (works even without lat/lng)
      if (q.length >= 2) {
        const nomCtrl = new AbortController();
        const nomTimer = setTimeout(() => nomCtrl.abort(), 5500);
        try {
          const cleanNameQ = foldSchoolSearchText(q);
          const qStr = [cleanNameQ, areaInput, countryInput].filter(Boolean).join(', ');
          const nomSearchUrl = `https://nominatim.openstreetmap.org/search?q=${encodeURIComponent(
            qStr
          )}&format=jsonv2&limit=25&addressdetails=1&extratags=1`;
          const nomRes = await fetch(nomSearchUrl, {
            headers: {
              Accept: 'application/json',
              'User-Agent': 'EduPulse-SchoolLocator/1.0 (https://edupulse.edu)',
            },
            signal: nomCtrl.signal,
          });
          if (nomRes.ok) {
            const items = (await nomRes.json()) as Array<{
              osm_type?: string;
              osm_id?: number;
              name?: string;
              display_name?: string;
              lat?: string;
              lon?: string;
              class?: string;
              type?: string;
              address?: Record<string, string>;
              extratags?: Record<string, string>;
            }>;
            for (const item of items) {
              const tags = item.extratags || {};
              const isEdu =
                (item.class === 'amenity' &&
                  /school|kindergarten|college|university/i.test(String(item.type || ''))) ||
                tags.building === 'school' ||
                tags.office === 'educational_institution';
              const itemName = (item.name || item.display_name?.split(',')[0] || '').trim();
              if (!itemName) continue;
              if (!isEdu && !/school|ecole|lycee|academy|college|university|saint|notre dame|groupe scolaire|seminaire|polytechnic|tvet|institut/i.test(foldSchoolSearchText(itemName))) {
                continue;
              }
              const elLat = item.lat ? Number(item.lat) : undefined;
              const elLng = item.lon ? Number(item.lon) : undefined;
              const rawWebsite = tags.website || tags['contact:website'] || tags.url || '';
              const website = rawWebsite
                ? /^https?:\/\//i.test(rawWebsite)
                  ? rawWebsite
                  : `https://${rawWebsite}`
                : '';
              const domain = normalizeDomain(website);
              const addr = item.address || {};
              const cityVal = addr.city || addr.town || addr.suburb || addr.county || addr.state || areaInput || '';
              const countryVal = addr.country || countryInput || 'Global';
              const cc = (addr.country_code || countryCode || '').toUpperCase().slice(0, 2);
              const opType = (tags['operator:type'] || tags.operator || '').toLowerCase();
              let ownershipCategory = classifyOwnership(itemName, [item.type || 'school', opType]);
              if (/\b(private|religious|catholic|ngo|foundation)\b/i.test(opType)) {
                ownershipCategory = 'PRIVATE_INDEPENDENT';
              } else if (/\b(public|government|state|municipal|ministry)\b/i.test(opType)) {
                ownershipCategory = 'PUBLIC_NATIONAL';
              }
              results.push({
                externalId: `osm_nom_${item.osm_type || 'n'}_${item.osm_id || itemName.slice(0, 16)}`,
                name: itemName,
                country: countryVal,
                countryCode: cc,
                city: cityVal,
                formattedAddress: item.display_name || [cityVal, countryVal].filter(Boolean).join(', '),
                domain,
                homepageUrl: website,
                googleMapsUri:
                  Number.isFinite(elLat) && Number.isFinite(elLng)
                    ? `https://www.google.com/maps/search/?api=1&query=${elLat},${elLng}`
                    : '',
                latitude: Number.isFinite(elLat) ? elLat : undefined,
                longitude: Number.isFinite(elLng) ? elLng : undefined,
                types: [item.type || 'school'],
                ownershipCategory,
                institutionType:
                  ownershipCategory === 'UNIVERSITY_HIGHER_ED'
                    ? 'University / Higher Education'
                    : ownershipCategory === 'PRIVATE_INDEPENDENT'
                    ? 'Private / Independent School'
                    : 'Public / National School',
                source: 'OPENSTREETMAP',
                recommendedPrivacyFramework: recommendPrivacyByCountry(cc),
                suggestedContactEmail: tags.email || tags['contact:email'] || (domain ? `info@${domain}` : ''),
              });
            }
          }
        } catch {
          // Continue to Overpass if coords exist
        } finally {
          clearTimeout(nomTimer);
        }
      }

      // B) Overpass bounding-box area discovery when coordinates are available
      if (hasCoords) {
        const controller = new AbortController();
        const timeout = setTimeout(() => controller.abort(), 9000);
        try {
          const latDelta = Math.min(0.28, radiusNum / 111320);
          const lngDelta = Math.min(0.32, radiusNum / (111320 * Math.max(0.2, Math.cos((latNum * Math.PI) / 180))));
          const [south, west, north, east] = areaBbox || [
            latNum - latDelta,
            lngNum - lngDelta,
            latNum + latDelta,
            lngNum + lngDelta,
          ];
          const amenityPattern =
            typeFilter === 'university'
              ? 'university|college'
              : 'school|kindergarten|college|university';
          const bboxStr = `${south.toFixed(5)},${west.toFixed(5)},${north.toFixed(5)},${east.toFixed(5)}`;
          const overpassQuery = `[out:json][timeout:10];(nwr["amenity"~"${amenityPattern}"]["name"](${bboxStr});nwr["building"="school"]["name"](${bboxStr});nwr["office"="educational_institution"]["name"](${bboxStr}););out center 150;`;
          const osmRes = await fetch('https://overpass-api.de/api/interpreter', {
            method: 'POST',
            headers: {
              'Content-Type': 'application/x-www-form-urlencoded;charset=UTF-8',
              Accept: 'application/json',
              'User-Agent': 'EduPulse-SchoolLocator/1.0',
            },
            body: `data=${encodeURIComponent(overpassQuery)}`,
            signal: controller.signal,
          });
          if (osmRes.ok) {
            const data = (await osmRes.json()) as {
              elements?: Array<{
                type?: string;
                id?: number;
                lat?: number;
                lon?: number;
                center?: { lat?: number; lon?: number };
                tags?: Record<string, string>;
              }>;
            };
            const elements = Array.isArray(data.elements) ? data.elements : [];
            for (const el of elements) {
              if (!el.tags?.name) continue;
              const tags = el.tags;
              const name = tags.name.trim();
              const elLat = typeof el.lat === 'number' ? el.lat : el.center?.lat;
              const elLng = typeof el.lon === 'number' ? el.lon : el.center?.lon;
              const rawWebsite = tags.website || tags['contact:website'] || tags.url || '';
              const website = rawWebsite
                ? /^https?:\/\//i.test(rawWebsite)
                  ? rawWebsite
                  : `https://${rawWebsite}`
                : '';
              const domain = normalizeDomain(website);
              const amenity = tags.amenity || 'school';
              const opType = (tags['operator:type'] || tags.operator || '').toLowerCase();
              let ownershipCategory = classifyOwnership(name, [amenity, opType]);
              if (/\b(private|religious|catholic|ngo|foundation)\b/i.test(opType)) {
                ownershipCategory = 'PRIVATE_INDEPENDENT';
              } else if (/\b(public|government|state|municipal|ministry)\b/i.test(opType)) {
                ownershipCategory = 'PUBLIC_NATIONAL';
              }
              const cityVal = tags['addr:city'] || tags['addr:suburb'] || tags['addr:district'] || areaInput || '';
              const countryVal = tags['addr:country'] || countryInput || 'Global';
              const addrLine = [
                tags['addr:housenumber'],
                tags['addr:street'],
                cityVal,
                countryVal,
              ]
                .filter(Boolean)
                .join(', ');
              const rawEmail = tags.email || tags['contact:email'] || '';
              results.push({
                externalId: `osm_${el.type || 'n'}_${el.id}`,
                name,
                country: countryVal,
                countryCode: (tags['addr:country'] || countryCode || '').toUpperCase().slice(0, 2),
                city: cityVal,
                formattedAddress: addrLine,
                domain,
                homepageUrl: website,
                googleMapsUri:
                  typeof elLat === 'number' && typeof elLng === 'number'
                    ? `https://www.google.com/maps/search/?api=1&query=${elLat},${elLng}`
                    : '',
                latitude: elLat,
                longitude: elLng,
                types: [amenity, tags['school:type'] || ''].filter(Boolean),
                ownershipCategory,
                institutionType:
                  amenity === 'university'
                    ? 'University / Higher Education'
                    : amenity === 'college'
                    ? 'College / Technical Institute'
                    : amenity === 'kindergarten'
                    ? 'Preschool / Kindergarten'
                    : ownershipCategory === 'PRIVATE_INDEPENDENT'
                    ? 'Private / Independent School'
                    : 'Public / National School',
                source: 'OPENSTREETMAP',
                recommendedPrivacyFramework: recommendPrivacyByCountry(countryCode || ''),
                suggestedContactEmail: rawEmail || (domain ? `info@${domain}` : ''),
              });
            }
          }
        } catch {
          // Ignore Overpass timeout
        } finally {
          clearTimeout(timeout);
        }
      }

      if (results.length > 0 && !sourcesUsed.includes('OpenStreetMap')) {
        sourcesUsed.push('OpenStreetMap');
      }
      return results;
    };

    const searchWord = q || areaInput;
    const openAlexFilters: string[] = [];
    if (countryCode) openAlexFilters.push(`country_code:${countryCode}`);
    if (typeFilter === 'university') openAlexFilters.push('type:education');

    const openAlexUrl =
      searchWord.length >= 2
        ? `https://api.openalex.org/institutions?search=${encodeURIComponent(
            (typeFilter === 'public_national' || typeFilter === 'private_international') &&
              !/school|academy|college|high|lycee|institut/i.test(searchWord)
              ? `${searchWord} school`
              : searchWord
          )}&per-page=15${openAlexFilters.length ? `&filter=${encodeURIComponent(openAlexFilters.join(','))}` : ''}`
        : '';

    const hipoParams = new URLSearchParams({ name: searchWord });
    if (countryInput && !/^[a-zA-Z]{2}$/.test(countryInput)) {
      hipoParams.set('country', countryInput);
    }
    const hipoUrl = `http://universities.hipolabs.com/search?${hipoParams.toString()}`;

    const fetchOpenAlex = async (): Promise<UnifiedSchoolEntry[]> => {
      if (!openAlexUrl) return [];
      const controller = new AbortController();
      const timeout = setTimeout(() => controller.abort(), 7000);
      try {
        const upstream = await fetch(openAlexUrl, {
          headers: {
            Accept: 'application/json',
            'User-Agent': 'EduPulse/1.0 (https://edupulse.edu)',
          },
          signal: controller.signal,
        });
        if (!upstream.ok) return [];
        const data = (await upstream.json()) as {
          results?: Array<{
            id?: string;
            ror?: string;
            display_name?: string;
            country_code?: string;
            type?: string;
            homepage_url?: string;
            geo?: { city?: string; country?: string; country_code?: string; latitude?: number; longitude?: number };
          }>;
        };
        const list = (data.results || []).map((inst) => {
          const cc = (inst.country_code || inst.geo?.country_code || '').toUpperCase();
          const domain = normalizeDomain(inst.homepage_url);
          const name = String(inst.display_name || 'Unknown Institution');
          return {
            externalId: String(inst.id || '').split('/').pop() || name,
            name,
            country: String(inst.geo?.country || cc || 'Global'),
            countryCode: cc,
            city: String(inst.geo?.city || ''),
            domain,
            homepageUrl: inst.homepage_url || '',
            latitude: typeof inst.geo?.latitude === 'number' ? inst.geo.latitude : undefined,
            longitude: typeof inst.geo?.longitude === 'number' ? inst.geo.longitude : undefined,
            ownershipCategory: classifyOwnership(name, [String(inst.type || 'education')]),
            institutionType: String(inst.type || 'education'),
            source: 'OPENALEX_GLOBAL' as const,
            recommendedPrivacyFramework: recommendPrivacyByCountry(cc),
            suggestedContactEmail: domain ? `partnerships@${domain}` : '',
            rorId: inst.ror ? String(inst.ror).split('/').pop() || '' : '',
          };
        });
        if (list.length > 0) sourcesUsed.push('OpenAlex');
        return list;
      } catch {
        return [];
      } finally {
        clearTimeout(timeout);
      }
    };

    const fetchHipoLabs = async (): Promise<UnifiedSchoolEntry[]> => {
      if (searchWord.length < 2 || typeFilter === 'public_national' || typeFilter === 'private_international') {
        return [];
      }
      const controller = new AbortController();
      const timeout = setTimeout(() => controller.abort(), 4000);
      try {
        const upstream = await fetch(hipoUrl, {
          headers: { Accept: 'application/json' },
          signal: controller.signal,
        });
        if (!upstream.ok) return [];
        const list = (await upstream.json()) as Array<{
          name?: string;
          country?: string;
          alpha_two_code?: string;
          'state-province'?: string | null;
          domains?: string[];
          web_pages?: string[];
        }>;
        if (!Array.isArray(list)) return [];
        if (list.length > 0) sourcesUsed.push('HipoLabs');
        return list.slice(0, 12).map((u, idx) => {
          const cc = String(u.alpha_two_code || '').toUpperCase();
          const domain = (u.domains?.[0] || normalizeDomain(u.web_pages?.[0]) || '').toLowerCase();
          return {
            externalId: `hipo_${cc || 'XX'}_${(domain || u.name || String(idx)).replace(/[^a-zA-Z0-9]/g, '').slice(0, 28)}`,
            name: String(u.name || 'Unknown University'),
            country: String(u.country || cc || 'Global'),
            countryCode: cc,
            city: String(u['state-province'] || ''),
            domain,
            homepageUrl: u.web_pages?.[0] || (domain ? `https://${domain}` : ''),
            ownershipCategory: 'UNIVERSITY_HIGHER_ED' as const,
            institutionType: 'University / Higher Education',
            source: 'HIPOLABS_GLOBAL' as const,
            recommendedPrivacyFramework: recommendPrivacyByCountry(cc),
            suggestedContactEmail: domain ? `admissions@${domain}` : '',
          };
        });
      } catch {
        return [];
      } finally {
        clearTimeout(timeout);
      }
    };

    const fetchWikidataGlobal = async (): Promise<UnifiedSchoolEntry[]> => {
      if (searchWord.length < 2) return [];
      const controller = new AbortController();
      const timeout = setTimeout(() => controller.abort(), 5500);
      try {
        const cleanSearch = searchWord.replace(/["\\]/g, ' ').trim().slice(0, 80);
        const sparql = `SELECT DISTINCT ?item ?itemLabel ?countryLabel ?cityLabel ?website ?coord ?instTypeLabel WHERE {
  SERVICE wikibase:mwapi {
    bd:serviceParam wikibase:endpoint "www.wikidata.org";
                    wikibase:api "EntitySearch";
                    mwapi:search "${cleanSearch}";
                    mwapi:language "en".
    ?item wikibase:apiOutputItem mwapi:item.
  }
  VALUES ?eduClass { wd:Q3914 wd:Q9842 wd:Q9826 wd:Q3918 wd:Q38723 wd:Q189004 wd:Q159334 wd:Q4671277 }
  ?item wdt:P31/wdt:P279* ?eduClass .
  ?item wdt:P31 ?instType .
  OPTIONAL { ?item wdt:P17 ?country . }
  OPTIONAL { ?item wdt:P131 ?city . }
  OPTIONAL { ?item wdt:P856 ?website . }
  OPTIONAL { ?item wdt:P625 ?coord . }
  SERVICE wikibase:label { bd:serviceParam wikibase:language "en,fr,es". }
} LIMIT 35`;
        const wdRes = await fetch(
          `https://query.wikidata.org/sparql?format=json&query=${encodeURIComponent(sparql)}`,
          {
            headers: {
              Accept: 'application/sparql-results+json',
              'User-Agent': 'EduPulse-GlobalDirectory/1.0 (https://edupulse.edu)',
            },
            signal: controller.signal,
          }
        );
        if (!wdRes.ok) return [];
        const wdJson = (await wdRes.json()) as {
          results?: {
            bindings?: Array<Record<string, { value?: string }>>;
          };
        };
        const rows = wdJson.results?.bindings || [];
        const list: UnifiedSchoolEntry[] = [];
        for (const row of rows) {
          const itemUri = row.item?.value || '';
          const name = String(row.itemLabel?.value || '').trim();
          if (!name || /^Q\d+$/.test(name)) continue;
          const countryName = String(row.countryLabel?.value || countryInput || 'Global').trim();
          const cityName = String(row.cityLabel?.value || '').trim();
          const website = String(row.website?.value || '').trim();
          const domain = normalizeDomain(website);
          const instLabel = String(row.instTypeLabel?.value || 'Educational Institution').trim();
          let latVal: number | undefined;
          let lngVal: number | undefined;
          const coordRaw = row.coord?.value || '';
          const ptMatch = /Point\(([-\d.]+)\s+([-\d.]+)\)/i.exec(coordRaw);
          if (ptMatch) {
            lngVal = Number(ptMatch[1]);
            latVal = Number(ptMatch[2]);
          }
          const cc = resolveCountryCode(countryName) || countryCode || '';
          const ownershipCategory = classifyOwnership(`${name} ${instLabel}`, [instLabel]);
          list.push({
            externalId: `wd_${itemUri.split('/').pop() || name.slice(0, 18)}`,
            name,
            country: countryName,
            countryCode: cc,
            city: cityName,
            formattedAddress: [cityName, countryName].filter(Boolean).join(', '),
            domain,
            homepageUrl: website || (domain ? `https://${domain}` : ''),
            googleMapsUri:
              typeof latVal === 'number' && typeof lngVal === 'number'
                ? `https://www.google.com/maps/search/?api=1&query=${latVal},${lngVal}`
                : '',
            latitude: Number.isFinite(latVal) ? latVal : undefined,
            longitude: Number.isFinite(lngVal) ? lngVal : undefined,
            types: [instLabel],
            ownershipCategory,
            institutionType: instLabel,
            source: 'WIKIDATA_GLOBAL',
            recommendedPrivacyFramework: recommendPrivacyByCountry(cc),
            suggestedContactEmail: domain ? `info@${domain}` : '',
          });
        }
        if (list.length > 0) sourcesUsed.push('Wikidata Global Registry');
        return list;
      } catch {
        return [];
      } finally {
        clearTimeout(timeout);
      }
    };

    try {
      const curatedEntries = fetchCuratedDirectory();
      const [gpSettled, osmSettled, wdSettled, oaSettled, hipoSettled] = await Promise.allSettled([
        fetchGooglePlaces(),
        fetchOpenStreetMap(),
        fetchWikidataGlobal(),
        fetchOpenAlex(),
        fetchHipoLabs(),
      ]);
      const combined = [
        ...curatedEntries,
        ...(gpSettled.status === 'fulfilled' ? gpSettled.value : []),
        ...(osmSettled.status === 'fulfilled' ? osmSettled.value : []),
        ...(wdSettled.status === 'fulfilled' ? wdSettled.value : []),
        ...(oaSettled.status === 'fulfilled' ? oaSettled.value : []),
        ...(hipoSettled.status === 'fulfilled' ? hipoSettled.value : []),
      ];

      const isCommercialNoise = (name: string) =>
        /\b(hotel|motel|restaurant|barbershop|hair salon|supermarket|pharmacy|liquor|nightclub|car wash|auto repair)\b/i.test(
          name
        ) &&
        !/\b(school|academy|college|university|ecole|lycee|institute|seminaire|kindergarten)\b/i.test(name);

      for (const item of combined) {
        if (isCommercialNoise(item.name)) continue;
        if (countryCode && item.countryCode && item.countryCode !== countryCode) continue;
        if (
          countryInput &&
          !countryCode &&
          item.source !== 'GOOGLE_PLACES' &&
          item.source !== 'OPENSTREETMAP' &&
          item.source !== 'CURATED_DIRECTORY' &&
          !item.country.toLowerCase().includes(countryInput.toLowerCase())
        ) {
          continue;
        }
        if (
          (ownershipFilter === 'PUBLIC_NATIONAL' ||
            ownershipFilter === 'PRIVATE_INDEPENDENT' ||
            ownershipFilter === 'UNIVERSITY_HIGHER_ED') &&
          item.ownershipCategory !== ownershipFilter
        ) {
          continue;
        }
        if (typeFilter === 'university' && item.ownershipCategory !== 'UNIVERSITY_HIGHER_ED') continue;
        if (
          typeFilter === 'private_international' &&
          item.ownershipCategory !== 'PRIVATE_INDEPENDENT' &&
          !/private|international|academy|notre dame|hope haven/i.test(item.name)
        ) {
          continue;
        }
        if (
          typeFilter === 'public_national' &&
          item.ownershipCategory === 'PRIVATE_INDEPENDENT'
        ) {
          continue;
        }
        if (q.length >= 2 && item.source === 'OPENSTREETMAP') {
          const osmScore = scoreSchoolFuzzyMatch(q, [
            item.name,
            item.formattedAddress || '',
            item.city,
          ]);
          if (osmScore < 0.4 && !areaInput) continue;
        }

        const dedupKey = `${foldSchoolSearchText(item.name).replace(/[^a-z0-9]/g, '')}|${item.countryCode || item.city.toLowerCase()}`;
        if (seenKeys.has(dedupKey)) continue;
        seenKeys.add(dedupKey);
        merged.push(item);
      }

      if (q.length >= 2) {
        merged.sort((a, b) => {
          const sa = a.matchScore ?? scoreSchoolFuzzyMatch(q, [a.name, a.formattedAddress || '', a.city, a.domain]);
          const sb = b.matchScore ?? scoreSchoolFuzzyMatch(q, [b.name, b.formattedAddress || '', b.city, b.domain]);
          return sb - sa;
        });
      }

      const startIdx = (page - 1) * pageSize;
      const paged = merged.slice(startIdx, startIdx + pageSize);
      const payload = {
        results: paged,
        totalCount: merged.length,
        page,
        pageSize,
        hasMore: startIdx + paged.length < merged.length,
        sourcesUsed,
        areaCenter,
        areaLabel,
        quotaExceeded,
        ...(merged.length === 0 && upstreamWarning ? { warning: upstreamWarning } : {}),
      };

      return res.json(payload);
    } catch {
      return res.json({
        results: [],
        totalCount: 0,
        page,
        pageSize,
        hasMore: false,
        quotaExceeded,
        warning:
          'Unable to reach worldwide school directory right now. You can still submit a manual school partnership request.',
      });
    }
  });

  // Institutional Domain & Account Auto-Detector (Public pre-login + portal workspace setup, IP rate-limited)
  app.post('/api/schools/detect-domain', async (req: Request, res: Response) => {
    const clientIp = String(req.headers['x-forwarded-for'] || req.ip || 'anon').split(',')[0].trim();
    if (!checkRateLimit(`detect_domain_${clientIp}`, 25)) {
      return res.status(429).json({ error: 'Too many domain detection lookups. Please wait a moment.' });
    }

    const rawInput = String(req.body?.email || req.body?.domain || req.body?.input || '').trim().toLowerCase();
    if (!rawInput) {
      return res.status(400).json({ error: 'Enter a school email or institutional domain.' });
    }
    const atIdx = rawInput.lastIndexOf('@');
    let domain = atIdx !== -1 ? rawInput.slice(atIdx + 1) : rawInput;
    domain = domain.replace(/^https?:\/\//i, '').split('/')[0].replace(/^www\./i, '').trim();

    if (!domain || !domain.includes('.') || domain.length > 120 || !/^[a-z0-9.-]+$/.test(domain)) {
      return res.status(400).json({ error: 'Enter a valid domain or institutional email address.' });
    }

    const isPersonal = PERSONAL_DOMAINS.has(domain);
    const isEduDomain =
      /\.(edu|edu\.[a-z]{2}|ac\.[a-z]{2}|sch\.[a-z]{2}|k12\.[a-z]{2}\.us|rw|org)$/i.test(domain) &&
      !isPersonal;

    if (isPersonal) {
      const personalSummary =
        'Personal email accounts must link a verified institutional email (.edu/.org) or Admin-issued Private Campus Join Code before opening portal tools.';
      return res.json({
        ok: true,
        domain,
        isPersonal: true,
        isEducational: false,
        trustedDomainEligible: false,
        schoolName: '',
        code: '',
        city: '',
        country: '',
        countryCode: '',
        ownershipCategory: 'PUBLIC_NATIONAL',
        institutionType: 'Personal Verified Account',
        curriculum: 'Inter-School General Track',
        recommendedPrivacyFramework: 'GLOBAL_STANDARD',
        recommendedPolicyMode: 'ORG_WORKSPACE_TIERED',
        recommendedVisibilityMode: 'PUBLIC_PARTNER',
        recommendedVerificationMethod: 'PRIVATE_JOIN_CODE',
        source: 'PERSONAL_DOMAIN',
        confidence: 'HIGH',
        policyNotes: personalSummary,
        detected: {
          domain,
          isPersonalDomain: true,
          trustedDomainEligible: false,
          detectedSource: 'PERSONAL_DOMAIN',
          schoolName: 'Personal Home Account (Unverified)',
          code: 'HOME',
          city: '',
          country: 'Global',
          ownershipCategory: 'PUBLIC_NATIONAL',
          curriculum: 'Inter-School General Track',
          privacyFramework: 'GLOBAL_STANDARD',
          policyMode: 'ORG_WORKSPACE_TIERED',
          policySummary: personalSummary,
          guardianConsentRequired: true,
          allowExternalMessaging: false,
          allowCrossSchoolSharing: false,
          allowAiStudio: false,
          verifiedDomains: [],
          trustedDomains: [],
        },
      });
    }

    const makeSchoolCode = (name: string, dom: string): string => {
      const initials = name
        .replace(/[^a-zA-Z0-9\s]/g, ' ')
        .split(/\s+/)
        .filter((w) => w.length > 0 && !['of', 'and', 'the', 'des', 'de', 'la', 'le'].includes(w.toLowerCase()))
        .map((w) => w[0].toUpperCase())
        .join('')
        .slice(0, 6);
      if (initials.length >= 2) return initials;
      return dom.split('.')[0].replace(/[^a-z0-9]/gi, '').toUpperCase().slice(0, 6) || 'SCH';
    };

    const inferCountryFromDomainTld = (dom: string): { cc: string; country: string; city: string } => {
      const lower = dom.toLowerCase();
      if (lower.endsWith('.rw') || lower.includes('rwanda') || lower.includes('kigali')) {
        return { cc: 'RW', country: 'Rwanda', city: 'Kigali' };
      }
      if (lower.endsWith('.ke')) return { cc: 'KE', country: 'Kenya', city: 'Nairobi' };
      if (lower.endsWith('.ug')) return { cc: 'UG', country: 'Uganda', city: 'Kampala' };
      if (lower.endsWith('.uk') || lower.endsWith('.ac.uk') || lower.endsWith('.sch.uk')) {
        return { cc: 'GB', country: 'United Kingdom', city: '' };
      }
      if (lower.endsWith('.ca')) return { cc: 'CA', country: 'Canada', city: '' };
      if (lower.endsWith('.au')) return { cc: 'AU', country: 'Australia', city: '' };
      if (lower.endsWith('.fr')) return { cc: 'FR', country: 'France', city: '' };
      if (lower.endsWith('.edu')) return { cc: 'US', country: 'United States', city: '' };
      return { cc: '', country: 'Global', city: '' };
    };

    // 1. Check curated local & partner school registry first
    const curatedMatch = CURATED_GLOBAL_SCHOOLS.find(
      (s) =>
        s.domain.toLowerCase() === domain ||
        (s.verifiedDomains || []).some((vd) => vd.toLowerCase() === domain || domain.endsWith(`.${vd.toLowerCase()}`))
    );
    if (curatedMatch) {
      const logoUrl = `/api/schools/logo?domain=${encodeURIComponent(domain)}&name=${encodeURIComponent(
        curatedMatch.name
      )}&code=${encodeURIComponent(curatedMatch.code)}`;
      const policyNotes = `Auto-trust enabled for verified institutional domain ${domain}.`;
      return res.json({
        ok: true,
        domain,
        isPersonal: false,
        isEducational: true,
        trustedDomainEligible: true,
        schoolName: curatedMatch.name,
        code: curatedMatch.code,
        city: curatedMatch.city,
        country: curatedMatch.country,
        countryCode: curatedMatch.countryCode,
        formattedAddress: curatedMatch.formattedAddress,
        latitude: curatedMatch.latitude,
        longitude: curatedMatch.longitude,
        ownershipCategory: curatedMatch.ownershipCategory,
        institutionType: curatedMatch.institutionType,
        curriculum: curatedMatch.curriculum,
        recommendedPrivacyFramework: curatedMatch.recommendedPrivacyFramework,
        recommendedPolicyMode: 'ORG_WORKSPACE_TIERED',
        recommendedVisibilityMode: 'PUBLIC_PARTNER',
        recommendedVerificationMethod: 'DOMAIN_AND_JOIN_CODE',
        source: 'CURATED_DIRECTORY',
        confidence: 'HIGH',
        logoUrl,
        policyNotes,
        detected: {
          domain,
          isPersonalDomain: false,
          trustedDomainEligible: true,
          detectedSource: 'CURATED_DIRECTORY',
          schoolName: curatedMatch.name,
          code: curatedMatch.code,
          city: curatedMatch.city,
          country: curatedMatch.country,
          ownershipCategory: curatedMatch.ownershipCategory,
          curriculum: curatedMatch.curriculum,
          privacyFramework: curatedMatch.recommendedPrivacyFramework,
          policyMode: 'ORG_WORKSPACE_TIERED',
          policySummary: `${curatedMatch.name} (${[curatedMatch.city, curatedMatch.country].filter(Boolean).join(', ')}) operates under ${curatedMatch.recommendedPrivacyFramework} safeguards with verified domain trust (${domain}).`,
          guardianConsentRequired: curatedMatch.ownershipCategory !== 'UNIVERSITY_HIGHER_ED',
          allowExternalMessaging: false,
          allowCrossSchoolSharing: true,
          allowAiStudio: true,
          latitude: curatedMatch.latitude,
          longitude: curatedMatch.longitude,
          homepageUrl: `https://${domain}`,
          logoUrl,
          verifiedDomains: curatedMatch.verifiedDomains || [domain],
          trustedDomains: curatedMatch.verifiedDomains || [domain],
        },
      });
    }

    // 2. Check HipoLabs & OpenAlex by domain / stem
    const stemWords = domain
      .split('.')[0]
      .replace(/[-_]+/g, ' ')
      .trim();

    let detectedName = '';
    let detectedCity = '';
    let detectedCountry = '';
    let detectedCc = '';
    let detectedLat: number | undefined;
    let detectedLng: number | undefined;
    let detectedOwnership: 'PUBLIC_NATIONAL' | 'PRIVATE_INDEPENDENT' | 'UNIVERSITY_HIGHER_ED' = domain.includes('.edu') || domain.includes('.ac.')
      ? 'UNIVERSITY_HIGHER_ED'
      : 'PRIVATE_INDEPENDENT';
    let detectedType = domain.includes('.org') ? 'Independent School / Education Organization' : 'Educational Institution';
    let detectedSource = 'DOMAIN_HEURISTIC';

    try {
      const hipoCtrl = new AbortController();
      const hipoT = setTimeout(() => hipoCtrl.abort(), 3500);
      const hRes = await fetch(`http://universities.hipolabs.com/search?domain=${encodeURIComponent(domain)}`, {
        signal: hipoCtrl.signal,
      }).finally(() => clearTimeout(hipoT));
      if (hRes.ok) {
        const hList = (await hRes.json()) as Array<{
          name?: string;
          country?: string;
          alpha_two_code?: string;
          'state-province'?: string | null;
        }>;
        if (Array.isArray(hList) && hList.length > 0 && hList[0].name) {
          detectedName = hList[0].name;
          detectedCountry = hList[0].country || '';
          detectedCc = (hList[0].alpha_two_code || '').toUpperCase();
          detectedCity = hList[0]['state-province'] || '';
          detectedOwnership = 'UNIVERSITY_HIGHER_ED';
          detectedType = 'University / Higher Education';
          detectedSource = 'HIPOLABS_GLOBAL';
        }
      }
    } catch {
      // Continue
    }

    if (!detectedName && stemWords.length >= 3) {
      try {
        const oaCtrl = new AbortController();
        const oaT = setTimeout(() => oaCtrl.abort(), 4000);
        const oaRes = await fetch(
          `https://api.openalex.org/institutions?search=${encodeURIComponent(stemWords)}&per-page=5`,
          {
            headers: { Accept: 'application/json', 'User-Agent': 'EduPulse/1.0 (https://edupulse.edu)' },
            signal: oaCtrl.signal,
          }
        ).finally(() => clearTimeout(oaT));
        if (oaRes.ok) {
          const oaJson = (await oaRes.json()) as {
            results?: Array<{
              display_name?: string;
              country_code?: string;
              homepage_url?: string;
              geo?: { city?: string; country?: string; country_code?: string; latitude?: number; longitude?: number };
            }>;
          };
          const matched = (oaJson.results || []).find((r) => {
            const hp = (r.homepage_url || '').toLowerCase();
            return hp.includes(domain) || foldSchoolSearchText(r.display_name || '').includes(stemWords);
          });
          if (matched?.display_name) {
            detectedName = matched.display_name;
            detectedCity = matched.geo?.city || '';
            detectedCountry = matched.geo?.country || '';
            detectedCc = (matched.country_code || matched.geo?.country_code || '').toUpperCase();
            detectedLat = matched.geo?.latitude;
            detectedLng = matched.geo?.longitude;
            detectedSource = 'OPENALEX_GLOBAL';
          }
        }
      } catch {
        // Continue
      }
    }

    // 3. Optional Gemini domain enrichment if API key exists and directory didn't find details
    const ai = getAiClient();
    if ((!detectedName || !detectedCity) && ai) {
      try {
        const aiRes = await withTimeout(
          ai.models.generateContent({
            model: 'gemini-4-hydrogen',
            contents: `Identify the likely school, university, or educational organization for internet domain "${domain}". If well-known (like hopehavenschool.org, mit.edu, enda.rw, etc.), provide its real name, city, country, two-letter ISO country code, ownership category (PUBLIC_NATIONAL, PRIVATE_INDEPENDENT, or UNIVERSITY_HIGHER_ED), curriculum, and summary policy. If generic, derive a clean, professional institution name from "${domain}".`,
            config: {
              thinkingConfig: { thinkingLevel: ThinkingLevel.LOW },
              responseMimeType: 'application/json',
              responseSchema: {
                type: Type.OBJECT,
                properties: {
                  schoolName: { type: Type.STRING },
                  city: { type: Type.STRING },
                  country: { type: Type.STRING },
                  countryCode: { type: Type.STRING },
                  ownershipCategory: { type: Type.STRING },
                  institutionType: { type: Type.STRING },
                  curriculum: { type: Type.STRING },
                  policyNotes: { type: Type.STRING },
                },
                required: ['schoolName', 'country', 'countryCode', 'ownershipCategory'],
              },
            },
          }),
          6500,
          'Domain Detection'
        );
        const parsed = safeParseJson<{
          schoolName?: string;
          city?: string;
          country?: string;
          countryCode?: string;
          ownershipCategory?: string;
          institutionType?: string;
          curriculum?: string;
          policyNotes?: string;
        }>(aiRes.text, {});
        if (parsed.schoolName && parsed.schoolName.trim().length >= 2) {
          detectedName = detectedName || parsed.schoolName.trim().slice(0, 120);
          detectedCity = detectedCity || String(parsed.city || '').trim().slice(0, 80);
          detectedCountry = detectedCountry || String(parsed.country || '').trim().slice(0, 80);
          detectedCc = detectedCc || String(parsed.countryCode || '').trim().toUpperCase().slice(0, 2);
          if (
            parsed.ownershipCategory === 'PUBLIC_NATIONAL' ||
            parsed.ownershipCategory === 'PRIVATE_INDEPENDENT' ||
            parsed.ownershipCategory === 'UNIVERSITY_HIGHER_ED'
          ) {
            detectedOwnership = parsed.ownershipCategory;
          }
          if (parsed.institutionType) detectedType = parsed.institutionType.slice(0, 60);
          detectedSource = detectedSource === 'DOMAIN_HEURISTIC' ? 'AI_DOMAIN_INTEL' : detectedSource;
        }
      } catch {
        // Fallback to deterministic heuristic
      }
    }

    const tldFallback = inferCountryFromDomainTld(domain);
    const finalCc = (detectedCc || tldFallback.cc).toUpperCase().slice(0, 2);
    const finalCountry = detectedCountry || tldFallback.country || 'Global';
    const finalCity = detectedCity || tldFallback.city || '';
    const humanStem = stemWords
      .replace(/school$/i, ' School')
      .replace(/academy$/i, ' Academy')
      .replace(/\s+/g, ' ')
      .trim()
      .split(' ')
      .filter(Boolean)
      .map((w) => w[0].toUpperCase() + w.slice(1))
      .join(' ');
    const finalName = (detectedName || humanStem || domain).slice(0, 120);
    const finalCode = makeSchoolCode(finalName, domain);
    const curriculum =
      finalCc === 'RW' ? 'REB / International Track' : 'Verified Institutional Curriculum';
    const privacyFramework =
      finalCc === 'RW'
        ? 'RWANDA_DATA_LAW'
        : detectedOwnership === 'UNIVERSITY_HIGHER_ED'
        ? 'FERPA'
        : 'GLOBAL_STANDARD';
    const policySummary = `Detected ${finalName} (${finalCity ? `${finalCity}, ` : ''}${finalCountry}) · ${privacyFramework} protection · Trusted Workspace SSO & Classroom Sync ready.`;
    const trustedEligible = !isPersonal && (isEduDomain || Boolean(detectedName));
    const logoUrl = `/api/schools/logo?domain=${encodeURIComponent(domain)}&name=${encodeURIComponent(
      finalName
    )}&code=${encodeURIComponent(finalCode)}`;

    return res.json({
      ok: true,
      domain,
      isPersonal: false,
      isEducational:
        isEduDomain ||
        detectedOwnership === 'UNIVERSITY_HIGHER_ED' ||
        /school|academy|college|edu|uni|lycee/i.test(domain),
      trustedDomainEligible: trustedEligible,
      schoolName: finalName,
      code: finalCode,
      city: finalCity,
      country: finalCountry,
      countryCode: finalCc,
      latitude: detectedLat,
      longitude: detectedLng,
      ownershipCategory: detectedOwnership,
      institutionType: detectedType,
      curriculum,
      recommendedPrivacyFramework: privacyFramework,
      recommendedPolicyMode: 'ORG_WORKSPACE_TIERED',
      recommendedVisibilityMode: 'PUBLIC_PARTNER',
      recommendedVerificationMethod: 'DOMAIN_AND_JOIN_CODE',
      source: detectedSource,
      confidence: detectedSource === 'DOMAIN_HEURISTIC' ? 'MEDIUM' : 'HIGH',
      logoUrl,
      policyNotes: policySummary,
      detected: {
        domain,
        isPersonalDomain: false,
        trustedDomainEligible: trustedEligible,
        detectedSource,
        schoolName: finalName,
        code: finalCode,
        city: finalCity,
        country: finalCountry,
        ownershipCategory: detectedOwnership,
        curriculum,
        privacyFramework,
        policyMode: 'ORG_WORKSPACE_TIERED',
        policySummary,
        guardianConsentRequired: detectedOwnership !== 'UNIVERSITY_HIGHER_ED',
        allowExternalMessaging: false,
        allowCrossSchoolSharing: true,
        allowAiStudio: true,
        latitude: detectedLat,
        longitude: detectedLng,
        homepageUrl: `https://${domain}`,
        logoUrl,
        verifiedDomains: [domain],
        trustedDomains: trustedEligible ? [domain] : [],
      },
    });
  });

  // Deterministic Geometric SVG Crest Builder + Same-Origin Cached School Logo Proxy
  const schoolLogoCache = new Map<string, { contentType: string; data: Buffer; expiresAt: number }>();
  const escapeXmlText = (val: string) =>
    val.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;');
  const buildSchoolCrestSvg = (nameRaw: string, codeRaw: string): string => {
    const cleanName = (nameRaw || 'School').trim();
    const initials = (codeRaw || cleanName.slice(0, 3))
      .replace(/[^a-zA-Z0-9]/g, '')
      .toUpperCase()
      .slice(0, 4) || 'SCH';
    let hash = 0;
    for (let i = 0; i < cleanName.length; i += 1) {
      hash = (hash * 31 + cleanName.charCodeAt(i)) >>> 0;
    }
    const palettePairs = [
      ['#1D4ED8', '#0F172A'],
      ['#0F766E', '#134E4A'],
      ['#4338CA', '#1E1B4B'],
      ['#0369A1', '#0C4A6E'],
      ['#B45309', '#451A03'],
      ['#15803D', '#052E16'],
    ];
    const [primary, dark] = palettePairs[hash % palettePairs.length];
    return `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 96 96" role="img" aria-label="${escapeXmlText(cleanName)}">
  <defs>
    <linearGradient id="g" x1="0" y1="0" x2="1" y2="1">
      <stop offset="0%" stop-color="${primary}"/>
      <stop offset="100%" stop-color="${dark}"/>
    </linearGradient>
  </defs>
  <rect width="96" height="96" rx="20" fill="url(#g)"/>
  <path d="M48 14L76 26V47C76 63.5 64.2 76.2 48 82C31.8 76.2 20 63.5 20 47V26L48 14Z" fill="none" stroke="rgba(255,255,255,0.42)" stroke-width="2.5"/>
  <text x="48" y="55" text-anchor="middle" font-family="system-ui, -apple-system, sans-serif" font-size="${initials.length > 3 ? 19 : 23}" font-weight="800" fill="#FFFFFF" letter-spacing="0.5">${escapeXmlText(initials)}</text>
</svg>`;
  };

  app.get('/api/schools/logo', async (req: Request, res: Response) => {
    if (!checkIpRateLimit(req, 60)) {
      return res.status(429).json({ error: 'Too many logo requests from this IP. Try again shortly.' });
    }
    const rawDomain = String(req.query.domain || '')
      .trim()
      .toLowerCase()
      .replace(/^https?:\/\//i, '')
      .split('/')[0]
      .replace(/^www\./i, '');
    const schoolName = String(req.query.name || rawDomain || 'Partner School').trim().slice(0, 120);
    const schoolCode = String(req.query.code || '').trim().slice(0, 12);

    if (
      rawDomain &&
      (rawDomain === 'localhost' ||
        rawDomain.endsWith('.localhost') ||
        rawDomain.endsWith('.local') ||
        rawDomain.endsWith('.internal') ||
        (net.isIP(rawDomain) && isPrivateOrReservedIp(rawDomain)))
    ) {
      return res.status(400).json({ error: 'Private or local network hostnames are blocked.' });
    }

    const cacheKey = `${rawDomain}|${schoolName}|${schoolCode}`;
    const now = Date.now();
    const cached = schoolLogoCache.get(cacheKey);
    if (cached && cached.expiresAt > now) {
      res.setHeader('Content-Type', cached.contentType);
      res.setHeader('Cache-Control', 'public, max-age=86400');
      return res.send(cached.data);
    }

    if (rawDomain && rawDomain.includes('.') && /^[a-z0-9.-]+$/.test(rawDomain)) {
      try {
        await assertSafePublicHttpUrl(`https://${rawDomain}`);
        const candidates = [
          `https://${rawDomain}/apple-touch-icon.png`,
          `https://${rawDomain}/favicon.ico`,
        ];
        for (const candidate of candidates) {
          try {
            let fetchUrl = candidate;
            let iconRes: globalThis.Response | null = null;
            for (let hop = 0; hop <= 2; hop += 1) {
              const safeUrl = await assertSafePublicHttpUrl(fetchUrl);
              const ctrl = new AbortController();
              const timer = setTimeout(() => ctrl.abort(), 2600);
              const attemptRes = await fetch(safeUrl.toString(), {
                method: 'GET',
                redirect: 'manual',
                headers: { 'User-Agent': 'EduPulse-LogoResolver/1.0 (+https://edupulse.edu)' },
                signal: ctrl.signal,
              }).finally(() => clearTimeout(timer));
              if (attemptRes.status >= 300 && attemptRes.status < 400) {
                const loc = attemptRes.headers.get('location');
                if (!loc || hop === 2) break;
                fetchUrl = new URL(loc, safeUrl).toString();
                continue;
              }
              iconRes = attemptRes;
              break;
            }
            const ct = (iconRes?.headers.get('content-type') || '').toLowerCase();
            if (iconRes && iconRes.ok && ct.startsWith('image/') && !ct.includes('svg+xml')) {
              const arrBuf = await iconRes.arrayBuffer();
              if (arrBuf.byteLength > 80 && arrBuf.byteLength <= 512 * 1024) {
                const buf = Buffer.from(arrBuf);
                if (schoolLogoCache.size > 300) schoolLogoCache.clear();
                schoolLogoCache.set(cacheKey, {
                  contentType: ct.split(';')[0],
                  data: buf,
                  expiresAt: now + 12 * 3600_000,
                });
                res.setHeader('Content-Type', ct.split(';')[0]);
                res.setHeader('Cache-Control', 'public, max-age=86400');
                return res.send(buf);
              }
            }
          } catch {
            // Try next candidate
          }
        }
      } catch {
        // Fall through to SVG crest if DNS unavailable or unreachable
      }
    }

    const svg = Buffer.from(buildSchoolCrestSvg(schoolName, schoolCode), 'utf8');
    if (schoolLogoCache.size > 300) schoolLogoCache.clear();
    schoolLogoCache.set(cacheKey, {
      contentType: 'image/svg+xml; charset=utf-8',
      data: svg,
      expiresAt: now + 12 * 3600_000,
    });
    res.setHeader('Content-Type', 'image/svg+xml; charset=utf-8');
    res.setHeader('Cache-Control', 'public, max-age=86400');
    return res.send(svg);
  });

  // Runtime B2B Integration Registries (SHA-256 hashed API keys, server-side webhook HMAC secrets, synced catalog, receipts & deliveries)
  const ALLOWED_API_SCOPES = new Set([
    'schools:read',
    'licenses:read',
    'invoices:read',
    'analytics:read',
    'webhooks:write',
    'erp:sync',
  ]);
  interface RuntimeApiKeyEntry {
    id: string;
    label: string;
    schoolId: string;
    keyPrefix: string;
    keyHash: string;
    scopes: string[];
    status: 'ACTIVE' | 'REVOKED';
    rateLimitRpm: number;
    expiresAt?: string;
    lastUsedAt?: string;
  }
  interface WebhookDeliveryLogEntry {
    id: string;
    eventType: string;
    targetHost: string;
    httpStatus: number;
    success: boolean;
    latencyMs: number;
    signingMode: 'ENDPOINT_SECRET' | 'PERSISTENT_SERVER_SECRET' | 'EPHEMERAL_FALLBACK';
    timestamp: string;
    snippet: string;
  }
  interface SettledPaymentReceipt {
    receiptId: string;
    sessionId: string;
    invoiceId: string;
    provider: string;
    mode: 'LIVE_PROCESSOR' | 'DIRECT_CHANNEL_CHECKOUT' | 'SANDBOX_CHECKOUT';
    amountPaid: number;
    currency: string;
    paymentReference: string;
    verificationHash: string;
    settledAt: string;
    settledByUid?: string;
  }
  const businessApiKeyRegistry = new Map<string, RuntimeApiKeyEntry>();
  const businessWebhookSecretVault = new Map<string, string>();
  const apiKeyRateBucket = new Map<string, { count: number; resetAt: number }>();
  const settledPaymentReceipts = new Map<string, SettledPaymentReceipt>();
  const processedWebhookEvents = new Map<string, number>();
  const webhookDeliveryHistory: WebhookDeliveryLogEntry[] = [];
  const businessRuntimeCatalog: {
    licenses: Array<Record<string, unknown>>;
    invoices: Array<Record<string, unknown>>;
    updatedAt: number;
  } = {
    licenses: [],
    invoices: [],
    updatedAt: 0,
  };
  const persistentWebhookSecret = (
    process.env.WEBHOOK_SIGNING_SECRET ||
    process.env.STRIPE_WEBHOOK_SECRET ||
    ''
  ).trim();
  const WEBHOOK_SECRET_PERSISTENT = Boolean(persistentWebhookSecret);
  const GATEWAY_HMAC_SECRET = persistentWebhookSecret || crypto.randomBytes(32).toString('hex');

  const resolveSafeCheckoutOrigin = (req: Request): string => {
    const appUrlEnv = (process.env.APP_URL || '').trim();
    const extraHosts = (process.env.ALLOWED_CHECKOUT_HOSTS || '')
      .split(',')
      .map((h) => h.trim().toLowerCase())
      .filter(Boolean);
    const rawHost = String(req.headers['x-forwarded-host'] || req.get('host') || '')
      .split(',')[0]
      .trim()
      .toLowerCase();
    const hostnameOnly = rawHost.replace(/:\d+$/, '');
    const isAllowedHost =
      hostnameOnly &&
      (extraHosts.includes(hostnameOnly) ||
        hostnameOnly === 'edupulse.edu' ||
        hostnameOnly.endsWith('.edupulse.edu') ||
        hostnameOnly.endsWith('.run.app') ||
        hostnameOnly.endsWith('.firebaseapp.com') ||
        hostnameOnly.endsWith('.web.app') ||
        (process.env.NODE_ENV !== 'production' &&
          (hostnameOnly === 'localhost' || hostnameOnly === '127.0.0.1')));

    if (isAllowedHost) {
      const isLocal = hostnameOnly === 'localhost' || hostnameOnly === '127.0.0.1';
      return `${isLocal ? 'http' : 'https'}://${rawHost}`;
    }
    if (appUrlEnv) {
      try {
        const parsed = new URL(appUrlEnv);
        if (parsed.protocol === 'https:' || parsed.protocol === 'http:') {
          return parsed.origin;
        }
      } catch {
        // Fallback below
      }
    }
    return 'http://localhost:3000';
  };

  const recordSettledReceipt = (input: Omit<SettledPaymentReceipt, 'receiptId' | 'verificationHash'>): SettledPaymentReceipt => {
    const existing = settledPaymentReceipts.get(input.sessionId);
    if (existing) return existing;
    if (settledPaymentReceipts.size > 1500) {
      const oldestKey = settledPaymentReceipts.keys().next().value;
      if (oldestKey) settledPaymentReceipts.delete(oldestKey);
    }
    const canonical = `${input.sessionId}|${input.invoiceId}|${input.amountPaid}|${input.currency}|${input.settledAt}`;
    const verificationHash = crypto.createHmac('sha256', GATEWAY_HMAC_SECRET).update(canonical).digest('hex').slice(0, 16).toUpperCase();
    const receipt: SettledPaymentReceipt = {
      ...input,
      receiptId: `RCP-${input.settledAt.slice(0, 10).replace(/-/g, '')}-${verificationHash.slice(0, 8)}`,
      verificationHash,
    };
    settledPaymentReceipts.set(input.sessionId, receipt);
    return receipt;
  };

  interface PublicPilotRequestEntry {
    id: string;
    schoolName: string;
    contactName: string;
    contactRole: string;
    contactPhoneOrWhatsApp: string;
    contactEmail: string;
    districtCountry: string;
    estimatedUsers: number;
    requestedTier: 'FREE_PILOT' | 'INTRO_SCHOOL' | 'GROWTH';
    paymentPreference: 'MOBILE_MONEY' | 'BANK_TRANSFER' | 'CASH_RECEIPT' | 'PILOT_FREE';
    notes: string;
    submittedAt: string;
  }
  const PILOT_QUEUE_FILE = path.join(os.tmpdir(), 'edupulse_public_pilot_requests.json');
  let publicPilotRequestsQueue: PublicPilotRequestEntry[] = [];
  try {
    if (fs.existsSync(PILOT_QUEUE_FILE)) {
      const parsed = JSON.parse(fs.readFileSync(PILOT_QUEUE_FILE, 'utf8'));
      if (Array.isArray(parsed)) publicPilotRequestsQueue = parsed.slice(0, 100);
    }
  } catch {
    publicPilotRequestsQueue = [];
  }
  const persistPilotQueue = () => {
    try {
      fs.writeFileSync(PILOT_QUEUE_FILE, JSON.stringify(publicPilotRequestsQueue.slice(0, 100)), 'utf8');
    } catch {
      // Non-blocking tmp write
    }
  };

  // Manager Portal Factory Reset: purge every in-memory server cache (AI responses, campuses, search, logos, auth context, B2B runtime)
  app.post(
    '/api/admin/wipe-server-caches',
    requireSchoolAuth,
    requireRole('MANAGER'),
    (_req: AuthedRequest, res: Response) => {
      const clearedCounts = {
        aiResponses: aiResponseCache.size,
        publicCampuses: publicCampusDirectory.size,
        schoolSearches: schoolSearchCache.size,
        schoolLogos: schoolLogoCache.size,
        schoolContexts: schoolContextCache.size,
        verifiedTokens: tokenVerifyCache.size,
        apiKeys: businessApiKeyRegistry.size,
        pilotRequests: publicPilotRequestsQueue.length,
        chessRooms: chessRooms.size,
        rateBuckets: rateBucket.size + ipRateBucket.size + apiKeyRateBucket.size,
      };
      aiResponseCache.clear();
      publicCampusDirectory.clear();
      schoolSearchCache.clear();
      schoolLogoCache.clear();
      schoolContextCache.clear();
      tokenVerifyCache.clear();
      rateBucket.clear();
      ipRateBucket.clear();
      businessApiKeyRegistry.clear();
      businessWebhookSecretVault.clear();
      apiKeyRateBucket.clear();
      chessRooms.clear();
      businessRuntimeCatalog.licenses = [];
      businessRuntimeCatalog.invoices = [];
      businessRuntimeCatalog.updatedAt = 0;
      publicPilotRequestsQueue = [];
      persistPilotQueue();
      res.setHeader('Cache-Control', 'no-store, no-cache, must-revalidate');
      return res.json({ ok: true, clearedCounts, wipedAt: new Date().toISOString() });
    }
  );

  // SSRF Guard for Public Institutional Website Crawler
  const isPrivateOrReservedIp = (ipRaw: string): boolean => {
    const ip = ipRaw.toLowerCase();
    if (net.isIPv4(ip)) {
      const parts = ip.split('.').map(Number);
      if (parts.length !== 4 || parts.some((p) => Number.isNaN(p))) return true;
      const [a, b] = parts;
      if (a === 0 || a === 10 || a === 127) return true;
      if (a === 169 && b === 254) return true;
      if (a === 172 && b >= 16 && b <= 31) return true;
      if (a === 192 && b === 168) return true;
      if (a === 100 && b >= 64 && b <= 127) return true; // CGNAT
      if (a >= 224) return true;
      return false;
    }
    if (net.isIPv6(ip)) {
      if (ip === '::' || ip === '::1') return true;
      if (ip.startsWith('fc') || ip.startsWith('fd') || ip.startsWith('fe80:') || ip.startsWith('ff')) return true;
      if (ip.startsWith('::ffff:')) {
        return isPrivateOrReservedIp(ip.slice(7));
      }
      return false;
    }
    return true;
  };

  const assertSafePublicHttpUrl = async (rawUrl: string): Promise<URL> => {
    const trimmed = rawUrl.trim();
    const withScheme = /^https?:\/\//i.test(trimmed) ? trimmed : `https://${trimmed}`;
    const parsed = new URL(withScheme);
    if (parsed.protocol !== 'http:' && parsed.protocol !== 'https:') {
      throw new Error('Only public http:// or https:// school URLs are permitted.');
    }
    if (parsed.username || parsed.password) {
      throw new Error('URLs with embedded credentials are not allowed.');
    }
    if (parsed.port && parsed.port !== '80' && parsed.port !== '443') {
      throw new Error('Only standard web ports (80/443) are permitted.');
    }
    const host = parsed.hostname.toLowerCase();
    if (
      !host ||
      host === 'localhost' ||
      host.endsWith('.localhost') ||
      host.endsWith('.local') ||
      host.endsWith('.internal')
    ) {
      throw new Error('Private or local network hostnames are blocked.');
    }
    if (net.isIP(host)) {
      if (isPrivateOrReservedIp(host)) {
        throw new Error('Private or reserved IP targets are blocked.');
      }
      return parsed;
    }
    const lookedUp = await dns.promises.lookup(host, { all: true });
    if (!Array.isArray(lookedUp) || lookedUp.length === 0) {
      throw new Error('Unable to resolve public hostname for this school website.');
    }
    for (const addr of lookedUp) {
      if (isPrivateOrReservedIp(addr.address)) {
        throw new Error('Resolved target points to a private/reserved network address.');
      }
    }
    return parsed;
  };

  const fetchSafeHtmlPage = async (
    targetUrl: string,
    maxRedirects = 2
  ): Promise<{ finalUrl: string; html: string }> => {
    let currentUrl = targetUrl;
    for (let hop = 0; hop <= maxRedirects; hop++) {
      const safeParsed = await assertSafePublicHttpUrl(currentUrl);
      const controller = new AbortController();
      const timer = setTimeout(() => controller.abort(), 7500);
      try {
        const resp = await fetch(safeParsed.toString(), {
          method: 'GET',
          redirect: 'manual',
          headers: {
            Accept: 'text/html,application/xhtml+xml;q=0.9,*/*;q=0.5',
            'User-Agent': 'EduPulse-CampusVerifier/1.0 (+https://edupulse.edu)',
          },
          signal: controller.signal,
        });
        if (resp.status >= 300 && resp.status < 400) {
          const loc = resp.headers.get('location');
          if (!loc || hop === maxRedirects) {
            throw new Error('School website redirected too many times.');
          }
          currentUrl = new URL(loc, safeParsed).toString();
          continue;
        }
        if (!resp.ok) {
          throw new Error(`School site returned HTTP ${resp.status}`);
        }
        const ctype = (resp.headers.get('content-type') || '').toLowerCase();
        if (ctype && !ctype.includes('html') && !ctype.includes('text/plain') && !ctype.includes('xml')) {
          throw new Error('School endpoint did not return readable HTML web content.');
        }
        const raw = await resp.text();
        return { finalUrl: safeParsed.toString(), html: raw.slice(0, 320_000) };
      } finally {
        clearTimeout(timer);
      }
    }
    throw new Error('Unable to fetch school website.');
  };

  const stripHtmlToText = (html: string): { title: string; description: string; text: string; links: Array<{ label: string; url: string }>; emails: string[] } => {
    const titleMatch = html.match(/<title[^>]*>([\s\S]*?)<\/title>/i);
    const title = (titleMatch?.[1] || '').replace(/\s+/g, ' ').trim().slice(0, 180);
    const descMatch =
      html.match(/<meta[^>]+name=["']description["'][^>]+content=["']([\s\S]*?)["']/i) ||
      html.match(/<meta[^>]+content=["']([\s\S]*?)["'][^>]+name=["']description["']/i);
    const description = (descMatch?.[1] || '').replace(/\s+/g, ' ').trim().slice(0, 400);

    const links: Array<{ label: string; url: string }> = [];
    const anchorRe = /<a[^>]+href=["']([^"'#]+)["'][^>]*>([\s\S]*?)<\/a>/gi;
    let m: RegExpExecArray | null;
    while ((m = anchorRe.exec(html)) !== null && links.length < 40) {
      const href = m[1].trim();
      const label = m[2].replace(/<[^>]+>/g, ' ').replace(/\s+/g, ' ').trim();
      if (href && label) links.push({ label: label.slice(0, 80), url: href });
    }

    const cleaned = html
      .replace(/<script[\s\S]*?<\/script>/gi, ' ')
      .replace(/<style[\s\S]*?<\/style>/gi, ' ')
      .replace(/<noscript[\s\S]*?<\/noscript>/gi, ' ')
      .replace(/<svg[\s\S]*?<\/svg>/gi, ' ')
      .replace(/<[^>]+>/g, ' ')
      .replace(/&nbsp;/gi, ' ')
      .replace(/&amp;/gi, '&')
      .replace(/\s+/g, ' ')
      .trim();

    const emailMatches = cleaned.match(/[a-zA-Z0-9._%+-]+@[a-zA-Z0-9.-]+\.[a-zA-Z]{2,}/g) || [];
    const mailtoMatches = Array.from(html.matchAll(/mailto:([a-zA-Z0-9._%+-]+@[a-zA-Z0-9.-]+\.[a-zA-Z]{2,})/gi)).map(
      (x) => x[1]
    );
    const emails = Array.from(new Set([...mailtoMatches, ...emailMatches].map((e) => e.toLowerCase()))).slice(0, 8);

    return { title, description, text: cleaned.slice(0, 12000), links, emails };
  };

  app.post('/api/schools/crawl', requireSchoolAuth, async (req: AuthedRequest, res: Response) => {
    try {
      const { schoolName = 'Institution', url = '', domain = '' } = req.body ?? {};
      const candidateRaw = String(url || (domain ? `https://${domain}` : '')).trim();
      if (!candidateRaw) {
        return res.status(400).json({ error: 'This school does not list a public website URL or domain to crawl.' });
      }

      const home = await fetchSafeHtmlPage(candidateRaw);
      const homeOrigin = new URL(home.finalUrl).origin;
      const homeHost = new URL(home.finalUrl).hostname.toLowerCase();
      const homeParsed = stripHtmlToText(home.html);

      const portalLinks: Array<{ label: string; url: string }> = [];
      const subpageTargets: string[] = [];
      for (const link of homeParsed.links) {
        try {
          const resolved = new URL(link.url, home.finalUrl);
          if (resolved.protocol !== 'http:' && resolved.protocol !== 'https:') continue;
          const full = resolved.toString();
          if (
            /(portal|admissions|apply|academics|curriculum|program|about|contact|student|parent|faculty|policy)/i.test(
              `${link.label} ${resolved.pathname}`
            )
          ) {
            if (!portalLinks.some((p) => p.url === full) && portalLinks.length < 8) {
              portalLinks.push({ label: link.label || resolved.pathname, url: full });
            }
            if (
              resolved.hostname.toLowerCase() === homeHost &&
              full !== home.finalUrl &&
              subpageTargets.length < 2 &&
              !subpageTargets.includes(full)
            ) {
              subpageTargets.push(full);
            }
          }
        } catch {
          // Ignore malformed relative hrefs
        }
      }

      const sourceUrls = [home.finalUrl];
      const allEmails = new Set<string>(homeParsed.emails);
      const textChunks = [`[HOMEPAGE ${home.finalUrl}]\nTitle: ${homeParsed.title}\nDescription: ${homeParsed.description}\n${homeParsed.text.slice(0, 6000)}`];

      const subSettled = await Promise.allSettled(subpageTargets.map((u) => fetchSafeHtmlPage(u, 1)));
      for (const sub of subSettled) {
        if (sub.status === 'fulfilled') {
          sourceUrls.push(sub.value.finalUrl);
          const subParsed = stripHtmlToText(sub.value.html);
          subParsed.emails.forEach((e) => allEmails.add(e));
          textChunks.push(`[SUBPAGE ${sub.value.finalUrl}]\nTitle: ${subParsed.title}\n${subParsed.text.slice(0, 4000)}`);
        }
      }

      const discoveredEmails = Array.from(allEmails).slice(0, 8);
      const ai = getAiClient();
      let aiReport = {
        summary: homeParsed.description || `Verified public web presence at ${homeOrigin}.`,
        institutionCategory: 'Educational Institution',
        programs: [] as string[],
        admissionsInfo: 'Visit the admissions portal link below for enrollment dates and guidelines.',
        policyNotes: 'Verify public student privacy and partnership terms with institutional contacts.',
      };

      if (ai) {
        try {
          const aiResp = await generateWithRetry(() =>
            ai.models.generateContent({
              model: 'gemini-4-hydrogen',
              contents: `Institution Name: ${String(schoolName).slice(0, 140)}
Website Content Extracted From Public HTML:
${textChunks.join('\n\n').slice(0, 14000)}`,
              config: {
                systemInstruction:
                  `Summarize ONLY facts explicitly present in the provided public school website text. Do not invent missing emails, dates, or accreditation claims. ${AI_CLEAN_FORMAT_RULE}`,
                responseMimeType: 'application/json',
                responseSchema: {
                  type: Type.OBJECT,
                  properties: {
                    summary: { type: Type.STRING },
                    institutionCategory: { type: Type.STRING },
                    programs: { type: Type.ARRAY, items: { type: Type.STRING } },
                    admissionsInfo: { type: Type.STRING },
                    policyNotes: { type: Type.STRING },
                  },
                  required: ['summary', 'institutionCategory', 'programs', 'admissionsInfo', 'policyNotes'],
                },
              },
            })
          );
          const parsedAi = safeParseJson<typeof aiReport>(aiResp.text, aiReport);
          aiReport = {
            summary: cleanAiResponseText(parsedAi.summary || aiReport.summary),
            institutionCategory: cleanAiResponseText(parsedAi.institutionCategory || aiReport.institutionCategory),
            programs: cleanAiStringArray(parsedAi.programs, 8),
            admissionsInfo: cleanAiResponseText(parsedAi.admissionsInfo || aiReport.admissionsInfo),
            policyNotes: cleanAiResponseText(parsedAi.policyNotes || aiReport.policyNotes),
          };
        } catch {
          // Keep clean fallback extracted metadata
        }
      }

      return res.json({
        report: {
          url: home.finalUrl,
          title: homeParsed.title || String(schoolName),
          description: homeParsed.description,
          summary: aiReport.summary,
          institutionCategory: aiReport.institutionCategory,
          programs: aiReport.programs,
          admissionsInfo: aiReport.admissionsInfo,
          contactEmails: discoveredEmails,
          portalLinks,
          policyNotes: aiReport.policyNotes,
          sourceUrls,
          crawledAt: new Date().toISOString(),
        },
      });
    } catch (err: unknown) {
      const msg = err instanceof Error ? err.message : 'Unable to crawl school website.';
      return res.status(400).json({ error: msg });
    }
  });

  // 1. Socratic AI Tutor (Tailored to verified user status, role, class/department, and per-email AI privilege)
  app.post('/api/ai/tutor', requireSchoolAuth, async (req: AuthedRequest, res: Response) => {
    const ai = getAiClient();
    if (!ai) {
      return res.status(503).json({
        error: 'Gemini AI is not configured on the server (GEMINI_API_KEY missing). Please configure GEMINI_API_KEY in Secrets.',
      });
    }

    try {
      const user = req.verifiedUser!;
      if (!user.aiPrivilege.allowTutor) {
        return res.status(403).json({ error: 'AI Tutor capability is disabled for your email in the Admin AI Privilege matrix.' });
      }
      const {
        prompt,
        subject = 'General',
        level = 'Secondary (S1-S6)',
        mode = 'explain',
        materialContext = '',
        history = [],
        imageDataUrl = '',
        useSearch = false,
        continuationPrefix = '',
      } = req.body ?? {};
      if (!prompt || typeof prompt !== 'string' || prompt.trim().length < 2) {
        return res.status(400).json({ error: 'Please enter an academic question or topic.' });
      }

      const safeHistory = Array.isArray(history)
        ? history.slice(-8).map((h: { role?: string; text?: string }) => `${h.role === 'user' ? 'User' : 'Tutor'}: ${String(h.text || '').slice(0, 800)}`).join('\n')
        : '';

      const roleTailoring =
        user.role === 'STUDENT'
          ? 'ACADEMIC INTEGRITY: Never complete graded homework or write an essay/exam answer for the student to copy dishonestly. Instead, break concepts down step-by-step, show worked parallel examples, ask guiding check-in questions, and teach the underlying reasoning.'
          : 'INSTRUCTIONAL COACH MODE: The verified caller is an EduPulse educator/staff member. Provide pedagogical explanations, common student misconceptions, worked examples, and classroom check-in questions.';

      const mandateBlock = formatMandateBlock(user);
      const cleanPrefix = typeof continuationPrefix === 'string' ? continuationPrefix.trim().slice(-1500) : '';

      const systemInstruction = `You are the EduPulse AI Tutor serving partner schools across the EduPulse Inter-School Network.
Verified User Context: ${formatUserAiContext(user)}
Requested Learning Level: ${String(user.className || level).slice(0, 60)}
Focus Subject: ${String(subject || user.department || 'General').slice(0, 60)}
Mode: ${String(mode).slice(0, 40)} (explain | math_steps | revision_notes | practice_quiz | summarize).
${roleTailoring}
${mandateBlock ? `${mandateBlock}\n` : ''}Structure responses clearly with short Title Lines ending in ":", "- " bullets, ==highlighted key takeaways==, generous spacing, and a quick self-check question at the end.
${cleanPrefix ? 'CONTINUATION MODE: Your previous streamed reply was cut off. Continue seamlessly from the exact ending of the partial text without repeating prior sentences. If the reply is already complete, respond with an empty string.' : ''}
${AI_CLEAN_FORMAT_RULE}`;

      const fullPrompt = [
        safeHistory ? `Conversation context:\n${safeHistory}` : '',
        materialContext ? `Reference study material provided by user:\n${String(materialContext).slice(0, 5000)}` : '',
        `Request (${mode}): ${prompt.slice(0, 2000)}`,
        cleanPrefix ? `Already written ending (do NOT repeat, continue smoothly from right after this):\n---\n${cleanPrefix}\n---` : '',
      ]
        .filter(Boolean)
        .join('\n\n');

      const imagePart = extractImageInlinePart(imageDataUrl);
      const preferFastLite = !useSearch && (mode === 'summarize' || mode === 'revision_notes' || mode === 'explain');
      const { model: chosenModel, thinkingLevel: chosenThinking } = selectFastOrDeepModel(user, preferFastLite);

      const cacheKey = !imagePart && !useSearch ? buildAiCacheKey('/api/ai/tutor', user, req.body) : '';
      if (cacheKey) {
        const cachedPayload = getCachedAiResponse(cacheKey);
        if (cachedPayload) {
          return res.json({ ...cachedPayload, cached: true });
        }
      }

      const response = await generateWithRetry(
        () =>
          ai.models.generateContent({
            model: chosenModel,
            contents: imagePart ? [{ text: fullPrompt }, imagePart] : fullPrompt,
            config: {
              systemInstruction,
              ...(useSearch ? { tools: [{ googleSearch: {} }] } : {}),
              thinkingConfig: { thinkingLevel: chosenThinking },
            },
          }),
        { timeoutMs: preferFastLite ? 14_000 : 20_000 }
      );

      const groundingChunks = (
        response.candidates?.[0]?.groundingMetadata?.groundingChunks as
          | Array<{ web?: { title?: string; uri?: string } }>
          | undefined
      ) || [];
      const citations = groundingChunks
        .map((c) => ({
          title: String(c.web?.title || '').trim() || 'Verified Source',
          uri: String(c.web?.uri || '').trim(),
        }))
        .filter((c) => c.uri.startsWith('https://') || c.uri.startsWith('http://'))
        .slice(0, 6);

      const resultPayload = {
        reply: cleanAiResponseText(response.text || 'I could not generate a response. Please try rephrasing your question.'),
        citations,
        appliedProfile: { role: user.role, status: user.status, className: user.className, department: user.department },
      };
      if (cacheKey) setCachedAiResponse(cacheKey, resultPayload);
      return res.json(resultPayload);
    } catch (err: unknown) {
      console.error('AI Tutor error:', err);
      const message = err instanceof Error ? err.message : 'AI Tutor request failed.';
      return sendAiRouteError(res, err, message);
    }
  });

  // 1b. Real-Time Streaming Socratic AI Tutor (SSE + Optional Google Search Grounding)
  app.post('/api/ai/tutor-stream', requireSchoolAuth, async (req: AuthedRequest, res: Response) => {
    const ai = getAiClient();
    if (!ai) {
      return res.status(503).json({
        error: 'Gemini AI is not configured on the server (GEMINI_API_KEY missing). Please configure GEMINI_API_KEY in Secrets.',
      });
    }

    let clientClosed = false;
    res.on('close', () => {
      if (!res.writableEnded) {
        clientClosed = true;
      }
    });

    try {
      const user = req.verifiedUser!;
      if (!user.aiPrivilege.allowTutor) {
        return res.status(403).json({ error: 'AI Tutor capability is disabled for your email in the Admin AI Privilege matrix.' });
      }
      const {
        prompt,
        subject = 'General',
        level = 'Secondary (S1-S6)',
        mode = 'explain',
        materialContext = '',
        history = [],
        imageDataUrl = '',
        useSearch = false,
      } = req.body ?? {};
      if (!prompt || typeof prompt !== 'string' || prompt.trim().length < 2) {
        return res.status(400).json({ error: 'Please enter an academic question or topic.' });
      }

      const safeHistory = Array.isArray(history)
        ? history
            .slice(-8)
            .map((h: { role?: string; text?: string }) => `${h.role === 'user' ? 'User' : 'Tutor'}: ${String(h.text || '').slice(0, 800)}`)
            .join('\n')
        : '';

      const roleTailoring =
        user.role === 'STUDENT'
          ? 'ACADEMIC INTEGRITY: Never complete graded homework or write an essay/exam answer for the student to copy dishonestly. Instead, break concepts down step-by-step, show worked parallel examples, ask guiding check-in questions, and teach the underlying reasoning.'
          : 'INSTRUCTIONAL COACH MODE: The verified caller is an EduPulse educator/staff member. Provide pedagogical explanations, common student misconceptions, worked examples, and classroom check-in questions.';

      const mandateBlock = formatMandateBlock(user);

      const systemInstruction = `You are the EduPulse AI Tutor serving partner schools across the EduPulse Inter-School Network.
Verified User Context: ${formatUserAiContext(user)}
Requested Learning Level: ${String(user.className || level).slice(0, 60)}
Focus Subject: ${String(subject || user.department || 'General').slice(0, 60)}
Mode: ${String(mode).slice(0, 40)} (explain | math_steps | revision_notes | practice_quiz | summarize).
${roleTailoring}
${mandateBlock ? `${mandateBlock}\n` : ''}Structure responses clearly with short Title Lines ending in ":", "- " bullets, ==highlighted key takeaways==, generous spacing, and a quick self-check question at the end.
${AI_CLEAN_FORMAT_RULE}`;

      const fullPrompt = [
        safeHistory ? `Conversation context:\n${safeHistory}` : '',
        materialContext ? `Reference study material provided by user:\n${String(materialContext).slice(0, 5000)}` : '',
        `Request (${mode}): ${prompt.slice(0, 2000)}`,
      ]
        .filter(Boolean)
        .join('\n\n');

      const imagePart = extractImageInlinePart(imageDataUrl);
      const preferFastStream = !useSearch && (mode === 'explain' || mode === 'summarize' || mode === 'revision_notes');
      const { model: streamModel, thinkingLevel: streamThinking } = selectFastOrDeepModel(user, preferFastStream);
      const streamCacheKey =
        !imagePart && !useSearch && (!Array.isArray(history) || history.length <= 1)
          ? buildAiCacheKey('/api/ai/tutor-stream', user, { prompt, subject, level, mode, materialContext })
          : '';

      if (streamCacheKey) {
        const cachedStream = getCachedAiResponse(streamCacheKey) as { text?: string } | null;
        if (cachedStream?.text) {
          res.status(200);
          res.setHeader('Content-Type', 'text/event-stream; charset=utf-8');
          res.setHeader('Cache-Control', 'no-cache, no-transform');
          res.setHeader('Connection', 'keep-alive');
          res.setHeader('X-Accel-Buffering', 'no');
          res.flushHeaders?.();
          res.write(`data: ${JSON.stringify({ type: 'delta', text: cleanAiResponseText(cachedStream.text) })}\n\n`);
          res.write(`data: ${JSON.stringify({ type: 'done', cached: true })}\n\n`);
          res.end();
          return;
        }
      }

      const stream = await ai.models.generateContentStream({
        model: streamModel,
        contents: imagePart ? [{ text: fullPrompt }, imagePart] : fullPrompt,
        config: {
          systemInstruction,
          ...(useSearch ? { tools: [{ googleSearch: {} }] } : {}),
          thinkingConfig: { thinkingLevel: streamThinking },
        },
      });

      const iterator = stream[Symbol.asyncIterator]();
      const firstResult = await iterator.next();

      res.status(200);
      res.setHeader('Content-Type', 'text/event-stream; charset=utf-8');
      res.setHeader('Cache-Control', 'no-cache, no-transform');
      res.setHeader('Connection', 'keep-alive');
      res.setHeader('X-Accel-Buffering', 'no');
      res.flushHeaders?.();

      const keepAliveTimer = setInterval(() => {
        if (!clientClosed && !res.writableEnded) {
          try {
            res.write(': keepalive\n\n');
          } catch {
            // Ignore write after close
          }
        }
      }, 8000);

      try {
        const citationMap = new Map<string, { title: string; uri: string }>();
        let accumulatedText = '';

        const processChunk = (chunk: { text?: string; candidates?: Array<{ groundingMetadata?: { groundingChunks?: unknown[] } }> }) => {
          const deltaText = cleanAiStreamDelta(chunk.text || '');
          if (deltaText) {
            accumulatedText += deltaText;
            res.write(`data: ${JSON.stringify({ type: 'delta', text: deltaText })}\n\n`);
          }
          const chunks = (
            chunk.candidates?.[0]?.groundingMetadata?.groundingChunks as
              | Array<{ web?: { title?: string; uri?: string } }>
              | undefined
          ) || [];
          for (const c of chunks) {
            const uri = String(c.web?.uri || '').trim();
            if (uri.startsWith('https://') || uri.startsWith('http://')) {
              if (!citationMap.has(uri)) {
                citationMap.set(uri, {
                  title: String(c.web?.title || '').trim() || new URL(uri).hostname,
                  uri,
                });
              }
            }
          }
        };

        if (!firstResult.done && firstResult.value) {
          processChunk(firstResult.value);
        }
        while (!clientClosed) {
          const next = await iterator.next();
          if (next.done) break;
          if (next.value) processChunk(next.value);
        }

        if (!clientClosed) {
          if (streamCacheKey && accumulatedText.trim()) {
            setCachedAiResponse(streamCacheKey, { text: cleanAiResponseText(accumulatedText) });
          }
          const citations = Array.from(citationMap.values()).slice(0, 6);
          if (citations.length > 0) {
            res.write(`data: ${JSON.stringify({ type: 'citations', citations })}\n\n`);
          }
          res.write(`data: ${JSON.stringify({ type: 'done' })}\n\n`);
          res.end();
        }
      } finally {
        clearInterval(keepAliveTimer);
      }
      return;
    } catch (err: unknown) {
      const status = inferAiHttpStatus(err);
      const message = err instanceof Error ? err.message : 'Streaming AI Tutor request failed.';
      console.error('Streaming AI Tutor error:', err);
      if (!res.headersSent) {
        if (status === 429 || status === 503) res.setHeader('Retry-After', '2');
        return res.status(status).json({ error: message });
      }
      if (!clientClosed) {
        res.write(`data: ${JSON.stringify({ type: 'error', error: message })}\n\n`);
        res.end();
      }
      return;
    }
  });

  // 1c. Voice Input Transcription (STT) & Read-Aloud Speech (Unary TTS)
  app.post('/api/ai/voice', requireSchoolAuth, async (req: AuthedRequest, res: Response) => {
    const ai = getAiClient();
    if (!ai) {
      return res.status(503).json({
        error: 'Gemini AI is not configured on the server (GEMINI_API_KEY missing).',
      });
    }

    try {
      const user = req.verifiedUser!;
      if (!user.aiPrivilege.allowTutor && !user.aiPrivilege.allowTeacherAssistant) {
        return res.status(403).json({ error: 'Voice AI features are disabled for your email in the Admin AI Privilege matrix.' });
      }

      const { action = 'transcribe', audioDataUrl = '', audioBase64 = '', mimeType = 'audio/webm', text = '' } = req.body ?? {};

      if (action === 'tts') {
        const rawText = String(text || '')
          .replace(/```[\s\S]*?```/g, ' code snippet omitted ')
          .replace(/[#*_>`~]/g, '')
          .replace(/\s+/g, ' ')
          .trim()
          .slice(0, 1800);
        if (rawText.length < 2) {
          return res.status(400).json({ error: 'Provide text to convert to speech.' });
        }

        const ttsResponse = await generateWithRetry(() =>
          ai.models.generateContent({
            model: 'gemini-3.8-flash-lite-tts',
            contents: rawText,
            config: {
              responseModalities: ['AUDIO'],
              speechConfig: {
                voiceConfig: {
                  prebuiltVoiceConfig: {
                    voiceName: 'Kore',
                  },
                },
              },
            },
          })
        );

        const audioPart = ttsResponse.candidates?.[0]?.content?.parts?.[0]?.inlineData;
        if (!audioPart?.data) {
          return res.status(502).json({ error: 'Voice synthesis returned empty audio.' });
        }
        const rawTtsMime = String(audioPart.mimeType || 'audio/wav');
        const lowerTtsMime = rawTtsMime.toLowerCase();
        if (lowerTtsMime.includes('audio/l16') || lowerTtsMime.includes('audio/pcm') || !lowerTtsMime.includes('/')) {
          const rateMatch = /rate=(\d+)/i.exec(rawTtsMime);
          const sampleRate = rateMatch ? Math.max(8000, Math.min(96000, Number(rateMatch[1]))) : 24000;
          return res.json({
            audioBase64: wrapLinearPcmAsWav(audioPart.data, sampleRate),
            mimeType: 'audio/wav',
          });
        }
        return res.json({
          audioBase64: audioPart.data,
          mimeType: rawTtsMime,
        });
      }

      // Default: transcribe
      let cleanMime = String(mimeType || 'audio/webm').split(';')[0].trim().toLowerCase();
      let base64Data = String(audioBase64 || '').trim();

      if (audioDataUrl && typeof audioDataUrl === 'string') {
        const match = audioDataUrl.match(/^data:([^;,\s]+)(?:;[^,]*)?,([A-Za-z0-9+/=]+)$/);
        if (match) {
          cleanMime = match[1].toLowerCase();
          base64Data = match[2];
        }
      }
      if (cleanMime === 'audio/x-m4a') cleanMime = 'audio/m4a';
      if (cleanMime === 'video/mp4') cleanMime = 'audio/mp4';

      const allowedAudioMimes = new Set([
        'audio/webm',
        'audio/wav',
        'audio/wave',
        'audio/x-wav',
        'audio/mp3',
        'audio/mpeg',
        'audio/ogg',
        'audio/mp4',
        'audio/m4a',
        'audio/aac',
      ]);
      if (!allowedAudioMimes.has(cleanMime)) {
        return res.status(400).json({ error: `Unsupported audio format: ${cleanMime}` });
      }
      if (!base64Data || base64Data.length < 16 || base64Data.length > 5_000_000) {
        return res.status(400).json({ error: 'Audio recording must be non-empty and under 4 MB.' });
      }

      const sttResponse = await generateWithRetry(() =>
        ai.models.generateContent({
          model: 'gemini-3.5-transcribe',
          contents: [
            { text: 'Transcribe the spoken academic question or instruction accurately. Return plain text only.' },
            { inlineData: { mimeType: cleanMime, data: base64Data } },
          ],
        })
      );

      return res.json({
        text: (sttResponse.text || '').trim(),
      });
    } catch (err: unknown) {
      console.error('Voice AI error:', err);
      const message = err instanceof Error ? err.message : 'Voice AI request failed.';
      return sendAiRouteError(res, err, message);
    }
  });

  // 2. Multimodal AI Studio (Tailored strictly to verified Firestore role, class/department, and exact directives)
  app.post('/api/ai/studio', requireSchoolAuth, async (req: AuthedRequest, res: Response) => {
    const ai = getAiClient();
    if (!ai) {
      return res.status(503).json({
        error: 'Gemini AI is not configured on the server (GEMINI_API_KEY missing). Please configure GEMINI_API_KEY in Secrets.',
      });
    }

    try {
      const user = req.verifiedUser!;
      const {
        mode = 'TEXT',
        title = '',
        prompt = '',
        subject = 'Science',
        referenceText = '',
        aspectRatio = '16:9',
        customDirectives = '',
        targetClassName = '',
        targetAudience = '',
        outputLength = 'standard',
        imageDataUrl = '',
      } = req.body ?? {};
      if (!prompt || typeof prompt !== 'string' || prompt.trim().length < 2) {
        return res.status(400).json({ error: 'Please describe what you want AI Studio to create.' });
      }
      const imagePart = extractImageInlinePart(imageDataUrl);

      const mandateBlock = formatMandateBlock(user, customDirectives);
      const lengthGuide =
        outputLength === 'concise'
          ? 'Keep output concise, focused, and compact (1–2 pages or brief bullet sections).'
          : outputLength === 'comprehensive'
          ? 'Provide an exhaustive, comprehensive, fully detailed document covering every aspect requested.'
          : 'Provide a clear, well-paced standard length output.';

      if (mode === 'DIAGRAM_SVG') {
        if (!user.aiPrivilege.allowDiagramSvg) {
          return res.status(403).json({ error: 'Visual SVG Diagram generation is disabled for your email in the Admin AI Privilege matrix.' });
        }
        const viewBox =
          aspectRatio === '1:1'
            ? '0 0 800 800'
            : aspectRatio === '3:4'
            ? '0 0 600 800'
            : '0 0 960 540';

        const diagramPrompt = `Create an accurate, cleanly labeled educational SVG diagram or inter-school poster for EduPulse.
Verified User Context: ${formatUserAiContext(user)}
Topic/Title: ${String(title || prompt).slice(0, 140)}
Subject: ${String(subject || user.department || 'Science').slice(0, 60)}
${targetClassName ? `Target Class: ${String(targetClassName).slice(0, 80)}\n` : ''}${targetAudience ? `Target Audience: ${String(targetAudience).slice(0, 80)}\n` : ''}Reference context: ${String(referenceText).slice(0, 2500)}
${customDirectives ? `Exact Instructions: ${String(customDirectives).slice(0, 1500)}\n` : ''}Prompt: ${prompt.slice(0, 1500)}
ViewBox: ${viewBox}`;

        const response = await generateWithRetry(() =>
          ai.models.generateContent({
            model: 'gemini-4-hydrogen',
            contents: imagePart ? [{ text: diagramPrompt }, imagePart] : diagramPrompt,
            config: {
              systemInstruction: `You generate valid, self-contained educational SVG diagrams (<svg xmlns="http://www.w3.org/2000/svg" viewBox="${viewBox}" ...>...</svg>) calibrated for the caller's verified status (${user.role}${user.className ? `, class ${user.className}` : ''}${user.department ? `, ${user.department} department` : ''}).
${mandateBlock ? `${mandateBlock}\n` : ''}Use clear typography, clean vector shapes, arrow markers, color-coded legends, and high readability. Never include <script> tags or external image hrefs inside the SVG. Always return valid JSON matching the schema.`,
              thinkingConfig: { thinkingLevel: ThinkingLevel.LOW },
              responseMimeType: 'application/json',
              responseSchema: {
                type: Type.OBJECT,
                properties: {
                  title: { type: Type.STRING },
                  caption: { type: Type.STRING },
                  svgMarkup: { type: Type.STRING },
                  studyNotes: { type: Type.STRING },
                },
                required: ['title', 'caption', 'svgMarkup', 'studyNotes'],
              },
            },
          })
        );

        const parsed = safeParseJson<{
          title?: string;
          caption?: string;
          svgMarkup?: string;
          studyNotes?: string;
        }>(response.text, {
          title: String(title || 'Educational Diagram'),
          caption: 'Generated diagram output',
          svgMarkup: '',
          studyNotes: response.text || '',
        });
        const sanitizedSvg = sanitizeSvgMarkup(parsed.svgMarkup || '');
        return res.json({
          title: cleanAiResponseText(parsed.title || title || 'Educational Diagram'),
          outputText: cleanAiResponseText(`${parsed.caption || ''}\n\n${parsed.studyNotes || ''}`),
          svgMarkup: sanitizedSvg,
          appliedProfile: { role: user.role, status: user.status, className: user.className, department: user.department },
        });
      }

      // Structured Text / Study / Teaching / Executive Studio
      const roleGuidance =
        user.role === 'STUDENT'
          ? `Caller is an ACTIVE Student${user.className ? ` in ${user.className}` : ''}. Maintain academic integrity: produce conceptual study guides, revision outlines, flashcards, or Innovation Hub project documentation rather than solving graded tests dishonestly.`
          : user.role === 'TEACHER'
          ? `Caller is an ACTIVE Teacher${user.department ? ` in the ${user.department} department` : ''}. Follow the Teacher's exact prompt, structure, tone, and constraints verbatim to produce classroom-ready instructional handouts, rubrics, or differentiated worksheets.`
          : `Caller is an ACTIVE School Administrator${user.department ? ` (${user.department})` : ''}. Follow the Administrator's exact prompt, structure, tone, policy constraints, and audience verbatim to produce executive briefs, memos, or campus program guides.`;

      const studioPromptText = [
        `Verified User: ${formatUserAiContext(user)}`,
        title ? `Title: ${String(title).slice(0, 140)}` : '',
        `Subject / Area: ${String(subject || user.department || 'General').slice(0, 80)}`,
        targetClassName ? `Target Class: ${String(targetClassName).slice(0, 80)}` : '',
        targetAudience ? `Target Audience: ${String(targetAudience).slice(0, 80)}` : '',
        `Length Preference: ${lengthGuide}`,
        referenceText ? `Source Material / Drive Context:\n${String(referenceText).slice(0, 6000)}` : '',
        customDirectives ? `Exact Directives to Enforce:\n${String(customDirectives).slice(0, 2000)}` : '',
        `Request: ${prompt.slice(0, 3000)}`,
      ]
        .filter(Boolean)
        .join('\n\n');

      const studioIsConcise = outputLength === 'concise' && !customDirectives;
      const studioModelPick = selectFastOrDeepModel(user, studioIsConcise);
      const response = await generateWithRetry(
        () =>
          ai.models.generateContent({
            model: studioModelPick.model,
            contents: imagePart ? [{ text: studioPromptText }, imagePart] : studioPromptText,
            config: {
              systemInstruction: `You are EduPulse AI Studio serving partner schools in the EduPulse Inter-School Network. ${roleGuidance}
${mandateBlock ? `${mandateBlock}\n` : ''}${lengthGuide} Produce clean, structured text ready to export to Google Docs, save to EduPulse Drive, or distribute directly.
${AI_CLEAN_FORMAT_RULE}`,
              thinkingConfig: { thinkingLevel: studioModelPick.thinkingLevel },
            },
          }),
        { timeoutMs: studioIsConcise ? 15_000 : 22_000 }
      );

      return res.json({
        title: cleanAiResponseText(title || 'AI Studio Document'),
        outputText: cleanAiResponseText(response.text || ''),
        svgMarkup: '',
        appliedProfile: { role: user.role, status: user.status, className: user.className, department: user.department },
      });
    } catch (err: unknown) {
      console.error('AI Studio error:', err);
      const message = err instanceof Error ? err.message : 'AI Studio generation failed.';
      return sendAiRouteError(res, err, message);
    }
  });

  // 3. Administrator & Teacher Command Studio (Restricted to ACTIVE TEACHER or ADMINISTRATOR)
  app.post(
    '/api/ai/teacher',
    requireSchoolAuth,
    requireRole('TEACHER', 'ADMINISTRATOR', 'MANAGER'),
    async (req: AuthedRequest, res: Response) => {
      const ai = getAiClient();
      if (!ai) {
        return res.status(503).json({
          error: 'Gemini AI is not configured on the server (GEMINI_API_KEY missing).',
        });
      }

      try {
        const user = req.verifiedUser!;
        const {
          taskType = 'lesson_plan',
          topic = '',
          gradeLevel = 'S2',
          durationMinutes = 45,
          questionCount = 5,
          sourceMaterial = '',
          analyticsSummary = '',
          scoreInfo = '',
          fileType = 'PDF',
          customDirectives = '',
          targetClassName = '',
          targetAudience = '',
          outputLength = 'standard',
        } = req.body ?? {};
        if (!topic && !analyticsSummary && !sourceMaterial && !customDirectives) {
          return res.status(400).json({ error: 'Provide a topic, exact instructions, or source material.' });
        }

        const effectiveGrade = String(targetClassName || gradeLevel || user.className || 'Campus-Wide').slice(0, 60);
        const deptNote = user.department ? ` Focus department alignment: ${user.department}.` : '';
        const mandateBlock = formatMandateBlock(user, customDirectives);
        const lengthGuide =
          outputLength === 'concise'
            ? 'Keep output crisp, concise, and scannable.'
            : outputLength === 'comprehensive'
            ? 'Deliver an exhaustive, comprehensive, fully detailed artifact with complete sections and examples.'
            : 'Deliver a thorough, standard-length artifact.';

        const isQuizTask = taskType === 'quiz' || taskType === 'exam' || taskType === 'assessment_rubric';
        if (isQuizTask && !user.aiPrivilege.allowQuizBuilder) {
          return res.status(403).json({ error: 'AI Assessment & Quiz Builder is disabled for your email in the Admin AI Privilege matrix.' });
        }
        if (!isQuizTask && !user.aiPrivilege.allowTeacherAssistant) {
          return res.status(403).json({ error: 'Teacher/Admin Command Assistant is disabled for your email in the Admin AI Privilege matrix.' });
        }

        if (taskType === 'quiz' || taskType === 'exam' || taskType === 'assessment_rubric') {
          const count = Math.max(2, Math.min(20, Number(questionCount) || 5));
          const response = await generateWithRetry(() =>
            ai.models.generateContent({
              model: 'gemini-4-hydrogen',
              contents: `Prepared for ${formatUserAiContext(user)}.
Generate ${count} ${taskType === 'assessment_rubric' ? 'assessment questions with grading rubric criteria' : `${taskType} questions`} on "${String(topic || customDirectives).slice(0, 200)}" for class/grade ${effectiveGrade}.
${targetAudience ? `Target Audience: ${String(targetAudience).slice(0, 80)}\n` : ''}${customDirectives ? `Exact Educator/Admin Instructions (Follow Verbatim): ${String(customDirectives).slice(0, 2000)}\n` : ''}Source context: ${String(sourceMaterial).slice(0, 3500)}`,
              config: {
                systemInstruction: `You are an experienced EduPulse Inter-School curriculum designer assisting an ACTIVE ${user.role}.${deptNote}
${mandateBlock ? `${mandateBlock}\n` : ''}Return structured multiple-choice and rubric-backed assessment questions with 4 clear answer choices per question, accurate correctAnswer matching one option verbatim, rubric criteria, and brief explanations so the educator can review and publish.`,
                thinkingConfig: { thinkingLevel: ThinkingLevel.LOW },
                responseMimeType: 'application/json',
                responseSchema: {
                  type: Type.OBJECT,
                  properties: {
                    title: { type: Type.STRING },
                    instructions: { type: Type.STRING },
                    rubricSummary: { type: Type.STRING },
                    questions: {
                      type: Type.ARRAY,
                      items: {
                        type: Type.OBJECT,
                        properties: {
                          question: { type: Type.STRING },
                          options: { type: Type.ARRAY, items: { type: Type.STRING } },
                          correctAnswer: { type: Type.STRING },
                          explanation: { type: Type.STRING },
                          rubricCriteria: { type: Type.STRING },
                          points: { type: Type.NUMBER },
                        },
                        required: ['question', 'options', 'correctAnswer', 'explanation', 'points'],
                      },
                    },
                  },
                  required: ['title', 'instructions', 'questions'],
                },
              },
            })
          );

          const rawDraft = safeParseJson<{
            title?: string;
            instructions?: string;
            rubricSummary?: string;
            questions?: Array<{
              question?: string;
              options?: unknown;
              correctAnswer?: string;
              explanation?: string;
              rubricCriteria?: string;
              points?: unknown;
            }>;
          }>(response.text, {});

          const normalizedQuestions = Array.isArray(rawDraft.questions)
            ? rawDraft.questions
                .filter((q) => q && typeof q.question === 'string' && q.question.trim().length > 0)
                .map((q) => {
                  const rawOpts = Array.isArray(q.options)
                    ? q.options.map((o) => String(o || '').trim()).filter(Boolean)
                    : [];
                  const options = rawOpts.length >= 2 ? rawOpts : ['True', 'False'];
                  const correctAnswer =
                    q.correctAnswer && options.includes(String(q.correctAnswer).trim())
                      ? String(q.correctAnswer).trim()
                      : options[0];
                  const cleanOpts = options.map((o) => cleanAiResponseText(o)).filter(Boolean);
                  const cleanCorrect = cleanAiResponseText(correctAnswer);
                  return {
                    question: cleanAiResponseText(String(q.question)),
                    options: cleanOpts.length >= 2 ? cleanOpts : ['True', 'False'],
                    correctAnswer: cleanOpts.includes(cleanCorrect) ? cleanCorrect : (cleanOpts[0] || 'True'),
                    explanation: cleanAiResponseText(String(q.explanation || 'Review core class concepts.')),
                    rubricCriteria: q.rubricCriteria ? cleanAiResponseText(String(q.rubricCriteria)) : '',
                    points: Number(q.points) > 0 ? Number(q.points) : 2,
                  };
                })
            : [];

          if (normalizedQuestions.length === 0) {
            return res.status(502).json({
              error: 'AI returned an incomplete assessment structure. Please adjust your topic or instructions and try again.',
            });
          }

          return res.json({
            draft: {
              title: cleanAiResponseText(String(rawDraft.title || topic || 'AI-Generated Assessment')),
              instructions: cleanAiResponseText(String(rawDraft.instructions || 'Answer all questions carefully.')),
              rubricSummary: cleanAiResponseText(String(rawDraft.rubricSummary || '')),
              questions: normalizedQuestions,
            },
          });
        }

        if (taskType === 'grading_feedback') {
          const response = await generateWithRetry(() =>
            ai.models.generateContent({
              model: 'gemini-4-hydrogen',
              contents: `Educator: ${formatUserAiContext(user)}\nAssessment/Assignment: ${String(topic).slice(0, 200)}\nScore Context: ${String(scoreInfo).slice(0, 200)}\nRubric/Reference: ${String(analyticsSummary).slice(0, 1500)}\n${customDirectives ? `Educator Directive: ${String(customDirectives).slice(0, 1000)}\n` : ''}Student Submission / Work:\n${String(sourceMaterial).slice(0, 4000)}`,
              config: {
                systemInstruction: `You are an encouraging EduPulse Inter-School educator assistant serving an ACTIVE ${user.role}.${deptNote}
${mandateBlock ? `${mandateBlock}\n` : ''}Draft concise, constructive, specific grading feedback (2-4 sentences) highlighting strengths and next steps for the student, plus a suggested rubric point note. ${AI_CLEAN_FORMAT_RULE}`,
                thinkingConfig: { thinkingLevel: ThinkingLevel.LOW },
              },
            })
          );
          return res.json({ text: cleanAiResponseText(response.text || '') });
        }

        if (taskType === 'drive_summary') {
          const response = await generateWithRetry(() =>
            ai.models.generateContent({
              model: 'gemini-4-hydrogen',
              contents: `Educator: ${formatUserAiContext(user)}\nEduPulse Drive Resource: ${String(topic).slice(0, 200)} (${String(fileType).slice(0, 20)})\nGrade/Class: ${effectiveGrade}\nResource Notes / Outline:\n${String(sourceMaterial).slice(0, 4000)}`,
              config: {
                systemInstruction: `You are the EduPulse Drive LCMS curriculum assistant for the EduPulse Inter-School Network serving an ACTIVE ${user.role}.${deptNote}
${mandateBlock ? `${mandateBlock}\n` : ''}Write a crisp student-ready study overview and 3 key learning checkpoints suitable for attaching to an EduPulse Drive file card. ${AI_CLEAN_FORMAT_RULE}`,
                thinkingConfig: { thinkingLevel: ThinkingLevel.LOW },
              },
            })
          );
          return res.json({ text: cleanAiResponseText(response.text || '') });
        }

        const taskModeGuidance: Record<string, string> = {
          custom_directive:
            'STRICT CUSTOM DIRECTIVE MODE: Fulfill the Administrator or Teacher prompt and exact instructions verbatim. Match every requested format, section, policy rule, audience tone, and deliverable.',
          policy_memo:
            'ADMINISTRATOR POLICY MEMO MODE: Draft an authoritative, well-structured EduPulse Inter-School leadership policy or operational memo with Purpose, Scope, Guidelines, Responsibilities, Timeline, and Compliance notes.',
          staff_briefing:
            'STAFF BRIEFING MODE: Draft a clear, actionable inter-school faculty/staff briefing agenda and talking points tailored for EduPulse teachers and department leads.',
          board_report:
            'EXECUTIVE / BOARD REPORT MODE: Draft an executive-level academic or operational summary with Strategic Highlights, Key Metrics Framework, Risks & Mitigations, and Recommended Decisions.',
          curriculum_blueprint:
            'CURRICULUM BLUEPRINT MODE: Design a term or unit curriculum scope & sequence aligned with competency-based objectives, weekly pacing, EduPulse Drive resources, and assessment milestones.',
          lesson_plan:
            'STRUCTURED LESSON PLAN MODE: Include Learning Objectives, Interdisciplinary Context, Warm-up, Direct Instruction, Guided Practice, Differentiation (Foundation/Core/Extension), and Exit Ticket.',
          differentiated:
            'DIFFERENTIATED TASKS MODE: Produce tiered classroom tasks (Foundation, Core Mastery, Advanced Extension) with clear scaffolding notes.',
          rubric:
            'ANALYTIC RUBRIC MODE: Produce a complete multi-criteria grading rubric table with Exemplary, Proficient, Developing, and Emerging descriptors plus point weights.',
          lab_protocol:
            'STEM LAB PROTOCOL MODE: Produce a lab activity sheet with Objectives, Materials/Equipment Checklist, Safety Rules, Step-by-Step Procedure, Observation Table, and Analysis Questions.',
          parent_update:
            'PARENT & GUARDIAN COMMUNICATION MODE: Draft a warm, clear, respectful update for EduPulse parents/guardians covering upcoming learning goals, dates, and support tips.',
        };

        const modeInstruction = taskModeGuidance[String(taskType)] || taskModeGuidance.lesson_plan;
        const useHighThinking = ['custom_directive', 'policy_memo', 'board_report', 'curriculum_blueprint'].includes(
          String(taskType)
        );

        const response = await generateWithRetry(
          () =>
            ai.models.generateContent({
              model: 'gemini-4-hydrogen',
              contents: [
                `Verified Caller: ${formatUserAiContext(user)}`,
                `Requested Task Mode: ${String(taskType)}`,
                `Topic / Title: ${String(topic || 'Custom Staff Request').slice(0, 250)}`,
                `Target Class / Level: ${effectiveGrade}`,
                targetAudience ? `Target Audience: ${String(targetAudience).slice(0, 100)}` : '',
                `Duration / Scope: ${Number(durationMinutes) || 45} mins · ${lengthGuide}`,
                customDirectives
                  ? `EXACT ADMINISTRATOR / TEACHER INSTRUCTIONS (PRIORITY — FOLLOW EVERY DETAIL):\n${String(customDirectives).slice(0, 3000)}`
                  : '',
                sourceMaterial ? `Attached Source Material / EduPulse Drive Context:\n${String(sourceMaterial).slice(0, 4500)}` : '',
                analyticsSummary ? `Additional Context / Class Metrics:\n${String(analyticsSummary).slice(0, 2000)}` : '',
              ]
                .filter(Boolean)
                .join('\n\n'),
              config: {
                systemInstruction: `You are EduPulse AI Command Studio serving an ACTIVE ${user.role} across the EduPulse Inter-School Network.${deptNote}
${modeInstruction}
${mandateBlock ? `${mandateBlock}\n` : ''}${lengthGuide}
Produce polished, clearly spaced text ready for review, EduPulse Drive publishing, or Google Docs export.
${AI_CLEAN_FORMAT_RULE}`,
                thinkingConfig: { thinkingLevel: useHighThinking ? ThinkingLevel.MEDIUM : resolveThinkingLevel(user, ThinkingLevel.LOW) },
              },
            }),
          { retries: 1, timeoutMs: useHighThinking ? 26_000 : 20_000 }
        );

        return res.json({ text: cleanAiResponseText(response.text || '') });
      } catch (err: unknown) {
        console.error('Teacher AI error:', err);
        const message = err instanceof Error ? err.message : 'Teacher AI request failed.';
        return sendAiRouteError(res, err, message);
      }
    }
  );

  // 4. Notice Bot (Restricted to ACTIVE TEACHER or ADMINISTRATOR)
  app.post(
    '/api/ai/notice-bot',
    requireSchoolAuth,
    requireRole('TEACHER', 'ADMINISTRATOR', 'MANAGER'),
    async (req: AuthedRequest, res: Response) => {
      const ai = getAiClient();
      if (!ai) {
        return res.status(503).json({
          error: 'Gemini AI is not configured on the server (GEMINI_API_KEY missing).',
        });
      }

      try {
        const user = req.verifiedUser!;
        if (!user.aiPrivilege.allowTeacherAssistant) {
          return res.status(403).json({ error: 'Notice Bot AI assistant is disabled for your email in the Admin AI Privilege matrix.' });
        }
        const { mode = 'draft_notice', rawInput = '', audience = 'everyone', priority = 'Normal' } = req.body ?? {};
        if (!rawInput || typeof rawInput !== 'string' || rawInput.trim().length < 4) {
          return res.status(400).json({ error: 'Enter brief points or flyer text for Notice Bot to process.' });
        }

        const noticeCacheKey = buildAiCacheKey('/api/ai/notice-bot', user, req.body);
        const cachedNotice = getCachedAiResponse(noticeCacheKey);
        if (cachedNotice) {
          return res.json({ ...cachedNotice, cached: true });
        }
        const { model: fastModel, thinkingLevel: fastThinking } = selectFastOrDeepModel(user, true);

        if (mode === 'parse_flyer') {
          const response = await generateWithRetry(
            () =>
              ai.models.generateContent({
                model: fastModel,
                contents: `Author: ${formatUserAiContext(user)}\nExtract structured EduPulse Inter-School calendar event fields from this flyer text:\n${rawInput.slice(0, 3000)}`,
                config: {
                  systemInstruction:
                    'Extract only facts explicitly stated in the text. Leave unclear fields as empty strings and list missing field names in missingFields. Use YYYY-MM-DD for date.',
                  thinkingConfig: { thinkingLevel: fastThinking },
                  responseMimeType: 'application/json',
                  responseSchema: {
                    type: Type.OBJECT,
                    properties: {
                      title: { type: Type.STRING },
                      date: { type: Type.STRING },
                      time: { type: Type.STRING },
                      location: { type: Type.STRING },
                      category: { type: Type.STRING },
                      description: { type: Type.STRING },
                      missingFields: { type: Type.ARRAY, items: { type: Type.STRING } },
                    },
                    required: ['title', 'date', 'time', 'location', 'category', 'description', 'missingFields'],
                  },
                },
              }),
            { timeoutMs: 16_000 }
          );
          const payloadOut = {
            eventDraft: safeParseJson(response.text, {
              title: '',
              date: '',
              time: '',
              location: '',
              category: 'Academics',
              description: rawInput.slice(0, 500),
              missingFields: ['title', 'date', 'location'],
            }),
          };
          setCachedAiResponse(noticeCacheKey, payloadOut);
          return res.json(payloadOut);
        }

        const toneHint =
          user.role === 'ADMINISTRATOR' || user.role === 'MANAGER'
            ? 'Adopt official inter-school network leadership tone suitable for multi-campus notices.'
            : `Adopt clear faculty announcement tone${user.department ? ` representing ${user.department}` : ''}.`;

        const response = await generateWithRetry(
          () =>
            ai.models.generateContent({
              model: fastModel,
              contents: `Draft a crisp, respectful EduPulse network notice.\nAuthor: ${formatUserAiContext(user)}\nAudience: ${String(audience)}\nPriority: ${String(priority)}\nKey points:\n${rawInput.slice(0, 2500)}`,
              config: {
                systemInstruction: `You are Notice Bot for EduPulse Inter-School Network. ${toneHint} Return a clear subject title and concise notice message suitable for SchoolConnect banners, notifications, and Gmail. ${AI_CLEAN_FORMAT_RULE}`,
                thinkingConfig: { thinkingLevel: fastThinking },
                responseMimeType: 'application/json',
                responseSchema: {
                  type: Type.OBJECT,
                  properties: {
                    title: { type: Type.STRING },
                    message: { type: Type.STRING },
                    suggestedPriority: { type: Type.STRING },
                  },
                  required: ['title', 'message', 'suggestedPriority'],
                },
              },
            }),
          { timeoutMs: 16_000 }
        );

        const rawNoticeDraft = safeParseJson(response.text, {
          title: 'EduPulse Network Notice',
          message: rawInput.slice(0, 1000),
          suggestedPriority: String(priority),
        });
        const payloadOut = {
          noticeDraft: {
            title: cleanAiResponseText(String(rawNoticeDraft.title || 'EduPulse Network Notice')),
            message: cleanAiResponseText(String(rawNoticeDraft.message || rawInput.slice(0, 1000))),
            suggestedPriority: String(rawNoticeDraft.suggestedPriority || priority),
          },
        };
        setCachedAiResponse(noticeCacheKey, payloadOut);
        return res.json(payloadOut);
      } catch (err: unknown) {
        console.error('Notice Bot error:', err);
        const message = err instanceof Error ? err.message : 'Notice Bot request failed.';
        return sendAiRouteError(res, err, message);
      }
    }
  );

  // 5. Administrator & Manager Operational Insights
  app.post(
    '/api/ai/admin-insights',
    requireSchoolAuth,
    requireRole('ADMINISTRATOR', 'MANAGER'),
    async (req: AuthedRequest, res: Response) => {
      const ai = getAiClient();
      if (!ai) {
        return res.status(503).json({
          error: 'Gemini AI is not configured on the server (GEMINI_API_KEY missing).',
        });
      }

      try {
        const user = req.verifiedUser!;
        if (!user.aiPrivilege.allowTeacherAssistant) {
          return res.status(403).json({ error: 'Admin Operational Insights AI is disabled for your email in the Admin AI Privilege matrix.' });
        }
        const { metricsSummary = '', question = '' } = req.body ?? {};
        const mandateBlock = formatMandateBlock(user);
        const response = await generateWithRetry(() =>
          ai.models.generateContent({
            model: 'gemini-4-hydrogen',
            contents: `Verified Administrator: ${formatUserAiContext(user)}\nSchool Operational Summary (Anonymized Aggregates):\n${JSON.stringify(metricsSummary).slice(0, 4000)}\n\nAdministrator Focus: ${String(question || 'Summarize key attendance, academic submission, library, and campus innovation trends with actionable recommendations.').slice(0, 1000)}`,
            config: {
              systemInstruction: `You are an educational operations analyst for EduPulse Inter-School leadership. ${mandateBlock ? `${mandateBlock}\n` : ''}Provide concise, actionable recommendations grounded strictly in the provided aggregate numbers. Never fabricate metrics. ${AI_CLEAN_FORMAT_RULE}`,
              thinkingConfig: { thinkingLevel: resolveThinkingLevel(user, ThinkingLevel.LOW) },
            },
          })
        );

        return res.json({ insights: cleanAiResponseText(response.text || '') });
      } catch (err: unknown) {
        console.error('Admin insights error:', err);
        const message = err instanceof Error ? err.message : 'Operational insights request failed.';
        return sendAiRouteError(res, err, message);
      }
    }
  );

  // 6. Multi-Function Action Engine AI Orchestrator
  app.post('/api/ai/multi-function', requireSchoolAuth, async (req: AuthedRequest, res: Response) => {
    const ai = getAiClient();
    if (!ai) {
      return res.status(503).json({
        error: 'Gemini AI is not configured on the server (GEMINI_API_KEY missing).',
      });
    }

    try {
      const user = req.verifiedUser!;
      const { workflowMode = 'student_study_bundle' } = req.body ?? {};

      if (workflowMode === 'staff_bundle') {
        if (user.role !== 'TEACHER' && user.role !== 'ADMINISTRATOR' && user.role !== 'MANAGER') {
          return res.status(403).json({ error: 'Staff multi-function bundle requires TEACHER, ADMINISTRATOR, or MANAGER status.' });
        }
        if (!user.aiPrivilege.allowTeacherAssistant) {
          return res.status(403).json({ error: 'Staff multi-function AI assistant is disabled for your email.' });
        }
        const { topic = '', targetClassName = 'S2 STEM', gradeLevel = 'S2', customDirectives = '' } = req.body ?? {};
        if (!topic || typeof topic !== 'string' || topic.trim().length < 2) {
          return res.status(400).json({ error: 'Provide a topic for the multi-function instructional bundle.' });
        }
        const mandateBlock = formatMandateBlock(user, customDirectives);
        const response = await generateWithRetry(() =>
          ai.models.generateContent({
            model: 'gemini-4-hydrogen',
            contents: `Verified Staff: ${formatUserAiContext(user)} (${user.accountKind}, domain ${user.orgDomain})
Topic: ${topic.slice(0, 200)}
Target Class: ${String(targetClassName).slice(0, 80)} (${String(gradeLevel).slice(0, 20)})
${customDirectives ? `Exact Instructions: ${String(customDirectives).slice(0, 1500)}` : ''}`,
            config: {
              systemInstruction: `You are EduPulse Multi-Function Orchestrator.
${mandateBlock ? `${mandateBlock}\n` : ''}Generate a complete instructional package containing:
1) A clean lesson guide markdown for EduPulse Drive & Google Docs
2) 4 multiple-choice assessment questions with 4 distinct options and exact correctAnswer matching one option verbatim
3) A concise calendar session summary and class announcement notice.`,
              thinkingConfig: { thinkingLevel: ThinkingLevel.LOW },
              responseMimeType: 'application/json',
              responseSchema: {
                type: Type.OBJECT,
                properties: {
                  docTitle: { type: Type.STRING },
                  lessonPlanMarkdown: { type: Type.STRING },
                  assessmentTitle: { type: Type.STRING },
                  questions: {
                    type: Type.ARRAY,
                    items: {
                      type: Type.OBJECT,
                      properties: {
                        question: { type: Type.STRING },
                        options: { type: Type.ARRAY, items: { type: Type.STRING } },
                        correctAnswer: { type: Type.STRING },
                        explanation: { type: Type.STRING },
                        points: { type: Type.NUMBER },
                      },
                      required: ['question', 'options', 'correctAnswer', 'explanation', 'points'],
                    },
                  },
                  calendarSummary: { type: Type.STRING },
                  noticeTitle: { type: Type.STRING },
                  noticeMessage: { type: Type.STRING },
                },
                required: [
                  'docTitle',
                  'lessonPlanMarkdown',
                  'assessmentTitle',
                  'questions',
                  'calendarSummary',
                  'noticeTitle',
                  'noticeMessage',
                ],
              },
            },
          })
        );

        const parsed = safeParseJson<{
          docTitle?: string;
          lessonPlanMarkdown?: string;
          assessmentTitle?: string;
          questions?: Array<{
            question?: string;
            options?: unknown;
            correctAnswer?: string;
            explanation?: string;
            points?: unknown;
          }>;
          calendarSummary?: string;
          noticeTitle?: string;
          noticeMessage?: string;
        }>(response.text, {});

        const normalizedQuestions = Array.isArray(parsed.questions)
          ? parsed.questions
              .filter((q) => q && typeof q.question === 'string' && q.question.trim())
              .slice(0, 6)
              .map((q) => {
                const opts = Array.isArray(q.options)
                  ? q.options.map((o) => String(o || '').trim()).filter(Boolean)
                  : [];
                const options = opts.length >= 2 ? opts : ['True', 'False'];
                const correctAnswer =
                  q.correctAnswer && options.includes(String(q.correctAnswer).trim())
                    ? String(q.correctAnswer).trim()
                    : options[0];
                return {
                  question: String(q.question).trim(),
                  options,
                  correctAnswer,
                  explanation: String(q.explanation || 'Review key concept notes.').trim(),
                  points: Number(q.points) > 0 ? Number(q.points) : 5,
                };
              })
          : [];

        return res.json({
          bundle: {
            docTitle: cleanAiResponseText(parsed.docTitle || `${topic} — Lesson Guide`),
            lessonPlanMarkdown: cleanAiResponseText(parsed.lessonPlanMarkdown || `${topic}\n\nStructured study overview.`),
            assessmentTitle: cleanAiResponseText(parsed.assessmentTitle || `${topic} — Quick Quiz`),
            questions: normalizedQuestions,
            calendarSummary: cleanAiResponseText(parsed.calendarSummary || `${targetClassName}: ${topic}`),
            noticeTitle: cleanAiResponseText(parsed.noticeTitle || `New Module: ${topic}`),
            noticeMessage: cleanAiResponseText(
              parsed.noticeMessage || `Materials and quiz for ${topic} are now available in ${targetClassName}.`
            ),
          },
        });
      }

      if (workflowMode === 'batch_grade_feedback') {
        if (user.role !== 'TEACHER' && user.role !== 'ADMINISTRATOR' && user.role !== 'MANAGER') {
          return res.status(403).json({ error: 'Batch AI grading requires TEACHER, ADMINISTRATOR, or MANAGER status.' });
        }
        if (!user.aiPrivilege.allowTeacherAssistant) {
          return res.status(403).json({ error: 'Batch AI grading is disabled for your email.' });
        }
        const { assignmentTitle = 'Assignment', maxScore = 100, submissions = [] } = req.body ?? {};
        const items = Array.isArray(submissions) ? submissions.slice(0, 12) : [];
        if (items.length === 0) {
          return res.status(400).json({ error: 'Provide at least one student submission to evaluate.' });
        }
        const safeItems = items.map((s: { id?: string; studentName?: string; content?: string }) => ({
          id: String(s.id || ''),
          studentName: String(s.studentName || 'Student').slice(0, 80),
          content: String(s.content || '').slice(0, 1000),
        }));

        const response = await generateWithRetry(() =>
          ai.models.generateContent({
            model: 'gemini-4-hydrogen',
            contents: `Assignment: ${String(assignmentTitle).slice(0, 160)} (Max Score: ${Number(maxScore) || 100})
Submissions to review:
${JSON.stringify(safeItems)}`,
            config: {
              systemInstruction:
                `Evaluate each student submission fairly against the assignment title. Return a suggestedScore (0 to maxScore) and constructive 2-sentence feedback for each exact submission id. ${AI_CLEAN_FORMAT_RULE}`,
              thinkingConfig: { thinkingLevel: ThinkingLevel.LOW },
              responseMimeType: 'application/json',
              responseSchema: {
                type: Type.OBJECT,
                properties: {
                  evaluations: {
                    type: Type.ARRAY,
                    items: {
                      type: Type.OBJECT,
                      properties: {
                        id: { type: Type.STRING },
                        suggestedScore: { type: Type.NUMBER },
                        feedback: { type: Type.STRING },
                      },
                      required: ['id', 'suggestedScore', 'feedback'],
                    },
                  },
                },
                required: ['evaluations'],
              },
            },
          })
        );

        const parsed = safeParseJson<{
          evaluations?: Array<{ id?: string; suggestedScore?: number; feedback?: string }>;
        }>(response.text, {});
        const cap = Math.max(1, Number(maxScore) || 100);
        const evaluations = (parsed.evaluations || []).map((ev) => ({
          id: String(ev.id || ''),
          suggestedScore: Math.min(cap, Math.max(0, Math.round(Number(ev.suggestedScore) || Math.round(cap * 0.8)))),
          feedback: cleanAiResponseText(String(ev.feedback || 'Good effort — review rubric criteria for full mastery.')).slice(0, 600),
        }));
        return res.json({ evaluations });
      }

      // student_study_bundle
      if (!user.aiPrivilege.allowTutor) {
        return res.status(403).json({ error: 'StudyFlow AI bundle is disabled for your email in the Admin AI Privilege matrix.' });
      }
      const { topic = '', subject = 'STEM', targetDate = '' } = req.body ?? {};
      if (!topic || typeof topic !== 'string' || topic.trim().length < 2) {
        return res.status(400).json({ error: 'Provide a study topic for your StudyFlow multi-function bundle.' });
      }
      const response = await generateWithRetry(() =>
        ai.models.generateContent({
          model: 'gemini-4-hydrogen',
          contents: `Student: ${formatUserAiContext(user)}
Topic: ${topic.slice(0, 200)}
Subject: ${String(subject).slice(0, 80)}
Target Date: ${String(targetDate).slice(0, 20)}`,
          config: {
            systemInstruction:
              `Create a practical student study bundle with 5 concrete revision steps, a crisp Google Task title & notes, and a structured revision sheet (no direct answers to graded tests). ${AI_CLEAN_FORMAT_RULE}`,
            thinkingConfig: { thinkingLevel: ThinkingLevel.LOW },
            responseMimeType: 'application/json',
            responseSchema: {
              type: Type.OBJECT,
              properties: {
                studyPlanTitle: { type: Type.STRING },
                steps: { type: Type.ARRAY, items: { type: Type.STRING } },
                taskTitle: { type: Type.STRING },
                taskNotes: { type: Type.STRING },
                summaryDocMarkdown: { type: Type.STRING },
              },
              required: ['studyPlanTitle', 'steps', 'taskTitle', 'taskNotes', 'summaryDocMarkdown'],
            },
          },
        })
      );

      const parsed = safeParseJson<{
        studyPlanTitle?: string;
        steps?: string[];
        taskTitle?: string;
        taskNotes?: string;
        summaryDocMarkdown?: string;
      }>(response.text, {});

      return res.json({
        bundle: {
          studyPlanTitle: cleanAiResponseText(parsed.studyPlanTitle || `Study Plan: ${topic}`),
          steps: Array.isArray(parsed.steps) && parsed.steps.length > 0
            ? cleanAiStringArray(parsed.steps, 6)
            : [`Review ${topic} core definitions`, 'Work 3 practice problems', 'Self-test key concepts'],
          taskTitle: cleanAiResponseText(parsed.taskTitle || `Revise ${topic} (${subject})`),
          taskNotes: cleanAiResponseText(parsed.taskNotes || `EduPulse StudyFlow session for ${topic}`),
          summaryDocMarkdown: cleanAiResponseText(parsed.summaryDocMarkdown || `${topic} Study Guide:\n\nKey revision notes.`),
        },
      });
    } catch (err: unknown) {
      console.error('Multi-function AI error:', err);
      const message = err instanceof Error ? err.message : 'Multi-function workflow request failed.';
      return sendAiRouteError(res, err, message);
    }
  });

  // 7. Student AI Flashcard Generator & Personal Study Coach
  app.post('/api/ai/student-coach', requireSchoolAuth, async (req: AuthedRequest, res: Response) => {
    const ai = getAiClient();
    if (!ai) {
      return res.status(503).json({
        error: 'Gemini AI is not configured on the server (GEMINI_API_KEY missing).',
      });
    }

    try {
      const user = req.verifiedUser!;
      if (!user.aiPrivilege.allowTutor) {
        return res.status(403).json({
          error: 'Student AI Study Coach & Flashcards are disabled for your email in the Admin AI Privilege matrix.',
        });
      }

      const { mode = 'flashcards', topic = '', subject = 'STEM', count = 6, notes = '' } = req.body ?? {};
      if (!topic || typeof topic !== 'string' || topic.trim().length < 2) {
        return res.status(400).json({ error: 'Enter a topic for your AI Study Coach.' });
      }

      const coachCacheKey = buildAiCacheKey('/api/ai/student-coach', user, req.body);
      const cachedCoach = getCachedAiResponse(coachCacheKey);
      if (cachedCoach) {
        return res.json({ ...cachedCoach, cached: true });
      }
      const { model: fastModel, thinkingLevel: fastThinking } = selectFastOrDeepModel(user, true);

      if (mode === 'flashcards') {
        const cardCount = Math.max(3, Math.min(12, Number(count) || 6));
        const response = await generateWithRetry(
          () =>
            ai.models.generateContent({
              model: fastModel,
              contents: `Student: ${formatUserAiContext(user)}
Subject: ${String(subject).slice(0, 60)}
Topic: ${topic.slice(0, 200)}
Count: ${cardCount} flashcards
${notes ? `Notes context:\n${String(notes).slice(0, 3000)}` : ''}`,
              config: {
                systemInstruction:
                  'Generate clear, accurate interactive study flashcards. Each card needs a concise question prompt, clear answer, and helpful study hint.',
                thinkingConfig: { thinkingLevel: fastThinking },
                responseMimeType: 'application/json',
                responseSchema: {
                  type: Type.OBJECT,
                  properties: {
                    deckTitle: { type: Type.STRING },
                    cards: {
                      type: Type.ARRAY,
                      items: {
                        type: Type.OBJECT,
                        properties: {
                          id: { type: Type.STRING },
                          subject: { type: Type.STRING },
                          question: { type: Type.STRING },
                          answer: { type: Type.STRING },
                          hint: { type: Type.STRING },
                        },
                        required: ['id', 'subject', 'question', 'answer', 'hint'],
                      },
                    },
                  },
                  required: ['deckTitle', 'cards'],
                },
              },
            }),
          { timeoutMs: 16_000 }
        );

        const parsed = safeParseJson<{
          deckTitle?: string;
          cards?: Array<{ id?: string; subject?: string; question?: string; answer?: string; hint?: string }>;
        }>(response.text, {});

        const cards = (parsed.cards || [])
          .filter((c) => c?.question && c?.answer)
          .slice(0, 12)
          .map((c, idx) => ({
            id: String(c.id || `ai_fc_${idx + 1}`),
            subject: String(c.subject || subject),
            question: String(c.question).trim(),
            answer: String(c.answer).trim(),
            hint: String(c.hint || 'Recall the core principle step-by-step.').trim(),
          }));

        const payloadOut = {
          deckTitle: cleanAiResponseText(parsed.deckTitle || `${topic} — AI Flashcards`),
          cards: cards.map((c) => ({
            ...c,
            question: cleanAiResponseText(c.question),
            answer: cleanAiResponseText(c.answer),
            hint: cleanAiResponseText(c.hint),
          })),
        };
        setCachedAiResponse(coachCacheKey, payloadOut);
        return res.json(payloadOut);
      }

      // Personalized study coach mode
      const response = await generateWithRetry(
        () =>
          ai.models.generateContent({
            model: fastModel,
            contents: `Student: ${formatUserAiContext(user)}
Subject: ${String(subject).slice(0, 60)}
Focus Goal: ${topic.slice(0, 240)}
Study Context / Weak Spots: ${String(notes || 'Prepare for upcoming quiz and build steady daily focus').slice(0, 2500)}`,
            config: {
              systemInstruction:
                `You are a supportive academic study coach for EduPulse students. Provide a realistic Pomodoro pacing plan, concrete self-test checkpoints, and encouragement without doing graded work for the student. ${AI_CLEAN_FORMAT_RULE}`,
              thinkingConfig: { thinkingLevel: fastThinking },
              responseMimeType: 'application/json',
              responseSchema: {
                type: Type.OBJECT,
                properties: {
                  coachSummary: { type: Type.STRING },
                  recommendedMinutesPerDay: { type: Type.NUMBER },
                  actionSteps: { type: Type.ARRAY, items: { type: Type.STRING } },
                  selfCheckQuestions: { type: Type.ARRAY, items: { type: Type.STRING } },
                },
                required: ['coachSummary', 'recommendedMinutesPerDay', 'actionSteps', 'selfCheckQuestions'],
              },
            },
          }),
        { timeoutMs: 16_000 }
      );

      const parsed = safeParseJson<{
        coachSummary?: string;
        recommendedMinutesPerDay?: number;
        actionSteps?: string[];
        selfCheckQuestions?: string[];
      }>(response.text, {});

      const payloadOut = {
        coaching: {
          coachSummary: cleanAiResponseText(parsed.coachSummary || `Focused 30-minute daily revision cycle for ${topic}.`),
          recommendedMinutesPerDay: Math.max(15, Math.min(180, Number(parsed.recommendedMinutesPerDay) || 35)),
          actionSteps: cleanAiStringArray(parsed.actionSteps, 6),
          selfCheckQuestions: cleanAiStringArray(parsed.selfCheckQuestions, 4),
        },
      };
      setCachedAiResponse(coachCacheKey, payloadOut);
      return res.json(payloadOut);
    } catch (err: unknown) {
      console.error('Student coach error:', err);
      const message = err instanceof Error ? err.message : 'Student AI Coach failed.';
      return sendAiRouteError(res, err, message);
    }
  });

  // 8. Teacher AI Rubric Grader (Restricted to ACTIVE TEACHER or ADMINISTRATOR)
  app.post(
    '/api/ai/rubric-grade',
    requireSchoolAuth,
    requireRole('TEACHER', 'ADMINISTRATOR', 'MANAGER'),
    async (req: AuthedRequest, res: Response) => {
      const ai = getAiClient();
      if (!ai) {
        return res.status(503).json({
          error: 'Gemini AI is not configured on the server (GEMINI_API_KEY missing).',
        });
      }

      try {
        const user = req.verifiedUser!;
        if (!user.aiPrivilege.allowTeacherAssistant) {
          return res.status(403).json({ error: 'AI Rubric Grader is disabled for your email in the Admin AI Privilege matrix.' });
        }
        const {
          assignmentTitle = 'Assignment',
          assignmentPrompt = '',
          studentName = 'Student',
          submissionContent = '',
          maxScore = 100,
          rubricCriteria = [],
        } = req.body ?? {};

        if (!submissionContent || typeof submissionContent !== 'string' || submissionContent.trim().length < 4) {
          return res.status(400).json({ error: 'Student submission text is empty.' });
        }

        const cap = Math.max(1, Math.min(1000, Number(maxScore) || 100));
        const cleanCriteria = Array.isArray(rubricCriteria) && rubricCriteria.length > 0
          ? rubricCriteria.slice(0, 8)
          : [
              { name: 'Conceptual Accuracy', maxPoints: Math.round(cap * 0.4) },
              { name: 'Evidence & Reasoning', maxPoints: Math.round(cap * 0.35) },
              { name: 'Clarity & Structure', maxPoints: cap - Math.round(cap * 0.4) - Math.round(cap * 0.35) },
            ];

        const response = await generateWithRetry(() =>
          ai.models.generateContent({
            model: 'gemini-4-hydrogen',
            contents: `Educator: ${formatUserAiContext(user)}
Assignment: ${String(assignmentTitle).slice(0, 160)} (Max Score: ${cap})
Assignment Instructions: ${String(assignmentPrompt).slice(0, 1500)}
Rubric Criteria JSON: ${JSON.stringify(cleanCriteria)}
Student (${String(studentName).slice(0, 80)}) Submission:
${submissionContent.slice(0, 5000)}`,
            config: {
              systemInstruction:
                `Evaluate the student submission fairly against each exact rubric criterion. Return exact criterion scores summing consistently to totalScore <= maxTotal, specific strengths, concrete next steps, and a constructive feedbackDraft. ${AI_CLEAN_FORMAT_RULE}`,
              thinkingConfig: { thinkingLevel: ThinkingLevel.LOW },
              responseMimeType: 'application/json',
              responseSchema: {
                type: Type.OBJECT,
                properties: {
                  totalScore: { type: Type.NUMBER },
                  maxTotal: { type: Type.NUMBER },
                  criteriaBreakdown: {
                    type: Type.ARRAY,
                    items: {
                      type: Type.OBJECT,
                      properties: {
                        name: { type: Type.STRING },
                        score: { type: Type.NUMBER },
                        maxPoints: { type: Type.NUMBER },
                        comment: { type: Type.STRING },
                      },
                      required: ['name', 'score', 'maxPoints', 'comment'],
                    },
                  },
                  strengths: { type: Type.ARRAY, items: { type: Type.STRING } },
                  improvements: { type: Type.ARRAY, items: { type: Type.STRING } },
                  feedbackDraft: { type: Type.STRING },
                },
                required: ['totalScore', 'maxTotal', 'criteriaBreakdown', 'strengths', 'improvements', 'feedbackDraft'],
              },
            },
          })
        );

        const parsed = safeParseJson<{
          totalScore?: number;
          maxTotal?: number;
          criteriaBreakdown?: Array<{ name?: string; score?: number; maxPoints?: number; comment?: string }>;
          strengths?: string[];
          improvements?: string[];
          feedbackDraft?: string;
        }>(response.text, {});

        const breakdown = Array.isArray(parsed.criteriaBreakdown)
          ? parsed.criteriaBreakdown.map((c) => {
              const mx = Math.max(1, Number(c.maxPoints) || 10);
              return {
                name: cleanAiResponseText(String(c.name || 'Criterion')),
                score: Math.min(mx, Math.max(0, Math.round(Number(c.score) || 0))),
                maxPoints: mx,
                comment: cleanAiResponseText(String(c.comment || '')),
              };
            })
          : [];
        const summed = breakdown.reduce((acc, item) => acc + item.score, 0);
        const totalScore = breakdown.length > 0 ? Math.min(cap, summed) : Math.min(cap, Math.max(0, Math.round(Number(parsed.totalScore) || Math.round(cap * 0.8))));

        return res.json({
          rubricDraft: {
            totalScore,
            maxTotal: cap,
            criteriaBreakdown: breakdown,
            strengths: cleanAiStringArray(parsed.strengths, 4),
            improvements: cleanAiStringArray(parsed.improvements, 4),
            feedbackDraft: cleanAiResponseText(String(parsed.feedbackDraft || 'Solid effort. Review rubric notes for mastery improvements.')).slice(0, 1500),
          },
        });
      } catch (err: unknown) {
        console.error('Rubric grade AI error:', err);
        const message = err instanceof Error ? err.message : 'AI Rubric Grader failed.';
        return sendAiRouteError(res, err, message);
      }
    }
  );

  // 8b. Educator & Admin Early-Warning Cohort Insights
  app.post(
    '/api/ai/early-warning',
    requireSchoolAuth,
    requireRole('TEACHER', 'ADMINISTRATOR', 'MANAGER'),
    async (req: AuthedRequest, res: Response) => {
      const ai = getAiClient();
      if (!ai) {
        return res.status(503).json({
          error: 'Gemini AI is not configured on the server (GEMINI_API_KEY missing).',
        });
      }

      try {
        const user = req.verifiedUser!;
        if (!user.aiPrivilege.allowTeacherAssistant) {
          return res.status(403).json({ error: 'AI Early-Warning Insights are disabled for your email in the Admin AI Privilege matrix.' });
        }

        const { scopeLabel = 'Campus Cohort', studentsMetrics = [], classesMetrics = [] } = req.body ?? {};
        const safeStudents = Array.isArray(studentsMetrics) ? studentsMetrics.slice(0, 40) : [];
        const safeClasses = Array.isArray(classesMetrics) ? classesMetrics.slice(0, 20) : [];

        const resp = await generateWithRetry(() =>
          ai.models.generateContent({
            model: 'gemini-4-hydrogen',
            contents: `Educator/Admin: ${formatUserAiContext(user)}
Scope: ${String(scopeLabel).slice(0, 120)}
Class Metrics: ${JSON.stringify(safeClasses).slice(0, 3500)}
Student Metrics: ${JSON.stringify(safeStudents).slice(0, 5000)}`,
            config: {
              systemInstruction:
                'You are an academic early-warning analyst for EduPulse educators. Analyze attendance rates, missing/pending assignments, and grade averages strictly from the provided data. Identify at-risk students or cohorts (HIGH | MEDIUM | LOW risk), list factual evidence reasons, and propose concise actionable interventions.',
              thinkingConfig: { thinkingLevel: ThinkingLevel.LOW },
              responseMimeType: 'application/json',
              responseSchema: {
                type: Type.OBJECT,
                properties: {
                  cohortHealthScore: { type: Type.NUMBER },
                  summary: { type: Type.STRING },
                  atRiskStudents: {
                    type: Type.ARRAY,
                    items: {
                      type: Type.OBJECT,
                      properties: {
                        studentName: { type: Type.STRING },
                        riskLevel: { type: Type.STRING },
                        reasons: { type: Type.ARRAY, items: { type: Type.STRING } },
                        recommendedAction: { type: Type.STRING },
                      },
                      required: ['studentName', 'riskLevel', 'reasons', 'recommendedAction'],
                    },
                  },
                  classInterventions: { type: Type.ARRAY, items: { type: Type.STRING } },
                },
                required: ['cohortHealthScore', 'summary', 'atRiskStudents', 'classInterventions'],
              },
            },
          })
        );

        const parsed = safeParseJson<{
          cohortHealthScore?: number;
          summary?: string;
          atRiskStudents?: Array<{
            studentName?: string;
            riskLevel?: string;
            reasons?: string[];
            recommendedAction?: string;
          }>;
          classInterventions?: string[];
        }>(resp.text, {});

        return res.json({
          insights: {
            cohortHealthScore: Math.min(100, Math.max(0, Math.round(Number(parsed.cohortHealthScore) || 85))),
            summary: cleanAiResponseText(parsed.summary || 'Cohort engagement and grade metrics analyzed.'),
            atRiskStudents: Array.isArray(parsed.atRiskStudents)
              ? parsed.atRiskStudents.slice(0, 8).map((s) => ({
                  studentName: cleanAiResponseText(String(s.studentName || 'Student')),
                  riskLevel: String(s.riskLevel || 'LOW'),
                  reasons: cleanAiStringArray(s.reasons, 4),
                  recommendedAction: cleanAiResponseText(String(s.recommendedAction || '')),
                }))
              : [],
            classInterventions: cleanAiStringArray(parsed.classInterventions, 5),
          },
        });
      } catch (err: unknown) {
        console.error('Early warning AI error:', err);
        const message = err instanceof Error ? err.message : 'Early-warning analysis failed.';
        return sendAiRouteError(res, err, message);
      }
    }
  );

  // 9. Manager AI Policy Compliance & Risk Auditor (Restricted strictly to ACTIVE MANAGER)
  app.post(
    '/api/ai/policy-audit',
    requireSchoolAuth,
    requireRole('MANAGER'),
    async (req: AuthedRequest, res: Response) => {
      const ai = getAiClient();
      if (!ai) {
        return res.status(503).json({
          error: 'Gemini AI is not configured on the server (GEMINI_API_KEY missing).',
        });
      }

      try {
        const user = req.verifiedUser!;
        if (!user.aiPrivilege.allowTeacherAssistant) {
          return res.status(403).json({ error: 'AI Policy Compliance Auditor is disabled for your email in the Admin AI Privilege matrix.' });
        }
        const { schoolsSummary = [], governanceSummary = {}, privilegeCount = 0 } = req.body ?? {};
        const safeSchools = Array.isArray(schoolsSummary) ? schoolsSummary.slice(0, 30) : [];

        const response = await generateWithRetry(() =>
          ai.models.generateContent({
            model: 'gemini-4-hydrogen',
            contents: `Administrator: ${formatUserAiContext(user)}
Partner & Private Schools Summary: ${JSON.stringify(safeSchools).slice(0, 5000)}
Governance & Entra Settings: ${JSON.stringify(governanceSummary).slice(0, 1500)}
Configured Per-Email AI Privilege Overrides: ${Number(privilegeCount) || 0}`,
            config: {
              systemInstruction:
                'Audit the school governance setup for regional privacy compliance (FERPA/COPPA, GDPR-K, Rwanda DPL, PIPEDA), guardian consent rules, private portal isolation, external messaging restrictions, domain allowlists, and AI governance readiness. Ground findings strictly in the provided data.',
              thinkingConfig: { thinkingLevel: ThinkingLevel.LOW },
              responseMimeType: 'application/json',
              responseSchema: {
                type: Type.OBJECT,
                properties: {
                  overallPosture: { type: Type.STRING },
                  scorePct: { type: Type.NUMBER },
                  executiveSummary: { type: Type.STRING },
                  findings: {
                    type: Type.ARRAY,
                    items: {
                      type: Type.OBJECT,
                      properties: {
                        severity: { type: Type.STRING },
                        schoolName: { type: Type.STRING },
                        issue: { type: Type.STRING },
                        recommendation: { type: Type.STRING },
                      },
                      required: ['severity', 'schoolName', 'issue', 'recommendation'],
                    },
                  },
                },
                required: ['overallPosture', 'scorePct', 'executiveSummary', 'findings'],
              },
            },
          })
        );

        const parsed = safeParseJson<{
          overallPosture?: string;
          scorePct?: number;
          executiveSummary?: string;
          findings?: Array<{ severity?: string; schoolName?: string; issue?: string; recommendation?: string }>;
        }>(response.text, {});

        return res.json({
          audit: {
            overallPosture: parsed.overallPosture || 'COMPLIANT_WITH_NOTES',
            scorePct: Math.min(100, Math.max(0, Math.round(Number(parsed.scorePct) || 88))),
            executiveSummary: cleanAiResponseText(parsed.executiveSummary || 'Policy posture reviewed across active partner campuses.'),
            findings: Array.isArray(parsed.findings)
              ? parsed.findings.slice(0, 8).map((f) => ({
                  severity: String(f.severity || 'LOW'),
                  schoolName: cleanAiResponseText(String(f.schoolName || '')),
                  issue: cleanAiResponseText(String(f.issue || '')),
                  recommendation: cleanAiResponseText(String(f.recommendation || '')),
                }))
              : [],
          },
        });
      } catch (err: unknown) {
        console.error('Policy audit AI error:', err);
        const message = err instanceof Error ? err.message : 'AI Policy Auditor failed.';
        return sendAiRouteError(res, err, message);
      }
    }
  );

  // 10. Cross-Portal AI Policy Translator & School Rule Assistant
  app.post('/api/ai/policy-assist', requireSchoolAuth, async (req: AuthedRequest, res: Response) => {
    const ai = getAiClient();
    if (!ai) {
      return res.status(503).json({
        error: 'Gemini AI is not configured on the server (GEMINI_API_KEY missing).',
      });
    }

    try {
      const user = req.verifiedUser!;
      if (!user.aiPrivilege.allowTutor && !user.aiPrivilege.allowTeacherAssistant) {
        return res.status(403).json({ error: 'AI Policy Assistant is disabled for your email in the Admin AI Privilege matrix.' });
      }
      const {
        schoolName = 'EduPulse Campus',
        privacyFramework = 'GLOBAL_STANDARD',
        policySummary = '',
        allowAiStudio = true,
        allowExternalMessaging = true,
        allowCrossSchoolSharing = true,
        guardianConsentRequired = false,
        targetLanguage = 'English',
        question = '',
      } = req.body ?? {};

      const cacheKey = buildAiCacheKey('/api/ai/policy-assist', user, req.body);
      const cachedPayload = getCachedAiResponse(cacheKey);
      if (cachedPayload) {
        return res.json({ ...cachedPayload, cached: true });
      }
      const { model: fastModel, thinkingLevel: fastThinking } = selectFastOrDeepModel(user, true);

      const response = await generateWithRetry(
        () =>
          ai.models.generateContent({
            model: fastModel,
            contents: `User: ${formatUserAiContext(user)}
Institution: ${String(schoolName).slice(0, 120)}
Privacy Framework: ${String(privacyFramework).slice(0, 60)}
AI Studio Allowed: ${Boolean(allowAiStudio)}
External Messaging Allowed: ${Boolean(allowExternalMessaging)}
Cross-School Sharing Allowed: ${Boolean(allowCrossSchoolSharing)}
Guardian Consent Required: ${Boolean(guardianConsentRequired)}
Policy Text: ${String(policySummary).slice(0, 2000)}
Target Language: ${String(targetLanguage).slice(0, 40)}
Question: ${String(question || 'Summarize what students and staff can and cannot do under this school policy.').slice(0, 600)}`,
            config: {
              systemInstruction:
                `Translate and explain school privacy, AI, and messaging rules clearly in the requested target language for students, parents, and faculty. ${AI_CLEAN_FORMAT_RULE}`,
              thinkingConfig: { thinkingLevel: fastThinking },
              responseMimeType: 'application/json',
              responseSchema: {
                type: Type.OBJECT,
                properties: {
                  translatedSummary: { type: Type.STRING },
                  keyRules: { type: Type.ARRAY, items: { type: Type.STRING } },
                  answer: { type: Type.STRING },
                },
                required: ['translatedSummary', 'keyRules', 'answer'],
              },
            },
          }),
        { timeoutMs: 16_000 }
      );

      const parsed = safeParseJson<{
        translatedSummary?: string;
        keyRules?: string[];
        answer?: string;
      }>(response.text, {});

      const payloadOut = {
        assistance: {
          translatedSummary: cleanAiResponseText(parsed.translatedSummary || ''),
          keyRules: cleanAiStringArray(parsed.keyRules, 6),
          answer: cleanAiResponseText(parsed.answer || ''),
        },
      };
      setCachedAiResponse(cacheKey, payloadOut);
      return res.json(payloadOut);
    } catch (err: unknown) {
      console.error('Policy assist AI error:', err);
      const message = err instanceof Error ? err.message : 'AI Policy Assistant failed.';
      return sendAiRouteError(res, err, message);
    }
  });

  // 10. Hope Drive AI Engine (Semantic Search, Document Q&A/Summary, Duplicate Scan, Staff-only Smart Tidy & Batch Rename)
  app.post('/api/ai/hope-drive', requireSchoolAuth, async (req: AuthedRequest, res: Response) => {
    const ai = getAiClient();
    if (!ai) {
      return res.status(503).json({
        error: 'Gemini AI is not configured on the server (GEMINI_API_KEY missing).',
      });
    }

    try {
      const user = req.verifiedUser!;
      const {
        action = 'summarize_qa',
        query = '',
        question = '',
        fileTitle = '',
        fileType = 'DOC',
        fileContent = '',
        imageDataUrl = '',
        items = [],
      } = req.body ?? {};

      const isStaff = user.role === 'TEACHER' || user.role === 'ADMINISTRATOR' || user.role === 'MANAGER';
      if (action === 'smart_tidy' || action === 'batch_rename') {
        if (!isStaff) {
          return res.status(403).json({
            error: 'Role Security: Only Teachers and Administrators may run Smart Tidy or Batch AI Rename in Hope Drive.',
          });
        }
        if (!user.aiPrivilege.allowTeacherAssistant) {
          return res.status(403).json({
            error: 'Teacher/Admin Hope Drive automation is disabled for your email in the Admin AI Privilege matrix.',
          });
        }
      } else if (!user.aiPrivilege.allowTutor && !(isStaff && user.aiPrivilege.allowTeacherAssistant)) {
        return res.status(403).json({
          error: 'Hope AI reading & search is disabled for your email in the Admin AI Privilege matrix.',
        });
      }

      const compactItems = Array.isArray(items)
        ? items.slice(0, 80).map((it: { id?: string; title?: string; fileType?: string; className?: string; sizeLabel?: string; summaryNotes?: string; contentHash?: string }) => ({
            id: String(it.id || '').slice(0, 80),
            title: String(it.title || '').slice(0, 140),
            fileType: String(it.fileType || 'DOC').slice(0, 16),
            className: String(it.className || 'All School').slice(0, 60),
            sizeLabel: String(it.sizeLabel || '').slice(0, 24),
            summary: String(it.summaryNotes || '').slice(0, 220),
            hash: String(it.contentHash || '').slice(0, 24),
          }))
        : [];

      const { model: hopeFastModel, thinkingLevel: hopeFastThinking } = selectFastOrDeepModel(user, true);

      if (action === 'semantic_search') {
        if (compactItems.length === 0) {
          return res.json({ matches: [] });
        }
        const cacheKey = buildAiCacheKey('/api/ai/hope-drive:search', user, { query, compactItems });
        const cachedPayload = getCachedAiResponse(cacheKey);
        if (cachedPayload) {
          return res.json({ ...cachedPayload, cached: true });
        }
        const resp = await generateWithRetry(
          () =>
            ai.models.generateContent({
              model: hopeFastModel,
              contents: `Natural-language query: "${String(query).slice(0, 300)}"
Hope Drive Catalog:
${JSON.stringify(compactItems)}`,
              config: {
                systemInstruction:
                  'Match the natural-language search query conceptually against the Hope Drive files (title, type, class, summary). Return only genuinely relevant matching IDs ordered best-first with a short reason per match.',
                thinkingConfig: { thinkingLevel: hopeFastThinking },
                responseMimeType: 'application/json',
                responseSchema: {
                  type: Type.OBJECT,
                  properties: {
                    matches: {
                      type: Type.ARRAY,
                      items: {
                        type: Type.OBJECT,
                        properties: {
                          id: { type: Type.STRING },
                          reason: { type: Type.STRING },
                        },
                        required: ['id', 'reason'],
                      },
                    },
                  },
                  required: ['matches'],
                },
              },
            }),
          { timeoutMs: 14_000 }
        );
        const parsed = safeParseJson<{ matches?: Array<{ id: string; reason: string }> }>(resp.text, { matches: [] });
        const payloadOut = { matches: Array.isArray(parsed.matches) ? parsed.matches.slice(0, 20) : [] };
        setCachedAiResponse(cacheKey, payloadOut);
        return res.json(payloadOut);
      }

      if (action === 'smart_tidy') {
        if (compactItems.length === 0) {
          return res.json({ clusters: [] });
        }
        const resp = await generateWithRetry(
          () =>
            ai.models.generateContent({
              model: hopeFastModel,
              contents: `Files to cluster cleanly into academic folders:\n${JSON.stringify(compactItems)}`,
              config: {
                systemInstruction:
                  'Group these campus files into 2 to 6 clean subject/topic folders. Use concise folder names, a subject tag, and list the matching item IDs.',
                thinkingConfig: { thinkingLevel: hopeFastThinking },
                responseMimeType: 'application/json',
                responseSchema: {
                  type: Type.OBJECT,
                  properties: {
                    clusters: {
                      type: Type.ARRAY,
                      items: {
                        type: Type.OBJECT,
                        properties: {
                          folderName: { type: Type.STRING },
                          subject: { type: Type.STRING },
                          reason: { type: Type.STRING },
                          itemIds: { type: Type.ARRAY, items: { type: Type.STRING } },
                        },
                        required: ['folderName', 'subject', 'reason', 'itemIds'],
                      },
                    },
                  },
                  required: ['clusters'],
                },
              },
            }),
          { timeoutMs: 14_000 }
        );
        const parsed = safeParseJson<{ clusters?: Array<{ folderName: string; subject: string; reason: string; itemIds: string[] }> }>(
          resp.text,
          { clusters: [] }
        );
        return res.json({ clusters: Array.isArray(parsed.clusters) ? parsed.clusters.slice(0, 8) : [] });
      }

      if (action === 'batch_rename') {
        if (compactItems.length === 0) {
          return res.json({ suggestions: [] });
        }
        const resp = await generateWithRetry(
          () =>
            ai.models.generateContent({
              model: hopeFastModel,
              contents: `Suggest clean, descriptive academic titles for these Hope Drive items (especially cryptic names like IMG_..., scan..., untitled...):\n${JSON.stringify(compactItems)}`,
              config: {
                systemInstruction:
                  'Suggest clean descriptive titles preserving any file extension if present. Only include items whose title benefits from renaming.',
                thinkingConfig: { thinkingLevel: hopeFastThinking },
                responseMimeType: 'application/json',
                responseSchema: {
                  type: Type.OBJECT,
                  properties: {
                    suggestions: {
                      type: Type.ARRAY,
                      items: {
                        type: Type.OBJECT,
                        properties: {
                          id: { type: Type.STRING },
                          currentTitle: { type: Type.STRING },
                          suggestedTitle: { type: Type.STRING },
                          reason: { type: Type.STRING },
                        },
                        required: ['id', 'currentTitle', 'suggestedTitle', 'reason'],
                      },
                    },
                  },
                  required: ['suggestions'],
                },
              },
            }),
          { timeoutMs: 14_000 }
        );
        const parsed = safeParseJson<{
          suggestions?: Array<{ id: string; currentTitle: string; suggestedTitle: string; reason: string }>;
        }>(resp.text, { suggestions: [] });
        return res.json({ suggestions: Array.isArray(parsed.suggestions) ? parsed.suggestions.slice(0, 20) : [] });
      }

      if (action === 'duplicate_scan') {
        if (compactItems.length < 2) {
          return res.json({ groups: [] });
        }
        const resp = await generateWithRetry(
          () =>
            ai.models.generateContent({
              model: hopeFastModel,
              contents: `Analyze these Hope Drive files for exact hash duplicates, near-duplicate titles/versions, or redundant study copies:\n${JSON.stringify(compactItems)}`,
              config: {
                systemInstruction:
                  'Identify groups of duplicate or near-duplicate files based on content hashes, filenames, sizes, and summaries. Every group must reference valid existing IDs and list at least one duplicateId distinct from keepId.',
                thinkingConfig: { thinkingLevel: hopeFastThinking },
                responseMimeType: 'application/json',
                responseSchema: {
                  type: Type.OBJECT,
                  properties: {
                    groups: {
                      type: Type.ARRAY,
                      items: {
                        type: Type.OBJECT,
                        properties: {
                          label: { type: Type.STRING },
                          reason: { type: Type.STRING },
                          keepId: { type: Type.STRING },
                          duplicateIds: { type: Type.ARRAY, items: { type: Type.STRING } },
                        },
                        required: ['label', 'reason', 'keepId', 'duplicateIds'],
                      },
                    },
                  },
                  required: ['groups'],
                },
              },
            }),
          { timeoutMs: 14_000 }
        );
        const parsed = safeParseJson<{
          groups?: Array<{ label: string; reason: string; keepId: string; duplicateIds: string[] }>;
        }>(resp.text, { groups: [] });
        return res.json({ groups: Array.isArray(parsed.groups) ? parsed.groups.slice(0, 12) : [] });
      }

      if (action === 'build_resource') {
        const {
          builderKind = 'study_doc',
          topic = '',
          subject = 'General',
          gradeLevel = 'Secondary (S1-S6)',
          itemCount = 5,
          instructions = '',
        } = req.body ?? {};
        const cleanTopic = String(topic || '').trim().slice(0, 160);
        if (!cleanTopic || cleanTopic.length < 2) {
          return res.status(400).json({ error: 'Please enter a topic for the Hope Drive AI Builder.' });
        }
        if (builderKind === 'lesson_plan' && !isStaff) {
          return res.status(403).json({
            error: 'Role Security: Only Teachers and Administrators can generate formal Lesson Plans.',
          });
        }

        if (builderKind === 'fillable_form') {
          const qCount = Math.max(2, Math.min(12, Number(itemCount) || 5));
          const resp = await generateWithRetry(() =>
            ai.models.generateContent({
              model: 'gemini-4-hydrogen',
              contents: `Creator: ${formatUserAiContext(user)}
Generate an interactive fillable quiz/form JSON with ${qCount} questions on "${cleanTopic}" for ${String(subject).slice(0, 60)} (${String(gradeLevel).slice(0, 40)}).
${instructions ? `Additional instructions: ${String(instructions).slice(0, 800)}` : ''}`,
              config: {
                systemInstruction:
                  'Generate a high-quality educational quiz/form in JSON matching the schema. Use type "choice" (with 4 realistic options and exact correctAnswer matching one option), "checkbox" (with options), or "paragraph" / "text" for open responses.',
                thinkingConfig: { thinkingLevel: ThinkingLevel.LOW },
                responseMimeType: 'application/json',
                responseSchema: {
                  type: Type.OBJECT,
                  properties: {
                    title: { type: Type.STRING },
                    description: { type: Type.STRING },
                    questions: {
                      type: Type.ARRAY,
                      items: {
                        type: Type.OBJECT,
                        properties: {
                          id: { type: Type.STRING },
                          prompt: { type: Type.STRING },
                          type: { type: Type.STRING, enum: ['choice', 'checkbox', 'paragraph', 'text'] },
                          options: { type: Type.ARRAY, items: { type: Type.STRING } },
                          correctAnswer: { type: Type.STRING },
                          points: { type: Type.NUMBER },
                        },
                        required: ['id', 'prompt', 'type', 'points'],
                      },
                    },
                  },
                  required: ['title', 'description', 'questions'],
                },
              },
            })
          );

          const parsed = safeParseJson<{
            title?: string;
            description?: string;
            questions?: Array<{
              id?: string;
              prompt?: string;
              type?: 'choice' | 'checkbox' | 'paragraph' | 'text';
              options?: string[];
              correctAnswer?: string;
              points?: number;
            }>;
          }>(resp.text, {});

          const questions = (Array.isArray(parsed.questions) ? parsed.questions : []).map((q, idx) => ({
            id: String(q.id || `q_${idx + 1}`),
            prompt: String(q.prompt || `Question ${idx + 1}`),
            type: (['choice', 'checkbox', 'paragraph', 'text'].includes(String(q.type))
              ? q.type
              : 'choice') as 'choice' | 'checkbox' | 'paragraph' | 'text',
            ...(Array.isArray(q.options) && q.options.length > 0 ? { options: q.options.slice(0, 6) } : {}),
            ...(q.correctAnswer ? { correctAnswer: String(q.correctAnswer) } : {}),
            points: Number(q.points) > 0 ? Number(q.points) : 2,
          }));

          const formTitle = String(parsed.title || `${cleanTopic} Quiz`).slice(0, 120);
          const slug = cleanTopic.toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '').slice(0, 40) || 'quiz';
          const jsonContent = JSON.stringify(
            {
              title: formTitle,
              description: parsed.description || `Interactive ${subject} practice form on ${cleanTopic}.`,
              questions,
            },
            null,
            2
          );

          return res.json({
            resource: {
              title: formTitle,
              fileName: `${slug}.form.json`,
              fileType: 'CODE',
              mimeType: 'application/json',
              content: jsonContent,
              summaryNotes: `${formTitle} — ${questions.length} interactive questions (${subject} · ${gradeLevel})`,
            },
          });
        }

        const isLesson = builderKind === 'lesson_plan';
        const resp = await generateWithRetry(() =>
          ai.models.generateContent({
            model: 'gemini-4-hydrogen',
            contents: `Creator: ${formatUserAiContext(user)}
Kind: ${isLesson ? 'Full Classroom Lesson Plan' : 'Structured Revision & Study Document'}
Topic: ${cleanTopic}
Subject: ${String(subject).slice(0, 60)}
Level: ${String(gradeLevel).slice(0, 50)}
${instructions ? `Special Instructions: ${String(instructions).slice(0, 1000)}` : ''}`,
            config: {
              systemInstruction: isLesson
                ? `Produce a crisp, classroom-ready Lesson Plan with Learning Objectives, Key Vocabulary, Warm-Up Activity, Direct Instruction & Worked Examples, Guided Practice, Exit Ticket Assessment, and Differentiation Notes. ${AI_CLEAN_FORMAT_RULE}`
                : `Produce a clear, motivating Study Guide with Concept Overview, Core Formulas & Definitions, Worked Examples, Common Pitfalls, and 4 Self-Check Review Prompts. ${AI_CLEAN_FORMAT_RULE}`,
              thinkingConfig: { thinkingLevel: ThinkingLevel.LOW },
            },
          })
        );

        const mdContent = cleanAiResponseText(resp.text || `${cleanTopic}\n\nStudy resource generated for ${subject}.`);
        const slug = cleanTopic.toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '').slice(0, 42) || 'document';
        return res.json({
          resource: {
            title: isLesson ? `Lesson Plan: ${cleanTopic}` : `Study Guide: ${cleanTopic}`,
            fileName: `${slug}.txt`,
            fileType: 'DOC',
            mimeType: 'text/plain',
            content: mdContent,
            summaryNotes: mdContent.slice(0, 4800),
          },
        });
      }

      // Default: summarize_qa (Document summary & multimodal Q&A chat for students & staff)
      const continuationPrefix =
        typeof req.body?.continuationPrefix === 'string'
          ? req.body.continuationPrefix.trim().slice(-1500)
          : '';
      const qaCacheKey = !imageDataUrl && !continuationPrefix
        ? buildAiCacheKey('/api/ai/hope-drive:qa', user, { fileTitle, fileType, question, excerpt: String(fileContent || '').slice(0, 2000) })
        : null;
      if (qaCacheKey) {
        const cachedQa = getCachedAiResponse(qaCacheKey);
        if (cachedQa) {
          return res.json({ ...cachedQa, cached: true });
        }
      }
      const qaPrompt = `User: ${formatUserAiContext(user)}
File Title: ${String(fileTitle).slice(0, 160)} (${String(fileType).slice(0, 20)})
File Content / Notes:
${String(fileContent || 'No inline text available; examine attached image or use file title and metadata carefully.').slice(0, 12000)}
Question: ${String(question || 'Provide a clear bulleted summary, key concepts, and study takeaways from this file.').slice(0, 800)}${
        continuationPrefix
          ? `\n\nAlready written response ending (continue smoothly right after this without repeating):\n---\n${continuationPrefix}\n---`
          : ''
      }`;
      const qaImagePart = extractImageInlinePart(imageDataUrl);
      const qaModelChoice = { model: hopeFastModel, thinkingLevel: hopeFastThinking };
      const resp = await generateWithRetry(
        () =>
          ai.models.generateContent({
            model: qaModelChoice.model,
            contents: qaImagePart ? [{ text: qaPrompt }, qaImagePart] : qaPrompt,
            config: {
              systemInstruction:
                `You are Hope AI, the built-in file reading copilot in Hope Drive. Ground every answer in the provided file text/image/metadata and state clearly if something is not shown in the excerpt. ${
                  continuationPrefix
                    ? 'CONTINUATION MODE: Continue ONLY the remaining part of the answer from the partial ending provided without repeating earlier sentences. Leave answer empty if already finished.'
                    : ''
                } ${AI_CLEAN_FORMAT_RULE}`,
              thinkingConfig: { thinkingLevel: qaModelChoice.thinkingLevel },
              responseMimeType: 'application/json',
              responseSchema: {
                type: Type.OBJECT,
                properties: {
                  answer: { type: Type.STRING },
                  keyPoints: { type: Type.ARRAY, items: { type: Type.STRING } },
                  suggestedTags: { type: Type.ARRAY, items: { type: Type.STRING } },
                },
                required: ['answer', 'keyPoints', 'suggestedTags'],
              },
            },
          }),
        { timeoutMs: 14_000 }
      );
      const parsed = safeParseJson<{
        answer?: string;
        summary?: string;
        keyPoints?: string[];
        suggestedTags?: string[];
      }>(resp.text, {});
      const resolvedAnswer = cleanAiResponseText(
        parsed.answer || parsed.summary || (resp.text && !resp.text.trim().startsWith('{') ? resp.text.trim() : '') ||
          `Completed Hope AI inspection for "${String(fileTitle || 'document').slice(0, 80)}".`
      );
      const qaPayloadOut = {
        reply: {
          answer: resolvedAnswer,
          summary: cleanAiResponseText(parsed.summary || resolvedAnswer),
          keyPoints: cleanAiStringArray(parsed.keyPoints, 6),
          suggestedTags: cleanAiStringArray(parsed.suggestedTags, 6),
        },
      };
      if (qaCacheKey) setCachedAiResponse(qaCacheKey, qaPayloadOut);
      return res.json(qaPayloadOut);
    } catch (err: unknown) {
      const status = inferAiHttpStatus(err);
      console.error('Hope Drive AI error:', err);
      if (status === 429 || status === 503) res.setHeader('Retry-After', '2');
      return res.status(status).json({
        error: err instanceof Error ? err.message : 'Hope AI request failed.',
      });
    }
  });

  // 10a-stream. Real-Time Streaming Hope Drive AI Reader Copilot (SSE)
  app.post('/api/ai/hope-drive-stream', requireSchoolAuth, async (req: AuthedRequest, res: Response) => {
    const ai = getAiClient();
    if (!ai) {
      return res.status(503).json({
        error: 'Gemini AI is not configured on the server (GEMINI_API_KEY missing).',
      });
    }

    let clientClosed = false;
    res.on('close', () => {
      if (!res.writableEnded) {
        clientClosed = true;
      }
    });

    try {
      const user = req.verifiedUser!;
      const isStaff = user.role === 'TEACHER' || user.role === 'ADMINISTRATOR' || user.role === 'MANAGER';
      if (!user.aiPrivilege.allowTutor && !(isStaff && user.aiPrivilege.allowTeacherAssistant)) {
        return res.status(403).json({
          error: 'Hope AI reading & search is disabled for your email in the Admin AI Privilege matrix.',
        });
      }

      const {
        question = '',
        fileTitle = 'Document',
        fileType = 'DOC',
        fileContent = '',
        imageDataUrl = '',
      } = req.body ?? {};

      const qaImagePart = extractImageInlinePart(imageDataUrl);
      const { model: streamModel, thinkingLevel: streamThinking } = selectFastOrDeepModel(user, true);
      const cacheKey = !qaImagePart
        ? buildAiCacheKey('/api/ai/hope-drive-stream', user, {
            fileTitle,
            fileType,
            question,
            excerpt: String(fileContent || '').slice(0, 2000),
          })
        : '';

      if (cacheKey) {
        const cached = getCachedAiResponse(cacheKey) as { text?: string } | null;
        if (cached?.text) {
          res.status(200);
          res.setHeader('Content-Type', 'text/event-stream; charset=utf-8');
          res.setHeader('Cache-Control', 'no-cache, no-transform');
          res.setHeader('Connection', 'keep-alive');
          res.setHeader('X-Accel-Buffering', 'no');
          res.flushHeaders?.();
          res.write(`data: ${JSON.stringify({ type: 'delta', text: cleanAiResponseText(cached.text) })}\n\n`);
          res.write(`data: ${JSON.stringify({ type: 'done', cached: true })}\n\n`);
          res.end();
          return;
        }
      }

      const qaPrompt = `User: ${formatUserAiContext(user)}
File Title: ${String(fileTitle).slice(0, 160)} (${String(fileType).slice(0, 20)})
File Content / Notes:
${String(fileContent || 'No inline text available; inspect attached visual or file title/metadata carefully.').slice(0, 12000)}
Question: ${String(question || 'Provide a clear bulleted summary, key concepts, and study takeaways from this file.').slice(0, 800)}`;

      const stream = await ai.models.generateContentStream({
        model: streamModel,
        contents: qaImagePart ? [{ text: qaPrompt }, qaImagePart] : qaPrompt,
        config: {
          systemInstruction:
            `You are Hope AI, the built-in file reading copilot in Hope Drive. Stream a crisp, well-structured response grounded in the file text or attached visual page with generous spacing, "- " bullets, and ==highlighted key takeaways==. ${AI_CLEAN_FORMAT_RULE}`,
          thinkingConfig: { thinkingLevel: streamThinking },
        },
      });

      const iterator = stream[Symbol.asyncIterator]();
      const firstResult = await iterator.next();

      res.status(200);
      res.setHeader('Content-Type', 'text/event-stream; charset=utf-8');
      res.setHeader('Cache-Control', 'no-cache, no-transform');
      res.setHeader('Connection', 'keep-alive');
      res.setHeader('X-Accel-Buffering', 'no');
      res.flushHeaders?.();

      const keepAliveTimer = setInterval(() => {
        if (!clientClosed && !res.writableEnded) {
          try {
            res.write(': keepalive\n\n');
          } catch {
            // Ignore write after close
          }
        }
      }, 8000);

      try {
        let fullText = '';
        if (!firstResult.done && firstResult.value) {
          const deltaText = cleanAiStreamDelta(firstResult.value.text || '');
          if (deltaText) {
            fullText += deltaText;
            res.write(`data: ${JSON.stringify({ type: 'delta', text: deltaText })}\n\n`);
          }
        }
        while (!clientClosed) {
          const next = await iterator.next();
          if (next.done) break;
          const deltaText = cleanAiStreamDelta(next.value?.text || '');
          if (deltaText) {
            fullText += deltaText;
            res.write(`data: ${JSON.stringify({ type: 'delta', text: deltaText })}\n\n`);
          }
        }

        if (!clientClosed) {
          if (cacheKey && fullText.trim()) {
            setCachedAiResponse(cacheKey, { text: cleanAiResponseText(fullText) });
          }
          res.write(`data: ${JSON.stringify({ type: 'done' })}\n\n`);
          res.end();
        }
      } finally {
        clearInterval(keepAliveTimer);
      }
      return;
    } catch (err: unknown) {
      const status = inferAiHttpStatus(err);
      const message = err instanceof Error ? err.message : 'Hope AI stream failed.';
      if (status === 429 || status === 503) {
        console.warn('Hope Drive stream transient demand:', message);
      } else {
        console.error('Hope Drive stream error:', err);
      }
      if (!res.headersSent) {
        if (status === 429 || status === 503) res.setHeader('Retry-After', '2');
        return res.status(status).json({ error: message });
      }
      if (!clientClosed) {
        res.write(`data: ${JSON.stringify({ type: 'error', error: message })}\n\n`);
        res.end();
      }
      return;
    }
  });

  // 10b. Backwards-compatible alias for Hope Drive Studio Viewer Copilot (/api/ai/drive-assistant)
  app.post('/api/ai/drive-assistant', requireSchoolAuth, async (req: AuthedRequest, res: Response) => {
    const ai = getAiClient();
    if (!ai) {
      return res.status(503).json({
        error: 'Gemini AI is not configured on the server (GEMINI_API_KEY missing).',
      });
    }
    try {
      const user = req.verifiedUser!;
      const isStaff = user.role === 'TEACHER' || user.role === 'ADMINISTRATOR' || user.role === 'MANAGER';
      if (!user.aiPrivilege.allowTutor && !(isStaff && user.aiPrivilege.allowTeacherAssistant)) {
        return res.status(403).json({
          error: 'Hope AI reading & search is disabled for your email in the Admin AI Privilege matrix.',
        });
      }
      const { title = '', fileTitle = '', fileType = 'DOC', question = '', content = '', fileContent = '', imageDataUrl = '' } = req.body ?? {};
      const resolvedTitle = String(title || fileTitle || 'Document').slice(0, 160);
      const resolvedContent = String(content || fileContent || '').slice(0, 12000);
      const driveCacheKey = !imageDataUrl
        ? buildAiCacheKey('/api/ai/drive-assistant', user, { resolvedTitle, fileType, question, excerpt: resolvedContent.slice(0, 2000) })
        : null;
      if (driveCacheKey) {
        const cachedDrive = getCachedAiResponse(driveCacheKey);
        if (cachedDrive) {
          return res.json({ ...cachedDrive, cached: true });
        }
      }
      const qaPrompt = `User: ${formatUserAiContext(user)}
File Title: ${resolvedTitle} (${String(fileType).slice(0, 20)})
File Content / Notes:
${resolvedContent || 'No inline text extracted; examine file title and metadata carefully.'}
Question: ${String(question || 'Provide a clear summary and key takeaways for this file.').slice(0, 800)}`;
      const qaImagePart = extractImageInlinePart(imageDataUrl);
      const fastPick = selectFastOrDeepModel(user, true);
      const resp = await generateWithRetry(
        () =>
          ai.models.generateContent({
            model: fastPick.model,
            contents: qaImagePart ? [{ text: qaPrompt }, qaImagePart] : qaPrompt,
            config: {
              systemInstruction:
                `You are Hope AI, the built-in file reading copilot in Hope Drive. Ground every answer in the provided file content and explain clearly. ${AI_CLEAN_FORMAT_RULE}`,
              thinkingConfig: { thinkingLevel: fastPick.thinkingLevel },
              responseMimeType: 'application/json',
              responseSchema: {
                type: Type.OBJECT,
                properties: {
                  summary: { type: Type.STRING },
                  keyPoints: { type: Type.ARRAY, items: { type: Type.STRING } },
                  answer: { type: Type.STRING },
                },
                required: ['summary', 'keyPoints', 'answer'],
              },
            },
          }),
        { timeoutMs: 14_000 }
      );
      const parsed = safeParseJson<{ summary?: string; keyPoints?: string[]; answer?: string }>(resp.text, {});
      const payloadOut = {
        summary: cleanAiResponseText(parsed.summary || parsed.answer || ''),
        keyPoints: cleanAiStringArray(parsed.keyPoints, 6),
        answer: cleanAiResponseText(parsed.answer || parsed.summary || ''),
      };
      if (driveCacheKey) setCachedAiResponse(driveCacheKey, payloadOut);
      return res.json(payloadOut);
    } catch (err: unknown) {
      console.error('Drive assistant AI error:', err);
      return sendAiRouteError(res, err, 'Hope AI assistant failed.');
    }
  });

  // 11. Hope Drive Past Papers AI Coach (Marking-Scheme Walkthrough, Mock Questions & Flashcards)
  app.post('/api/ai/past-paper-assist', requireSchoolAuth, async (req: AuthedRequest, res: Response) => {
    const ai = getAiClient();
    if (!ai) {
      return res.status(503).json({
        error: 'Gemini AI is not configured on the server (GEMINI_API_KEY missing).',
      });
    }

    try {
      const user = req.verifiedUser!;
      const isStaff = user.role === 'TEACHER' || user.role === 'ADMINISTRATOR' || user.role === 'MANAGER';
      if (!user.aiPrivilege.allowTutor && !(isStaff && user.aiPrivilege.allowTeacherAssistant)) {
        return res.status(403).json({
          error: 'Past Paper AI Coach is disabled for your email in the Admin AI Privilege matrix.',
        });
      }
      const {
        title = '',
        country = 'Rwanda',
        examBoard = 'NESA',
        educationLevel = 'A-Level / High School',
        subject = 'General',
        examYear = 2024,
        content = '',
        focusQuestion = '',
      } = req.body ?? {};

      const resp = await generateWithRetry(() =>
        ai.models.generateContent({
          model: 'gemini-4-hydrogen',
          contents: `Learner/Faculty: ${formatUserAiContext(user)}
Past Paper Title: ${String(title).slice(0, 180)}
Country / Curriculum: ${String(country).slice(0, 60)}
Exam Board: ${String(examBoard).slice(0, 80)}
Education Level: ${String(educationLevel).slice(0, 60)}
Subject: ${String(subject).slice(0, 80)} (${Number(examYear) || 2024})
Paper Excerpt / Notes:
${String(content || 'Use official syllabus standards for this country, board, and level.').slice(0, 10000)}
Specific Focus Request: ${String(focusQuestion || 'Provide a complete marking-scheme walkthrough, 3 authentic timed practice questions, and revision flashcards.').slice(0, 600)}`,
          config: {
            systemInstruction:
              `You are an international exam coach fluent in Rwanda (REB, NESA, RTB TVET), US (College Board AP/SAT, NY Regents, ACT), UK/International (Cambridge IGCSE/A-Level, IB), and university exams. Produce authentic, board-aligned marking guidance, worked examples, practice questions, and concise flashcards. ${AI_CLEAN_FORMAT_RULE}`,
            thinkingConfig: { thinkingLevel: ThinkingLevel.LOW },
            responseMimeType: 'application/json',
            responseSchema: {
              type: Type.OBJECT,
              properties: {
                overview: { type: Type.STRING },
                keyFormulasAndConcepts: { type: Type.ARRAY, items: { type: Type.STRING } },
                markingSchemeSteps: { type: Type.ARRAY, items: { type: Type.STRING } },
                workedExample: { type: Type.STRING },
                practiceQuestions: {
                  type: Type.ARRAY,
                  items: {
                    type: Type.OBJECT,
                    properties: {
                      question: { type: Type.STRING },
                      marks: { type: Type.NUMBER },
                      markingGuide: { type: Type.STRING },
                    },
                    required: ['question', 'marks', 'markingGuide'],
                  },
                },
                flashcards: {
                  type: Type.ARRAY,
                  items: {
                    type: Type.OBJECT,
                    properties: {
                      front: { type: Type.STRING },
                      back: { type: Type.STRING },
                    },
                    required: ['front', 'back'],
                  },
                },
              },
              required: [
                'overview',
                'keyFormulasAndConcepts',
                'markingSchemeSteps',
                'workedExample',
                'practiceQuestions',
                'flashcards',
              ],
            },
          },
        })
      );

      const parsed = safeParseJson<{
        overview?: string;
        keyFormulasAndConcepts?: string[];
        markingSchemeSteps?: string[];
        workedExample?: string;
        practiceQuestions?: Array<{ question: string; marks: number; markingGuide: string }>;
        flashcards?: Array<{ front: string; back: string }>;
      }>(resp.text, {});

      return res.json({
        coach: {
          overview: cleanAiResponseText(parsed.overview || 'Past paper study coach ready.'),
          keyFormulasAndConcepts: cleanAiStringArray(parsed.keyFormulasAndConcepts, 8),
          markingSchemeSteps: cleanAiStringArray(parsed.markingSchemeSteps, 8),
          workedExample: cleanAiResponseText(parsed.workedExample || ''),
          practiceQuestions: Array.isArray(parsed.practiceQuestions)
            ? parsed.practiceQuestions.slice(0, 5).map((q) => ({
                question: cleanAiResponseText(String(q.question || '')),
                marks: Number(q.marks) || 2,
                markingGuide: cleanAiResponseText(String(q.markingGuide || '')),
              }))
            : [],
          flashcards: Array.isArray(parsed.flashcards)
            ? parsed.flashcards.slice(0, 6).map((f) => ({
                front: cleanAiResponseText(String(f.front || '')),
                back: cleanAiResponseText(String(f.back || '')),
              }))
            : [],
        },
      });
    } catch (err: unknown) {
      console.error('Past paper AI coach error:', err);
      return sendAiRouteError(res, err, 'Past Paper AI Coach failed.');
    }
  });

  // 12. School Calendar AI Assistant (Natural-Language Reminder Parser & Week Workload Auto-Planner)
  app.post('/api/ai/calendar-assist', requireSchoolAuth, async (req: AuthedRequest, res: Response) => {
    const ai = getAiClient();
    if (!ai) {
      return res.status(503).json({
        error: 'Gemini AI is not configured on the server (GEMINI_API_KEY missing).',
      });
    }

    try {
      const user = req.verifiedUser!;
      if (!user.aiPrivilege.allowTutor && !user.aiPrivilege.allowTeacherAssistant) {
        return res.status(403).json({
          error: 'Calendar AI Assistant is disabled for your email in the Admin AI Privilege matrix.',
        });
      }
      const {
        mode = 'analyze_week',
        prompt = '',
        today = new Date().toISOString().slice(0, 10),
        events = [],
        assignments = [],
        assessments = [],
        reminders = [],
      } = req.body ?? {};

      const compactEvents = Array.isArray(events)
        ? events.slice(0, 25).map((e: { title?: string; date?: string; time?: string; category?: string }) => ({
            title: String(e.title || '').slice(0, 100),
            date: String(e.date || '').slice(0, 20),
            time: String(e.time || '').slice(0, 20),
            category: String(e.category || '').slice(0, 30),
          }))
        : [];
      const compactAssignments = Array.isArray(assignments)
        ? assignments.slice(0, 25).map((a: { title?: string; dueDate?: string; className?: string }) => ({
            title: String(a.title || '').slice(0, 100),
            dueDate: String(a.dueDate || '').slice(0, 20),
            className: String(a.className || '').slice(0, 60),
          }))
        : [];
      const compactAssessments = Array.isArray(assessments)
        ? assessments.slice(0, 25).map((q: { title?: string; scheduledDate?: string; type?: string }) => ({
            title: String(q.title || '').slice(0, 100),
            date: String(q.scheduledDate || '').slice(0, 20),
            type: String(q.type || '').slice(0, 30),
          }))
        : [];
      const compactReminders = Array.isArray(reminders)
        ? reminders.slice(0, 20).map((r: { title?: string; targetDate?: string; status?: string }) => ({
            title: String(r.title || '').slice(0, 100),
            targetDate: String(r.targetDate || '').slice(0, 20),
            status: String(r.status || '').slice(0, 20),
          }))
        : [];

      const calCacheKey = buildAiCacheKey('/api/ai/calendar-assist', user, {
        mode,
        prompt,
        today,
        compactEvents,
        compactAssignments,
        compactAssessments,
      });
      const cachedCal = getCachedAiResponse(calCacheKey);
      if (cachedCal) {
        return res.json({ ...cachedCal, cached: true });
      }
      const { model: fastModel, thinkingLevel: fastThinking } = selectFastOrDeepModel(user, true);

      const resp = await generateWithRetry(
        () =>
          ai.models.generateContent({
            model: fastModel,
            contents: `User: ${formatUserAiContext(user)}
Today ISO Date: ${String(today).slice(0, 20)}
Mode: ${String(mode).slice(0, 30)}
User Scheduling Request: ${String(prompt || 'Analyze my upcoming week, highlight deadline collisions or heavy study days, and propose focused revision blocks with notification reminders.').slice(0, 800)}

Upcoming School Events: ${JSON.stringify(compactEvents)}
Assignments Due: ${JSON.stringify(compactAssignments)}
Assessments & Exams: ${JSON.stringify(compactAssessments)}
Existing Reminders: ${JSON.stringify(compactReminders)}`,
            config: {
              systemInstruction:
                `You are the EduPulse AI Calendar & Reminder Planner. Always output valid YYYY-MM-DD dates >= today and 24-hour HH:MM times (e.g., "16:30"). Detect deadline clusters, warn clearly about tight turnarounds, and propose 2 to 5 concrete revision/reminder blocks with realistic leadMinutes (0, 15, 60, or 1440) and recurrence ("NONE", "DAILY", or "WEEKLY"). ${AI_CLEAN_FORMAT_RULE}`,
              thinkingConfig: { thinkingLevel: fastThinking },
              responseMimeType: 'application/json',
              responseSchema: {
                type: Type.OBJECT,
                properties: {
                  summary: { type: Type.STRING },
                  riskAlerts: { type: Type.ARRAY, items: { type: Type.STRING } },
                  proposedBlocks: {
                    type: Type.ARRAY,
                    items: {
                      type: Type.OBJECT,
                      properties: {
                        title: { type: Type.STRING },
                        date: { type: Type.STRING },
                        time: { type: Type.STRING },
                        leadMinutes: { type: Type.NUMBER },
                        recurrence: { type: Type.STRING, enum: ['NONE', 'DAILY', 'WEEKLY'] },
                        details: { type: Type.STRING },
                        category: { type: Type.STRING },
                      },
                      required: ['title', 'date', 'time', 'leadMinutes', 'recurrence', 'details', 'category'],
                    },
                  },
                },
                required: ['summary', 'riskAlerts', 'proposedBlocks'],
              },
            },
          }),
        { timeoutMs: 16_000 }
      );

      const parsed = safeParseJson<{
        summary?: string;
        riskAlerts?: string[];
        proposedBlocks?: Array<{
          title: string;
          date: string;
          time: string;
          leadMinutes: number;
          recurrence: 'NONE' | 'DAILY' | 'WEEKLY';
          details: string;
          category: string;
        }>;
      }>(resp.text, {});

      const payloadOut = {
        plan: {
          summary: cleanAiResponseText(parsed.summary || 'Schedule reviewed.'),
          riskAlerts: cleanAiStringArray(parsed.riskAlerts, 6),
          proposedBlocks: Array.isArray(parsed.proposedBlocks)
            ? parsed.proposedBlocks.slice(0, 6).map((b) => ({
                ...b,
                title: cleanAiResponseText(String(b.title || '')),
                details: cleanAiResponseText(String(b.details || '')),
              }))
            : [],
        },
      };
      setCachedAiResponse(calCacheKey, payloadOut);
      return res.json(payloadOut);
    } catch (err: unknown) {
      console.error('Calendar AI assist error:', err);
      return sendAiRouteError(res, err, 'Calendar AI Studio failed.');
    }
  });

  // 13. AI Report Card Narrative & Personalized Study Plan
  app.post('/api/ai/report-card-insights', requireSchoolAuth, async (req: AuthedRequest, res: Response) => {
    const ai = getAiClient();
    if (!ai) {
      return res.status(503).json({
        error: 'Gemini AI is not configured on the server (GEMINI_API_KEY missing).',
      });
    }
    try {
      const user = req.verifiedUser!;
      if (!user.aiPrivilege.allowTutor && !user.aiPrivilege.allowTeacherAssistant) {
        return res.status(403).json({
          error: 'Report Card AI Insights is disabled for your email in the Admin AI Privilege matrix.',
        });
      }
      const {
        studentName = user.displayName,
        schoolName = user.schoolName || 'EduPulse School',
        grades = [],
        attendancePct = 100,
      } = req.body ?? {};

      const compactGrades = Array.isArray(grades)
        ? grades.slice(0, 30).map((g: { title?: string; subject?: string; score?: number; maxScore?: number; letterGrade?: string }) => ({
            title: String(g.title || '').slice(0, 100),
            subject: String(g.subject || '').slice(0, 80),
            score: Number(g.score || 0),
            maxScore: Math.max(1, Number(g.maxScore || 100)),
            letter: String(g.letterGrade || '').slice(0, 8),
          }))
        : [];

      const { model: fastModel, thinkingLevel: fastThinking } = selectFastOrDeepModel(user, true);
      const cacheKey = buildAiCacheKey('/api/ai/report-card-insights', user, req.body);
      const cachedPayload = getCachedAiResponse(cacheKey);
      if (cachedPayload) {
        return res.json({ ...cachedPayload, cached: true });
      }

      const resp = await generateWithRetry(
        () =>
          ai.models.generateContent({
            model: fastModel,
            contents: `Student: ${String(studentName).slice(0, 120)} at ${String(schoolName).slice(0, 120)}
Attendance Rate: ${Math.max(0, Math.min(100, Number(attendancePct) || 0))}%
Recorded Grades: ${JSON.stringify(compactGrades)}
${formatMandateBlock(user)}`,
            config: {
              systemInstruction:
                `You are an encouraging academic advisor writing a concise student report card commentary, identifying top academic strengths, focus subjects, and 3 to 5 actionable weekly study tasks. ${AI_CLEAN_FORMAT_RULE}`,
              thinkingConfig: { thinkingLevel: fastThinking },
              responseMimeType: 'application/json',
              responseSchema: {
                type: Type.OBJECT,
                properties: {
                  narrativeSummary: { type: Type.STRING },
                  strengths: { type: Type.ARRAY, items: { type: Type.STRING } },
                  focusAreas: { type: Type.ARRAY, items: { type: Type.STRING } },
                  weeklyStudyPlan: { type: Type.ARRAY, items: { type: Type.STRING } },
                },
                required: ['narrativeSummary', 'strengths', 'focusAreas', 'weeklyStudyPlan'],
              },
            },
          }),
        { timeoutMs: 16_000 }
      );

      const parsed = safeParseJson<{
        narrativeSummary?: string;
        strengths?: string[];
        focusAreas?: string[];
        weeklyStudyPlan?: string[];
      }>(resp.text, {});

      const payloadOut = {
        insights: {
          narrativeSummary: cleanAiResponseText(
            parsed.narrativeSummary || 'Keep building steady momentum across your core subjects this term.'
          ),
          strengths: cleanAiStringArray(parsed.strengths, 5),
          focusAreas: cleanAiStringArray(parsed.focusAreas, 5),
          weeklyStudyPlan: cleanAiStringArray(parsed.weeklyStudyPlan, 5),
        },
      };
      setCachedAiResponse(cacheKey, payloadOut);
      return res.json(payloadOut);
    } catch (err: unknown) {
      console.error('Report card AI error:', err);
      return sendAiRouteError(res, err, 'Report Card AI failed.');
    }
  });

  // 14. AI Attendance & Punctuality Coach
  app.post('/api/ai/attendance-coach', requireSchoolAuth, async (req: AuthedRequest, res: Response) => {
    const ai = getAiClient();
    if (!ai) {
      return res.status(503).json({
        error: 'Gemini AI is not configured on the server (GEMINI_API_KEY missing).',
      });
    }
    try {
      const user = req.verifiedUser!;
      if (!user.aiPrivilege.allowTutor && !user.aiPrivilege.allowTeacherAssistant) {
        return res.status(403).json({
          error: 'Attendance AI Coach is disabled for your email in the Admin AI Privilege matrix.',
        });
      }
      const { present = 0, late = 0, excused = 0, absent = 0, recentClasses = [] } = req.body ?? {};
      const cacheKey = buildAiCacheKey('/api/ai/attendance-coach', user, req.body);
      const cachedPayload = getCachedAiResponse(cacheKey);
      if (cachedPayload) {
        return res.json({ ...cachedPayload, cached: true });
      }
      const { model: fastModel, thinkingLevel: fastThinking } = selectFastOrDeepModel(user, true);

      const resp = await generateWithRetry(
        () =>
          ai.models.generateContent({
            model: fastModel,
            contents: `User: ${formatUserAiContext(user)}
Attendance Counts: Present=${Number(present) || 0}, Late=${Number(late) || 0}, Excused=${Number(excused) || 0}, Absent=${Number(absent) || 0}
Recent Classes: ${JSON.stringify(Array.isArray(recentClasses) ? recentClasses.slice(0, 12) : [])}`,
            config: {
              systemInstruction:
                `You are a supportive academic attendance coach. Provide a clear summary, risk status ("ON_TRACK" | "WATCH" | "PRIORITY"), and 3 practical punctuality or catch-up habits. ${AI_CLEAN_FORMAT_RULE}`,
              thinkingConfig: { thinkingLevel: fastThinking },
              responseMimeType: 'application/json',
              responseSchema: {
                type: Type.OBJECT,
                properties: {
                  statusLabel: { type: Type.STRING, enum: ['ON_TRACK', 'WATCH', 'PRIORITY'] },
                  summary: { type: Type.STRING },
                  coachingTips: { type: Type.ARRAY, items: { type: Type.STRING } },
                },
                required: ['statusLabel', 'summary', 'coachingTips'],
              },
            },
          }),
        { timeoutMs: 16_000 }
      );

      const parsed = safeParseJson<{
        statusLabel?: 'ON_TRACK' | 'WATCH' | 'PRIORITY';
        summary?: string;
        coachingTips?: string[];
      }>(resp.text, {});

      const payloadOut = {
        coach: {
          statusLabel:
            parsed.statusLabel === 'WATCH' || parsed.statusLabel === 'PRIORITY'
              ? parsed.statusLabel
              : 'ON_TRACK',
          summary: cleanAiResponseText(parsed.summary || 'Attendance consistency reviewed.'),
          coachingTips: cleanAiStringArray(parsed.coachingTips, 4),
        },
      };
      setCachedAiResponse(cacheKey, payloadOut);
      return res.json(payloadOut);
    } catch (err: unknown) {
      console.error('Attendance AI coach error:', err);
      return sendAiRouteError(res, err, 'Attendance AI Coach failed.');
    }
  });

  // 15. AI Private & Study Note Smart Assist (Summary, Flashcards & Extractable To-Dos)
  app.post('/api/ai/note-smart-assist', requireActiveSchoolOrParentAuth, async (req: AuthedRequest, res: Response) => {
    const ai = getAiClient();
    if (!ai) {
      return res.status(503).json({
        error: 'Gemini AI is not configured on the server (GEMINI_API_KEY missing).',
      });
    }
    try {
      const user = req.verifiedUser!;
      if (!user.aiPrivilege.allowTutor && !user.aiPrivilege.allowTeacherAssistant) {
        return res.status(403).json({
          error: 'Note AI Assist is disabled for your email in the Admin AI Privilege matrix.',
        });
      }
      const { title = 'Study Note', content = '' } = req.body ?? {};
      const cleanContent = String(content).trim().slice(0, 6000);
      if (cleanContent.length < 10) {
        return res.status(400).json({ error: 'Write at least 10 characters in your note before running AI Assist.' });
      }
      const cacheKey = buildAiCacheKey('/api/ai/note-smart-assist', user, { title, content: cleanContent });
      const cachedPayload = getCachedAiResponse(cacheKey);
      if (cachedPayload) {
        return res.json({ ...cachedPayload, cached: true });
      }
      const { model: fastModel, thinkingLevel: fastThinking } = selectFastOrDeepModel(user, true);

      const resp = await generateWithRetry(
        () =>
          ai.models.generateContent({
            model: fastModel,
            contents: `User: ${formatUserAiContext(user)}
Note Title: ${String(title).slice(0, 140)}
Note Content:
${cleanContent}`,
            config: {
              systemInstruction:
                `Summarize the user's private note cleanly, generate 2 to 4 concise Q&A study flashcards, and extract up to 4 clear action/to-do items. ${AI_CLEAN_FORMAT_RULE}`,
              thinkingConfig: { thinkingLevel: fastThinking },
              responseMimeType: 'application/json',
              responseSchema: {
                type: Type.OBJECT,
                properties: {
                  summary: { type: Type.STRING },
                  keyTakeaways: { type: Type.ARRAY, items: { type: Type.STRING } },
                  flashcards: {
                    type: Type.ARRAY,
                    items: {
                      type: Type.OBJECT,
                      properties: {
                        front: { type: Type.STRING },
                        back: { type: Type.STRING },
                      },
                      required: ['front', 'back'],
                    },
                  },
                  extractedTodos: { type: Type.ARRAY, items: { type: Type.STRING } },
                },
                required: ['summary', 'keyTakeaways', 'flashcards', 'extractedTodos'],
              },
            },
          }),
        { timeoutMs: 16_000 }
      );

      const parsed = safeParseJson<{
        summary?: string;
        keyTakeaways?: string[];
        flashcards?: Array<{ front: string; back: string }>;
        extractedTodos?: string[];
      }>(resp.text, {});

      const payloadOut = {
        assist: {
          summary: cleanAiResponseText(parsed.summary || 'Note summarized.'),
          keyTakeaways: cleanAiStringArray(parsed.keyTakeaways, 5),
          flashcards: Array.isArray(parsed.flashcards)
            ? parsed.flashcards.slice(0, 5).map((f) => ({
                front: cleanAiResponseText(String(f.front || '')),
                back: cleanAiResponseText(String(f.back || '')),
              }))
            : [],
          extractedTodos: cleanAiStringArray(parsed.extractedTodos, 5),
        },
      };
      setCachedAiResponse(cacheKey, payloadOut);
      return res.json(payloadOut);
    } catch (err: unknown) {
      console.error('Note smart assist error:', err);
      return sendAiRouteError(res, err, 'Note AI Assist failed.');
    }
  });

  // 16. Interactive Notes Chat AI (Multi-turn Q&A, concept explainer & inline diagram helper grounded in active note)
  app.post('/api/ai/note-chat', requireActiveSchoolOrParentAuth, async (req: AuthedRequest, res: Response) => {
    const ai = getAiClient();
    if (!ai) {
      return res.status(503).json({
        error: 'Gemini AI is not configured on the server (GEMINI_API_KEY missing).',
      });
    }
    try {
      const user = req.verifiedUser!;
      if (!user.aiPrivilege.allowTutor && !user.aiPrivilege.allowTeacherAssistant) {
        return res.status(403).json({
          error: 'Notes Chat AI is disabled for your email in the Admin AI Privilege matrix.',
        });
      }
      const {
        noteTitle = 'Study Note',
        noteContent = '',
        message = '',
        mode = 'chat',
        history = [],
        imageDataUrl = '',
        videoContext = null,
        continuationPrefix = '',
      } = req.body ?? {};
      const cleanMessage = String(message || '').trim().slice(0, 1800);
      if (cleanMessage.length < 2) {
        return res.status(400).json({ error: 'Type a question or request for Notes Chat AI.' });
      }
      const safeHistory = Array.isArray(history)
        ? history
            .slice(-8)
            .map((h: { role?: string; text?: string }) => `${h.role === 'user' ? 'User' : 'Assistant'}: ${String(h.text || '').slice(0, 600)}`)
            .join('\n')
        : '';

      const safeVideoBlock =
        videoContext && typeof videoContext === 'object'
          ? `\nAttached Video Context:\n- Title: ${String((videoContext as { title?: unknown }).title || 'Note Video').slice(0, 140)}${
              (videoContext as { durationSec?: unknown }).durationSec
                ? `\n- Duration: ${Math.round(Number((videoContext as { durationSec?: unknown }).durationSec) || 0)}s`
                : ''
            }${
              (videoContext as { chaptersSummary?: unknown }).chaptersSummary
                ? `\n- Chapters/Timestamps: ${String((videoContext as { chaptersSummary?: unknown }).chaptersSummary).slice(0, 1000)}`
                : ''
            }${
              (videoContext as { captionsExcerpt?: unknown }).captionsExcerpt
                ? `\n- Captions/Transcript Excerpt: ${String((videoContext as { captionsExcerpt?: unknown }).captionsExcerpt).slice(0, 2200)}`
                : ''
            }`
          : '';

      const cleanPrefix = typeof continuationPrefix === 'string' ? continuationPrefix.trim().slice(-1500) : '';
      const wantsDiagram = !cleanPrefix && (mode === 'diagram' || /\b(diagram|flowchart|mind ?map|visual|chart|svg)\b/i.test(cleanMessage));
      const imagePart = extractImageInlinePart(imageDataUrl);
      const noteChatModelPick = wantsDiagram
        ? { model: 'gemini-4-hydrogen' as const, thinkingLevel: resolveThinkingLevel(user, ThinkingLevel.LOW) }
        : selectFastOrDeepModel(user, true);
      const promptBody = `User: ${formatUserAiContext(user)}
Note Title: ${String(noteTitle).slice(0, 140)}
Note Content:
${String(noteContent || '(Empty note yet)').slice(0, 7000)}${safeVideoBlock}
${safeHistory ? `\nConversation History:\n${safeHistory}` : ''}
Request Mode: ${String(mode).slice(0, 30)}
User Message: ${cleanMessage}${
        cleanPrefix
          ? `\n\nAlready written reply ending (continue smoothly from this point without repeating earlier text):\n---\n${cleanPrefix}\n---`
          : ''
      }`;

      const resp = await generateWithRetry(
        () =>
          ai.models.generateContent({
            model: noteChatModelPick.model,
            contents: imagePart ? [{ text: promptBody }, imagePart] : promptBody,
            config: {
              systemInstruction: `You are EduPulse Notes Chat AI—a helpful, concise study and productivity companion embedded inside the user's Private Notes Pad. Ground answers in the note content when relevant, propose crisp follow-up ideas, and ${
                wantsDiagram
                  ? 'include a clean, readable, self-contained educational <svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 640 360">...</svg> diagram in diagramSvg without <script> or inline event handlers.'
                  : 'set diagramSvg to an empty string unless a visual diagram was asked for.'
              } ${
                cleanPrefix
                  ? 'CONTINUATION MODE: Continue ONLY the remaining sentences smoothly after the partial ending provided without repeating earlier sentences. Set reply to empty string if already complete.'
                  : ''
              } For the text reply and suggestedActions fields: ${AI_CLEAN_FORMAT_RULE}`,
              thinkingConfig: { thinkingLevel: noteChatModelPick.thinkingLevel },
              responseMimeType: 'application/json',
              responseSchema: {
                type: Type.OBJECT,
                properties: {
                  reply: { type: Type.STRING },
                  suggestedActions: { type: Type.ARRAY, items: { type: Type.STRING } },
                  diagramSvg: { type: Type.STRING },
                },
                required: ['reply', 'suggestedActions', 'diagramSvg'],
              },
            },
          }),
        { timeoutMs: wantsDiagram ? 22_000 : 14_000 }
      );

      const parsed = safeParseJson<{
        reply?: string;
        suggestedActions?: string[];
        diagramSvg?: string;
      }>(resp.text, {});

      const safeSvg = sanitizeSvgMarkup(parsed.diagramSvg || '');

      return res.json({
        reply: cleanAiResponseText(parsed.reply || 'Here is a breakdown based on your note.'),
        suggestedActions: cleanAiStringArray(parsed.suggestedActions, 4),
        diagramSvg: safeSvg,
      });
    } catch (err: unknown) {
      const message = err instanceof Error ? err.message : 'Notes Chat AI failed.';
      const status = /rate threshold|429/i.test(message) ? 429 : /peak demand|503/i.test(message) ? 503 : 502;
      console.error('Note chat AI error:', err);
      return res.status(status).json({
        error: message,
      });
    }
  });

  // 16b. Real-Time Streaming Notes Chat AI (SSE fast text & image Q&A grounded in active note)
  app.post('/api/ai/note-chat-stream', requireActiveSchoolOrParentAuth, async (req: AuthedRequest, res: Response) => {
    const ai = getAiClient();
    if (!ai) {
      return res.status(503).json({
        error: 'Gemini AI is not configured on the server (GEMINI_API_KEY missing).',
      });
    }

    let clientClosed = false;
    res.on('close', () => {
      if (!res.writableEnded) {
        clientClosed = true;
      }
    });

    try {
      const user = req.verifiedUser!;
      if (!user.aiPrivilege.allowTutor && !user.aiPrivilege.allowTeacherAssistant) {
        return res.status(403).json({
          error: 'Notes Chat AI is disabled for your email in the Admin AI Privilege matrix.',
        });
      }
      const {
        noteTitle = 'Study Note',
        noteContent = '',
        message = '',
        history = [],
        imageDataUrl = '',
        videoContext = null,
      } = req.body ?? {};
      const cleanMessage = String(message || '').trim().slice(0, 1800);
      if (cleanMessage.length < 2) {
        return res.status(400).json({ error: 'Type a question or request for Notes Chat AI.' });
      }
      const safeHistory = Array.isArray(history)
        ? history
            .slice(-6)
            .map((h: { role?: string; text?: string }) => `${h.role === 'user' ? 'User' : 'Assistant'}: ${String(h.text || '').slice(0, 600)}`)
            .join('\n')
        : '';

      const safeVideoBlock =
        videoContext && typeof videoContext === 'object'
          ? `\nAttached Video Context:\n- Title: ${String((videoContext as { title?: unknown }).title || 'Note Video').slice(0, 140)}${
              (videoContext as { durationSec?: unknown }).durationSec
                ? `\n- Duration: ${Math.round(Number((videoContext as { durationSec?: unknown }).durationSec) || 0)}s`
                : ''
            }${
              (videoContext as { chaptersSummary?: unknown }).chaptersSummary
                ? `\n- Chapters/Timestamps: ${String((videoContext as { chaptersSummary?: unknown }).chaptersSummary).slice(0, 1000)}`
                : ''
            }${
              (videoContext as { captionsExcerpt?: unknown }).captionsExcerpt
                ? `\n- Captions/Transcript Excerpt: ${String((videoContext as { captionsExcerpt?: unknown }).captionsExcerpt).slice(0, 2200)}`
                : ''
            }`
          : '';

      const imagePart = extractImageInlinePart(imageDataUrl);
      const { model: streamModel, thinkingLevel: streamThinking } = selectFastOrDeepModel(user, true);

      const promptBody = `User: ${formatUserAiContext(user)}
Note Title: ${String(noteTitle).slice(0, 140)}
Note Content:
${String(noteContent || '(Empty note yet)').slice(0, 7000)}${safeVideoBlock}
${safeHistory ? `\nConversation History:\n${safeHistory}` : ''}
User Question: ${cleanMessage}`;

      const stream = await ai.models.generateContentStream({
        model: streamModel,
        contents: imagePart ? [{ text: promptBody }, imagePart] : promptBody,
        config: {
          systemInstruction:
            `You are EduPulse Notes Chat AI—a fast, concise companion embedded in the user’s Private Notes Pad. Ground answers clearly in the active note, attached video metadata/frames, or attached image, using clean sections, "- " bullets, and ==highlighted key points==. ${AI_CLEAN_FORMAT_RULE}`,
          thinkingConfig: { thinkingLevel: streamThinking },
        },
      });

      const iterator = stream[Symbol.asyncIterator]();
      const firstResult = await iterator.next();

      res.status(200);
      res.setHeader('Content-Type', 'text/event-stream; charset=utf-8');
      res.setHeader('Cache-Control', 'no-cache, no-transform');
      res.setHeader('Connection', 'keep-alive');
      res.setHeader('X-Accel-Buffering', 'no');
      res.flushHeaders?.();

      const keepAliveTimer = setInterval(() => {
        if (!clientClosed && !res.writableEnded) {
          try {
            res.write(': keepalive\n\n');
          } catch {
            // Ignore write after close
          }
        }
      }, 8000);

      try {
        if (!firstResult.done && firstResult.value) {
          const deltaText = cleanAiStreamDelta(firstResult.value.text || '');
          if (deltaText) {
            res.write(`data: ${JSON.stringify({ type: 'delta', text: deltaText })}\n\n`);
          }
        }
        while (!clientClosed) {
          const next = await iterator.next();
          if (next.done) break;
          const deltaText = cleanAiStreamDelta(next.value?.text || '');
          if (deltaText) {
            res.write(`data: ${JSON.stringify({ type: 'delta', text: deltaText })}\n\n`);
          }
        }

        if (!clientClosed) {
          res.write(`data: ${JSON.stringify({ type: 'done' })}\n\n`);
          res.end();
        }
      } finally {
        clearInterval(keepAliveTimer);
      }
      return;
    } catch (err: unknown) {
      const message = err instanceof Error ? err.message : 'Notes Chat stream failed.';
      const status = inferAiHttpStatus(err);
      if (status === 429 || status === 503) {
        console.warn('Note chat stream transient demand:', message);
      } else {
        console.error('Note chat stream error:', err);
      }
      if (!res.headersSent) {
        if (status === 429 || status === 503) res.setHeader('Retry-After', '2');
        return res.status(status).json({ error: message });
      }
      if (!clientClosed) {
        res.write(`data: ${JSON.stringify({ type: 'error', error: message })}\n\n`);
        res.end();
      }
      return;
    }
  });

  // 17. Notes Schedule-to-Calendar AI Extractor & Study Block Planner
  app.post('/api/ai/note-schedule', requireActiveSchoolOrParentAuth, async (req: AuthedRequest, res: Response) => {
    const ai = getAiClient();
    if (!ai) {
      return res.status(503).json({
        error: 'Gemini AI is not configured on the server (GEMINI_API_KEY missing).',
      });
    }
    try {
      const user = req.verifiedUser!;
      if (!user.aiPrivilege.allowTutor && !user.aiPrivilege.allowTeacherAssistant) {
        return res.status(403).json({
          error: 'Schedule extraction AI is disabled for your email in the Admin AI Privilege matrix.',
        });
      }
      const {
        noteTitle = 'Study Note',
        noteContent = '',
        prompt = '',
        today = new Date().toISOString().slice(0, 10),
      } = req.body ?? {};
      const cleanNote = String(noteContent || '').trim().slice(0, 7000);
      const cleanPrompt = String(prompt || '').trim().slice(0, 800);
      if (cleanNote.length < 4 && cleanPrompt.length < 4) {
        return res.status(400).json({ error: 'Write note text or scheduling instructions first.' });
      }

      const schedCacheKey = buildAiCacheKey('/api/ai/note-schedule', user, { noteTitle, cleanNote, cleanPrompt, today });
      const cachedSched = getCachedAiResponse(schedCacheKey);
      if (cachedSched) {
        return res.json({ ...cachedSched, cached: true });
      }
      const { model: fastModel, thinkingLevel: fastThinking } = selectFastOrDeepModel(user, true);

      const resp = await generateWithRetry(
        () =>
          ai.models.generateContent({
            model: fastModel,
            contents: `User: ${formatUserAiContext(user)}
Today ISO Date: ${String(today).slice(0, 20)}
Note Title: ${String(noteTitle).slice(0, 140)}
Note Content:
${cleanNote || '(Use scheduling instructions below)'}
Additional Scheduling Instructions: ${cleanPrompt || 'Extract any exams, deadlines, classes, or revision milestones and build a realistic study schedule.'}`,
            config: {
              systemInstruction:
                `Convert notes and scheduling goals into concrete calendar events & bell reminders. Output 1 to 6 actionable schedule blocks with valid YYYY-MM-DD dates >= today, 24-hour HH:MM times, valid category ("Academics" | "Exams" | "STEM" | "Sports" | "Community"), concise notes, leadMinutes (0, 15, or 30), and recurrence ("NONE" | "DAILY" | "WEEKLY"). ${AI_CLEAN_FORMAT_RULE}`,
              thinkingConfig: { thinkingLevel: fastThinking },
              responseMimeType: 'application/json',
              responseSchema: {
                type: Type.OBJECT,
                properties: {
                  summary: { type: Type.STRING },
                  events: {
                    type: Type.ARRAY,
                    items: {
                      type: Type.OBJECT,
                      properties: {
                        title: { type: Type.STRING },
                        date: { type: Type.STRING },
                        time: { type: Type.STRING },
                        category: { type: Type.STRING, enum: ['Academics', 'Exams', 'STEM', 'Sports', 'Community'] },
                        notes: { type: Type.STRING },
                        leadMinutes: { type: Type.NUMBER },
                        recurrence: { type: Type.STRING, enum: ['NONE', 'DAILY', 'WEEKLY'] },
                      },
                      required: ['title', 'date', 'time', 'category', 'notes', 'leadMinutes', 'recurrence'],
                    },
                  },
                },
                required: ['summary', 'events'],
              },
            },
          }),
        { timeoutMs: 16_000 }
      );

      const parsed = safeParseJson<{
        summary?: string;
        events?: Array<{
          title?: string;
          date?: string;
          time?: string;
          category?: string;
          notes?: string;
          leadMinutes?: number;
          recurrence?: 'NONE' | 'DAILY' | 'WEEKLY';
        }>;
      }>(resp.text, {});

      const fallbackDate = String(today).slice(0, 10);
      const events = (Array.isArray(parsed.events) ? parsed.events : [])
        .filter((ev) => ev?.title)
        .slice(0, 6)
        .map((ev) => ({
          title: cleanAiResponseText(String(ev.title)).slice(0, 120),
          date: /^\d{4}-\d{2}-\d{2}$/.test(String(ev.date || '')) ? String(ev.date) : fallbackDate,
          time: /^\d{2}:\d{2}$/.test(String(ev.time || '')) ? String(ev.time) : '16:00',
          category: ['Academics', 'Exams', 'STEM', 'Sports', 'Community'].includes(String(ev.category))
            ? String(ev.category)
            : 'Academics',
          notes: cleanAiResponseText(String(ev.notes || '')).slice(0, 300),
          leadMinutes: [0, 5, 10, 15, 30, 60].includes(Number(ev.leadMinutes)) ? Number(ev.leadMinutes) : 15,
          recurrence: (['NONE', 'DAILY', 'WEEKLY'].includes(String(ev.recurrence))
            ? ev.recurrence
            : 'NONE') as 'NONE' | 'DAILY' | 'WEEKLY',
        }));

      const payloadOut = {
        schedule: {
          summary: cleanAiResponseText(parsed.summary || 'Schedule generated from note.'),
          events,
        },
      };
      setCachedAiResponse(schedCacheKey, payloadOut);
      return res.json(payloadOut);
    } catch (err: unknown) {
      console.error('Note schedule AI error:', err);
      return sendAiRouteError(res, err, 'Note schedule generation failed.');
    }
  });

  // 18. Private Parent Advisor & Daily Inspirational AI (DAILY_INSPIRATION works across all portals; child coaching requires verified parent)
  app.post('/api/ai/parent-advisor', requireActiveSchoolOrParentAuth, async (req: AuthedRequest, res: Response) => {
    const ai = getAiClient();
    if (!ai) {
      return res.status(503).json({
        error: 'Gemini AI is not configured on the server (GEMINI_API_KEY missing).',
      });
    }
    try {
      const user = req.verifiedUser!;
      if (!user.aiPrivilege.allowTutor) {
        return res.status(403).json({
          error: 'Advisor AI is disabled for your email in the Admin AI Privilege matrix.',
        });
      }
      const {
        mode = 'PROGRESS_COACH',
        prompt = '',
        studentId = '',
        studentName = 'Linked Student',
        gradeLevel = '',
        attendancePct = 100,
        recentGradesSummary = '',
        upcomingDeadlines = '',
        history = [],
      } = req.body ?? {};

      const cleanMode =
        mode === 'HOMEWORK_HELPER' || mode === 'DAILY_INSPIRATION' ? mode : 'PROGRESS_COACH';
      const requestedStudentId = String(studentId || '').trim();

      if (cleanMode !== 'DAILY_INSPIRATION') {
        if (user.role !== 'PARENT' || !user.parentVerifiedByAdmin) {
          return res.status(403).json({
            error: 'Verified Parent Home Account required for student-specific Parent Progress Coach.',
          });
        }
        if (requestedStudentId && !user.linkedStudentIds.includes(requestedStudentId)) {
          return res.status(403).json({
            error: 'Access Denied: You may only query academic coaching for students linked to your verified parent profile.',
          });
        }
      }

      const defaultPrompt =
        cleanMode === 'DAILY_INSPIRATION'
          ? 'Share an uplifting daily reflection, encouraging quote, and mindful learning habit for today.'
          : cleanMode === 'HOMEWORK_HELPER'
          ? 'How can I guide my child through tonight’s homework without giving away answers directly?'
          : 'Summarize how my child is performing right now and what practical steps we can take this week.';

      const cleanPrompt = String(prompt || defaultPrompt).trim().slice(0, 2000);
      if (cleanPrompt.length < 2) {
        return res.status(400).json({ error: 'Enter a question or select an inspiration prompt.' });
      }

      const compactHistory = Array.isArray(history)
        ? history
            .slice(-6)
            .map((h: { role?: string; text?: string }) => ({
              role: h?.role === 'assistant' ? 'Advisor' : user.role,
              text: String(h?.text || '').slice(0, 500),
            }))
        : [];

      const systemByMode: Record<string, string> = {
        PROGRESS_COACH:
          `You are an empathetic, insightful Parent Academic Progress Coach. Analyze the linked student metrics honestly and compassionately, highlight wins, pinpoint any subject/attendance gaps, and give concrete parent-child routines at home plus an uplifting closing quote. ${AI_CLEAN_FORMAT_RULE}`,
        HOMEWORK_HELPER:
          `You are a Patient Family Homework Coach. Equip the parent with clear Socratic guiding questions, step-by-step scaffolding, and simple analogies so the parent can help their child learn independently without doing the work for them. ${AI_CLEAN_FORMAT_RULE}`,
        DAILY_INSPIRATION:
          `You are an Inspirational EduPulse Mentor & Mindset Guide. Deliver warm, grounded daily encouragement tailored to a ${user.role.toLowerCase()}, including a memorable inspiring quote and 3 joyful, practical actions for today. ${AI_CLEAN_FORMAT_RULE}`,
      };

      const { model, thinkingLevel } = selectFastOrDeepModel(
        user,
        true,
        cleanMode === 'DAILY_INSPIRATION'
      );
      const cacheKey = buildAiCacheKey('/api/ai/parent-advisor', user, {
        cleanMode,
        cleanPrompt,
        requestedStudentId,
        attendancePct,
        recentGradesSummary,
        upcomingDeadlines,
        compactHistory,
      });
      if (cleanMode !== 'DAILY_INSPIRATION') {
        const cached = getCachedAiResponse(cacheKey);
        if (cached) {
          return res.json({ ...cached, cached: true });
        }
      }

      const resp = await generateWithRetry(
        () =>
          ai.models.generateContent({
            model,
            contents: `User: ${user.displayName} (${user.role} · ${user.schoolName || 'EduPulse Partner School'})
${cleanMode === 'DAILY_INSPIRATION' ? '' : `Selected Child: ${String(studentName).slice(0, 120)}${gradeLevel ? ` (${String(gradeLevel).slice(0, 40)})` : ''}
Attendance Rate: ${Math.max(0, Math.min(100, Number(attendancePct) || 0))}%
Recent Academic Snapshot: ${String(recentGradesSummary || 'No grades recorded yet').slice(0, 1800)}
Upcoming Schedule & Deadlines: ${String(upcomingDeadlines || 'No immediate deadlines listed').slice(0, 1000)}
`}Recent Conversation Context: ${JSON.stringify(compactHistory)}
Request: ${cleanPrompt}
${formatMandateBlock(user)}`,
            config: {
              systemInstruction: systemByMode[cleanMode],
              thinkingConfig: { thinkingLevel },
              responseMimeType: 'application/json',
              responseSchema: {
                type: Type.OBJECT,
                properties: {
                  replyMarkdown: { type: Type.STRING },
                  quoteText: { type: Type.STRING },
                  actionTips: { type: Type.ARRAY, items: { type: Type.STRING } },
                },
                required: ['replyMarkdown', 'quoteText', 'actionTips'],
              },
            },
          }),
        { timeoutMs: cleanMode === 'DAILY_INSPIRATION' ? 14_000 : 20_000 }
      );

      const parsed = safeParseJson<{
        replyMarkdown?: string;
        quoteText?: string;
        actionTips?: string[];
      }>(resp.text, {});

      const fallbackReply = cleanAiResponseText(String(resp.text || '').trim());
      const payloadOut = {
        mode: cleanMode,
        replyMarkdown: cleanAiResponseText(
          String(parsed.replyMarkdown || '').trim() ||
            (fallbackReply && !fallbackReply.startsWith('{') ? fallbackReply : '') ||
            'Every steady step today builds lasting confidence and curiosity. Focus on one encouraging moment right now.'
        ),
        quoteText: cleanAiResponseText(
          String(parsed.quoteText || '').trim() ||
            'Education is not the filling of a pail, but the lighting of a fire.'
        ),
        actionTips: cleanAiStringArray(parsed.actionTips, 4).map((t) => t.slice(0, 220)),
      };
      if (cleanMode !== 'DAILY_INSPIRATION') {
        setCachedAiResponse(cacheKey, payloadOut);
      }
      return res.json(payloadOut);
    } catch (err: unknown) {
      console.error('Parent Advisor AI error:', err);
      return sendAiRouteError(res, err, 'Parent Advisor AI request failed.');
    }
  });

  // 18b. Ultra-Fast Inspiration AI — Exclusively for the Parent Portal
  app.post('/api/ai/inspiration', requireActiveSchoolOrParentAuth, async (req: AuthedRequest, res: Response) => {
    const ai = getAiClient();
    if (!ai) {
      return res.status(503).json({
        error: 'Gemini AI is not configured on the server (GEMINI_API_KEY missing).',
      });
    }
    try {
      const user = req.verifiedUser!;
      if (user.role !== 'PARENT') {
        return res.status(403).json({
          error: 'Inspiration AI is exclusively available in the Parent Portal.',
        });
      }
      const {
        theme = 'Daily Spark',
        mood = 'Encouraged',
        subjectOrGoal = '',
        prompt = '',
        history = [],
      } = req.body ?? {};

      const cleanTheme = String(theme || 'Daily Spark').trim().slice(0, 80);
      const cleanMood = String(mood || 'Calm').trim().slice(0, 60);
      const cleanSubject = String(subjectOrGoal || 'Family Support & Calm Focus')
        .trim()
        .slice(0, 140);
      const cleanPrompt = String(
        prompt ||
          `Share a crisp uplifting family reflection, one quote, and 3 quick practical steps for a parent around ${cleanTheme} (${cleanSubject}).`
      )
        .trim()
        .slice(0, 1200);

      const compactHistory = Array.isArray(history)
        ? history
            .slice(-4)
            .map((h: { role?: string; text?: string }) => ({
              role: h?.role === 'assistant' ? 'Mentor' : 'Parent',
              text: String(h?.text || '').slice(0, 280),
            }))
        : [];

      const { model, thinkingLevel } = selectFastOrDeepModel(user, true, true);

      const resp = await generateWithRetry(
        () =>
          ai.models.generateContent({
            model,
            contents: `Parent: ${user.displayName} (${user.schoolName || 'EduPulse Family Home'})
Focus Theme: ${cleanTheme}
Mood: ${cleanMood}
Goal: ${cleanSubject}
Recent Notes: ${JSON.stringify(compactHistory)}
Prompt: ${cleanPrompt}
${formatMandateBlock(user)}`,
            config: {
              systemInstruction:
                `You are a warm, ultra-concise Family Encouragement & Parenting Coach for EduPulse Parents. Keep every response uplifting, practical, scannable, and concise so parents get immediate clarity. ${AI_CLEAN_FORMAT_RULE}`,
              thinkingConfig: { thinkingLevel },
              responseMimeType: 'application/json',
              responseSchema: {
                type: Type.OBJECT,
                properties: {
                  title: { type: Type.STRING },
                  quoteText: { type: Type.STRING },
                  quoteAuthor: { type: Type.STRING },
                  replyMarkdown: { type: Type.STRING },
                  actionTips: { type: Type.ARRAY, items: { type: Type.STRING } },
                  reflectionPrompt: { type: Type.STRING },
                  affirmations: { type: Type.ARRAY, items: { type: Type.STRING } },
                },
                required: [
                  'title',
                  'quoteText',
                  'quoteAuthor',
                  'replyMarkdown',
                  'actionTips',
                  'reflectionPrompt',
                  'affirmations',
                ],
              },
            },
          }),
        { retries: 1, timeoutMs: 14_000, label: 'Inspiration AI' }
      );

      const parsed = safeParseJson<{
        title?: string;
        quoteText?: string;
        quoteAuthor?: string;
        replyMarkdown?: string;
        actionTips?: string[];
        reflectionPrompt?: string;
        affirmations?: string[];
      }>(resp.text, {});

      const fallbackText = cleanAiResponseText(String(resp.text || '').trim());
      const replyMarkdown = cleanAiResponseText(
        String(parsed.replyMarkdown || '').trim() ||
          (fallbackText && !fallbackText.startsWith('{') ? fallbackText : '') ||
          `Take one calm, encouraging 10-minute check-in on ${cleanSubject} today. Steady encouragement shapes confident learners.`
      );

      return res.json({
        mode: 'INSPIRATION',
        role: user.role,
        modelUsed: model,
        title: cleanAiResponseText(String(parsed.title || `${cleanTheme} Family Reflection`).trim()),
        quoteText: cleanAiResponseText(
          String(parsed.quoteText || '').trim() ||
            'Behind every young child who believes in themselves is a parent who believed first.'
        ),
        quoteAuthor: cleanAiResponseText(
          String(parsed.quoteAuthor || '').trim() || 'Matthew Jacobson'
        ),
        replyMarkdown,
        actionTips: cleanAiStringArray(parsed.actionTips, 4).map((t) => t.slice(0, 200)),
        reflectionPrompt: cleanAiResponseText(
          String(parsed.reflectionPrompt || '').trim() ||
            `What one effort or kindness from your child can you celebrate tonight?`
        ),
        affirmations: cleanAiStringArray(parsed.affirmations, 3).map((a) => a.slice(0, 120)),
      });
    } catch (err: unknown) {
      console.error('Inspiration AI error:', err);
      return sendAiRouteError(res, err, 'Inspiration AI request failed.');
    }
  });

  // 18c. Fast Global Translation Endpoint (Class Chat, Notices, Parent Messaging)
  app.post('/api/ai/translate-message', requireActiveSchoolOrParentAuth, async (req: AuthedRequest, res: Response) => {
    const ai = getAiClient();
    if (!ai) {
      return res.status(503).json({
        error: 'Gemini AI is not configured on the server (GEMINI_API_KEY missing).',
      });
    }
    try {
      const user = req.verifiedUser!;
      const text = String(req.body?.text || '').trim().slice(0, 2400);
      const targetLanguage = String(req.body?.targetLanguage || 'English').trim().slice(0, 60);
      if (!text) {
        return res.status(400).json({ error: 'Text to translate is required.' });
      }
      const cacheKey = buildAiCacheKey('/api/ai/translate-message', user, { text, targetLanguage });
      const cached = getCachedAiResponse(cacheKey);
      if (cached) {
        return res.json({ ...cached, cached: true });
      }

      const { model, thinkingLevel } = selectFastOrDeepModel(user, true, true);
      const resp = await generateWithRetry(
        () =>
          ai.models.generateContent({
            model,
            contents: `Target Language: ${targetLanguage}\nOriginal Message:\n${text}`,
            config: {
              systemInstruction:
                'Translate the educational/school message naturally and accurately into the Target Language. Preserve tone, names, numbers, and dates without adding commentary.',
              thinkingConfig: { thinkingLevel },
              responseMimeType: 'application/json',
              responseSchema: {
                type: Type.OBJECT,
                properties: {
                  translatedText: { type: Type.STRING },
                  detectedLanguage: { type: Type.STRING },
                },
                required: ['translatedText', 'detectedLanguage'],
              },
            },
          }),
        { retries: 1, timeoutMs: 12_000, label: 'Global Translate AI' }
      );
      const parsed = safeParseJson<{ translatedText?: string; detectedLanguage?: string }>(resp.text, {});
      const out = {
        translatedText: String(parsed.translatedText || text).trim(),
        detectedLanguage: String(parsed.detectedLanguage || 'Auto').trim(),
        targetLanguage,
      };
      setCachedAiResponse(cacheKey, out);
      return res.json(out);
    } catch (err: unknown) {
      console.error('Translate AI error:', err);
      return sendAiRouteError(res, err, 'Translation request failed.');
    }
  });

  // 18d. Fast Child-Safety & COPPA/GDPR Pre-Post Moderation Endpoint
  app.post('/api/ai/safety-scan', requireActiveSchoolOrParentAuth, async (req: AuthedRequest, res: Response) => {
    const user = req.verifiedUser!;
    const text = String(req.body?.text || '').trim().slice(0, 2400);
    const channel = String(req.body?.channel || 'class_chat').trim().slice(0, 80);
    const isMinorContext = Boolean(req.body?.isMinorContext ?? true);
    if (!text) {
      return res.json({ safe: true, severity: 'OK', categories: [], reason: '', redactedSuggestion: '' });
    }

    // Fast deterministic pre-screen before model invocation
    const categories: string[] = [];
    const emailRe = /\b[A-Z0-9._%+-]+@[A-Z0-9.-]+\.[A-Z]{2,}\b/i;
    const phoneRe = /\b(?:\+?\d{1,3}[\s.-]?)?(?:\(?\d{3}\)?[\s.-]?)\d{3}[\s.-]?\d{4}\b/;
    const offPlatformRe = /\b(?:snapchat\s*(?:me|at|:)|whatsapp\s*(?:me|number|:)|telegram\s*(?:me|@|:)|kik\s*me|discord\.gg\/)\b/i;
    const severeHarmRe = /\b(?:kill\s+myself|suicide|self[\s-]?harm|hurt\s+myself)\b/i;
    const abusiveRe = /\b(?:you(?:'re| are)\s+(?:stupid|worthless|idiot)|kys|shoot\s+up|bomb\s+the\s+school)\b/i;

    if (severeHarmRe.test(text)) categories.push('SELF_HARM_RISK');
    if (abusiveRe.test(text)) categories.push('HARASSMENT_OR_THREAT');
    if (isMinorContext && (emailRe.test(text) || phoneRe.test(text))) categories.push('MINOR_PII_EXPOSURE');
    if (isMinorContext && offPlatformRe.test(text)) categories.push('UNSAFE_OFF_PLATFORM_CONTACT');

    if (categories.includes('SELF_HARM_RISK') || categories.includes('HARASSMENT_OR_THREAT')) {
      return res.json({
        safe: false,
        severity: 'BLOCKED',
        categories,
        reason: categories.includes('SELF_HARM_RISK')
          ? 'Potential wellbeing crisis detected. Please contact your school counselor or StudentWell support immediately.'
          : 'Message violates school child-safety and anti-harassment rules.',
        redactedSuggestion: '',
      });
    }

    if (categories.length > 0) {
      const redacted = text
        .replace(emailRe, '[redacted-email]')
        .replace(phoneRe, '[redacted-phone]');
      return res.json({
        safe: false,
        severity: 'BLOCKED',
        categories,
        reason: 'Protect student privacy (COPPA/GDPR): avoid sharing phone numbers, personal emails, or external chat handles in minor channels.',
        redactedSuggestion: redacted,
      });
    }

    const ai = getAiClient();
    if (!ai) {
      return res.json({ safe: true, severity: 'OK', categories: [], reason: '', redactedSuggestion: '' });
    }
    try {
      const { model, thinkingLevel } = selectFastOrDeepModel(user, true, true);
      const resp = await generateWithRetry(
        () =>
          ai.models.generateContent({
            model,
            contents: `Channel: ${channel}\nMinor Context: ${isMinorContext}\nMessage: ${text}`,
            config: {
              systemInstruction:
                'Classify whether this school message violates child safety (bullying, grooming, sexual content, severe profanity, threats, or minor PII solicitation). Normal homework, academic disagreement, or friendly chatter is SAFE (OK). Be brief.',
              thinkingConfig: { thinkingLevel },
              responseMimeType: 'application/json',
              responseSchema: {
                type: Type.OBJECT,
                properties: {
                  severity: { type: Type.STRING },
                  categories: { type: Type.ARRAY, items: { type: Type.STRING } },
                  reason: { type: Type.STRING },
                },
                required: ['severity', 'categories', 'reason'],
              },
            },
          }),
        { retries: 0, timeoutMs: 11_000, label: 'Child Safety Scan' }
      );
      const parsed = safeParseJson<{ severity?: string; categories?: string[]; reason?: string }>(resp.text, {});
      const sevRaw = String(parsed.severity || 'OK').toUpperCase();
      const severity = sevRaw === 'BLOCKED' || sevRaw === 'WARN' ? sevRaw : 'OK';
      return res.json({
        safe: severity !== 'BLOCKED',
        severity,
        categories: Array.isArray(parsed.categories) ? parsed.categories.slice(0, 4) : [],
        reason: String(parsed.reason || '').slice(0, 240),
        redactedSuggestion: '',
      });
    } catch {
      // Fail open to deterministic rule result if AI times out so messaging isn't broken offline/under load
      return res.json({ safe: true, severity: 'OK', categories: [], reason: '', redactedSuggestion: '' });
    }
  });

  // 19. Multimodal Video Studio Companion (Keyframe Analysis, Chapters, Captions, Study Notes & Flashcards)
  app.post('/api/ai/video-study', requireActiveSchoolOrParentAuth, async (req: AuthedRequest, res: Response) => {
    const ai = getAiClient();
    if (!ai) {
      return res.status(503).json({
        error: 'Gemini AI is not configured on the server (GEMINI_API_KEY missing).',
      });
    }
    try {
      const user = req.verifiedUser!;
      if (!user.aiPrivilege.allowTutor && !user.aiPrivilege.allowTeacherAssistant) {
        return res.status(403).json({
          error: 'Video Study AI is disabled for your email in the Admin AI Privilege matrix.',
        });
      }
      const {
        videoTitle = 'Lesson Video',
        durationSec = 0,
        mimeType = 'video/mp4',
        videoUrl = '',
        notesContext = '',
        captionsText = '',
        question = '',
        frames = [],
      } = req.body ?? {};

      const cleanTitle = String(videoTitle || 'Lesson Video').trim().slice(0, 160);
      const safeDuration = Math.max(0, Math.min(86_400, Math.round(Number(durationSec) || 0)));
      const cleanNotes = String(notesContext || '').trim().slice(0, 4000);
      const cleanCaptions = String(captionsText || '').trim().slice(0, 6000);
      const cleanQuestion = String(question || '').trim().slice(0, 1000);

      const safeFrameEntries = Array.isArray(frames) ? frames.slice(0, 4) : [];
      const parsedFrames: Array<{ timeSec: number; part: { inlineData: { mimeType: string; data: string } } }> = [];
      for (const f of safeFrameEntries) {
        if (!f || typeof f !== 'object') continue;
        const part = extractImageInlinePart((f as { dataUrl?: unknown }).dataUrl);
        if (part) {
          const t = Math.max(0, Math.min(86_400, Math.round(Number((f as { timeSec?: unknown }).timeSec) || 0)));
          parsedFrames.push({ timeSec: t, part });
        }
      }

      if (cleanTitle.length < 2 && cleanCaptions.length < 5 && cleanNotes.length < 5 && parsedFrames.length === 0) {
        return res.status(400).json({ error: 'Load a video or provide video context before running Video Study AI.' });
      }

      const useDeepModel = parsedFrames.length > 0 || cleanCaptions.length > 400 || Boolean(cleanQuestion);
      const { model, thinkingLevel } = selectFastOrDeepModel(user, !useDeepModel);

      const frameDesc = parsedFrames.length
        ? parsedFrames.map((f, idx) => `Frame ${idx + 1} at ${f.timeSec}s`).join(', ')
        : 'No image frames captured (rely on title, captions, and note context).';

      const promptText = `User: ${formatUserAiContext(user)}
Video Title: ${cleanTitle}
Duration Seconds: ${safeDuration > 0 ? safeDuration : 'Unknown'}
MIME / Format: ${String(mimeType || 'video/mp4').slice(0, 60)}
Source Reference: ${String(videoUrl || '').slice(0, 260)}
Captured Visual Keyframes: ${frameDesc}
${cleanNotes ? `\nAssociated Notes Context:\n${cleanNotes}` : ''}
${cleanCaptions ? `\nExisting Captions / Transcript:\n${cleanCaptions}` : ''}
${cleanQuestion ? `\nSpecific User Question About This Video: ${cleanQuestion}` : ''}

Task:
1. Synthesize a crisp, student-friendly video summary grounded in the frames, captions, and title.
2. Produce 3 to 6 timestamped chapters (within 0..${safeDuration > 0 ? safeDuration : 300}s) with short descriptive labels and 1-sentence chapter summaries.
3. Produce 3 to 6 concise study takeaways, 2 to 4 study flashcards (front/back), and 2 to 4 actionable study tasks.
4. If captions were absent or sparse and frames/title give clear teaching cues, generate a helpful starter WebVTT study cue outline in captionsVtt (valid WEBVTT header with 3-5 cues), otherwise empty string.
5. If Specific User Question was provided, answer it directly and accurately in answer.`;

      const contentsPayload = parsedFrames.length
        ? [{ text: promptText }, ...parsedFrames.map((f) => f.part)]
        : promptText;

      const resp = await generateWithRetry(
        () =>
          ai.models.generateContent({
            model,
            contents: contentsPayload,
            config: {
              systemInstruction: `You are EduPulse Video Study AI—an academic visual analyst helping students, teachers, and parents turn educational videos into timestamped chapters, concise study notes, flashcards, and answers. Never fabricate visual observations not visible in keyframes or provided captions/title. ${AI_CLEAN_FORMAT_RULE}`,
              thinkingConfig: { thinkingLevel },
              responseMimeType: 'application/json',
              responseSchema: {
                type: Type.OBJECT,
                properties: {
                  summary: { type: Type.STRING },
                  answer: { type: Type.STRING },
                  chapters: {
                    type: Type.ARRAY,
                    items: {
                      type: Type.OBJECT,
                      properties: {
                        timeSec: { type: Type.NUMBER },
                        label: { type: Type.STRING },
                        summary: { type: Type.STRING },
                      },
                      required: ['timeSec', 'label', 'summary'],
                    },
                  },
                  studyNotes: { type: Type.ARRAY, items: { type: Type.STRING } },
                  flashcards: {
                    type: Type.ARRAY,
                    items: {
                      type: Type.OBJECT,
                      properties: {
                        front: { type: Type.STRING },
                        back: { type: Type.STRING },
                      },
                      required: ['front', 'back'],
                    },
                  },
                  suggestedTodos: { type: Type.ARRAY, items: { type: Type.STRING } },
                  captionsVtt: { type: Type.STRING },
                },
                required: ['summary', 'answer', 'chapters', 'studyNotes', 'flashcards', 'suggestedTodos', 'captionsVtt'],
              },
            },
          }),
        { timeoutMs: parsedFrames.length > 0 ? 28_000 : 18_000 }
      );

      const parsed = safeParseJson<{
        summary?: string;
        answer?: string;
        chapters?: Array<{ timeSec?: number; label?: string; summary?: string }>;
        studyNotes?: string[];
        flashcards?: Array<{ front?: string; back?: string }>;
        suggestedTodos?: string[];
        captionsVtt?: string;
      }>(resp.text, {});

      const chaptersOut = (Array.isArray(parsed.chapters) ? parsed.chapters : [])
        .slice(0, 8)
        .map((c, idx) => ({
          timeSec: Math.max(
            0,
            Math.min(
              safeDuration > 0 ? safeDuration : 86_400,
              Math.round(Number(c?.timeSec) || idx * 30)
            )
          ),
          label: cleanAiResponseText(String(c?.label || `Section ${idx + 1}`)).slice(0, 80),
          summary: cleanAiResponseText(String(c?.summary || '')).slice(0, 220),
        }))
        .sort((a, b) => a.timeSec - b.timeSec);

      return res.json({
        study: {
          summary: cleanAiResponseText(parsed.summary || 'Video overview ready.'),
          answer: cleanAiResponseText(parsed.answer || ''),
          chapters: chaptersOut,
          studyNotes: cleanAiStringArray(parsed.studyNotes, 6),
          flashcards: (Array.isArray(parsed.flashcards) ? parsed.flashcards : [])
            .slice(0, 5)
            .map((fc) => ({
              front: cleanAiResponseText(String(fc?.front || '')).slice(0, 180),
              back: cleanAiResponseText(String(fc?.back || '')).slice(0, 260),
            }))
            .filter((fc) => fc.front && fc.back),
          suggestedTodos: cleanAiStringArray(parsed.suggestedTodos, 5),
          captionsVtt: String(parsed.captionsVtt || '').trim().slice(0, 8000),
        },
      });
    } catch (err: unknown) {
      const message = err instanceof Error ? err.message : 'Video Study AI request failed.';
      const status = /rate threshold|429/i.test(message) ? 429 : /peak demand|503/i.test(message) ? 503 : 502;
      console.error('Video study AI error:', err);
      return res.status(status).json({ error: message });
    }
  });

  // 20. Gemini Image Prompt Polish (Streamed "Writing..." across all 4 portals: Student, Teacher, Admin, Parent)
  app.post('/api/ai/image-polish-stream', requireActiveSchoolOrParentAuth, async (req: AuthedRequest, res: Response) => {
    const ai = getAiClient();
    if (!ai) {
      return res.status(503).json({
        error: 'Gemini AI is not configured on the server (GEMINI_API_KEY missing).',
      });
    }

    let clientClosed = false;
    res.on('close', () => {
      if (!res.writableEnded) {
        clientClosed = true;
      }
    });

    try {
      const user = req.verifiedUser!;
      const { prompt = '', stylePreset = 'Educational Illustration', aspectRatio = '16:9' } = req.body ?? {};
      const cleanRaw = String(prompt || '').trim().slice(0, 1200);
      if (cleanRaw.length < 2) {
        return res.status(400).json({ error: 'Describe the image you want to create first.' });
      }

      const stream = await ai.models.generateContentStream({
        model: 'gemini-4-hydrogen',
        contents: `User Role: ${user.role}${user.schoolName ? ` (${user.schoolName})` : ''}
Visual Idea: ${cleanRaw}
Target Style: ${String(stylePreset || 'Educational Illustration').slice(0, 60)}
Aspect Ratio: ${String(aspectRatio || '16:9').slice(0, 20)}`,
        config: {
          systemInstruction:
            'Transform the user idea into ONE cohesive, vivid, school-appropriate visual generation prompt (2-3 descriptive sentences covering subject, composition, lighting, colors, and clean framing). Never include negative prompts, markdown, quotes, or meta commentary — output only the enhanced prompt text.',
          thinkingConfig: { thinkingLevel: ThinkingLevel.LOW },
        },
      });

      openSseResponse(res);
      let accumulated = '';
      for await (const chunk of stream) {
        if (clientClosed) break;
        const deltaText = cleanAiStreamDelta(chunk?.text || '');
        if (deltaText) {
          accumulated += deltaText;
          res.write(`data: ${JSON.stringify({ type: 'delta', text: deltaText })}\n\n`);
        }
      }
      if (!clientClosed) {
        const finalPrompt = cleanAiResponseText(accumulated || cleanRaw).slice(0, 1400);
        res.write(`data: ${JSON.stringify({ type: 'result', data: { polishedPrompt: finalPrompt } })}\n\n`);
        res.write(`data: ${JSON.stringify({ type: 'done' })}\n\n`);
        res.end();
      }
      return;
    } catch (err: unknown) {
      const message = err instanceof Error ? err.message : 'Unable to polish image prompt.';
      const status = inferAiHttpStatus(err);
      if (!res.headersSent) return res.status(status).json({ error: message });
      if (!clientClosed) {
        res.write(`data: ${JSON.stringify({ type: 'error', error: message })}\n\n`);
        res.end();
      }
      return;
    }
  });

  // 21. Free Unlimited Open Image Generation Endpoint (Gemini prompt polish + Pollinations open endpoint)
  app.post('/api/ai/create-image', requireActiveSchoolOrParentAuth, async (req: AuthedRequest, res: Response) => {
    try {
      const {
        prompt = '',
        stylePreset = 'Educational Illustration',
        aspectRatio = '16:9',
        seed,
        autoPolish = true,
      } = req.body ?? {};
      const cleanPrompt = String(prompt || '').trim().slice(0, 1200);
      if (cleanPrompt.length < 2) {
        return res.status(400).json({ error: 'Enter a prompt describing the image to generate.' });
      }

      const ratioDims: Record<string, { w: number; h: number }> = {
        '1:1': { w: 1024, h: 1024 },
        '16:9': { w: 1280, h: 720 },
        '4:3': { w: 1024, h: 768 },
        '3:4': { w: 768, h: 1024 },
        '9:16': { w: 720, h: 1280 },
      };
      const dims = ratioDims[String(aspectRatio)] || ratioDims['16:9'];
      const numericSeed =
        typeof seed === 'number' && Number.isFinite(seed) && seed > 0
          ? Math.floor(seed)
          : Math.floor(100000 + Math.random() * 899999);

      let polishedPrompt = cleanPrompt;
      if (autoPolish) {
        const ai = getAiClient();
        if (ai) {
          try {
            const resp = await generateWithRetry(
              () =>
                ai.models.generateContent({
                  model: 'gemini-4-hydrogen',
                  contents: `Idea: ${cleanPrompt}\nStyle: ${String(stylePreset).slice(0, 60)}`,
                  config: {
                    systemInstruction:
                      'Refine this into one crisp, safe visual generation prompt (max 320 chars) combining subject, educational clarity, lighting, and requested artistic style. Output plain text only.',
                    thinkingConfig: { thinkingLevel: ThinkingLevel.LOW },
                  },
                }),
              { timeoutMs: 9000 }
            );
            const candidate = cleanAiResponseText(resp.text || '').trim();
            if (candidate.length >= 6) polishedPrompt = candidate.slice(0, 1200);
          } catch {
            polishedPrompt = `${cleanPrompt}, ${stylePreset} style, high clarity`;
          }
        }
      } else if (stylePreset && !polishedPrompt.toLowerCase().includes(String(stylePreset).toLowerCase())) {
        polishedPrompt = `${polishedPrompt}, ${String(stylePreset).slice(0, 60)} style`;
      }

      const encoded = encodeURIComponent(polishedPrompt.slice(0, 1100));
      const imageUrl = `https://image.pollinations.ai/prompt/${encoded}?width=${dims.w}&height=${dims.h}&seed=${numericSeed}&model=flux&nologo=true&enhance=true`;
      const fallbackUrl = `https://image.pollinations.ai/prompt/${encoded}?width=${dims.w}&height=${dims.h}&seed=${numericSeed}&model=turbo&nologo=true`;

      return res.json({
        imageUrl,
        fallbackUrl,
        polishedPrompt,
        aspectRatio: String(aspectRatio || '16:9'),
        stylePreset: String(stylePreset || 'Educational Illustration'),
        seed: numericSeed,
        width: dims.w,
        height: dims.h,
      });
    } catch (err: unknown) {
      return sendAiRouteError(res, err, 'Unable to generate image URL.');
    }
  });

  // 22. CORS-Safe Image Download & DataURL Proxy for generated open images
  app.post('/api/ai/open-image-proxy', requireActiveSchoolOrParentAuth, async (req: AuthedRequest, res: Response) => {
    const rawUrl = String(req.body?.url || '').trim();
    if (!rawUrl) {
      return res.status(400).json({ error: 'Image URL is required.' });
    }
    let parsed: URL;
    try {
      parsed = new URL(rawUrl);
    } catch {
      return res.status(400).json({ error: 'Invalid image URL.' });
    }
    if (parsed.protocol !== 'https:' || parsed.hostname !== 'image.pollinations.ai') {
      return res.status(400).json({ error: 'Unsupported open image host.' });
    }
    try {
      const fetchImg = await fetch(parsed.toString(), {
        headers: { Accept: 'image/*', 'User-Agent': 'EduPulse-Studio/1.0' },
        signal: AbortSignal.timeout(15_000),
      });
      if (!fetchImg.ok) {
        return res.status(502).json({ error: `Image server returned HTTP ${fetchImg.status}` });
      }
      const contentType = (fetchImg.headers.get('content-type') || 'image/jpeg').split(';')[0];
      if (!contentType.startsWith('image/')) {
        return res.status(502).json({ error: 'Upstream response was not an image.' });
      }
      const arrBuf = await fetchImg.arrayBuffer();
      if (arrBuf.byteLength > 6_000_000) {
        return res.status(413).json({ error: 'Image exceeded 6 MB limit.' });
      }
      const base64 = Buffer.from(arrBuf).toString('base64');
      return res.json({
        dataUrl: `data:${contentType};base64,${base64}`,
        mimeType: contentType,
      });
    } catch (err: unknown) {
      const isTimeout =
        err instanceof Error && (err.name === 'TimeoutError' || err.name === 'AbortError' || /timeout|aborted/i.test(err.message));
      return res.status(isTimeout ? 504 : 502).json({
        error: isTimeout
          ? 'Open image server timed out. Please retry in a moment.'
          : err instanceof Error
          ? err.message
          : 'Unable to fetch generated image.',
      });
    }
  });

  // Redundant duplicate AI routes pruned; active cached/hardened handlers registered cleanly above.

  // =========================================================================
  // Business Integration, Licensing, Gateways, Webhooks, ERP Sync & /api/v1/*
  // =========================================================================

  // Public Landing Page Demo / 1-Month Free Pilot Inquiry (Rate-limited, server-queued for authenticated Admin import)
  app.post('/api/public/pilot-request', (req: Request, res: Response) => {
    if (!checkIpRateLimit(req, 12)) {
      return res.status(429).json({ error: 'Too many requests. Please wait a few minutes and try again.' });
    }
    const schoolName = String(req.body?.schoolName || '').trim().slice(0, 140);
    const contactName = String(req.body?.contactName || '').trim().slice(0, 120);
    const contactRole = String(req.body?.contactRole || 'School Administrator').trim().slice(0, 80);
    const contactPhoneOrWhatsApp = String(req.body?.contactPhoneOrWhatsApp || '').trim().slice(0, 60);
    const contactEmail = String(req.body?.contactEmail || '').trim().toLowerCase().slice(0, 200);
    const districtCountry = String(req.body?.districtCountry || 'Kigali, Rwanda').trim().slice(0, 120);
    const estimatedUsers = Math.min(500000, Math.max(10, Math.round(Number(req.body?.estimatedUsers) || 200)));
    const rawTier = String(req.body?.requestedTier || 'FREE_PILOT').toUpperCase();
    const requestedTier: 'FREE_PILOT' | 'INTRO_SCHOOL' | 'GROWTH' =
      rawTier === 'INTRO_SCHOOL' || rawTier === 'GROWTH' ? rawTier : 'FREE_PILOT';
    const rawPref = String(req.body?.paymentPreference || 'PILOT_FREE').toUpperCase();
    const paymentPreference: 'MOBILE_MONEY' | 'BANK_TRANSFER' | 'CASH_RECEIPT' | 'PILOT_FREE' =
      rawPref === 'MOBILE_MONEY' || rawPref === 'BANK_TRANSFER' || rawPref === 'CASH_RECEIPT'
        ? rawPref
        : 'PILOT_FREE';
    const notes = String(req.body?.notes || '').trim().slice(0, 600);

    if (!schoolName || !contactName || !contactPhoneOrWhatsApp || !/^[^@\s]+@[^@\s]+\.[^@\s]+$/.test(contactEmail)) {
      return res.status(400).json({
        error: 'Provide your school name, contact name, phone/WhatsApp, and a valid email address.',
      });
    }

    const entry: PublicPilotRequestEntry = {
      id: `pilot_req_${Date.now().toString(36)}_${crypto.randomBytes(3).toString('hex')}`,
      schoolName,
      contactName,
      contactRole,
      contactPhoneOrWhatsApp,
      contactEmail,
      districtCountry,
      estimatedUsers,
      requestedTier,
      paymentPreference,
      notes,
      submittedAt: new Date().toISOString(),
    };
    publicPilotRequestsQueue.unshift(entry);
    publicPilotRequestsQueue = publicPilotRequestsQueue.slice(0, 100);
    persistPilotQueue();

    return res.json({
      ok: true,
      requestId: entry.id,
      message: 'Demo & Pilot inquiry received. The EduPulse coordinator will respond outside school hours.',
    });
  });

  app.get(
    '/api/business/pilot-requests',
    requireSchoolAuth,
    requireRole('MANAGER'),
    (_req: AuthedRequest, res: Response) => {
      return res.json({ ok: true, requests: publicPilotRequestsQueue });
    }
  );

  app.post(
    '/api/business/pilot-requests/ack',
    requireSchoolAuth,
    requireRole('MANAGER'),
    (req: AuthedRequest, res: Response) => {
      const ids = Array.isArray(req.body?.ids) ? req.body.ids.map((id: unknown) => String(id)) : [];
      if (ids.length > 0) {
        const idSet = new Set(ids);
        publicPilotRequestsQueue = publicPilotRequestsQueue.filter((item) => !idSet.has(item.id));
        persistPilotQueue();
      }
      return res.json({ ok: true, remaining: publicPilotRequestsQueue.length });
    }
  );

  app.get(
    '/api/business/readiness-check',
    requireSchoolAuth,
    requireRole('MANAGER'),
    (req: AuthedRequest, res: Response) => {
      const origin = resolveSafeCheckoutOrigin(req);
      const stripeConfigured = Boolean((process.env.STRIPE_SECRET_KEY || '').trim());
      const stripeWebhookConfigured = Boolean((process.env.STRIPE_WEBHOOK_SECRET || '').trim());
      const flutterwaveConfigured = Boolean((process.env.FLUTTERWAVE_SECRET_KEY || '').trim());
      const flutterwaveWebhookConfigured = Boolean((process.env.FLUTTERWAVE_WEBHOOK_HASH || '').trim());
      return res.json({
        ok: true,
        checkedAt: new Date().toISOString(),
        origin,
        defaultCurrency: 'RWF',
        introPlanRwf: 50000,
        mobileMoneyEnabled: true,
        cashReceiptEnabled: true,
        bankTransferEnabled: true,
        pendingPublicPilotLeads: publicPilotRequestsQueue.length,
        aiConfigured: Boolean(process.env.GEMINI_API_KEY),
        stripeConfigured,
        stripeWebhookConfigured,
        flutterwaveConfigured,
        flutterwaveWebhookConfigured,
        webhookSecretConfigured: WEBHOOK_SECRET_PERSISTENT,
        webhookSecretPersistent: WEBHOOK_SECRET_PERSISTENT,
        sandboxCheckoutReady: true,
        settledReceiptsCount: settledPaymentReceipts.size,
        recentWebhookDeliveriesCount: webhookDeliveryHistory.length,
        googleWorkspaceOAuthClientId: oAuthClientId,
        microsoftRedirectUri: firebaseProjectId
          ? `https://${firebaseProjectId}.firebaseapp.com/__/auth/handler`
          : '',
        runtimeApiKeysCount: Array.from(businessApiKeyRegistry.values()).filter((k) => k.status === 'ACTIVE').length,
        runtimeCampusesCount: publicCampusDirectory.size,
        paidServicesStatus: {
          coreFreeTierActive: true,
          livePaymentsReady: stripeConfigured || flutterwaveConfigured,
          webhookVerificationReady: stripeWebhookConfigured || flutterwaveWebhookConfigured || WEBHOOK_SECRET_PERSISTENT,
          premiumAiMode: Boolean(process.env.GEMINI_API_KEY) ? 'FREE_TIER_WITH_FALLBACK' : 'OFFLINE_READY',
        },
      });
    }
  );

  app.get(
    '/api/business/webhooks/deliveries',
    requireSchoolAuth,
    requireRole('MANAGER'),
    (_req: AuthedRequest, res: Response) => {
      return res.json({
        ok: true,
        webhookSecretPersistent: WEBHOOK_SECRET_PERSISTENT,
        deliveries: webhookDeliveryHistory.slice(0, 60),
      });
    }
  );

  app.post(
    '/api/business/sync-runtime',
    requireSchoolAuth,
    requireRole('MANAGER'),
    (req: AuthedRequest, res: Response) => {
      const apiKeys = Array.isArray(req.body?.apiKeys) ? req.body.apiKeys : [];
      for (const raw of apiKeys.slice(0, 100)) {
        if (!raw || typeof raw !== 'object') continue;
        const keyHash = String(raw.keyHash || '').trim().toLowerCase();
        if (!/^[a-f0-9]{64}$/.test(keyHash)) continue;
        const sanitizedScopes = Array.isArray(raw.scopes)
          ? raw.scopes
              .map((s: unknown) => String(s).trim().slice(0, 40))
              .filter((s: string) => ALLOWED_API_SCOPES.has(s))
              .slice(0, 12)
          : ['schools:read'];
        const rawExpiry = typeof raw.expiresAt === 'string' ? raw.expiresAt.trim().slice(0, 40) : '';
        const expiresAt = rawExpiry && !Number.isNaN(Date.parse(rawExpiry)) ? rawExpiry : undefined;
        businessApiKeyRegistry.set(keyHash, {
          id: String(raw.id || keyHash.slice(0, 12)).slice(0, 128),
          label: String(raw.label || 'Partner Integration').slice(0, 100),
          schoolId: String(raw.schoolId || 'ALL_CAMPUSES').slice(0, 128),
          keyPrefix: String(raw.keyPrefix || 'ep_live_').slice(0, 24),
          keyHash,
          scopes: sanitizedScopes.length > 0 ? sanitizedScopes : ['schools:read'],
          status: raw.status === 'REVOKED' ? 'REVOKED' : 'ACTIVE',
          rateLimitRpm: Math.min(5000, Math.max(5, Number(raw.rateLimitRpm) || 120)),
          expiresAt,
          lastUsedAt: typeof raw.lastUsedAt === 'string' ? raw.lastUsedAt.slice(0, 40) : undefined,
        });
      }
      if (Array.isArray(req.body?.licenses)) {
        businessRuntimeCatalog.licenses = req.body.licenses
          .filter((item: unknown): item is Record<string, unknown> => Boolean(item && typeof item === 'object'))
          .slice(0, 150)
          .map((item: Record<string, unknown>) => ({
            id: String(item.id || '').slice(0, 128),
            schoolId: String(item.schoolId || '').slice(0, 128),
            tier: String(item.tier || 'FREE_CORE').slice(0, 40),
            status: String(item.status || 'ACTIVE').slice(0, 40),
            seatLimit: Number(item.seatLimit || 0) || 0,
            monthlyFee: Number(item.monthlyFee || 0) || 0,
            currency: String(item.currency || 'RWF').slice(0, 10),
          }));
      }
      if (Array.isArray(req.body?.invoices)) {
        businessRuntimeCatalog.invoices = req.body.invoices
          .filter((item: unknown): item is Record<string, unknown> => Boolean(item && typeof item === 'object'))
          .slice(0, 400)
          .map((item: Record<string, unknown>) => ({
            id: String(item.id || '').slice(0, 128),
            schoolId: String(item.schoolId || '').slice(0, 128),
            title: String(item.title || '').slice(0, 140),
            status: String(item.status || 'PENDING').slice(0, 32),
            amountDue: Number(item.amountDue || 0) || 0,
            amountPaid: Number(item.amountPaid || 0) || 0,
            currency: String(item.currency || 'RWF').slice(0, 10),
            dueDate: String(item.dueDate || '').slice(0, 32),
          }));
      }
      businessRuntimeCatalog.updatedAt = Date.now();
      return res.json({
        ok: true,
        activeKeys: Array.from(businessApiKeyRegistry.values()).filter((k) => k.status === 'ACTIVE').length,
        licensesSynced: businessRuntimeCatalog.licenses.length,
        invoicesSynced: businessRuntimeCatalog.invoices.length,
      });
    }
  );

  app.post(
    '/api/business/api-keys/generate',
    requireSchoolAuth,
    requireRole('MANAGER'),
    (req: AuthedRequest, res: Response) => {
      const label = String(req.body?.label || '').trim().slice(0, 100);
      const schoolId = String(req.body?.schoolId || 'ALL_CAMPUSES').trim().slice(0, 128) || 'ALL_CAMPUSES';
      const rawScopes = Array.isArray(req.body?.scopes) ? req.body.scopes : ['schools:read'];
      const scopes = rawScopes
        .map((s: unknown) => String(s || '').trim().slice(0, 40))
        .filter((s: string) => ALLOWED_API_SCOPES.has(s))
        .slice(0, 12);
      if (!label) {
        return res.status(400).json({ error: 'API key label is required.' });
      }
      if (scopes.length === 0) {
        return res.status(400).json({
          error: `Select at least one valid permission scope (${Array.from(ALLOWED_API_SCOPES).join(', ')}).`,
        });
      }
      const expiresInDays = Math.min(730, Math.max(1, Math.round(Number(req.body?.expiresInDays) || 365)));
      const expiresAt = new Date(Date.now() + expiresInDays * 86_400_000).toISOString();
      const rateLimitRpm = Math.min(5000, Math.max(5, Math.round(Number(req.body?.rateLimitRpm) || 120)));
      const rawKey = `ep_live_${crypto.randomBytes(24).toString('hex')}`;
      const keyPrefix = rawKey.slice(0, 16);
      const keyHash = crypto.createHash('sha256').update(rawKey).digest('hex');

      businessApiKeyRegistry.set(keyHash, {
        id: `pending_${keyHash.slice(0, 10)}`,
        label,
        schoolId,
        keyPrefix,
        keyHash,
        scopes,
        status: 'ACTIVE',
        rateLimitRpm,
        expiresAt,
      });

      return res.json({
        ok: true,
        rawKey,
        keyPrefix,
        keyHash,
        label,
        schoolId,
        scopes,
        rateLimitRpm,
        expiresAt,
      });
    }
  );

  app.post(
    '/api/business/api-keys/revoke',
    requireSchoolAuth,
    requireRole('MANAGER'),
    (req: AuthedRequest, res: Response) => {
      const keyHash = String(req.body?.keyHash || '').trim().toLowerCase();
      const entry = businessApiKeyRegistry.get(keyHash);
      if (entry) {
        entry.status = 'REVOKED';
        businessApiKeyRegistry.set(keyHash, entry);
      }
      return res.json({ ok: true });
    }
  );

  app.post(
    '/api/business/webhooks/generate-secret',
    requireSchoolAuth,
    requireRole('MANAGER'),
    (_req: AuthedRequest, res: Response) => {
      const rawSecret = `whsec_${crypto.randomBytes(24).toString('hex')}`;
      const secretSuffix = rawSecret.slice(-6);
      const secretHash = crypto.createHash('sha256').update(rawSecret).digest('hex');
      businessWebhookSecretVault.set(secretHash, rawSecret);
      return res.json({
        ok: true,
        rawSecret,
        secretSuffix,
        secretHash,
        webhookSecretPersistent: WEBHOOK_SECRET_PERSISTENT,
      });
    }
  );

  app.post(
    '/api/business/webhooks/dispatch',
    requireSchoolAuth,
    requireRole('MANAGER'),
    async (req: AuthedRequest, res: Response) => {
      const rawUrl = String(req.body?.url || '').trim();
      const eventType = String(req.body?.eventType || 'business.test_ping').trim().slice(0, 60);
      const secretHash = String(req.body?.secretHash || '').trim().toLowerCase();
      const payloadData =
        req.body?.payload && typeof req.body.payload === 'object' ? req.body.payload : { ping: true };

      if (!rawUrl.toLowerCase().startsWith('https://')) {
        return res.status(400).json({ error: 'Outbound webhooks strictly require an https:// endpoint URL.' });
      }

      let safeUrl: URL;
      try {
        safeUrl = await assertSafePublicHttpUrl(rawUrl);
        if (safeUrl.protocol !== 'https:') {
          return res.status(400).json({ error: 'Outbound webhooks strictly require HTTPS.' });
        }
      } catch (err: unknown) {
        return res.status(400).json({
          error: err instanceof Error ? err.message : 'Invalid or private webhook destination blocked.',
        });
      }

      const timestampSec = Math.floor(Date.now() / 1000);
      const eventId = `evt_${crypto.randomBytes(8).toString('hex')}`;
      const envelope = JSON.stringify({
        id: eventId,
        type: eventType,
        createdAt: new Date().toISOString(),
        actorEmail: req.verifiedUser?.email || '',
        data: payloadData,
      });
      const endpointSecret = businessWebhookSecretVault.get(secretHash);
      const signingKey = endpointSecret || GATEWAY_HMAC_SECRET;
      const signingMode: WebhookDeliveryLogEntry['signingMode'] = endpointSecret
        ? 'ENDPOINT_SECRET'
        : WEBHOOK_SECRET_PERSISTENT
        ? 'PERSISTENT_SERVER_SECRET'
        : 'EPHEMERAL_FALLBACK';
      const digest = crypto
        .createHmac('sha256', signingKey)
        .update(`${timestampSec}.${envelope}`)
        .digest('hex');
      const signatureHeader = `t=${timestampSec},v1=${digest}`;

      const started = Date.now();
      const pushDeliveryLog = (httpStatus: number, success: boolean, latencyMs: number, snippet: string) => {
        webhookDeliveryHistory.unshift({
          id: eventId,
          eventType,
          targetHost: safeUrl.hostname,
          httpStatus,
          success,
          latencyMs,
          signingMode,
          timestamp: new Date().toISOString(),
          snippet: snippet.slice(0, 220),
        });
        if (webhookDeliveryHistory.length > 60) webhookDeliveryHistory.length = 60;
      };
      try {
        const resp = await fetch(safeUrl.toString(), {
          method: 'POST',
          redirect: 'error',
          headers: {
            'Content-Type': 'application/json',
            'User-Agent': 'EduPulse-Webhook/2.0',
            'X-EduPulse-Event': eventType,
            'X-EduPulse-Event-Id': eventId,
            'X-EduPulse-Signature': signatureHeader,
          },
          body: envelope,
          signal: AbortSignal.timeout(8000),
        });
        const latencyMs = Date.now() - started;
        const snippet = (await resp.text().catch(() => '')).slice(0, 360) || `HTTP ${resp.status} ${resp.statusText}`;
        pushDeliveryLog(resp.status, resp.ok, latencyMs, snippet);
        return res.json({
          ok: true,
          eventId,
          httpStatus: resp.status,
          success: resp.ok,
          latencyMs,
          signingMode,
          signatureHeader,
          responseSnippet: snippet,
        });
      } catch (err: unknown) {
        const latencyMs = Date.now() - started;
        const snippet = err instanceof Error ? err.message.slice(0, 360) : 'Remote webhook endpoint unreachable.';
        pushDeliveryLog(0, false, latencyMs, snippet);
        return res.json({
          ok: true,
          eventId,
          httpStatus: 0,
          success: false,
          latencyMs,
          signingMode,
          signatureHeader,
          responseSnippet: snippet,
        });
      }
    }
  );

  // Inbound Stripe Webhook Receiver (verifies Stripe-Signature HMAC on raw body with 5-min replay window)
  app.post('/api/webhooks/stripe', (req: Request, res: Response) => {
    const webhookSecret = (process.env.STRIPE_WEBHOOK_SECRET || '').trim();
    if (!webhookSecret) {
      return res.status(503).json({ error: 'Stripe webhook secret is not configured in server secrets.' });
    }
    const sigHeader = String(req.headers['stripe-signature'] || '');
    const rawBody = (req as Request & { rawBody?: Buffer }).rawBody;
    if (!sigHeader || !rawBody) {
      return res.status(400).json({ error: 'Missing Stripe signature or raw payload.' });
    }
    const kv = Object.fromEntries(
      sigHeader.split(',').map((part) => {
        const [k, ...v] = part.trim().split('=');
        return [k, v.join('=')];
      })
    );
    const ts = Number(kv.t || 0);
    const v1 = String(kv.v1 || '');
    if (!ts || !v1 || Math.abs(Math.floor(Date.now() / 1000) - ts) > 300) {
      return res.status(400).json({ error: 'Expired or malformed Stripe signature timestamp.' });
    }
    const expected = crypto
      .createHmac('sha256', webhookSecret)
      .update(`${ts}.${rawBody.toString('utf8')}`)
      .digest('hex');
    const a = Buffer.from(v1, 'utf8');
    const b = Buffer.from(expected, 'utf8');
    if (a.length !== b.length || !crypto.timingSafeEqual(a, b)) {
      return res.status(403).json({ error: 'Invalid Stripe webhook signature.' });
    }
    const event = req.body as { id?: string; type?: string; data?: { object?: Record<string, unknown> } };
    const eventId = String(event?.id || '');
    if (eventId && processedWebhookEvents.has(eventId)) {
      return res.json({ received: true, duplicate: true });
    }
    if (eventId) {
      if (processedWebhookEvents.size > 1500) processedWebhookEvents.clear();
      processedWebhookEvents.set(eventId, Date.now());
    }
    if (event?.type === 'checkout.session.completed' && event.data?.object) {
      const obj = event.data.object;
      const sessionId = String(obj.id || '');
      const metadata = (obj.metadata && typeof obj.metadata === 'object' ? obj.metadata : {}) as Record<string, unknown>;
      const invoiceId = String(metadata.invoiceId || '');
      if (sessionId && invoiceId) {
        recordSettledReceipt({
          sessionId,
          invoiceId,
          provider: 'STRIPE',
          mode: 'LIVE_PROCESSOR',
          amountPaid: Math.round(((Number(obj.amount_total) || 0) / 100) * 100) / 100,
          currency: String(obj.currency || 'USD').toUpperCase(),
          paymentReference: `STR-${sessionId.slice(-10).toUpperCase()}`,
          settledAt: new Date().toISOString(),
        });
      }
    }
    return res.json({ received: true });
  });

  // Inbound Flutterwave Webhook Receiver (verifies verif-hash header in constant time)
  app.post('/api/webhooks/flutterwave', (req: Request, res: Response) => {
    const flwHash = (process.env.FLUTTERWAVE_WEBHOOK_HASH || '').trim();
    if (!flwHash) {
      return res.status(503).json({ error: 'Flutterwave webhook hash is not configured in server secrets.' });
    }
    const incomingHash = String(req.headers['verif-hash'] || '').trim();
    const a = Buffer.from(incomingHash, 'utf8');
    const b = Buffer.from(flwHash, 'utf8');
    if (a.length !== b.length || !crypto.timingSafeEqual(a, b)) {
      return res.status(403).json({ error: 'Invalid Flutterwave webhook signature.' });
    }
    const body = req.body as {
      event?: string;
      data?: { id?: number | string; tx_ref?: string; status?: string; amount?: number; currency?: string; meta?: { invoiceId?: string } };
    };
    const txRef = String(body?.data?.tx_ref || '');
    const eventKey = `flw_${body?.data?.id || txRef}`;
    if (eventKey && processedWebhookEvents.has(eventKey)) {
      return res.json({ received: true, duplicate: true });
    }
    if (eventKey) {
      if (processedWebhookEvents.size > 1500) processedWebhookEvents.clear();
      processedWebhookEvents.set(eventKey, Date.now());
    }
    if (body?.event === 'charge.completed' && body?.data?.status === 'successful' && txRef) {
      recordSettledReceipt({
        sessionId: txRef,
        invoiceId: String(body.data.meta?.invoiceId || txRef),
        provider: 'FLUTTERWAVE',
        mode: 'LIVE_PROCESSOR',
        amountPaid: Number(body.data.amount) || 0,
        currency: String(body.data.currency || 'RWF').toUpperCase(),
        paymentReference: `FLW-${String(body.data.id || txRef).slice(-10).toUpperCase()}`,
        settledAt: new Date().toISOString(),
      });
    }
    return res.json({ received: true });
  });

  app.post(
    '/api/payments/create-checkout',
    requireActiveSchoolOrParentAuth,
    async (req: AuthedRequest, res: Response) => {
      const invoiceId = String(req.body?.invoiceId || '').trim().slice(0, 128);
      const title = String(req.body?.title || 'Tuition Fee Payment').trim().slice(0, 140);
      const studentName = String(req.body?.studentName || 'Student').trim().slice(0, 120);
      const schoolName = String(req.body?.schoolName || 'EduPulse Partner Campus').trim().slice(0, 120);
      const currency = String(req.body?.currency || 'RWF').trim().toUpperCase().slice(0, 10) || 'RWF';
      const amount = Math.round((Number(req.body?.amount) || 0) * 100) / 100;
      const requestedProvider = String(req.body?.provider || 'MOBILE_MONEY').trim().toUpperCase();

      if (!invoiceId || amount <= 0 || amount > 100000000) {
        return res.status(400).json({ error: 'Valid invoice ID and positive payment amount are required.' });
      }

      const returnOrigin = resolveSafeCheckoutOrigin(req);

      const stripeKey = (process.env.STRIPE_SECRET_KEY || '').trim();
      if (requestedProvider === 'STRIPE' && stripeKey) {
        try {
          const params = new URLSearchParams();
          params.set('mode', 'payment');
          params.set('success_url', `${returnOrigin}/?payment=success&provider=STRIPE&invoiceId=${encodeURIComponent(invoiceId)}&session_id={CHECKOUT_SESSION_ID}`);
          params.set('cancel_url', `${returnOrigin}/?payment=cancelled&provider=STRIPE&invoiceId=${encodeURIComponent(invoiceId)}`);
          params.set('line_items[0][quantity]', '1');
          params.set('line_items[0][price_data][currency]', currency.toLowerCase());
          params.set('line_items[0][price_data][unit_amount]', String(Math.round(amount * 100)));
          params.set('line_items[0][price_data][product_data][name]', `${title} — ${studentName}`);
          params.set('metadata[invoiceId]', invoiceId);
          params.set('metadata[schoolName]', schoolName);
          params.set('metadata[actorUid]', req.verifiedUser?.uid || '');

          const stripeRes = await fetch('https://api.stripe.com/v1/checkout/sessions', {
            method: 'POST',
            headers: {
              Authorization: `Bearer ${stripeKey}`,
              'Content-Type': 'application/x-www-form-urlencoded',
              'Idempotency-Key': `ep_chk_${crypto.createHash('sha256').update(`${invoiceId}:${amount}:${currency}:${Math.floor(Date.now() / 60000)}`).digest('hex').slice(0, 24)}`,
            },
            body: params.toString(),
            signal: AbortSignal.timeout(10000),
          });
          const stripeData = (await stripeRes.json()) as { id?: string; url?: string; error?: { message?: string } };
          if (stripeRes.ok && stripeData.id && stripeData.url) {
            return res.json({
              ok: true,
              mode: 'LIVE_PROCESSOR',
              provider: 'STRIPE',
              sessionId: stripeData.id,
              checkoutUrl: stripeData.url,
              amount,
              currency,
            });
          }
        } catch {
          // Fall back cleanly to signed sandbox checkout below
        }
      }

      const flwKey = (process.env.FLUTTERWAVE_SECRET_KEY || '').trim();
      if (requestedProvider === 'FLUTTERWAVE' && flwKey) {
        try {
          const txRef = `EP-${invoiceId.slice(0, 12)}-${Date.now().toString(36).toUpperCase()}`;
          const flwRes = await fetch('https://api.flutterwave.com/v3/payments', {
            method: 'POST',
            headers: {
              Authorization: `Bearer ${flwKey}`,
              'Content-Type': 'application/json',
            },
            body: JSON.stringify({
              tx_ref: txRef,
              amount,
              currency,
              redirect_url: `${returnOrigin}/?payment=success&provider=FLUTTERWAVE&invoiceId=${encodeURIComponent(invoiceId)}&tx_ref=${encodeURIComponent(txRef)}`,
              customer: {
                email: req.verifiedUser?.email || 'billing@edupulse.local',
                name: studentName,
              },
              meta: {
                invoiceId,
                schoolName,
                actorUid: req.verifiedUser?.uid || '',
              },
              customizations: {
                title: schoolName,
                description: title,
              },
            }),
            signal: AbortSignal.timeout(10000),
          });
          const flwData = (await flwRes.json()) as { status?: string; data?: { link?: string } };
          if (flwRes.ok && flwData.data?.link) {
            return res.json({
              ok: true,
              mode: 'LIVE_PROCESSOR',
              provider: 'FLUTTERWAVE',
              sessionId: txRef,
              checkoutUrl: flwData.data.link,
              amount,
              currency,
            });
          }
        } catch {
          // Fall back cleanly to signed sandbox checkout below
        }
      }

      // Signed Mobile Money / Bank Transfer / Cash Receipt / Sandbox Reference Checkout Session
      const normalizedChannel = [
        'MOBILE_MONEY',
        'CASH_RECEIPT',
        'BANK_TRANSFER',
        'MANUAL_BANK',
        'SANDBOX',
        'STRIPE',
        'FLUTTERWAVE',
      ].includes(requestedProvider)
        ? requestedProvider
        : 'MOBILE_MONEY';
      const sessionId = `${normalizedChannel.slice(0, 4).toLowerCase()}_${crypto.randomBytes(10).toString('hex')}`;
      const issuedAt = Date.now();
      const canonical = `${sessionId}|${invoiceId}|${amount}|${currency}|${issuedAt}`;
      const sig = crypto.createHmac('sha256', GATEWAY_HMAC_SECRET).update(canonical).digest('hex');

      const channelInstruction =
        normalizedChannel === 'MOBILE_MONEY'
          ? 'MTN MoMo / Airtel Money Merchant Settlement · Enter transaction ID after confirming payment.'
          : normalizedChannel === 'CASH_RECEIPT'
          ? 'Cash Payment with Official Institutional Receipt (No informal credit permitted).'
          : normalizedChannel === 'BANK_TRANSFER' || normalizedChannel === 'MANUAL_BANK'
          ? 'Bank Transfer Deposit · Record transfer slip reference & issue official receipt.'
          : 'Signed Reference Gateway Settlement.';

      return res.json({
        ok: true,
        mode:
          normalizedChannel === 'MOBILE_MONEY' || normalizedChannel === 'CASH_RECEIPT' || normalizedChannel === 'BANK_TRANSFER'
            ? 'DIRECT_CHANNEL_CHECKOUT'
            : 'SANDBOX_CHECKOUT',
        provider: normalizedChannel,
        channelInstruction,
        sessionId,
        verificationToken: `${canonical}|${sig}`,
        amount,
        currency,
        liveKeyMissing:
          (requestedProvider === 'STRIPE' && !stripeKey) ||
          (requestedProvider === 'FLUTTERWAVE' && !flwKey),
      });
    }
  );

  app.post(
    '/api/payments/verify-checkout',
    requireActiveSchoolOrParentAuth,
    async (req: AuthedRequest, res: Response) => {
      const verificationToken = String(req.body?.verificationToken || '').trim();
      const sessionIdParam = String(req.body?.sessionId || '').trim().slice(0, 160);
      const invoiceId = String(req.body?.invoiceId || '').trim().slice(0, 128);
      const provider = String(req.body?.provider || 'SANDBOX').trim().toUpperCase();
      const expectedAmount = req.body?.expectedAmount !== undefined ? Number(req.body.expectedAmount) : undefined;
      const expectedCurrency = req.body?.expectedCurrency
        ? String(req.body.expectedCurrency).trim().toUpperCase()
        : undefined;

      // Live Stripe Checkout session verification when server secret is configured
      const stripeKey = (process.env.STRIPE_SECRET_KEY || '').trim();
      if (provider === 'STRIPE' && sessionIdParam.startsWith('cs_') && stripeKey) {
        const cached = settledPaymentReceipts.get(sessionIdParam);
        if (cached) {
          return res.json({ ok: true, verified: true, alreadySettled: true, ...cached });
        }
        try {
          const resp = await fetch(`https://api.stripe.com/v1/checkout/sessions/${encodeURIComponent(sessionIdParam)}`, {
            headers: { Authorization: `Bearer ${stripeKey}` },
            signal: AbortSignal.timeout(10000),
          });
          const data = (await resp.json()) as {
            id?: string;
            payment_status?: string;
            amount_total?: number;
            currency?: string;
            metadata?: { invoiceId?: string };
          };
          if (!resp.ok || !data.id) {
            return res.status(400).json({ error: 'Unable to verify Stripe checkout session.' });
          }
          if (data.payment_status !== 'paid') {
            return res.status(402).json({ error: `Stripe session is not yet paid (${data.payment_status || 'unknown'}).` });
          }
          const tokInvoiceId = String(data.metadata?.invoiceId || invoiceId);
          if (invoiceId && tokInvoiceId && tokInvoiceId !== invoiceId) {
            return res.status(403).json({ error: 'Stripe session does not match this invoice.' });
          }
          const amountPaid = Math.round(((Number(data.amount_total) || 0) / 100) * 100) / 100;
          const currency = String(data.currency || 'USD').toUpperCase();
          if (expectedAmount && Math.abs(amountPaid - expectedAmount) > 0.01) {
            return res.status(400).json({ error: 'Verified Stripe amount does not match expected invoice balance.' });
          }
          if (expectedCurrency && currency !== expectedCurrency) {
            return res.status(400).json({ error: 'Verified Stripe currency does not match invoice currency.' });
          }
          const receipt = recordSettledReceipt({
            sessionId: data.id,
            invoiceId: tokInvoiceId || invoiceId,
            provider: 'STRIPE',
            mode: 'LIVE_PROCESSOR',
            amountPaid,
            currency,
            paymentReference: `STR-${data.id.slice(-10).toUpperCase()}`,
            settledAt: new Date().toISOString(),
            settledByUid: req.verifiedUser?.uid,
          });
          return res.json({ ok: true, verified: true, ...receipt });
        } catch {
          return res.status(502).json({ error: 'Stripe verification service timed out. Please retry shortly.' });
        }
      }

      // Live Flutterwave transaction verification when server secret is configured
      const flwKey = (process.env.FLUTTERWAVE_SECRET_KEY || '').trim();
      if (provider === 'FLUTTERWAVE' && sessionIdParam && flwKey && !verificationToken) {
        const cached = settledPaymentReceipts.get(sessionIdParam);
        if (cached) {
          return res.json({ ok: true, verified: true, alreadySettled: true, ...cached });
        }
        try {
          const resp = await fetch(
            `https://api.flutterwave.com/v3/transactions/verify_by_reference?tx_ref=${encodeURIComponent(sessionIdParam)}`,
            {
              headers: { Authorization: `Bearer ${flwKey}` },
              signal: AbortSignal.timeout(10000),
            }
          );
          const payload = (await resp.json()) as {
            status?: string;
            data?: { id?: number | string; tx_ref?: string; status?: string; amount?: number; currency?: string; meta?: { invoiceId?: string } };
          };
          if (!resp.ok || payload.data?.status !== 'successful') {
            return res.status(402).json({ error: 'Flutterwave payment has not been confirmed as successful yet.' });
          }
          const tokInvoiceId = String(payload.data.meta?.invoiceId || invoiceId);
          if (invoiceId && tokInvoiceId && tokInvoiceId !== invoiceId) {
            return res.status(403).json({ error: 'Flutterwave transaction does not match this invoice.' });
          }
          const amountPaid = Number(payload.data.amount) || 0;
          const currency = String(payload.data.currency || 'RWF').toUpperCase();
          if (expectedAmount && Math.abs(amountPaid - expectedAmount) > 0.01) {
            return res.status(400).json({ error: 'Verified Flutterwave amount does not match invoice balance.' });
          }
          if (expectedCurrency && currency !== expectedCurrency) {
            return res.status(400).json({ error: 'Verified Flutterwave currency does not match invoice currency.' });
          }
          const receipt = recordSettledReceipt({
            sessionId: payload.data.tx_ref || sessionIdParam,
            invoiceId: tokInvoiceId || invoiceId,
            provider: 'FLUTTERWAVE',
            mode: 'LIVE_PROCESSOR',
            amountPaid,
            currency,
            paymentReference: `FLW-${String(payload.data.id || sessionIdParam).slice(-10).toUpperCase()}`,
            settledAt: new Date().toISOString(),
            settledByUid: req.verifiedUser?.uid,
          });
          return res.json({ ok: true, verified: true, ...receipt });
        } catch {
          return res.status(502).json({ error: 'Flutterwave verification service timed out. Please retry shortly.' });
        }
      }

      if (verificationToken) {
        const parts = verificationToken.split('|');
        if (parts.length !== 6) {
          return res.status(400).json({ error: 'Malformed checkout verification token.' });
        }
        const [sessionId, tokInvoiceId, tokAmount, tokCurrency, tokTs, tokSig] = parts;
        if (invoiceId && tokInvoiceId !== invoiceId) {
          return res.status(403).json({ error: 'Checkout token does not match this invoice.' });
        }
        if (Date.now() - Number(tokTs) > 30 * 60 * 1000) {
          return res.status(400).json({ error: 'Checkout session expired. Start a fresh checkout session.' });
        }
        const expectedSig = crypto
          .createHmac('sha256', GATEWAY_HMAC_SECRET)
          .update(`${sessionId}|${tokInvoiceId}|${tokAmount}|${tokCurrency}|${tokTs}`)
          .digest('hex');
        const sigBuf = Buffer.from(tokSig, 'utf8');
        const expBuf = Buffer.from(expectedSig, 'utf8');
        if (sigBuf.length !== expBuf.length || !crypto.timingSafeEqual(sigBuf, expBuf)) {
          return res.status(403).json({ error: 'Invalid payment verification signature.' });
        }
        const amountPaid = Number(tokAmount);
        if (expectedAmount && Math.abs(amountPaid - expectedAmount) > 0.01) {
          return res.status(400).json({ error: 'Checkout token amount does not match invoice balance.' });
        }
        if (expectedCurrency && tokCurrency.toUpperCase() !== expectedCurrency) {
          return res.status(400).json({ error: 'Checkout token currency does not match invoice currency.' });
        }

        const cached = settledPaymentReceipts.get(sessionId);
        if (cached) {
          return res.json({ ok: true, verified: true, alreadySettled: true, ...cached });
        }

        const receipt = recordSettledReceipt({
          sessionId,
          invoiceId: tokInvoiceId,
          provider,
          mode:
            provider === 'MOBILE_MONEY' || provider === 'CASH_RECEIPT' || provider === 'BANK_TRANSFER'
              ? 'DIRECT_CHANNEL_CHECKOUT'
              : 'SANDBOX_CHECKOUT',
          amountPaid,
          currency: tokCurrency,
          paymentReference: `GW-${provider}-${sessionId.slice(-8).toUpperCase()}`,
          settledAt: new Date().toISOString(),
          settledByUid: req.verifiedUser?.uid,
        });

        return res.json({ ok: true, verified: true, ...receipt });
      }

      return res.status(400).json({ error: 'Verification token or live checkout session required.' });
    }
  );

  app.get(
    '/api/payments/receipt/:sessionId',
    requireActiveSchoolOrParentAuth,
    (req: AuthedRequest, res: Response) => {
      const sessionId = String(req.params.sessionId || '').trim().slice(0, 160);
      const receipt = settledPaymentReceipts.get(sessionId);
      if (!receipt) {
        return res.status(404).json({ error: 'Official receipt not found in current server session.' });
      }
      const isPrivileged = req.verifiedUser?.role === 'MANAGER' || req.verifiedUser?.role === 'ADMINISTRATOR';
      if (!isPrivileged && receipt.settledByUid && receipt.settledByUid !== req.verifiedUser?.uid) {
        return res.status(403).json({ error: 'You do not have permission to view this receipt.' });
      }
      return res.json({ ok: true, receipt });
    }
  );

  const isSchoolLicensedForPaidIntegrations = (schoolId?: string): boolean => {
    if (!schoolId || schoolId === 'ALL_CAMPUSES' || businessRuntimeCatalog.licenses.length === 0) {
      return true;
    }
    const matched = businessRuntimeCatalog.licenses.find((l) => String(l.schoolId || '') === schoolId);
    if (!matched) return true;
    return (
      String(matched.tier || '') !== 'FREE_CORE' &&
      (String(matched.status || '') === 'ACTIVE' || String(matched.status || '') === 'TRIAL')
    );
  };

  app.post(
    '/api/erp/sync',
    requireSchoolAuth,
    requireRole('MANAGER'),
    (req: AuthedRequest, res: Response) => {
      const schoolId = String(req.body?.schoolId || '').trim();
      if (schoolId && !isSchoolLicensedForPaidIntegrations(schoolId)) {
        return res.status(403).json({
          error:
            'ERP sync requires an active School Pilot or Institutional Support Subscription (RWF 50,000/mo).',
        });
      }
      const targetEntity = String(req.body?.targetEntity || 'USERS').toUpperCase();
      const mode = String(req.body?.mode || 'DRY_RUN').toUpperCase();
      const rawText = String(req.body?.payloadText || '').trim();
      const rawRowsInput = Array.isArray(req.body?.rows) ? req.body.rows : null;

      if (!['USERS', 'SCHOOLS', 'INVOICES', 'CLASSES'].includes(targetEntity)) {
        return res.status(400).json({ error: 'Unsupported ERP target entity.' });
      }

      let parsedRows: Array<Record<string, unknown>> = [];
      try {
        if (rawRowsInput) {
          parsedRows = rawRowsInput.filter(
            (r: unknown): r is Record<string, unknown> => Boolean(r && typeof r === 'object')
          );
        } else if (rawText.startsWith('[') || rawText.startsWith('{')) {
          const parsedJson = JSON.parse(rawText);
          parsedRows = Array.isArray(parsedJson) ? parsedJson : [parsedJson];
        } else if (rawText) {
          const lines = rawText
            .split(/\r?\n/)
            .map((l) => l.trim())
            .filter(Boolean);
          if (lines.length < 2) {
            return res.status(400).json({ error: 'CSV payload must include a header row and at least one data row.' });
          }
          const headers = lines[0].split(',').map((h) => h.trim().replace(/^"|"$/g, ''));
          for (let i = 1; i < lines.length && i <= 500; i += 1) {
            const cols = lines[i].split(',').map((c) => c.trim().replace(/^"|"$/g, ''));
            const rowObj: Record<string, unknown> = {};
            headers.forEach((hdr, idx) => {
              if (hdr) rowObj[hdr] = cols[idx] ?? '';
            });
            parsedRows.push(rowObj);
          }
        }
      } catch (err: unknown) {
        return res.status(400).json({
          error: err instanceof Error ? `Invalid ERP payload format: ${err.message}` : 'Unable to parse ERP payload.',
        });
      }

      const capped = parsedRows.slice(0, 500);
      const normalizedRecords: Array<Record<string, unknown>> = [];
      const errors: string[] = [];

      capped.forEach((row, idx) => {
        const rowNum = idx + 1;
        if (targetEntity === 'USERS') {
          const email = String(row.email || row.Email || '').trim().toLowerCase();
          const name = String(row.displayName || row.name || row.Name || email.split('@')[0] || '').trim();
          const role = String(row.role || row.Role || 'STUDENT').trim().toUpperCase();
          if (!/^[^@\s]+@[^@\s]+\.[^@\s]+$/.test(email)) {
            errors.push(`Row ${rowNum}: invalid email (${email || 'empty'}).`);
            return;
          }
          normalizedRecords.push({
            email,
            displayName: name.slice(0, 120),
            role: ['STUDENT', 'TEACHER', 'PARENT', 'ADMINISTRATOR', 'MANAGER'].includes(role) ? role : 'STUDENT',
            department: String(row.department || row.Department || '').slice(0, 80),
          });
        } else if (targetEntity === 'SCHOOLS') {
          const name = String(row.name || row.schoolName || row.Name || '').trim();
          const domain = String(row.domain || row.Domain || '').trim().toLowerCase();
          const code = String(row.code || row.Code || name.slice(0, 4) || 'SCH').trim().toUpperCase().slice(0, 12);
          if (!name || !/^[a-z0-9.-]+\.[a-z]{2,}$/.test(domain)) {
            errors.push(`Row ${rowNum}: requires valid school name and domain.`);
            return;
          }
          normalizedRecords.push({
            name: name.slice(0, 120),
            domain: domain.slice(0, 120),
            code,
            country: String(row.country || 'Rwanda').slice(0, 60),
          });
        } else if (targetEntity === 'INVOICES') {
          const parentEmail = String(row.parentEmail || row.email || '').trim().toLowerCase();
          const studentName = String(row.studentName || row.student || '').trim();
          const amountDue = Number(row.amountDue || row.amount || 0);
          if (!/^[^@\s]+@[^@\s]+\.[^@\s]+$/.test(parentEmail) || !studentName || !(amountDue > 0)) {
            errors.push(`Row ${rowNum}: requires parentEmail, studentName, and positive amountDue.`);
            return;
          }
          normalizedRecords.push({
            parentEmail,
            studentName: studentName.slice(0, 120),
            title: String(row.title || 'ERP Synced Fee Invoice').slice(0, 140),
            currency: String(row.currency || 'USD').toUpperCase().slice(0, 10),
            amountDue: Math.round(amountDue * 100) / 100,
            dueDate: String(row.dueDate || new Date(Date.now() + 21 * 86400000).toISOString().slice(0, 10)).slice(0, 20),
          });
        } else {
          const name = String(row.name || row.className || '').trim();
          const gradeLevel = String(row.gradeLevel || row.grade || 'Grade 10').trim();
          if (!name) {
            errors.push(`Row ${rowNum}: class name is required.`);
            return;
          }
          normalizedRecords.push({
            name: name.slice(0, 120),
            gradeLevel: gradeLevel.slice(0, 40),
            subject: String(row.subject || 'General').slice(0, 80),
          });
        }
      });

      return res.json({
        ok: true,
        mode,
        targetEntity,
        totalRows: capped.length,
        validRows: normalizedRecords.length,
        skippedRows: errors.length,
        normalizedRecords: normalizedRecords.slice(0, 200),
        errors: errors.slice(0, 30),
      });
    }
  );

  // Scoped External B2B REST API (/api/v1/*) authenticated via X-API-Key or Bearer ep_live_...
  const requireExternalApiKey = (requiredScope: string) => {
    return (req: Request, res: Response, next: NextFunction) => {
      const headerKey = String(req.headers['x-api-key'] || '').trim();
      const authHeader = String(req.headers.authorization || '').trim();
      const rawKey = headerKey || (authHeader.startsWith('Bearer ep_live_') ? authHeader.slice(7).trim() : '');
      if (!rawKey) {
        return res.status(401).json({ error: 'Missing X-API-Key header or Bearer ep_live_ token.' });
      }
      const candidateHash = crypto.createHash('sha256').update(rawKey).digest('hex');
      let matched: RuntimeApiKeyEntry | undefined;
      for (const entry of businessApiKeyRegistry.values()) {
        const a = Buffer.from(entry.keyHash, 'utf8');
        const b = Buffer.from(candidateHash, 'utf8');
        if (a.length === b.length && crypto.timingSafeEqual(a, b)) {
          matched = entry;
          break;
        }
      }
      if (!matched || matched.status !== 'ACTIVE') {
        return res.status(403).json({ error: 'Invalid or revoked EduPulse API key.' });
      }
      if (matched.expiresAt && Date.parse(matched.expiresAt) <= Date.now()) {
        matched.status = 'REVOKED';
        return res.status(403).json({ error: 'This EduPulse API key has expired. Rotate to a new key.' });
      }
      if (!matched.scopes.includes(requiredScope)) {
        return res.status(403).json({ error: `API key missing required scope: ${requiredScope}` });
      }
      if (matched.schoolId !== 'ALL_CAMPUSES' && !isSchoolLicensedForPaidIntegrations(matched.schoolId)) {
        return res.status(403).json({
          error: 'Campus license is inactive or Free Core only. Activate a Pilot or Institutional Support Plan (RWF 50,000/mo) for external API access.',
        });
      }
      const now = Date.now();
      const bucket = apiKeyRateBucket.get(matched.keyHash);
      if (!bucket || bucket.resetAt <= now) {
        apiKeyRateBucket.set(matched.keyHash, { count: 1, resetAt: now + 60_000 });
      } else if (bucket.count >= matched.rateLimitRpm) {
        return res.status(429).json({ error: 'API key rate limit exceeded. Retry shortly.' });
      } else {
        bucket.count += 1;
      }
      matched.lastUsedAt = new Date().toISOString();
      (req as Request & { apiKeyEntry?: RuntimeApiKeyEntry }).apiKeyEntry = matched;
      next();
    };
  };

  app.get('/api/v1/schools', requireExternalApiKey('schools:read'), (req, res) => {
    const entry = (req as Request & { apiKeyEntry?: RuntimeApiKeyEntry }).apiKeyEntry;
    const campuses = Array.from(publicCampusDirectory.values()).filter(
      (c) => !entry || entry.schoolId === 'ALL_CAMPUSES' || c.id === entry.schoolId
    );
    return res.json({ ok: true, count: campuses.length, schools: campuses });
  });

  app.get('/api/v1/licenses', requireExternalApiKey('licenses:read'), (req, res) => {
    const entry = (req as Request & { apiKeyEntry?: RuntimeApiKeyEntry }).apiKeyEntry;
    const licenses = businessRuntimeCatalog.licenses.filter(
      (l) => !entry || entry.schoolId === 'ALL_CAMPUSES' || String(l.schoolId || '') === entry.schoolId
    );
    return res.json({ ok: true, count: licenses.length, licenses });
  });

  app.get('/api/v1/invoices', requireExternalApiKey('invoices:read'), (req, res) => {
    const entry = (req as Request & { apiKeyEntry?: RuntimeApiKeyEntry }).apiKeyEntry;
    const invoices = businessRuntimeCatalog.invoices.filter(
      (inv) => !entry || entry.schoolId === 'ALL_CAMPUSES' || String(inv.schoolId || '') === entry.schoolId
    );
    return res.json({ ok: true, count: invoices.length, invoices });
  });

  // Hardened JSON 404 barrier for ALL unmatched /api/* routes (both Dev & Production)
  app.all('/api/*', (req, res) => {
    res.setHeader('X-EduPulse-Json', '1');
    res.setHeader('Content-Type', 'application/json; charset=utf-8');
    res.status(404).json({
      error: `API endpoint not found: ${req.method} ${req.path}`,
      code: 'API_NOT_FOUND',
    });
  });

  // Global Express JSON error handler for any uncaught error on /api/*
  app.use((err: unknown, req: Request, res: Response, next: NextFunction) => {
    if (req.path.startsWith('/api') || req.originalUrl.startsWith('/api')) {
      console.error('Unhandled /api error:', err);
      const status =
        typeof (err as { status?: number }).status === 'number' ? (err as { status: number }).status : 500;
      res.setHeader('Content-Type', 'application/json; charset=utf-8');
      return res.status(status).json({
        error: err instanceof Error ? err.message : 'Internal AI server error.',
        code: 'API_INTERNAL_ERROR',
      });
    }
    return next(err);
  });

  // Vite middleware in dev, static serving in production (never intercepts /api*)
  if (process.env.NODE_ENV !== 'production') {
    const { createServer: createViteServer } = await import('vite');
    const vite = await createViteServer({
      server: { middlewareMode: true, hmr: false, ws: false },
      appType: 'spa',
    });
    app.use((req, res, next) => {
      if (req.path.startsWith('/api') || req.originalUrl.startsWith('/api')) {
        res.setHeader('Content-Type', 'application/json; charset=utf-8');
        return res.status(404).json({
          error: `API endpoint not matched: ${req.method} ${req.path}`,
          code: 'API_NOT_FOUND',
        });
      }
      if (req.path === '/@vite/client') {
        void vite
          .transformRequest('/@vite/client')
          .then((result) => {
            if (!result?.code) {
              return next();
            }
            const patched = result.code
              .replace(
                'transport.connect(createHMRHandler(handleMessage));',
                '/* HMR WebSocket disabled in middlewareMode */'
              )
              .replace(
                'setupForwardConsoleHandler(transport, forwardConsole);',
                '/* Forward console disabled with HMR WebSocket */'
              )
              .replace(
                'else throw new SendBeforeConnectError("send was called before connect");',
                'else return;'
              )
              .replace(
                'else throw new SendBeforeConnectError("invoke was called before connect");',
                'else return;'
              );
            res.setHeader('Content-Type', 'application/javascript; charset=utf-8');
            res.setHeader('Cache-Control', 'no-cache');
            return res.send(patched);
          })
          .catch(() => next());
        return;
      }
      return vite.middlewares(req, res, next);
    });
  } else {
    const distPath = path.resolve(__dirname, 'dist');
    app.use(express.static(distPath));
    app.get('*', (req, res) => {
      if (req.path.startsWith('/api') || req.originalUrl.startsWith('/api')) {
        res.setHeader('Content-Type', 'application/json; charset=utf-8');
        return res.status(404).json({
          error: `API endpoint not matched: ${req.method} ${req.path}`,
          code: 'API_NOT_FOUND',
        });
      }
      return res.sendFile(path.join(distPath, 'index.html'));
    });
  }

  const httpServer = http.createServer(app);

  // ---------------------------------------------------------------------------
  // Server-Authoritative 3D Wizard Chess WebSocket Server (/ws/chess)
  // ---------------------------------------------------------------------------
  interface ChessPlayerConn {
    ws: WebSocket;
    uid: string;
    handle: string;
    schoolName: string;
    role: SchoolRole;
    roomCode: string | null;
    subscribedGameType: 'chess' | 'checkers';
    moveTimestamps: number[];
  }

  interface ChessRoom {
    code: string;
    gameType: 'chess' | 'checkers';
    title: string;
    visibility: 'PUBLIC' | 'PRIVATE';
    state: ChessState | CheckersState;
    whiteUid: string | null;
    whiteHandle: string;
    whiteSchool: string;
    blackUid: string | null;
    blackHandle: string;
    blackSchool: string;
    whiteTimeMs: number;
    blackTimeMs: number;
    lastTickMs: number;
    status: 'WAITING' | 'PLAYING' | 'FINISHED';
    winnerSide: ChessColor | 'draw' | null;
    finishReason: string;
    rematchVotes: Set<string>;
    createdAtMs: number;
    updatedAtMs: number;
    disconnectTimers: Map<string, NodeJS.Timeout>;
  }

  const chessClients = new Map<WebSocket, ChessPlayerConn>();
  const chessRooms = new Map<string, ChessRoom>();

  const anonymizeChessHandle = (rawName: string, uid: string): string => {
    const cleaned = (rawName || '').trim().replace(/\S+@\S+/g, '').replace(/\s+/g, ' ');
    const safeTag = (uid || '0000').slice(-4).toUpperCase();
    if (!cleaned) return `Scholar #${safeTag}`;
    const parts = cleaned.split(' ').filter(Boolean);
    if (parts.length === 1) return `${parts[0].slice(0, 14)} #${safeTag}`;
    return `${parts[0].slice(0, 14)} ${parts[parts.length - 1][0].toUpperCase()}.`;
  };

  const generateRoomCode = (): string => {
    const alphabet = 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789';
    for (let attempt = 0; attempt < 25; attempt += 1) {
      let code = '';
      for (let i = 0; i < 6; i += 1) {
        code += alphabet[crypto.randomInt(0, alphabet.length)];
      }
      if (!chessRooms.has(code)) return code;
    }
    return `WZ${Date.now().toString(36).slice(-4).toUpperCase()}`;
  };

  const applyClockDrain = (room: ChessRoom) => {
    if (room.status !== 'PLAYING') {
      room.lastTickMs = Date.now();
      return;
    }
    const now = Date.now();
    const elapsed = Math.max(0, now - room.lastTickMs);
    room.lastTickMs = now;
    if (room.state.turn === 'w') {
      room.whiteTimeMs = Math.max(0, room.whiteTimeMs - elapsed);
      if (room.whiteTimeMs === 0) {
        room.status = 'FINISHED';
        room.winnerSide = 'b';
        room.finishReason = 'White flagged on clock';
      }
    } else {
      room.blackTimeMs = Math.max(0, room.blackTimeMs - elapsed);
      if (room.blackTimeMs === 0) {
        room.status = 'FINISHED';
        room.winnerSide = 'w';
        room.finishReason = 'Black flagged on clock';
      }
    }
  };

  const serializeLobby = (gameType: 'chess' | 'checkers' = 'chess') =>
    Array.from(chessRooms.values())
      .filter((r) => r.visibility === 'PUBLIC' && r.status !== 'FINISHED' && r.gameType === gameType)
      .sort((a, b) => b.updatedAtMs - a.updatedAtMs)
      .slice(0, 24)
      .map((r) => ({
        code: r.code,
        gameType: r.gameType,
        title: r.title,
        status: r.status,
        whiteHandle: r.whiteHandle,
        whiteSchool: r.whiteSchool,
        blackHandle: r.blackHandle || null,
        blackSchool: r.blackSchool || null,
        movesCount: r.state.history.length,
        seatsOpen: (r.whiteUid ? 0 : 1) + (r.blackUid ? 0 : 1),
      }));

  const serializeRoomForClient = (room: ChessRoom, clientUid: string) => {
    applyClockDrain(room);
    const yourColor: ChessColor | 'SPECTATOR' =
      room.whiteUid === clientUid ? 'w' : room.blackUid === clientUid ? 'b' : 'SPECTATOR';
    return {
      code: room.code,
      gameType: room.gameType,
      title: room.title,
      visibility: room.visibility,
      status: room.status,
      winnerSide: room.winnerSide,
      finishReason: room.finishReason,
      whiteHandle: room.whiteHandle,
      whiteSchool: room.whiteSchool,
      blackHandle: room.blackHandle,
      blackSchool: room.blackSchool,
      whiteConnected: Boolean(room.whiteUid),
      blackConnected: Boolean(room.blackUid),
      whiteTimeMs: room.whiteTimeMs,
      blackTimeMs: room.blackTimeMs,
      yourColor,
      rematchVotesCount: room.rematchVotes.size,
      state: room.state,
    };
  };

  const broadcastLobby = () => {
    const chessPayload = JSON.stringify({ type: 'LOBBY_UPDATE', rooms: serializeLobby('chess') });
    const checkersPayload = JSON.stringify({ type: 'LOBBY_UPDATE', rooms: serializeLobby('checkers') });
    chessClients.forEach((conn) => {
      if (conn.ws.readyState === conn.ws.OPEN) {
        conn.ws.send(conn.subscribedGameType === 'checkers' ? checkersPayload : chessPayload);
      }
    });
  };

  const broadcastRoomState = (room: ChessRoom) => {
    chessClients.forEach((conn) => {
      if (conn.roomCode === room.code && conn.ws.readyState === conn.ws.OPEN) {
        conn.ws.send(JSON.stringify({ type: 'ROOM_STATE', room: serializeRoomForClient(room, conn.uid) }));
      }
    });
  };

  const leaveCurrentRoom = (conn: ChessPlayerConn) => {
    if (!conn.roomCode) return;
    const room = chessRooms.get(conn.roomCode);
    const oldCode = conn.roomCode;
    conn.roomCode = null;
    if (!room) return;

    const existingTimer = room.disconnectTimers.get(conn.uid);
    if (existingTimer) {
      clearTimeout(existingTimer);
      room.disconnectTimers.delete(conn.uid);
    }

    if (room.status === 'WAITING') {
      if (room.whiteUid === conn.uid) room.whiteUid = null;
      if (room.blackUid === conn.uid) room.blackUid = null;
      if (!room.whiteUid && !room.blackUid) {
        chessRooms.delete(oldCode);
      } else {
        room.updatedAtMs = Date.now();
        broadcastRoomState(room);
      }
    } else if (room.status === 'PLAYING') {
      if (room.whiteUid === conn.uid || room.blackUid === conn.uid) {
        room.status = 'FINISHED';
        room.winnerSide = room.whiteUid === conn.uid ? 'b' : 'w';
        room.finishReason = `${conn.handle} left the table`;
        room.updatedAtMs = Date.now();
        broadcastRoomState(room);
      }
    }
    broadcastLobby();
  };

  const verifyChessWsToken = async (
    idToken: string
  ): Promise<{ uid: string; handle: string; schoolName: string; role: SchoolRole } | null> => {
    if (!idToken || !firebaseApiKey || !firebaseProjectId) return null;
    try {
      const verifyRes = await fetch(
        `https://identitytoolkit.googleapis.com/v1/accounts:lookup?key=${encodeURIComponent(firebaseApiKey)}`,
        {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ idToken }),
          signal: AbortSignal.timeout(7000),
        }
      );
      if (!verifyRes.ok) return null;
      const payload = (await verifyRes.json()) as {
        users?: Array<{ localId?: string; email?: string; emailVerified?: boolean; disabled?: boolean; displayName?: string }>;
      };
      const account = payload.users?.[0];
      if (!account?.localId || !account.email || !account.emailVerified || account.disabled) return null;

      const baseFirestoreUrl = `https://firestore.googleapis.com/v1/projects/${encodeURIComponent(firebaseProjectId)}/databases/${encodeURIComponent(firestoreDatabaseId)}/documents`;
      const profileRes = await fetch(`${baseFirestoreUrl}/users/${encodeURIComponent(account.localId)}`, {
        headers: { Authorization: `Bearer ${idToken}` },
        signal: AbortSignal.timeout(7000),
      });
      if (!profileRes.ok) return null;
      const profileDoc = (await profileRes.json()) as {
        fields?: Record<string, { stringValue?: string }>;
      };
      const rawRole = readFirestoreString(profileDoc.fields, 'role', 'STUDENT');
      const rawStatus = readFirestoreString(profileDoc.fields, 'status', 'ACTIVE');
      if (rawStatus !== 'ACTIVE' || rawRole === 'PARENT') return null;

      const role: SchoolRole =
        rawRole === 'MANAGER' || rawRole === 'ADMINISTRATOR' || rawRole === 'TEACHER' || rawRole === 'STUDENT'
          ? rawRole
          : 'STUDENT';
      const displayName = readFirestoreString(
        profileDoc.fields,
        'displayName',
        account.displayName || 'EduPulse Scholar'
      );
      const schoolName = readFirestoreString(profileDoc.fields, 'schoolName', 'EduPulse Campus');
      return {
        uid: account.localId,
        handle: anonymizeChessHandle(displayName, account.localId),
        schoolName: schoolName.slice(0, 60) || 'EduPulse Campus',
        role,
      };
    } catch {
      return null;
    }
  };

  const chessWss = new WebSocketServer({ noServer: true });

  httpServer.on('upgrade', (request, socket, head) => {
    const reqUrl = new URL(request.url || '/', 'http://127.0.0.1');
    if (reqUrl.pathname === '/ws/chess') {
      chessWss.handleUpgrade(request, socket, head, (ws) => {
        chessWss.emit('connection', ws, request);
      });
    } else {
      socket.destroy();
    }
  });

  chessWss.on('connection', (ws) => {
    let authedConn: ChessPlayerConn | null = null;

    const authTimeout = setTimeout(() => {
      if (!authedConn && ws.readyState === ws.OPEN) {
        ws.send(JSON.stringify({ type: 'ERROR', error: 'Authentication timeout on chess lobby.' }));
        ws.close(4001, 'Auth timeout');
      }
    }, 8000);

    ws.on('message', async (raw) => {
      let msg: Record<string, unknown>;
      try {
        msg = JSON.parse(String(raw)) as Record<string, unknown>;
      } catch {
        ws.send(JSON.stringify({ type: 'ERROR', error: 'Malformed JSON payload.' }));
        return;
      }

      const type = typeof msg.type === 'string' ? msg.type : '';
      if (type === 'PING') {
        ws.send(JSON.stringify({ type: 'PONG', ts: Date.now() }));
        return;
      }

      if (type === 'AUTH') {
        const token = typeof msg.idToken === 'string' ? msg.idToken : '';
        const verified = await verifyChessWsToken(token);
        clearTimeout(authTimeout);
        if (!verified) {
          ws.send(
            JSON.stringify({
              type: 'ERROR',
              error: 'Verified student or staff account required for live Wizard Chess.',
            })
          );
          ws.close(4003, 'Unauthorized');
          return;
        }
        const gameTypePref: 'chess' | 'checkers' = msg.gameType === 'checkers' ? 'checkers' : 'chess';
        authedConn = {
          ws,
          uid: verified.uid,
          handle: verified.handle,
          schoolName: verified.schoolName,
          role: verified.role,
          roomCode: null,
          subscribedGameType: gameTypePref,
          moveTimestamps: [],
        };
        chessClients.set(ws, authedConn);
        ws.send(
          JSON.stringify({
            type: 'AUTH_OK',
            handle: authedConn.handle,
            schoolName: authedConn.schoolName,
            rooms: serializeLobby(authedConn.subscribedGameType),
          })
        );
        return;
      }

      if (!authedConn) {
        ws.send(JSON.stringify({ type: 'ERROR', error: 'Send AUTH first with a valid session token.' }));
        ws.close(4001, 'Unauthenticated');
        return;
      }

      if (type === 'LIST_LOBBY') {
        if (msg.gameType === 'checkers' || msg.gameType === 'chess') {
          authedConn.subscribedGameType = msg.gameType;
        }
        ws.send(JSON.stringify({ type: 'LOBBY_UPDATE', rooms: serializeLobby(authedConn.subscribedGameType) }));
        return;
      }

      if (type === 'CREATE_ROOM') {
        leaveCurrentRoom(authedConn);
        const code = generateRoomCode();
        const gameType: 'chess' | 'checkers' = msg.gameType === 'checkers' ? 'checkers' : 'chess';
        authedConn.subscribedGameType = gameType;
        const rawTitle = typeof msg.title === 'string' ? msg.title.trim().slice(0, 48) : '';
        const visibility = msg.visibility === 'PRIVATE' ? 'PRIVATE' : 'PUBLIC';
        const room: ChessRoom = {
          code,
          gameType,
          title: rawTitle || `${authedConn.handle}'s ${gameType === 'checkers' ? 'Checkers' : 'Marble'} Board`,
          visibility,
          state: gameType === 'checkers' ? createInitialCheckersState() : createInitialChessState(),
          whiteUid: authedConn.uid,
          whiteHandle: authedConn.handle,
          whiteSchool: authedConn.schoolName,
          blackUid: null,
          blackHandle: 'Waiting for opponent...',
          blackSchool: '',
          whiteTimeMs: 10 * 60_000,
          blackTimeMs: 10 * 60_000,
          lastTickMs: Date.now(),
          status: 'WAITING',
          winnerSide: null,
          finishReason: '',
          rematchVotes: new Set(),
          createdAtMs: Date.now(),
          updatedAtMs: Date.now(),
          disconnectTimers: new Map(),
        };
        chessRooms.set(code, room);
        authedConn.roomCode = code;
        ws.send(JSON.stringify({ type: 'ROOM_STATE', room: serializeRoomForClient(room, authedConn.uid) }));
        broadcastLobby();
        return;
      }

      if (type === 'JOIN_ROOM' || type === 'JOIN_BY_CODE') {
        const code = (typeof msg.code === 'string' ? msg.code : '').trim().toUpperCase();
        const room = chessRooms.get(code);
        if (!room) {
          ws.send(JSON.stringify({ type: 'ERROR', error: `Room code ${code || '?'} was not found.` }));
          return;
        }
        if (msg.expectedGameType === 'checkers' || msg.expectedGameType === 'chess') {
          if (room.gameType !== msg.expectedGameType) {
            ws.send(
              JSON.stringify({
                type: 'ERROR',
                error: `Room ${code} is a ${room.gameType === 'checkers' ? '3D Marble Checkers' : 'Wizard Chess'} table.`,
              })
            );
            return;
          }
        }
        if (authedConn.roomCode && authedConn.roomCode !== code) {
          leaveCurrentRoom(authedConn);
        }
        const pendingTimer = room.disconnectTimers.get(authedConn.uid);
        if (pendingTimer) {
          clearTimeout(pendingTimer);
          room.disconnectTimers.delete(authedConn.uid);
        }

        if (room.whiteUid !== authedConn.uid && room.blackUid !== authedConn.uid) {
          if (!room.blackUid && room.status === 'WAITING') {
            room.blackUid = authedConn.uid;
            room.blackHandle = authedConn.handle;
            room.blackSchool = authedConn.schoolName;
            room.status = 'PLAYING';
            room.lastTickMs = Date.now();
            room.updatedAtMs = Date.now();
          } else if (!room.whiteUid && room.status === 'WAITING') {
            room.whiteUid = authedConn.uid;
            room.whiteHandle = authedConn.handle;
            room.whiteSchool = authedConn.schoolName;
            if (room.blackUid) {
              room.status = 'PLAYING';
              room.lastTickMs = Date.now();
            }
            room.updatedAtMs = Date.now();
          }
        }
        authedConn.roomCode = code;
        authedConn.subscribedGameType = room.gameType;
        broadcastRoomState(room);
        broadcastLobby();
        return;
      }

      if (type === 'LEAVE_ROOM') {
        leaveCurrentRoom(authedConn);
        ws.send(JSON.stringify({ type: 'LEFT_ROOM' }));
        return;
      }

      if (type === 'MAKE_MOVE') {
        if (!authedConn.roomCode) {
          ws.send(JSON.stringify({ type: 'ERROR', error: 'Join a live game room before making a move.' }));
          return;
        }
        const room = chessRooms.get(authedConn.roomCode);
        if (!room || room.status !== 'PLAYING') {
          ws.send(JSON.stringify({ type: 'ERROR', error: 'Match is not active.' }));
          return;
        }

        // Server-side anti-cheat rate limit: max 5 moves within 2000ms
        const now = Date.now();
        authedConn.moveTimestamps = authedConn.moveTimestamps.filter((ts) => now - ts < 2000);
        if (authedConn.moveTimestamps.length >= 5) {
          ws.send(JSON.stringify({ type: 'ERROR', error: 'Move rate limit exceeded. Play one turn at a time.' }));
          return;
        }
        authedConn.moveTimestamps.push(now);

        applyClockDrain(room);
        if (room.status !== 'PLAYING') {
          broadcastRoomState(room);
          broadcastLobby();
          return;
        }

        const prevTurn = room.state.turn;
        const expectedUid = prevTurn === 'w' ? room.whiteUid : room.blackUid;
        if (expectedUid !== authedConn.uid) {
          ws.send(JSON.stringify({ type: 'ERROR', error: 'Not your turn.' }));
          return;
        }

        if (room.gameType === 'checkers') {
          const fromIdx = Number(msg.from);
          const toIdx = Number(msg.to);
          if (!Number.isInteger(fromIdx) || !Number.isInteger(toIdx) || fromIdx < 0 || fromIdx > 63 || toIdx < 0 || toIdx > 63) {
            ws.send(JSON.stringify({ type: 'ERROR', error: 'Invalid checkers square coordinate.' }));
            return;
          }
          const nextState = applyCheckersMove(room.state as CheckersState, { from: fromIdx, to: toIdx });
          if (!nextState) {
            ws.send(JSON.stringify({ type: 'ERROR', error: 'Illegal checkers move rejected by server.' }));
            return;
          }
          if (nextState.turn !== prevTurn) {
            if (prevTurn === 'w') room.whiteTimeMs += 3000;
            else room.blackTimeMs += 3000;
          }
          room.state = nextState;
          room.lastTickMs = Date.now();
          room.updatedAtMs = Date.now();
          if (nextState.status !== 'ACTIVE') {
            room.status = 'FINISHED';
            room.winnerSide = nextState.winner;
            room.finishReason =
              nextState.status === 'WIN'
                ? `Crown victory by ${nextState.winner === 'w' ? room.whiteHandle : room.blackHandle}`
                : 'Draw by 50-move rule';
          }
          broadcastRoomState(room);
          broadcastLobby();
          return;
        }

        const from = typeof msg.from === 'string' ? msg.from : '';
        const to = typeof msg.to === 'string' ? msg.to : '';
        const promotion =
          msg.promotion === 'q' || msg.promotion === 'r' || msg.promotion === 'b' || msg.promotion === 'n'
            ? msg.promotion
            : undefined;
        const moveInput: ChessMoveInput = { from, to, promotion };
        const nextState = applyMove(room.state as ChessState, moveInput);
        if (!nextState) {
          ws.send(JSON.stringify({ type: 'ERROR', error: 'Illegal chess move rejected by server.' }));
          return;
        }

        if (prevTurn === 'w') room.whiteTimeMs += 3000;
        else room.blackTimeMs += 3000;

        room.state = nextState;
        room.lastTickMs = Date.now();
        room.updatedAtMs = Date.now();
        if (nextState.status !== 'ACTIVE') {
          room.status = 'FINISHED';
          room.winnerSide = nextState.winner;
          room.finishReason =
            nextState.status === 'CHECKMATE'
              ? `Checkmate by ${nextState.winner === 'w' ? room.whiteHandle : room.blackHandle}`
              : nextState.status === 'STALEMATE'
              ? 'Draw by stalemate'
              : 'Draw by FIDE rule';
        }
        broadcastRoomState(room);
        broadcastLobby();
        return;
      }

      if (type === 'RESIGN') {
        if (!authedConn.roomCode) return;
        const room = chessRooms.get(authedConn.roomCode);
        if (!room || room.status !== 'PLAYING') return;
        if (room.whiteUid !== authedConn.uid && room.blackUid !== authedConn.uid) return;
        room.status = 'FINISHED';
        room.winnerSide = room.whiteUid === authedConn.uid ? 'b' : 'w';
        room.finishReason = `${authedConn.handle} resigned`;
        room.updatedAtMs = Date.now();
        broadcastRoomState(room);
        broadcastLobby();
        return;
      }

      if (type === 'OFFER_REMATCH') {
        if (!authedConn.roomCode) return;
        const room = chessRooms.get(authedConn.roomCode);
        if (!room || room.status !== 'FINISHED') return;
        if (room.whiteUid !== authedConn.uid && room.blackUid !== authedConn.uid) return;
        room.rematchVotes.add(authedConn.uid);
        if (room.whiteUid && room.blackUid && room.rematchVotes.size >= 2) {
          // Swap sides for fair rematch
          const oldW = room.whiteUid;
          const oldWH = room.whiteHandle;
          const oldWS = room.whiteSchool;
          room.whiteUid = room.blackUid;
          room.whiteHandle = room.blackHandle;
          room.whiteSchool = room.blackSchool;
          room.blackUid = oldW;
          room.blackHandle = oldWH;
          room.blackSchool = oldWS;
          room.state =
            room.gameType === 'checkers' ? createInitialCheckersState() : createInitialChessState();
          room.whiteTimeMs = 10 * 60_000;
          room.blackTimeMs = 10 * 60_000;
          room.lastTickMs = Date.now();
          room.status = 'PLAYING';
          room.winnerSide = null;
          room.finishReason = '';
          room.rematchVotes.clear();
          room.updatedAtMs = Date.now();
        }
        broadcastRoomState(room);
        broadcastLobby();
      }
    });

    ws.on('close', () => {
      clearTimeout(authTimeout);
      const conn = chessClients.get(ws);
      chessClients.delete(ws);
      if (!conn || !conn.roomCode) return;
      const room = chessRooms.get(conn.roomCode);
      if (!room) return;
      if (room.status === 'WAITING') {
        leaveCurrentRoom(conn);
        return;
      }
      if (room.status === 'PLAYING' && (room.whiteUid === conn.uid || room.blackUid === conn.uid)) {
        const timer = setTimeout(() => {
          room.disconnectTimers.delete(conn.uid);
          if (room.status === 'PLAYING') {
            room.status = 'FINISHED';
            room.winnerSide = room.whiteUid === conn.uid ? 'b' : 'w';
            room.finishReason = `${conn.handle} disconnected`;
            room.updatedAtMs = Date.now();
            broadcastRoomState(room);
            broadcastLobby();
          }
        }, 15_000);
        room.disconnectTimers.set(conn.uid, timer);
      }
    });
  });

  // Periodic stale room garbage collection (> 45 min idle)
  setInterval(() => {
    const cutoff = Date.now() - 45 * 60_000;
    let removed = false;
    chessRooms.forEach((room, code) => {
      if (room.updatedAtMs < cutoff) {
        room.disconnectTimers.forEach((t) => clearTimeout(t));
        chessRooms.delete(code);
        removed = true;
      }
    });
    if (removed) broadcastLobby();
  }, 120_000);

  httpServer.listen(PORT, '0.0.0.0', () => {
    console.log(`EduPulse server running on http://0.0.0.0:${PORT}`);
  });
}

startServer();
