"use client";
import { RotateCcw } from "lucide-react";

/** Page-level fallback inside the app shell: keeps the navigation and offers a retry. */
export default function AppError({ reset }: { error: Error; reset: () => void }) {
  return (
    <div className="card mx-auto my-10 max-w-lg rounded-[26px] p-8 text-center">
      <h2 className="font-display text-[30px] leading-tight">This page hit a problem</h2>
      <p className="mt-2 text-[14px] text-ink-2">Nothing was changed. Try again, or use the menu above to go somewhere else.</p>
      <button onClick={reset} className="mt-5 inline-flex items-center gap-2 rounded-full bg-ink px-5 py-2.5 text-[14px] font-medium text-white">
        <RotateCcw className="size-4" /> Try again
      </button>
    </div>
  );
}
