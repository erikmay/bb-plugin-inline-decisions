import type { SelectionEntry, SubmittedBlock } from "../contract";
import {
  hasDraftData,
  isCustomActive,
  isDraftPopulated,
  toSelectionEntries,
  type DecisionDraft,
  type StagedDecisionItem,
} from "./format";
import type { DecisionItem } from "./parser";

export interface RegisteredBlock {
  blockKey: string;
  threadId: string;
  messageId: string;
  language: string;
  index: number;
  decisions: DecisionItem[];
  /** Mounted DOM container for visual ordering & scroll-to; null while scrolled out. */
  element: HTMLElement | null;
  /** Monotonic registration sequence used as deterministic tiebreaker. */
  orderSeq: number;
}

interface ThreadStoreState {
  blocks: Map<string, RegisteredBlock>;
  /** Keyed by blockKey -> decisionId -> draft */
  drafts: Map<string, Map<string, DecisionDraft>>;
  /** Server-persisted answered blocks, keyed by blockKey. */
  submissions: Map<string, SubmittedBlock>;
  /** Incremented on every local submission mutation so stale list RPCs never clobber it. */
  submissionsGeneration: number;
  /** Submitted blocks temporarily unlocked by the user for editing. */
  editingBlocks: Set<string>;
}

const EMPTY_SUBMISSIONS = new Map<string, SubmittedBlock>();
const STORAGE_PREFIX = "bb-decisions:drafts:";

class DecisionsStore {
  private threads = new Map<string, ThreadStoreState>();
  private listeners = new Set<() => void>();
  private sendListeners = new Map<string, Set<() => void>>();
  private version = 0;
  private seq = 0;
  private storageNamespace = STORAGE_PREFIX;

  /** Scope localStorage keys to the active pluginId so forks never collide. */
  setPluginId(pluginId: string) {
    this.storageNamespace = `${pluginId}:drafts:`;
  }

  subscribe = (listener: () => void): (() => void) => {
    this.listeners.add(listener);
    return () => {
      this.listeners.delete(listener);
    };
  };

  onSendRequested(threadId: string, handler: () => void): () => void {
    let set = this.sendListeners.get(threadId);
    if (!set) {
      set = new Set();
      this.sendListeners.set(threadId, set);
    }
    set.add(handler);
    return () => {
      set.delete(handler);
      if (set.size === 0) this.sendListeners.delete(threadId);
    };
  }

  requestSend(threadId: string) {
    const set = this.sendListeners.get(threadId);
    if (!set) return;
    for (const handler of set) handler();
  }

  getVersion = (): number => this.version;

  private notify() {
    this.version++;
    for (const listener of this.listeners) listener();
  }

  private ensureThread(threadId: string): ThreadStoreState {
    let state = this.threads.get(threadId);
    if (!state) {
      state = {
        blocks: new Map(),
        drafts: this.loadPersistedDrafts(threadId),
        submissions: new Map(),
        submissionsGeneration: 0,
        editingBlocks: new Set(),
      };
      this.threads.set(threadId, state);
    }
    return state;
  }

  private storageKey(threadId: string): string {
    return `${this.storageNamespace}${threadId}`;
  }

  private loadPersistedDrafts(threadId: string): Map<string, Map<string, DecisionDraft>> {
    const drafts = new Map<string, Map<string, DecisionDraft>>();
    if (typeof window === "undefined" || !window.localStorage) return drafts;
    try {
      const raw = window.localStorage.getItem(this.storageKey(threadId));
      if (!raw) return drafts;
      const parsed: unknown = JSON.parse(raw);
      if (!parsed || typeof parsed !== "object" || Array.isArray(parsed)) return drafts;
      for (const [blockKey, decisionsObj] of Object.entries(parsed as Record<string, unknown>)) {
        if (!decisionsObj || typeof decisionsObj !== "object" || Array.isArray(decisionsObj)) {
          continue;
        }
        const blockMap = new Map<string, DecisionDraft>();
        for (const [decisionId, entry] of Object.entries(
          decisionsObj as Record<string, unknown>,
        )) {
          if (!entry || typeof entry !== "object" || Array.isArray(entry)) continue;
          const rec = entry as Record<string, unknown>;
          const optionIds = Array.isArray(rec.optionIds)
            ? rec.optionIds.filter((v): v is string => typeof v === "string")
            : [];
          const note = typeof rec.note === "string" ? rec.note : "";
          const customSelected =
            typeof rec.customSelected === "boolean" ? rec.customSelected : undefined;
          const customKind =
            rec.customKind === "custom" || rec.customKind === "note"
              ? rec.customKind
              : undefined;
          const draft: DecisionDraft = {
            optionIds,
            note,
            ...(customSelected !== undefined ? { customSelected } : {}),
            ...(customKind !== undefined ? { customKind } : {}),
          };
          if (hasDraftData(draft)) {
            blockMap.set(decisionId, draft);
          }
        }
        if (blockMap.size > 0) drafts.set(blockKey, blockMap);
      }
    } catch {
      // Ignore storage errors (private mode, quota, corrupt JSON).
    }
    return drafts;
  }

  private persistDrafts(threadId: string, state: ThreadStoreState) {
    if (typeof window === "undefined" || !window.localStorage) return;
    try {
      const serialized: Record<string, Record<string, DecisionDraft>> = {};
      for (const [blockKey, blockMap] of state.drafts) {
        const entries: Record<string, DecisionDraft> = {};
        for (const [decisionId, draft] of blockMap) {
          if (hasDraftData(draft)) entries[decisionId] = draft;
        }
        if (Object.keys(entries).length > 0) serialized[blockKey] = entries;
      }
      if (Object.keys(serialized).length === 0) {
        window.localStorage.removeItem(this.storageKey(threadId));
      } else {
        window.localStorage.setItem(this.storageKey(threadId), JSON.stringify(serialized));
      }
    } catch {
      // Ignore storage quota / access errors.
    }
  }

  /** Register or update a rendered decision block. Returns true if state changed. */
  registerBlock(input: {
    blockKey: string;
    threadId: string;
    messageId: string;
    language: string;
    index: number;
    decisions: DecisionItem[];
    element: HTMLElement | null;
  }) {
    const state = this.ensureThread(input.threadId);
    const existing = state.blocks.get(input.blockKey);
    const next: RegisteredBlock = {
      ...input,
      orderSeq: existing?.orderSeq ?? ++this.seq,
    };
    state.blocks.set(input.blockKey, next);
    this.notify();
  }

  /** Detach DOM element on unmount while preserving block metadata and draft selections. */
  detachBlockElement(threadId: string, blockKey: string, element: HTMLElement | null) {
    const state = this.threads.get(threadId);
    const existing = state?.blocks.get(blockKey);
    if (!existing) return;
    if (existing.element === element) {
      existing.element = null;
    }
  }

  getSubmissionsGeneration(threadId: string): number {
    return this.threads.get(threadId)?.submissionsGeneration ?? 0;
  }

  setSubmissions(
    threadId: string,
    submissions: Record<string, SubmittedBlock>,
    expectedGeneration?: number,
  ) {
    const state = this.ensureThread(threadId);
    if (
      expectedGeneration !== undefined &&
      state.submissionsGeneration !== expectedGeneration
    ) {
      return;
    }
    state.submissions = new Map(Object.entries(submissions));
    this.notify();
  }

  getSubmissions(threadId: string): ReadonlyMap<string, SubmittedBlock> {
    return this.threads.get(threadId)?.submissions ?? EMPTY_SUBMISSIONS;
  }

  getSubmission(threadId: string, blockKey: string): SubmittedBlock | null {
    return this.threads.get(threadId)?.submissions.get(blockKey) ?? null;
  }

  isEditing(threadId: string, blockKey: string): boolean {
    return this.threads.get(threadId)?.editingBlocks.has(blockKey) ?? false;
  }

  startEditing(threadId: string, blockKey: string) {
    const state = this.ensureThread(threadId);
    state.editingBlocks.add(blockKey);
    // Pre-populate draft from the submitted receipt if no draft exists yet.
    const submitted = state.submissions.get(blockKey);
    if (submitted && !state.drafts.has(blockKey)) {
      const blockMap = new Map<string, DecisionDraft>();
      for (const entry of submitted.selections) {
        blockMap.set(entry.decisionId, {
          optionIds: [...entry.optionIds],
          note: entry.note,
          ...(entry.note.trim().length > 0
            ? {
                customSelected: true,
                customKind: entry.optionIds.length > 0 ? "note" : "custom",
              }
            : {}),
        });
      }
      if (blockMap.size > 0) {
        state.drafts.set(blockKey, blockMap);
        this.persistDrafts(threadId, state);
      }
    }
    this.notify();
  }

  cancelEditing(threadId: string, blockKey: string) {
    const state = this.threads.get(threadId);
    if (!state) return;
    state.editingBlocks.delete(blockKey);
    state.drafts.delete(blockKey);
    this.persistDrafts(threadId, state);
    this.notify();
  }

  getDraft(threadId: string, blockKey: string, decisionId: string): DecisionDraft {
    return (
      this.threads.get(threadId)?.drafts.get(blockKey)?.get(decisionId) ?? {
        optionIds: [],
        note: "",
      }
    );
  }

  toggleOption(
    threadId: string,
    blockKey: string,
    decision: DecisionItem,
    optionId: string,
  ) {
    const state = this.ensureThread(threadId);
    let blockMap = state.drafts.get(blockKey);
    if (!blockMap) {
      blockMap = new Map();
      state.drafts.set(blockKey, blockMap);
    }
    const prev = blockMap.get(decision.id) ?? { optionIds: [], note: "" };
    let nextOptionIds: string[];
    let nextCustomSelected = prev.customSelected;
    if (decision.mode === "multi") {
      nextOptionIds = prev.optionIds.includes(optionId)
        ? prev.optionIds.filter((id) => id !== optionId)
        : [...prev.optionIds, optionId];
    } else {
      // Single-select: clicking the selected option again deselects it.
      nextOptionIds = prev.optionIds.includes(optionId) ? [] : [optionId];
      // Selecting a preset radio option deselects a standalone custom radio card
      // (keeping its text intact so the user can switch back with one click).
      if (nextOptionIds.length > 0 && prev.customKind === "custom" && prev.note.trim().length > 0) {
        nextCustomSelected = false;
      }
    }
    const next: DecisionDraft = {
      optionIds: nextOptionIds,
      note: prev.note,
      ...(nextCustomSelected !== undefined ? { customSelected: nextCustomSelected } : {}),
      ...(prev.customKind !== undefined ? { customKind: prev.customKind } : {}),
    };
    if (hasDraftData(next)) {
      blockMap.set(decision.id, next);
    } else {
      blockMap.delete(decision.id);
      if (blockMap.size === 0) state.drafts.delete(blockKey);
    }
    this.persistDrafts(threadId, state);
    this.notify();
  }

  /** Toggle selection of a committed custom option card (radio or checkbox). */
  toggleCustomOption(
    threadId: string,
    blockKey: string,
    decision: DecisionItem,
  ) {
    const state = this.threads.get(threadId);
    const blockMap = state?.drafts.get(blockKey);
    const prev = blockMap?.get(decision.id);
    if (!state || !blockMap || !prev || prev.note.trim().length === 0) return;

    const currentlyActive = isCustomActive(prev);
    const nextSelected = !currentlyActive;
    const nextOptionIds =
      decision.mode === "single" && nextSelected && prev.customKind !== "note"
        ? []
        : prev.optionIds;

    const next: DecisionDraft = {
      optionIds: nextOptionIds,
      note: prev.note,
      customSelected: nextSelected,
      customKind: prev.customKind ?? (nextOptionIds.length > 0 ? "note" : "custom"),
    };
    blockMap.set(decision.id, next);
    this.persistDrafts(threadId, state);
    this.notify();
  }

  setNote(
    threadId: string,
    blockKey: string,
    decisionId: string,
    note: string,
    options?: { kind?: "custom" | "note"; clearPresets?: boolean },
  ) {
    const state = this.ensureThread(threadId);
    let blockMap = state.drafts.get(blockKey);
    if (!blockMap) {
      blockMap = new Map();
      state.drafts.set(blockKey, blockMap);
    }
    const prev = blockMap.get(decisionId) ?? { optionIds: [], note: "" };
    const trimmed = note.trim();
    const nextOptionIds = options?.clearPresets ? [] : prev.optionIds;

    let next: DecisionDraft;
    if (trimmed.length === 0) {
      next = { optionIds: nextOptionIds, note: "" };
    } else {
      const kind =
        options?.kind ??
        prev.customKind ??
        (nextOptionIds.length > 0 ? "note" : "custom");
      next = {
        optionIds: nextOptionIds,
        note,
        customSelected: true,
        customKind: kind,
      };
    }

    if (hasDraftData(next)) {
      blockMap.set(decisionId, next);
    } else {
      blockMap.delete(decisionId);
      if (blockMap.size === 0) state.drafts.delete(blockKey);
    }
    this.persistDrafts(threadId, state);
    this.notify();
  }

  clearCustom(threadId: string, blockKey: string, decisionId: string) {
    this.setNote(threadId, blockKey, decisionId, "");
  }

  clearDecisionDraft(threadId: string, blockKey: string, decisionId: string) {
    const state = this.threads.get(threadId);
    if (!state) return;
    const blockMap = state.drafts.get(blockKey);
    if (!blockMap) return;
    blockMap.delete(decisionId);
    if (blockMap.size === 0) state.drafts.delete(blockKey);
    this.persistDrafts(threadId, state);
    this.notify();
  }

  clearThreadDrafts(threadId: string) {
    const state = this.threads.get(threadId);
    if (!state) return;
    state.drafts.clear();
    state.editingBlocks.clear();
    this.persistDrafts(threadId, state);
    this.notify();
  }

  /** Apply recommended options for all undecided decisions in a single block. */
  pickRecommendedForBlock(threadId: string, blockKey: string) {
    const state = this.ensureThread(threadId);
    const block = state.blocks.get(blockKey);
    if (!block) return;
    let changed = false;
    let blockMap = state.drafts.get(blockKey);
    for (const decision of block.decisions) {
      const existing = blockMap?.get(decision.id);
      if (isDraftPopulated(existing)) continue;
      const recIds = recommendedIdsFor(decision);
      if (recIds.length === 0) continue;
      if (!blockMap) {
        blockMap = new Map();
        state.drafts.set(blockKey, blockMap);
      }
      blockMap.set(decision.id, { optionIds: recIds, note: existing?.note ?? "" });
      changed = true;
    }
    if (changed) {
      this.persistDrafts(threadId, state);
      this.notify();
    }
  }

  /**
   * Apply recommended options for all unanswered, undecided decisions across
   * every block belonging to the given messages.
   */
  pickRecommendedForMessages(threadId: string, messageIds: ReadonlySet<string>) {
    const state = this.ensureThread(threadId);
    let changed = false;
    for (const block of state.blocks.values()) {
      if (!messageIds.has(block.messageId)) continue;
      if (state.submissions.has(block.blockKey) && !state.editingBlocks.has(block.blockKey)) {
        continue;
      }
      let blockMap = state.drafts.get(block.blockKey);
      for (const decision of block.decisions) {
        const existing = blockMap?.get(decision.id);
        if (isDraftPopulated(existing)) continue;
        const recIds = recommendedIdsFor(decision);
        if (recIds.length === 0) continue;
        if (!blockMap) {
          blockMap = new Map();
          state.drafts.set(block.blockKey, blockMap);
        }
        blockMap.set(decision.id, { optionIds: recIds, note: existing?.note ?? "" });
        changed = true;
      }
    }
    if (changed) {
      this.persistDrafts(threadId, state);
      this.notify();
    }
  }

  /** Mark blocks as submitted optimistically and clear their drafts + editing state. */
  applySubmitted(
    threadId: string,
    blocks: Array<{ blockKey: string; selections: SelectionEntry[]; replace?: boolean }>,
    submittedAt: string,
  ) {
    const state = this.ensureThread(threadId);
    for (const block of blocks) {
      const existing = state.submissions.get(block.blockKey);
      const replace = block.replace === true || state.editingBlocks.has(block.blockKey);
      const merged = replace
        ? [...block.selections]
        : mergeSelectionEntries(existing?.selections ?? [], block.selections);
      state.submissions.set(block.blockKey, {
        blockKey: block.blockKey,
        submittedAt,
        selections: merged,
      });
      state.drafts.delete(block.blockKey);
      state.editingBlocks.delete(block.blockKey);
    }
    state.submissionsGeneration++;
    this.persistDrafts(threadId, state);
    this.notify();
  }

  /** Sort registered blocks in exact visual top-to-bottom DOM order. */
  getOrderedBlocks(threadId: string): RegisteredBlock[] {
    const state = this.threads.get(threadId);
    if (!state) return [];
    const blocks = [...state.blocks.values()];
    blocks.sort((a, b) => {
      if (a.element && b.element && a.element !== b.element && a.element.isConnected && b.element.isConnected) {
        const rel = a.element.compareDocumentPosition(b.element);
        if (rel & Node.DOCUMENT_POSITION_FOLLOWING) return -1;
        if (rel & Node.DOCUMENT_POSITION_PRECEDING) return 1;
      }
      if (a.messageId === b.messageId) {
        if (a.index !== b.index) return a.index - b.index;
      }
      return a.orderSeq - b.orderSeq;
    });
    return blocks;
  }

  /** All staged (unsent) decisions for a thread, in visual order. */
  getStagedItems(threadId: string): StagedDecisionItem[] {
    const state = this.threads.get(threadId);
    if (!state || state.drafts.size === 0) return [];
    const ordered = this.getOrderedBlocks(threadId);
    const items: StagedDecisionItem[] = [];

    for (const block of ordered) {
      const blockMap = state.drafts.get(block.blockKey);
      if (!blockMap) continue;
      for (const decision of block.decisions) {
        const draft = blockMap.get(decision.id);
        if (!isDraftPopulated(draft)) continue;
        const selectedOptions = decision.options.filter((opt) =>
          draft!.optionIds.includes(opt.id),
        );
        if (selectedOptions.length === 0 && !isCustomActive(draft)) continue;
        items.push({
          blockKey: block.blockKey,
          messageId: block.messageId,
          decision,
          draft: draft!,
          selectedOptions,
        });
      }
    }
    return items;
  }

  /**
   * Group staged items by blockKey for server receipt persistence.
   */
  groupStagedByBlock(
    threadId: string,
    items: readonly StagedDecisionItem[],
  ): Array<{ blockKey: string; selections: SelectionEntry[]; replace?: boolean }> {
    const state = this.threads.get(threadId);
    const grouped = new Map<string, StagedDecisionItem[]>();
    for (const item of items) {
      const list = grouped.get(item.blockKey);
      if (list) list.push(item);
      else grouped.set(item.blockKey, [item]);
    }
    return [...grouped.entries()].map(([blockKey, blockItems]) => ({
      blockKey,
      selections: toSelectionEntries(blockItems),
      ...(state?.editingBlocks.has(blockKey) ? { replace: true } : {}),
    }));
  }

  /**
   * Compute progress context across the message(s) that currently have staged items:
   * - `totalInScope`: total active decisions across all blocks in those messages
   * - `remainingRecommendedCount`: undecided decisions in those messages that have recommended options
   * - `scopeMessageIds`: the message ids involved
   */
  getScopeStats(
    threadId: string,
    stagedItems: readonly StagedDecisionItem[],
  ): {
    totalInScope: number;
    remainingRecommendedCount: number;
    scopeMessageIds: Set<string>;
  } {
    const state = this.threads.get(threadId);
    const scopeMessageIds = new Set(stagedItems.map((i) => i.messageId));
    if (!state || scopeMessageIds.size === 0) {
      return { totalInScope: 0, remainingRecommendedCount: 0, scopeMessageIds };
    }
    let totalInScope = 0;
    let remainingRecommendedCount = 0;
    for (const block of state.blocks.values()) {
      if (!scopeMessageIds.has(block.messageId)) continue;
      const isSettled =
        state.submissions.has(block.blockKey) && !state.editingBlocks.has(block.blockKey);
      if (isSettled) continue;
      const blockMap = state.drafts.get(block.blockKey);
      for (const decision of block.decisions) {
        totalInScope++;
        const draft = blockMap?.get(decision.id);
        if (!isDraftPopulated(draft) && recommendedIdsFor(decision).length > 0) {
          remainingRecommendedCount++;
        }
      }
    }
    return { totalInScope, remainingRecommendedCount, scopeMessageIds };
  }

  scrollToBlock(threadId: string, blockKey: string) {
    const el = this.threads.get(threadId)?.blocks.get(blockKey)?.element;
    if (!el || !el.isConnected) return;
    el.scrollIntoView({ behavior: "smooth", block: "center" });
  }

  /** Reset in-memory state (for unit tests). */
  resetForTests() {
    this.threads.clear();
    this.sendListeners.clear();
    this.version = 0;
    this.seq = 0;
  }
}

export function mergeSelectionEntries(
  existing: readonly SelectionEntry[],
  incoming: readonly SelectionEntry[],
): SelectionEntry[] {
  const byId = new Map<string, SelectionEntry>();
  for (const item of existing) byId.set(item.decisionId, item);
  for (const item of incoming) byId.set(item.decisionId, item);
  return [...byId.values()];
}

export function recommendedIdsFor(decision: DecisionItem): string[] {
  const recommended = decision.options.filter((o) => o.recommended).map((o) => o.id);
  if (recommended.length === 0) return [];
  return decision.mode === "multi" ? recommended : [recommended[0]!];
}

export const decisionsStore = new DecisionsStore();
