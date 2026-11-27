"use client";

import { useId, useState, type ReactNode } from "react";
import { rulesParagraphs } from "@/lib/srd";

export type RulesTipContent = {
  title: string;
  facts: string[];
  body: string;
};

/**
 * A small "i" button that shows rules text. Hover shows it while the pointer is there.
 * Focus or a tap pins it open until focus moves away or Escape is pressed.
 */
export function RulesTip({ content, children }: { content: RulesTipContent | null; children?: ReactNode }) {
  const [hovered, setHovered] = useState(false);
  const [pinned, setPinned] = useState(false);
  const id = useId();
  if (!content) return children ? <>{children}</> : null;
  const open = hovered || pinned;
  const paragraphs = rulesParagraphs(content.body);
  return (
    <span
      className="rules-tip"
      onMouseEnter={() => setHovered(true)}
      onMouseLeave={() => setHovered(false)}
      onKeyDown={(event) => {
        if (event.key !== "Escape") return;
        setPinned(false);
        setHovered(false);
      }}
    >
      {children}
      <button
        type="button"
        className="rules-tip-button"
        aria-label={`About ${content.title}`}
        aria-expanded={open}
        aria-describedby={open ? id : undefined}
        onFocus={() => setPinned(true)}
        onBlur={() => setPinned(false)}
        onClick={() => setPinned(true)}
      >
        i
      </button>
      {open ? (
        <span role="tooltip" id={id} className="rules-tip-panel">
          <span className="rules-tip-title">{content.title}</span>
          {content.facts.length ? <span className="rules-tip-facts">{content.facts.join(" · ")}</span> : null}
          {paragraphs.map((text, index) => <span key={index} className="rules-tip-text">{text}</span>)}
        </span>
      ) : null}
    </span>
  );
}
