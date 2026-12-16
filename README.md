# Inline Decisions

Render interactive decision cards inside agent replies and send choices across multiple blocks together.

![Interactive decision cards inside an assistant reply with staged choices above the composer](screenshots/decisions.png)

When an agent presents several choices in a reply — inbox triage, release approvals, architecture trade-offs, or batch reviews — Inline Decisions turns `decision` and `decisions` fenced blocks into clickable cards right inside the message. Pick across one or many blocks, add notes or custom answers, and send everything together in one reply without blocking the agent's turn.

## What you get

- **Inline decision cards:** `decision` and `decisions` fenced Markdown blocks render directly inside assistant messages with Markdown context, clickable links, radio options, checkboxes, recommended badges, and freeform text fields.
- **Multiple blocks, one reply:** separate blocks interleaved with prose — or several `##` headings inside one block — collect into a single staging bar above the thread composer.
- **Built-in notes and custom answers:** add a short note on top of any chosen option or type a custom response directly on each decision.
- **One-click recommendations:** fill every remaining recommended option across a multi-decision reply with a single click.
- **Persistent receipts:** submitted cards collapse into compact answered summaries synced across devices and reloads, with an Edit action to revise a decision later.
- **Agent skill included:** ships an `inline-decisions` skill so agents in any provider know when and how to emit decision blocks.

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
## B · Cashback receipt rejected
The uploaded invoice was inside the 14-day withdrawal window.

- (*) B1: Do nothing — cashback arrives automatically once confirmed; archive the email
- ( ) B2: Upload a newer invoice — issued after Dec 9
```
````

- `- ( )` and `- (*)` create single-select radio options (`*` marks the recommended option).
- `- [ ]` and `- [*]` create multi-select checkboxes.
- `___ Placeholder` creates a freeform text-only decision.
- JSON objects or arrays inside a `decision` fence are also parsed for scripted or automated output.

Selections stay staged in a bar above the composer. Click **Send** to send the formatted Markdown reply right away, hold ⌘/Ctrl during a running turn to **Queue** after the current run, or click **Composer** to put the text into the composer draft for further editing. Answered block receipts are stored in the plugin's SQLite database and cleared automatically when a thread is deleted.

## Notes

- Uses bb's experimental `experimental_codeFenceRenderer` slot.
- If the plugin is disabled or a reply is viewed in the CLI (`bb thread log`), the fenced Markdown stays readable as plain text.

## Development

    npm install
    npm run typecheck
    npm test
    bb plugin build
    bb plugin install . --yes

## License

MIT © Erik May
