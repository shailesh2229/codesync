// Participant colors chosen for legibility on the dark editor surface (≥ 4.5:1 on #0d1017).
export const PRESENCE_COLORS = ["#a78bfa", "#38bdf8", "#34d399", "#fbbf24", "#f472b6", "#fb923c", "#2dd4bf", "#f87171"] as const;

export function colorFor(id: string): string {
  let h = 0;
  for (let i = 0; i < id.length; i++) h = (h * 31 + id.charCodeAt(i)) >>> 0;
  return PRESENCE_COLORS[h % PRESENCE_COLORS.length]!;
}
