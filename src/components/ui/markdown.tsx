"use client";

import { memo, useRef, useState } from "react";
import ReactMarkdown from "react-markdown";
import remarkGfm from "remark-gfm";
import rehypeHighlight from "rehype-highlight";
import { Check, Copy } from "lucide-react";

/**
 * Drop fenced code blocks that are just a dumped file (info string names a
 * path/file, e.g. ```html index.html). The file lives on disk under the
 * project folder, so the raw dump is noise in the chat transcript.
 */
function stripFileFencedBlocks(content: string): string {
  const lines = content.split("\n");
  const kept: string[] = [];
  const isFileRef = (info: string) =>
    /\S+\.(html?|css|js|jsx|ts|tsx|mjs|cjs|py|json|txt|md|xml|svg|csv|log|ini|toml|sql)\b/.test(info) ||
    info.includes("/") ||
    info.includes("\\");
  for (let i = 0; i < lines.length; i++) {
    const m = /^(```|~~~)\s*([\w+-]*)\s*(.*)?$/.exec(lines[i]);
    if (m && isFileRef(m[3] ?? "")) {
      // Skip the opening fence and the block body up to the closing fence.
      let j = i + 1;
      while (j < lines.length && !/^(```|~~~)/.test(lines[j])) j++;
      i = j; // skip the closing fence on the next iteration
      continue;
    }
    kept.push(lines[i]);
  }
  return kept.join("\n");
}

function CopyablePre({
  children,
  ...props
}: React.HTMLAttributes<HTMLPreElement> & { children?: React.ReactNode }) {
  const ref = useRef<HTMLPreElement>(null);
  const [copied, setCopied] = useState(false);
  const [open, setOpen] = useState(false);
  const [collapsed, setCollapsed] = useState(false);
  const measuredRef = useRef(false);

  const getText = () => ref.current?.innerText ?? "";

  const copy = async () => {
    try {
      await navigator.clipboard.writeText(getText());
      setCopied(true);
      setTimeout(() => setCopied(false), 1500);
    } catch {
      // clipboard unavailable
    }
  };

  // Collapse big dumps by default so they don't swallow the chat.
  const setRefs = (el: HTMLPreElement | null) => {
    (ref as React.MutableRefObject<HTMLPreElement | null>).current = el;
    if (el && !measuredRef.current) {
      measuredRef.current = true;
      const t = el.innerText ?? "";
      const lines = t ? t.split("\n").length : 0;
      if (lines > 18 || t.length > 900) setCollapsed(true);
    }
  };

  const isCollapsed = collapsed && !open;
  const lineCount = (ref.current?.innerText ?? "").split("\n").filter(Boolean).length;

  return (
    <div className="group/pre relative my-2 overflow-hidden rounded-xl border border-ink-700/70 bg-ink-900/60">
      <div className="flex items-center justify-between gap-2 border-b border-ink-700/50 px-3 py-1.5 text-[11px] text-muted">
        <span className="truncate">{collapsed ? `Code (${lineCount || "…"} lines)` : "Code"}</span>
        <div className="flex items-center gap-1.5">
          {collapsed && (
            <button
              type="button"
              onClick={() => setOpen((v) => !v)}
              className="rounded-md px-2 py-0.5 text-muted transition hover:bg-ink-800 hover:text-fg"
            >
              {open ? "Hide" : "Show"}
            </button>
          )}
          <button
            type="button"
            onClick={copy}
            className="inline-flex items-center gap-1 rounded-md px-2 py-0.5 text-muted transition hover:bg-ink-800 hover:text-fg"
            aria-label="Copy code"
          >
            {copied ? <Check className="h-3 w-3 text-emerald-400" /> : <Copy className="h-3 w-3" />}
            {copied ? "Copied" : "Copy"}
          </button>
        </div>
      </div>
      <pre
        ref={setRefs}
        {...props}
        className={(props.className ? props.className + " " : "") + (isCollapsed ? "max-h-0 !overflow-hidden !p-0 !m-0 opacity-0" : "!mt-0 !rounded-t-none !border-0")}
        aria-hidden={isCollapsed ? true : undefined}
      >
        {children}
      </pre>
    </div>
  );
}

const MD_COMPONENTS = {
  pre: CopyablePre as never,
  a: ({ children, href, ...props }: React.AnchorHTMLAttributes<HTMLAnchorElement> & { href?: string }) => {
    const safe = typeof href === "string" && /^(https?:\/\/|mailto:|#|\/)/i.test(href.trim());
    if (!safe) return <span {...props}>{children}</span>;
    return (
      <a href={href} target="_blank" rel="noopener noreferrer" {...props}>
        {children}
      </a>
    );
  }
};

/**
 * Markdown renderer memoized on `content` — while the user types in the composer
 * the chat re-renders, but already-rendered messages skip the markdown/highlight
 * pass, which keeps typing instant in long conversations.
 */
export const Markdown = memo(function Markdown({ content }: { content: string }) {
  return (
    <div className="md">
      <ReactMarkdown remarkPlugins={[remarkGfm]} rehypePlugins={[rehypeHighlight]} components={MD_COMPONENTS}>
        {stripFileFencedBlocks(content)}
      </ReactMarkdown>
    </div>
  );
});
