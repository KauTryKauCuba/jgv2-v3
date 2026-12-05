// Small hand-built charts for Analytics, in the app's teal (no chart
// library in v3). One hue per series; bars end rounded at the top and sit
// on a baseline; each bar shows its value on hover; labels use text inks.

export const SERIES = {
  primary: { bar: "bg-brand-teal-dark", dot: "bg-brand-teal-dark" },
  secondary: { bar: "bg-[#7C5CD1]", dot: "bg-[#7C5CD1]" },
};

type Bar = { key: string; label: string; value: number; tip: string };

/** Vertical bars for one series. */
export function ColumnChart({ bars, height = 160, labelEvery = 1 }: { bars: Bar[]; height?: number; labelEvery?: number }) {
  const max = Math.max(1, ...bars.map((b) => b.value));
  return (
    <div>
      <div className="flex items-end gap-[2px] border-b border-[#EAEDF2]" style={{ height }}>
        {bars.map((b) => (
          <div key={b.key} className="group relative flex h-full flex-1 items-end justify-center">
            <div
              role="img"
              aria-label={b.tip}
              className={`w-full max-w-[36px] rounded-t-[4px] ${SERIES.primary.bar} transition-opacity group-hover:opacity-80`}
              style={{ height: b.value > 0 ? `${Math.max(2, (b.value / max) * 100)}%` : 0 }}
            />
            <span className="pointer-events-none absolute bottom-full z-10 mb-[4px] hidden whitespace-nowrap rounded-[8px] bg-[#141B2E] px-[8px] py-[4px] text-xs text-white group-hover:block">
              {b.tip}
            </span>
          </div>
        ))}
      </div>
      <div className="mt-[6px] flex gap-[2px]">
        {bars.map((b, i) => (
          <span
            key={b.key}
            className={`flex flex-1 justify-center text-[10px] text-[#9AA3B2] ${labelEvery > 1 ? "overflow-visible whitespace-nowrap" : "truncate text-center"}`}
          >
            {i % labelEvery === 0 ? b.label : ""}
          </span>
        ))}
      </div>
    </div>
  );
}

/** Two series side by side per group, with a legend. */
export function PairedColumnChart({
  groups,
  legend,
  height = 160,
}: {
  groups: { key: string; label: string; a: number; b: number; tipA: string; tipB: string }[];
  legend: [string, string];
  height?: number;
}) {
  const max = Math.max(1, ...groups.flatMap((g) => [g.a, g.b]));
  const bar = (value: number, tip: string, color: string) => (
    <div className="group relative flex h-full flex-1 items-end justify-center">
      <div
        role="img"
        aria-label={tip}
        className={`w-full max-w-[22px] rounded-t-[4px] ${color} transition-opacity group-hover:opacity-80`}
        style={{ height: value > 0 ? `${Math.max(2, (value / max) * 100)}%` : 0 }}
      />
      <span className="pointer-events-none absolute bottom-full z-10 mb-[4px] hidden whitespace-nowrap rounded-[8px] bg-[#141B2E] px-[8px] py-[4px] text-xs text-white group-hover:block">
        {tip}
      </span>
    </div>
  );
  return (
    <div>
      <div className="mb-[10px] flex gap-[14px] text-xs text-[#4B5468]">
        <span className="flex items-center gap-[6px]">
          <span className={`h-[8px] w-[8px] rounded-full ${SERIES.primary.dot}`} />
          {legend[0]}
        </span>
        <span className="flex items-center gap-[6px]">
          <span className={`h-[8px] w-[8px] rounded-full ${SERIES.secondary.dot}`} />
          {legend[1]}
        </span>
      </div>
      <div className="flex items-end gap-[10px] border-b border-[#EAEDF2]" style={{ height }}>
        {groups.map((g) => (
          <div key={g.key} className="flex h-full flex-1 items-end gap-[2px]">
            {bar(g.a, g.tipA, SERIES.primary.bar)}
            {bar(g.b, g.tipB, SERIES.secondary.bar)}
          </div>
        ))}
      </div>
      <div className="mt-[6px] flex gap-[10px]">
        {groups.map((g) => (
          <span key={g.key} className="flex-1 truncate text-center text-[10px] text-[#9AA3B2]">
            {g.label}
          </span>
        ))}
      </div>
    </div>
  );
}

/** Horizontal bars with the value beside each — for ranked lists and the funnel. */
export function BarList({ rows }: { rows: { key: string; label: string; value: number; note?: string }[] }) {
  const max = Math.max(1, ...rows.map((r) => r.value));
  return (
    <div className="flex flex-col gap-[10px]">
      {rows.map((r) => (
        <div key={r.key}>
          <div className="mb-[4px] flex items-baseline justify-between gap-[8px] text-xs">
            <span className="truncate text-[#4B5468]">{r.label}</span>
            <span className="shrink-0 text-[#141B2E]">
              {r.value.toLocaleString()}
              {r.note && <span className="ml-[6px] text-[#9AA3B2]">{r.note}</span>}
            </span>
          </div>
          <div className="h-[8px] rounded-full bg-[#F1F4F8]">
            <div
              className={`h-full rounded-full ${SERIES.primary.bar}`}
              style={{ width: r.value > 0 ? `${Math.max(1.5, (r.value / max) * 100)}%` : 0 }}
            />
          </div>
        </div>
      ))}
    </div>
  );
}
