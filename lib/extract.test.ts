import { describe, expect, it } from "vitest"
import { extractDecisionBlocks } from "./extract"

const FENCE = "```"

describe("extractDecisionBlocks", () => {
  it("replaces decision cards with summaries and lists their options", () => {
    const reply = [
      "Pick a layout.",
      "",
      FENCE + "decision",
      "## A · Hero layout",
      "- ( ) A1: Split hero — copy left",
      "  + Product visible",
      "- (*) A2: Centered",
      FENCE,
      "",
      FENCE + "decisions",
      "## C · Sections",
      "- [*] Feature grid",
      "- [ ] FAQ",
      "",
      "## D · Launch tweet [Due Fri]",
      "___ Write the first line",
      FENCE,
      "Done."
    ].join("\n")
    const result = extractDecisionBlocks(reply)
    expect(result.text).toBe(
      [
        "Pick a layout.",
        "",
        "[Decision card: A · Hero layout — pick one: A1: Split hero | A2: Centered]",
        "",
        "[Decision card: C · Sections — pick any: Feature grid | FAQ]",
        "[Decision card: D · Launch tweet — free-text answer]",
        "Done."
      ].join("\n")
    )
    expect(result.decisions).toEqual([
      {
        badge: "A",
        title: "Hero layout",
        mode: "single",
        options: [
          { code: "A1", label: "Split hero" },
          { code: "A2", label: "Centered" }
        ]
      },
      {
        badge: "C",
        title: "Sections",
        mode: "multi",
        options: [
          { code: null, label: "Feature grid" },
          { code: null, label: "FAQ" }
        ]
      },
      { badge: "D", title: "Launch tweet", mode: "text", options: [] }
    ])
  })

  it("leaves other fences and decision examples inside longer fences alone", () => {
    const reply = ["````markdown", FENCE + "decision", "- ( ) Yes", "- ( ) No", FENCE, "````", "", FENCE + "ts", "const a = 1", FENCE].join(
      "\n"
    )
    expect(extractDecisionBlocks(reply)).toEqual({ text: reply, decisions: [] })
  })

  it("handles tilde fences, unclosed fences and empty blocks", () => {
    expect(extractDecisionBlocks(["~~~decision", "- ( ) Ship", "- ( ) Wait", "~~~"].join("\n")).text).toBe(
      "[Decision card: Untitled decision — pick one: Ship | Wait]"
    )
    expect(extractDecisionBlocks(["Intro", FENCE + "decision", "- ( ) Ship", "- ( ) Wait"].join("\n")).text).toBe(
      "Intro\n[Decision card: Untitled decision — pick one: Ship | Wait]"
    )
    const empty = [FENCE + "decision", FENCE].join("\n")
    expect(extractDecisionBlocks(empty)).toEqual({ text: empty, decisions: [] })
  })
})
