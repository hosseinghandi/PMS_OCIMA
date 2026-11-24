export function formatDuration(ms: number | null): string {
  if (ms === null || ms === 0) return "—";
  if (ms > 0 && ms < 500) return "< 1 s";
  const total = Math.round(ms / 1000);
  const units: [number, string][] = [
    [Math.floor(total / 86400), "g"],
    [Math.floor((total % 86400) / 3600), "h"],
    [Math.floor((total % 3600) / 60), "min"],
    [total % 60, "s"],
  ];
  return units.filter(([value]) => value !== 0).map(([value, unit]) => `${value} ${unit}`).join(" ");
}
