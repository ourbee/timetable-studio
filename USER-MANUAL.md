# Timetable Studio — User Manual

A plain-language guide for the person who runs the timetable. You do **not**
need to know anything about computers or programming to use this app. If you
can fill in a spreadsheet and click buttons, you can build a full college
timetable with it.

> There is a friendlier copy of this manual **inside the app** — click
> **Manual** in the top menu. It says exactly the same things as this file.

---

## 1. What this app does, in one minute

A college following the NEP four-year structure has to fit hundreds of classes
into a weekly grid of days and periods, without ever putting the same students,
the same room, or the same department in two places at once. Doing that by hand
takes days and still leaves clashes.

Timetable Studio does it in three steps:

1. **You give it the facts** — the subject combinations, the papers, the
   teachers, the student numbers and the rooms (through a spreadsheet).
2. **It checks whether a timetable is even possible**, and then **builds a
   clash-free draft automatically**.
3. **You fine-tune the draft** by hand if you want, assign teachers, and
   **export** the finished timetable as a spreadsheet, PDF or Word document.

There is no sign-up and no password — anyone can start straight away. Everything
you enter is saved privately in your own web browser, so you can close the app
and come back to exactly where you left off on the same computer.

---

## 2. A few ideas that make everything else clear

Read these once. They explain *why* the app asks for what it asks for.

**The timetable gives slots to departments, not to individual teachers.**
When the app builds the grid, it decides "the History department teaches here",
not "Professor X teaches here". You choose which teacher takes each class
afterwards, on the **Teachers** page. This is deliberate — it matches how
departments actually share teaching among their staff.

**A "combination" is one set of choices a group of students follows.** For
example: *B.A. History Major, with Political Science and Sociology as minors,
Journalism as the IDC*. The app needs the full list of combinations because two
subjects in the same combination must never be scheduled at the same time.

**"Course Type" is the role a paper plays** — Major, Minor, IDC, AEC, CVAC and
so on. The same subject can appear as a Major for one group and a Minor for
another; the Course Type is how the app tells them apart.

**"Sessions per week" is how many separate classes of a paper happen each
week.** A Major paper with 5 sessions becomes five separate cells in the week.
This is a number *you* decide, because it depends on how your college runs the
paper's credits (as theory, practical or tutorial).

**Your work is private to your browser.** There is no login. Everything you
enter is stored on your own computer, in your own browser — no other college or
visitor can see it or change it. Because of that, keep a **backup** (a one-click
download on the Data page) so you never lose your work and can move it
to another computer.

---

## 3. The order to do things in

The numbers in the top menu are the order to use it, the first time:

1. **Week** — set your weekly grid (days, periods, breaks).
2. **Data** — upload your spreadsheet of combinations, papers, teachers,
   enrolment and rooms, or type into the tables under **Edit tables**.
3. **Check** — ask the app whether a timetable is possible, and fix any
   problems.
4. **Generate** — build the clash-free draft.
5. **Edit** — nudge individual classes around if you want to.
6. **Teachers** — write in which teacher takes each class.
7. **Export** — download the finished timetable.

Every page ends with a link to the next step.

After the first time, you usually only revisit the pages you need.

---

## 4. Home, and where your data lives

The Home page is just a friendly starting point: one line on what the app does,
a **Start with step 1** button, and the seven steps to a finished timetable. There is
nothing to set up and nothing to log into — click straight through to whichever
step you need.

**Where your data is kept.** Everything you enter lives in *this browser on this
computer*. It is private to you: no other user of the app can see or change it,
and you never need a password. The trade-off is that it is tied to this browser:

- If you clear your browser data, or switch to another computer, your timetable
  won't follow automatically.
- To guard against that, use **Download backup** on the Data page every so often. It saves everything as one small file you can keep safe or carry to
  another computer and load with **Restore from backup**.

---

## 5. Week — your weekly grid

This is where you describe the shape of your teaching week, before any classes
exist.

- **For each day** (Monday to Sunday) you set whether it is a working day and
  **how many periods** it has. Days can differ — for example Saturday can have
  fewer periods than the rest.
- **Lunch break:** tick *College has a recess / lunch break* and choose which
  period it falls in on each day. No class is ever placed in it, and it takes up
  that whole period. It is the same for every semester unless you say otherwise.
- **A different break for some semesters:** tick *Some semesters have their break
  at a different time* and pick a period (or *no break*) for those semesters. It
  applies on every working day and replaces the college's break for them. The
  break time then belongs to that semester's students only: a teacher who also
  teaches another semester may have a class then.
- If you change a break after making a timetable, **generate again**. Classes
  already sitting in the new break stay visible until you do.
- **Period length** in minutes is used for the clock times on printouts.
- **Start of the first period** and **short breaks** (such as 15 minutes after P5): fill these in and every timetable shows real clock times. A short break takes no period; it only shifts the times after it.
- **Semesters running together:** tick the semesters that run in the same part
  of the year (for many colleges that is all the odd semesters, or all the even
  ones). The app solves them **together**, so a room or department is never
  double-booked *across* semesters.
- **One session of a paper per day:** normally on. It stops the same paper being
  taught to the same students twice in one day. You can relax it if you must.
- **Avoid long gaps for students:** on unless you untick it. The app then works hardest to remove long waits, such as a class at 9:30 and the next at 3:00. It looks at a student's whole day, with their Minor, IDC and other choices, so a gap filled by another class is not a gap. It is a strong effort, not a promise: some choices leave no better time.
- **Most classes in a row for a teacher:** 4 unless you change it. A teacher who is different gets their own number on the Teachers sheet. Lunch ends a run; a short break does not.
- **Departments allot their own teachers:** tick this if you only want to divide classes among departments. The app then makes sure that no students, room or department is in two places at once, that a department never needs more teachers at one time than it has, and (on the Check page) that each department gets its minimum classes and enough for its teachers' CAS minimums. It ignores which teacher takes which paper, and their daily and in-a-row limits. The Teachers page becomes optional: give each department its own timetable from Export, and it does the rest.
- **For printouts:** your college's name and the date the timetable starts. Both appear on every export.

**Save settings** appears at the foot of the window as soon as you change something. Click it when done. The app warns you if you leave with unsaved
changes.

---

## 6. Data — the spreadsheet

This is the main way to get your college's information in. You work with **one
spreadsheet workbook** that has six tabs (sheets), the last one optional. You do everything in a
program you already know — Excel, Google Sheets, LibreOffice — and then upload
the file.

### Getting the template

On **Data → Upload & backup** there are two download buttons:

- **Blank template** — the empty workbook with the correct column headings and a
  "READ ME FIRST" tab explaining every column.
- **Filled sample** — the same thing already filled in with a complete
  imaginary "sample college", so you can see what good data looks like. Study
  it, then replace the sample rows with your own.

### The six sheets

Workbooks made before version 1.2 still work. The new columns and the sixth sheet are optional; add only the ones you need.

**Combinations** — one row per *(semester + major + course type)*. The
**Options** column lists the subject(s): a single subject if it is fixed, or
several separated by commas if the student chooses one of them. Put **ALL** in
the Major column for something every student in that semester takes (like a
common AEC or CVAC). If one major does something different, give it its own row
for the same course type: that row **replaces** the ALL row for that major. The
course type must be written the same way in both rows.

**Papers** — one row per paper actually taught. The columns are:

| Column | What to put | Needed? |
|---|---|---|
| Subject or Paper Name | The subject, spelled exactly as in Combinations (e.g. *Alternative English*) | Yes |
| Course Type | Major, Minor, IDC, AEC, CVAC… (the base word, no numbers) | Yes |
| Department offered by | The department that teaches it (e.g. Alternative English → English) | Yes |
| Semester | 1–8 | Yes |
| Sessions per week | How many separate classes of it happen each week | Yes |
| Periods per session | 1 for a normal class; 2 for a double period / practical | Optional (blank = 1) |
| Room type | Blank for any ordinary room; *Lab* or *Seminar* to require that kind | Optional |
| Paper title | A custom name for the printout; blank gives an automatic one | Optional |
| Largest group size | The most students in one group, such as 15 for a lab. A bigger class is split into batches | Optional |
| Same-time group | Any short word. Papers with the same word always meet at the same time (AEC A and AEC B) | Optional |
| Fixed times | Where its classes must be, such as *Mon 3, Wed 4* | Optional |

> **Why "Subject or Paper Name" and not just the department?** Because the name
> students choose and the department that teaches it are sometimes different —
> *Alternative English* is chosen by students but taught by the English
> department. The subject name is what links this paper to the Combinations
> sheet, so it must match the wording there.

> **Several papers of the same kind in one semester?** A Semester V Major often
> has four. Give each its own row with its own **Paper title** (for example
> *DSC-9 Modern Poetry*). The app schedules all of them and never puts two at
> the same time for the same students.

> **One class for two groups?** Write both course types with a plus: *Major + CC*. The paper is taught once, and both sets of students attend.

> **Pairs of subjects** (the CC of a three-year multidisciplinary student): in the Options column of Combinations, write *English + History*. Students who choose that option take both.

**Teachers** — one row per teacher: their **initials** (which identify them
everywhere in the app, so keep them unique), name, department, rank, the weekly
**minimum classes they must get** (for CAS), their **maximum**, and an optional
weekly **P-Day (off-day)**. The rest are optional:

- **Teaches other departments**: *yes* or blank. Then name them under **Other departments**, or leave that blank for any department.
- **Papers they can teach**: blank means any paper of their department.
- **Unavailable times**: such as *Mon 1-3, Fri*, for part-time and guest teachers. A day alone means the whole day.
- **Max classes per day**: blank means no limit.
- **Max classes in a row**: only for a teacher who differs from the college's usual number.

**Enrolment** — how many students there are. A row with the Component and Option
columns left blank is the **total strength** of a major. A row with them filled
in is how many chose a particular option. Option rows are optional; if you
leave some out, the app shares the remaining students evenly between those
options.

**Rooms** — one row per room: its name, how many students it seats, and its type
(Lecture, Lab, Seminar, or your own labels — these must match the "Room type"
you used on the Papers sheet). Optional:

- **Home departments**: the departments this room belongs to. Their classes go there first, and other departments may use it when it is free.
- **Only for home departments**: *yes* keeps everyone else out.
- **Unavailable times**: such as *Tue 5, Sat*.

**Courses offered** (optional) — what each department teaches, one row per course type: *English, Major, 20 classes*; *English, AEC, Semesters 1 and 3, 8 classes*.

- **Min classes per week** is the least the timetable must give that course. The Check page warns you when it gets fewer. Use *ALL* as the course type for a minimum for the whole department.
- Once a department has a row here, it offers **only** what is listed. If English cannot run an IDC, leave IDC out, and the app warns you if any student is given English as IDC.
- A department with no rows here is taken to offer whatever its papers say.

### Uploading

Click **Choose workbook**, pick your file, and the app reads it. It then shows you, in
plain English:

- **Red problems** — things that are contradictory or unusable. These must be
  fixed before the data can be saved.
- **Amber notices** — things worth knowing but not fatal (for example, a subject
  in Combinations that has no matching paper yet).

If it all passes, click **Save this data** to store it in your browser. This page also
has **Download backup** (saves everything as one file) and **Restore from
backup** (loads such a file back) — your safety net, and the way to move your
work between computers.

---

## 7. Data → Edit tables — correcting data by hand

Everything you uploaded appears here as six editable tables, one per sheet. Use
this page for small fixes without re-uploading the whole spreadsheet:

- Click any cell to change it. Names already in use are suggested as you type, so
  spellings stay the same.
- **Find** narrows a long table to the rows you want.
- Click a **column heading** to sort by it, again to reverse it, and a third time to go
  back. Tables on the other pages sort the same way. Sorting only changes what you see:
  saved rows keep their order and their number (#). Rows stay put while you type; click
  the heading again to re-sort.
- Papers and Teachers have some columns that are rarely needed, such as *Fixed times* or
  *Unavailable times*. Click **more columns**, above the table, to show them.
- **+ Add row** adds a blank row to the current table.
- The **✕** at the end of a row deletes it.
- **Save all changes** appears once you change something. It re-runs the same plain-English checks as the upload and
  refuses to save if there is a red problem.
- **Discard changes** throws away unsaved edits and reloads the last
  saved version.

On the **Papers** table you'll notice the paper's printed name is worked out for
you from the Subject, Course Type and Semester — unless you type your own in the
optional **Paper title** column.

---

## 8. Check — "is a timetable even possible?"

Before building anything, this page does the arithmetic a human would do to sanity-check the plan, and reports it in words. It tells you things like:

- **Subject combinations:** what each major studies in each semester, exactly as
  the app will plan it. Check this first. It comes from the Combinations table on
  the Data page, so correct it there.
- **Demand vs. capacity in the week:** whether the classes a cohort needs can
  actually fit in the number of periods available.
- **Department workload vs. teachers:** whether each department has enough
  teaching capacity to cover its papers while meeting every teacher's CAS
  minimum — and it flags departments that are short-staffed or over-committed.
- **Room capacity:** whether the big classes fit in the big rooms you have. For
  example, forty large classes a week cannot share one hall with thirty free
  periods. It also shows where a class must be split into sections.
- **Classes per semester:** the departments table shows how many classes each department gets in every semester. The app works this out from your subject combinations and papers. To set a minimum of your own for one semester, add a *Courses offered* row with the course type *ALL* and that semester.
- **Courses and minimums:** whether each department gets the least number of classes you stated, and whether any student is offered a course the department does not run.

**Extra classes for departments** is the one thing you can change here. By itself, the timetable gives a department exactly the classes its papers need. If its teachers can take more, type how many extra classes a week it should have, in the box for the semester they are for. Leave a box empty for none.

- *Can still take* shows how many more the department's own teachers could take, going by *Max classes* on the Data page. You cannot give more than that.
- *Suggested* is how many more the app would give: first what the teachers still need for their CAS minimums, then a fair share of the free room in the grid. It is only a suggestion. **How the suggestions are worked out**, under the table, shows the steps.
- Each extra class meets when that semester's students are free: the department's Major students, or, where it has no Major, the group named beside the box.
- Regular classes are always placed first, so an extra never costs one its place. If an extra finds no room, the Generate page says so.
- On the timetable it is called, for example, *English Extra (Sem 3)*. The department decides what it is used for and who takes it.
- Click **Generate again** afterwards to put them on the timetable.

Anything under **Fix first** must be put right on the Data page before a full
timetable is possible. The tables below it open when you click them. A verdict
without red means Generate is very likely to succeed.

---

## 9. Generate — building the draft

Click **Generate timetable** and the app places every class into the grid
so that **no hard rule is broken**: no cohort, room or department is ever in two
places at once, room types are respected, and your settings (like one session
per paper per day) are honoured.

- It usually takes a few seconds. Once every class has a place, the app keeps
  moving classes around to cut the gaps in students' days.
- When it's done it reports how many classes it placed and whether any could not
  be placed (with the reason).
- It also checks the timetable for clashes each time you open the page, so a clash
  brought in later, by a hand edit or a restored backup, shows here too. The
  Edit page lists each one and suggests fixes.
- You can look at it by **students**, **department** or **room**, or see the
  **whole college** at once, and flip between **days down** (the usual view) and **days across** layouts. The app remembers your choice on every page.

Shared classes are merged to save teachers, but only as far as your rooms and
staff allow: if too many classes would need the one big hall, the app opens
smaller parallel sections instead.

If teachers are already filled in, tick **Keep the teachers already allotted**. Each
class then stays with its teacher and is given a time when that teacher is free.

The result is saved as your working **draft**. You can generate again at any
time. Classes you have **locked** on the Edit page stay where they are, and if you
have changed the timetable by hand, the app asks first and keeps the old one
under **Saved versions**. If your data has changed since the draft was made, the
app tells you.

> If you had generated a draft in an older version of the app, regenerate it
> once now so it uses the latest rules.

---

## 10. Edit — hand-tuning the draft

The Generate page gives you a correct timetable; the Edit page lets you make it
*nicer* — moving a class to a preferred time, freeing a room, and so on —
without ever creating a clash.

How it works:

1. **Click a class** to pick it up.
2. The boxes that can take it **turn green**. Click one to move it there. Point
   at any other box and the app **tells you why** it is not possible.
   **Undo** takes back the last change.
3. **Lock** a class (🔒) to keep it in place, both here and when you generate
   again.
4. **Take a class off the grid** to park it in the *Unplaced* tray, then place
   it somewhere else later.
5. **Change room** for the selected class from the list of rooms that are free
   at that time.

Papers in the same **same-time group** move together, and a class with **fixed times** stays where the Papers sheet puts it.

The bar at the top always tells you whether the whole timetable is currently
clash-free.

**Fixing clashes.** One line above the timetable says how many clashes there are.
Click **Show list** to see them, sorted into Rooms, Teachers, Students and Times.

- **Suggest a fix**, next to a clash, offers a few ways out: another room at the
  same time, an exchange of rooms, a free time, two classes exchanging times, or
  a colleague who is free. Each one says how many clashes it clears, and none of
  them causes a new one. Click **Do this** to use it.
- **Fix all by moving classes** clears everything it can in one go, moving as few
  classes as it can. It never moves a locked class or changes a teacher. If you
  do not like the result, click **Undo**.

A teacher who is needed in two places at once counts as a clash here too, once
initials are filled in on the Teachers page.

**Saved versions.** You can save the current timetable as a named snapshot (for
example "Before the Chemistry swap"), keep up to a dozen of them, load any one
back, and **compare** two versions to see exactly what changed. Nothing is
final until you click **Save timetable**.

---

## 11. Teachers — putting teachers to classes

The timetable so far allocates slots to *departments*. This page is where a
department writes in *which teacher* takes each class.

1. **Choose your department** at the top. You then see only your department's
   classes.
2. For each class, **type the teacher's initials** (the same initials from the
   Teachers sheet). A drop-down suggests your department's initials as you type.
3. The app checks your entries live and warns about:
   - initials it doesn't recognise,
   - a teacher put on their **P-Day (off-day)**,
   - a teacher **double-booked** at the same time,
   - a teacher given **more classes than their weekly maximum**,
   - a teacher scheduled for too many classes **in a row** (the limit is on the Week page, or in their own
     row on the Teachers sheet),
   - a teacher given a class at a time or in a paper they **cannot take**.

   You see the problems of the department you chose. A line below them says how
   many there are in other departments; click it, then a department, to go there.
4. A running table shows each teacher's class count against their CAS minimum,
   so you can see who still needs more classes.

Assignments are saved separately from the timetable, so you can keep adjusting
them without touching the grid.

---

## 12. Export — the finished timetable

When you're happy, come here to download the timetable in a form you can share,
print or edit further.

1. Under **Which timetables**, tick what you want. You can pick any mix of:
   - **Whole college** (every class in one table),
   - **Semesters** (every class of one semester in one table),
   - **Students** (one timetable for each semester and major),
   - **Departments**,
   - **Rooms**.

   Only *Whole college* is ticked to begin with. Ticking a row takes everything
   in it. To pick single ones, click the number at the end of the row. *Select
   all* and *Clear* tick or untick the whole list.
2. Under **How they look**, choose **days down** or **days across**, and whether
   to include **teacher initials** (from the Teachers page) in the cells. If you
   ticked *Departments allot their own teachers* on the Week page, initials are
   left out unless you tick them here.
3. Click one of the three download buttons:
   - **Excel spreadsheet (.xlsx)** — fully editable, one sheet per timetable. Best if
     you want to tweak it further or paste it elsewhere.
   - **PDF** — one neat landscape page per timetable. Best for printing and emailing.
   - **Word document (.docx)** — one landscape page per timetable. Best if you want
     to add college letterhead or notes.

Any classes that could not be placed are listed under the whole-college table, so
nothing is ever silently dropped.

---

## 13. Everyday habits and troubleshooting

- **Download a backup** from the Data page now and then — it's your undo of
  last resort, and the only way to move your work to another computer or recover
  it if the browser is cleared.
- **Use the same browser.** Your data lives in the browser you entered it on;
  open the app there to find your work.
- **Combinations change every year** — update that sheet each session rather
  than assuming last year's still holds.
- **"No paper found for…" (amber):** a subject in Combinations has no matching
  row in Papers. Add the paper, making sure the Subject, Course Type and
  Semester all match.
- **A class won't move on the Edit page:** point at the box — it names the exact
  rule in the way. Often another class or that room is already there.
- **The timetable looks empty on Export:** you haven't generated a draft yet, or
  you're viewing a cohort/room that has no classes. Generate first.

---

*Timetable Studio — created by Ritwik Balo. This manual and the app use a
neutral imaginary "sample college" for all examples.*
