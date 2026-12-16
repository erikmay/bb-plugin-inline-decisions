# Inline Decisions

Render interactive decision cards inside agent replies and send choices across multiple blocks together.

![Interactive decision cards inside an assistant reply with staged choices above the composer](screenshots/decisions.png)

When an agent presents several choices in a reply — inbox triage, release approvals, architecture trade-offs, or visual design variants — Inline Decisions turns `decision` and `decisions` fenced blocks into clickable cards right inside the message. Compare options with trade-offs or side-by-side images, pick across one or many blocks, add custom answers or notes, and send everything together in one reply without blocking the agent's turn.

## What you get

- **Inline decision cards:** `decision` and `decisions` fenced Markdown blocks render directly inside assistant messages with Markdown context, header tags (`[Due Dec 23]`, `[Breaking]`), radio options, checkboxes, structured `+`/`-` trade-offs, and a right-aligned `Recommended` rail.
- **Visual variant comparison:** options with `![alt](path-or-url)` images automatically widen into a side-by-side card grid with click-to-zoom lightbox comparison (`←`/`→` flips between variants, `Enter` selects). Loads remote URLs, workspace files, thread storage, and host paths safely.
- **Multiple blocks, one reply:** separate blocks interleaved with prose — or several `##` headings inside one block — collect into a single staging bar above the thread composer with one-click `+N recommended`, direct Send, and ⌘/Ctrl-Queue during running turns.
- **Custom answers as selectable cards:** typing a custom answer or note and pressing Enter (or clicking outside) turns it into a selectable option card you can toggle, edit, or remove.
- **Persistent receipts:** submitted cards collapse into compact answered summaries (with thumbnails for visual choices) synced across devices and reloads, with an Edit action to revise later.
- **Works with [Quick Actions](https://github.com/erikmay/bb-plugin-quick-actions):** its suggestion chips never repeat a card's choices. Other plugins can do the same through the discoverable `inline-decisions.v1.extract` RPC, which returns a reply's cards and the reply with each card replaced by a one-line summary.
- **Agent skill included:** ships an `inline-decisions` skill so agents in any provider write short, scannable decision cards and visual comparisons automatically.

## Requirements

- bb ≥ 0.52

## Install

From the bb marketplace (bb-community):

    bb plugin install inline-decisions

Or straight from GitHub:

    bb plugin install git:https://github.com/erikmay/bb-plugin-inline-decisions.git

No configuration is required. Agents pick up the bundled `inline-decisions` skill automatically on the next turn.

## How it works

Agents write a normal fenced code block using `decision` or `decisions` as the language:

````markdown
```decision
## Hero layout [Due Dec 23]
- (*) A: Split hero — value prop left, screenshot right
  ![Split hero](mockups/hero-split.png)
  + Product visible above the fold
  - Tighter headline width on small screens
- ( ) B: Centered minimal — headline above screenshot
  ![Centered minimal](mockups/hero-centered.png)
  + Strongest headline hierarchy
  - Screenshot sits lower on small screens
```
````

- `- ( )` and `- (*)` create single-select radio options (`*` marks the recommended option).
- `- [ ]` and `- [*]` create multi-select checkboxes.
- Indented `+ pro` / `- con` lines render structured trade-offs; trailing `[Tag]` on `##` headings renders header pills.
- Indented `![alt](src)` images switch the decision automatically into a side-by-side visual grid inside bb's wide-block container. Local images are served through the plugin's authenticated `/media` endpoint with extension allowlisting, path confinement, and magic-byte validation.
- `___ Placeholder` creates a freeform text-only decision; JSON objects or arrays are also parsed for scripted output.

Selections stay staged in a bar above the composer. Click **Send** to send the formatted Markdown reply right away, or hold ⌘/Ctrl during a running turn to **Queue** after the current run. Answered block receipts are stored in the plugin's SQLite database and cleared automatically when a thread is deleted.

## Notes

- Uses bb's experimental `experimental_codeFenceRenderer`, `experimental_WideBlock`, and `experimental_ImageLightbox` APIs.
- If the plugin is disabled or a reply is viewed in the CLI (`bb thread log`), the fenced Markdown stays readable as plain text.

## Development

    pnpm install
    pnpm check
    pnpm build
    bb plugin install . --yes

## License

MIT © Erik May
