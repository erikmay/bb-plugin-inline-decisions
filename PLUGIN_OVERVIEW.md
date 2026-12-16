Turns structured decision blocks in assistant replies into interactive choice cards so you can compare options, inspect visual variants side-by-side, and answer multiple questions asynchronously without pausing the agent's turn.

## What you get

- Inline cards inside assistant messages with radio options, multi-select checkboxes, structured `+`/`-` trade-offs, header tags, Markdown context, right-aligned recommended badges, and freeform inputs.
- Side-by-side visual variant cards when two or more options include Markdown images, widening into bb's wide-block layout with click-to-zoom lightbox comparison (`←`/`→` flips variants, `Enter` selects).
- Multi-block staging across a reply in one bar above the thread composer, with one-click `+N recommended`, direct Send, and ⌘/Ctrl-Queue during running turns.
- Custom answers and notes that commit into selectable option cards on Enter or blur.
- Compact answered receipts (with thumbnails for visual picks) stored per thread and synced across reloads and devices, with an Edit action to revisit decisions.
- A bundled agent skill teaching every provider how to write scannable decision cards and visual comparisons.

## How it works

Agents emit `decision` or `decisions` fenced Markdown blocks using `- ( )`/`- (*)` for single-choice options, `- [ ]`/`- [*]` for checkboxes, indented `+`/`-` lines for trade-offs, and `![alt](path-or-url)` for visual variants (or JSON for scripts). Local images load through the plugin's authenticated media route with path confinement and magic-byte validation. Submitting sends a clean Markdown reply and stores receipts in SQLite. Without the plugin, blocks remain readable plain Markdown.

## Requirements

- bb 0.52 or newer. No external services, accounts, or configuration needed.
