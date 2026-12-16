import {
  useEffect,
  useLayoutEffect,
  useMemo,
  useRef,
  useState,
  useSyncExternalStore,
  type KeyboardEvent,
} from "react";
import {
  Markdown,
  experimental_ImageLightbox as ImageLightbox,
  experimental_WideBlock as WideBlock,
  experimental_usePluginId,
  useComposers,
  type ExperimentalCodeFenceRendererProps,
} from "@get-bb/plugin-sdk/app";
import type { SelectionEntry } from "../contract";
import { Icon } from "@/components/ui/icon";
import { usePointerCoarse } from "@/components/ui/hooks/use-pointer-coarse";
import { cn } from "@/lib/utils";
import { isCustomActive, isDraftPopulated, type DecisionDraft } from "../lib/format";
import { resolveDecisionImageUrl } from "../lib/media-url";
import { parseDecisionsBlock, type DecisionItem, type DecisionOption } from "../lib/parser";
import { decisionsStore, recommendedIdsFor } from "../lib/store";
import { InlineMarkdown } from "./InlineMarkdown";
import { TradeoffList, VisualOptionCard } from "./VisualOptionCard";
import { useThreadSubmissions } from "./useThreadSubmissions";

const IS_MAC = typeof navigator !== "undefined" && /Mac|iPhone|iPad/i.test(navigator.platform);

function hasVisualGrid(decision: DecisionItem): boolean {
  let count = 0;
  for (const option of decision.options) {
    if (option.image) count++;
    if (count >= 2) return true;
  }
  return false;
}

export function DecisionBlock({
  code,
  language,
  status,
  index,
  message,
  Original,
}: ExperimentalCodeFenceRendererProps) {
  const pluginId = experimental_usePluginId();
  const composers = useComposers();
  const touch = usePointerCoarse();
  const containerRef = useRef<HTMLDivElement>(null);
  const [showSource, setShowSource] = useState(false);

  const threadId = message.threadId;
  const blockKey = `${message.id}#${language}#${index}`;

  useEffect(() => {
    decisionsStore.setPluginId(pluginId);
  }, [pluginId]);

  useThreadSubmissions(threadId);

  const decisions = useMemo(() => parseDecisionsBlock(code), [code]);

  // Subscribe to store updates for this block.
  useSyncExternalStore(
    decisionsStore.subscribe,
    decisionsStore.getVersion,
    decisionsStore.getVersion,
  );

  // Register finished blocks in the thread store so multi-block coordination works.
  useEffect(() => {
    if (status !== "closed" || decisions.length === 0) return;
    const element = containerRef.current;
    decisionsStore.registerBlock({
      blockKey,
      threadId,
      messageId: message.id,
      language,
      index,
      decisions,
      element,
    });
    return () => {
      decisionsStore.detachBlockElement(threadId, blockKey, element);
    };
  }, [status, blockKey, threadId, message.id, language, index, decisions]);

  const blockHasVisualGrid = decisions.some(hasVisualGrid);

  if (status === "streaming") {
    if (decisions.length === 0) {
      return (
        <div
          role="status"
          className="my-2 flex items-center gap-1.5 text-xs leading-snug text-muted-foreground"
        >
          <Icon name="ListTodo" className="size-3.5 shrink-0" aria-hidden />
          <span>Writing decision…</span>
        </div>
      );
    }
    const streamingContent = (
      <div
        role="status"
        aria-label="Writing decision"
        className="my-2.5 overflow-hidden rounded-xl border border-border/80 bg-card/80 text-sm leading-snug opacity-80"
      >
        <div className="flex items-center justify-between border-b border-border/60 bg-surface-recessed/40 px-3.5 py-2 text-xs leading-none text-muted-foreground">
          <span className="inline-flex items-center gap-1.5">
            <Icon name="ListTodo" className="size-3.5 shrink-0" aria-hidden />
            <span>Writing decision…</span>
          </span>
        </div>
        <div className="divide-y divide-border/60">
          {decisions.map((decision) => {
            const visualStreaming = hasVisualGrid(decision);
            return (
              <div key={decision.id} className="p-3.5">
                {decision.title ? (
                  <div className="flex items-center gap-2">
                    {decision.badge ? (
                      <span className="inline-flex h-5 min-w-5 shrink-0 items-center justify-center rounded-md bg-muted px-1.5 font-mono text-[11px] font-semibold leading-none text-foreground">
                        {decision.badge}
                      </span>
                    ) : null}
                    <div className="text-sm font-semibold leading-[1.375] text-foreground">
                      {decision.title}
                    </div>
                  </div>
                ) : null}
                {decision.options.length > 0 ? (
                  visualStreaming ? (
                    <div className="@container mt-2.5">
                      <div className="grid grid-cols-1 gap-2.5 @[460px]:grid-cols-2">
                        {decision.options.map((opt) => (
                          <div
                            key={opt.id}
                            className="overflow-hidden rounded-xl border border-border/70 bg-background/60"
                          >
                            {opt.image ? (
                              <div className="aspect-[16/10] w-full animate-pulse border-b border-border/60 bg-surface-recessed/70" />
                            ) : null}
                            <div className="px-3 py-2 text-sm text-muted-foreground">
                              {opt.label}
                            </div>
                          </div>
                        ))}
                      </div>
                    </div>
                  ) : (
                    <div className="mt-2 flex flex-col gap-1.5">
                      {decision.options.map((opt) => (
                        <div
                          key={opt.id}
                          className="flex items-center gap-2.5 rounded-lg border border-border/70 bg-background/60 px-3 py-2 text-sm leading-[1.375] text-muted-foreground"
                        >
                          <span
                            className={cn(
                              "size-4 shrink-0 border border-border",
                              decision.mode === "multi" ? "rounded-[4px]" : "rounded-full",
                            )}
                          />
                          <span className="truncate">{opt.label}</span>
                        </div>
                      ))}
                    </div>
                  )
                ) : null}
              </div>
            );
          })}
        </div>
      </div>
    );
    return blockHasVisualGrid ? (
      <WideBlock fit="fill">{streamingContent}</WideBlock>
    ) : (
      streamingContent
    );
  }

  if (status === "unclosed" || decisions.length === 0) {
    return <Original />;
  }

  const hasComposer = composers.some(
    (c) => c.scope.kind === "thread" && c.scope.threadId === threadId,
  );
  const submission = decisionsStore.getSubmission(threadId, blockKey);
  const editing = decisionsStore.isEditing(threadId, blockKey);

  const submittedByDecision = new Map<string, SelectionEntry>();
  if (submission) {
    for (const entry of submission.selections) {
      submittedByDecision.set(entry.decisionId, entry);
    }
  }

  const allSubmitted =
    submission !== null &&
    decisions.every((decision) => submittedByDecision.has(decision.id));

  // Settled compact receipt view snaps back to normal prose column width.
  if (allSubmitted && !editing) {
    return (
      <div
        ref={containerRef}
        data-decision-block={blockKey}
        className="group/block my-2.5 text-sm leading-snug"
      >
        <div className="overflow-hidden rounded-xl border border-border/80 bg-surface-recessed/45 px-3.5 py-2.5 text-foreground">
          <div className="flex items-center justify-between gap-2">
            <span className="inline-flex items-center gap-1.5 text-xs font-medium leading-none text-muted-foreground">
              <Icon name="CircleCheck" className="size-3.5 shrink-0 text-success" aria-hidden />
              <span>
                {decisions.length === 1 ? "Decision sent" : `${decisions.length} decisions sent`}
              </span>
            </span>
            <div className="flex items-center gap-1">
              {hasComposer ? (
                <button
                  type="button"
                  onClick={() => decisionsStore.startEditing(threadId, blockKey)}
                  className="inline-flex min-h-6 items-center gap-1 rounded-md px-2 py-0.5 text-xs leading-none text-muted-foreground transition-colors hover:bg-accent hover:text-foreground"
                >
                  <Icon name="Edit" className="size-3 shrink-0" aria-hidden />
                  <span>Edit</span>
                </button>
              ) : null}
              <SourceToggleButton
                active={showSource}
                touch={touch}
                onToggle={() => setShowSource((v) => !v)}
              />
            </div>
          </div>

          <div className="mt-2 flex flex-col gap-1.5">
            {decisions.map((decision) => {
              const entry = submittedByDecision.get(decision.id);
              if (!entry) return null;
              const summary = entry.optionLabels.join(", ");
              const fallbackThumbSrc =
                entry.thumbnailSrc ??
                decision.options.find(
                  (o) => entry.optionIds.includes(o.id) && o.image !== null,
                )?.image?.src ??
                null;
              const thumbResolved = fallbackThumbSrc
                ? resolveDecisionImageUrl(fallbackThumbSrc, pluginId, threadId)
                : null;
              return (
                <div
                  key={decision.id}
                  className="flex flex-wrap items-center gap-x-2 gap-y-0.5 text-xs leading-snug"
                >
                  {decision.badge ? (
                    <span className="inline-flex h-4.5 min-w-4.5 shrink-0 items-center justify-center rounded bg-muted px-1 font-mono text-[10.5px] font-semibold leading-none text-muted-foreground">
                      {decision.badge}
                    </span>
                  ) : null}
                  {decision.title ? (
                    <span className="text-muted-foreground">{decision.title}:</span>
                  ) : null}
                  {thumbResolved ? (
                    <img
                      src={thumbResolved.url}
                      alt=""
                      referrerPolicy="no-referrer"
                      loading="lazy"
                      className="size-6 shrink-0 rounded border border-border/80 bg-surface-recessed object-cover"
                    />
                  ) : null}
                  {summary ? (
                    <span className="font-medium text-foreground">{summary}</span>
                  ) : null}
                  {entry.note ? (
                    <span
                      className={cn(
                        summary ? "text-muted-foreground" : "font-medium text-foreground",
                      )}
                    >
                      {summary ? `— ${entry.note}` : entry.note}
                    </span>
                  ) : null}
                </div>
              );
            })}
          </div>
        </div>
        {showSource ? (
          <div className="mt-2">
            <Original />
          </div>
        ) : null}
      </div>
    );
  }

  // Count how many undecided items in this block can be filled by "Pick recommended".
  const unpickedRecommendedCount = decisions.reduce((count, decision) => {
    const draft = decisionsStore.getDraft(threadId, blockKey, decision.id);
    if (isDraftPopulated(draft)) return count;
    const isAlreadyDone = !editing && submittedByDecision.has(decision.id);
    if (isAlreadyDone) return count;
    return count + (recommendedIdsFor(decision).length > 0 ? 1 : 0);
  }, 0);

  const showBlockPickRecommended =
    hasComposer &&
    unpickedRecommendedCount > 0 &&
    (decisions.length > 1 ||
      (decisions.length === 1 &&
        decisions[0]!.mode === "multi" &&
        recommendedIdsFor(decisions[0]!).length > 1));

  const showTopHeaderBar = decisions.length > 1 || editing;

  const interactiveBlock = (
    <div
      ref={containerRef}
      data-decision-block={blockKey}
      className="group/block my-2.5 text-sm leading-snug"
    >
      <div className="overflow-hidden rounded-xl border border-border bg-card text-foreground shadow-xs">
        {showTopHeaderBar ? (
          <div className="flex items-center justify-between gap-2 border-b border-border/70 bg-surface-recessed/40 px-3.5 py-2">
            <div className="flex items-center gap-1.5 text-xs font-medium leading-none text-muted-foreground">
              <Icon name="ListTodo" className="size-3.5 shrink-0" aria-hidden />
              <span>
                {editing ? "Editing decision" : `${decisions.length} decisions`}
              </span>
            </div>
            <div className="flex items-center gap-1">
              {showBlockPickRecommended ? (
                <button
                  type="button"
                  onClick={() => decisionsStore.pickRecommendedForBlock(threadId, blockKey)}
                  className="inline-flex min-h-6 items-center gap-1 rounded-md border border-border/80 bg-background px-2 py-0.5 text-xs font-medium leading-none text-foreground transition-colors hover:bg-accent"
                >
                  <Icon name="Check" className="size-3 shrink-0 text-primary" aria-hidden />
                  <span>Pick recommended</span>
                </button>
              ) : null}
              {editing ? (
                <button
                  type="button"
                  onClick={() => decisionsStore.cancelEditing(threadId, blockKey)}
                  className="inline-flex min-h-6 items-center rounded-md px-2 py-0.5 text-xs leading-none text-muted-foreground transition-colors hover:bg-accent hover:text-foreground"
                >
                  Cancel
                </button>
              ) : null}
              <SourceToggleButton
                active={showSource}
                touch={touch}
                onToggle={() => setShowSource((v) => !v)}
              />
            </div>
          </div>
        ) : null}

        <div className="divide-y divide-border/70">
          {decisions.map((decision, decisionIdx) => {
            const draft = decisionsStore.getDraft(threadId, blockKey, decision.id);
            const settledEntry = !editing ? (submittedByDecision.get(decision.id) ?? null) : null;
            const showInlineControls = !showTopHeaderBar && decisionIdx === 0;

            return (
              <DecisionSection
                key={decision.id}
                pluginId={pluginId}
                threadId={threadId}
                blockKey={blockKey}
                decision={decision}
                draft={draft}
                settledEntry={settledEntry}
                interactive={hasComposer && settledEntry === null}
                touch={touch}
                headerAccessory={
                  showInlineControls ? (
                    <div className="flex shrink-0 items-center gap-1">
                      {showBlockPickRecommended ? (
                        <button
                          type="button"
                          onClick={() =>
                            decisionsStore.pickRecommendedForBlock(threadId, blockKey)
                          }
                          className="inline-flex min-h-6 items-center gap-1 rounded-md border border-border/80 bg-background px-2 py-0.5 text-xs font-medium leading-none text-foreground transition-colors hover:bg-accent"
                        >
                          <Icon name="Check" className="size-3 shrink-0 text-primary" aria-hidden />
                          <span>Pick recommended</span>
                        </button>
                      ) : null}
                      <SourceToggleButton
                        active={showSource}
                        touch={touch}
                        onToggle={() => setShowSource((v) => !v)}
                      />
                    </div>
                  ) : null
                }
              />
            );
          })}
        </div>
      </div>

      {showSource ? (
        <div className="mt-2">
          <Original />
        </div>
      ) : null}
    </div>
  );

  return blockHasVisualGrid ? (
    <WideBlock fit="fill">{interactiveBlock}</WideBlock>
  ) : (
    interactiveBlock
  );
}

function DecisionSection({
  pluginId,
  threadId,
  blockKey,
  decision,
  draft,
  settledEntry,
  interactive,
  touch,
  headerAccessory,
}: {
  pluginId: string;
  threadId: string;
  blockKey: string;
  decision: DecisionItem;
  draft: DecisionDraft;
  settledEntry: SelectionEntry | null;
  interactive: boolean;
  touch: boolean;
  headerAccessory: React.ReactNode;
}) {
  const [editingCustom, setEditingCustom] = useState(false);
  const [bodyExpanded, setBodyExpanded] = useState(false);
  const [bodyOverflow, setBodyOverflow] = useState(false);
  const [lightboxIndex, setLightboxIndex] = useState<number | null>(null);
  const bodyRef = useRef<HTMLDivElement>(null);
  const textareaRef = useRef<HTMLTextAreaElement>(null);
  const snapshotBeforeEdit = useRef<string>("");

  const hasSelection = draft.optionIds.length > 0;
  const hasCustomText = draft.note.trim().length > 0;
  const customSelected = isCustomActive(draft);
  const hasAnyStagedSelection = hasSelection || customSelected;
  const isMulti = decision.mode === "multi";
  const isTextOnly = decision.mode === "text";
  const isNoteCard = draft.customKind === "note" && hasSelection;
  const showCustomCard = hasCustomText && !editingCustom;
  const dimUnselected = !isMulti && hasAnyStagedSelection;

  // Visual options for side-by-side grid + lightbox flick comparison.
  const visualOptions = useMemo(
    () =>
      decision.options
        .filter((o): o is DecisionOption & { image: NonNullable<DecisionOption["image"]> } => o.image !== null)
        .map((option) => ({
          option,
          resolved: resolveDecisionImageUrl(option.image.src, pluginId, threadId),
        })),
    [decision.options, pluginId, threadId],
  );
  const isVisualGrid = visualOptions.length >= 2;
  const textOnlyOptions = useMemo(
    () => (isVisualGrid ? decision.options.filter((o) => o.image === null) : []),
    [isVisualGrid, decision.options],
  );

  // Measure whether decision.body overflows 3 lines for soft clamp + Show more.
  useLayoutEffect(() => {
    const el = bodyRef.current;
    if (!el || bodyExpanded) return;
    setBodyOverflow(el.scrollHeight > el.clientHeight + 2);
  }, [decision.body, bodyExpanded]);

  useLayoutEffect(() => {
    const el = textareaRef.current;
    if (!el) return;
    el.style.height = "auto";
    el.style.height = `${Math.min(el.scrollHeight, 180)}px`;
  }, [draft.note, editingCustom, showCustomCard]);

  // Keyboard selection while Lightbox is open: Enter picks & closes, Space toggles, 1-9 jumps.
  useEffect(() => {
    if (lightboxIndex === null || visualOptions.length === 0) return;
    const onKeyDown = (event: globalThis.KeyboardEvent) => {
      if (event.metaKey || event.ctrlKey || event.altKey) return;
      if (event.target instanceof HTMLButtonElement) return;
      const current = visualOptions[lightboxIndex];
      if (!current) return;

      if (event.key === "Enter" && interactive) {
        event.preventDefault();
        const alreadySelected = draft.optionIds.includes(current.option.id);
        if (isMulti || !alreadySelected) {
          decisionsStore.toggleOption(threadId, blockKey, decision, current.option.id);
        }
        setLightboxIndex(null);
        return;
      }
      if (event.key === " " && interactive) {
        event.preventDefault();
        decisionsStore.toggleOption(threadId, blockKey, decision, current.option.id);
        return;
      }
      if (/^[1-9]$/.test(event.key)) {
        const target = Number(event.key) - 1;
        if (target < visualOptions.length) {
          event.preventDefault();
          setLightboxIndex(target);
        }
      }
    };
    window.addEventListener("keydown", onKeyDown);
    return () => window.removeEventListener("keydown", onKeyDown);
  }, [lightboxIndex, visualOptions, interactive, draft.optionIds, isMulti, threadId, blockKey, decision]);

  const startEditingCustom = () => {
    snapshotBeforeEdit.current = draft.note;
    setEditingCustom(true);
    requestAnimationFrame(() => {
      const el = textareaRef.current;
      if (!el) return;
      el.focus();
      el.setSelectionRange(el.value.length, el.value.length);
    });
  };

  const commitCustomInput = () => {
    const trimmed = draft.note.trim();
    if (trimmed.length === 0) {
      if (draft.note.length > 0) {
        decisionsStore.clearCustom(threadId, blockKey, decision.id);
      }
      setEditingCustom(false);
      return;
    }
    const kind =
      draft.customKind ?? (hasSelection && !isMulti ? "note" : "custom");
    const clearPresets = decision.mode === "single" && kind === "custom";
    decisionsStore.setNote(threadId, blockKey, decision.id, trimmed, {
      kind,
      clearPresets,
    });
    setEditingCustom(false);
  };

  const onCustomKeyDown = (event: KeyboardEvent<HTMLTextAreaElement>) => {
    if (event.nativeEvent.isComposing) return;
    if (event.key === "Escape") {
      event.preventDefault();
      const previous = snapshotBeforeEdit.current;
      if (previous !== draft.note) {
        decisionsStore.setNote(threadId, blockKey, decision.id, previous);
      }
      setEditingCustom(false);
      textareaRef.current?.blur();
      return;
    }
    if (event.key === "Enter") {
      if (IS_MAC ? event.metaKey : event.ctrlKey) {
        event.preventDefault();
        commitCustomInput();
        decisionsStore.requestSend(threadId);
        return;
      }
      if (!event.shiftKey) {
        event.preventDefault();
        commitCustomInput();
        textareaRef.current?.blur();
      }
    }
  };

  if (settledEntry !== null) {
    const summary = settledEntry.optionLabels.join(", ");
    const thumbSrc =
      settledEntry.thumbnailSrc ??
      decision.options.find(
        (o) => settledEntry.optionIds.includes(o.id) && o.image !== null,
      )?.image?.src ??
      null;
    const thumbResolved = thumbSrc
      ? resolveDecisionImageUrl(thumbSrc, pluginId, threadId)
      : null;

    return (
      <div className="bg-surface-recessed/35 px-3.5 py-2.5">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <div className="flex flex-wrap items-center gap-x-2 gap-y-0.5 text-xs leading-snug">
            <Icon
              name="CircleCheck"
              className="size-3.5 shrink-0 text-success"
              aria-hidden
            />
            {decision.badge ? (
              <span className="inline-flex h-4.5 min-w-4.5 shrink-0 items-center justify-center rounded bg-muted px-1 font-mono text-[10.5px] font-semibold leading-none text-muted-foreground">
                {decision.badge}
              </span>
            ) : null}
            {decision.title ? (
              <span className="text-muted-foreground">{decision.title}:</span>
            ) : null}
            {thumbResolved ? (
              <img
                src={thumbResolved.url}
                alt=""
                referrerPolicy="no-referrer"
                loading="lazy"
                className="size-6 shrink-0 rounded border border-border/80 bg-surface-recessed object-cover"
              />
            ) : null}
            {summary ? (
              <span className="font-medium text-foreground">{summary}</span>
            ) : null}
            {settledEntry.note ? (
              <span
                className={cn(
                  summary ? "text-muted-foreground" : "font-medium text-foreground",
                )}
              >
                {summary ? `— ${settledEntry.note}` : settledEntry.note}
              </span>
            ) : null}
          </div>
          {headerAccessory}
        </div>
      </div>
    );
  }

  const activeLightbox =
    lightboxIndex !== null ? (visualOptions[lightboxIndex] ?? null) : null;
  const activeLightboxSelected = activeLightbox
    ? draft.optionIds.includes(activeLightbox.option.id)
    : false;

  const lightboxStatus = activeLightbox
    ? (() => {
        const opt = activeLightbox.option;
        const name = opt.code ? `${opt.code} · ${opt.label}` : opt.label;
        const pos = `(${lightboxIndex! + 1} / ${visualOptions.length})`;
        if (activeLightboxSelected) return `${name} ${pos} — ✓ Selected`;
        if (interactive && !touch) return `${name} ${pos} — Press Enter to select`;
        return `${name} ${pos}`;
      })()
    : undefined;

  const gridColsClass =
    visualOptions.length === 2 || visualOptions.length === 4
      ? "grid grid-cols-1 gap-2.5 @[460px]:grid-cols-2"
      : "grid grid-cols-1 gap-2.5 @[460px]:grid-cols-2 @[780px]:grid-cols-3";

  return (
    <div className="p-3.5">
      {decision.title || decision.badge || decision.tags.length > 0 || headerAccessory ? (
        <div className="flex min-h-6 items-center justify-between gap-2">
          <div className="flex min-w-0 flex-wrap items-center gap-2">
            {decision.badge ? (
              <span
                className={cn(
                  "inline-flex h-5 min-w-5 shrink-0 items-center justify-center rounded-md px-1.5 font-mono text-[11px] font-semibold leading-none transition-colors",
                  hasAnyStagedSelection
                    ? "bg-primary/15 text-primary"
                    : "bg-muted text-foreground",
                )}
              >
                {decision.badge}
              </span>
            ) : null}
            {decision.title ? (
              // Avoid <h1>-<h6> so host/theme markdown prose heading margins never leak in.
              <div
                role="heading"
                aria-level={4}
                className="text-sm font-semibold leading-[1.375] text-foreground"
              >
                <InlineMarkdown text={decision.title} />
              </div>
            ) : null}
            {decision.tags.map((tag, idx) => (
              <span
                key={`${tag.label}-${idx}`}
                className={cn(
                  "inline-flex items-center rounded-md px-1.5 py-1 text-[11px] font-medium leading-none",
                  tag.tone === "attention"
                    ? "bg-warning/15 text-warning-text"
                    : "bg-muted text-muted-foreground",
                )}
              >
                {tag.label}
              </span>
            ))}
            {isMulti ? (
              <span className="inline-flex items-center rounded-md bg-muted px-1.5 py-1 text-[11px] font-medium leading-none text-muted-foreground">
                Select any
              </span>
            ) : null}
          </div>
          {headerAccessory}
        </div>
      ) : null}

      {decision.body ? (
        <div className={decision.title || decision.badge ? "mt-1.5" : ""}>
          <div
            ref={bodyRef}
            className={cn(
              "text-xs leading-relaxed text-muted-foreground [&_ol]:my-1 [&_p]:my-1 [&_p:first-child]:mt-0 [&_p:last-child]:mb-0 [&_ul]:my-1",
              !bodyExpanded && "line-clamp-3",
            )}
          >
            <Markdown content={decision.body} />
          </div>
          {bodyOverflow || bodyExpanded ? (
            <button
              type="button"
              onClick={() => setBodyExpanded((v) => !v)}
              className="mt-0.5 text-xs font-medium text-muted-foreground transition-colors hover:text-foreground"
            >
              {bodyExpanded ? "Show less" : "Show more"}
            </button>
          ) : null}
        </div>
      ) : null}

      {isVisualGrid ? (
        <div
          className={cn(
            decision.title || decision.badge || decision.body ? "mt-2.5" : "",
          )}
        >
          <div
            role={isMulti ? "group" : "radiogroup"}
            aria-label={decision.title || "Decision options"}
            className="@container"
          >
            <div className={gridColsClass}>
              {visualOptions.map(({ option, resolved }, vIdx) => {
                const selected = draft.optionIds.includes(option.id);
                return (
                  <VisualOptionCard
                    key={option.id}
                    option={option}
                    imageUrl={resolved?.url ?? null}
                    isMulti={isMulti}
                    selected={selected}
                    dimmed={dimUnselected && !selected}
                    emphasizeRecommended={
                      option.recommended && !selected && !hasAnyStagedSelection
                    }
                    interactive={interactive}
                    touch={touch}
                    onToggle={() =>
                      decisionsStore.toggleOption(threadId, blockKey, decision, option.id)
                    }
                    onZoom={() => setLightboxIndex(vIdx)}
                  />
                );
              })}
            </div>
          </div>

          {textOnlyOptions.length > 0 || showCustomCard ? (
            <div className="mt-2 flex flex-col gap-1.5">
              {textOnlyOptions.map((option) => {
                const selected = draft.optionIds.includes(option.id);
                return (
                  <OptionRow
                    key={option.id}
                    option={option}
                    thumbnailUrl={null}
                    isMulti={isMulti}
                    selected={selected}
                    dimmed={dimUnselected && !selected}
                    emphasizeRecommended={
                      option.recommended && !selected && !hasAnyStagedSelection
                    }
                    interactive={interactive}
                    touch={touch}
                    onToggle={() =>
                      decisionsStore.toggleOption(threadId, blockKey, decision, option.id)
                    }
                  />
                );
              })}
              {showCustomCard ? (
                <CustomOptionCard
                  text={draft.note.trim()}
                  isNote={isNoteCard}
                  isMulti={isMulti || isTextOnly || isNoteCard}
                  selected={customSelected}
                  dimmed={dimUnselected && !customSelected && !isNoteCard}
                  interactive={interactive}
                  touch={touch}
                  onToggle={() =>
                    decisionsStore.toggleCustomOption(threadId, blockKey, decision)
                  }
                  onEdit={startEditingCustom}
                  onRemove={() =>
                    decisionsStore.clearCustom(threadId, blockKey, decision.id)
                  }
                />
              ) : null}
            </div>
          ) : null}
        </div>
      ) : decision.options.length > 0 || showCustomCard ? (
        <div
          role={isMulti || isTextOnly ? "group" : "radiogroup"}
          aria-label={decision.title || "Decision options"}
          className={cn(
            "flex flex-col gap-1.5",
            decision.title || decision.badge || decision.body ? "mt-2.5" : "",
          )}
        >
          {decision.options.map((option) => {
            const selected = draft.optionIds.includes(option.id);
            const singleImageIdx = option.image
              ? visualOptions.findIndex((v) => v.option.id === option.id)
              : -1;
            const thumbnailUrl =
              singleImageIdx >= 0
                ? (visualOptions[singleImageIdx]?.resolved?.url ?? null)
                : null;
            return (
              <OptionRow
                key={option.id}
                option={option}
                thumbnailUrl={thumbnailUrl}
                isMulti={isMulti}
                selected={selected}
                dimmed={dimUnselected && !selected}
                emphasizeRecommended={
                  option.recommended && !selected && !hasAnyStagedSelection
                }
                interactive={interactive}
                touch={touch}
                onToggle={() =>
                  decisionsStore.toggleOption(threadId, blockKey, decision, option.id)
                }
                onZoom={
                  singleImageIdx >= 0
                    ? () => setLightboxIndex(singleImageIdx)
                    : undefined
                }
              />
            );
          })}
          {showCustomCard ? (
            <CustomOptionCard
              text={draft.note.trim()}
              isNote={isNoteCard}
              isMulti={isMulti || isTextOnly || isNoteCard}
              selected={customSelected}
              dimmed={dimUnselected && !customSelected && !isNoteCard}
              interactive={interactive}
              touch={touch}
              onToggle={() =>
                decisionsStore.toggleCustomOption(threadId, blockKey, decision)
              }
              onEdit={startEditingCustom}
              onRemove={() =>
                decisionsStore.clearCustom(threadId, blockKey, decision.id)
              }
            />
          ) : null}
        </div>
      ) : null}

      {interactive && !showCustomCard ? (
        isTextOnly || editingCustom || hasCustomText ? (
          <div
            className={cn(
              "flex items-start gap-2 rounded-lg border transition-colors",
              isTextOnly
                ? "mt-2.5 border-border bg-background px-3 py-2 focus-within:border-primary/60 focus-within:ring-1 focus-within:ring-primary/20"
                : "mt-2 border-primary/45 bg-background px-2.5 py-1.5 ring-1 ring-primary/15",
            )}
          >
            <span aria-hidden className="flex h-5 shrink-0 items-center">
              <Icon
                name="Edit"
                className="size-3.5 text-muted-foreground"
                aria-hidden
              />
            </span>
            <textarea
              ref={textareaRef}
              rows={1}
              aria-label={
                decision.title
                  ? `Note or custom answer for ${decision.title}`
                  : "Note or custom answer"
              }
              maxLength={4000}
              value={draft.note}
              placeholder={
                decision.placeholder ??
                (isTextOnly
                  ? "Type your answer…"
                  : hasSelection
                    ? "Add a note (optional)…"
                    : "Or write a custom answer…")
              }
              onFocus={() => {
                if (!editingCustom) {
                  snapshotBeforeEdit.current = draft.note;
                  setEditingCustom(true);
                }
              }}
              onBlur={commitCustomInput}
              onChange={(event) => {
                if (!editingCustom) setEditingCustom(true);
                const kind =
                  draft.customKind ?? (hasSelection && !isMulti ? "note" : "custom");
                decisionsStore.setNote(
                  threadId,
                  blockKey,
                  decision.id,
                  event.target.value,
                  { kind },
                );
              }}
              onKeyDown={onCustomKeyDown}
              className={cn(
                "min-w-0 flex-1 resize-none bg-transparent text-foreground outline-none placeholder:text-muted-foreground",
                touch ? "text-base leading-6" : "text-xs leading-5",
              )}
            />
            {draft.note.length > 0 ? (
              <button
                type="button"
                aria-label="Clear note"
                onMouseDown={(event) => event.preventDefault()}
                onClick={() => {
                  decisionsStore.clearCustom(threadId, blockKey, decision.id);
                  textareaRef.current?.focus();
                }}
                className="grid size-5 shrink-0 place-items-center rounded text-muted-foreground transition-colors hover:bg-accent hover:text-foreground"
              >
                <Icon name="X" className="size-3" aria-hidden />
              </button>
            ) : null}
          </div>
        ) : (
          <button
            type="button"
            onClick={startEditingCustom}
            className="mt-2 inline-flex items-center gap-1.5 rounded-md px-1 py-0.5 text-xs leading-snug text-muted-foreground transition-colors hover:bg-accent/70 hover:text-foreground"
          >
            <Icon name="Edit" className="size-3 shrink-0" aria-hidden />
            <span>
              {decision.placeholder ??
                (hasSelection ? "Add note…" : "Add custom answer…")}
            </span>
          </button>
        )
      ) : null}

      {activeLightbox ? (
        <ImageLightbox
          isOpen
          imageSrc={activeLightbox.resolved?.url ?? null}
          imageAlt={activeLightbox.option.image.alt || activeLightbox.option.label}
          title={
            decision.title
              ? `${decision.title} — ${activeLightbox.option.label}`
              : activeLightbox.option.label
          }
          hasMultipleImages={visualOptions.length > 1}
          previousDisabled={false}
          nextDisabled={false}
          navigationStatus={lightboxStatus}
          onClose={() => setLightboxIndex(null)}
          onNext={() =>
            setLightboxIndex((prev) =>
              prev === null ? 0 : (prev + 1) % visualOptions.length,
            )
          }
          onPrevious={() =>
            setLightboxIndex((prev) =>
              prev === null
                ? 0
                : (prev - 1 + visualOptions.length) % visualOptions.length,
            )
          }
        />
      ) : null}
    </div>
  );
}

function CustomOptionCard({
  text,
  isNote,
  isMulti,
  selected,
  dimmed,
  interactive,
  touch,
  onToggle,
  onEdit,
  onRemove,
}: {
  text: string;
  isNote: boolean;
  isMulti: boolean;
  selected: boolean;
  dimmed: boolean;
  interactive: boolean;
  touch: boolean;
  onToggle: () => void;
  onEdit: () => void;
  onRemove: () => void;
}) {
  return (
    <div
      role={isMulti ? "checkbox" : "radio"}
      aria-checked={selected}
      aria-disabled={!interactive || undefined}
      tabIndex={interactive ? 0 : -1}
      data-custom-option-card=""
      onClick={() => {
        if (interactive) onToggle();
      }}
      onKeyDown={(event) => {
        if (!interactive) return;
        if (event.key === " " || event.key === "Enter") {
          event.preventDefault();
          onToggle();
        }
      }}
      className={cn(
        "group flex items-start gap-2.5 rounded-lg border px-3 text-left text-sm leading-[1.375] transition-all outline-none",
        touch ? "min-h-11 py-2.5" : "py-2",
        interactive
          ? "cursor-pointer focus-visible:ring-2 focus-visible:ring-ring"
          : "cursor-default opacity-80",
        selected
          ? "border-primary/50 bg-primary/10 ring-1 ring-primary/15"
          : interactive
            ? "border-border/80 bg-background hover:border-border hover:bg-accent/60"
            : "border-border/70 bg-background/60",
        dimmed && "opacity-55 hover:opacity-100",
      )}
    >
      <span aria-hidden className="flex h-[1.375em] shrink-0 items-center">
        <span
          className={cn(
            "flex size-4 items-center justify-center border transition-colors",
            isMulti ? "rounded-[4px]" : "rounded-full",
            selected
              ? "border-primary bg-primary text-primary-foreground"
              : "border-input bg-background group-hover:border-foreground/40",
          )}
        >
          {selected ? (
            isMulti ? (
              <Icon name="Check" className="size-3" />
            ) : (
              <span className="size-1.5 rounded-full bg-primary-foreground" />
            )
          ) : null}
        </span>
      </span>

      <div className="min-w-0 flex-1 leading-[1.375]">
        <span
          className={cn(
            "mr-2 inline-block align-baseline font-mono text-xs font-semibold leading-none",
            selected ? "text-primary" : "text-muted-foreground",
          )}
        >
          {isNote ? "Note" : "Custom"}
        </span>
        <span className="whitespace-pre-wrap break-words font-medium text-foreground">
          {text}
        </span>
      </div>

      {interactive ? (
        <div className="flex h-[1.375em] shrink-0 items-center gap-0.5">
          <button
            type="button"
            aria-label="Edit custom answer"
            title="Edit"
            onClick={(event) => {
              event.stopPropagation();
              onEdit();
            }}
            className="grid size-6 place-items-center rounded-md text-muted-foreground transition-colors hover:bg-accent hover:text-foreground"
          >
            <Icon name="Edit" className="size-3" aria-hidden />
          </button>
          <button
            type="button"
            aria-label="Remove custom answer"
            title="Remove"
            onClick={(event) => {
              event.stopPropagation();
              onRemove();
            }}
            className="grid size-6 place-items-center rounded-md text-muted-foreground transition-colors hover:bg-accent hover:text-foreground"
          >
            <Icon name="X" className="size-3" aria-hidden />
          </button>
        </div>
      ) : null}
    </div>
  );
}

function OptionRow({
  option,
  thumbnailUrl,
  isMulti,
  selected,
  dimmed,
  emphasizeRecommended,
  interactive,
  touch,
  onToggle,
  onZoom,
}: {
  option: DecisionOption;
  thumbnailUrl: string | null;
  isMulti: boolean;
  selected: boolean;
  dimmed: boolean;
  emphasizeRecommended: boolean;
  interactive: boolean;
  touch: boolean;
  onToggle: () => void;
  onZoom?: () => void;
}) {
  return (
    <div
      role={isMulti ? "checkbox" : "radio"}
      aria-checked={selected}
      aria-disabled={!interactive || undefined}
      tabIndex={interactive ? 0 : -1}
      onClick={(event) => {
        if (!interactive) return;
        if ((event.target as HTMLElement).closest("a, button")) return;
        onToggle();
      }}
      onKeyDown={(event) => {
        if (!interactive) return;
        if (event.key === " " || event.key === "Enter") {
          event.preventDefault();
          onToggle();
        }
      }}
      className={cn(
        "group flex items-start gap-2.5 rounded-lg border px-3 text-left text-sm leading-[1.375] transition-all outline-none",
        touch ? "min-h-11 py-2.5" : "py-2",
        interactive
          ? "cursor-pointer focus-visible:ring-2 focus-visible:ring-ring"
          : "cursor-default opacity-80",
        selected
          ? "border-primary/50 bg-primary/10 ring-1 ring-primary/15"
          : emphasizeRecommended
            ? "border-border/80 border-l-2 border-l-primary/55 bg-primary/[0.03] hover:border-border hover:bg-accent/60"
            : interactive
              ? "border-border/80 bg-background hover:border-border hover:bg-accent/60"
              : "border-border/70 bg-background/60",
        dimmed && "opacity-55 hover:opacity-100",
      )}
    >
      {/* Match the first line's exact 1.375em box so radio/checkbox stays centered at any theme font scale. */}
      <span aria-hidden className="flex h-[1.375em] shrink-0 items-center">
        <span
          className={cn(
            "flex size-4 items-center justify-center border transition-colors",
            isMulti ? "rounded-[4px]" : "rounded-full",
            selected
              ? "border-primary bg-primary text-primary-foreground"
              : "border-input bg-background group-hover:border-foreground/40",
          )}
        >
          {selected ? (
            isMulti ? (
              <Icon name="Check" className="size-3" />
            ) : (
              <span className="size-1.5 rounded-full bg-primary-foreground" />
            )
          ) : null}
        </span>
      </span>

      <div className="min-w-0 flex-1">
        <div className="flex flex-wrap items-center gap-x-2 gap-y-1">
          {option.code ? (
            <span
              className={cn(
                "font-mono text-xs font-semibold leading-none",
                selected ? "text-primary" : "text-muted-foreground",
              )}
            >
              {option.code}
            </span>
          ) : null}
          <span className="font-medium leading-[1.375] text-foreground">
            <InlineMarkdown text={option.label} />
          </span>
          {option.recommended ? (
            <span className="ml-auto inline-flex shrink-0 items-center rounded-full bg-primary/10 px-2 py-0.5 text-[11px] font-medium leading-none text-primary">
              Recommended
            </span>
          ) : null}
        </div>
        {option.description ? (
          <div className="mt-1 whitespace-pre-line text-xs leading-snug text-muted-foreground">
            <InlineMarkdown text={option.description} />
          </div>
        ) : null}
        <TradeoffList pros={option.pros} cons={option.cons} />
        {thumbnailUrl ? (
          <button
            type="button"
            aria-label={`Inspect ${option.image?.alt || option.label}`}
            onClick={(event) => {
              event.stopPropagation();
              onZoom?.();
            }}
            className="mt-2 block max-w-xs overflow-hidden rounded-lg border border-border/70 bg-surface-recessed/70 p-1 cursor-zoom-in transition-colors hover:border-border"
          >
            <img
              src={thumbnailUrl}
              alt={option.image?.alt || option.label}
              referrerPolicy="no-referrer"
              loading="lazy"
              decoding="async"
              className="max-h-36 w-auto rounded object-contain"
            />
          </button>
        ) : null}
      </div>
    </div>
  );
}

function SourceToggleButton({
  active,
  touch,
  onToggle,
}: {
  active: boolean;
  touch: boolean;
  onToggle: () => void;
}) {
  const label = active ? "Hide source" : "Show source";
  return (
    <button
      type="button"
      aria-pressed={active}
      aria-label={label}
      title={label}
      onClick={onToggle}
      className={cn(
        "grid size-6 shrink-0 place-items-center rounded-md transition-all",
        active
          ? "bg-accent text-foreground opacity-100"
          : cn(
              "text-muted-foreground hover:bg-accent hover:text-foreground",
              !touch &&
                "opacity-0 group-hover/block:opacity-100 focus-visible:opacity-100",
            ),
      )}
    >
      <Icon name="Code" className="size-3.5" aria-hidden />
    </button>
  );
}
