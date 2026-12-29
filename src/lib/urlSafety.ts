const SAFE_URL_PROTOCOLS = new Set(['https:', 'http:', 'mailto:', 'tel:']);
const SAFE_CSS_IMAGE_DATA_URL = /^data:image\/(?:png|jpeg|jpg|gif|webp|bmp);base64,[a-z0-9+/=]+$/i;

/**
 * Strips invisible control characters and whitespace before scheme inspection
 * so obfuscated protocols like "java\tscript:" cannot bypass validation.
 */
function normalizeForSchemeCheck(raw: string): string {
  // eslint-disable-next-line no-control-regex
  return raw.replace(/[\u0000-\u0020\u007f]+/g, '').toLowerCase();
}

export function isSafeExternalUrl(rawUrl: string | null | undefined, options?: { allowRelative?: boolean }): boolean {
  if (!rawUrl || typeof rawUrl !== 'string') return false;
  const trimmed = rawUrl.trim();
  if (!trimmed) return false;
  const compact = normalizeForSchemeCheck(trimmed);
  if (
    compact.startsWith('javascript:') ||
    compact.startsWith('vbscript:') ||
    compact.startsWith('data:') ||
    compact.startsWith('blob:') ||
    compact.startsWith('file:')
  ) {
    return false;
  }
  if (options?.allowRelative && (trimmed.startsWith('/') || trimmed.startsWith('#'))) {
    // Reject protocol-relative URLs (//evil.example) unless explicitly HTTPS
    return !trimmed.startsWith('//');
  }
  try {
    const parsed = new URL(trimmed);
    return SAFE_URL_PROTOCOLS.has(parsed.protocol.toLowerCase());
  } catch {
    return false;
  }
}

export function toSafeExternalUrl(rawUrl: string | null | undefined, options?: { allowRelative?: boolean }): string {
  if (!isSafeExternalUrl(rawUrl, options)) return '';
  return (rawUrl || '').trim();
}

export function isSafeRasterDataImageUrl(rawUrl: string | null | undefined): boolean {
  if (!rawUrl || typeof rawUrl !== 'string') return false;
  const compact = rawUrl.trim().replace(/\s+/g, '');
  return SAFE_CSS_IMAGE_DATA_URL.test(compact);
}

export function isSafeSrcUrl(rawUrl: string | null | undefined): boolean {
  if (!rawUrl || typeof rawUrl !== 'string') return false;
  const trimmed = rawUrl.trim();
  if (!trimmed) return false;
  if (trimmed.startsWith('/') && !trimmed.startsWith('//')) return true;
  if (isSafeRasterDataImageUrl(trimmed)) return true;
  try {
    const parsed = new URL(trimmed);
    return parsed.protocol === 'https:' || parsed.protocol === 'http:';
  } catch {
    return false;
  }
}

export function sanitizeCssUrlValue(rawValue: string | null | undefined): string {
  if (!rawValue || typeof rawValue !== 'string') return '';
  const trimmed = rawValue.trim();
  if (/javascript:|vbscript:|expression\s*\(|@import/i.test(trimmed)) return '';
  const urlMatch = trimmed.match(/^url\(\s*(['"]?)([^'")]+)\1\s*\)$/i);
  if (!urlMatch) return trimmed;
  const candidate = urlMatch[2].trim();
  if (isSafeSrcUrl(candidate)) {
    return `url("${candidate.replace(/"/g, '%22')}")`;
  }
  return '';
}

export function isSafeHexColor(value: string | null | undefined): boolean {
  if (!value || typeof value !== 'string') return false;
  return /^#(?:[0-9a-f]{3}|[0-9a-f]{6})$/i.test(value.trim());
}
