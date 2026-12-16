import { defineRpcContract } from "@get-bb/plugin-sdk";
import { z } from "zod";
export { SUBMISSIONS_CHANGED_CHANNEL } from "./lib/constants";

export const selectionEntrySchema = z
  .object({
    decisionId: z.string().min(1).max(128),
    decisionTitle: z.string().max(500),
    optionIds: z.array(z.string().min(1).max(128)).max(50),
    optionLabels: z.array(z.string().max(500)).max(50),
    note: z.string().max(4000),
    thumbnailSrc: z.string().max(2000).optional(),
  })
  .strict();

export type SelectionEntry = z.infer<typeof selectionEntrySchema>;

export const submittedBlockSchema = z
  .object({
    blockKey: z.string().min(1).max(256),
    submittedAt: z.string().min(1).max(64),
    selections: z.array(selectionEntrySchema).max(50),
  })
  .strict();

export type SubmittedBlock = z.infer<typeof submittedBlockSchema>;

export const rpcContract = defineRpcContract({
  submissions_list: {
    input: z
      .object({
        threadId: z.string().min(1).max(256),
      })
      .strict(),
    output: z
      .object({
        submissions: z.record(z.string(), submittedBlockSchema),
      })
      .strict(),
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
                replace: z.boolean().optional(),
              })
              .strict(),
          )
          .min(1)
          .max(50),
      })
      .strict(),
    output: z
      .object({
        submittedAt: z.string(),
      })
      .strict(),
  },
  submission_clear: {
    input: z
      .object({
        threadId: z.string().min(1).max(256),
        blockKey: z.string().min(1).max(256),
      })
      .strict(),
    output: z
      .object({
        removed: z.boolean(),
      })
      .strict(),
  },
});
