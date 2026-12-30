/*
 * Copyright © 2026 Ritwik Balo. All rights reserved.
 * https://github.com/ourbee
 */

// Built-in sample data: a fictional college following the NEP four-year
// structure (Semester I). This is DEMO data only — every institution uploads
// its own. Papers are derived programmatically from the combination structure
// so the example always stays internally consistent.

import {
  CombinationRow,
  Datasets,
  EnrolmentRow,
  OfferingRow,
  PaperRow,
  RoomRow,
  TeacherRow,
  baseComponent,
  normName,
} from "@/lib/model/types";

/* ---------- Combinations (sample NEP structure) ---------- */

type MajorDef = { maj: string; m1: string[]; m2: string[]; idc: string[] };

const MAJORS: MajorDef[] = [
  { maj: "English", m1: ["Sociology", "Hindi"], m2: ["Journalism"], idc: ["History", "Geography"] },
  { maj: "Education", m1: ["Philosophy"], m2: ["Economics"], idc: ["Geography"] },
  { maj: "Geography", m1: ["Economics"], m2: ["Political Science"], idc: ["History", "Hindi"] },
  { maj: "Hindi", m1: ["English"], m2: ["Philosophy"], idc: ["Sociology"] },
  { maj: "History", m1: ["Education"], m2: ["Journalism"], idc: ["Sociology", "Hindi"] },
  { maj: "Political Science", m1: ["History"], m2: ["Sociology"], idc: ["Education"] },
  { maj: "Sociology", m1: ["Geography"], m2: ["Education"], idc: ["History"] },
  { maj: "Journalism & Mass Comm.", m1: ["English"], m2: ["Political Science"], idc: ["Geography"] },
  { maj: "Communicative English", m1: ["English"], m2: ["History"], idc: ["Education"] },
];

const SEM = 1;

function demoCombinations(): CombinationRow[] {
  const rows: CombinationRow[] = [];
  for (const m of MAJORS) {
    rows.push({ semester: SEM, major: m.maj, component: "Major", compulsory: true, options: [m.maj] });
    rows.push({ semester: SEM, major: m.maj, component: "Minor 1", compulsory: true, options: m.m1 });
    rows.push({ semester: SEM, major: m.maj, component: "Minor 2", compulsory: true, options: m.m2 });
    rows.push({ semester: SEM, major: m.maj, component: "IDC", compulsory: true, options: m.idc });
  }
  rows.push({
    semester: SEM, major: "ALL", component: "CVAC", compulsory: true,
    options: ["Env. Studies & Constitutional Values"],
  });
  rows.push({ semester: SEM, major: "ALL", component: "AEC I", compulsory: true, options: ["English"] });
  rows.push({
    semester: SEM, major: "ALL", component: "AEC II", compulsory: true,
    options: ["Hindi", "Alternative English"],
  });
  return rows;
}

/* ---------- Subject → department mapping (demo exceptions) ---------- */

const SUBJECT_DEPT_EXCEPTIONS: Record<string, string> = {
  journalism: "Journalism & Mass Comm.",
  "alternative english": "English",
  "env. studies & constitutional values": "EVS & Constitutional Values",
};

function subjectDepartment(subject: string): string {
  return SUBJECT_DEPT_EXCEPTIONS[normName(subject)] ?? subject;
}

/* ---------- Papers: derived from combination demand ---------- */

const SESSIONS_BY_COMPONENT: Record<string, number> = {
  major: 5,
  minor: 4,
  idc: 3,
  aec: 2,
  cvac: 2,
};

function demoPapers(combinations: CombinationRow[]): PaperRow[] {
  const seen = new Set<string>();
  const papers: PaperRow[] = [];
  for (const c of combinations) {
    const base = baseComponent(c.component);
    for (const subject of c.options) {
      const key = `${normName(subject)}|${base}|${c.semester}`;
      if (seen.has(key)) continue;
      seen.add(key);
      const label = base.charAt(0).toUpperCase() + base.slice(1);
      papers.push({
        name: `${subject} — ${label === "Aec" ? "AEC" : label === "Idc" ? "IDC" : label === "Cvac" ? "CVAC" : label} (Sem ${c.semester})`,
        department: subjectDepartment(subject),
        subject,
        semester: c.semester,
        component: label === "Aec" ? "AEC" : label === "Idc" ? "IDC" : label === "Cvac" ? "CVAC" : label,
        sessionsPerWeek: SESSIONS_BY_COMPONENT[base] ?? 3,
        periodsPerSession: 1,
        roomType: "",
      });
    }
  }
  return papers;
}

/* ---------- Teachers (sample names, UGC-style CAS loads) ---------- */

// rank → [CAS minimum, maximum] classes per week
const RANK_LOADS: Record<string, [number, number]> = {
  "Assistant Professor": [16, 20],
  "Associate Professor": [14, 18],
  Professor: [14, 16],
};

const DEMO_TEACHERS: [string, string, string, string][] = [
  // [department, initials, name, rank]
  ["English", "RB", "Rima Bhattacharya", "Assistant Professor"],
  ["English", "SM", "Sharmila Mukherjee", "Associate Professor"],
  ["English", "AD", "Anindita Das", "Assistant Professor"],
  ["English", "PC", "Priya Chatterjee", "Assistant Professor"],
  ["Hindi", "VS", "Vandana Sharma", "Associate Professor"],
  ["Hindi", "RK", "Rekha Kumari", "Assistant Professor"],
  ["Hindi", "NP", "Nidhi Pandey", "Assistant Professor"],
  ["Education", "SB", "Sunanda Basu", "Associate Professor"],
  ["Education", "MG", "Moumita Ghosh", "Assistant Professor"],
  ["Geography", "TR", "Tanushree Ray", "Assistant Professor"],
  ["Geography", "DS", "Debolina Sen", "Assistant Professor"],
  ["History", "KB", "Kaberi Bhattacharya", "Professor"],
  ["History", "SD", "Sohini Dutta", "Assistant Professor"],
  ["History", "IM", "Ishita Majumdar", "Assistant Professor"],
  ["Political Science", "RC", "Rituparna Chakraborty", "Associate Professor"],
  ["Political Science", "JS", "Jayati Sarkar", "Assistant Professor"],
  ["Sociology", "AB", "Aparna Banerjee", "Assistant Professor"],
  ["Sociology", "SN", "Shreya Nag", "Assistant Professor"],
  ["Journalism & Mass Comm.", "PK", "Payel Kar", "Assistant Professor"],
  ["Journalism & Mass Comm.", "TB", "Tiyasha Bose", "Assistant Professor"],
  ["Communicative English", "RM", "Rohini Mitra", "Assistant Professor"],
  ["Philosophy", "UG", "Urmi Ganguly", "Associate Professor"],
  ["Philosophy", "LD", "Lopamudra De", "Assistant Professor"],
  ["Economics", "SS", "Sriparna Saha", "Assistant Professor"],
  ["Economics", "MJ", "Madhurima Jana", "Assistant Professor"],
  ["EVS & Constitutional Values", "BC", "Bipasha Chanda", "Assistant Professor"],
  ["EVS & Constitutional Values", "GH", "Gargi Haldar", "Assistant Professor"],
];

const OFF_DAYS = ["Monday", "Tuesday", "Wednesday", "Thursday", "Friday", "Saturday"];

function demoTeachers(): TeacherRow[] {
  return DEMO_TEACHERS.map(([department, initials, name, rank], i) => {
    const [casMin, max] = RANK_LOADS[rank];
    return {
      initials,
      name,
      department,
      rank,
      casMinPerWeek: casMin,
      maxPerWeek: max,
      offDay: OFF_DAYS[i % OFF_DAYS.length],
    };
  });
}

/* ---------- Enrolment (totals + a few option-split examples) ---------- */

const TOTALS: [string, number][] = [
  ["English", 55],
  ["Education", 50],
  ["Geography", 40],
  ["Hindi", 45],
  ["History", 50],
  ["Political Science", 48],
  ["Sociology", 42],
  ["Journalism & Mass Comm.", 35],
  ["Communicative English", 30],
];

function demoEnrolment(): EnrolmentRow[] {
  const rows: EnrolmentRow[] = TOTALS.map(([major, students]) => ({
    semester: SEM, major, component: "", option: "", students,
  }));
  // Option-split examples (the app estimates evenly wherever these are absent)
  rows.push({ semester: SEM, major: "English", component: "Minor 1", option: "Sociology", students: 35 });
  rows.push({ semester: SEM, major: "English", component: "Minor 1", option: "Hindi", students: 20 });
  rows.push({ semester: SEM, major: "English", component: "IDC", option: "History", students: 30 });
  rows.push({ semester: SEM, major: "English", component: "IDC", option: "Geography", students: 25 });
  return rows;
}

/* ---------- Rooms ---------- */

const DEMO_ROOMS: [string, number, string][] = [
  ["Room 101", 60, "Lecture"], ["Room 102", 60, "Lecture"],
  ["Room 103", 50, "Lecture"], ["Room 104", 50, "Lecture"],
  ["Room 105", 45, "Lecture"], ["Room 106", 45, "Lecture"],
  ["Room 107", 40, "Lecture"], ["Room 108", 40, "Lecture"],
  ["Room 201", 35, "Lecture"], ["Room 202", 35, "Lecture"],
  ["Seminar Hall", 120, "Seminar"], ["Geography Lab", 30, "Lab"],
];

function demoRooms(): RoomRow[] {
  return DEMO_ROOMS.map(([room, capacity, type]) => ({
    room, capacity, type,
    homeDepartments: room === "Geography Lab" ? ["Geography"] : [],
  }));
}

/* ---------- Courses offered (one department, as an example) ---------- */

const DEMO_OFFERINGS: OfferingRow[] = [
  { department: "English", component: "Major", semesters: "", minPerWeek: 5 },
  { department: "English", component: "Minor", semesters: "", minPerWeek: 4 },
  { department: "English", component: "AEC", semesters: "1", minPerWeek: 4 },
];

/* ---------- The full demo bundle ---------- */

export function sampleDatasets(): Datasets {
  const combinations = demoCombinations();
  return {
    combinations,
    papers: demoPapers(combinations),
    teachers: demoTeachers(),
    enrolment: demoEnrolment(),
    rooms: demoRooms(),
    offerings: DEMO_OFFERINGS,
  };
}
