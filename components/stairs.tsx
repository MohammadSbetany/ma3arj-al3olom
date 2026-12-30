/** A science's progress: each bar is a stage, climbing from right to left. Green = finished, saffron = current. */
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

/** The logo: stairs (معارج) rising to an eight-pointed star. The same drawing as public/icon.svg; its colours do not follow the theme. */
export function Logo({ className = "size-7" }: { className?: string }) {
  return (
    <svg viewBox="0 0 64 64" className={`shrink-0 ${className}`} aria-hidden="true">
      <rect width="64" height="64" rx="14" fill="#1d5080" />
      <path d="M54 55v-6.5H44V42H34v-6.5H24V29H14v26z" fill="#fff" />
      <path d="M20 8.5l8.5 8.5-8.5 8.5-8.5-8.5zM13.99 10.99h12.02v12.02H13.99z" fill="#e3a94b" />
    </svg>
  );
}
