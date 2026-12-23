"use client";
/**
 * Unsent text kept in sessionStorage so a session timeout does not lose it.
 * Each draft is keyed by the signed-in user's ID plus the exact item it belongs to
 * (an advising question or an enrollment), and is only read back for that same pair.
 */
const PREFIX = "sras.draft:";

const key = (userId: string, item: string) => `${PREFIX}${userId}:${item}`;

function store(): Storage | null {
  try {
    return typeof window === "undefined" ? null : window.sessionStorage;
  } catch {
    return null;
  }
}

export function loadDraft<T extends Record<string, string>>(userId: string, item: string): Partial<T> | null {
  const raw = store()?.getItem(key(userId, item));
  if (!raw) return null;
  try {
    const v: unknown = JSON.parse(raw);
    if (!v || typeof v !== "object" || Array.isArray(v)) return null;
    const out: Record<string, string> = {};
    for (const [k, val] of Object.entries(v)) if (typeof val === "string") out[k] = val; // eslint-disable-line security/detect-object-injection
    return out as Partial<T>;
  } catch {
    return null;
  }
}

/** Saves the draft, or removes it when every field is blank. */
export function saveDraft(userId: string, item: string, value: Record<string, string>) {
  const s = store();
  if (!s) return;
  try {
    if (Object.values(value).every((v) => !v.trim())) s.removeItem(key(userId, item));
    else s.setItem(key(userId, item), JSON.stringify(value));
  } catch {
    // Storage full or blocked: the draft simply isn't kept.
  }
}

export function clearDraft(userId: string, item: string) {
  store()?.removeItem(key(userId, item));
}

/** Removes every draft, or every draft not owned by `keepUserId`. */
export function clearDrafts(keepUserId?: string) {
  const s = store();
  if (!s) return;
  const keep = keepUserId ? `${PREFIX}${keepUserId}:` : null;
  for (let i = s.length - 1; i >= 0; i--) {
    const k = s.key(i);
    if (k?.startsWith(PREFIX) && !(keep && k.startsWith(keep))) s.removeItem(k);
  }
}
