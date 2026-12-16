---
name: inline-decisions
description: "Render interactive decision cards inline in assistant messages so the user can pick options across one or more blocks (including side-by-side visual/image variants and pros/cons) and send all answers together."
---

# Inline decisions

Use this when the user should make **one or more decisions** directly inside
your reply without pausing your turn: inbox triage, approvals, architecture
trade-offs, or visual A/B comparisons.

Write a fenced code block with language `decision` (or `decisions`). You can
interleave **multiple separate blocks** with prose or group multiple `##`
headings in one block — selections across every block combine into one bar
above the composer.

## Write fast-to-scan decisions

- **Do not repeat options in prose** above or below the block — the card is already part of your reply.
- **Keep labels short (2–5 words):** `Deploy now`, `Split hero`, `Archive email` — put rationale after ` — ` or in `+`/`-` lines, never inside the label.
- **Offer 2–4 distinct choices:** contrast real alternatives; never add a filler "Other" option (every card has a built-in custom answer / note input).
- **Keep context tight:** 1–2 short lines above options, or omit it when the heading says enough.
- **Mark a default with `*`** whenever one option is clearly best; omit `*` on pure preference or visual calls.
- **Never nest triple backticks (```` ``` ````)** inside a `decision` block — that closes the block early.

## Core syntax

````markdown
```decision
## A · Expiring domains [Due Dec 23]
`maypost.de` expired yesterday (restorable until Dec 23); `pieep.com` expires Jan 15.

- [*] maypost.de — restore with mailboxes
- [ ] maypost.com — let expire
- [*] pieep.com — enable Cloudflare auto-renew

## B · State store [Breaking]
- (*) B1: Zustand — tiny external store with selectors
  + Fast drag updates, 1 KB bundle
  - Adds one dependency
- ( ) B2: React Context — built-in, zero deps
  + No extra dependency
  - Re-renders whole subtree on drag
```
````

- **Heading (`## Title`):** optional. Leading `A ·`, `B:`, or `1.` becomes a compact badge; trailing `[Due Dec 23]`, `[Urgent]`, or `[Breaking]` becomes a header tag.
- **Single-select:** `- ( ) Label` / `- (*) Label` (recommended).
- **Multi-select:** `- [ ] Label` / `- [*] Label` (recommended).
- **Short codes (optional):** `A1: Label` shows a compact code badge.
- **Details & trade-offs (optional):** ` — detail` after the label, or indented `+ pro` / `- con` lines beneath the option. Inline links and `` `code` `` work in labels, details, and trade-offs.
- **Freeform text only:** omit options and write `___ Placeholder text`.

## Visual variant comparisons (images & SVGs)

Put `![alt](path-or-url)` indented under each option to compare UI mockups,
screenshots, diagrams, generated images, or `.svg` files side-by-side:

````markdown
```decision
## Hero layout
- ( ) A: Split hero — screenshot right, value prop left
  ![Split hero](mockups/hero-split.png)
  + Product visible above the fold
  - Tighter headline width on small screens
- ( ) B: Centered minimal — headline above screenshot
  ![Centered minimal](mockups/hero-centered.png)
  + Strongest headline hierarchy
  - Screenshot sits lower on 13" screens
```
````

- When **2 or more options have images**, the card automatically widens into a side-by-side visual grid with click-to-zoom lightbox comparison (`←`/`→` flips between variants, `Enter` picks).
- Supported image sources: workspace-relative paths (`mockups/a.png`), thread storage (`thread-storage:a.png`), absolute host paths (`/path/to/a.png`), or `https://` URLs. Supported formats: `.png`, `.jpg`, `.webp`, `.gif`, `.avif`, `.svg`.
- For HTML/UI prototypes, save screenshots (or `.svg` files) and reference them with `![alt](path)` rather than embedding HTML inside the block.

## Automation & fallback

Scripts may also put JSON (`{ "title", "tags", "options": [{ "label", "image", "pros", "cons" }] }` or an array) inside a `decision` fence. If the plugin is disabled or viewed in the CLI (`bb thread log`), Markdown blocks remain directly readable as plain text.
