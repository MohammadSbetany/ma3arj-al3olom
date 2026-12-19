/** The app's mark: each bar is a stage, climbing from right to left. Green = finished, saffron = current. */
export function Stairs({ steps, className = "h-7" }: { steps: (number | null)[]; className?: string }) {
  const n = Math.max(steps.length, 1);
  const current = steps.findIndex((s) => s !== null && s < 1);
  const started = steps.some((s) => (s ?? 0) > 0);
  return (
    <svg viewBox={`0 0 ${n * 10 - 3} 28`} className={`w-auto ${className}`} aria-hidden="true" preserveAspectRatio="xMaxYMax meet">
      {steps.map((s, i) => {
        const h = n === 1 ? 16 : 8 + (20 * i) / (n - 1);
        const x = (n - 1 - i) * 10;
        const fill = s !== null && s >= 1 ? "var(--green)" : started && i === current ? "var(--saffron)" : "var(--line)";
        return <rect key={i} x={x} y={28 - h} width="7" height={h} rx="1.5" fill={fill} />;
      })}
    </svg>
  );
}

export function Logo() {
  return (
    <svg viewBox="0 0 24 24" className="size-6" aria-hidden="true">
      <path d="M17 17h5v5h-5zM9.5 11h5v11h-5z" fill="var(--blue)" />
      <path d="M2 3h5v19H2z" fill="var(--saffron)" />
    </svg>
  );
}
