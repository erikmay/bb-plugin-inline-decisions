# Changelog

## 0.3.0 - 2026-12-16

### Minor Changes

- Let other plugins see a reply's decision cards: the discoverable `inline-decisions.v1.extract` RPC returns each card's title and options, and the reply with every card replaced by a one-line summary. Quick Actions uses it so its suggestion chips never repeat a card's choices.

## 0.2.0 - 2026-12-16

- Side-by-side visual variant cards in `experimental_WideBlock` when 2+ options include Markdown images (`![alt](src)`), with a secure local `/media` proxy (workspace, thread storage, host paths, and hostless `bb-harness` threads) and `experimental_ImageLightbox` A↔B flick comparison (`Enter` selects, `Space` toggles).
- Structured `+` / `-` option trade-offs, trailing `[Tag]` header pills on `##` headings, right-aligned `Recommended` rail with subtle accent line, soft `line-clamp-3` context overflow, dimmed unselected options, hover-revealed source toggle, and a compact `Add custom answer…` / `Add note…` trigger.
- Custom answers and notes use an auto-growing textarea and commit on `Enter` or blur into selectable `Custom` / `Note` option cards.
- Holding ⌘/Ctrl while a run is active switches the primary button from `Send` (`steer-if-supported`) to `Queue` (`queue-if-active`); removed the secondary `Composer` button.
- Tightened `inline-decisions` skill guidance for concise, scannable decision cards and visual comparisons.

## 0.1.0 - 2026-12-16

- Initial release with inline `decision` and `decisions` code-fence cards (single-select, multi-select, freeform text, Markdown context, recommended badges, and inline notes).
- Sticky staging bar above the thread composer combining selections across multiple blocks, with one-click `+N recommended` and direct Send.
- Server-persisted answered receipts in SQLite with realtime sync across devices and automatic cleanup on thread deletion.
- Bundled `inline-decisions` agent skill.
