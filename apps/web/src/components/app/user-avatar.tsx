import { cn } from "@/lib/utils";

export function initials(name: string) {
  // "Maya (demo teammate)" -> "M"; "Ada Lovelace" -> "AL". Ignore parentheticals and symbols.
  const parts = name.replace(/\([^)]*\)/g, " ").split(/\s+/).map((p) => p.replace(/[^\p{L}\p{N}]/gu, "")).filter(Boolean);
  if (!parts.length) return name.trim()[0]?.toUpperCase() ?? "?";
  return ((parts[0]?.[0] ?? "") + (parts.length > 1 ? (parts.at(-1)?.[0] ?? "") : "")).toUpperCase();
}

export function UserAvatar({
  name, color, size = "md", online, className, ring,
}: { name: string; color: string; size?: "xs" | "sm" | "md" | "lg"; online?: boolean; className?: string; ring?: boolean }) {
  const dims = { xs: "size-5 text-[9px]", sm: "size-6 text-[10px]", md: "size-8 text-xs", lg: "size-10 text-sm" }[size];
  return (
    <span className={cn("relative inline-flex shrink-0", className)} title={name}>
      <span
        className={cn("inline-flex items-center justify-center rounded-full font-semibold text-[#0b0d12] select-none", dims, ring && "ring-2 ring-background")}
        style={{ backgroundColor: color }}
        aria-hidden="true"
      >
        {initials(name)}
      </span>
      <span className="sr-only">{name}</span>
      {online !== undefined && (
        <span
          className={cn("absolute -right-0.5 -bottom-0.5 size-2.5 rounded-full ring-2 ring-background", online ? "bg-success" : "bg-muted-foreground/50")}
          aria-label={online ? "online" : "offline"}
        />
      )}
    </span>
  );
}

export function AvatarStack({ people, max = 4, size = "sm" }: { people: { id: string; displayName: string; color: string }[]; max?: number; size?: "xs" | "sm" | "md" }) {
  const shown = people.slice(0, max);
  const extra = people.length - shown.length;
  return (
    <div className="flex items-center -space-x-1.5">
      {shown.map((p) => (
        <UserAvatar key={p.id} name={p.displayName} color={p.color} size={size} ring />
      ))}
      {extra > 0 && (
        <span className="inline-flex size-6 items-center justify-center rounded-full bg-secondary text-[10px] font-medium text-muted-foreground ring-2 ring-background">
          +{extra}
        </span>
      )}
    </div>
  );
}
