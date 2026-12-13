export const PHOTO_IDS = new Set(["ADV201", "REG302", "AUD402"]);

export function timeAgo(d: string | Date | null | undefined) {
  if (!d) return "never";
  const s = Math.round((Date.now() - new Date(d).getTime()) / 1000);
  if (s < 45) return "just now";
  const m = Math.round(s / 60);
  if (m < 60) return `${m} min ago`;
  const h = Math.round(m / 60);
  if (h < 24) return `${h} h ago`;
  const days = Math.round(h / 24);
  if (days < 8) return `${days} d ago`;
  return new Date(d).toLocaleDateString("en-GB", { day: "numeric", month: "short" });
}

export const dateTime = (d: string | Date) =>
  new Date(d).toLocaleString("en-GB", { day: "numeric", month: "short", hour: "2-digit", minute: "2-digit", timeZone: "Asia/Bahrain" });

export function greeting() {
  const h = Number(new Date().toLocaleString("en-GB", { hour: "2-digit", hour12: false, timeZone: "Asia/Bahrain" }));
  return h < 12 ? "Good morning" : h < 17 ? "Good afternoon" : "Good evening";
}

export const firstName = (name: string) => name.split(" ")[0];
export const politeName = (name: string, honorific?: string | null) =>
  honorific ? `${honorific} ${name.split(" ").slice(-1)[0]}` : firstName(name);

export const ROLE_LABEL: Record<string, string> = {
  student: "Student",
  advisor: "Academic advisor",
  registrar: "Registrar",
  auditor: "Security & data protection",
};
