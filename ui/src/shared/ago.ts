// How long ago something was, as the lists of sessions say it.

// Made once: one made for each row was the larger part of what a long list took to draw.
const DAY = new Intl.DateTimeFormat(undefined, { month: "short", day: "numeric" });

export function ago(seconds: number) {
  const elapsed = Date.now() / 1000 - seconds;
  // Whole units gone by, so what ran each day reads 1d, 2d, 3d.
  if (elapsed < 3600) return `${Math.max(1, Math.floor(elapsed / 60))}m`;
  if (elapsed < 86400) return `${Math.floor(elapsed / 3600)}h`;
  if (elapsed < 30 * 86400) return `${Math.floor(elapsed / 86400)}d`;
  return DAY.format(seconds * 1000);
}
