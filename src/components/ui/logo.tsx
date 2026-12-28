import { cn } from "@/lib/utils";

export function NexusLogo({
  size = "md",
  className
}: {
  size?: "sm" | "md" | "lg";
  className?: string;
}) {
  const text = size === "lg" ? "text-[22px]" : size === "sm" ? "text-[14px]" : "text-[17px]";
  return (
    <span className={cn("inline-flex items-center", className)}>
      <span className={cn("font-display font-semibold tracking-[-0.02em]", text)}>
        Nexus{" "}
        <span className="bg-gradient-to-r from-violet-300 via-violet-400 to-fuchsia-400 bg-clip-text text-transparent">
          AI
        </span>
      </span>
    </span>
  );
}
