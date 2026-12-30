/*
 * Copyright © 2026 Ritwik Balo. All rights reserved.
 * https://github.com/ourbee
 */

// The in-app user manual. A plain-language guide to every page, written for a
// non-programmer. Static content only (no data, no client hooks), so it stays
// a lightweight server component. The same text lives in USER-MANUAL.md at the
// repo root for reading/printing on GitHub.

import Link from "next/link";
import type { Metadata } from "next";
import type { ReactNode } from "react";

export const metadata: Metadata = {
  title: "Manual · Timetable Studio",
  description:
    "Plain-language guide to using Timetable Studio — every page explained for a non-programmer.",
};

const SECTIONS: { id: string; title: string }[] = [
  { id: "what", title: "1. What this app does" },
  { id: "ideas", title: "2. A few ideas that make it clear" },
  { id: "order", title: "3. The order to do things in" },
  { id: "home", title: "4. Home & where data lives" },
  { id: "settings", title: "5. Week — your weekly grid" },
  { id: "import", title: "6. Data — the spreadsheet" },
  { id: "view", title: "7. Data — editing the tables" },
  { id: "feasibility", title: "8. Check — is it possible?" },
  { id: "generate", title: "9. Generate — building the draft" },
  { id: "editor", title: "10. Edit — hand-tuning" },
  { id: "assign", title: "11. Teachers — who takes each class" },
  { id: "export", title: "12. Export — the finished timetable" },
  { id: "habits", title: "13. Habits & troubleshooting" },
];

function Section({
  id,
  title,
  children,
}: {
  id: string;
  title: string;
  children: ReactNode;
}) {
  return (
    <section id={id} className="scroll-mt-20 border-t border-slate-200 pt-8">
      <h2 className="text-xl font-bold tracking-tight text-slate-900">{title}</h2>
      <div className="mt-3 space-y-3 text-[15px] leading-relaxed text-slate-700">
        {children}
      </div>
    </section>
  );
}

function Note({ children }: { children: ReactNode }) {
  return (
    <p className="rounded-lg border-l-4 border-indigo-300 bg-indigo-50/60 px-4 py-3 text-slate-700">
      {children}
    </p>
  );
}

export default function ManualPage() {
  return (
    <main className="mx-auto max-w-3xl px-6 py-12">
      <p className="text-sm font-semibold uppercase tracking-wide text-indigo-600">
        User Manual
      </p>
      <h1 className="mt-1 text-3xl font-bold tracking-tight">Using Timetable Studio</h1>
      <p className="mt-2 text-slate-600">
        A plain-language guide for the person who runs the timetable. You do not
        need to know anything about computers or programming — if you can fill in
        a spreadsheet and click buttons, you can build a full college timetable
        with this app.
      </p>

      {/* Table of contents */}
      <nav className="mt-8 rounded-xl border border-slate-200 bg-white p-5 shadow-sm">
        <p className="text-sm font-semibold text-slate-800">On this page</p>
        <ol className="mt-2 grid grid-cols-1 gap-x-6 gap-y-1 text-sm sm:grid-cols-2">
          {SECTIONS.map((s) => (
            <li key={s.id}>
              <a href={`#${s.id}`} className="text-indigo-600 hover:underline">
                {s.title}
              </a>
            </li>
          ))}
        </ol>
      </nav>

      <div className="mt-10 space-y-10">
        <Section id="what" title="1. What this app does, in one minute">
          <p>
            A college following the NEP four-year structure has to fit hundreds
            of classes into a weekly grid of days and periods, without ever
            putting the same students, the same room, or the same department in
            two places at once. By hand this takes days and still leaves clashes.
          </p>
          <p>Timetable Studio does it in three steps:</p>
          <ol className="ml-5 list-decimal space-y-1">
            <li>
              <strong>You give it the facts</strong> — the subject combinations,
              the papers, the teachers, the student numbers and the rooms
              (through a spreadsheet).
            </li>
            <li>
              It <strong>checks whether a timetable is even possible</strong>,
              then <strong>builds a clash-free draft automatically</strong>.
            </li>
            <li>
              You <strong>fine-tune</strong> the draft, assign teachers, and{" "}
              <strong>export</strong> it as a spreadsheet, PDF or Word document.
            </li>
          </ol>
          <p>
            There is no sign-up and no password — anyone can start straight
            away. Everything you enter is saved privately in your own web
            browser, so you can close the app and come back to exactly where you
            left off on the same computer.
          </p>
        </Section>

        <Section id="ideas" title="2. A few ideas that make everything else clear">
          <p>Read these once — they explain why the app asks for what it asks for.</p>
          <p>
            <strong>The timetable gives slots to departments, not to individual
            teachers.</strong> When the app builds the grid it decides “the
            History department teaches here”, not “Professor X teaches here”. You
            choose which teacher takes each class afterwards, on the Teachers page.
            This matches how departments actually share teaching among staff.
          </p>
          <p>
            <strong>A “combination” is one set of choices a group of students
            follows</strong> — for example B.A. History Major with Political
            Science and Sociology minors and Journalism as the IDC. The app needs
            every combination because two subjects in the same combination must
            never be scheduled at the same time.
          </p>
          <p>
            <strong>“Course Type” is the role a paper plays</strong> — Major,
            Minor, IDC, AEC, CVAC and so on. The same subject can be a Major for
            one group and a Minor for another; the Course Type tells them apart.
          </p>
          <p>
            <strong>“Sessions per week” is how many separate classes of a paper
            happen each week.</strong> A Major paper with 5 sessions becomes five
            cells in the week. This is a number you decide, because it depends on
            how your college runs the paper (theory, practical or tutorial).
          </p>
          <Note>
            <strong>Your work is private to your browser.</strong> There is no
            login. Everything you enter is stored on your own computer, in your
            own browser — no other college or visitor can see it or change it.
            Because of that, keep a <strong>backup</strong> (a one-click download
            on the Data page) so you never lose your work and can
            move it to another computer.
          </Note>
        </Section>

        <Section id="order" title="3. The order to do things in">
          <p>
            The numbers in the top menu are the order to use it the first time. After
            that you revisit only the pages you need.
          </p>
          <ol className="ml-5 list-decimal space-y-1">
            <li><strong>Week</strong> — set your weekly grid.</li>
            <li>
              <strong>Data</strong> — upload your spreadsheet, or type into the
              tables under <strong>Edit tables</strong>.
            </li>
            <li><strong>Check</strong> — ask whether a timetable is possible.</li>
            <li><strong>Generate</strong> — build the clash-free draft.</li>
            <li><strong>Edit</strong> — nudge individual classes if you want.</li>
            <li><strong>Teachers</strong> — write in which teacher takes each class.</li>
            <li><strong>Export</strong> — download the finished timetable.</li>
          </ol>
        </Section>

        <Section id="home" title="4. Home, and where your data lives">
          <p>
            The Home page is just a friendly starting point: one line on what the
            app does, a <strong>Start with step 1</strong> button, and the seven steps to a
            finished timetable. There is nothing to set up and nothing to log
            into — click straight through to whichever step you need.
          </p>
          <p>
            <strong>Where your data is kept.</strong> Everything you enter lives
            in <em>this browser on this computer</em>. It is private to you: no
            other user of the app can see or change it, and you never need a
            password. The trade-off is that it is tied to this browser — so:
          </p>
          <ul className="ml-5 list-disc space-y-1">
            <li>
              If you clear your browser data, or switch to another computer, your
              timetable won’t follow automatically.
            </li>
            <li>
              To guard against that, use <strong>Download backup</strong> on the
              Data page every so often. It saves everything as one
              small file you can keep safe or carry to another computer and load
              with <strong>Restore from backup</strong>.
            </li>
          </ul>
        </Section>

        <Section id="settings" title="5. Week — your weekly grid">
          <p>Describe the shape of your teaching week, before any classes exist.</p>
          <ul className="ml-5 list-disc space-y-1">
            <li>
              <strong>For each day</strong>, set whether it is a working day and
              how many periods it has. Days can differ (Saturday can be shorter).
            </li>
            <li>
              <strong>Lunch break:</strong> tick “College has a recess / lunch
              break” and choose which period it falls in on each day. No class is
              ever placed in it, and it takes up that whole period. It is the same
              for every semester unless you say otherwise.
            </li>
            <li>
              <strong>A different break for some semesters:</strong> tick “Some
              semesters have their break at a different time” and pick a period
              (or “no break”) for those semesters. It applies on every working day
              and replaces the college&rsquo;s break for them. A teacher who also
              teaches another semester may have a class then.
            </li>
            <li>
              If you change a break after making a timetable, generate again.
              Classes already sitting in the new break stay visible until you do.
            </li>
            <li><strong>Period length</strong> in minutes is used for the clock times on printouts.</li>
            <li><strong>Start of the first period</strong> and <strong>short breaks</strong> (such as 15 minutes after P5): fill these in and every timetable shows real clock times. A short break takes no period; it only shifts the times after it.</li>
            
            <li>
              <strong>Semesters running together:</strong> tick the semesters
              that run in the same part of the year. The app solves them together
              so nothing is double-booked across semesters.
            </li>
            <li>
              <strong>One session of a paper per day:</strong> normally on; stops
              the same paper reaching the same students twice in a day.
            </li>
            <li><strong>Avoid long gaps for students:</strong> on unless you untick it. The app then works hardest to remove long waits, such as a class at 9:30 and the next at 3:00. It looks at a student&rsquo;s whole day, with their Minor, IDC and other choices, so a gap filled by another class is not a gap. It is a strong effort, not a promise: some choices leave no better time.</li>
            <li><strong>Most classes in a row for a teacher:</strong> 4 unless you change it. A teacher who is different gets their own number on the Teachers sheet. Lunch ends a run; a short break does not.</li>
            <li><strong>Departments allot their own teachers:</strong> tick this if you only want to divide classes among departments. The app then makes sure that no students, room or department is in two places at once, that a department never needs more teachers at one time than it has, and (on the Check page) that each department gets its minimum classes and enough for its teachers&rsquo; CAS minimums. It ignores which teacher takes which paper, and their daily and in-a-row limits. The Teachers page becomes optional: give each department its own timetable from Export, and it does the rest.</li>
            <li><strong>For printouts:</strong> your college&rsquo;s name and the date the timetable starts. Both appear on every export.</li>
            
          </ul>
          <p>
            <strong>Save settings</strong> appears at the foot of the window as soon as you change something. Click it when done. The app warns you if you
            leave with unsaved changes.
          </p>
        </Section>

        <Section id="import" title="6. Data — the spreadsheet">
          <p>
            The main way to get your information in. You work with{" "}
            <strong>one workbook</strong> that has six tabs (the last one optional), in a program you
            already know (Excel, Google Sheets, LibreOffice), then upload it.
          </p>
          <p className="font-semibold text-slate-800">Getting the template</p>
          <ul className="ml-5 list-disc space-y-1">
            <li>
              <strong>Blank template</strong> — the empty workbook with the
              correct headings and a “READ ME FIRST” tab explaining every column.
            </li>
            <li>
              <strong>Filled sample</strong> — the same thing filled in with a
              complete imaginary sample college. Study it, then replace the sample
              rows with your own.
            </li>
          </ul>
          <p className="font-semibold text-slate-800">The six sheets</p>
          <p>Workbooks made before version 1.2 still work. The new columns and the sixth sheet are optional; add only the ones you need.</p>
          <p>
            <strong>Combinations</strong> — one row per semester + major + course
            type. The <em>Options</em> column lists the subject(s): one if fixed,
            or several separated by commas if the student chooses. Put{" "}
            <strong>ALL</strong> in the Major column for something every student
            in that semester takes. If one major does something different, give
            it its own row for the same course type: that row replaces the ALL
            row for that major. Write the course type the same way in both.
          </p>
          <p>
            <strong>Papers</strong> — one row per paper actually taught:
          </p>
          <div className="overflow-x-auto">
            <table className="w-full border-collapse text-sm">
              <thead>
                <tr className="bg-slate-50 text-left">
                  <th className="border border-slate-200 px-2 py-1.5">Column</th>
                  <th className="border border-slate-200 px-2 py-1.5">What to put</th>
                  <th className="border border-slate-200 px-2 py-1.5">Needed?</th>
                </tr>
              </thead>
              <tbody>
                {[
                  ["Subject or Paper Name", "The subject, spelled exactly as in Combinations (e.g. Alternative English)", "Yes"],
                  ["Course Type", "Major, Minor, IDC, AEC, CVAC… (base word, no numbers)", "Yes"],
                  ["Department offered by", "The department that teaches it (Alternative English → English)", "Yes"],
                  ["Semester", "1–8", "Yes"],
                  ["Sessions per week", "How many separate classes happen each week", "Yes"],
                  ["Periods per session", "1 for a normal class; 2 for a double period / practical", "Optional (blank = 1)"],
                  ["Room type", "Blank for any ordinary room; Lab or Seminar to require that kind", "Optional"],
                  ["Paper title", "A custom name for the printout; blank gives an automatic one", "Optional"],
                  ["Largest group size", "The most students in one group, such as 15 for a lab. A bigger class is split into batches", "Optional"],
                  ["Same-time group", "Any short word. Papers with the same word always meet at the same time (AEC A and AEC B)", "Optional"],
                  ["Fixed times", "Where its classes must be, such as Mon 3, Wed 4", "Optional"],
                ].map(([c, w, n]) => (
                  <tr key={c}>
                    <td className="border border-slate-200 px-2 py-1.5 font-medium">{c}</td>
                    <td className="border border-slate-200 px-2 py-1.5">{w}</td>
                    <td className="border border-slate-200 px-2 py-1.5">{n}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
          <Note>
            <strong>Why “Subject or Paper Name” and not just the department?</strong>{" "}
            Because the name students choose and the department that teaches it
            are sometimes different — <em>Alternative English</em> is chosen by
            students but taught by the English department. The subject name is
            what links this paper to the Combinations sheet, so it must match the
            wording there.
          </Note>
          <Note>
            <strong>Several papers of the same kind in one semester?</strong> A
            Semester V Major often has four. Give each its own row with its own{" "}
            <strong>Paper title</strong> (for example <em>DSC-9 Modern Poetry</em>).
            The app schedules all of them and never puts two at the same time for
            the same students.
          </Note>
          <Note><strong>One class for two groups?</strong> Write both course types with a plus: <em>Major + CC</em>. The paper is taught once, and both sets of students attend.</Note>
          <Note><strong>Pairs of subjects</strong> (the CC of a three-year multidisciplinary student): in the Options column of Combinations, write <em>English + History</em>. Students who choose that option take both.</Note>
          <p>
            <strong>Teachers</strong> — one row per teacher: unique{" "}
            <strong>initials</strong> (they identify the teacher everywhere),
            name, department, rank, the weekly minimum classes they must get (for
            CAS), their maximum, and an optional P-Day (off-day). The rest are optional:
          </p>
          <ul className="ml-5 list-disc space-y-1">
            <li><strong>Teaches other departments</strong>: <em>yes</em> or blank. Then name them under <strong>Other departments</strong>, or leave that blank for any department.</li>
            <li><strong>Papers they can teach</strong>: blank means any paper of their department.</li>
            <li><strong>Unavailable times</strong>: such as <em>Mon 1-3, Fri</em>, for part-time and guest teachers. A day alone means the whole day.</li>
            <li><strong>Max classes per day</strong>: blank means no limit.</li>
            <li><strong>Max classes in a row</strong>: only for a teacher who differs from the college&rsquo;s usual number.</li>
            </ul>
          
          <p>
            <strong>Enrolment</strong> — student numbers. A row with Component and
            Option blank is a major’s <strong>total strength</strong>; a row with
            them filled in is how many chose that option. Option rows are
            optional — leave some out and the app shares the remaining students evenly
            between those options.
          </p>
          <p>
            <strong>Rooms</strong> — one row per room: name, seats, and type
            (Lecture, Lab, Seminar, or your own labels — these must match the
            “Room type” used on the Papers sheet). Optional:
          </p>
          <ul className="ml-5 list-disc space-y-1">
            <li><strong>Home departments</strong>: the departments this room belongs to. Their classes go there first, and other departments may use it when it is free.</li>
            <li><strong>Only for home departments</strong>: <em>yes</em> keeps everyone else out.</li>
            <li><strong>Unavailable times</strong>: such as <em>Tue 5, Sat</em>.</li>
            </ul>
          <p><strong>Courses offered</strong> (optional) — what each department teaches, one row per course type: <em>English, Major, 20 classes</em>; <em>English, AEC, Semesters 1 and 3, 8 classes</em>.</p>
          <ul className="ml-5 list-disc space-y-1">
            <li><strong>Min classes per week</strong> is the least the timetable must give that course. The Check page warns you when it gets fewer. Use <em>ALL</em> as the course type for a minimum for the whole department.</li>
            <li>Once a department has a row here, it offers <strong>only</strong> what is listed. If English cannot run an IDC, leave IDC out, and the app warns you if any student is given English as IDC.</li>
            <li>A department with no rows here is taken to offer whatever its papers say.</li>
            </ul>
          
          <p className="font-semibold text-slate-800">Uploading</p>
          <p>
            Click <strong>Choose workbook</strong>, pick your file, and the app reads it.
            It shows <strong>red problems</strong> (contradictory or unusable —
            must be fixed before saving) and <strong>amber notices</strong>
            (worth knowing, not fatal). If it passes, click <strong>Save this data</strong>{" "}
            to store it in your browser. This page also has{" "}
            <strong>Download backup</strong> (saves everything as one file) and{" "}
            <strong>Restore from backup</strong> (loads such a file back) — your
            safety net and the way to move your work between computers.
          </p>
        </Section>

        <Section id="view" title="7. Data → Edit tables — correcting data by hand">
          <p>
            Everything you uploaded appears here as six editable tables. Use this
            for small fixes without re-uploading the whole spreadsheet.
          </p>
          <ul className="ml-5 list-disc space-y-1">
            <li>
              Click any cell to change it. Names already in use are suggested as
              you type, so spellings stay the same.
            </li>
            <li><strong>Find</strong> narrows a long table to the rows you want.</li>
            <li>Papers and Teachers have some columns that are rarely needed, such as <em>Fixed times</em> or <em>Unavailable times</em>. Click <strong>more columns</strong>, above the table, to show them.</li>
            <li><strong>+ Add row</strong> adds a blank row to the current table.</li>
            <li>The <strong>✕</strong> at the end of a row deletes it.</li>
            <li>
              <strong>Save all changes</strong> appears once you change something. It re-runs the same plain-English
              checks and refuses to save if there is a red problem.
            </li>
            <li>
              <strong>Discard changes</strong> throws away unsaved
              edits and reloads the last saved version.
            </li>
          </ul>
          <p>
            On the Papers table the printed name is worked out for you from the
            Subject, Course Type and Semester — unless you type your own in the
            optional <strong>Paper title</strong> column.
          </p>
        </Section>

        <Section id="feasibility" title="8. Check — is a timetable even possible?">
          <p>
            Before building anything, this page does the arithmetic a human would
            do to sanity-check the plan and reports it in words:
          </p>
          <ul className="ml-5 list-disc space-y-1">
            <li>
              <strong>Subject combinations:</strong> what each major studies in each
              semester, exactly as the app will plan it. Check this first. It comes
              from the Combinations table on the Data page, so correct it there.
            </li>
            <li>
              <strong>Demand vs. capacity:</strong> whether the classes a cohort
              needs can fit in the periods available.
            </li>
            <li>
              <strong>Department workload vs. teachers:</strong> whether each
              department can cover its papers while meeting every teacher’s CAS
              minimum — flagging the short-staffed and the over-committed.
            </li>
            <li>
              <strong>Room capacity:</strong> whether the big classes fit in the big
              rooms you have, and where a class must be split into sections.
            </li>
            <li><strong>Classes per semester:</strong> the departments table shows how many classes each department gets in every semester. The app works this out from your subject combinations and papers. To set a minimum of your own for one semester, add a <em>Courses offered</em> row with the course type <em>ALL</em> and that semester.</li>
            <li><strong>Courses and minimums:</strong> whether each department gets the least number of classes you stated, and whether any student is offered a course the department does not run.</li>
          </ul>
          <p>
            <strong>Extra classes for departments</strong> is the one thing you can
            change here. By itself, the timetable gives a department exactly the
            classes its papers need. If its teachers can take more, type how many
            extra classes a week it should have, in the box for the semester they
            are for. Leave a box empty for none.
          </p>
          <ul className="ml-5 list-disc space-y-1">
            <li><em>Can still take</em> shows how many more the department&rsquo;s own teachers could take, going by <em>Max classes</em> on the Data page. You cannot give more than that.</li>
            <li><em>Suggested</em> is how many more the app would give: first what the teachers still need for their CAS minimums, then a fair share of the free room in the grid. It is only a suggestion. <strong>How the suggestions are worked out</strong>, under the table, shows the steps.</li>
            <li>Each extra class meets when that semester&rsquo;s students are free: the department&rsquo;s Major students, or, where it has no Major, the group named beside the box.</li>
            <li>Regular classes are always placed first, so an extra never costs one its place. If an extra finds no room, the Generate page says so.</li>
            <li>On the timetable it is called, for example, <em>English Extra (Sem 3)</em>. The department decides what it is used for and who takes it.</li>
            <li>Click <strong>Generate again</strong> afterwards to put them on the timetable.</li>
          </ul>
          <p>
            Anything under <strong>Fix first</strong> must be put right on the Data
            page before a full timetable is possible. The tables below it open when
            you click them. A verdict without red means Generate is very likely to
            succeed.
          </p>
        </Section>

        <Section id="generate" title="9. Generate — building the draft">
          <p>
            Click <strong>Generate timetable</strong> and the app places
            every class so that no hard rule is broken: no cohort, room or
            department is ever in two places at once, room types are respected,
            and your settings are honoured.
          </p>
          <ul className="ml-5 list-disc space-y-1">
            <li>
              It usually takes a few seconds. Once every class has a place, the
              app keeps moving classes around to cut the gaps in students&rsquo;
              days.
            </li>
            <li>
              It reports how many classes it placed and whether any could not be
              placed (with the reason).
            </li>
            <li>
              It also checks the timetable for clashes each time you open the page,
              so a clash brought in later, by a hand edit or a restored backup,
              shows here too. The Edit page lists each one and suggests fixes.
            </li>
            <li>
              Look at it by <strong>students</strong>, <strong>department</strong> or{" "}
              <strong>room</strong>, or see the <strong>whole college</strong>, and flip between{" "}
              <strong>days down</strong> (the usual view) and <strong>days across</strong>. The app remembers your choice on every page.
            </li>
          </ul>
          <p>
            Shared classes are merged to save teachers, but only as far as your rooms
            and staff allow: if too many classes would need the one big hall, the
            app opens smaller parallel sections instead.
          </p>
          <p>
            If teachers are already filled in, tick <strong>Keep the teachers already allotted</strong>. Each class then
            stays with its teacher and is given a time when that teacher is free.
          </p>
          <p>
            The result is saved as your working draft. You can generate again any
            time. Classes you <strong>locked</strong> on the Edit page stay where
            they are, and if you changed the timetable by hand the app asks first
            and keeps the old one under <strong>Saved versions</strong>. If your data
            has changed since the draft was made, the app tells you.
          </p>
        </Section>

        <Section id="editor" title="10. Edit — hand-tuning the draft">
          <p>
            Generate gives you a correct timetable; the Edit page lets you make it nicer — moving a class to a preferred time, freeing a room — without
            ever creating a clash.
          </p>
          <ol className="ml-5 list-decimal space-y-1">
            <li><strong>Click a class</strong> to pick it up.</li>
            <li>
              The boxes that can take it <strong>turn green</strong>. Click one to move
              it there. Point at any other box and the app tells you why it is not
              possible. <strong>Undo</strong> takes back the last change.
            </li>
            <li>
              <strong>Lock</strong> a class (🔒) to keep it in place, both here and when you generate again.
            </li>
            <li>
              <strong>Take a class off the grid</strong> to park it in the
              Unplaced tray and place it elsewhere later.
            </li>
            <li>
              <strong>Change room</strong> from the list of rooms free at that
              time.
            </li>
          </ol>
          <p>Papers in the same <strong>same-time group</strong> move together, and a class with <strong>fixed times</strong> stays where the Papers sheet puts it.</p>
          <p>
            The bar at the top always tells you whether the whole timetable is currently
            clash-free.
          </p>
          <p>
            <strong>Fixing clashes.</strong> One line above the timetable says how many clashes there
            are. Click <strong>Show list</strong> to see them, sorted into Rooms, Teachers, Students and Times.{" "}
            <strong>Suggest a fix</strong>, next to a clash, offers a few ways out: another room at the same time, an
            exchange of rooms, a free time, two classes exchanging times, or a colleague who is free. None of them
            causes a new clash. <strong>Fix all by moving classes</strong> clears everything it can in one go, moving
            as few classes as it can. It never moves a locked class or changes a teacher, and{" "}
            <strong>Undo</strong> brings the old arrangement back.
          </p>
          <p>
            A teacher who is needed in two places at once counts as a clash here too, once initials are filled in on
            the Teachers page.
          </p>
          <p>
            <strong>Saved versions:</strong> save the current timetable as a named
            snapshot, keep up to a dozen, load any one back, and{" "}
            <strong>compare</strong> two to see exactly what changed. Nothing is
            final until you click <strong>Save timetable</strong>.
          </p>
        </Section>

        <Section id="assign" title="11. Teachers — putting teachers to classes">
          <p>
            The timetable allocates slots to departments; here a department writes
            in which teacher takes each class.
          </p>
          <ol className="ml-5 list-decimal space-y-1">
            <li>
              <strong>Choose your department</strong> at the top — you then see
              only its classes.
            </li>
            <li>
              For each class, <strong>type the teacher’s initials</strong> (from
              the Teachers sheet). A drop-down suggests your department’s initials.
            </li>
            <li>
              The app checks live and warns about unrecognised initials, a teacher on their P-Day (off-day), a <strong>double-booking</strong>, going over a
              teacher’s weekly maximum, a time or paper they cannot take, or too many classes in a row (the limit is on the Week page, or in their own row on the Teachers sheet).
              You see the chosen department’s problems; a line below them leads to those of other departments.
            </li>
            <li>
              A running table shows each teacher’s class count against their CAS
              minimum.
            </li>
          </ol>
          <p>
            Assignments are saved separately from the timetable, so you can keep
            adjusting them without touching the grid.
          </p>
        </Section>

        <Section id="export" title="12. Export — the finished timetable">
          <p>Download the timetable to share, print or edit further.</p>
          <ol className="ml-5 list-decimal space-y-1">
            <li>
              Under <strong>Which timetables</strong>, tick what you want:
              the whole college, semesters, students, departments or rooms, in
              any mix. Only “Whole college” is ticked to begin with. Ticking a
              row takes everything in it; to pick single ones, click the number
              at the end of the row. “Select all” and “Clear” tick or untick the
              whole list.
            </li>
            <li>
              Under <strong>How they look</strong>, choose{" "}
              <strong>days down</strong> or <strong>days across</strong>, and
              whether to include <strong>teacher initials</strong> from the
              Teachers page. If you ticked “Departments allot their own teachers”
              on the Week page, initials are left out unless you tick them here.
            </li>
            <li>
              Click a download button:
              <ul className="ml-5 mt-1 list-disc space-y-1">
                <li>
                  <strong>Excel (.xlsx)</strong> — fully editable, one sheet per
                  timetable. Best for further tweaking.
                </li>
                <li>
                  <strong>PDF</strong> — one landscape page per timetable. Best for
                  printing and emailing.
                </li>
                <li>
                  <strong>Word (.docx)</strong> — one landscape page per timetable.
                  Best for adding letterhead or notes.
                </li>
              </ul>
            </li>
          </ol>
          <p>
            Any classes that could not be placed are listed under the
            whole-college table, so nothing is ever silently dropped.
          </p>
        </Section>

        <Section id="habits" title="13. Everyday habits and troubleshooting">
          <ul className="ml-5 list-disc space-y-1">
            <li>
              <strong>Download a backup</strong> from the Data page now and then — it’s
              your undo of last resort, and the only way to move your work to
              another computer or recover it if the browser is cleared.
            </li>
            <li>
              <strong>Use the same browser.</strong> Your data lives in the
              browser you entered it on; open the app there to find your work.
            </li>
            <li>
              <strong>Combinations change every year</strong> — update that sheet
              each session.
            </li>
            <li>
              <strong>“No paper found for…” (amber):</strong> a subject in
              Combinations has no matching Papers row. Add it, matching Subject,
              Course Type and Semester.
            </li>
            <li>
              <strong>A class won’t move on the Edit page:</strong> point at the box — it
              names the exact rule in the way.
            </li>
            <li>
              <strong>Export looks empty:</strong> you haven’t generated a draft
              yet, or you’re viewing a cohort/room with no classes. Generate first.
            </li>
          </ul>
        </Section>
      </div>

      <p className="mt-12 border-t border-slate-200 pt-6 text-sm text-slate-500">
        Created by{" "}
        <a
          href="https://github.com/ourbee"
          target="_blank"
          rel="noopener noreferrer"
          className="font-semibold text-slate-700 underline underline-offset-2 hover:text-indigo-600"
        >
          Ritwik Balo
        </a>
        .
        All examples use a neutral imaginary “sample college”. Ready to start?{" "}
        <Link href="/" className="text-indigo-600 hover:underline">
          Go to the Home page
        </Link>
        .
      </p>
    </main>
  );
}
