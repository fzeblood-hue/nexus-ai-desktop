"use client";

import { memo, useCallback, useEffect, useMemo, useRef, useState } from "react";
import Link from "next/link";
import {
  Check,
  Code2,
  Copy,
  ExternalLink,
  Eye,
  FolderKanban,
  GripHorizontal,
  Maximize2,
  Minimize2,
  Monitor,
  RefreshCw,
  Smartphone,
  Sparkles,
  ZoomIn,
  ZoomOut
} from "lucide-react";
import { Markdown } from "@/components/ui/markdown";
import { cn } from "@/lib/utils";

export interface Artifact {
  html: string;
  title: string;
  /** The rest of the message with the HTML block removed. */
  rest: string;
}

function stripTags(s: string): string {
  return s
    .replace(/<[^>]+>/g, " ")
    .replace(/&nbsp;/g, " ")
    .replace(/&amp;/g, "&")
    .replace(/\s+/g, " ")
    .trim();
}

/** Does this code block look like a runnable app / UI rather than a snippet? */
function looksLikeApp(html: string): boolean {
  const t = html.trim().toLowerCase();
  if (t.length < 80) return false;
  if (/^<!doctype html|<html[\s>]/.test(t)) return true;
  const hasBody = /<body[\s>]/.test(t);
  const hasStyle = /<style[\s>]/.test(t) || /\sstyle=/.test(t);
  const hasScript = /<script[\s>]/.test(t);
  const tagCount = (
    t.match(/<(div|section|main|button|canvas|svg|input|select|nav|header|table|form|ul|ol|li|h1|h2|p|label|a)[\s>]/g) || []
  ).length;
  return tagCount >= 4 && (hasStyle || hasScript || hasBody);
}

/**
 * Find the first runnable HTML block in an assistant reply. The block is pulled
 * out so the chat can render it as a live interactive preview instead of a wall
 * of code.
 */
export function extractArtifact(markdown: string): Artifact | null {
  if (!markdown || !markdown.includes("```")) return null;
  const re = /```([^\n]*)\n([\s\S]*?)```/g;
  let m: RegExpExecArray | null;
  while ((m = re.exec(markdown)) !== null) {
    const info = (m[1] || "").trim().toLowerCase();
    const lang = info.split(/\s+/)[0].replace(/^language-/, "");
    const body = m[2];
    const langOk = !lang || lang === "html" || lang === "htm" || lang === "svg" || lang === "xml";
    if (!langOk) continue;
    if (!looksLikeApp(body)) continue;
    const titleMatch =
      body.match(/<title[^>]*>([\s\S]*?)<\/title>/i) || body.match(/<h1[^>]*>([\s\S]*?)<\/h1>/i);
    const title = (titleMatch ? stripTags(titleMatch[1]) : "").slice(0, 60) || "Interactive preview";
    const rest = (markdown.slice(0, m.index) + markdown.slice(m.index + m[0].length)).replace(/\n{3,}/g, "\n\n").trim();
    return { html: body.trim(), title, rest };
  }
  return null;
}

/**
 * Sandboxed iframes get an opaque origin where localStorage throws. Give the
 * app a tiny in-memory stand-in so prototypes that remember state keep working.
 */
const STORAGE_SHIM = `<script>(function(){try{window.localStorage.getItem("__nexus__");}catch(e){var m={};var api={getItem:function(k){return Object.prototype.hasOwnProperty.call(m,k)?m[k]:null;},setItem:function(k,v){m[k]=String(v);},removeItem:function(k){delete m[k];},clear:function(){m={};},key:function(i){return Object.keys(m)[i]||null;}};try{Object.defineProperty(api,"length",{get:function(){return Object.keys(m).length;}});Object.defineProperty(window,"localStorage",{value:api,configurable:true});}catch(_){}}})();</script>`;

/** Tells the card how tall the app's content is so it can grow up to a capped height. */
const RESIZE_SCRIPT = `<script>(function(){var lastH=0;function post(){try{var d=document.documentElement,b=document.body;var h=Math.max(d?d.scrollHeight:0,b?b.scrollHeight:0,b?b.offsetHeight:0);h=Math.ceil(h);if(h>0&&Math.abs(h-lastH)>4){lastH=h;parent.postMessage({type:"nexus-artifact-height",height:h},"*");}}catch(e){}}window.addEventListener("load",post);window.addEventListener("resize",post);document.addEventListener("click",function(){setTimeout(post,160);},true);document.addEventListener("input",function(){setTimeout(post,160);},true);document.addEventListener("change",function(){setTimeout(post,160);},true);setTimeout(post,120);setTimeout(post,450);setTimeout(post,1200);if(window.ResizeObserver){try{new ResizeObserver(post).observe(document.documentElement);}catch(e){}}})();</script>`;
const VIEWPORT_META = `<meta name="viewport" content="width=device-width, initial-scale=1">`;
/** Inline preview never grows taller than this — taller apps scroll inside the frame. */
const MAX_INLINE_HEIGHT = 560;
const MIN_PREVIEW_HEIGHT = 200;
const MAX_RESIZED_HEIGHT = 900;
const MOBILE_WIDTH = 390;

function withShim(html: string): string {
  let out = html;
  const inject = `${STORAGE_SHIM}${RESIZE_SCRIPT}`;
  if (/<meta[^>]+charset[^>]*>/i.test(out)) {
    out = out.replace(/<meta[^>]+charset[^>]*>/i, (m) => m + VIEWPORT_META + inject);
  } else if (/<head[^>]*>/i.test(out)) {
    out = out.replace(/<head[^>]*>/i, (m) => m + VIEWPORT_META + inject);
  } else if (/<html[^>]*>/i.test(out)) {
    out = out.replace(/<html[^>]*>/i, (m) => `<head>${VIEWPORT_META}${inject}</head>`);
  } else {
    out = `<meta charset="utf-8">${VIEWPORT_META}${inject}` + out;
  }
  if (!/<base\s/i.test(out)) {
    if (/<meta[^>]+charset[^>]*>/i.test(out)) {
      out = out.replace(/<meta[^>]+charset[^>]*>/i, (m) => m + `<base target="_blank">`);
    } else if (/<head[^>]*>/i.test(out)) {
      out = out.replace(/<head[^>]*>/i, (m) => m + `<base target="_blank">`);
    } else {
      out = `<base target="_blank">` + out;
    }
  }
  return out;
}

export const ArtifactPreview = memo(function ArtifactPreview({
  html,
  title,
  defaultHeight = 520,
  projectSrc,
  workspaceHref
}: {
  html: string;
  title: string;
  defaultHeight?: number;
  /** When the artifact belongs to a stored project, load the live project files instead of inline HTML. */
  projectSrc?: string;
  /** Link to the full project workspace (file explorer, terminal, revisions). */
  workspaceHref?: string;
}) {
  const [view, setView] = useState<"preview" | "code">("preview");
  const [expanded, setExpanded] = useState(false);
  const [device, setDevice] = useState<"desktop" | "mobile">("desktop");
  const [zoom, setZoom] = useState(100);
  const [reloadKey, setReloadKey] = useState(0);
  const [copied, setCopied] = useState(false);
  const [loaded, setLoaded] = useState(false);
  const [autoHeight, setAutoHeight] = useState<number | null>(null);
  const [containerW, setContainerW] = useState(0);
  const [customHeight, setCustomHeight] = useState<number | null>(null);
  const [resizing, setResizing] = useState(false);
  const frameRef = useRef<HTMLIFrameElement | null>(null);
  const holderRef = useRef<HTMLDivElement | null>(null);
  const bodyRef = useRef<HTMLDivElement | null>(null);
  const doc = useMemo(() => withShim(html), [html]);
  const usingProject = Boolean(projectSrc);

  const reload = useCallback(() => {
    setLoaded(false);
    setAutoHeight(null);
    setReloadKey((k) => k + 1);
  }, []);

  // Reset transient preview state when the content source changes (new reply).
  useEffect(() => {
    setLoaded(false);
    setAutoHeight(null);
    setReloadKey((k) => k + 1);
  }, [html, projectSrc]);

  useEffect(() => {
    const onMessage = (e: MessageEvent) => {
      const frameEl = frameRef.current;
      if (!frameEl || e.source !== frameEl.contentWindow) return;
      const data = e.data as { type?: unknown; height?: unknown } | null;
      if (!data || data.type !== "nexus-artifact-height" || typeof data.height !== "number") return;
      const h = Math.round(data.height);
      if (!Number.isFinite(h) || h < 80) return;
      setAutoHeight(Math.max(120, Math.min(6000, h + 4)));
    };
    window.addEventListener("message", onMessage);
    return () => window.removeEventListener("message", onMessage);
  }, []);

  // Track the available width so the frame always fits inside the chat column.
  useEffect(() => {
    const el = holderRef.current;
    if (!el) return;
    const update = () => setContainerW(Math.round(el.clientWidth));
    update();
    if (typeof ResizeObserver === "undefined") {
      window.addEventListener("resize", update);
      return () => window.removeEventListener("resize", update);
    }
    const ro = new ResizeObserver(update);
    ro.observe(el);
    return () => ro.disconnect();
  }, [expanded, view]);

  // Escape closes the full-screen preview.
  useEffect(() => {
    if (!expanded) return;
    const onKey = (e: KeyboardEvent) => {
      if (e.key === "Escape") setExpanded(false);
    };
    window.addEventListener("keydown", onKey);
    const prevOverflow = document.body.style.overflow;
    document.body.style.overflow = "hidden";
    return () => {
      window.removeEventListener("keydown", onKey);
      document.body.style.overflow = prevOverflow;
    };
  }, [expanded]);

  // Drag handle under the frame to resize the preview height.
  const onResizeStart = useCallback(
    (e: React.PointerEvent<HTMLDivElement>) => {
      e.preventDefault();
      const startY = e.clientY;
      const rect = bodyRef.current?.getBoundingClientRect();
      const startH = customHeight ?? rect?.height ?? defaultHeight;
      setResizing(true);
      const move = (ev: PointerEvent) => {
        const next = Math.max(MIN_PREVIEW_HEIGHT, Math.min(MAX_RESIZED_HEIGHT, Math.round(startH + ev.clientY - startY)));
        setCustomHeight(next);
      };
      const up = () => {
        setResizing(false);
        window.removeEventListener("pointermove", move);
        window.removeEventListener("pointerup", up);
      };
      window.addEventListener("pointermove", move);
      window.addEventListener("pointerup", up);
    },
    [customHeight, defaultHeight]
  );

  const copyCode = async () => {
    try {
      await navigator.clipboard.writeText(html);
      setCopied(true);
      setTimeout(() => setCopied(false), 1500);
    } catch {
      // clipboard unavailable
    }
  };

  const openSeparately = () => {
    try {
      if (projectSrc) {
        const url = new URL(projectSrc, window.location.origin);
        url.searchParams.set("v", String(Date.now()));
        window.open(url.toString(), "_blank", "noopener,noreferrer");
        return;
      }
      const url = URL.createObjectURL(new Blob([doc], { type: "text/html" }));
      window.open(url, "_blank", "noopener,noreferrer");
      setTimeout(() => URL.revokeObjectURL(url), 60_000);
    } catch {
      // popup blocked
    }
  };

  // Height: explicit drag height wins; otherwise content auto-height capped for inline.
  const contentHeight = Math.min(autoHeight ?? defaultHeight, MAX_INLINE_HEIGHT);
  const inlineHeight = customHeight ?? Math.max(MIN_PREVIEW_HEIGHT, contentHeight);
  const frameHeight = expanded ? "100%" : `${inlineHeight}px`;
  const mobileWidth = Math.max(280, Math.min(MOBILE_WIDTH, Math.max(containerW, 280)));
  const frameWidth = device === "mobile" ? `${mobileWidth}px` : "100%";
  const scale = zoom / 100;

  const toolbar = (
    <div className="flex flex-wrap items-center gap-1.5 border-b border-ink-700/70 bg-ink-850/80 px-2.5 py-2">
      <span className="mr-0.5 flex h-6 w-6 shrink-0 items-center justify-center rounded-lg bg-gradient-to-br from-violet-500 to-fuchsia-500 text-white">
        <Sparkles className="h-3 w-3" />
      </span>
      <div className="min-w-0 flex-1 basis-24">
        <p className="truncate text-[12.5px] font-semibold tracking-tight text-fg">{title}</p>
        <p className="truncate text-[10px] uppercase tracking-wider text-muted/70">
          {usingProject ? "Project preview · live files" : "Interactive app · runs live"}
        </p>
      </div>

      <div className="flex items-center gap-0.5 rounded-lg border border-ink-700/80 bg-ink-950/60 p-0.5" role="group" aria-label="Preview view">
        <button
          type="button"
          onClick={() => setView("preview")}
          aria-pressed={view === "preview"}
          className={cn(
            "inline-flex items-center gap-1 rounded-md px-2 py-1 text-[11px] font-medium transition",
            view === "preview" ? "bg-violet-500/20 text-violet-100" : "text-muted hover:text-fg"
          )}
          title="Preview"
        >
          <Eye className="h-3.5 w-3.5" /> <span className="hidden sm:inline">Preview</span>
        </button>
        <button
          type="button"
          onClick={() => setView("code")}
          aria-pressed={view === "code"}
          className={cn(
            "inline-flex items-center gap-1 rounded-md px-2 py-1 text-[11px] font-medium transition",
            view === "code" ? "bg-violet-500/20 text-violet-100" : "text-muted hover:text-fg"
          )}
          title="Code"
        >
          <Code2 className="h-3.5 w-3.5" /> <span className="hidden sm:inline">Code</span>
        </button>
      </div>

      {view === "preview" && (
        <>
          <div className="flex items-center gap-0.5 rounded-lg border border-ink-700/80 bg-ink-950/60 p-0.5" role="group" aria-label="Preview size">
            <button
              type="button"
              onClick={() => setDevice("desktop")}
              aria-pressed={device === "desktop"}
              className={cn(
                "rounded-md p-1 transition",
                device === "desktop" ? "bg-violet-500/20 text-violet-100" : "text-muted hover:text-fg"
              )}
              title="Desktop view"
              aria-label="Desktop view"
            >
              <Monitor className="h-3.5 w-3.5" />
            </button>
            <button
              type="button"
              onClick={() => setDevice("mobile")}
              aria-pressed={device === "mobile"}
              className={cn(
                "rounded-md p-1 transition",
                device === "mobile" ? "bg-violet-500/20 text-violet-100" : "text-muted hover:text-fg"
              )}
              title="Mobile view"
              aria-label="Mobile view"
            >
              <Smartphone className="h-3.5 w-3.5" />
            </button>
          </div>

          <div className="flex items-center gap-0.5 rounded-lg border border-ink-700/80 bg-ink-950/60 p-0.5" role="group" aria-label="Zoom">
            <button
              type="button"
              onClick={() => setZoom((z) => Math.max(50, z - 10))}
              className="rounded-md p-1 text-muted transition hover:bg-ink-800 hover:text-fg"
              title="Zoom out"
              aria-label="Zoom out"
            >
              <ZoomOut className="h-3.5 w-3.5" />
            </button>
            <button
              type="button"
              onClick={() => setZoom(100)}
              className="w-9 rounded-md py-1 text-center font-mono text-[10.5px] text-muted transition hover:bg-ink-800 hover:text-fg"
              title="Reset zoom to 100%"
              aria-label={`Zoom ${zoom} percent, click to reset`}
            >
              {zoom}%
            </button>
            <button
              type="button"
              onClick={() => setZoom((z) => Math.min(150, z + 10))}
              className="rounded-md p-1 text-muted transition hover:bg-ink-800 hover:text-fg"
              title="Zoom in"
              aria-label="Zoom in"
            >
              <ZoomIn className="h-3.5 w-3.5" />
            </button>
          </div>

          <button
            type="button"
            onClick={reload}
            className="inline-flex h-7 w-7 items-center justify-center rounded-lg text-muted transition hover:bg-ink-800 hover:text-fg"
            title="Refresh preview"
            aria-label="Refresh"
          >
            <RefreshCw className="h-3.5 w-3.5" />
          </button>
        </>
      )}

      <button
        type="button"
        onClick={openSeparately}
        className="inline-flex h-7 w-7 items-center justify-center rounded-lg text-muted transition hover:bg-ink-800 hover:text-fg"
        title="Open separately"
        aria-label="Open separately"
      >
        <ExternalLink className="h-3.5 w-3.5" />
      </button>
      {workspaceHref && (
        <Link
          href={workspaceHref}
          className="inline-flex h-7 items-center gap-1 rounded-lg px-2 text-[11px] font-medium text-violet-200 transition hover:bg-violet-500/15"
          title="Open the full project workspace"
          aria-label="Open project workspace"
        >
          <FolderKanban className="h-3.5 w-3.5" />
          <span className="hidden sm:inline">Workspace</span>
        </Link>
      )}
      <button
        type="button"
        onClick={() => setExpanded((v) => !v)}
        className={cn(
          "inline-flex h-7 items-center gap-1 rounded-lg px-2 text-[11px] font-medium text-muted transition hover:bg-ink-800 hover:text-fg",
          expanded && "bg-violet-500/20 text-violet-100"
        )}
        title={expanded ? "Exit full screen" : "Full screen"}
        aria-label={expanded ? "Exit full screen" : "Full screen"}
      >
        {expanded ? <Minimize2 className="h-3.5 w-3.5" /> : <Maximize2 className="h-3.5 w-3.5" />}
        <span className="hidden md:inline">{expanded ? "Exit" : "Full screen"}</span>
      </button>
    </div>
  );

  const previewBody = (
    <div
      ref={bodyRef}
      className={cn(
        "relative min-w-0 overflow-hidden bg-ink-950/70",
        expanded ? "flex min-h-0 flex-1 flex-col" : ""
      )}
      style={expanded ? undefined : { height: inlineHeight }}
    >
      <div className="flex h-full w-full justify-center">
        <div
          className={cn("relative h-full", device === "mobile" && "rounded-xl border border-ink-700/70 bg-white shadow-xl")}
          style={{ width: device === "mobile" ? frameWidth : "100%", maxWidth: "100%" }}
        >
          <iframe
            ref={frameRef}
            key={`${reloadKey}-${usingProject ? "project" : "inline"}`}
            title={title}
            {...(usingProject
              ? { src: `${projectSrc}${projectSrc?.includes("?") ? "&" : "?"}v=${reloadKey}` }
              : { srcDoc: doc })}
            sandbox={
              usingProject
                ? "allow-scripts allow-same-origin allow-forms allow-modals allow-popups allow-downloads"
                : "allow-scripts allow-forms allow-modals allow-popups allow-downloads allow-pointer-lock"
            }
            allow="fullscreen; autoplay; clipboard-write"
            onLoad={() => setLoaded(true)}
            className="block h-full w-full border-0 bg-white"
            style={{
              zoom: scale,
              height: scale !== 1 ? undefined : "100%"
            }}
          />
          {!loaded && (
            <div className="pointer-events-none absolute inset-0 flex items-center justify-center bg-ink-950/80 text-xs text-muted">
              <span className="text-shimmer font-medium">Rendering preview…</span>
            </div>
          )}
        </div>
      </div>
      {!expanded && (
        <div
          onPointerDown={onResizeStart}
          role="separator"
          aria-orientation="horizontal"
          aria-label="Resize preview height"
          title="Drag to resize preview"
          className={cn(
            "absolute bottom-0 left-1/2 flex h-4 w-16 -translate-x-1/2 cursor-row-resize items-center justify-center rounded-t-md text-muted/50 transition hover:text-violet-300",
            resizing && "text-violet-300"
          )}
        >
          <GripHorizontal className="h-3.5 w-3.5" />
        </div>
      )}
    </div>
  );

  const codeView = (
    <div className="relative max-h-[520px] overflow-auto bg-ink-950/80">
      <button
        type="button"
        onClick={copyCode}
        className="absolute right-2.5 top-2.5 inline-flex items-center gap-1 rounded-lg border border-ink-700 bg-ink-850/90 px-2 py-1 text-[11px] font-medium text-muted transition hover:text-fg"
      >
        {copied ? <Check className="h-3 w-3 text-emerald-400" /> : <Copy className="h-3 w-3" />}
        {copied ? "Copied" : "Copy"}
      </button>
      <pre className="overflow-x-auto p-4 pr-20 text-[12px] leading-5 text-muted">
        <code>{html}</code>
      </pre>
    </div>
  );

  const card = (
    <div
      className={cn(
        "flex min-w-0 flex-col overflow-hidden border border-violet-500/25 bg-ink-900/70",
        expanded
          ? "h-full w-full rounded-2xl border-violet-500/30 bg-ink-900 shadow-[0_30px_90px_-20px_rgba(0,0,0,0.9)]"
          : "artifact-card max-w-full rounded-2xl"
      )}
    >
      {toolbar}
      {view === "preview" ? previewBody : codeView}
    </div>
  );

  if (expanded) {
    return (
      <div
        className="fixed inset-0 z-[80] flex flex-col bg-black/85 p-2 backdrop-blur-sm sm:p-4"
        role="dialog"
        aria-modal="true"
        aria-label={`${title} preview`}
      >
        {card}
      </div>
    );
  }
  return <div className="my-3 min-w-0 max-w-full">{card}</div>;
});

/**
 * Renders an assistant reply. When it contains a runnable HTML block and the
 * reply is finished, the block becomes a live interactive preview card.
 */
export const RichMessage = memo(function RichMessage({
  content,
  artifacts,
  projectSrc
}: {
  content: string;
  artifacts: boolean;
  projectSrc?: string;
}) {
  const art = useMemo(() => (artifacts ? extractArtifact(content) : null), [content, artifacts]);
  if (!art) return <Markdown content={content} />;
  return (
    <>
      {art.rest ? <Markdown content={art.rest} /> : null}
      <ArtifactPreview html={art.html} title={art.title} projectSrc={projectSrc} />
    </>
  );
});
