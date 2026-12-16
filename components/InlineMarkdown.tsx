import { Fragment, type ReactNode } from "react";
import { UrlLink } from "@get-bb/plugin-sdk/app";

const TOKEN_RE =
  /(\[([^\]]+)\]\((https?:\/\/[^\s)]+)\)|`([^`]+)`|\*\*([^*]+)\*\*|\*([^*]+)\*)/g;

/**
 * Safely render a small subset of inline Markdown (`[label](https://...)`,
 * `` `code` ``, `**bold**`, `*italic*`) as React elements with zero raw HTML.
 * Links stop click propagation so clicking a link inside an option row opens
 * the URL without toggling the option.
 */
export function InlineMarkdown({ text }: { text: string }) {
  const nodes: ReactNode[] = [];
  let lastIndex = 0;
  let key = 0;

  for (const match of text.matchAll(TOKEN_RE)) {
    const start = match.index ?? 0;
    if (start > lastIndex) {
      nodes.push(<Fragment key={key++}>{text.slice(lastIndex, start)}</Fragment>);
    }

    if (match[2] !== undefined && match[3] !== undefined) {
      nodes.push(
        <UrlLink
          key={key++}
          href={match[3]}
          onClick={(event) => event.stopPropagation()}
          onKeyDown={(event) => event.stopPropagation()}
          className="text-primary underline decoration-primary/40 underline-offset-2 hover:decoration-primary"
        >
          {match[2]}
        </UrlLink>,
      );
    } else if (match[4] !== undefined) {
      nodes.push(
        <code
          key={key++}
          className="rounded bg-surface-recessed px-1 py-0.5 font-mono text-[0.85em] text-foreground"
        >
          {match[4]}
        </code>,
      );
    } else if (match[5] !== undefined) {
      nodes.push(
        <strong key={key++} className="font-semibold text-foreground">
          {match[5]}
        </strong>,
      );
    } else if (match[6] !== undefined) {
      nodes.push(<em key={key++}>{match[6]}</em>);
    }

    lastIndex = start + match[0].length;
  }

  if (lastIndex < text.length) {
    nodes.push(<Fragment key={key++}>{text.slice(lastIndex)}</Fragment>);
  }

  return <>{nodes}</>;
}
