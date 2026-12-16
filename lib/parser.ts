export interface DecisionImage {
  /** Raw image destination as authored (https URL, workspace/thread-storage/host path). */
  src: string;
  /** Accessible alt text (also used as label fallback for image-only options). */
  alt: string;
  /** Optional Markdown title attribute. */
  title: string | null;
}

export interface DecisionTag {
  label: string;
  tone: "neutral" | "attention";
}

export interface DecisionOption {
  /** Stable id within this decision. */
  id: string;
  /** Optional explicit short code (e.g. "A1", "B2") shown as a compact badge. */
  code: string | null;
  /** Primary option label (supports inline markdown). */
  label: string;
  /** Optional secondary description (supports inline markdown). */
  description: string | null;
  /** Whether the agent marked this option as recommended. */
  recommended: boolean;
  /** Optional visual preview attached to this option (`![alt](src)`). */
  image: DecisionImage | null;
  /** Structured positive trade-off points (`  + ...`). */
  pros: string[];
  /** Structured negative trade-off points (`  - ...` / `  − ...`). */
  cons: string[];
}

export type DecisionMode = "single" | "multi" | "text";

export interface DecisionItem {
  /** Stable id within this fenced block (e.g. "d-0"). */
  id: string;
  /** Optional short badge extracted from heading (e.g. "A" from "## A · Domains"). */
  badge: string | null;
  /** Heading text with leading badge and trailing tags removed, or empty string if untitled. */
  title: string;
  /** Heading text without trailing tags, preserved when formatting replies. */
  rawTitle: string;
  /** Optional decision-level header tags extracted from trailing `[Tag]` on headings. */
  tags: DecisionTag[];
  /** Optional Markdown context/description shown above the options. */
  body: string | null;
  /** Selection behavior: single choice, multi-select checkboxes, or freeform text. */
  mode: DecisionMode;
  /** Optional custom placeholder for the note / freeform text field. */
  placeholder: string | null;
  /** Preset options (empty for text-only decisions). */
  options: DecisionOption[];
}

const MAX_INPUT_CHARS = 65_536;
const MAX_DECISIONS = 50;
const MAX_OPTIONS = 50;
const MAX_HEADING_TAGS = 3;
const MAX_TAG_LENGTH = 24;
const MAX_TRADEOFFS = 8;

const HEADING_RE = /^#{1,3}\s+(.+?)\s*$/;
const RADIO_OPTION_RE = /^\s*[-*+]\s+\(\s*([*xX])?\s*\)\s+(.+)$/;
const CHECK_OPTION_RE = /^\s*[-*+]\s+\[\s*([*xX])?\s*\]\s+(.+)$/;
// Restrict plain fallback bullets to 0-1 leading spaces so indented `  + pro` / `  - con` remain continuations.
const PLAIN_BULLET_RE = /^ ?[-*+]\s+(.+)$/;
const INPUT_MARKER_RE = /^\s*(?:_{3,}|input:)\s*(.*)$/i;
const CONTINUATION_RE = /^(?: {2,}|\t)(.+)$/;
const RECOMMENDED_SUFFIX_RE = /\s*\((?:recommended|empfohlen)\)\s*$/i;
const TITLE_BADGE_RE = /^([A-Za-z]\d?|\d{1,2})\s*(?:·|•|—|:|\)|\.|-)\s+(.+)$/;
const TRAILING_TAG_RE = /\s+\[([^\[\]()]{1,24})\]\s*$/;
const ATTENTION_TAG_RE =
  /^(?:urgent|dringend|blocking|blockierend|breaking|destructive|irreversible|high[- ]impact|critical|kritisch|due\b|bis\b|deadline\b)/i;

// Markdown image: `![alt](<dest> "title")` or `![alt](dest "title")`
const IMAGE_RE =
  /!\[([^\]]*)\]\((?:<([^>\n]+)>|([^\s)\n]+))(?:\s+(?:"([^"\n]*)"|'([^'\n]*)'))?\)/;

function makeTag(label: string): DecisionTag {
  const clean = label.trim().slice(0, MAX_TAG_LENGTH);
  return {
    label: clean,
    tone: ATTENTION_TAG_RE.test(clean) ? "attention" : "neutral",
  };
}

/** Extract trailing `[Tag]` pills from a heading (up to 3), guarding against Markdown links. */
function extractHeadingTags(text: string): { clean: string; tags: DecisionTag[] } {
  let remaining = text.trim();
  const collected: DecisionTag[] = [];

  while (collected.length < MAX_HEADING_TAGS) {
    const match = remaining.match(TRAILING_TAG_RE);
    if (!match) break;
    const tagText = match[1]!.trim();
    if (!tagText) break;
    collected.unshift(makeTag(tagText));
    remaining = remaining.slice(0, match.index!).trimEnd();
  }

  return { clean: remaining, tags: collected };
}

/** Split a heading into optional badge ("A", "1"), clean title, and trailing tags. */
function parseHeading(rawHeading: string): {
  badge: string | null;
  title: string;
  rawTitle: string;
  tags: DecisionTag[];
} {
  const stripped = rawHeading.trim().replace(/^(\*\*|__)(.+)\1$/, "$2").trim();
  const { clean: rawTitle, tags } = extractHeadingTags(stripped);
  const match = rawTitle.match(TITLE_BADGE_RE);
  if (match) {
    return {
      badge: match[1]!.toUpperCase(),
      title: match[2]!.trim(),
      rawTitle,
      tags,
    };
  }
  return { badge: null, title: rawTitle, rawTitle, tags };
}

/** Try to parse a standalone Markdown image line (`![alt](src)`). */
function parseStandaloneImageLine(line: string): DecisionImage | null {
  const trimmed = line.trim();
  const match = trimmed.match(IMAGE_RE);
  if (!match || match[0] !== trimmed) return null;
  const src = (match[2] ?? match[3] ?? "").trim();
  if (!src) return null;
  return {
    src,
    alt: (match[1] ?? "").trim(),
    title: (match[4] ?? match[5] ?? "").trim() || null,
  };
}

/** Extract an inline Markdown image from an option's text, returning the image + remaining text. */
function extractInlineImage(text: string): { image: DecisionImage | null; text: string } {
  const match = text.match(IMAGE_RE);
  if (!match) return { image: null, text };
  const src = (match[2] ?? match[3] ?? "").trim();
  if (!src) return { image: null, text };
  const before = text.slice(0, match.index!).trimEnd();
  const after = text.slice(match.index! + match[0].length).trimStart();
  const remaining = [before, after].filter(Boolean).join(" ").trim();
  return {
    image: {
      src,
      alt: (match[1] ?? "").trim(),
      title: (match[4] ?? match[5] ?? "").trim() || null,
    },
    text: remaining,
  };
}

/**
 * Find the first ` — ` or ` -- ` separator outside Markdown link brackets/parens,
 * so URLs or link labels containing dashes never split accidentally.
 */
function findDescriptionSplit(text: string): { index: number; length: number } | null {
  let bracketDepth = 0;
  let parenDepth = 0;
  let inCode = false;

  for (let i = 0; i < text.length; i++) {
    const ch = text[i]!;
    if (ch === "`") {
      inCode = !inCode;
      continue;
    }
    if (inCode) continue;
    if (ch === "[") {
      bracketDepth++;
      continue;
    }
    if (ch === "]" && bracketDepth > 0) {
      bracketDepth--;
      continue;
    }
    if (ch === "(") {
      parenDepth++;
      continue;
    }
    if (ch === ")" && parenDepth > 0) {
      parenDepth--;
      continue;
    }
    if (bracketDepth > 0 || parenDepth > 0) continue;

    if (ch === " " || ch === "\t") {
      const rest = text.slice(i);
      const emDash = rest.match(/^\s+—\s+/);
      if (emDash) return { index: i, length: emDash[0].length };
      const doubleHyphen = rest.match(/^\s+--\s+/);
      if (doubleHyphen) return { index: i, length: doubleHyphen[0].length };
    }
  }
  return null;
}

/** Check whether any continuation line across sibling options introduces explicit trade-offs (`+ ` or `− `). */
function hasExplicitTradeoffs(options: readonly RawOption[]): boolean {
  for (const opt of options) {
    for (const line of opt.extraLines) {
      const trimmed = line.trim();
      if (/^(?:\+|−)\s+\S/.test(trimmed)) return true;
    }
  }
  return false;
}

/** Parse one option's text + continuation lines into a structured `DecisionOption`. */
function parseOptionText(
  rawText: string,
  extraLines: string[],
  markerRecommended: boolean,
  index: number,
  treatDashAsCon: boolean,
): DecisionOption {
  const inlineImg = extractInlineImage(rawText.trim());
  let text = inlineImg.text;
  let image: DecisionImage | null = inlineImg.image;
  let recommended = markerRecommended;
  let code: string | null = null;

  // Leading star in plain bullets: `- * Option`
  if (!recommended && /^\*\s+/.test(text)) {
    recommended = true;
    text = text.replace(/^\*\s+/, "").trim();
  }

  // Optional short code: `[A1] Label`, `**A1** Label`, `A1: Label`, `A1 · Label`
  const bracketCode = text.match(/^\[([A-Za-z0-9_-]{1,8})\](\*?)\s+(.+)$/);
  if (bracketCode && !text.startsWith(`[${bracketCode[1]}](`)) {
    code = bracketCode[1]!;
    if (bracketCode[2] === "*") recommended = true;
    text = bracketCode[3]!.trim();
  } else {
    const boldCode = text.match(/^\*\*([A-Za-z]\d{1,2}|\d{1,2})\*\*\s*(?:[:·•-]\s*)?(.+)$/);
    if (boldCode) {
      code = boldCode[1]!;
      text = boldCode[2]!.trim();
    } else {
      const colonCode = text.match(/^([A-Za-z]\d{1,2}|\d{1,2})\s*(?::|·|•)\s+(.+)$/);
      if (colonCode) {
        code = colonCode[1]!;
        text = colonCode[2]!.trim();
      }
    }
  }

  let label = text;
  let inlineDescription: string | null = null;
  const split = findDescriptionSplit(text);
  if (split) {
    label = text.slice(0, split.index).trim();
    const desc = text.slice(split.index + split.length).trim();
    if (desc.length > 0) inlineDescription = desc;
  }

  // Strip surrounding **bold** on the whole label since option titles are already styled.
  label = label.replace(/^\*\*([^*]+)\*\*$/, "$1").trim();

  if (RECOMMENDED_SUFFIX_RE.test(label)) {
    recommended = true;
    label = label.replace(RECOMMENDED_SUFFIX_RE, "").trim();
  }

  const descParts: string[] = [];
  if (inlineDescription) descParts.push(inlineDescription);
  const pros: string[] = [];
  const cons: string[] = [];

  for (const line of extraLines) {
    const trimmed = line.trim();
    if (!trimmed) continue;

    // Extract image on its own continuation line.
    const lineImg = parseStandaloneImageLine(trimmed);
    if (lineImg) {
      if (!image) image = lineImg;
      continue;
    }

    // Structured trade-off lines: `+ pro` and `− con` (or `- con` when sibling-disambiguated).
    const proMatch = trimmed.match(/^\+\s+(.+)$/);
    if (proMatch) {
      if (pros.length < MAX_TRADEOFFS) pros.push(proMatch[1]!.trim());
      continue;
    }

    const unicodeConMatch = trimmed.match(/^−\s+(.+)$/);
    if (unicodeConMatch) {
      if (cons.length < MAX_TRADEOFFS) cons.push(unicodeConMatch[1]!.trim());
      continue;
    }

    if (treatDashAsCon) {
      const dashConMatch = trimmed.match(/^-\s+(.+)$/);
      if (dashConMatch) {
        if (cons.length < MAX_TRADEOFFS) cons.push(dashConMatch[1]!.trim());
        continue;
      }
    }

    descParts.push(trimmed);
  }

  const description = descParts.length > 0 ? descParts.join("\n") : null;
  const fallbackLabel = image?.alt || code || `Option ${index + 1}`;

  return {
    id: `opt-${index}`,
    code,
    label: label || fallbackLabel,
    description,
    recommended,
    image,
    pros,
    cons,
  };
}

interface RawOption {
  kind: "single" | "multi";
  recommended: boolean;
  text: string;
  extraLines: string[];
}

function parseMarkdownSection(
  headingLine: string | null,
  lines: string[],
  decisionIndex: number,
): DecisionItem | null {
  const heading = headingLine
    ? parseHeading(headingLine)
    : { badge: null, title: "", rawTitle: "", tags: [] };

  const bodyLines: string[] = [];
  const rawOptions: RawOption[] = [];
  let placeholder: string | null = null;
  let sawInputMarker = false;
  let currentOption: RawOption | null = null;
  let sawBlankAfterOption = false;

  for (let i = 0; i < lines.length; i++) {
    const line = lines[i]!;

    const radio = line.match(RADIO_OPTION_RE);
    if (radio) {
      if (rawOptions.length < MAX_OPTIONS) {
        currentOption = {
          kind: "single",
          recommended: Boolean(radio[1]),
          text: radio[2]!,
          extraLines: [],
        };
        rawOptions.push(currentOption);
        sawBlankAfterOption = false;
      }
      continue;
    }

    const check = line.match(CHECK_OPTION_RE);
    if (check) {
      if (rawOptions.length < MAX_OPTIONS) {
        currentOption = {
          kind: "multi",
          recommended: Boolean(check[1]),
          text: check[2]!,
          extraLines: [],
        };
        rawOptions.push(currentOption);
        sawBlankAfterOption = false;
      }
      continue;
    }

    const inputMarker = line.match(INPUT_MARKER_RE);
    if (inputMarker) {
      currentOption = null;
      sawBlankAfterOption = false;
      sawInputMarker = true;
      const hint = inputMarker[1]!.trim();
      if (hint) placeholder = hint;
      continue;
    }

    if (currentOption) {
      const cont = line.match(CONTINUATION_RE);
      if (cont) {
        currentOption.extraLines.push(cont[1]!);
        sawBlankAfterOption = false;
        continue;
      }
      // Forgiving small-model tolerance: an unindented standalone `![alt](src)` immediately
      // beneath an option (with no blank line between) attaches to that option.
      if (!sawBlankAfterOption && parseStandaloneImageLine(line)) {
        currentOption.extraLines.push(line.trim());
        continue;
      }
      if (line.trim() === "") {
        // Keep currentOption alive across a blank line if the next non-blank line is indented.
        let nextIdx = i + 1;
        while (nextIdx < lines.length && lines[nextIdx]!.trim() === "") nextIdx++;
        if (nextIdx < lines.length && CONTINUATION_RE.test(lines[nextIdx]!)) {
          sawBlankAfterOption = true;
          continue;
        }
        currentOption = null;
        sawBlankAfterOption = false;
        continue;
      }
      currentOption = null;
      sawBlankAfterOption = false;
    }

    bodyLines.push(line);
  }

  // Fallback: if no explicit `( )`/`[ ]` markers and no `___`/`input:` marker were used,
  // treat a trailing block of plain `- ` bullets (at least 2) as single-select options.
  if (rawOptions.length === 0 && !sawInputMarker) {
    let end = bodyLines.length;
    while (end > 0 && bodyLines[end - 1]!.trim() === "") end--;

    let start = end;
    while (start > 0) {
      const candidate = bodyLines[start - 1]!;
      if (
        PLAIN_BULLET_RE.test(candidate) ||
        CONTINUATION_RE.test(candidate) ||
        parseStandaloneImageLine(candidate) !== null
      ) {
        start--;
      } else {
        break;
      }
    }

    const slice = bodyLines.slice(start, end);
    const bulletCount = slice.filter((l) => PLAIN_BULLET_RE.test(l)).length;
    const separated = start === 0 || bodyLines[start - 1]!.trim() === "";
    if (bulletCount >= 2 && separated) {
      let opt: RawOption | null = null;
      for (const l of slice) {
        const m = l.match(PLAIN_BULLET_RE);
        if (m) {
          if (rawOptions.length < MAX_OPTIONS) {
            opt = { kind: "single", recommended: false, text: m[1]!, extraLines: [] };
            rawOptions.push(opt);
          }
        } else if (opt) {
          const cont = l.match(CONTINUATION_RE);
          if (cont) opt.extraLines.push(cont[1]!);
          else if (parseStandaloneImageLine(l)) opt.extraLines.push(l.trim());
        }
      }
      bodyLines.splice(start, bodyLines.length - start);
    }
  }

  const body = bodyLines.join("\n").trim() || null;
  const treatDashAsCon = hasExplicitTradeoffs(rawOptions);
  const options = rawOptions.map((o, idx) =>
    parseOptionText(o.text, o.extraLines, o.recommended, idx, treatDashAsCon),
  );

  if (options.length === 0 && !heading.rawTitle && !body && !sawInputMarker) {
    return null;
  }

  const mode: DecisionMode =
    options.length === 0
      ? "text"
      : rawOptions.some((o) => o.kind === "multi")
        ? "multi"
        : "single";

  return {
    id: `d-${decisionIndex}`,
    badge: heading.badge,
    title: heading.title,
    rawTitle: heading.rawTitle,
    tags: heading.tags,
    body,
    mode,
    placeholder,
    options,
  };
}

function asNonEmptyString(value: unknown): string | null {
  if (typeof value !== "string") return null;
  const trimmed = value.trim();
  return trimmed.length > 0 ? trimmed : null;
}

function asStringList(value: unknown, max: number): string[] {
  if (!Array.isArray(value)) return [];
  const out: string[] = [];
  for (const item of value) {
    if (out.length >= max) break;
    const s = asNonEmptyString(item);
    if (s) out.push(s);
  }
  return out;
}

function parseJsonImage(value: unknown): DecisionImage | null {
  if (typeof value === "string") {
    const src = value.trim();
    return src ? { src, alt: "", title: null } : null;
  }
  if (value && typeof value === "object" && !Array.isArray(value)) {
    const obj = value as Record<string, unknown>;
    const src = asNonEmptyString(obj.src) ?? asNonEmptyString(obj.url);
    if (!src) return null;
    return {
      src,
      alt: asNonEmptyString(obj.alt) ?? "",
      title: asNonEmptyString(obj.title),
    };
  }
  return null;
}

function parseJsonDecision(raw: unknown, index: number): DecisionItem | null {
  if (!raw || typeof raw !== "object" || Array.isArray(raw)) return null;
  const record = raw as Record<string, unknown>;
  const titleText =
    asNonEmptyString(record.title) ??
    asNonEmptyString(record.question) ??
    asNonEmptyString(record.label) ??
    "";
  const heading = titleText
    ? parseHeading(titleText)
    : { badge: null, title: "", rawTitle: "", tags: [] };
  const explicitBadge = asNonEmptyString(record.badge) ?? asNonEmptyString(record.id);
  const badge =
    heading.badge ?? (explicitBadge && explicitBadge.length <= 6 ? explicitBadge : null);
  const rawTitle =
    heading.rawTitle ||
    (badge && heading.title ? `${badge} · ${heading.title}` : heading.title);
  const explicitTags = asStringList(record.tags, MAX_HEADING_TAGS).map(makeTag);
  const tags = explicitTags.length > 0 ? explicitTags : heading.tags;

  const body =
    asNonEmptyString(record.description) ??
    asNonEmptyString(record.body) ??
    asNonEmptyString(record.context) ??
    null;
  const placeholder = asNonEmptyString(record.placeholder);

  const options: DecisionOption[] = [];
  if (Array.isArray(record.options)) {
    for (const entry of record.options) {
      if (options.length >= MAX_OPTIONS) break;
      if (typeof entry === "string" && entry.trim()) {
        options.push(parseOptionText(entry, [], false, options.length, false));
      } else if (entry && typeof entry === "object" && !Array.isArray(entry)) {
        const opt = entry as Record<string, unknown>;
        const image = parseJsonImage(opt.image);
        const label =
          asNonEmptyString(opt.label) ??
          asNonEmptyString(opt.title) ??
          (image?.alt ? image.alt : null);
        if (!label) continue;
        const code = asNonEmptyString(opt.code) ?? asNonEmptyString(opt.id);
        const description =
          asNonEmptyString(opt.description) ?? asNonEmptyString(opt.detail) ?? null;
        options.push({
          id: `opt-${options.length}`,
          code: code && code.length <= 12 ? code : null,
          label,
          description,
          recommended: opt.recommended === true,
          image,
          pros: asStringList(opt.pros, MAX_TRADEOFFS),
          cons: asStringList(opt.cons, MAX_TRADEOFFS),
        });
      }
    }
  }

  if (options.length === 0 && !rawTitle && !body && !placeholder) return null;

  const mode: DecisionMode =
    options.length === 0 || record.mode === "text"
      ? "text"
      : record.multi === true || record.mode === "multi"
        ? "multi"
        : "single";

  return {
    id: `d-${index}`,
    badge,
    title: heading.title,
    rawTitle,
    tags,
    body,
    mode,
    placeholder,
    options,
  };
}

function tryParseJson(source: string): DecisionItem[] | null {
  try {
    const parsed: unknown = JSON.parse(source);
    let list: unknown[];
    if (Array.isArray(parsed)) {
      list = parsed;
    } else if (parsed && typeof parsed === "object") {
      const obj = parsed as Record<string, unknown>;
      if (Array.isArray(obj.decisions)) list = obj.decisions;
      else if (Array.isArray(obj.items)) list = obj.items;
      else list = [parsed];
    } else {
      return [];
    }

    const items: DecisionItem[] = [];
    for (const entry of list) {
      if (items.length >= MAX_DECISIONS) break;
      const decision = parseJsonDecision(entry, items.length);
      if (decision) items.push(decision);
    }
    return items;
  } catch {
    return null;
  }
}

/**
 * Parse a ` ```decision ` / ` ```decisions ` fenced block body into structured decisions.
 * Never throws; returns an empty array when the input cannot be parsed.
 */
export function parseDecisionsBlock(rawCode: string): DecisionItem[] {
  if (!rawCode || rawCode.length > MAX_INPUT_CHARS) return [];
  const trimmed = rawCode.trim();
  if (!trimmed) return [];

  if (trimmed.startsWith("{") || trimmed.startsWith("[")) {
    const jsonResult = tryParseJson(trimmed);
    if (jsonResult !== null) return jsonResult;
    return [];
  }

  const lines = rawCode.replace(/\r\n?/g, "\n").split("\n");
  const sections: Array<{ heading: string | null; lines: string[] }> = [];
  let current: { heading: string | null; lines: string[] } | null = null;
  let inInnerFence = false;

  for (const line of lines) {
    if (/^\s*(`{3,}|~{3,})/.test(line)) {
      inInnerFence = !inInnerFence;
    }
    const headingMatch = !inInnerFence ? line.match(HEADING_RE) : null;
    if (headingMatch) {
      current = { heading: headingMatch[1]!, lines: [] };
      sections.push(current);
      continue;
    }
    if (!current) {
      if (line.trim() === "") continue;
      current = { heading: null, lines: [] };
      sections.push(current);
    }
    current.lines.push(line);
  }

  const items: DecisionItem[] = [];
  for (const section of sections) {
    if (items.length >= MAX_DECISIONS) break;
    const item = parseMarkdownSection(section.heading, section.lines, items.length);
    if (item) items.push(item);
  }
  return items;
}
