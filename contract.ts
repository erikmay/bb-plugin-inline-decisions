import { defineRpcContract } from "@get-bb/plugin-sdk"
import { z } from "zod"
import { EXTRACT_RPC_METHOD, MAX_EXTRACT_CHARS } from "./lib/extract"
export { SUBMISSIONS_CHANGED_CHANNEL } from "./lib/constants"

export const selectionEntrySchema = z
  .object({
    decisionId: z.string().min(1).max(128),
    decisionTitle: z.string().max(500),
    optionIds: z.array(z.string().min(1).max(128)).max(50),
    optionLabels: z.array(z.string().max(500)).max(50),
    note: z.string().max(4000),
    thumbnailSrc: z.string().max(2000).optional()
  })
  .strict()

export type SelectionEntry = z.infer<typeof selectionEntrySchema>

export const submittedBlockSchema = z
  .object({
    blockKey: z.string().min(1).max(256),
    submittedAt: z.string().min(1).max(64),
    selections: z.array(selectionEntrySchema).max(50)
  })
  .strict()

export type SubmittedBlock = z.infer<typeof submittedBlockSchema>

export const rpcContract = defineRpcContract({
  submissions_list: {
    input: z
      .object({
        threadId: z.string().min(1).max(256)
      })
      .strict(),
    output: z
      .object({
        submissions: z.record(z.string(), submittedBlockSchema)
      })
      .strict()
  },
  submissions_save: {
    input: z
      .object({
        threadId: z.string().min(1).max(256),
        blocks: z
          .array(
            z
              .object({
                blockKey: z.string().min(1).max(256),
                selections: z.array(selectionEntrySchema).max(50),
                replace: z.boolean().optional()
              })
              .strict()
          )
          .min(1)
          .max(50)
      })
      .strict(),
    output: z
      .object({
        submittedAt: z.string()
      })
      .strict()
  },
  submission_clear: {
    input: z
      .object({
        threadId: z.string().min(1).max(256),
        blockKey: z.string().min(1).max(256)
      })
      .strict(),
    output: z
      .object({
        removed: z.boolean()
      })
      .strict()
  }
})

/**
 * Discoverable RPC for other plugins (such as Quick Actions): the reply with its
 * decision cards replaced by one-line summaries, and the cards' options.
 */
export const extractContract = defineRpcContract({
  [EXTRACT_RPC_METHOD]: {
    input: z.object({ markdown: z.string().max(MAX_EXTRACT_CHARS) }).strict(),
    output: z
      .object({
        text: z.string(),
        decisions: z.array(
          z
            .object({
              badge: z.string().nullable(),
              title: z.string(),
              mode: z.enum(["single", "multi", "text"]),
              options: z.array(z.object({ code: z.string().nullable(), label: z.string() }).strict())
            })
            .strict()
        )
      })
      .strict(),
    experimental_description:
      "Find the inline decision cards in an agent reply. Returns the reply with each card replaced by a one-line [Decision card: …] summary, and each card's title and options, so a plugin can avoid offering the same choices again."
  }
})
