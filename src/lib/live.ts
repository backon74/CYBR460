"use client";
import { useEffect } from "react";

/** Tiny in-page event bus: the notification center announces what changed; open pages reload their data. */
export function announce(kind: string) {
  window.dispatchEvent(new CustomEvent("sras:live", { detail: kind }));
}
export function useLive(kinds: string[], reload: () => void) {
  useEffect(() => {
    const h = (e: Event) => {
      if (kinds.includes((e as CustomEvent<string>).detail)) reload();
    };
    window.addEventListener("sras:live", h);
    return () => window.removeEventListener("sras:live", h);
  }, [kinds.join(","), reload]);
}
