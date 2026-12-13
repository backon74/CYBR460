/**
 * Public programme data (no personal data): course catalogue, eight-term study plan, current-term
 * meeting times, final exams and the academic calendar. Shared by the seed script and the UI.
 * Calendar dates and Fall 2026 final-exam slots follow the university's published 2026-2027
 * undergraduate calendar and the Fall 2026 final exam schedule (student copy); weekly class
 * times and section rooms are illustrative.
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
  COSC101: { title: "Introduction to Computing", credits: 3, area: "core" },
  MATH153: { title: "Calculus I", credits: 3, area: "core" },
  ENGL101: { title: "Academic Writing I", credits: 3, area: "gened" },
  PSYC101: { title: "Introduction to Psychology", credits: 3, area: "gened" },
  SOCS101: { title: "Introduction to Sociology", credits: 3, area: "gened" },
  COSC102: { title: "Object Oriented Programming", credits: 3, area: "core" },
  MATH154: { title: "Calculus II", credits: 3, area: "core" },
  PHYS101: { title: "Principles of Physics I", credits: 3, area: "core" },
  MGMT101: { title: "Principles of Management", credits: 3, area: "gened" },
  ENGL102: { title: "Academic Writing II", credits: 3, area: "gened" },
  COSC125: { title: "Data Structure and Programming Techniques", credits: 3, area: "core" },
  MATH203: { title: "Discrete Mathematics", credits: 3, area: "core" },
  CMPE270: { title: "Digital Systems", credits: 3, area: "core" },
  ECON201: { title: "Principles of Microeconomics", credits: 3, area: "gened" },
  COMS356: { title: "Intercultural Communication", credits: 3, area: "gened" },
  CMPE271: { title: "Computer Organization", credits: 3, area: "core" },
  COSC312: { title: "Design and Usage of Database", credits: 3, area: "core" },
  MATH260: { title: "Probability and Statistics", credits: 3, area: "core" },
  CMPE215: { title: "Communication Networks", credits: 3, area: "core" },
  PHIL201: { title: "Oriental and Islamic Philosophy", credits: 3, area: "gened" },
  CYBR310: { title: "Introduction to Cybersecurity", credits: 3, area: "major" },
  MATH255: { title: "Linear Algebra", credits: 3, area: "core" },
  DSAI310: { title: "Introduction to Data Science", credits: 3, area: "core" },
  COSC390: { title: "Introduction to Machine Learning and Data Analytics", credits: 3, area: "core" },
  COSC412: { title: "Implementation of Database Systems", credits: 3, area: "core" },
  CYBR320: { title: "Network Security", credits: 3, area: "major" },
  CYBR330: { title: "Ethical Hacking", credits: 3, area: "major" },
  CYBR340: { title: "Digital Forensics", credits: 3, area: "major" },
  CYBR360: { title: "Security Governance and Risk", credits: 3, area: "major" },
  COSC463: { title: "Data Mining", credits: 3, area: "core" },
  CYBR460: { title: "Secure Software Design and Engineering", credits: 3, area: "major" },
  CYBR470: { title: "Cryptography", credits: 3, area: "major" },
  CYBR475: { title: "Cyber Incident Handling and Response", credits: 3, area: "major" },
  COSC372: { title: "Operating Systems", credits: 3, area: "core" },
  COSC485: { title: "Web Engineering", credits: 3, area: "core" },
  CYBR490: { title: "Senior Capstone Project", credits: 3, area: "capstone" },
  CYBR495: { title: "Professional Internship", credits: 3, area: "capstone" },
  CYBR420: { title: "Cloud Security", credits: 3, area: "major" },
  CYBR430: { title: "Malware Analysis", credits: 3, area: "major" },
  CYBR440: { title: "Identity and Access Management", credits: 3, area: "major" },
};

/** "COSC372" -> "COSC 372" for display. */
export const fmtCode = (c?: string | null) => (c ? c.replace(/^([A-Z]{4})(\d{3})$/, "$1 $2") : "");

/** Eight blocks of 15 credits = 120. Completed terms take blocks in order; Fall 2026 is always block 7. */
export const BLOCKS: string[][] = [
  ["COSC101", "MATH153", "ENGL101", "PSYC101", "SOCS101"],
  ["COSC102", "MATH154", "PHYS101", "MGMT101", "ENGL102"],
  ["COSC125", "MATH203", "CMPE270", "ECON201", "COMS356"],
  ["CMPE271", "COSC312", "MATH260", "CMPE215", "PHIL201"],
  ["CYBR310", "MATH255", "DSAI310", "COSC390", "COSC412"],
  ["CYBR320", "CYBR330", "CYBR340", "CYBR360", "COSC463"],
  ["CYBR460", "CYBR470", "CYBR475", "COSC372", "COSC485"],
  ["CYBR490", "CYBR495", "CYBR420", "CYBR430", "CYBR440"],
];

export const TERM_SEQUENCE = ["Fall 2023", "Spring 2024", "Fall 2024", "Spring 2025", "Fall 2025", "Spring 2026", "Fall 2026", "Spring 2027", "Fall 2027", "Spring 2028"];
export const termOrder = (t: string) => TERM_SEQUENCE.indexOf(t) + 1;
export const shortTerm = (t: string) => `${t.startsWith("Fall") ? "F" : "S"}${t.slice(-2)}`;

/** The term after a given one: Fall 2026 -> Spring 2027 -> Fall 2027 ... (summer is not planned). */
export const nextTerm = (t: string) => (t.startsWith("Fall") ? `Spring ${Number(t.slice(-4)) + 1}` : `Fall ${t.slice(-4)}`);

/**
 * Courses still needed (failed courses must be retaken, so they appear here again), in study-plan
 * order and packed five per term into the terms after the current one. Works for any number of retakes.
 */
export function remainingPlan(passed: Set<string>, inProgress: Set<string>) {
  const todo = BLOCKS.flat().filter((c) => !passed.has(c) && !inProgress.has(c));
  const plan: { term: string; courses: ({ code: string } & (typeof COURSES)[string])[] }[] = [];
  let term = CURRENT_TERM;
  for (let i = 0; i < todo.length; i += 5) {
    term = nextTerm(term);
    plan.push({ term, courses: todo.slice(i, i + 5).map((code) => ({ code, ...COURSES[code] })) });
  }
  return plan;
}

export type Day = "Sun" | "Mon" | "Tue" | "Wed" | "Thu";
export const DAYS: Day[] = ["Sun", "Mon", "Tue", "Wed", "Thu"];
/** Weekly classes (illustrative) and final exams (from the Fall 2026 final exam schedule). */
export const MEETINGS: Record<string, { days: Day[]; start: string; end: string; room: string; exam: string; examEnd: string; examRoom: string; examNote?: string }> = {
  CYBR460: { days: ["Mon", "Wed"], start: "11:00", end: "12:15", room: "E-201", exam: "2026-12-14T11:00", examEnd: "12:15", examRoom: "E-201", examNote: "Final project live demo" },
  COSC372: { days: ["Sun", "Tue"], start: "09:30", end: "10:45", room: "E-104", exam: "2026-12-28T12:30", examEnd: "14:30", examRoom: "Lab E-104" },
  COSC485: { days: ["Sun", "Tue"], start: "13:00", end: "14:15", room: "E-105", exam: "2026-12-29T09:00", examEnd: "11:00", examRoom: "Lab E-105" },
  CYBR475: { days: ["Mon", "Wed"], start: "14:30", end: "15:45", room: "E-103", exam: "2026-12-30T09:00", examEnd: "11:00", examRoom: "Lab E-103" },
  CYBR470: { days: ["Thu"], start: "10:00", end: "12:45", room: "E-202", exam: "2027-01-06T09:00", examEnd: "11:00", examRoom: "Sports Hall" },
};

export type CalKind = "deadline" | "exam" | "break" | "term";
/** 2026-2027 undergraduate academic calendar. */
export const CALENDAR: { date: string; end?: string; title: string; kind: CalKind }[] = [
  { date: "2026-09-13", title: "Fall 2026 classes begin", kind: "term" },
  { date: "2026-09-13", end: "2026-09-17", title: "Add and drop period", kind: "deadline" },
  { date: "2026-11-15", title: "Last day to withdraw", kind: "deadline" },
  { date: "2026-12-15", title: "Last day of classes", kind: "term" },
  { date: "2026-12-16", end: "2026-12-24", title: "Winter break", kind: "break" },
  { date: "2026-12-27", end: "2027-01-06", title: "Final exams", kind: "exam" },
  { date: "2027-01-07", end: "2027-01-23", title: "Term break", kind: "break" },
  { date: "2027-01-14", title: "Fall 2026 grades released", kind: "term" },
  { date: "2027-01-24", title: "Spring 2027 classes begin", kind: "term" },
  { date: "2027-01-24", end: "2027-01-28", title: "Spring add and drop period", kind: "deadline" },
  { date: "2027-01-31", end: "2027-02-04", title: "Admission period extension", kind: "deadline" },
  { date: "2027-03-28", title: "Spring last day to withdraw", kind: "deadline" },
  { date: "2027-05-05", title: "Spring last day of classes", kind: "term" },
  { date: "2027-05-08", end: "2027-05-20", title: "Spring final exams", kind: "exam" },
  { date: "2027-05-29", title: "Spring 2027 grades released", kind: "term" },
  { date: "2027-06-02", title: "Summer 2027 classes begin", kind: "term" },
];

/** Bahrain local date string (YYYY-MM-DD) for "today". */
export const todayISO = () => new Date().toLocaleDateString("en-CA", { timeZone: "Asia/Bahrain" });
