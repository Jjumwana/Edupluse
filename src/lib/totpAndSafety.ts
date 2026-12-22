import { callServerAI } from './firebase';
import { logModerationEvent } from './firestoreService';
import { UserProfile } from '../types/academic';
import { generateBrandedQrDataUrl } from './brandedQr';

const BASE32_ALPHABET = 'ABCDEFGHIJKLMNOPQRSTUVWXYZ234567';

export function generateBase32Secret(byteLength = 20): string {
  const bytes = new Uint8Array(byteLength);
  crypto.getRandomValues(bytes);
  let bits = 0;
  let value = 0;
  let output = '';
  for (let i = 0; i < bytes.length; i += 1) {
    value = (value << 8) | bytes[i];
    bits += 8;
    while (bits >= 5) {
      output += BASE32_ALPHABET[(value >>> (bits - 5)) & 31];
      bits -= 5;
    }
  }
  if (bits > 0) {
    output += BASE32_ALPHABET[(value << (5 - bits)) & 31];
  }
  return output;
}

function decodeBase32(secret: string): Uint8Array {
  const cleaned = secret.toUpperCase().replace(/[^A-Z2-7]/g, '');
  let bits = 0;
  let value = 0;
  const out: number[] = [];
  for (let i = 0; i < cleaned.length; i += 1) {
    const idx = BASE32_ALPHABET.indexOf(cleaned[i]);
    if (idx < 0) continue;
    value = (value << 5) | idx;
    bits += 5;
    if (bits >= 8) {
      out.push((value >>> (bits - 8)) & 255);
      bits -= 8;
    }
  }
  return new Uint8Array(out);
}

export function buildOtpAuthUri(params: {
  secret: string;
  accountEmail: string;
  issuer?: string;
}): string {
  const issuer = params.issuer || 'EduPulse Campus';
  const label = `${encodeURIComponent(issuer)}:${encodeURIComponent(params.accountEmail)}`;
  return `otpauth://totp/${label}?secret=${encodeURIComponent(
    params.secret.replace(/\s+/g, '')
  )}&issuer=${encodeURIComponent(issuer)}&algorithm=SHA1&digits=6&period=30`;
}

export async function generateQrDataUrl(uri: string): Promise<string> {
  return generateBrandedQrDataUrl(uri, {
    size: 360,
    marginModules: 2,
    centerLogo: true,
  });
}

async function computeTotpAtCounter(secretBytes: Uint8Array, counter: number): Promise<string> {
  const counterBytes = new Uint8Array(8);
  let c = Math.floor(counter);
  for (let i = 7; i >= 0; i -= 1) {
    counterBytes[i] = c & 0xff;
    c = Math.floor(c / 256);
  }
  const key = await crypto.subtle.importKey(
    'raw',
    secretBytes.buffer.slice(secretBytes.byteOffset, secretBytes.byteOffset + secretBytes.byteLength) as ArrayBuffer,
    { name: 'HMAC', hash: 'SHA-1' },
    false,
    ['sign']
  );
  const sig = new Uint8Array(await crypto.subtle.sign('HMAC', key, counterBytes));
  const offset = sig[sig.length - 1] & 0x0f;
  const code =
    (((sig[offset] & 0x7f) << 24) |
      ((sig[offset + 1] & 0xff) << 16) |
      ((sig[offset + 2] & 0xff) << 8) |
      (sig[offset + 3] & 0xff)) %
    1_000_000;
  return String(code).padStart(6, '0');
}

export async function verifyTotpCode(secret: string, candidateCode: string): Promise<boolean> {
  const cleanCode = candidateCode.replace(/\D/g, '');
  if (cleanCode.length !== 6) return false;
  const secretBytes = decodeBase32(secret);
  if (secretBytes.length < 10) return false;
  const currentStep = Math.floor(Date.now() / 1000 / 30);
  for (const offset of [-1, 0, 1]) {
    const expected = await computeTotpAtCounter(secretBytes, currentStep + offset);
    if (expected === cleanCode) return true;
  }
  return false;
}

export async function sha256Hex(input: string): Promise<string> {
  const encoded = new TextEncoder().encode(input);
  const hashBuf = await crypto.subtle.digest('SHA-256', encoded);
  return Array.from(new Uint8Array(hashBuf))
    .map((b) => b.toString(16).padStart(2, '0'))
    .join('');
}

export async function generateBackupCodes(count = 8): Promise<{
  plainCodes: string[];
  hashedCodes: string[];
}> {
  const alphabet = 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789';
  const plainCodes: string[] = [];
  const hashedCodes: string[] = [];
  for (let i = 0; i < count; i += 1) {
    const bytes = new Uint8Array(8);
    crypto.getRandomValues(bytes);
    let raw = '';
    for (let j = 0; j < 8; j += 1) {
      raw += alphabet[bytes[j] % alphabet.length];
    }
    const formatted = `${raw.slice(0, 4)}-${raw.slice(4)}`;
    plainCodes.push(formatted);
    hashedCodes.push(await sha256Hex(formatted.replace(/-/g, '').toUpperCase()));
  }
  return { plainCodes, hashedCodes };
}

export async function verifyAndConsumeBackupCode(
  codeInput: string,
  existingHashes: string[]
): Promise<{ matched: boolean; remainingHashes: string[] }> {
  const normalized = codeInput.replace(/[^A-Za-z0-9]/g, '').toUpperCase();
  if (normalized.length < 6) {
    return { matched: false, remainingHashes: existingHashes };
  }
  const candidateHash = await sha256Hex(normalized);
  const idx = existingHashes.indexOf(candidateHash);
  if (idx === -1) {
    return { matched: false, remainingHashes: existingHashes };
  }
  const remainingHashes = existingHashes.filter((_, i) => i !== idx);
  return { matched: true, remainingHashes };
}

// ---------- Automated Child-Safety & COPPA/GDPR Content Moderation ----------

export interface ChildSafetyResult {
  safe: boolean;
  severity: 'OK' | 'WARN' | 'BLOCKED';
  categories: string[];
  reason: string;
  redactedSuggestion?: string;
}

const EMAIL_REGEX = /\b[A-Z0-9._%+-]+@[A-Z0-9.-]+\.[A-Z]{2,}\b/gi;
const PHONE_REGEX = /\b(?:\+?\d{1,3}[\s.-]?)?(?:\(?\d{3}\)?[\s.-]?)\d{3}[\s.-]?\d{4}\b/g;
const ADDRESS_REGEX = /\b\d{2,5}\s+(?:[A-Za-z]+\s+){1,3}(?:street|st|avenue|ave|road|rd|boulevard|blvd|lane|ln|drive|dr)\b/i;
const OFF_PLATFORM_REGEX = /\b(?:snapchat\s*(?:me|at|:)|whatsapp\s*(?:me|number|:)|telegram\s*(?:me|@|:)|kik\s*me|discord\.gg\/)\b/i;
const SELF_HARM_REGEX = /\b(?:kill\s+myself|suicide|self[\s-]?harm|hurt\s+myself)\b/i;
const HARASSMENT_REGEX = /\b(?:you(?:'re| are)\s+(?:stupid|worthless|idiot)|kys|shoot\s+up|bomb\s+the\s+school|hate\s+you\s+all)\b/i;
const SUSPICIOUS_LINK_REGEX = /\b(?:bit\.ly|tinyurl\.com|grabify|iplogger)\b/i;

export function scanMessageForChildSafety(
  text: string,
  options?: { minorContext?: boolean }
): ChildSafetyResult {
  const clean = text.trim();
  if (!clean) {
    return { safe: true, severity: 'OK', categories: [], reason: '' };
  }
  const minorContext = options?.minorContext ?? true;
  const categories: string[] = [];

  if (SELF_HARM_REGEX.test(clean)) categories.push('SELF_HARM_RISK');
  if (HARASSMENT_REGEX.test(clean)) categories.push('HARASSMENT_OR_THREAT');
  if (SUSPICIOUS_LINK_REGEX.test(clean)) categories.push('SUSPICIOUS_SHORT_LINK');

  const hasEmail = EMAIL_REGEX.test(clean);
  EMAIL_REGEX.lastIndex = 0;
  const hasPhone = PHONE_REGEX.test(clean);
  PHONE_REGEX.lastIndex = 0;
  const hasAddress = ADDRESS_REGEX.test(clean);
  const hasOffPlatform = OFF_PLATFORM_REGEX.test(clean);

  if (minorContext && (hasEmail || hasPhone || hasAddress)) {
    categories.push('MINOR_PII_EXPOSURE');
  }
  if (minorContext && hasOffPlatform) {
    categories.push('UNSAFE_OFF_PLATFORM_CONTACT');
  }

  if (categories.includes('SELF_HARM_RISK')) {
    return {
      safe: false,
      severity: 'BLOCKED',
      categories,
      reason:
        'Potential student wellbeing concern detected. Message blocked — please open StudentWell or notify a school counselor immediately.',
    };
  }

  if (categories.includes('HARASSMENT_OR_THREAT')) {
    return {
      safe: false,
      severity: 'BLOCKED',
      categories,
      reason:
        'Message violates EduPulse anti-bullying and child-safety conduct policy.',
    };
  }

  if (categories.includes('MINOR_PII_EXPOSURE') || categories.includes('UNSAFE_OFF_PLATFORM_CONTACT')) {
    const redacted = clean
      .replace(EMAIL_REGEX, '[redacted-email]')
      .replace(PHONE_REGEX, '[redacted-phone]');
    return {
      safe: false,
      severity: 'BLOCKED',
      categories,
      reason:
        'COPPA/GDPR Minor Protection: remove personal emails, phone numbers, home addresses, or external chat handles before posting.',
      redactedSuggestion: redacted,
    };
  }

  if (categories.includes('SUSPICIOUS_SHORT_LINK')) {
    return {
      safe: true,
      severity: 'WARN',
      categories,
      reason:
        'Shortened tracking links are flagged for safety review. Prefer verified Google Drive or EduPulse links.',
    };
  }

  return { safe: true, severity: 'OK', categories: [], reason: '' };
}

export async function moderateOutgoingMessage(params: {
  user: UserProfile;
  text: string;
  channel: 'CLASS_CHAT' | 'ANNOUNCEMENT' | 'INNOVATION_CLUB' | 'PARENT_MESSAGE';
  minorContext?: boolean;
  allowAiCheck?: boolean;
}): Promise<ChildSafetyResult> {
  const local = scanMessageForChildSafety(params.text, {
    minorContext: params.minorContext ?? true,
  });

  if (!local.safe) {
    void logModerationEvent({
      actor: params.user,
      channel: params.channel,
      severity: 'BLOCKED',
      categories: local.categories,
      reason: local.reason,
      snippet: params.text,
    });
    return local;
  }

  if (params.allowAiCheck && typeof navigator !== 'undefined' && navigator.onLine && params.text.trim().length > 18) {
    try {
      const aiRes = await callServerAI<{
        safe?: boolean;
        severity?: 'OK' | 'WARN' | 'BLOCKED';
        categories?: string[];
        reason?: string;
        redactedSuggestion?: string;
      }>('/api/ai/safety-scan', {
        text: params.text.slice(0, 2000),
        channel: params.channel,
        isMinorContext: params.minorContext ?? true,
      });

      const sev = aiRes.severity === 'BLOCKED' || aiRes.severity === 'WARN' ? aiRes.severity : 'OK';
      if (sev === 'BLOCKED' || sev === 'WARN') {
        void logModerationEvent({
          actor: params.user,
          channel: params.channel,
          severity: sev,
          categories: Array.isArray(aiRes.categories) ? aiRes.categories : ['AI_SAFETY_REVIEW'],
          reason: aiRes.reason || 'Flagged by automated child-safety scan.',
          snippet: params.text,
        });
        return {
          safe: sev !== 'BLOCKED',
          severity: sev,
          categories: Array.isArray(aiRes.categories) ? aiRes.categories : [],
          reason: aiRes.reason || 'Flagged by child-safety scanner.',
          redactedSuggestion: aiRes.redactedSuggestion,
        };
      }
    } catch {
      // Offline or transient server unavailability: fall back to deterministic local safety result
    }
  }

  if (local.severity === 'WARN') {
    void logModerationEvent({
      actor: params.user,
      channel: params.channel,
      severity: 'WARN',
      categories: local.categories,
      reason: local.reason,
      snippet: params.text,
    });
  }

  return local;
}
