"use client";

import { useRef } from "react";
import Link from "next/link";
import { FairnessList } from "./Fairness";
import { prefersReducedMotion } from "./Motion";

export function SiteHeader({ onBand = false }: { onBand?: boolean }) {
  const dialog = useRef<HTMLDialogElement>(null);

  function openHow() {
    // The home page already has this section, so go there. Everywhere else, open it on top.
    const section = document.getElementById("how");
    if (section) return section.scrollIntoView({ behavior: prefersReducedMotion() ? "auto" : "smooth" });
    dialog.current?.showModal();
  }

  /** Genie effect: the panel funnels back into the link it came from. */
  function closeHow() {
    const d = dialog.current;
    if (!d?.open || d.dataset.closing) return;
    if (prefersReducedMotion()) return d.close();
    d.dataset.closing = "true";
    setTimeout(() => { delete d.dataset.closing; d.close(); }, 260);
  }

  return (
    <header className="mx-auto flex max-w-5xl items-center justify-between px-4 py-4 sm:px-6 sm:py-5">
      <Link href="/" className="flex min-h-11 items-center gap-2.5 text-lg font-bold" style={{ fontVariationSettings: '"wdth" 112' }}>
        <svg width="26" height="26" viewBox="0 0 22 22" aria-hidden>
          <circle cx="7" cy="11" r="5.5" fill="none" stroke="currentColor" strokeWidth="2" />
          <circle cx="15" cy="11" r="5.5" fill="none" stroke={onBand ? "var(--band-soft)" : "var(--lens)"} strokeWidth="2" />
        </svg>
        ModelMatch
      </Link>
      <button type="button" onClick={openHow} className="link min-h-11">How it works</button>
      <dialog
        ref={dialog}
        aria-labelledby="how-title"
        className="genie"
        onCancel={(e) => { e.preventDefault(); closeHow(); }}
        onClick={(e) => { if (e.target === e.currentTarget) closeHow(); }}
      >
        <div className="p-6 sm:p-9">
          <div className="mb-7 flex items-center justify-between gap-4">
            <h2 id="how-title" className="display text-2xl sm:text-3xl">How the test stays fair</h2>
            <button type="button" onClick={closeHow} aria-label="Close" className="icon-btn"><CloseIcon /></button>
          </div>
          <FairnessList compact />
        </div>
      </dialog>
    </header>
  );
}

export function CloseIcon({ size = 18 }: { size?: number }) {
  return (
    <svg width={size} height={size} viewBox="0 0 18 18" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" aria-hidden>
      <path d="M4.5 4.5l9 9M13.5 4.5l-9 9" />
    </svg>
  );
}

export function MockBanner() {
  return (
    <div className="border-b border-[var(--rule)] bg-[var(--surface)] px-4 py-2 text-center text-sm text-[var(--ink)]">
      Mock mode: answers and scores are placeholders, not real AI output.
    </div>
  );
}
