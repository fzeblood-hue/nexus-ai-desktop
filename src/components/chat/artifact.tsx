"use client";

import { memo, useEffect, useMemo, useRef, useState } from "react";
import { Check, Code2, Copy, ExternalLink, Eye, Maximize2, Minimize2, RotateCw, Smartphone, Sparkles } from "lucide-react";
import { Markdown } from "@/components/ui/markdown";
import ElectricBorder from "@/components/ui/electric-border";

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

/** Tells the chat how tall the app is so the preview card grows to fit it. */
const RESIZE_SCRIPT = `<script>(function(){var lastH=0,lastW=0;function post(){try{var d=document.documentElement,b=document.body;var h=Math.max(d?d.scrollHeight:0,b?b.scrollHeight:0,b?b.offsetHeight:0);var w=Math.max(d?d.scrollWidth:0,b?b.scrollWidth:0,b?b.offsetWidth:0);h=Math.ceil(h);w=Math.ceil(w);if(h>0&&(Math.abs(h-lastH)>4||Math.abs(w-lastW)>4)){lastH=h;lastW=w;parent.postMessage({type:"nexus-artifact-height",height:h,width:w},"*");}}catch(e){}}window.addEventListener("load",post);window.addEventListener("resize",post);document.addEventListener("click",function(){setTimeout(post,160);},true);document.addEventListener("input",function(){setTimeout(post,160);},true);document.addEventListener("change",function(){setTimeout(post,160);},true);setTimeout(post,120);setTimeout(post,450);setTimeout(post,1200);if(window.ResizeObserver){try{new ResizeObserver(post).observe(document.documentElement);}catch(e){}}})();</script>`;
const VIEWPORT_META = `<meta name="viewport" content="width=device-width, initial-scale=1">`;
/** Max height of the inline preview card; taller apps scroll inside it. */
const MAX_PREVIEW_HEIGHT = 540;

function withShim(html: string): string {
  let out = html;
  const inject = `${STORAGE_SHIM}${RESIZE_SCRIPT}`;
  // Keep charset meta first (browsers need it in the first bytes) then inject.
  if (/<meta[^>]+charset[^>]*>/i.test(out)) {
    out = out.replace(/<meta[^>]+charset[^>]*>/i, (m) => m + VIEWPORT_META + inject);
  } else if (/<head[^>]*>/i.test(out)) {
    out = out.replace(/<head[^>]*>/i, (m) => m + VIEWPORT_META + inject);
  } else if (/<html[^>]*>/i.test(out)) {
    out = out.replace(/<html[^>]*>/i, (m) => m + `<head>${VIEWPORT_META}${inject}</head>`);
  } else {
    out = `<meta charset="utf-8">${VIEWPORT_META}${inject}` + out;
  }
  // Links inside the preview open in a new tab instead of navigating the card.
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
  defaultHeight = 520
}: {
  html: string;
  title: string;
  defaultHeight?: number;
}) {
  const [view, setView] = useState<"preview" | "code">("preview");
  const [expanded, setExpanded] = useState(false);
  const [mobile, setMobile] = useState(false);
  const [reloadKey, setReloadKey] = useState(0);
  const [copied, setCopied] = useState(false);
  const [loaded, setLoaded] = useState(false);
  const [autoHeight, setAutoHeight] = useState<number | null>(null);
  const [containerW, setContainerW] = useState(0);
  const [containerH, setContainerH] = useState(0);
  const [contentW, setContentW] = useState<number | null>(null);
  const frameRef = useRef<HTMLIFrameElement | null>(null);
  const holderRef = useRef<HTMLDivElement | null>(null);
  const doc = useMemo(() => withShim(html), [html]);

  // Auto-fit the card to the app's real content height (no cramped inner scroll).
  // Also detect apps that are wider than the chat column so we can scale them down.
  useEffect(() => {
    const onMessage = (e: MessageEvent) => {
      const frameEl = frameRef.current;
      if (!frameEl || e.source !== frameEl.contentWindow) return;
      const data = e.data as { type?: unknown; height?: unknown; width?: unknown } | null;
      if (!data || data.type !== "nexus-artifact-height" || typeof data.height !== "number") return;
      const h = Math.round(data.height);
      if (!Number.isFinite(h) || h < 80) return;
      // Store the app's real content height. The visible card is capped below so
      // the inline preview stays a ChatGPT-style scrollable frame.
      setAutoHeight(Math.max(220, Math.min(6000, h + 8)));
      if (typeof data.width === "number" && Number.isFinite(data.width)) {
        const w = Math.round(data.width);
        const viewportW = frameEl.clientWidth || 0;
        setContentW(w > viewportW + 4 ? w : null);
      }
    };
    window.addEventListener("message", onMessage);
    return () => window.removeEventListener("message", onMessage);
  }, []);

  // Track the available width of the preview slot.
  useEffect(() => {
    const el = holderRef.current;
    if (!el) return;
    let last = -1;
    let lastH = -1;
    const update = () => {
      const w = Math.round(el.clientWidth);
      const h = Math.round(el.clientHeight);
      if (h !== lastH) {
        lastH = h;
        setContainerH(h);
      }
      if (w === last) return;
      last = w;
      setContainerW(w);
      setContentW(null);
    };
    update();
    if (typeof ResizeObserver === "undefined") {
      window.addEventListener("resize", update);
      return () => window.removeEventListener("resize", update);
    }
    const ro = new ResizeObserver(update);
    ro.observe(el);
    return () => ro.disconnect();
  }, [expanded, view]);

  const copyCode = async () => {
    try {
      await navigator.clipboard.writeText(html);
      setCopied(true);
      setTimeout(() => setCopied(false), 1500);
    } catch {
      // clipboard unavailable
    }
  };

  const openInTab = () => {
    try {
      const url = URL.createObjectURL(new Blob([doc], { type: "text/html" }));
      window.open(url, "_blank", "noopener,noreferrer");
      setTimeout(() => URL.revokeObjectURL(url), 60_000);
    } catch {
      // popup blocked
    }
  };

  // Fit logic: render the app at the column width. If its content is wider than
  // the column, give the iframe a virtual desktop width and scale it down so
  // nothing is ever clipped. Same deal for the mobile (390px) preview.
  const naturalWidth = mobile && !expanded ? 390 : Math.max(containerW, 1);
  const virtualWidth =
    contentW && contentW > naturalWidth ? Math.min(contentW, 2400) : naturalWidth;
  const scale =
    containerW > 0 && virtualWidth > containerW ? containerW / virtualWidth : 1;
  const fitWidth = containerW > 0;

  // ChatGPT-style: the inline card is capped at ~540px visible and taller apps
  // scroll inside it. When the app is scaled down to fit the column, the iframe
  // gets extra virtual height so the visible cap stays ~540px tall.
  const capVirtual = Math.round(MAX_PREVIEW_HEIGHT / (scale || 1));
  const frameHeight: number | "100%" = expanded
    ? "100%"
    : Math.max(220, Math.min(autoHeight ?? defaultHeight, capVirtual));
  const scaledHeight =
    typeof frameHeight === "number" ? Math.max(160, Math.ceil(frameHeight * scale)) : undefined;

  const frame = (
    <div
      ref={holderRef}
      className={
        view === "preview"
          ? `${expanded ? "flex min-h-0 flex-1" : "relative"} overflow-hidden ${mobile && !expanded ? "bg-ink-950/70" : ""}`
          : "hidden"
      }
      style={expanded ? { width: "100%", overflow: "hidden" } : { height: scaledHeight, width: "100%" }}
    >
      <iframe
        ref={frameRef}
        key={`${reloadKey}-${view}`}
        title={title}
        srcDoc={doc}
        sandbox="allow-scripts allow-forms allow-modals allow-popups allow-downloads allow-pointer-lock"
        allow="fullscreen; autoplay; clipboard-write"
        onLoad={() => setLoaded(true)}
        className="border-0 bg-white"
        style={{
          width: fitWidth ? virtualWidth : mobile && !expanded ? 390 : "100%",
          maxWidth: "none",
          height:
            expanded
              ? containerH > 0 && scale < 1
                ? Math.round(containerH / scale)
                : "100%"
              : frameHeight,
          transform: scale < 1 ? `scale(${scale})` : undefined,
          transformOrigin: "top left",
          display: "block"
        }}
      />
      {!loaded && (
        <div className="pointer-events-none absolute inset-0 flex items-center justify-center bg-ink-950/80 text-xs text-muted">
          <span className="text-shimmer font-medium">Rendering preview…</span>
        </div>
      )}
    </div>
  );

  const card = (
    <div
      className={
        expanded
          ? "flex h-full w-full flex-col overflow-hidden rounded-2xl border border-violet-500/30 bg-ink-900 shadow-[0_30px_90px_-20px_rgba(0,0,0,0.9)]"
          : "artifact-card overflow-hidden rounded-2xl border border-violet-500/25 bg-ink-900/70"
      }
    >
      <div className="flex items-center gap-2.5 border-b border-ink-700/70 bg-ink-850/80 px-3 py-2">
        <span className="flex h-7 w-7 shrink-0 items-center justify-center rounded-lg bg-gradient-to-br from-violet-500 to-fuchsia-500 text-white shadow-[0_0_18px_-4px_rgba(168,85,247,0.8)]">
          <Sparkles className="h-3.5 w-3.5" />
        </span>
        <div className="min-w-0 flex-1">
          <p className="truncate text-[13px] font-semibold tracking-tight text-fg">{title}</p>
          <p className="text-[10.5px] uppercase tracking-wider text-muted/80">
            Interactive app · runs live in this chat
          </p>
        </div>
        <div className="flex items-center gap-1 text-muted">
          <button
            type="button"
            onClick={() => setView(view === "preview" ? "code" : "preview")}
            className="inline-flex items-center gap-1 rounded-lg border border-ink-700/80 bg-ink-950/60 px-2 py-1 text-[11px] font-medium transition hover:border-violet-500/50 hover:text-fg"
            title={view === "preview" ? "View code" : "View preview"}
          >
            {view === "preview" ? <Code2 className="h-3.5 w-3.5" /> : <Eye className="h-3.5 w-3.5" />}
            {view === "preview" ? "Code" : "Preview"}
          </button>
          {view === "preview" && !expanded && (
            <button
              type="button"
              onClick={() => setMobile((v) => !v)}
              className={`icon-btn-44 flex h-7 w-7 items-center justify-center rounded-lg transition hover:bg-ink-800 hover:text-fg ${mobile ? "bg-violet-600/25 text-violet-200" : ""}`}
              title={mobile ? "Show desktop width" : "Show mobile width"}
              aria-label={mobile ? "Show desktop width" : "Show mobile width"}
            >
              <Smartphone className="h-3.5 w-3.5" />
            </button>
          )}
          {view === "preview" && (
            <button
              type="button"
              onClick={() => {
                setLoaded(false);
                setAutoHeight(null);
                setReloadKey((k) => k + 1);
              }}
              className="icon-btn-44 flex h-7 w-7 items-center justify-center rounded-lg transition hover:bg-ink-800 hover:text-fg"
              title="Reload preview"
              aria-label="Reload preview"
            >
              <RotateCw className="h-3.5 w-3.5" />
            </button>
          )}
          <button
            type="button"
            onClick={openInTab}
            className="icon-btn-44 flex h-7 w-7 items-center justify-center rounded-lg transition hover:bg-ink-800 hover:text-fg"
            title="Open in new tab"
            aria-label="Open preview in new tab"
          >
            <ExternalLink className="h-3.5 w-3.5" />
          </button>
          <button
            type="button"
            onClick={() => setExpanded((v) => !v)}
            className="icon-btn-44 flex h-7 w-7 items-center justify-center rounded-lg transition hover:bg-ink-800 hover:text-fg"
            title={expanded ? "Exit fullscreen" : "Fullscreen preview"}
            aria-label={expanded ? "Exit fullscreen" : "Fullscreen preview"}
          >
            {expanded ? <Minimize2 className="h-3.5 w-3.5" /> : <Maximize2 className="h-3.5 w-3.5" />}
          </button>
        </div>
      </div>

      {view === "preview" ? (
        frame
      ) : (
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
      )}
    </div>
  );

  const framed = (
    <ElectricBorder
      borderRadius={16}
      chaos={0.45}
      spread={0.5}
      thickness={1.4}
      strands={3}
      glow={0.55}
      intensity={0.9}
      speed={1}
      interactive
      className={expanded ? "h-full w-full" : "my-3"}
      style={expanded ? { height: "100%", display: "flex", flexDirection: "column" } : undefined}
    >
      {card}
    </ElectricBorder>
  );

  if (expanded) {
    return (
      <div className="fixed inset-0 z-[80] flex flex-col bg-black/80 p-3 backdrop-blur-sm sm:p-5" role="dialog" aria-modal="true" aria-label={title}>
        {framed}
      </div>
    );
  }
  return framed;
});

/**
 * Renders an assistant reply. When it contains a runnable HTML block and the
 * reply is finished, the block becomes a live interactive preview card.
 */
export const RichMessage = memo(function RichMessage({
  content,
  artifacts
}: {
  content: string;
  artifacts: boolean;
}) {
  const art = useMemo(() => (artifacts ? extractArtifact(content) : null), [content, artifacts]);
  if (!art) return <Markdown content={content} />;
  return (
    <>
      {art.rest ? <Markdown content={art.rest} /> : null}
      <ArtifactPreview html={art.html} title={art.title} />
    </>
  );
});
