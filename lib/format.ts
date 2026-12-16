import type { SelectionEntry } from "../contract";
import type { DecisionItem, DecisionOption } from "./parser";

export interface DecisionDraft {
  optionIds: string[];
  note: string;
}

export interface StagedDecisionItem {
  blockKey: string;
  messageId: string;
  decision: DecisionItem;
  draft: DecisionDraft;
  selectedOptions: DecisionOption[];
}

export function isDraftPopulated(draft: DecisionDraft | undefined): boolean {
  if (!draft) return false;
  return draft.optionIds.length > 0 || draft.note.trim().length > 0;
}

/** Format a single chosen option for reply text ("B1 — Nichts tun" or "Deploy now"). */
export function formatOptionChoice(option: DecisionOption): string {
  return option.code ? `${option.code}: ${option.label}` : option.label;
}

/** Compact chip label for the staging bar above the composer. */
export function formatChipLabel(item: StagedDecisionItem): string {
  const prefix = item.decision.badge ?? truncate(item.decision.title, 18);
  const note = item.draft.note.trim();

  let choice: string;
  if (item.selectedOptions.length === 1) {
    const opt = item.selectedOptions[0]!;
    choice = opt.code ?? truncate(opt.label, 22);
  } else if (item.selectedOptions.length > 1) {
    const codes = item.selectedOptions.map((o) => o.code ?? truncate(o.label, 12));
    choice = codes.length <= 2 ? codes.join(", ") : `${codes.length} selected`;
  } else {
    choice = truncate(note, 22);
  }

  if (!prefix) return choice;
  return `${prefix} · ${choice}`;
}

/** Format one staged decision's answer value (chosen options + optional note). */
export function formatDecisionAnswer(item: StagedDecisionItem): string {
  const note = item.draft.note.trim();
  const optionsText = item.selectedOptions.map(formatOptionChoice).join(", ");
  if (optionsText && note) {
    return `${optionsText} — ${note}`;
  }
  return optionsText || note;
}

/**
 * Format one or more staged decisions (potentially spanning multiple blocks)
 * into a clean, readable Markdown user reply.
 */
export function formatDecisionsMessage(items: readonly StagedDecisionItem[]): string {
  if (items.length === 0) return "";

  if (items.length === 1) {
    const item = items[0]!;
    const answer = formatDecisionAnswer(item);
    const heading = item.decision.rawTitle.trim();
    return heading ? `**${heading}:** ${answer}` : answer;
  }

  const lines = items.map((item) => {
    const answer = formatDecisionAnswer(item);
    const heading = item.decision.rawTitle.trim();
    return heading ? `- **${heading}:** ${answer}` : `- ${answer}`;
  });
  return lines.join("\n");
}

/** Convert staged items belonging to one block into the persisted receipt payload. */
export function toSelectionEntries(items: readonly StagedDecisionItem[]): SelectionEntry[] {
  return items.map((item) => ({
    decisionId: item.decision.id,
    decisionTitle: item.decision.rawTitle || item.decision.title,
    optionIds: item.selectedOptions.map((o) => o.id),
    optionLabels: item.selectedOptions.map(formatOptionChoice),
    note: item.draft.note.trim(),
  }));
}

function truncate(text: string, max: number): string {
  const flat = text.replace(/\s+/g, " ").trim();
  if (flat.length <= max) return flat;
  return `${flat.slice(0, Math.max(1, max - 1)).trimEnd()}…`;
}
