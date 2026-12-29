import Link from "next/link";

export function SiteHeader() {
  return (
    <header className="mx-auto flex max-w-5xl items-center justify-between px-4 py-5 sm:px-6">
      <Link href="/" className="flex items-center gap-2 font-bold" style={{ fontVariationSettings: '"wdth" 125', letterSpacing: "0.04em" }}>
        <svg width="22" height="22" viewBox="0 0 22 22" aria-hidden>
          <circle cx="7" cy="11" r="5.5" fill="none" stroke="currentColor" strokeWidth="2" />
          <circle cx="15" cy="11" r="5.5" fill="none" stroke="var(--lens)" strokeWidth="2" />
        </svg>
        ModelMatch
      </Link>
      <a href="/#how" className="text-sm text-[var(--muted)] hover:text-[var(--ink)]">How it works</a>
    </header>
  );
}

export function MockBanner() {
  return (
    <div className="bg-[var(--pick)] px-4 py-2 text-center text-sm font-medium text-[#1d2430]">
      Mock mode: answers and scores are placeholders, not real AI output.
    </div>
  );
}
