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
}

export type DecisionMode = "single" | "multi" | "text";

export interface DecisionItem {
  /** Stable id within this fenced block (e.g. "d-0"). */
  id: string;
  /** Optional short badge extracted from heading (e.g. "A" from "## A · Domains"). */
  badge: string | null;
  /** Heading text with leading badge removed, or empty string if untitled. */
  title: string;
  /** Full heading text as written, preserved when formatting replies. */
  rawTitle: string;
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

const HEADING_RE = /^#{1,3}\s+(.+?)\s*$/;
const RADIO_OPTION_RE = /^\s*[-*+]\s+\(\s*([*xX])?\s*\)\s+(.+)$/;
const CHECK_OPTION_RE = /^\s*[-*+]\s+\[\s*([*xX])?\s*\]\s+(.+)$/;
const PLAIN_BULLET_RE = /^\s*[-*+]\s+(.+)$/;
const INPUT_MARKER_RE = /^\s*(?:_{3,}|input:)\s*(.*)$/i;
const CONTINUATION_RE = /^(?: {2,}|\t)(.+)$/;
const RECOMMENDED_SUFFIX_RE = /\s*\((?:recommended|empfohlen)\)\s*$/i;
const TITLE_BADGE_RE = /^([A-Za-z]\d?|\d{1,2})\s*(?:·|•|—|:|\)|\.|-)\s+(.+)$/;

/** Split a heading into an optional short badge ("A", "1") and clean title. */
function parseHeading(rawHeading: string): {
  badge: string | null;
  title: string;
  rawTitle: string;
} {
  const rawTitle = rawHeading.trim().replace(/^(\*\*|__)(.+)\1$/, "$2").trim();
  const match = rawTitle.match(TITLE_BADGE_RE);
  if (match) {
    return {
      badge: match[1]!.toUpperCase(),
      title: match[2]!.trim(),
      rawTitle,
    };
  }
  return { badge: null, title: rawTitle, rawTitle };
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

/** Parse one option's text into `{ code, label, description, recommended }`. */
function parseOptionText(
  rawText: string,
  extraLines: string[],
  markerRecommended: boolean,
  index: number,
): DecisionOption {
  let text = rawText.trim();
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
  for (const line of extraLines) {
    const trimmed = line.trim();
    if (trimmed) descParts.push(trimmed);
  }
  const description = descParts.length > 0 ? descParts.join("\n") : null;

  return {
    id: `opt-${index}`,
    code,
    label: label || code || `Option ${index + 1}`,
    description,
    recommended,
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
    : { badge: null, title: "", rawTitle: "" };

  const bodyLines: string[] = [];
  const rawOptions: RawOption[] = [];
  let placeholder: string | null = null;
  let sawInputMarker = false;
  let currentOption: RawOption | null = null;

  for (const line of lines) {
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
      }
      continue;
    }

    const inputMarker = line.match(INPUT_MARKER_RE);
    if (inputMarker) {
      currentOption = null;
      sawInputMarker = true;
      const hint = inputMarker[1]!.trim();
      if (hint) placeholder = hint;
      continue;
    }

    if (currentOption) {
      const cont = line.match(CONTINUATION_RE);
      if (cont) {
        currentOption.extraLines.push(cont[1]!);
        continue;
      }
      if (line.trim() === "") {
        currentOption = null;
        continue;
      }
      // Non-indented text after options ends the current option.
      currentOption = null;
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
      if (PLAIN_BULLET_RE.test(candidate) || CONTINUATION_RE.test(candidate)) {
        start--;
      } else {
        break;
      }
    }

    const slice = bodyLines.slice(start, end);
    const bulletCount = slice.filter((l) => PLAIN_BULLET_RE.test(l)).length;
    // Accept when it's at the start of the section or separated by a blank line.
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
        }
      }
      bodyLines.splice(start, bodyLines.length - start);
    }
  }

  const body = bodyLines.join("\n").trim() || null;
  const options = rawOptions.map((o, idx) =>
    parseOptionText(o.text, o.extraLines, o.recommended, idx),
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
    : { badge: null, title: "", rawTitle: "" };
  const explicitBadge = asNonEmptyString(record.badge) ?? asNonEmptyString(record.id);
  const badge =
    heading.badge ?? (explicitBadge && explicitBadge.length <= 6 ? explicitBadge : null);
  const rawTitle =
    heading.rawTitle ||
    (badge && heading.title ? `${badge} · ${heading.title}` : heading.title);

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
        options.push(parseOptionText(entry, [], false, options.length));
      } else if (entry && typeof entry === "object" && !Array.isArray(entry)) {
        const opt = entry as Record<string, unknown>;
        const label = asNonEmptyString(opt.label) ?? asNonEmptyString(opt.title);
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
