import { useCallback, useEffect, useState, useSyncExternalStore } from "react";
import {
  experimental_showErrorToast,
  useComposer,
  useRpc,
  useSdk,
} from "@get-bb/plugin-sdk/app";
import type { rpcContract } from "../contract";
import { Icon } from "@/components/ui/icon";
import { cn } from "@/lib/utils";
import { formatChipLabel, formatDecisionsMessage } from "../lib/format";
import { decisionsStore } from "../lib/store";

const IS_MAC = typeof navigator !== "undefined" && /Mac|iPhone|iPad/i.test(navigator.platform);

/** Whether ⌘ (macOS) or Ctrl (elsewhere) is held down right now. */
function useModifierHeld(): boolean {
  const [held, setHeld] = useState(false);
  useEffect(() => {
    const update = (event: KeyboardEvent) => {
      setHeld(IS_MAC ? event.metaKey : event.ctrlKey);
    };
    const reset = () => setHeld(false);
    window.addEventListener("keydown", update, true);
    window.addEventListener("keyup", update, true);
    window.addEventListener("blur", reset);
    document.addEventListener("visibilitychange", reset);
    return () => {
      window.removeEventListener("keydown", update, true);
      window.removeEventListener("keyup", update, true);
      window.removeEventListener("blur", reset);
      document.removeEventListener("visibilitychange", reset);
    };
  }, []);
  return held;
}

/**
 * Sticky staging bar rendered directly above the thread composer whenever
 * the user has one or more unsent decisions staged across any blocks in the thread.
 */
export function DecisionsBanner() {
  const composer = useComposer();
  const sdk = useSdk();
  const rpc = useRpc<typeof rpcContract>();
  const modifierHeld = useModifierHeld();
  const [sending, setSending] = useState(false);

  const threadId = composer.scope.kind === "thread" ? composer.scope.threadId : null;

  useSyncExternalStore(
    decisionsStore.subscribe,
    decisionsStore.getVersion,
    decisionsStore.getVersion,
  );

  // When decisions were inserted into the composer, mark their blocks answered once sent.
  useEffect(() => {
    if (!threadId) return;
    return composer.onSubmitted(() => {
      const pending = decisionsStore.consumePendingComposerCommit(threadId);
      if (!pending || pending.blocks.length === 0) return;
      const now = new Date().toISOString();
      decisionsStore.applySubmitted(threadId, pending.blocks, now);
      void rpc
        .call("submissions_save", { threadId, blocks: pending.blocks })
        .catch(() => {});
    });
  }, [composer, rpc, threadId]);

  const stagedItems = threadId ? decisionsStore.getStagedItems(threadId) : [];

  const insertIntoComposer = useCallback(() => {
    if (!threadId) return;
    const current = decisionsStore.getStagedItems(threadId);
    if (current.length === 0) return;
    const text = formatDecisionsMessage(current);
    const grouped = decisionsStore.groupStagedByBlock(threadId, current);
    if (composer.isEmpty) {
      composer.replace({ text, mentions: [] });
    } else {
      composer.insert(text, { at: "end", block: true });
    }
    decisionsStore.setPendingComposerCommit(threadId, grouped);
    composer.focus();
  }, [composer, threadId]);

  const sendDecisions = useCallback(
    async (mode: "queue-if-active" | "steer-if-supported") => {
      if (!threadId || sending) return;
      const current = decisionsStore.getStagedItems(threadId);
      if (current.length === 0) return;

      const text = formatDecisionsMessage(current);
      const grouped = decisionsStore.groupStagedByBlock(threadId, current);
      const selection = composer.selection;

      setSending(true);
      try {
        await sdk.threads.send({
          threadId,
          input: [{ type: "text", text, mentions: [] }],
          mode,
          ...(selection?.model ? { model: selection.model } : {}),
          ...(selection?.reasoningLevel ? { reasoningLevel: selection.reasoningLevel } : {}),
          ...(selection?.serviceTier ? { serviceTier: selection.serviceTier } : {}),
          ...(selection?.permissionMode ? { permissionMode: selection.permissionMode } : {}),
        } as Parameters<typeof sdk.threads.send>[0]);

        const optimisticAt = new Date().toISOString();
        decisionsStore.applySubmitted(threadId, grouped, optimisticAt);

        void rpc
          .call("submissions_save", { threadId, blocks: grouped })
          .catch(() => {});
      } catch (error) {
        experimental_showErrorToast({
          error,
          fallbackMessage: "Couldn't send decisions",
        });
      } finally {
        setSending(false);
      }
    },
    [composer, rpc, sdk, sending, threadId],
  );

  // Allow ⌘Enter / Ctrl+Enter inside a decision card note field to send (or queue while running).
  useEffect(() => {
    if (!threadId) return;
    return decisionsStore.onSendRequested(threadId, () => {
      void sendDecisions("queue-if-active");
    });
  }, [threadId, sendDecisions]);

  if (!threadId || stagedItems.length === 0) return null;

  const queueMode = composer.isRunning && modifierHeld;
  const countSuffix = stagedItems.length > 1 ? ` ${stagedItems.length}` : "";

  const { totalInScope, remainingRecommendedCount, scopeMessageIds } =
    decisionsStore.getScopeStats(threadId, stagedItems);

  const countLabel =
    totalInScope > 1
      ? `${stagedItems.length} of ${totalInScope} decided`
      : stagedItems.length === 1
        ? "1 decision"
        : `${stagedItems.length} decisions`;

  return (
    <div
      role="region"
      aria-label="Staged decisions"
      data-decisions-banner=""
      className="mb-2 flex flex-wrap items-center justify-between gap-2 rounded-xl border border-border bg-card px-3 py-2 text-foreground shadow-sm"
    >
      <div className="flex min-w-0 flex-1 flex-wrap items-center gap-1.5">
        <span className="inline-flex shrink-0 items-center gap-1.5 pr-1 text-xs font-medium leading-none text-muted-foreground">
          <Icon name="ListTodo" className="size-3.5 shrink-0 text-primary" aria-hidden />
          <span>{countLabel}</span>
        </span>

        {stagedItems.map((item) => {
          const chipLabel = formatChipLabel(item);
          return (
            <span
              key={`${item.blockKey}:${item.decision.id}`}
              className="inline-flex max-w-[14rem] items-center gap-0.5 rounded-md border border-border/80 bg-surface-recessed/70 pl-2 pr-0.5 text-xs leading-snug text-foreground"
            >
              <button
                type="button"
                onClick={() => decisionsStore.scrollToBlock(threadId, item.blockKey)}
                title={item.decision.rawTitle || chipLabel}
                className="truncate py-0.5 text-left leading-snug transition-colors hover:text-primary"
              >
                {chipLabel}
              </button>
              <button
                type="button"
                aria-label={`Remove ${chipLabel}`}
                onClick={() =>
                  decisionsStore.clearDecisionDraft(
                    threadId,
                    item.blockKey,
                    item.decision.id,
                  )
                }
                className="grid size-5 shrink-0 place-items-center rounded text-muted-foreground transition-colors hover:bg-accent hover:text-foreground"
              >
                <Icon name="X" className="size-3" aria-hidden />
              </button>
            </span>
          );
        })}

        {remainingRecommendedCount > 0 ? (
          <button
            type="button"
            onClick={() =>
              decisionsStore.pickRecommendedForMessages(threadId, scopeMessageIds)
            }
            className="inline-flex min-h-6 shrink-0 items-center gap-1 rounded-md border border-primary/30 bg-primary/10 px-2 py-0.5 text-xs font-medium leading-none text-primary transition-colors hover:bg-primary/15"
          >
            <Icon name="Check" className="size-3 shrink-0" aria-hidden />
            <span>+{remainingRecommendedCount} recommended</span>
          </button>
        ) : null}
      </div>

      <div className="flex shrink-0 items-center gap-1.5">
        <button
          type="button"
          disabled={sending}
          onClick={() => decisionsStore.clearThreadDrafts(threadId)}
          className="inline-flex min-h-7 items-center rounded-lg px-2 py-1 text-xs leading-none text-muted-foreground transition-colors hover:bg-accent hover:text-foreground disabled:opacity-40"
        >
          Clear
        </button>

        <button
          type="button"
          disabled={sending}
          title="Put decisions into the composer to edit or add text"
          onClick={insertIntoComposer}
          className="inline-flex min-h-7 items-center gap-1 rounded-lg border border-border bg-background px-2.5 py-1 text-xs font-medium leading-none text-foreground transition-colors hover:bg-accent disabled:opacity-40"
        >
          <Icon name="ArrowDown" className="size-3.5 shrink-0" aria-hidden />
          <span className="hidden sm:inline">Composer</span>
        </button>

        <button
          type="button"
          disabled={sending}
          title={
            queueMode
              ? "Queue decisions after the current run"
              : composer.isRunning
                ? `Send decisions (hold ${IS_MAC ? "⌘" : "Ctrl"} to queue after the current run)`
                : "Send decisions"
          }
          onClick={(event) => {
            const shouldQueue =
              composer.isRunning &&
              (modifierHeld || (IS_MAC ? event.metaKey : event.ctrlKey));
            const mode = composer.isRunning
              ? shouldQueue
                ? "queue-if-active"
                : "steer-if-supported"
              : "queue-if-active";
            void sendDecisions(mode);
          }}
          className={cn(
            "inline-flex min-h-7 items-center gap-1 rounded-lg bg-primary px-3 py-1 text-xs font-medium leading-none text-primary-foreground transition-opacity hover:opacity-90 disabled:opacity-40",
          )}
        >
          <Icon
            name={queueMode ? "ListEnd" : "ArrowUp"}
            className={cn("size-3.5 shrink-0", queueMode && "-scale-x-100")}
            aria-hidden
          />
          <span>
            {sending
              ? queueMode
                ? "Queueing…"
                : "Sending…"
              : queueMode
                ? `Queue${countSuffix}`
                : `Send${countSuffix}`}
          </span>
        </button>
      </div>
    </div>
  );
}
