// Mini çizgi grafik (kutu altı): eğilim süsü, değeri kutudaki sayı ve metin söyler. En az iki nokta gerekir.
const W = 170;
const H = 36;

export function sparkPath(values: number[]): string | null {
  if (values.length < 2) return null;
  const min = Math.min(...values);
  const span = Math.max(...values) - min || 1;
  return values
    .map((v, i) => `${i ? "L" : "M"}${((i / (values.length - 1)) * W).toFixed(1)} ${(H - 3 - ((v - min) / span) * (H - 6)).toFixed(1)}`)
    .join(" ");
}

export function Sparkline({ values }: { values: number[] | undefined }) {
  const d = values ? sparkPath(values) : null;
  if (!d) return null;
  return (
    <svg className="spark" viewBox={`0 0 ${W} ${H}`} preserveAspectRatio="none" aria-hidden="true" data-testid="sparkline">
      <path className="spark-area" d={`${d} L${W} ${H} L0 ${H}Z`} />
      <path className="spark-line" d={d} vectorEffect="non-scaling-stroke" />
    </svg>
  );
}
