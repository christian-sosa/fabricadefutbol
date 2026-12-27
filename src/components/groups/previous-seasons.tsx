"use client";

import Link from "next/link";
import { useEffect, useId, useRef, useState } from "react";

type PreviousSeasonsProps = {
  year: string;
  className: string;
  items: { label: string; href: string; selected: boolean }[];
};

export function PreviousSeasons({ year, items, className }: PreviousSeasonsProps) {
  const [open, setOpen] = useState(false);
  const id = useId();
  const container = useRef<HTMLDivElement>(null);
  const toggle = useRef<HTMLButtonElement>(null);

  useEffect(() => {
    if (!open) return;
    function dismiss(event: PointerEvent) {
      if (!container.current?.contains(event.target as Node)) setOpen(false);
    }
    document.addEventListener("pointerdown", dismiss);
    return () => document.removeEventListener("pointerdown", dismiss);
  }, [open]);

  return (
    <div
      className="relative"
      ref={container}
      onBlur={(event) => {
        if (!event.currentTarget.contains(event.relatedTarget)) setOpen(false);
      }}
      onKeyDown={(event) => {
        if (open && event.key === "Escape") {
          setOpen(false);
          toggle.current?.focus();
        }
      }}
    >
      <button type="button" className={className} ref={toggle} aria-controls={id} aria-expanded={open}
        aria-label={`${year}, elegir temporada anterior`} onClick={() => setOpen(!open)}>
        {year}
        <svg aria-hidden="true" className="h-4 w-4" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
          <path d="m6 9 6 6 6-6" />
        </svg>
      </button>
      <div id={id} hidden={!open} className="absolute left-1/2 top-full z-20 mt-2 max-h-64 w-52 -translate-x-1/2 overflow-auto rounded-xl border border-slate-700 bg-slate-900 p-1.5 shadow-xl">
        {items.map(({ label, href, selected }) => (
          <Link key={href} href={href} prefetch={false} aria-current={selected ? "page" : undefined}
            className="flex min-h-11 items-center rounded-lg px-3 text-sm font-semibold text-slate-200 hover:bg-slate-800 aria-[current=page]:bg-emerald-400/15 aria-[current=page]:text-emerald-300"
            onClick={() => setOpen(false)}>
            {label}
          </Link>
        ))}
      </div>
    </div>
  );
}
