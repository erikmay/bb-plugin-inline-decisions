import path from "node:path"
import { fileURLToPath } from "node:url"
import { afterEach, describe, expect, it } from "vitest"
import { createFakePluginHost, experimental_scanPublicSdkOnly, makeThreadResponse } from "@get-bb/plugin-sdk/testing"
import { SUBMISSIONS_CHANGED_CHANNEL, extractContract, rpcContract } from "./contract"
import plugin from "./server"

const packageRoot = path.dirname(fileURLToPath(import.meta.url))

describe("decisions backend", () => {
  const disposers: Array<() => Promise<void>> = []

  afterEach(async () => {
    while (disposers.length > 0) {
      await disposers.pop()!()
    }
  })

  async function setup() {
    const { bb, harness } = createFakePluginHost({ pluginId: "inline-decisions" })
    await plugin(bb)
    disposers.push(() => harness.lifecycle.dispose())
    return harness
  }

  it("persists batch submissions, merges partial answers, replaces on edit, and broadcasts realtime", async () => {
    const harness = await setup()

    const empty = await harness.behavior.callRpc("submissions_list", {
      threadId: "thr_1"
    })
    expect(empty).toEqual({ submissions: {} })

    const saved = rpcContract.submissions_save.output.parse(
      await harness.behavior.callRpc("submissions_save", {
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
                note: "maypost.de"
              }
            ]
          },
          {
            blockKey: "msg_1#decision#1",
            selections: [
              {
                decisionId: "d-0",
                decisionTitle: "B · Cashback",
                optionIds: ["opt-0"],
                optionLabels: ["B1: Do nothing"],
                note: ""
              }
            ]
          }
        ]
      })
    )
    expect(typeof saved.submittedAt).toBe("string")
    expect(harness.inspection.realtimeSignals).toContainEqual({
      channel: SUBMISSIONS_CHANGED_CHANNEL,
      payload: { threadId: "thr_1" }
    })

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
              note: ""
            }
          ]
        }
      ]
    })

    const afterMerge = rpcContract.submissions_list.output.parse(
      await harness.behavior.callRpc("submissions_list", {
        threadId: "thr_1"
      })
    )
    expect(afterMerge.submissions["msg_1#decision#0"]?.selections).toHaveLength(2)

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
              note: ""
            }
          ]
        }
      ]
    })

    const afterReplace = rpcContract.submissions_list.output.parse(
      await harness.behavior.callRpc("submissions_list", {
        threadId: "thr_1"
      })
    )
    expect(afterReplace.submissions["msg_1#decision#0"]?.selections).toEqual([
      {
        decisionId: "d-0",
        decisionTitle: "A · Domains",
        optionIds: ["opt-1"],
        optionLabels: ["A2: Let expire"],
        note: ""
      }
    ])

    // Clear removes a single block receipt.
    const cleared = await harness.behavior.callRpc("submission_clear", {
      threadId: "thr_1",
      blockKey: "msg_1#decision#1"
    })
    expect(cleared).toEqual({ removed: true })

    const afterClear = rpcContract.submissions_list.output.parse(
      await harness.behavior.callRpc("submissions_list", {
        threadId: "thr_1"
      })
    )
    expect(Object.keys(afterClear.submissions)).toEqual(["msg_1#decision#0"])
  })

  it("exposes the decision-card extract RPC for other plugins", async () => {
    const harness = await setup()
    const fence = "```"
    const result = extractContract["inline-decisions.v1.extract"].output.parse(
      await harness.behavior.callRpc("inline-decisions.v1.extract", {
        markdown: ["Choose:", fence + "decision", "## Deploy", "- (*) A1: Now", "- ( ) A2: Tomorrow", fence].join("\n")
      })
    )
    expect(result).toEqual({
      text: "Choose:\n[Decision card: Deploy — pick one: A1: Now | A2: Tomorrow]",
      decisions: [
        {
          badge: null,
          title: "Deploy",
          mode: "single",
          options: [
            { code: "A1", label: "Now" },
            { code: "A2", label: "Tomorrow" }
          ]
        }
      ]
    })
  })

  it("cleans up stored receipts when a thread is deleted", async () => {
    const harness = await setup()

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
              note: ""
            }
          ]
        }
      ]
    })

    await harness.behavior.emitThreadEvent("thread.deleted", {
      thread: makeThreadResponse({ id: "thr_del" })
    })

    const listed = rpcContract.submissions_list.output.parse(
      await harness.behavior.callRpc("submissions_list", {
        threadId: "thr_del"
      })
    )
    expect(listed.submissions).toEqual({})
  })

  it("serves local image files safely with confinement, magic-byte validation, SVG sandbox CSP, and ETag 304", async () => {
    const PNG_BYTES = Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a, 0x00, 0x00, 0x00, 0x0d])
    const SVG_TEXT = '<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 10 10"></svg>'
    const readCalls: Array<Record<string, unknown>> = []

    const { bb, harness } = createFakePluginHost({
      pluginId: "inline-decisions",
      sdk: {
        threads: {
          get: async ({ threadId }: { threadId: string }) => ({
            ...makeThreadResponse({ id: threadId }),
            environment: threadId === "thr_hostless" ? null : { id: "env_1", hostId: "host_1", path: "/repo" }
          }),
          storageLocation: async ({ threadId }: { threadId: string }) => {
            if (threadId === "thr_hostless") {
              throw Object.assign(new Error("never_attached"), { status: 404, code: "never_attached" })
            }
            return { hostId: "host_1", storageRootPath: "/storage/thr_img" }
          },
          experimental_environments: {
            list: async () => ({
              environments: [{ environmentId: "env_linked", linkedAt: 1, origin: "attached" as const }]
            })
          }
        },
        environments: {
          get: async () => ({ id: "env_linked", hostId: "host_2", path: "/linked-repo" })
        },
        files: {
          read: async (args: { path: string; rootPath?: string; hostId?: string }) => {
            readCalls.push(args)
            if (args.path === "/repo/mockups/a.png") {
              return {
                path: args.path,
                content: PNG_BYTES.toString("base64"),
                contentEncoding: "base64" as const,
                sha256: "abc123",
                sizeBytes: PNG_BYTES.length
              }
            }
            if (args.path === "/storage/thr_img/chart.svg") {
              return {
                path: args.path,
                content: SVG_TEXT,
                contentEncoding: "utf8" as const,
                sha256: "svg999",
                sizeBytes: SVG_TEXT.length
              }
            }
            if (args.path === "/repo/mockups/fake.png") {
              return {
                path: args.path,
                content: Buffer.from("SECRET_API_KEY=123").toString("base64"),
                contentEncoding: "base64" as const,
                sha256: "bad000",
                sizeBytes: 18
              }
            }
            if (args.path === "/linked-repo/shot.png") {
              return {
                path: args.path,
                content: PNG_BYTES.toString("base64"),
                contentEncoding: "base64" as const,
                sha256: "lnk456",
                sizeBytes: PNG_BYTES.length
              }
            }
            throw Object.assign(new Error("ENOENT"), { status: 404 })
          }
        }
      }
    })
    await plugin(bb)
    disposers.push(() => harness.lifecycle.dispose())

    // Valid workspace PNG -> 200 + ETag + nosniff + sandbox CSP.
    const okRes = await harness.behavior.fetchHttp("GET", "/media?threadId=thr_img&src=mockups/a.png")
    expect(okRes.status).toBe(200)
    expect(okRes.headers.get("content-type")).toBe("image/png")
    expect(okRes.headers.get("etag")).toBe('"abc123"')
    expect(okRes.headers.get("x-content-type-options")).toBe("nosniff")
    expect(okRes.headers.get("content-security-policy")).toContain("sandbox")
    expect(readCalls[0]).toMatchObject({ hostId: "host_1", rootPath: "/repo", path: "/repo/mockups/a.png" })

    // Matching If-None-Match -> 304 Not Modified.
    const notMod = await harness.behavior.fetchHttp("GET", "/media?threadId=thr_img&src=mockups/a.png", {
      headers: { "if-none-match": '"abc123"' }
    })
    expect(notMod.status).toBe(304)

    // Valid thread-storage SVG -> 200 image/svg+xml.
    const svgRes = await harness.behavior.fetchHttp("GET", "/media?threadId=thr_img&src=thread-storage:chart.svg")
    expect(svgRes.status).toBe(200)
    expect(svgRes.headers.get("content-type")).toBe("image/svg+xml")

    // Hostless bb-harness thread resolves workspace-relative path via linked environment.
    const linkedRes = await harness.behavior.fetchHttp("GET", "/media?threadId=thr_hostless&src=shot.png")
    expect(linkedRes.status).toBe(200)
    expect(readCalls.some((c) => c.hostId === "host_2" && c.rootPath === "/linked-repo")).toBe(true)

    // Path traversal blocked before reading.
    const traversal = await harness.behavior.fetchHttp("GET", "/media?threadId=thr_img&src=../../etc/secret.png")
    expect(traversal.status).toBe(400)

    // Non-image extension rejected with 415.
    const nonImage = await harness.behavior.fetchHttp("GET", "/media?threadId=thr_img&src=.env")
    expect(nonImage.status).toBe(415)

    // Disguised text file with .png extension fails magic-byte check -> 415.
    const disguised = await harness.behavior.fetchHttp("GET", "/media?threadId=thr_img&src=mockups/fake.png")
    expect(disguised.status).toBe(415)
  })

  it("imports only public SDK surfaces", () => {
    const scan = experimental_scanPublicSdkOnly(packageRoot, {
      allow: [/^vite-plus$/, /^vitest(\/|$)/, /^@testing-library\//, /^react$/, /^react-dom$/, /^clsx$/, /^tailwind-merge$/, /^@\//]
    })
    expect(scan.violations).toEqual([])
    expect(scan.privateDependencies).toEqual([])
  })
})
