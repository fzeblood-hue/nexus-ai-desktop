import { cn } from "@/lib/utils";

export function Spinner({ className }: { className?: string }) {
  return (
    <svg
      className={cn("h-4 w-4 animate-spin", className)}
      viewBox="0 0 24 24"
      fill="none"
      aria-label="Loading"
    >
      <circle cx="12" cy="12" r="9" stroke="currentColor" strokeOpacity="0.2" strokeWidth="3" />
      <path
        d="M21 12a9 9 0 0 0-9-9"
        stroke="currentColor"
        strokeWidth="3"
        strokeLinecap="round"
      />
    </svg>
  );
}

export function TypingDots() {
  return (
    <span className="inline-flex items-center gap-1 py-1" aria-label="Thinking">
      <span className="h-1.5 w-1.5 rounded-full bg-violet-400 animate-pulse-dot" />
      <span className="h-1.5 w-1.5 rounded-full bg-violet-400 animate-pulse-dot [animation-delay:0.2s]" />
      <span className="h-1.5 w-1.5 rounded-full bg-violet-400 animate-pulse-dot [animation-delay:0.4s]" />
    </span>
  );
}
