import { callServerAI } from './firebase';

export const SUPPORTED_LANGUAGES = [
  'English',
  'French',
  'Kinyarwanda',
  'Swahili',
  'Spanish',
  'Arabic',
  'Portuguese',
  'Mandarin Chinese',
  'German',
  'Hindi',
] as const;

export const GLOBAL_PARTNER_TIMEZONES = [
  { id: 'UTC', label: 'UTC (Universal Coordinated Time)' },
  { id: 'Africa/Kigali', label: 'Kigali (CAT · UTC+2)' },
  { id: 'Africa/Nairobi', label: 'Nairobi (EAT · UTC+3)' },
  { id: 'Africa/Lagos', label: 'Lagos / London Winter (WAT/GMT)' },
  { id: 'Europe/London', label: 'London (GMT / BST)' },
  { id: 'Europe/Paris', label: 'Paris / Berlin (CET / CEST)' },
  { id: 'America/New_York', label: 'New York / US East (ET)' },
  { id: 'America/Chicago', label: 'Chicago / US Central (CT)' },
  { id: 'America/Los_Angeles', label: 'Los Angeles / US Pacific (PT)' },
  { id: 'Asia/Dubai', label: 'Dubai (GST · UTC+4)' },
  { id: 'Asia/Kolkata', label: 'Mumbai / Delhi (IST · UTC+5:30)' },
  { id: 'Asia/Tokyo', label: 'Tokyo / Seoul (JST / KST)' },
] as const;

const translationMemoryCache = new Map<
  string,
  { translatedText: string; detectedLanguage: string }
>();

export function detectLocalTimezone(): string {
  try {
    return Intl.DateTimeFormat().resolvedOptions().timeZone || 'UTC';
  } catch {
    return 'UTC';
  }
}

export async function translateTextWithCache(
  text: string,
  targetLanguage: string
): Promise<{ translatedText: string; detectedLanguage: string }> {
  const clean = text.trim();
  if (!clean) return { translatedText: '', detectedLanguage: 'Auto' };
  const key = `${targetLanguage}::${clean}`;
  const memHit = translationMemoryCache.get(key);
  if (memHit) return memHit;

  const res = await callServerAI<{
    translatedText?: string;
    detectedLanguage?: string;
  }>('/api/ai/translate-message', {
    text: clean.slice(0, 2200),
    targetLanguage,
  });

  const out = {
    translatedText: String(res.translatedText || clean).trim(),
    detectedLanguage: String(res.detectedLanguage || 'Auto').trim(),
  };
  if (translationMemoryCache.size > 300) translationMemoryCache.clear();
  translationMemoryCache.set(key, out);
  return out;
}

export function formatDualTimezone(
  dateStr: string,
  timeStr: string | undefined,
  hostTimezone: string | undefined,
  localTimezone: string
): {
  localLabel: string;
  hostLabel: string | null;
} {
  const hostTz = hostTimezone || localTimezone;
  const cleanTime = (timeStr || '09:00').trim().slice(0, 5);
  const timeMatch = cleanTime.match(/^(\d{1,2}):(\d{2})$/);
  const hh = timeMatch ? String(Math.min(23, Number(timeMatch[1]))).padStart(2, '0') : '09';
  const mm = timeMatch ? String(Math.min(59, Number(timeMatch[2]))).padStart(2, '0') : '00';

  // Approximate date-time instant cleanly around dateStr + HH:mm
  const isoCandidate = `${dateStr}T${hh}:${mm}:00`;
  const parsed = new Date(isoCandidate);
  if (Number.isNaN(parsed.getTime())) {
    return {
      localLabel: `${dateStr} ${cleanTime}`,
      hostLabel: hostTz !== localTimezone ? `${cleanTime} (${hostTz})` : null,
    };
  }

  try {
    const localFmt = new Intl.DateTimeFormat(undefined, {
      timeZone: localTimezone,
      hour: '2-digit',
      minute: '2-digit',
      timeZoneName: 'short',
    }).format(parsed);

    if (hostTz === localTimezone) {
      return { localLabel: localFmt, hostLabel: null };
    }

    const hostFmt = new Intl.DateTimeFormat(undefined, {
      timeZone: hostTz,
      hour: '2-digit',
      minute: '2-digit',
      timeZoneName: 'short',
    }).format(parsed);

    return {
      localLabel: localFmt,
      hostLabel: hostFmt,
    };
  } catch {
    return {
      localLabel: `${cleanTime} (${localTimezone})`,
      hostLabel: hostTz !== localTimezone ? `${cleanTime} (${hostTz})` : null,
    };
  }
}
