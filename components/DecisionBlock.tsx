import {
  useEffect,
  useMemo,
  useRef,
  useState,
  useSyncExternalStore,
  type KeyboardEvent,
} from "react";
import {
  Markdown,
  experimental_usePluginId,
  useComposers,
  type ExperimentalCodeFenceRendererProps,
} from "@get-bb/plugin-sdk/app";
import type { SelectionEntry } from "../contract";
import { Icon } from "@/components/ui/icon";
import { usePointerCoarse } from "@/components/ui/hooks/use-pointer-coarse";
import { cn } from "@/lib/utils";
import { isDraftPopulated } from "../lib/format";
import { parseDecisionsBlock, type DecisionItem, type DecisionOption } from "../lib/parser";
import { decisionsStore, recommendedIdsFor } from "../lib/store";
import { InlineMarkdown } from "./InlineMarkdown";
import { useThreadSubmissions } from "./useThreadSubmissions";

const IS_MAC = typeof navigator !== "undefined" && /Mac|iPhone|iPad/i.test(navigator.platform);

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
    return (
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
          {decisions.map((decision) => (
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
              ) : null}
            </div>
          ))}
        </div>
      </div>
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

  // Settled compact receipt view when all decisions in this block are answered.
  if (allSubmitted && !editing) {
    return (
      <div
        ref={containerRef}
        data-decision-block={blockKey}
        className="my-2.5 text-sm leading-snug"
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
                onToggle={() => setShowSource((v) => !v)}
              />
            </div>
          </div>

          <div className="mt-2 flex flex-col gap-1.5">
            {decisions.map((decision) => {
              const entry = submittedByDecision.get(decision.id);
              if (!entry) return null;
              const summary = entry.optionLabels.join(", ");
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

  return (
    <div
      ref={containerRef}
      data-decision-block={blockKey}
      className="my-2.5 text-sm leading-snug"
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
}

function DecisionSection({
  threadId,
  blockKey,
  decision,
  draft,
  settledEntry,
  interactive,
  touch,
  headerAccessory,
}: {
  threadId: string;
  blockKey: string;
  decision: DecisionItem;
  draft: { optionIds: string[]; note: string };
  settledEntry: SelectionEntry | null;
  interactive: boolean;
  touch: boolean;
  headerAccessory: React.ReactNode;
}) {
  const hasSelection = draft.optionIds.length > 0;
  const hasNote = draft.note.trim().length > 0;
  const isMulti = decision.mode === "multi";
  const isTextOnly = decision.mode === "text";

  const onNoteKeyDown = (event: KeyboardEvent<HTMLInputElement>) => {
    if (
      event.key === "Enter" &&
      !event.nativeEvent.isComposing &&
      (IS_MAC ? event.metaKey : event.ctrlKey)
    ) {
      event.preventDefault();
      decisionsStore.requestSend(threadId);
    }
  };

  if (settledEntry !== null) {
    const summary = settledEntry.optionLabels.join(", ");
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

  return (
    <div className="p-3.5">
      {decision.title || decision.badge || headerAccessory ? (
        <div className="flex min-h-6 items-center justify-between gap-2">
          <div className="flex min-w-0 flex-wrap items-center gap-2">
            {decision.badge ? (
              <span className="inline-flex h-5 min-w-5 shrink-0 items-center justify-center rounded-md bg-muted px-1.5 font-mono text-[11px] font-semibold leading-none text-foreground">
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
        <div
          className={cn(
            "text-xs leading-relaxed text-muted-foreground [&_ol]:my-1 [&_p]:my-1 [&_p:first-child]:mt-0 [&_p:last-child]:mb-0 [&_ul]:my-1",
            decision.title || decision.badge ? "mt-1.5" : "",
          )}
        >
          <Markdown content={decision.body} />
        </div>
      ) : null}

      {decision.options.length > 0 ? (
        <div
          role={isMulti ? "group" : "radiogroup"}
          aria-label={decision.title || "Decision options"}
          className={cn(
            "flex flex-col gap-1.5",
            decision.title || decision.badge || decision.body ? "mt-2.5" : "",
          )}
        >
          {decision.options.map((option) => (
            <OptionRow
              key={option.id}
              option={option}
              isMulti={isMulti}
              selected={draft.optionIds.includes(option.id)}
              interactive={interactive}
              touch={touch}
              onToggle={() =>
                decisionsStore.toggleOption(threadId, blockKey, decision, option.id)
              }
            />
          ))}
        </div>
      ) : null}

      {interactive ? (
        <div
          className={cn(
            "flex items-center gap-2 rounded-lg border transition-colors",
            isTextOnly
              ? "mt-2.5 border-border bg-background px-3 py-2 focus-within:border-primary/60 focus-within:ring-1 focus-within:ring-primary/20"
              : cn(
                  "mt-2 px-2.5 py-1.5",
                  hasNote
                    ? "border-primary/45 bg-background"
                    : "border-transparent bg-surface-recessed/60 hover:bg-surface-recessed focus-within:border-border focus-within:bg-background",
                ),
          )}
        >
          <Icon
            name="Edit"
            className="size-3.5 shrink-0 text-muted-foreground"
            aria-hidden
          />
          <input
            type="text"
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
            onChange={(event) =>
              decisionsStore.setNote(threadId, blockKey, decision.id, event.target.value)
            }
            onKeyDown={onNoteKeyDown}
            className={cn(
              "min-w-0 flex-1 bg-transparent text-foreground outline-none placeholder:text-muted-foreground",
              touch ? "text-base leading-6" : "text-xs leading-5",
            )}
          />
          {draft.note.length > 0 ? (
            <button
              type="button"
              aria-label="Clear note"
              onClick={() => decisionsStore.setNote(threadId, blockKey, decision.id, "")}
              className="grid size-5 shrink-0 place-items-center rounded text-muted-foreground transition-colors hover:bg-accent hover:text-foreground"
            >
              <Icon name="X" className="size-3" aria-hidden />
            </button>
          ) : null}
        </div>
      ) : null}
    </div>
  );
}

function OptionRow({
  option,
  isMulti,
  selected,
  interactive,
  touch,
  onToggle,
}: {
  option: DecisionOption;
  isMulti: boolean;
  selected: boolean;
  interactive: boolean;
  touch: boolean;
  onToggle: () => void;
}) {
  return (
    <div
      role={isMulti ? "checkbox" : "radio"}
      aria-checked={selected}
      aria-disabled={!interactive || undefined}
      tabIndex={interactive ? 0 : -1}
      onClick={(event) => {
        if (!interactive) return;
        if ((event.target as HTMLElement).closest("a")) return;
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
        "group flex items-start gap-2.5 rounded-lg border px-3 text-left text-sm leading-[1.375] transition-colors outline-none",
        touch ? "min-h-11 py-2.5" : "py-2",
        interactive
          ? "cursor-pointer focus-visible:ring-2 focus-visible:ring-ring"
          : "cursor-default opacity-80",
        selected
          ? "border-primary/50 bg-primary/10 ring-1 ring-primary/15"
          : interactive
            ? "border-border/80 bg-background hover:border-border hover:bg-accent/60"
            : "border-border/70 bg-background/60",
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
            <span className="inline-flex items-center rounded-full bg-primary/10 px-2 py-0.5 text-[11px] font-medium leading-none text-primary">
              Recommended
            </span>
          ) : null}
        </div>
        {option.description ? (
          <div className="mt-1 whitespace-pre-line text-xs leading-snug text-muted-foreground">
            <InlineMarkdown text={option.description} />
          </div>
        ) : null}
      </div>
    </div>
  );
}

function SourceToggleButton({
  active,
  onToggle,
}: {
  active: boolean;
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
        "grid size-6 shrink-0 place-items-center rounded-md transition-colors",
        active
          ? "bg-accent text-foreground"
          : "text-muted-foreground hover:bg-accent hover:text-foreground",
      )}
    >
      <Icon name="Code" className="size-3.5" aria-hidden />
    </button>
  );
}
