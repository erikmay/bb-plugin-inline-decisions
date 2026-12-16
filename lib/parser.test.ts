import { describe, expect, it } from "vitest";
import { parseDecisionsBlock } from "./parser";

describe("parseDecisionsBlock", () => {
  it("parses single-select radio decisions with context bullets, links, codes, and em-dash details", () => {
    const input = `
## A · Domains laufen ab oder sind schon abgelaufen
- \`maypost.com\`, \`.de\` (IONOS) sind seit 13.12. abgelaufen.
- \`pieep.com\` (Cloudflare) läuft am 15.01.2027 ab.

Selbst erledigen: [IONOS Domains](https://mein.ionos.de/domains)

- ( ) A1: Einzelne behalten — sag mir im Kommentar welche, ich archiviere den Rest
- ( ) A2: Alle auslaufen lassen — ich archiviere die drei Mails
`;
    const result = parseDecisionsBlock(input);
    expect(result).toHaveLength(1);
    const [decision] = result;
    expect(decision).toMatchObject({
      id: "d-0",
      badge: "A",
      title: "Domains laufen ab oder sind schon abgelaufen",
      rawTitle: "A · Domains laufen ab oder sind schon abgelaufen",
      mode: "single",
    });
    expect(decision!.body).toContain("maypost.com");
    expect(decision!.body).toContain("[IONOS Domains](https://mein.ionos.de/domains)");
    expect(decision!.options).toEqual([
      {
        id: "opt-0",
        code: "A1",
        label: "Einzelne behalten",
        description: "sag mir im Kommentar welche, ich archiviere den Rest",
        recommended: false,
        image: null,
        pros: [],
        cons: [],
      },
      {
        id: "opt-1",
        code: "A2",
        label: "Alle auslaufen lassen",
        description: "ich archiviere die drei Mails",
        recommended: false,
        image: null,
        pros: [],
        cons: [],
      },
    ]);
  });

  it("parses recommended markers (*), indented continuations, and parenthetical (empfohlen)/(recommended)", () => {
    const input = `
## B · CHECK24: Cashback-Beleg abgelehnt
Die hochgeladene Rechnung lag innerhalb der 14-tägigen Widerrufsfrist.

- (*) B1: Nichts tun
  Der Cashback kommt automatisch, sobald die Telekom bestätigt.
  Ich archiviere die Mail.
- ( ) B2: Neue Rechnung hochladen — über den Link in der Mail

## C: Google-Anmeldung
- ( ) C1: Das warst du (empfohlen) — Mail archivieren
- ( ) C2: Unbekannt — [Aktivität prüfen](https://myaccount.google.com/notifications)
`;
    const result = parseDecisionsBlock(input);
    expect(result).toHaveLength(2);

    expect(result[0]!.badge).toBe("B");
    expect(result[0]!.title).toBe("CHECK24: Cashback-Beleg abgelehnt");
    expect(result[0]!.options[0]).toMatchObject({
      code: "B1",
      label: "Nichts tun",
      description:
        "Der Cashback kommt automatisch, sobald die Telekom bestätigt.\nIch archiviere die Mail.",
      recommended: true,
    });

    expect(result[1]!.badge).toBe("C");
    expect(result[1]!.options[0]).toMatchObject({
      code: "C1",
      label: "Das warst du",
      description: "Mail archivieren",
      recommended: true,
    });
    expect(result[1]!.options[1]!.description).toBe(
      "[Aktivität prüfen](https://myaccount.google.com/notifications)",
    );
  });

  it("parses multi-select checkbox options with [*] recommended items", () => {
    const input = `
## Welche Domains behalten?
- [*] maypost.de — inkl. Postfächer wiederherstellen
- [ ] maypost.com
- [x] pieep.com — Cloudflare auto-renew
`;
    const result = parseDecisionsBlock(input);
    expect(result).toHaveLength(1);
    expect(result[0]!.mode).toBe("multi");
    expect(result[0]!.badge).toBeNull();
    expect(result[0]!.options.map((o) => [o.label, o.recommended])).toEqual([
      ["maypost.de", true],
      ["maypost.com", false],
      ["pieep.com", true],
    ]);
  });

  it("parses freeform text-only decisions with ___ or input: placeholder", () => {
    const input = `
## Release notes summary
Short line for the changelog.
___ What should the headline say?
`;
    const result = parseDecisionsBlock(input);
    expect(result).toHaveLength(1);
    expect(result[0]).toMatchObject({
      title: "Release notes summary",
      body: "Short line for the changelog.",
      mode: "text",
      placeholder: "What should the headline say?",
      options: [],
    });
  });

  it("falls back to trailing plain bullets when ( ) markers are omitted", () => {
    const input = `
## Deploy now?
All tests are green.

- * Deploy to production
- Wait until tomorrow
`;
    const result = parseDecisionsBlock(input);
    expect(result).toHaveLength(1);
    expect(result[0]!.mode).toBe("single");
    expect(result[0]!.body).toBe("All tests are green.");
    expect(result[0]!.options).toEqual([
      {
        id: "opt-0",
        code: null,
        label: "Deploy to production",
        description: null,
        recommended: true,
        image: null,
        pros: [],
        cons: [],
      },
      {
        id: "opt-1",
        code: null,
        label: "Wait until tomorrow",
        description: null,
        recommended: false,
        image: null,
        pros: [],
        cons: [],
      },
    ]);
  });

  it("does not misinterpret Markdown links as short option codes", () => {
    const input = `
- ( ) [IONOS Domains](https://mein.ionos.de/domains) — open directly
`;
    const result = parseDecisionsBlock(input);
    expect(result).toHaveLength(1);
    expect(result[0]!.options[0]).toMatchObject({
      code: null,
      label: "[IONOS Domains](https://mein.ionos.de/domains)",
      description: "open directly",
    });
  });

  it("parses JSON single decision, wrapper object, and array forms", () => {
    const single = parseDecisionsBlock(
      JSON.stringify({
        title: "Ship 1.2?",
        description: "Checks passed.",
        options: [
          { code: "Y", label: "Ship now", recommended: true },
          { code: "N", label: "Hold" },
        ],
      }),
    );
    expect(single).toHaveLength(1);
    expect(single[0]!.title).toBe("Ship 1.2?");
    expect(single[0]!.options[0]!.recommended).toBe(true);

    const multi = parseDecisionsBlock(
      JSON.stringify({
        decisions: [
          { title: "One", multi: true, options: ["Alpha", "Beta"] },
          { title: "Two", mode: "text", placeholder: "Notes" },
        ],
      }),
    );
    expect(multi).toHaveLength(2);
    expect(multi[0]!.mode).toBe("multi");
    expect(multi[1]!.mode).toBe("text");
    expect(multi[1]!.placeholder).toBe("Notes");
  });

  it("returns empty array for empty, invalid JSON, or oversized input without throwing", () => {
    expect(parseDecisionsBlock("")).toEqual([]);
    expect(parseDecisionsBlock("   \n  ")).toEqual([]);
    expect(parseDecisionsBlock("{ not valid json")).toEqual([]);
    expect(parseDecisionsBlock("x".repeat(70_000))).toEqual([]);
  });

  it("parses option images (indented, unindented next line, angle brackets, image-only) and heading tags", () => {
    const input = `
## A · Hero layout [Due Dec 23] [Optional]
- (*) A1: Split hero — screenshot right
  ![Split hero](mockups/hero-split.png "Desktop preview")
- ( ) A2: Centered minimal
![Centered minimal](<mockups/hero centered (2).png>)
- ( ) ![Warm palette](thread-storage:palette.svg)
`;
    const [decision] = parseDecisionsBlock(input);
    expect(decision).toBeDefined();
    expect(decision!.badge).toBe("A");
    expect(decision!.title).toBe("Hero layout");
    expect(decision!.rawTitle).toBe("A · Hero layout");
    expect(decision!.tags).toEqual([
      { label: "Due Dec 23", tone: "attention" },
      { label: "Optional", tone: "neutral" },
    ]);
    expect(decision!.options[0]!.image).toEqual({
      src: "mockups/hero-split.png",
      alt: "Split hero",
      title: "Desktop preview",
    });
    expect(decision!.options[1]!.image).toEqual({
      src: "mockups/hero centered (2).png",
      alt: "Centered minimal",
      title: null,
    });
    expect(decision!.options[2]!.label).toBe("Warm palette");
    expect(decision!.options[2]!.image).toEqual({
      src: "thread-storage:palette.svg",
      alt: "Warm palette",
      title: null,
    });
  });

  it("parses structured + / - trade-offs without misclassifying regular sub-bullets", () => {
    const withTradeoffs = `
## State store
- (*) A: Zustand
  + Fast drag updates
  - Adds one dependency
- ( ) B: Context
  - Re-renders whole subtree
`;
    const [d1] = parseDecisionsBlock(withTradeoffs);
    expect(d1!.options[0]!.pros).toEqual(["Fast drag updates"]);
    expect(d1!.options[0]!.cons).toEqual(["Adds one dependency"]);
    // Sibling option B has `- ` promoted to con because sibling A introduced `+ `.
    expect(d1!.options[1]!.cons).toEqual(["Re-renders whole subtree"]);
    expect(d1!.options[1]!.description).toBeNull();

    const regularSubBullets = `
## Checklist
- ( ) Run migration
  - Backup DB first
  - Apply schema
- ( ) Skip for now
`;
    const [d2] = parseDecisionsBlock(regularSubBullets);
    expect(d2!.options[0]!.pros).toEqual([]);
    expect(d2!.options[0]!.cons).toEqual([]);
    expect(d2!.options[0]!.description).toBe("- Backup DB first\n- Apply schema");
  });

  it("parses JSON image, tags, pros, and cons fields", () => {
    const [decision] = parseDecisionsBlock(
      JSON.stringify({
        title: "Card style",
        tags: ["Urgent", "Design"],
        options: [
          {
            code: "V1",
            label: "Compact",
            image: { src: "https://example.com/v1.png", alt: "Compact card" },
            pros: ["Fits more rows"],
            cons: ["Tighter spacing"],
            recommended: true,
          },
          {
            code: "V2",
            label: "Airy",
            image: "mockups/v2.webp",
          },
        ],
      }),
    );
    expect(decision!.tags).toEqual([
      { label: "Urgent", tone: "attention" },
      { label: "Design", tone: "neutral" },
    ]);
    expect(decision!.options[0]!.image?.src).toBe("https://example.com/v1.png");
    expect(decision!.options[0]!.pros).toEqual(["Fits more rows"]);
    expect(decision!.options[0]!.cons).toEqual(["Tighter spacing"]);
    expect(decision!.options[1]!.image?.src).toBe("mockups/v2.webp");
  });
});
