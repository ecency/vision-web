import React, { ReactNode } from "react";
import { formatCount } from "./format";

/**
 * One labelled figure. A zero is never drawn (the design rule: no zero-value
 * tiles), so callers can pass every figure and only the real ones show.
 */
export function RecapFigure({
  label,
  value,
  suffix,
  accent
}: {
  label: string;
  value: number;
  suffix?: ReactNode;
  accent?: boolean;
}) {
  if (!value) return null;
  return (
    <div className="flex min-h-12 items-center justify-between gap-4 border-b border-[#1d3a66] py-2 last:border-b-0">
      <span className="text-base text-[#c4d5ef]">{label}</span>
      <span className={`text-xl font-extrabold ${accent ? "text-[#ffc46b]" : "text-white"}`}>
        {formatCount(value)}
        {suffix}
      </span>
    </div>
  );
}

export function RecapEyebrow({ children }: { children: ReactNode }) {
  return <div className="text-[13px] font-bold uppercase tracking-[0.08em] text-[#d5e2f7]">{children}</div>;
}

export function RecapHero({ value, children }: { value: string; children?: ReactNode }) {
  return (
    <div className="flex flex-col gap-2">
      <div className="text-6xl font-black leading-[0.95] tracking-tight text-white md:text-7xl">{value}</div>
      {children && <div className="text-xl font-semibold leading-snug text-white">{children}</div>}
    </div>
  );
}

export function RecapPanel({ children }: { children: ReactNode }) {
  return <div className="flex flex-col rounded-2xl bg-[#081c36] px-4 py-1">{children}</div>;
}
