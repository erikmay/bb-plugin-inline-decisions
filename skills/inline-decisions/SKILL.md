---
name: inline-decisions
description: "Render interactive decision cards inline in assistant messages so the user can pick options across one or more blocks and send all answers together."
---

# Inline decisions

Use this when the user should make **one or more decisions** directly inside
your reply without pausing or blocking your turn: inbox or notification triage,
batch approvals, multi-topic follow-ups, architecture trade-offs, or choosing
among concrete options.

Write a fenced code block with language `decision` (or `decisions`). You can
place **multiple separate blocks** interleaved with normal prose, or group
multiple `##` headings inside one block. The user's picks across every block in
the reply combine into one clean answer bar above the composer.

Do not announce or repeat the options in prose right above or below the block —
the card is already part of your reply.

## Syntax

````markdown
```decision
## B · CHECK24: Cashback receipt rejected
The uploaded invoice was inside the 14-day withdrawal window.

- (*) B1: Do nothing — cashback arrives automatically once Telekom confirms; archive the email
- ( ) B2: Upload a newer invoice — issued after Dec 9 via the link in the email
```
````

- **Heading (`## Title`):** optional decision title. A leading short prefix such
  as `## A · …`, `## B: …`, or `## 1. …` renders as a compact badge.
- **Context:** any normal Markdown (paragraphs, bullet lists, inline code,
  links) between the heading and the options renders inside the card.
- **Single-select options:** `- ( ) Label` for an option, `- (*) Label` for the
  recommended option.
- **Multi-select options:** `- [ ] Label` for a checkbox option, `- [*] Label`
  for a recommended checkbox option.
- **Short codes (optional):** prefix an option with `A1: ` (or `[A1] `) to show
  a compact code badge (`A1`, `B2`, etc.).
- **Option details (optional):** separate a secondary description with ` — `
  (em dash) or put indented continuation lines beneath the option. Inline links
  and code work inside option labels and descriptions.
- **Freeform text only:** omit options and write `___ Placeholder text` to show
  a text input card.
- **Built-in custom note / "Other":** every decision card automatically includes
  an input for a custom answer or a note on top of a chosen option (for example
  picking `B2` and typing "more polite"), so do not add a filler "Other" option.

## Multi-select and grouped blocks

````markdown
```decisions
## A · Which domains should we keep?
- [*] maypost.de — restore with mailboxes (deadline Dec 23)
- [ ] maypost.com
- [ ] nutzerbewertung.ch — expires Jan 13
- [*] pieep.com — enable Cloudflare auto-renew

## B · Google sign-in on iPhone (Dec 12)
- (*) B1: That was me — archive the alert
- ( ) B2: Unknown — [review activity](https://myaccount.google.com/notifications)
```
````

## JSON form (for scripts and automations)

A `decision` or `decisions` fence whose body starts with `{` or `[` is also
parsed as JSON:

````markdown
```decision
{
  "title": "Deploy release 1.4?",
  "description": "All checks passed on main.",
  "multi": false,
  "options": [
    { "code": "D1", "label": "Deploy now", "recommended": true },
    { "code": "D2", "label": "Wait until Monday" }
  ]
}
```
````

Arrays of decision objects or `{ "decisions": [...] }` are accepted as well.

## Fallback

If the plugin is disabled or the reply is read in the CLI (`bb thread log`),
the fenced Markdown block remains directly readable as plain text.
