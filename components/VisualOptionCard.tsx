import { useState } from "react";
import { Icon } from "@/components/ui/icon";
import { cn } from "@/lib/utils";
import type { DecisionOption } from "../lib/parser";
import { InlineMarkdown } from "./InlineMarkdown";

export function TradeoffList({
  pros,
  cons,
}: {
  pros: readonly string[];
  cons: readonly string[];
}) {
  if (pros.length === 0 && cons.length === 0) return null;
  return (
    <div className="mt-1.5 flex flex-col gap-0.5 text-xs leading-snug">
      {pros.map((pro, idx) => (
        <div
          key={`p-${idx}`}
          className="grid grid-cols-[12px_1fr] items-baseline gap-1.5"
        >
          <span
            aria-label="Pro"
            className="text-center font-mono font-semibold text-success"
          >
            +
          </span>
          <span className="min-w-0 text-muted-foreground">
            <InlineMarkdown text={pro} />
          </span>
        </div>
      ))}
      {cons.map((con, idx) => (
        <div
          key={`c-${idx}`}
          className="grid grid-cols-[12px_1fr] items-baseline gap-1.5"
        >
          <span
            aria-label="Con"
            className="text-center font-mono font-semibold text-destructive"
          >
            −
          </span>
          <span className="min-w-0 text-muted-foreground">
            <InlineMarkdown text={con} />
          </span>
        </div>
      ))}
    </div>
  );
}

function fileDisplayName(src: string): string {
  const clean = src.split(/[?#]/)[0] ?? src;
  const last = clean.split(/[/:\\]/).pop();
  return last || src;
}

export function VisualOptionCard({
  option,
  imageUrl,
  isMulti,
  selected,
  dimmed,
  emphasizeRecommended,
  interactive,
  touch,
  onToggle,
  onZoom,
}: {
  option: DecisionOption;
  imageUrl: string | null;
  isMulti: boolean;
  selected: boolean;
  dimmed: boolean;
  emphasizeRecommended: boolean;
  interactive: boolean;
  touch: boolean;
  onToggle: () => void;
  onZoom: () => void;
}) {
  const [failed, setFailed] = useState(false);
  const imageAlt = option.image?.alt || option.label;
  const fallbackName = option.image ? fileDisplayName(option.image.src) : "";

  return (
    <div
      data-visual-option-card=""
      className={cn(
        "flex flex-col overflow-hidden rounded-xl border text-left transition-all",
        selected
          ? "border-primary/55 bg-primary/10 ring-1 ring-primary/20"
          : emphasizeRecommended
            ? "border-border/80 border-l-2 border-l-primary/55 bg-primary/[0.03] hover:border-border hover:bg-accent/50"
            : "border-border/80 bg-background hover:border-border",
        dimmed && "opacity-55 hover:opacity-100",
      )}
    >
      {/* Media preview stage — clicking zooms into Lightbox without toggling selection. */}
      <button
        type="button"
        disabled={!imageUrl || failed}
        aria-label={`Inspect ${imageAlt}`}
        title="Inspect full size"
        onClick={onZoom}
        className={cn(
          "group/media relative block aspect-[16/10] w-full overflow-hidden border-b border-border/60 bg-surface-recessed/70 text-left outline-none focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-ring",
          imageUrl && !failed ? "cursor-zoom-in" : "cursor-default",
        )}
      >
        {imageUrl && !failed ? (
          <>
            <img
              src={imageUrl}
              alt={imageAlt}
              title={option.image?.title ?? undefined}
              referrerPolicy="no-referrer"
              loading="lazy"
              decoding="async"
              onError={() => setFailed(true)}
              className="size-full object-contain p-1.5 transition-transform duration-150 group-hover/media:scale-[1.01]"
            />
            <span
              aria-hidden
              className={cn(
                "pointer-events-none absolute right-2 top-2 grid size-7 place-items-center rounded-md border border-border/70 bg-background/85 text-foreground shadow-xs backdrop-blur-xs transition-opacity",
                touch
                  ? "opacity-90"
                  : "opacity-0 group-hover/media:opacity-100 group-focus-visible/media:opacity-100",
              )}
            >
              <Icon name="Maximize2" fallback="Image" className="size-3.5" />
            </span>
          </>
        ) : (
          <div className="flex size-full flex-col items-center justify-center gap-1.5 px-4 text-center text-xs text-muted-foreground">
            <Icon name="Image" className="size-5 opacity-50" aria-hidden />
            <span className="max-w-full truncate font-mono text-[11px]">
              {fallbackName || "Image unavailable"}
            </span>
            <span className="text-[11px] opacity-75">Preview unavailable</span>
          </div>
        )}
      </button>

      {/* Sibling selection footer — clicking toggles selection without nested buttons. */}
      <div
        role={isMulti ? "checkbox" : "radio"}
        aria-checked={selected}
        aria-disabled={!interactive || undefined}
        tabIndex={interactive ? 0 : -1}
        onClick={(event) => {
          if (!interactive) return;
          if ((event.target as HTMLElement).closest("a")) return;
          onToggle();
        }}
        onKeyDown={(event) => {
          if (!interactive) return;
          if (event.key === " " || event.key === "Enter") {
            event.preventDefault();
            onToggle();
          }
        }}
        className={cn(
          "group flex flex-1 items-start gap-2.5 px-3 text-sm leading-[1.375] outline-none",
          touch ? "min-h-12 py-2.5" : "py-2.5",
          interactive
            ? "cursor-pointer focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-ring"
            : "cursor-default opacity-80",
        )}
      >
        <span aria-hidden className="flex h-[1.375em] shrink-0 items-center">
          <span
            className={cn(
              "flex size-4 items-center justify-center border transition-colors",
              isMulti ? "rounded-[4px]" : "rounded-full",
              selected
                ? "border-primary bg-primary text-primary-foreground"
                : "border-input bg-background group-hover:border-foreground/40",
            )}
          >
            {selected ? (
              isMulti ? (
                <Icon name="Check" className="size-3" />
              ) : (
                <span className="size-1.5 rounded-full bg-primary-foreground" />
              )
            ) : null}
          </span>
        </span>

        <div className="min-w-0 flex-1">
          <div className="flex flex-wrap items-center gap-x-2 gap-y-1">
            {option.code ? (
              <span
                className={cn(
                  "font-mono text-xs font-semibold leading-none",
                  selected ? "text-primary" : "text-muted-foreground",
                )}
              >
                {option.code}
              </span>
            ) : null}
            <span className="font-medium leading-[1.375] text-foreground">
              <InlineMarkdown text={option.label} />
            </span>
            {option.recommended ? (
              <span className="ml-auto inline-flex shrink-0 items-center rounded-full bg-primary/10 px-2 py-0.5 text-[11px] font-medium leading-none text-primary">
                Recommended
              </span>
            ) : null}
          </div>
          {option.description ? (
            <div className="mt-1 whitespace-pre-line text-xs leading-snug text-muted-foreground">
              <InlineMarkdown text={option.description} />
            </div>
          ) : null}
          <TradeoffList pros={option.pros} cons={option.cons} />
        </div>
      </div>
    </div>
  );
}
