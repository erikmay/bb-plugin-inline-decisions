// Decisions — backend.
//
// Persists answered decision receipts per thread/block in plugin SQLite so
// settled cards survive reloads, timeline windowing, and multi-device views.
import type { BbPluginApi } from "@get-bb/plugin-sdk"
import {
  SUBMISSIONS_CHANGED_CHANNEL,
  extractContract,
  rpcContract,
  selectionEntrySchema,
  type SelectionEntry,
  type SubmittedBlock
} from "./contract"
import { EXTRACT_RPC_METHOD, extractDecisionBlocks } from "./lib/extract"
import { createMediaRouteHandler } from "./lib/media-server"
import { z } from "zod"

const selectionsArraySchema = z.array(selectionEntrySchema)

interface SubmissionRow {
  block_key: string
  submitted_at: string
  selections_json: string
}

function mergeSelections(existing: readonly SelectionEntry[], incoming: readonly SelectionEntry[]): SelectionEntry[] {
  const byId = new Map<string, SelectionEntry>()
  for (const entry of existing) byId.set(entry.decisionId, entry)
  for (const entry of incoming) byId.set(entry.decisionId, entry)
  return [...byId.values()]
}

export default async function plugin(bb: BbPluginApi) {
  const db = bb.storage.database()

  bb.storage.migrate(db, [
    `CREATE TABLE IF NOT EXISTS decision_submissions (
      thread_id TEXT NOT NULL,
      block_key TEXT NOT NULL,
      submitted_at TEXT NOT NULL,
      selections_json TEXT NOT NULL,
      PRIMARY KEY (thread_id, block_key)
    )`,
    `CREATE INDEX IF NOT EXISTS idx_decision_submissions_thread
      ON decision_submissions (thread_id)`
  ])

  const listStmt = db.prepare<[string], SubmissionRow>(
    `SELECT block_key, submitted_at, selections_json
     FROM decision_submissions
     WHERE thread_id = ?`
  )

  const getStmt = db.prepare<[string, string], SubmissionRow>(
    `SELECT block_key, submitted_at, selections_json
     FROM decision_submissions
     WHERE thread_id = ? AND block_key = ?`
  )

  const upsertStmt = db.prepare<[string, string, string, string]>(
    `INSERT INTO decision_submissions (thread_id, block_key, submitted_at, selections_json)
     VALUES (?, ?, ?, ?)
     ON CONFLICT (thread_id, block_key) DO UPDATE SET
       submitted_at = excluded.submitted_at,
       selections_json = excluded.selections_json`
  )

  const deleteBlockStmt = db.prepare<[string, string]>(`DELETE FROM decision_submissions WHERE thread_id = ? AND block_key = ?`)

  const deleteThreadStmt = db.prepare<[string]>(`DELETE FROM decision_submissions WHERE thread_id = ?`)

  const saveBatch = db.transaction(
    (
      threadId: string,
      blocks: ReadonlyArray<{
        blockKey: string
        selections: SelectionEntry[]
        replace?: boolean
      }>,
      submittedAt: string
    ) => {
      for (const block of blocks) {
        let existingSelections: SelectionEntry[] = []
        if (!block.replace) {
          const existingRow = getStmt.get(threadId, block.blockKey)
          if (existingRow) {
            try {
              const parsed = selectionsArraySchema.safeParse(JSON.parse(existingRow.selections_json))
              if (parsed.success) existingSelections = parsed.data
            } catch {
              // Corrupt historical row: overwrite cleanly with new selections.
            }
          }
        }
        const merged = block.replace ? [...block.selections] : mergeSelections(existingSelections, block.selections)
        upsertStmt.run(threadId, block.blockKey, submittedAt, JSON.stringify(merged))
      }
    }
  )

  bb.rpc.register(rpcContract, {
    submissions_list({ threadId }) {
      const rows = listStmt.all(threadId)
      const submissions: Record<string, SubmittedBlock> = {}
      for (const row of rows) {
        try {
          const parsed = selectionsArraySchema.safeParse(JSON.parse(row.selections_json))
          if (!parsed.success) continue
          submissions[row.block_key] = {
            blockKey: row.block_key,
            submittedAt: row.submitted_at,
            selections: parsed.data
          }
        } catch {
          // Skip unparseable rows rather than failing the whole thread.
        }
      }
      return { submissions }
    },

    submissions_save({ threadId, blocks }) {
      const submittedAt = new Date().toISOString()
      saveBatch(threadId, blocks, submittedAt)
      bb.realtime.publish(SUBMISSIONS_CHANGED_CHANNEL, { threadId })
      return { submittedAt }
    },

    submission_clear({ threadId, blockKey }) {
      const result = deleteBlockStmt.run(threadId, blockKey)
      if (result.changes > 0) {
        bb.realtime.publish(SUBMISSIONS_CHANGED_CHANNEL, { threadId })
      }
      return { removed: result.changes > 0 }
    }
  })

  // Other plugins (Quick Actions) find this through plugin RPC discovery, so
  // they only see it while Inline Decisions is on and renders the cards.
  bb.rpc.register(
    extractContract,
    { [EXTRACT_RPC_METHOD]: ({ markdown }) => extractDecisionBlocks(markdown) },
    {
      experimental_discoverable: true,
      experimental_description: "Inline Decisions: find the decision cards in an agent reply."
    }
  )

  bb.http.route("GET", "/media", createMediaRouteHandler(bb), { auth: "local" })

  bb.events.on("thread.deleted", ({ thread }) => {
    try {
      deleteThreadStmt.run(thread.id)
    } catch (error) {
      bb.log.warn(`Failed to clean up submissions for deleted thread ${thread.id}: ${String(error)}`)
    }
  })
}
