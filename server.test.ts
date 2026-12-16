import path from "node:path";
import { fileURLToPath } from "node:url";
import { afterEach, describe, expect, it } from "vitest";
import {
  createFakePluginHost,
  experimental_scanPublicSdkOnly,
  makeThreadResponse,
} from "@get-bb/plugin-sdk/testing";
import { SUBMISSIONS_CHANGED_CHANNEL } from "./contract";
import plugin from "./server";

const packageRoot = path.dirname(fileURLToPath(import.meta.url));

describe("decisions backend", () => {
  const disposers: Array<() => Promise<void>> = [];

  afterEach(async () => {
    while (disposers.length > 0) {
      await disposers.pop()!();
    }
  });

  async function setup() {
    const { bb, harness } = createFakePluginHost({ pluginId: "inline-decisions" });
    await plugin(bb);
    disposers.push(() => harness.lifecycle.dispose());
    return harness;
  }

  it("persists batch submissions, merges partial answers, replaces on edit, and broadcasts realtime", async () => {
    const harness = await setup();

    const empty = await harness.behavior.callRpc("submissions_list", {
      threadId: "thr_1",
    });
    expect(empty).toEqual({ submissions: {} });

    const saved = await harness.behavior.callRpc("submissions_save", {
      threadId: "thr_1",
      blocks: [
        {
          blockKey: "msg_1#decision#0",
          selections: [
            {
              decisionId: "d-0",
              decisionTitle: "A · Domains",
              optionIds: ["opt-0"],
              optionLabels: ["A1: Keep selected"],
              note: "maypost.de",
            },
          ],
        },
        {
          blockKey: "msg_1#decision#1",
          selections: [
            {
              decisionId: "d-0",
              decisionTitle: "B · Cashback",
              optionIds: ["opt-0"],
              optionLabels: ["B1: Do nothing"],
              note: "",
            },
          ],
        },
      ],
    });
    expect(typeof saved.submittedAt).toBe("string");
    expect(harness.inspection.realtimeSignals).toContainEqual({
      channel: SUBMISSIONS_CHANGED_CHANNEL,
      payload: { threadId: "thr_1" },
    });

    // Partial follow-up on block 0 merges a second decision without clobbering d-0.
    await harness.behavior.callRpc("submissions_save", {
      threadId: "thr_1",
      blocks: [
        {
          blockKey: "msg_1#decision#0",
          selections: [
            {
              decisionId: "d-1",
              decisionTitle: "A2 · Follow-up",
              optionIds: ["opt-1"],
              optionLabels: ["No"],
              note: "",
            },
          ],
        },
      ],
    });

    const afterMerge = await harness.behavior.callRpc("submissions_list", {
      threadId: "thr_1",
    });
    expect(afterMerge.submissions["msg_1#decision#0"]?.selections).toHaveLength(2);

    // Edit with replace: true overwrites the block's selections cleanly.
    await harness.behavior.callRpc("submissions_save", {
      threadId: "thr_1",
      blocks: [
        {
          blockKey: "msg_1#decision#0",
          replace: true,
          selections: [
            {
              decisionId: "d-0",
              decisionTitle: "A · Domains",
              optionIds: ["opt-1"],
              optionLabels: ["A2: Let expire"],
              note: "",
            },
          ],
        },
      ],
    });

    const afterReplace = await harness.behavior.callRpc("submissions_list", {
      threadId: "thr_1",
    });
    expect(afterReplace.submissions["msg_1#decision#0"]?.selections).toEqual([
      {
        decisionId: "d-0",
        decisionTitle: "A · Domains",
        optionIds: ["opt-1"],
        optionLabels: ["A2: Let expire"],
        note: "",
      },
    ]);

    // Clear removes a single block receipt.
    const cleared = await harness.behavior.callRpc("submission_clear", {
      threadId: "thr_1",
      blockKey: "msg_1#decision#1",
    });
    expect(cleared).toEqual({ removed: true });

    const afterClear = await harness.behavior.callRpc("submissions_list", {
      threadId: "thr_1",
    });
    expect(Object.keys(afterClear.submissions)).toEqual(["msg_1#decision#0"]);
  });

  it("cleans up stored receipts when a thread is deleted", async () => {
    const harness = await setup();

    await harness.behavior.callRpc("submissions_save", {
      threadId: "thr_del",
      blocks: [
        {
          blockKey: "msg_1#decision#0",
          selections: [
            {
              decisionId: "d-0",
              decisionTitle: "Ship?",
              optionIds: ["opt-0"],
              optionLabels: ["Yes"],
              note: "",
            },
          ],
        },
      ],
    });

    await harness.behavior.emitThreadEvent("thread.deleted", {
      thread: makeThreadResponse({ id: "thr_del" }),
    });

    const listed = await harness.behavior.callRpc("submissions_list", {
      threadId: "thr_del",
    });
    expect(listed.submissions).toEqual({});
  });

  it("imports only public SDK surfaces", async () => {
    const scan = await experimental_scanPublicSdkOnly(packageRoot, {
      allow: [
        /^vitest(\/|$)/,
        /^@testing-library\//,
        /^react$/,
        /^react-dom$/,
        /^clsx$/,
        /^tailwind-merge$/,
        /^@\//,
      ],
    });
    expect(scan.violations).toEqual([]);
    expect(scan.privateDependencies).toEqual([]);
  });
});
