import { describe, expect, it } from "vitest";
import {
  formatChipLabel,
  formatDecisionsMessage,
  type StagedDecisionItem,
} from "./format";
import { parseDecisionsBlock } from "./parser";

function makeStaged(
  markdown: string,
  draft: { optionIds: string[]; note: string },
  blockKey = "msg-1#decision#0",
): StagedDecisionItem {
  const [decision] = parseDecisionsBlock(markdown);
  if (!decision) throw new Error("Expected parsed decision");
  return {
    blockKey,
    messageId: "msg-1",
    decision,
    draft,
    selectedOptions: decision.options.filter((o) => draft.optionIds.includes(o.id)),
  };
}

describe("formatDecisionsMessage", () => {
  it("formats a single decision concisely without a bullet list", () => {
    const item = makeStaged(
      "## B · CHECK24: Cashback\n- (*) B1: Nichts tun\n- ( ) B2: Neu hochladen",
      { optionIds: ["opt-0"], note: "" },
    );
    expect(formatDecisionsMessage([item])).toBe(
      "**B · CHECK24: Cashback:** B1: Nichts tun",
    );
    expect(formatChipLabel(item)).toBe("B · B1");
  });

  it("includes custom notes alongside selected options", () => {
    const item = makeStaged(
      "## A · Domains\n- ( ) A1: Einzelne behalten\n- ( ) A2: Alle auslaufen lassen",
      { optionIds: ["opt-0"], note: "maypost.de und pieep.com behalten" },
    );
    expect(formatDecisionsMessage([item])).toBe(
      "**A · Domains:** A1: Einzelne behalten — maypost.de und pieep.com behalten",
    );
  });

  it("formats custom-only answers when no preset option is picked", () => {
    const item = makeStaged(
      "## B · CHECK24: Cashback\n- (*) B1: Nichts tun\n- ( ) B2: Neu hochladen",
      { optionIds: [], note: "Erst nächste Woche prüfen" },
    );
    expect(formatDecisionsMessage([item])).toBe(
      "**B · CHECK24: Cashback:** Erst nächste Woche prüfen",
    );
    expect(formatChipLabel(item)).toBe("B · Erst nächste Woche pr…");
  });

  it("formats multiple staged decisions across multiple blocks as a bullet list", () => {
    const itemA = makeStaged(
      "## A · Domains\n- ( ) A1: Einzelne behalten\n- ( ) A2: Alle weg",
      { optionIds: ["opt-0"], note: "nur maypost.de" },
      "msg-1#decision#0",
    );
    const itemB = makeStaged(
      "## B · CHECK24\n- (*) B1: Nichts tun",
      { optionIds: ["opt-0"], note: "" },
      "msg-1#decision#1",
    );
    const itemC = makeStaged(
      "## Welche Server neustarten?\n- [*] web-1\n- [ ] web-2\n- [*] worker-1",
      { optionIds: ["opt-0", "opt-2"], note: "" },
      "msg-1#decision#2",
    );

    expect(formatDecisionsMessage([itemA, itemB, itemC])).toBe(
      [
        "- **A · Domains:** A1: Einzelne behalten — nur maypost.de",
        "- **B · CHECK24:** B1: Nichts tun",
        "- **Welche Server neustarten?:** web-1, worker-1",
      ].join("\n"),
    );
    expect(formatChipLabel(itemC)).toBe("Welche Server neu… · web-1, worker-1");
  });

  it("formats untitled single decisions cleanly", () => {
    const item = makeStaged("- (*) Keep going\n- ( ) Stop", {
      optionIds: ["opt-0"],
      note: "",
    });
    expect(formatDecisionsMessage([item])).toBe("Keep going");
  });
});
