Turns structured decision blocks in assistant replies into interactive choice cards so you can triage, approve, or answer multiple questions asynchronously without pausing the agent's turn.

## What you get

- Inline cards inside assistant messages supporting single-select radio options, multi-select checkboxes, Markdown context with links, recommended option badges, and freeform text inputs.
- Multi-block staging across an entire reply: separate decision blocks interleaved with prose collect into a single bar above the thread composer with clickable jump chips and one-click Fill recommended.
- Optional notes on top of any chosen option or completely custom freeform answers on every card.
- Direct send from the staging bar or one-click insertion into the composer draft so you can combine decisions with your own message.
- Compact answered receipts stored per thread and synced across devices and reloads, with an Edit action to revisit any decision.
- A bundled agent skill that teaches every provider when and how to emit decision blocks.

## How it works

Agents emit `decision` or `decisions` fenced Markdown blocks using `- ( )` / `- (*)` for single-choice options and `- [ ]` / `- [*]` for multi-choice checkboxes (or JSON for scripts). The frontend renders each block through bb's code fence renderer slot and coordinates selections across blocks in a bar above the composer. Submitting sends a clean Markdown reply and stores each block's answered receipt in the plugin's SQLite database. If the plugin is disabled or viewed in the CLI, the blocks stay readable plain Markdown.

## Requirements

- bb 0.52 or newer. No external services, accounts, or configuration needed.
