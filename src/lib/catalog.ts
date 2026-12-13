/**
 * Public programme data (no personal data): the course catalogue, the eight-term study plan,
 * current-term meeting times and the academic calendar. Shared by the seed script and the UI.
 * Every date and room here is synthetic demo content.
 */
export const DEGREE_CREDITS = 120;
export const CURRENT_TERM = "Fall 2026";

export type Area = "gened" | "core" | "major" | "capstone";
export const AREA_LABEL: Record<Area, string> = {
  gened: "General education",
  core: "Computing and maths core",
  major: "Cybersecurity major",
  capstone: "Capstone and internship",
};

export const COURSES: Record<string, { title: string; credits: number; area: Area }> = {
  ENGL101: { title: "Academic Writing I", credits: 3, area: "gened" },
  MATH101: { title: "Calculus I", credits: 3, area: "core" },
  CSCI101: { title: "Introduction to Programming", credits: 3, area: "core" },
  CYBR101: { title: "Foundations of Cybersecurity", credits: 3, area: "major" },
  ARAB101: { title: "Arabic Communication Skills", credits: 3, area: "gened" },
  ENGL102: { title: "Academic Writing II", credits: 3, area: "gened" },
  MATH102: { title: "Calculus II", credits: 3, area: "core" },
  CSCI102: { title: "Object-Oriented Programming", credits: 3, area: "core" },
  PHYS101: { title: "General Physics I", credits: 3, area: "core" },
  SOCI101: { title: "Introduction to Sociology", credits: 3, area: "gened" },
  CSCI210: { title: "Data Structures", credits: 3, area: "core" },
  MATH201: { title: "Discrete Mathematics", credits: 3, area: "core" },
  CYBR201: { title: "Networking Fundamentals", credits: 3, area: "major" },
  STAT210: { title: "Probability and Statistics", credits: 3, area: "core" },
  ECON101: { title: "Principles of Microeconomics", credits: 3, area: "gened" },
  CSCI220: { title: "Computer Organization", credits: 3, area: "core" },
  CSCI250: { title: "Database Systems", credits: 3, area: "core" },
  CYBR220: { title: "Operating System Security", credits: 3, area: "major" },
  ENGL200: { title: "Technical Writing", credits: 3, area: "gened" },
  PHIL210: { title: "Ethics in Technology", credits: 3, area: "gened" },
  CYBR301: { title: "Ethical Hacking", credits: 3, area: "major" },
  CSCI310: { title: "Operating Systems", credits: 3, area: "core" },
  CYBR330: { title: "Network Security", credits: 3, area: "major" },
  MATH301: { title: "Linear Algebra", credits: 3, area: "core" },
  MGMT201: { title: "Principles of Management", credits: 3, area: "gened" },
  CYBR350: { title: "Applied Cryptography", credits: 3, area: "major" },
  CYBR340: { title: "Web Application Security", credits: 3, area: "major" },
  CSCI330: { title: "Software Engineering", credits: 3, area: "core" },
  CYBR360: { title: "Security Governance and Risk", credits: 3, area: "major" },
  CYBR370: { title: "Secure Programming", credits: 3, area: "major" },
  CYBR460: { title: "Secure Software Design and Engineering", credits: 3, area: "major" },
  CYBR420: { title: "Cloud Security", credits: 3, area: "major" },
  CYBR410: { title: "Digital Forensics", credits: 3, area: "major" },
  CYBR430: { title: "Malware Analysis", credits: 3, area: "major" },
  CYBR440: { title: "Identity and Access Management", credits: 3, area: "major" },
  CYBR490: { title: "Senior Capstone Project", credits: 3, area: "capstone" },
  CYBR495: { title: "Professional Internship", credits: 3, area: "capstone" },
  CYBR470: { title: "Incident Response", credits: 3, area: "major" },
  CYBR480: { title: "Advanced Topics in Security", credits: 3, area: "major" },
  CYBR485: { title: "Security Operations Lab", credits: 3, area: "capstone" },
};

/** Eight blocks of 15 credits = 120. Completed terms take blocks in order; Fall 2026 is always block 7. */
export const BLOCKS: string[][] = [
  ["ENGL101", "MATH101", "CSCI101", "CYBR101", "ARAB101"],
  ["ENGL102", "MATH102", "CSCI102", "PHYS101", "SOCI101"],
  ["CSCI210", "MATH201", "CYBR201", "STAT210", "ECON101"],
  ["CSCI220", "CSCI250", "CYBR220", "ENGL200", "PHIL210"],
  ["CYBR301", "CSCI310", "CYBR330", "MATH301", "MGMT201"],
  ["CYBR350", "CYBR340", "CSCI330", "CYBR360", "CYBR370"],
  ["CYBR460", "CYBR420", "CYBR410", "CYBR430", "CYBR440"],
  ["CYBR490", "CYBR495", "CYBR470", "CYBR480", "CYBR485"],
];

export const TERM_SEQUENCE = ["Fall 2023", "Spring 2024", "Fall 2024", "Spring 2025", "Fall 2025", "Spring 2026", "Fall 2026", "Spring 2027", "Fall 2027", "Spring 2028"];
export const termOrder = (t: string) => TERM_SEQUENCE.indexOf(t) + 1;
export const shortTerm = (t: string) => `${t.startsWith("Fall") ? "F" : "S"}${t.slice(-2)}`;

/** Remaining blocks placed into the terms after the current one. */
export function remainingPlan(taken: Set<string>) {
  const pending = BLOCKS.map((b) => b.filter((c) => !taken.has(c))).filter((b) => b.length);
  const startIdx = TERM_SEQUENCE.indexOf(CURRENT_TERM) + 1;
  return pending.map((codes, i) => ({ term: TERM_SEQUENCE[startIdx + i], courses: codes.map((code) => ({ code, ...COURSES[code] })) }));
}

export type Day = "Sun" | "Mon" | "Tue" | "Wed" | "Thu";
export const DAYS: Day[] = ["Sun", "Mon", "Tue", "Wed", "Thu"];
export const MEETINGS: Record<string, { days: Day[]; start: string; end: string; room: string; instructor: string; exam: string }> = {
  CYBR460: { days: ["Mon", "Wed"], start: "11:00", end: "12:15", room: "B2.14", instructor: "Dr. Syeda Samar Batool Shirazi", exam: "2026-12-15T09:00" },
  CYBR420: { days: ["Sun", "Tue"], start: "09:30", end: "10:45", room: "C1.05", instructor: "Dr. Omar Haddad", exam: "2026-12-17T13:00" },
  CYBR410: { days: ["Sun", "Tue"], start: "13:00", end: "14:15", room: "B3.02", instructor: "Dr. Layla Nasser", exam: "2026-12-14T13:00" },
  CYBR430: { days: ["Mon", "Wed"], start: "14:30", end: "15:45", room: "Lab A1", instructor: "Dr. Karim Saleh", exam: "2026-12-20T09:00" },
  CYBR440: { days: ["Thu"], start: "10:00", end: "12:45", room: "B2.08", instructor: "Dr. Mariam Yusuf", exam: "2026-12-21T09:00" },
};

export type CalKind = "deadline" | "exam" | "holiday" | "term";
export const CALENDAR: { date: string; end?: string; title: string; kind: CalKind }[] = [
  { date: "2026-12-03", title: "Last day to withdraw with a W", kind: "deadline" },
  { date: "2026-12-06", title: "Spring 2027 registration opens", kind: "deadline" },
  { date: "2026-12-10", title: "Last day of classes", kind: "term" },
  { date: "2026-12-13", end: "2026-12-21", title: "Final examinations", kind: "exam" },
  { date: "2026-12-16", end: "2026-12-17", title: "National Day holiday", kind: "holiday" },
  { date: "2026-12-27", title: "Fall 2026 grades published", kind: "term" },
  { date: "2027-01-07", title: "Spring 2027 registration closes", kind: "deadline" },
  { date: "2027-01-24", title: "Spring 2027 classes begin", kind: "term" },
  { date: "2027-01-31", title: "Add and drop ends", kind: "deadline" },
];

/** Bahrain local date string (YYYY-MM-DD) for "today". */
export const todayISO = () => new Date().toLocaleDateString("en-CA", { timeZone: "Asia/Bahrain" });
