// Finds the decision cards in an agent reply for other plugins.
//
// Quick Actions (and any other plugin) calls the discoverable
// "inline-decisions.v1.extract" RPC so it does not offer the same choices again
// as follow-up chips. Fences are found the way CommonMark finds them, so a
// decision example inside a longer fence (as in SKILL.md) is not a card.
import { parseDecisionsBlock, type DecisionItem, type DecisionMode } from "./parser"

export const EXTRACT_RPC_METHOD = "inline-decisions.v1.extract"

/** Longest reply the extract RPC accepts, in characters. */
export const MAX_EXTRACT_CHARS = 200_000

export interface ExtractedOption {
  code: string | null
  label: string
}

export interface ExtractedDecision {
  /** Heading badge such as "A", or null. */
  badge: string | null
  /** Heading without badge and tags, or an empty string. */
  title: string
  mode: DecisionMode
  options: ExtractedOption[]
}

export interface ExtractResult {
  /** The reply with every decision card replaced by a one-line "[Decision card: …]" summary. */
  text: string
  decisions: ExtractedDecision[]
}

const DECISION_LANGUAGES = new Set(["decision", "decisions"])
const OPEN_FENCE_RE = /^ {0,3}(`{3,}|~{3,})(.*)$/
const CLOSE_FENCE_RE = /^ {0,3}(`{3,}|~{3,})[ \t]*$/

function summarize(item: DecisionItem): string {
  const heading = item.rawTitle || item.title || "Untitled decision"
  if (item.mode === "text" || item.options.length === 0) return `[Decision card: ${heading} — free-text answer]`
  const kind = item.mode === "multi" ? "pick any" : "pick one"
  const options = item.options.map((option) => (option.code ? `${option.code}: ${option.label}` : option.label)).join(" | ")
  return `[Decision card: ${heading} — ${kind}: ${options}]`
}

function toExtracted(item: DecisionItem): ExtractedDecision {
  return {
    badge: item.badge,
    title: item.title,
    mode: item.mode,
    options: item.options.map((option) => ({ code: option.code, label: option.label }))
  }
}

/** Replace the decision cards in a Markdown reply with summaries and list them. Never throws. */
export function extractDecisionBlocks(markdown: string): ExtractResult {
  const lines = markdown.replace(/\r\n?/g, "\n").split("\n")
  const out: string[] = []
  const decisions: ExtractedDecision[] = []
  let index = 0
  while (index < lines.length) {
    const line = lines[index]!
    const open = OPEN_FENCE_RE.exec(line)
    if (!open) {
      out.push(line)
      index++
      continue
    }
    const marker = open[1]!
    const info = open[2]!.trim()
    // A backtick fence's info string may not contain backticks (CommonMark).
    if (marker.startsWith("`") && info.includes("`")) {
      out.push(line)
      index++
      continue
    }
    // The fence runs to its closing line, or to the end of the reply when unclosed.
    let end = index + 1
    while (end < lines.length) {
      const close = CLOSE_FENCE_RE.exec(lines[end]!)
      if (close && close[1]![0] === marker[0] && close[1]!.length >= marker.length) break
      end++
    }
    const language = (info.split(/\s+/)[0] ?? "").toLowerCase()
    const items = DECISION_LANGUAGES.has(language) ? parseDecisionsBlock(lines.slice(index + 1, end).join("\n")) : []
    if (items.length > 0) {
      for (const item of items) {
        out.push(summarize(item))
        decisions.push(toExtracted(item))
      }
    } else {
      out.push(...lines.slice(index, Math.min(end + 1, lines.length)))
    }
    index = end + 1
  }
  return { text: out.join("\n"), decisions }
}
