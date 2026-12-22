export interface InlineSegment {
  type: 'text' | 'bold' | 'highlight' | 'code' | 'italic';
  text: string;
}

export type FormattedBlock =
  | { type: 'heading'; level: 1 | 2 | 3; text: string; segments: InlineSegment[] }
  | { type: 'callout'; label?: string; text: string; segments: InlineSegment[]; tone: 'highlight' | 'tip' | 'note' }
  | { type: 'paragraph'; segments: InlineSegment[] }
  | { type: 'bullet-list'; items: InlineSegment[][] }
  | { type: 'numbered-list'; items: { num: string; segments: InlineSegment[] }[] }
  | { type: 'quote'; segments: InlineSegment[] }
  | { type: 'code'; language?: string; content: string }
  | { type: 'table'; headers: InlineSegment[][]; rows: InlineSegment[][][] }
  | { type: 'divider' };

/**
 * Strips any stray '#' and '*' markdown symbols cleanly while strictly preserving
 * normal punctuation ('"', "'", dashes, colons, math signs +, -, /, =, ^, %, currency, URLs).
 */
export function stripMarkdownHashesAndStars(input: string): string {
  if (!input) return '';
  let text = input.replace(/\r\n/g, '\n');

  // Remove leading ATX markdown headings (e.g. "### Title" -> "Title")
  text = text.replace(/^[ \t]*#{1,6}[ \t]+/gm, '');
  // Convert markdown bullet '*' at start of line into clean '-' bullet
  text = text.replace(/^[ \t]*\*+[ \t]+/gm, '- ');
  // Replace isolated multiplication asterisk between numbers/terms in prose with '×'
  text = text.replace(/(\w|\))\s*\*\s*(\w|\()/g, '$1 × $2');
  // Remove markdown emphasis asterisks (**bold**, *italic*) while preserving inner text
  text = text.replace(/\*\*\*([^*\n]+)\*\*\*/g, '$1');
  text = text.replace(/\*\*([^*\n]+)\*\*/g, '$1');
  text = text.replace(/\*([^*\n]+)\*/g, '$1');
  // Remove any remaining stray '*' or '#' markdown characters
  text = text.replace(/\*/g, '');
  text = text.replace(/(^|\s)#+(?=\s|$|[A-Za-z0-9"'(\[])/gm, '$1');
  text = text.replace(/#/g, '');
  // Normalize excessive blank lines without collapsing paragraph breathing room
  text = text.replace(/\n{4,}/g, '\n\n\n');
  return text.trim();
}

/**
 * Cleans an AI response string for direct plain-text or input-box display
 * (converting **bold** / ### headings cleanly, removing # and *, keeping ", ', spacing & ==highlights==).
 */
export function cleanAiPlainText(input: string, options?: { keepHighlightMarkers?: boolean }): string {
  if (!input) return '';
  let out = input.replace(/\r\n/g, '\n');
  out = out.replace(/^[ \t]*#{1,6}[ \t]+/gm, '');
  out = out.replace(/^[ \t]*\*+[ \t]+/gm, '- ');
  out = out.replace(/\*\*\*([^*\n]+)\*\*\*/g, '$1');
  out = out.replace(/\*\*([^*\n]+)\*\*/g, '$1');
  out = out.replace(/\*([^*\n]+)\*/g, '$1');
  out = out.replace(/(\w|\))\s*\*\s*(\w|\()/g, '$1 × $2');
  out = out.replace(/\*/g, '');
  out = out.replace(/#/g, '');
  if (!options?.keepHighlightMarkers) {
    out = out.replace(/==([^=\n]+)==/g, '$1');
  }
  out = out.replace(/[ \t]{2,}/g, ' ');
  out = out.replace(/\n{3,}/g, '\n\n');
  return out.trim();
}

function sanitizeInlinePiece(text: string): string {
  if (!text) return '';
  return text
    .replace(/(\w|\))\s*\*\s*(\w|\()/g, '$1 × $2')
    .replace(/\*/g, '')
    .replace(/#/g, '');
}

/**
 * Parses rich inline spans (`==highlight==`, `**bold**`, `__bold__`, `*italic*`, `_italic_`, `` `code` ``)
 * before stripping any remaining stray '#' or '*' symbols.
 */
export function parseInlineSegments(rawLine: string): InlineSegment[] {
  if (!rawLine) return [];
  const line = rawLine.replace(/^[ \t]*#{1,6}[ \t]+/, '');
  const segments: InlineSegment[] = [];
  // Match order: ==highlight== | **bold** | __bold__ | `code` | *italic*
  const tokenRe = /(==[^=\n]+==|\*\*[^*\n]+\*\*|__[^_\n]+__|`[^`\n]+`|\*[^*\n]+\*)/g;
  let lastIndex = 0;
  let match: RegExpExecArray | null;

  while ((match = tokenRe.exec(line)) !== null) {
    if (match.index > lastIndex) {
      const plain = sanitizeInlinePiece(line.slice(lastIndex, match.index));
      if (plain) segments.push({ type: 'text', text: plain });
    }
    const tok = match[0];
    if (tok.startsWith('==') && tok.endsWith('==')) {
      const inner = sanitizeInlinePiece(tok.slice(2, -2));
      if (inner) segments.push({ type: 'highlight', text: inner });
    } else if ((tok.startsWith('**') && tok.endsWith('**')) || (tok.startsWith('__') && tok.endsWith('__'))) {
      const inner = sanitizeInlinePiece(tok.slice(2, -2));
      if (inner) segments.push({ type: 'bold', text: inner });
    } else if (tok.startsWith('`') && tok.endsWith('`')) {
      const inner = sanitizeInlinePiece(tok.slice(1, -1));
      if (inner) segments.push({ type: 'code', text: inner });
    } else if (tok.startsWith('*') && tok.endsWith('*')) {
      const inner = sanitizeInlinePiece(tok.slice(1, -1));
      if (inner) segments.push({ type: 'italic', text: inner });
    }
    lastIndex = tokenRe.lastIndex;
  }

  if (lastIndex < line.length) {
    const tail = sanitizeInlinePiece(line.slice(lastIndex));
    if (tail) segments.push({ type: 'text', text: tail });
  }

  return segments;
}

function isCalloutPrefix(trimmed: string): { label: string; body: string; tone: 'highlight' | 'tip' | 'note' } | null {
  const cleanProbe = trimmed.replace(/\*\*/g, '').replace(/==/g, '').trim();
  const match = cleanProbe.match(
    /^(Key Takeaway|Key Point|Important|Highlight|Summary|Tip|Pro Tip|Exam Tip|Note|Action Step|Reminder|Watch Out|Formula|Takeaway)\s*:\s*(.+)$/i
  );
  if (!match) return null;
  const label = match[1];
  const colonIdx = trimmed.indexOf(':');
  const body = colonIdx >= 0 ? trimmed.slice(colonIdx + 1).trim() : match[2];
  const lower = label.toLowerCase();
  const tone: 'highlight' | 'tip' | 'note' =
    lower.includes('tip') || lower.includes('formula') || lower.includes('action')
      ? 'tip'
      : lower.includes('note') || lower.includes('watch') || lower.includes('reminder')
        ? 'note'
        : 'highlight';
  return { label, body, tone };
}

function isPlainSectionHeading(line: string, nextLine?: string): boolean {
  const trimmed = line.trim();
  if (!trimmed || trimmed.length > 76) return false;
  if (/^[-•*]\s+/.test(trimmed) || /^\d+[.)]\s+/.test(trimmed) || trimmed.startsWith('>') || trimmed.startsWith('|')) {
    return false;
  }
  const withoutStars = trimmed.replace(/\*\*/g, '').replace(/==/g, '').trim();
  // Pure bold heading line like "**Core Concepts**" or "**1. Overview**"
  if (/^\*\*[^*\n]{2,72}\*\*:?$/.test(trimmed)) return true;
  // Short title ending with ':' followed by content
  if (/^[A-Za-z0-9"'][^.!?\n]{2,64}:$/.test(withoutStars) && nextLine !== undefined) {
    return true;
  }
  return false;
}

/**
 * Parses an AI response (either new clean structured format OR legacy markdown)
 * into rich UI blocks with zero '#' or '*' markers.
 */
export function parseFormattedAiBlocks(rawInput: string): FormattedBlock[] {
  if (!rawInput || !rawInput.trim()) return [];
  const lines = rawInput.replace(/\r\n/g, '\n').split('\n');
  const blocks: FormattedBlock[] = [];
  let i = 0;

  while (i < lines.length) {
    const rawLine = lines[i];
    const trimmed = rawLine.trim();

    if (!trimmed) {
      i++;
      continue;
    }

    // Horizontal divider
    if (/^([-_])\1{2,}$/.test(trimmed)) {
      blocks.push({ type: 'divider' });
      i++;
      continue;
    }

    // Fenced code / math block
    if (trimmed.startsWith('```')) {
      const language = sanitizeInlinePiece(trimmed.slice(3).trim()) || undefined;
      const codeLines: string[] = [];
      i++;
      while (i < lines.length && !lines[i].trim().startsWith('```')) {
        codeLines.push(lines[i]);
        i++;
      }
      if (i < lines.length) i++;
      blocks.push({ type: 'code', language, content: codeLines.join('\n') });
      continue;
    }

    // ATX Markdown heading (#, ##, ### ...) — converted cleanly to rich heading without '#'
    const headingMatch = trimmed.match(/^(#{1,6})\s+(.+)$/);
    if (headingMatch) {
      const level = Math.min(3, headingMatch[1].length) as 1 | 2 | 3;
      const headingRaw = headingMatch[2].replace(/\*\*/g, '').trim();
      blocks.push({
        type: 'heading',
        level,
        text: sanitizeInlinePiece(headingRaw),
        segments: parseInlineSegments(headingRaw),
      });
      i++;
      continue;
    }

    // Markdown table
    if (
      trimmed.startsWith('|') &&
      i + 1 < lines.length &&
      /^\|?[\s:|-]+\|[\s:|-]*$/.test(lines[i + 1].trim())
    ) {
      const parseCells = (rowStr: string) =>
        rowStr
          .trim()
          .replace(/^\|/, '')
          .replace(/\|$/, '')
          .split('|')
          .map((c) => parseInlineSegments(c.trim()));

      const headers = parseCells(trimmed);
      i += 2;
      const rows: InlineSegment[][][] = [];
      while (i < lines.length && lines[i].trim().startsWith('|')) {
        rows.push(parseCells(lines[i]));
        i++;
      }
      blocks.push({ type: 'table', headers, rows });
      continue;
    }

    // Blockquote
    if (trimmed.startsWith('>')) {
      const quoteLines: string[] = [];
      while (i < lines.length && lines[i].trim().startsWith('>')) {
        quoteLines.push(lines[i].trim().replace(/^>\s?/, ''));
        i++;
      }
      blocks.push({
        type: 'quote',
        segments: parseInlineSegments(quoteLines.join(' ')),
      });
      continue;
    }

    // Highlighted callout line ("Key Takeaway:", "Tip:", "Important:", etc.)
    const callout = isCalloutPrefix(trimmed);
    if (callout) {
      blocks.push({
        type: 'callout',
        label: callout.label,
        text: sanitizeInlinePiece(callout.body),
        segments: parseInlineSegments(callout.body),
        tone: callout.tone,
      });
      i++;
      continue;
    }

    // Standalone clean heading line ("**Topic:**" or "Topic:")
    if (isPlainSectionHeading(trimmed, lines[i + 1])) {
      const cleanHeading = trimmed.replace(/\*\*/g, '').replace(/:$/, '').trim();
      blocks.push({
        type: 'heading',
        level: 2,
        text: sanitizeInlinePiece(cleanHeading),
        segments: parseInlineSegments(cleanHeading),
      });
      i++;
      continue;
    }

    // Unordered bullet list (- or * or •)
    if (/^[-*•]\s+/.test(trimmed)) {
      const items: InlineSegment[][] = [];
      while (i < lines.length && /^[-*•]\s+/.test(lines[i].trim())) {
        const itemText = lines[i].trim().replace(/^[-*•]\s+/, '');
        items.push(parseInlineSegments(itemText));
        i++;
      }
      blocks.push({ type: 'bullet-list', items });
      continue;
    }

    // Ordered numbered list (1. or 1))
    if (/^\d+[.)]\s+/.test(trimmed)) {
      const items: { num: string; segments: InlineSegment[] }[] = [];
      while (i < lines.length) {
        const m = lines[i].trim().match(/^(\d+)[.)]\s+(.+)$/);
        if (!m) break;
        items.push({ num: m[1], segments: parseInlineSegments(m[2]) });
        i++;
      }
      blocks.push({ type: 'numbered-list', items });
      continue;
    }

    // Paragraph (combine consecutive plain lines until blank line or structural token)
    const paraLines: string[] = [trimmed];
    i++;
    while (i < lines.length) {
      const next = lines[i].trim();
      if (
        !next ||
        /^#{1,6}\s+/.test(next) ||
        /^[-*•]\s+/.test(next) ||
        /^\d+[.)]\s+/.test(next) ||
        next.startsWith('>') ||
        next.startsWith('```') ||
        next.startsWith('|') ||
        /^([-_])\1{2,}$/.test(next) ||
        isCalloutPrefix(next) !== null ||
        isPlainSectionHeading(next, lines[i + 1])
      ) {
        break;
      }
      paraLines.push(next);
      i++;
    }

    const joined = paraLines.join(' ');
    // If entire paragraph is wrapped in ==...==, elevate it to a highlighted callout card
    if (joined.startsWith('==') && joined.endsWith('==') && joined.indexOf('==', 2) === joined.length - 2) {
      const inner = joined.slice(2, -2).trim();
      blocks.push({
        type: 'callout',
        tone: 'highlight',
        text: sanitizeInlinePiece(inner),
        segments: parseInlineSegments(inner),
      });
    } else {
      blocks.push({
        type: 'paragraph',
        segments: parseInlineSegments(joined),
      });
    }
  }

  return blocks;
}
