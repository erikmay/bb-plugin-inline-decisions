// @vitest-environment jsdom
import { cleanup, fireEvent, waitFor, within } from "@testing-library/react"
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest"
import { loadPluginApp, renderSlot } from "@get-bb/plugin-sdk/testing/app"
import { resetThreadSubmissionsCacheForTests } from "./components/useThreadSubmissions"
import { decisionsStore } from "./lib/store"

const THREAD_ID = "thr_triage"
const MESSAGE = {
  id: "msg_1",
  threadId: THREAD_ID,
  turnId: "turn_1",
  projectId: "proj_1"
}

const BLOCK_A = `## A · Expiring domains
- \`maypost.de\` expires soon.

- ( ) A1: Keep selected — tell me which ones
- ( ) A2: Let all expire — archive emails`

const BLOCK_B = `## B · Cashback receipt rejected
Inside the 14-day window.

- (*) B1: Do nothing — arrives automatically
- ( ) B2: Upload newer invoice`

const BLOCK_C = `## C · New iPhone sign-in
- (*) C1: That was me — archive alert
- ( ) C2: Unknown — [check activity](https://myaccount.google.com/notifications)`

function OriginalStub() {
  return <pre data-testid="original-code">raw fence</pre>
}

describe("decisions frontend", () => {
  beforeEach(() => {
    decisionsStore.resetForTests()
    resetThreadSubmissionsCacheForTests()
    window.localStorage.clear()
  })

  afterEach(() => {
    cleanup()
    vi.restoreAllMocks()
  })

  it("coordinates choices across multiple blocks, fills recommended, and sends one combined reply", async () => {
    const app = await loadPluginApp(() => import("./app"))
    expect(app.codeFenceRenderers).toHaveLength(1)
    expect(app.codeFenceRenderers[0]!.languages).toEqual(["decision", "decisions"])
    expect(app.composerCustomizations).toHaveLength(1)

    const fenceReg = app.codeFenceRenderers[0]!
    const bannerReg = app.composerCustomizations[0]!.banners![0]!

    const sentPayloads: unknown[] = []
    const savedRpcCalls: unknown[] = []

    const sharedOptions = {
      pluginId: "inline-decisions",
      context: { projectId: "proj_1", threadId: THREAD_ID },
      rpc: {
        submissions_list: () => ({ submissions: {} }),
        submissions_save: (input: unknown) => {
          savedRpcCalls.push(input)
          return { submittedAt: "2026-12-16T12:00:00.000Z" }
        }
      },
      sdk: {
        threads: {
          send: async (input: unknown) => {
            sentPayloads.push(input)
            return { ok: true as const, delivery: "sent" as const, messageSequence: 1 }
          }
        }
      }
    }

    const slotA = renderSlot(
      fenceReg,
      {
        code: BLOCK_A,
        language: "decision",
        status: "closed",
        index: 0,
        message: MESSAGE,
        Original: OriginalStub
      },
      sharedOptions
    )

    const slotB = renderSlot(
      fenceReg,
      {
        code: BLOCK_B,
        language: "decision",
        status: "closed",
        index: 1,
        message: MESSAGE,
        Original: OriginalStub
      },
      sharedOptions
    )

    const slotC = renderSlot(
      fenceReg,
      {
        code: BLOCK_C,
        language: "decision",
        status: "closed",
        index: 2,
        message: MESSAGE,
        Original: OriginalStub
      },
      sharedOptions
    )

    const banner = renderSlot(bannerReg, {}, sharedOptions)

    // Banner stays hidden until the user selects something.
    expect(banner.queryByRole("region", { name: "Staged decisions" })).toBeNull()

    // Pick A1 and expand the compact note trigger to add a custom note.
    fireEvent.click(slotA.getByText("Keep selected"))
    fireEvent.click(slotA.getByRole("button", { name: "Add note…" }))
    const noteInput = slotA.getByLabelText("Note or custom answer for Expiring domains")
    fireEvent.change(noteInput, { target: { value: "maypost.de and pieep.com" } })

    // Banner appears showing 1 of 3 decided and offering +2 recommended.
    expect(banner.getByText("1 of 3 decided")).toBeTruthy()
    const fillRec = banner.getByRole("button", { name: "+2 recommended" })
    fireEvent.click(fillRec)

    // All 3 are now staged!
    expect(banner.getByText("3 of 3 decided")).toBeTruthy()

    // Clicking Send dispatches one combined Markdown reply and persists all 3 blocks.
    fireEvent.click(banner.getByRole("button", { name: "Send 3" }))

    await waitFor(() => {
      expect(sentPayloads).toHaveLength(1)
    })

    expect(sentPayloads[0]).toMatchObject({
      threadId: THREAD_ID,
      mode: "queue-if-active",
      input: [
        {
          type: "text",
          text: [
            "- **A · Expiring domains:** A1: Keep selected — maypost.de and pieep.com",
            "- **B · Cashback receipt rejected:** B1: Do nothing",
            "- **C · New iPhone sign-in:** C1: That was me"
          ].join("\n"),
          mentions: []
        }
      ]
    })

    await waitFor(() => {
      expect(savedRpcCalls).toHaveLength(1)
    })

    // All blocks flip into compact settled receipt cards and the banner hides.
    expect(within(slotA.container).getByText("Decision sent")).toBeTruthy()
    expect(within(slotB.container).getByText("Decision sent")).toBeTruthy()
    expect(within(slotC.container).getByText("Decision sent")).toBeTruthy()
    expect(banner.queryByRole("region", { name: "Staged decisions" })).toBeNull()

    // Clicking Edit unlocks a settled card with previous selection pre-populated.
    fireEvent.click(within(slotA.container).getByRole("button", { name: "Edit" }))
    expect(within(slotA.container).getByText("Editing decision")).toBeTruthy()
    expect(banner.getByText("1 decision")).toBeTruthy()
  })

  it("supports multi-select checkboxes and Pick recommended inside a grouped block", async () => {
    const app = await loadPluginApp(() => import("./app"))
    const fenceReg = app.codeFenceRenderers[0]!
    const bannerReg = app.composerCustomizations[0]!.banners![0]!
    const grouped = `## A · Keep domains
- [*] maypost.de
- [ ] maypost.com
- [*] pieep.com

## B · Sign-in alert
- (*) B1: That was me
- ( ) B2: Unknown`

    const options = {
      pluginId: "inline-decisions",
      context: { projectId: "proj_1", threadId: THREAD_ID },
      rpc: { submissions_list: () => ({ submissions: {} }) }
    }

    const slot = renderSlot(
      fenceReg,
      {
        code: grouped,
        language: "decisions",
        status: "closed",
        index: 0,
        message: MESSAGE,
        Original: OriginalStub
      },
      options
    )
    const banner = renderSlot(bannerReg, {}, options)

    fireEvent.click(slot.getByRole("button", { name: "Pick recommended" }))
    expect(banner.getByText("2 of 2 decided")).toBeTruthy()

    // Unchecking one checkbox updates staged state live.
    fireEvent.click(slot.getByText("maypost.de"))
    const staged = decisionsStore.getStagedItems(THREAD_ID)
    expect(staged[0]!.selectedOptions.map((o) => o.label)).toEqual(["pieep.com"])
    expect(staged[1]!.selectedOptions.map((o) => o.label)).toEqual(["That was me"])
  })

  it("renders streaming preview and falls back to Original for unclosed or invalid blocks", async () => {
    const app = await loadPluginApp(() => import("./app"))
    const fenceReg = app.codeFenceRenderers[0]!
    const rpc = { submissions_list: () => ({ submissions: {} }) }

    const streamingEmpty = renderSlot(
      fenceReg,
      {
        code: "",
        language: "decision",
        status: "streaming",
        index: 0,
        message: MESSAGE,
        Original: OriginalStub
      },
      { rpc }
    )
    expect(streamingEmpty.getByText("Writing decision…")).toBeTruthy()
    streamingEmpty.lifecycle.unmount()

    const unclosed = renderSlot(
      fenceReg,
      {
        code: BLOCK_B,
        language: "decision",
        status: "unclosed",
        index: 0,
        message: MESSAGE,
        Original: OriginalStub
      },
      { rpc }
    )
    expect(unclosed.getByTestId("original-code")).toBeTruthy()
    unclosed.lifecycle.unmount()

    const invalid = renderSlot(
      fenceReg,
      {
        code: "{ broken json",
        language: "decision",
        status: "closed",
        index: 0,
        message: MESSAGE,
        Original: OriginalStub
      },
      { rpc }
    )
    expect(invalid.getByTestId("original-code")).toBeTruthy()
  })

  it("clicking a link inside an option opens the link without toggling the option", async () => {
    const app = await loadPluginApp(() => import("./app"))
    const fenceReg = app.codeFenceRenderers[0]!
    const slot = renderSlot(
      fenceReg,
      {
        code: BLOCK_C,
        language: "decision",
        status: "closed",
        index: 0,
        message: MESSAGE,
        Original: OriginalStub
      },
      {
        context: { projectId: "proj_1", threadId: THREAD_ID },
        rpc: { submissions_list: () => ({ submissions: {} }) },
        openUrl: () => true
      }
    )

    const link = slot.getByRole("link", { name: "check activity" })
    fireEvent.click(link)

    const radios = slot.getAllByRole("radio")
    expect(radios[1]!.getAttribute("aria-checked")).toBe("false")
    expect(decisionsStore.getStagedItems(THREAD_ID)).toEqual([])
    expect(slot.inspection.navigateCalls).toContainEqual({
      method: "openUrl",
      url: "https://myaccount.google.com/notifications"
    })
  })

  it("switches primary action to Queue when holding modifier during a running turn", async () => {
    const app = await loadPluginApp(() => import("./app"))
    const fenceReg = app.codeFenceRenderers[0]!
    const bannerReg = app.composerCustomizations[0]!.banners![0]!
    const sentPayloads: Array<{ mode?: string }> = []

    const options = {
      pluginId: "inline-decisions",
      context: { projectId: "proj_1", threadId: THREAD_ID },
      composer: { isRunning: true },
      rpc: {
        submissions_list: () => ({ submissions: {} }),
        submissions_save: () => ({ submittedAt: "2026-12-16T12:10:00.000Z" })
      },
      sdk: {
        threads: {
          send: async (input: { mode?: string }) => {
            sentPayloads.push(input)
            return { ok: true as const, delivery: "sent" as const, messageSequence: 1 }
          }
        }
      }
    }

    const slotA = renderSlot(
      fenceReg,
      {
        code: BLOCK_A,
        language: "decision",
        status: "closed",
        index: 0,
        message: MESSAGE,
        Original: OriginalStub
      },
      options
    )
    const slotB = renderSlot(
      fenceReg,
      {
        code: BLOCK_B,
        language: "decision",
        status: "closed",
        index: 1,
        message: MESSAGE,
        Original: OriginalStub
      },
      options
    )
    const banner = renderSlot(bannerReg, {}, options)

    fireEvent.click(slotA.getByText("Keep selected"))
    fireEvent.click(slotB.getByText("Do nothing"))

    // Default while running shows "Send 2" and no Composer button.
    expect(banner.queryByRole("button", { name: "Composer" })).toBeNull()
    expect(banner.getByRole("button", { name: "Send 2" })).toBeTruthy()

    // Holding modifier switches primary button to "Queue 2" and queues after the running turn.
    fireEvent.keyDown(window, { key: "Control", ctrlKey: true, metaKey: true })
    const queueBtn = banner.getByRole("button", { name: "Queue 2" })
    expect(banner.queryByRole("button", { name: "Composer" })).toBeNull()

    fireEvent.click(queueBtn, { ctrlKey: true, metaKey: true })

    await waitFor(() => {
      expect(sentPayloads).toHaveLength(1)
    })
    expect(sentPayloads[0]?.mode).toBe("queue-if-active")

    fireEvent.keyUp(window, { key: "Control", ctrlKey: false, metaKey: false })
  })

  it("commits custom input into a selected option card on Enter or blur and allows toggling, switching, editing, and removing", async () => {
    const app = await loadPluginApp(() => import("./app"))
    const fenceReg = app.codeFenceRenderers[0]!
    const bannerReg = app.composerCustomizations[0]!.banners![0]!

    const options = {
      pluginId: "inline-decisions",
      context: { projectId: "proj_1", threadId: THREAD_ID },
      rpc: { submissions_list: () => ({ submissions: {} }) }
    }

    const slot = renderSlot(
      fenceReg,
      {
        code: BLOCK_A,
        language: "decision",
        status: "closed",
        index: 0,
        message: MESSAGE,
        Original: OriginalStub
      },
      options
    )
    const banner = renderSlot(bannerReg, {}, options)

    fireEvent.click(slot.getByRole("button", { name: "Add custom answer…" }))
    const textarea = slot.getByLabelText("Note or custom answer for Expiring domains")
    fireEvent.focus(textarea)
    fireEvent.change(textarea, { target: { value: "  Keep only acme.dev for now  " } })
    fireEvent.keyDown(textarea, { key: "Enter" })

    // Commits into a selected radio option card with trimmed text.
    const customCard = slot.container.querySelector("[data-custom-option-card]")
    if (!(customCard instanceof HTMLElement)) throw new Error("expected custom option card")
    expect(customCard.getAttribute("aria-checked")).toBe("true")
    expect(customCard.textContent).toContain("Custom")
    expect(customCard.textContent).toContain("Keep only acme.dev for now")
    expect(banner.getByText("1 decision")).toBeTruthy()

    // Switching to preset A2 deselects the custom card without losing its text.
    fireEvent.click(slot.getByText("Let all expire"))
    expect(customCard.getAttribute("aria-checked")).toBe("false")
    expect(decisionsStore.getStagedItems(THREAD_ID)[0]!.selectedOptions[0]!.code).toBe("A2")

    // Clicking the custom card selects it again and deselects A2.
    fireEvent.click(customCard)
    expect(customCard.getAttribute("aria-checked")).toBe("true")
    expect(decisionsStore.getStagedItems(THREAD_ID)[0]!.selectedOptions).toEqual([])
    expect(decisionsStore.getStagedItems(THREAD_ID)[0]!.draft.note).toBe("Keep only acme.dev for now")

    // Clicking Edit re-opens the textarea; blurring commits the updated text back to a card.
    fireEvent.click(slot.getByRole("button", { name: "Edit custom answer" }))
    const edited = slot.getByLabelText("Note or custom answer for Expiring domains")
    fireEvent.change(edited, { target: { value: "Transfer all to Cloudflare" } })
    fireEvent.blur(edited)

    const updatedCard = slot.container.querySelector("[data-custom-option-card]")
    if (!(updatedCard instanceof HTMLElement)) throw new Error("expected updated custom option card")
    expect(updatedCard.getAttribute("aria-checked")).toBe("true")
    expect(updatedCard.textContent).toContain("Transfer all to Cloudflare")

    // Removing deletes the custom card and restores the compact trigger button.
    fireEvent.click(slot.getByRole("button", { name: "Remove custom answer" }))
    expect(slot.container.querySelector("[data-custom-option-card]")).toBeNull()
    expect(slot.getByRole("button", { name: "Add custom answer…" })).toBeTruthy()
    expect(banner.queryByRole("region", { name: "Staged decisions" })).toBeNull()
  })

  it("renders side-by-side visual cards with trade-offs, header tags, and Lightbox Enter selection", async () => {
    const app = await loadPluginApp(() => import("./app"))
    const fenceReg = app.codeFenceRenderers[0]!
    const bannerReg = app.composerCustomizations[0]!.banners![0]!

    const visualBlock = `## A · Hero layout [Due Dec 23]
- (*) A1: Split hero — value prop left, screenshot right
  ![Split hero](mockups/hero-split.png)
  + Product visible above the fold
  - Tighter headline width
- ( ) A2: Centered minimal — large headline above shot
  ![Centered minimal](https://example.com/hero-centered.png)
  + Strongest headline hierarchy
  - Screenshot sits lower`

    const options = {
      pluginId: "inline-decisions",
      context: { projectId: "proj_1", threadId: THREAD_ID },
      rpc: { submissions_list: () => ({ submissions: {} }) }
    }

    const slot = renderSlot(
      fenceReg,
      {
        code: visualBlock,
        language: "decision",
        status: "closed",
        index: 0,
        message: MESSAGE,
        Original: OriginalStub
      },
      options
    )
    const banner = renderSlot(bannerReg, {}, options)

    // Header tag and trade-offs render cleanly.
    expect(slot.getByText("Due Dec 23")).toBeTruthy()
    expect(slot.getByText("Product visible above the fold")).toBeTruthy()
    expect(slot.getByText("Tighter headline width")).toBeTruthy()

    // Two visual option cards render with resolved media URLs (local proxy + remote https).
    const cards = slot.container.querySelectorAll("[data-visual-option-card]")
    expect(cards).toHaveLength(2)
    const imgs = slot.container.querySelectorAll("img")
    expect(imgs[0]!.getAttribute("src")).toBe(
      `/api/v1/plugins/inline-decisions/http/media?threadId=${THREAD_ID}&src=mockups%2Fhero-split.png`
    )
    expect(imgs[1]!.getAttribute("src")).toBe("https://example.com/hero-centered.png")

    // Clicking the image zoom button opens Lightbox without toggling selection.
    fireEvent.click(slot.getByRole("button", { name: "Inspect Split hero" }))
    expect(decisionsStore.getStagedItems(THREAD_ID)).toEqual([])

    // Pressing Enter inside the Lightbox selects the viewed variant and closes it.
    fireEvent.keyDown(window, { key: "Enter" })
    expect(decisionsStore.getStagedItems(THREAD_ID)).toHaveLength(1)
    expect(decisionsStore.getStagedItems(THREAD_ID)[0]!.selectedOptions[0]!.code).toBe("A1")
    expect(banner.getByText("1 decision")).toBeTruthy()
  })
})
