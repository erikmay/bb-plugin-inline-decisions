import { useCallback, useEffect, useRef } from "react";
import {
  useRealtime,
  useRealtimeConnectionState,
  useRpc,
} from "@get-bb/plugin-sdk/app";
import type { rpcContract } from "../contract";
import { SUBMISSIONS_CHANGED_CHANNEL } from "../lib/constants";
import { decisionsStore } from "../lib/store";

const FRESHNESS_MS = 2_000;

/** Share concurrent fetches across blocks mounting in the same message. */
const inFlightLoads = new Map<string, Promise<void>>();
const lastLoadedAt = new Map<string, number>();

export function resetThreadSubmissionsCacheForTests() {
  inFlightLoads.clear();
  lastLoadedAt.clear();
}

/**
 * Keeps server-persisted answered receipts for `threadId` loaded and live-synced
 * via realtime signals and reconnect reconciliation.
 */
export function useThreadSubmissions(threadId: string | null) {
  const rpc = useRpc<typeof rpcContract>();
  const connectionState = useRealtimeConnectionState();
  const hadConnected = useRef(false);

  const fetchSubmissions = useCallback(
    (force: boolean) => {
      if (!threadId) return;
      if (inFlightLoads.has(threadId)) return;
      const loadedAt = lastLoadedAt.get(threadId);
      if (!force && loadedAt !== undefined && Date.now() - loadedAt < FRESHNESS_MS) {
        return;
      }
      const expectedGeneration = decisionsStore.getSubmissionsGeneration(threadId);
      const promise = rpc
        .call("submissions_list", { threadId })
        .then(({ submissions }) => {
          lastLoadedAt.set(threadId, Date.now());
          decisionsStore.setSubmissions(threadId, submissions, expectedGeneration);
        })
        .catch(() => {
          // Leave existing state intact; next realtime signal or reconnect retries.
        })
        .finally(() => {
          if (inFlightLoads.get(threadId) === promise) {
            inFlightLoads.delete(threadId);
          }
        });
      inFlightLoads.set(threadId, promise);
    },
    [rpc, threadId],
  );

  useEffect(() => {
    fetchSubmissions(false);
  }, [fetchSubmissions]);

  useRealtime(
    SUBMISSIONS_CHANGED_CHANNEL,
    useCallback(
      (payload: unknown) => {
        if (!threadId) return;
        const targetThreadId =
          payload && typeof payload === "object" && "threadId" in payload
            ? (payload as { threadId?: unknown }).threadId
            : null;
        if (targetThreadId === null || targetThreadId === threadId) {
          fetchSubmissions(true);
        }
      },
      [threadId, fetchSubmissions],
    ),
  );

  // Reconcile durable state on subsequent transitions back to "connected".
  useEffect(() => {
    if (connectionState === "connected") {
      if (hadConnected.current) {
        fetchSubmissions(true);
      }
      hadConnected.current = true;
    }
  }, [connectionState, fetchSubmissions]);
}
