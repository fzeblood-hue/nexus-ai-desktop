"use client";

import { useEffect, useRef } from "react";

const PARTICLES = [
  { left: "12%", top: "22%", size: 4, delay: "0s", dur: "11s" },
  { left: "26%", top: "68%", size: 3, delay: "-3s", dur: "14s" },
  { left: "44%", top: "18%", size: 5, delay: "-6s", dur: "13s" },
  { left: "58%", top: "74%", size: 3, delay: "-2s", dur: "10s" },
  { left: "72%", top: "28%", size: 4, delay: "-8s", dur: "16s" },
  { left: "84%", top: "62%", size: 3, delay: "-5s", dur: "12s" },
  { left: "36%", top: "44%", size: 2, delay: "-7s", dur: "15s" },
  { left: "66%", top: "48%", size: 2, delay: "-4s", dur: "17s" },
  { left: "92%", top: "20%", size: 3, delay: "-9s", dur: "14s" },
  { left: "6%", top: "82%", size: 2, delay: "-1s", dur: "12s" }
];

const AUTH_PARTICLES = [
  { left: "8%", top: "14%", size: 3, delay: "0s", dur: "13s" },
  { left: "18%", top: "72%", size: 2, delay: "-4s", dur: "16s" },
  { left: "38%", top: "26%", size: 2, delay: "-8s", dur: "12s" },
  { left: "52%", top: "82%", size: 3, delay: "-2s", dur: "15s" },
  { left: "70%", top: "12%", size: 2, delay: "-6s", dur: "14s" },
  { left: "88%", top: "36%", size: 3, delay: "-9s", dur: "17s" },
  { left: "94%", top: "78%", size: 2, delay: "-3s", dur: "12s" }
];

/**
 * Ambient animated backdrop: drifting aurora blobs, a slow perspective grid,
 * floating particles, a rotating light ring and a soft spotlight that follows
 * the cursor. Pure CSS animation + one pointer listener — no layout cost.
 *
 * `auth` is a tighter composition: crisp radial glows instead of huge muddy
 * blobs, so the sign-in card stays the brightest thing on screen.
 */
export function Aurora({ variant = "page" }: { variant?: "page" | "auth" | "app" }) {
  const ref = useRef<HTMLDivElement>(null);

  useEffect(() => {
    const el = ref.current;
    if (!el) return;
    if (window.matchMedia("(prefers-reduced-motion: reduce)").matches) return;
    let raf = 0;
    let px = 50;
    let py = 30;
    const onMove = (e: PointerEvent) => {
      px = (e.clientX / window.innerWidth) * 100;
      py = (e.clientY / window.innerHeight) * 100;
      if (raf) return;
      raf = requestAnimationFrame(() => {
        raf = 0;
        el.style.setProperty("--spot-x", `${px.toFixed(2)}%`);
        el.style.setProperty("--spot-y", `${py.toFixed(2)}%`);
      });
    };
    window.addEventListener("pointermove", onMove, { passive: true });
    return () => {
      window.removeEventListener("pointermove", onMove);
      if (raf) cancelAnimationFrame(raf);
    };
  }, []);

  if (variant === "auth") {
    return (
      <div ref={ref} className="aurora-root aurora-auth" aria-hidden>
        {/* deep base */}
        <div className="absolute inset-0 bg-ink-950" />

        {/* accent glow — warms the headline side */}
        <div className="auth-glow auth-glow-a" />
        {/* cool counter-glow — keeps the palette from turning muddy */}
        <div className="auth-glow auth-glow-b" />
        {/* soft accent pool behind the sign-in card */}
        <div className="auth-glow auth-glow-c" />

        {/* crisp floating particles */}
        <div className="absolute inset-0">
          {AUTH_PARTICLES.map((p, i) => (
            <span
              key={i}
              className="bg-orb"
              style={{
                left: p.left,
                top: p.top,
                width: p.size,
                height: p.size,
                animationDelay: p.delay,
                animationDuration: p.dur
              }}
            />
          ))}
        </div>

        {/* cursor spotlight */}
        <div className="aurora-spotlight" />

        {/* grounding vignette */}
        <div className="absolute inset-0 bg-gradient-to-b from-ink-950/40 via-transparent to-ink-950/85" />
      </div>
    );
  }

  return (
    <div ref={ref} className={`aurora-root aurora-${variant}`} aria-hidden>
      {/* base radial wash */}
      <div
        className="absolute inset-0 opacity-90 transition-opacity duration-700"
        style={{
          background:
            "radial-gradient(1200px 620px at 50% -10%, rgb(var(--violet-600) / 0.28), transparent 62%), radial-gradient(900px 520px at 85% 110%, rgb(var(--violet-500) / 0.16), transparent 62%), radial-gradient(720px 460px at 8% 78%, rgb(var(--violet-400) / 0.10), transparent 60%)"
        }}
      />

      {/* drifting aurora blobs */}
      <div className="aurora-blob left-[4%] top-[-14%] h-[520px] w-[520px] bg-violet-600/25" />
      <div
        className="aurora-blob right-[2%] top-[8%] h-[460px] w-[460px] bg-fuchsia-500/20"
        style={{ animationDelay: "-6s", animationDuration: "22s" }}
      />
      <div
        className="aurora-blob bottom-[-22%] left-[22%] h-[560px] w-[680px] bg-indigo-500/20"
        style={{ animationDelay: "-11s", animationDuration: "26s" }}
      />
      <div
        className="aurora-blob left-[46%] top-[30%] h-[320px] w-[320px] bg-violet-400/10"
        style={{ animationDelay: "-14s", animationDuration: "19s" }}
      />

      {/* floating particles */}
      <div className="absolute inset-0">
        {PARTICLES.map((p, i) => (
          <span
            key={i}
            className="bg-orb"
            style={{
              left: p.left,
              top: p.top,
              width: p.size,
              height: p.size,
              animationDelay: p.delay,
              animationDuration: p.dur
            }}
          />
        ))}
      </div>

      {/* cursor spotlight */}
      <div className="aurora-spotlight" />

      {/* vignette */}
      <div className="absolute inset-0 bg-gradient-to-b from-transparent via-transparent to-ink-950/90" />
    </div>
  );
}
