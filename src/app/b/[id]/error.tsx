"use client";

import Link from "next/link";

export default function BakeoffError({ reset }: { error: Error; reset: () => void }) {
  return (
    <main className="mx-auto mt-24 max-w-xl px-4 text-center">
      <p className="read">We couldn't load these results. It's a problem on our side, not with your link.</p>
      <div className="mt-6 flex justify-center gap-3">
        <button className="btn btn-primary" onClick={reset}>Try again</button>
        <Link href="/" className="btn btn-quiet">Go to the home page</Link>
      </div>
    </main>
  );
}
