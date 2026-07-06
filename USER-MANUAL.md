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
afterwards, on the **Assign** page. This is deliberate — it matches how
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
download on the Import & Data page) so you never lose your work and can move it
to another computer.

---

## 3. The order to do things in

The top menu is roughly in the order you should use it, the first time:

1. **Home** — a quick overview and a start button.
2. **Settings** — set your weekly grid (days, periods, breaks).
3. **Import & Data** — upload your spreadsheet of combinations, papers,
   teachers, enrolment and rooms.
4. **View & Edit** — check and hand-correct that data if needed.
5. **Feasibility** — ask the app whether a timetable is possible, and fix any
   warnings.
6. **Generate** — build the clash-free draft.
7. **Editor** — nudge individual classes around if you want to.
8. **Assign** — write in which teacher takes each class.
9. **Export** — download the finished timetable.

After the first time, you usually only revisit the pages you need.

---

## 4. Home, and where your data lives

The Home page is just a friendly starting point: one line on what the app does,
a **Get started** button, and the five steps to a finished timetable. There is
nothing to set up and nothing to log into — click straight through to whichever
step you need.

**Where your data is kept.** Everything you enter lives in *this browser on this
computer*. It is private to you: no other user of the app can see or change it,
and you never need a password. The trade-off is that it is tied to this browser:

- If you clear your browser data, or switch to another computer, your timetable
  won't follow automatically.
- To guard against that, use **Download backup** on the Import & Data page every
  so often. It saves everything as one small file you can keep safe or carry to
  another computer and load with **Restore from backup**.

---

## 5. Settings — your weekly grid

This is where you describe the shape of your teaching week, before any classes
exist.

- **For each day** (Monday to Sunday) you set whether it is a working day and
  **how many periods** it has. Days can differ — for example Saturday can have
  fewer periods than the rest.
- **Breaks:** if a particular period is a recess with no classes, mark it as a
  break for that day. (If your college has no fixed break, leave these empty.)
- **Period length** in minutes is for your reference on printouts.
- **Semesters running together:** tick the semesters that run in the same part
  of the year (for many colleges that is all the odd semesters, or all the even
  ones). The app solves them **together**, so a room or department is never
  double-booked *across* semesters.
- **One session of a paper per day:** normally on. It stops the same paper being
  taught to the same students twice in one day. You can relax it if you must.

Click **Save** when done. Nothing here can be saved while the app is locked —
unlock on Home first.

---

## 6. Import & Data — the spreadsheet

This is the main way to get your college's information in. You work with **one
spreadsheet workbook** that has five tabs (sheets). You do everything in a
program you already know — Excel, Google Sheets, LibreOffice — and then upload
the file.

### Getting the template

On the Import page there are two download buttons:

- **Blank template** — the empty workbook with the correct column headings and a
  "READ ME FIRST" tab explaining every column.
- **Example workbook** — the same thing already filled in with a complete
  imaginary "sample college", so you can see what good data looks like. Study
  it, then replace the sample rows with your own.

### The five sheets

**Combinations** — one row per *(semester + major + course type)*. The
**Options** column lists the subject(s): a single subject if it is fixed, or
several separated by commas if the student chooses one of them. Put **ALL** in
the Major column for something every student in that semester takes (like a
common AEC or CVAC).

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

> **Why "Subject or Paper Name" and not just the department?** Because the name
> students choose and the department that teaches it are sometimes different —
> *Alternative English* is chosen by students but taught by the English
> department. The subject name is what links this paper to the Combinations
> sheet, so it must match the wording there.

**Teachers** — one row per teacher: their **initials** (which identify them
everywhere in the app, so keep them unique), name, department, rank, the weekly
**minimum classes they must get** (for CAS), their **maximum**, and an optional
weekly **off-day**.

**Enrolment** — how many students there are. A row with the Component and Option
columns left blank is the **total strength** of a major. A row with them filled
in is how many chose a particular option. Option rows are optional; if you leave
them out, the app estimates an even split and clearly marks it as an estimate.

**Rooms** — one row per room: its name, how many students it seats, and its type
(Lecture, Lab, Seminar, or your own labels — these must match the "Room type"
you used on the Papers sheet).

### Uploading

Click **Upload**, choose your file, and the app reads it. It then shows you, in
plain English:

- **Red problems** — things that are contradictory or unusable. These must be
  fixed before the data can be saved.
- **Amber notices** — things worth knowing but not fatal (for example, a subject
  in Combinations that has no matching paper yet).

If it all passes, click **Save all** to store it in your browser. This page also
has **Download backup** (saves everything as one file) and **Restore from
backup** (loads such a file back) — your safety net, and the way to move your
work between computers.

---

## 7. View & Edit — correcting data by hand

Everything you uploaded appears here as five editable tables, one per sheet. Use
this page for small fixes without re-uploading the whole spreadsheet:

- Click any cell to change it.
- **+ Add row** adds a blank row to the current table.
- The **✕** at the end of a row deletes it.
- **Save all changes** re-runs the same plain-English checks as the upload and
  refuses to save if there is a red problem.
- **Discard changes & reload** throws away unsaved edits and reloads the last
  saved version.

On the **Papers** table you'll notice the paper's printed name is worked out for
you from the Subject, Course Type and Semester — unless you type your own in the
optional **Paper title** column.

---

## 8. Feasibility — "is a timetable even possible?"

Before building anything, this page does the arithmetic a human would do to sanity-check the plan, and reports it in words. It tells you things like:

- **Demand vs. capacity in the week:** whether the classes a cohort needs can
  actually fit in the number of periods available.
- **Department workload vs. teachers:** whether each department has enough
  teaching capacity to cover its papers while meeting every teacher's CAS
  minimum — and it flags departments that are short-staffed or over-committed.
- **Room capacity:** where a class is bigger than the largest suitable room, so
  it will have to be split into sections.
- **Reserve classes:** if there is spare room in the grid, how it could be
  handed out fairly.

Read the notes, fix anything serious back on Import/View & Edit, and come back.
A green-ish verdict here means Generate is very likely to succeed.

---

## 9. Generate — building the draft

Click **Generate draft timetable** and the app places every class into the grid
so that **no hard rule is broken**: no cohort, room or department is ever in two
places at once, room types are respected, and your settings (like one session
per paper per day) are honoured.

- It usually finishes in about a second.
- When it's done it reports how many classes it placed and whether any could not
  be placed (with the reason).
- You can pick a **view** — the whole master table, or one cohort, department or
  room — and flip between **days across** and **days down** layouts.

The result is saved as your working **draft**. You can generate again at any
time; each run is independent.

> If you had generated a draft in an older version of the app, regenerate it
> once now so it uses the latest rules.

---

## 10. Editor — hand-tuning the draft

The Generate page gives you a correct timetable; the Editor lets you make it
*nicer* — moving a class to a preferred time, freeing a room, and so on —
without ever creating a clash.

How it works:

1. **Click a class** to pick it up.
2. **Click any empty cell** to move it there. If the move would break a rule,
   the app **refuses and tells you why** in plain words (e.g. "that room is
   already taken then"). If it's allowed, it moves.
3. **Lock** a class (🔒) to protect it from accidental moves. Locked classes
   won't budge until you unlock them.
4. **Take a class off the grid** to park it in the *Unplaced* tray, then place
   it somewhere else later.
5. **Change room** for the selected class from the list of rooms that are free
   at that time.

A banner at the top always tells you whether the whole timetable is currently
clash-free.

**Saved versions.** You can save the current timetable as a named snapshot (for
example "Before the Chemistry swap"), keep up to a dozen of them, load any one
back, and **compare** two versions to see exactly what changed. Nothing is
final until you click **Save timetable**.

---

## 11. Assign — putting teachers to classes

The timetable so far allocates slots to *departments*. This page is where a
department writes in *which teacher* takes each class.

1. **Choose your department** at the top. You then see only your department's
   classes.
2. For each class, **type the teacher's initials** (the same initials from the
   Teachers sheet). A drop-down suggests your department's initials as you type.
3. The app checks your entries live and warns about:
   - initials it doesn't recognise,
   - a teacher put on their **off-day**,
   - a teacher **double-booked** at the same time,
   - a teacher given **more classes than their weekly maximum**,
   - a teacher scheduled for too many classes **in a row** (you set the limit).
4. A running table shows each teacher's class count against their CAS minimum,
   so you can see who still needs more classes.

Assignments are saved separately from the timetable, so you can keep adjusting
them without touching the grid.

---

## 12. Export — the finished timetable

When you're happy, come here to download the timetable in a form you can share,
print or edit further.

1. **Tick the views you want.** You can pick any mix of:
   - the **Master timetable** (the whole college on one table),
   - individual **cohorts** (one timetable per semester + major),
   - individual **departments**,
   - individual **rooms**.
   Everything is ticked by default; use the *Select all / Clear all* buttons per
   group.
2. Choose **days across** or **days down**, and whether to **include teacher
   initials** (from the Assign page) in the cells.
3. Click one of the three download buttons:
   - **Excel spreadsheet (.xlsx)** — fully editable, one sheet per view. Best if
     you want to tweak it further or paste it elsewhere.
   - **PDF** — one neat landscape page per view. Best for printing and emailing.
   - **Word document (.docx)** — one landscape page per view. Best if you want
     to add college letterhead or notes.

Any classes that could not be placed are listed under the master timetable, so
nothing is ever silently dropped.

---

## 13. Everyday habits and troubleshooting

- **Download a backup** from the Import page now and then — it's your undo of
  last resort, and the only way to move your work to another computer or recover
  it if the browser is cleared.
- **Use the same browser.** Your data lives in the browser you entered it on;
  open the app there to find your work.
- **Combinations change every year** — update that sheet each session rather
  than assuming last year's still holds.
- **"No paper found for…" (amber):** a subject in Combinations has no matching
  row in Papers. Add the paper, making sure the Subject, Course Type and
  Semester all match.
- **A class won't move in the Editor:** read the refusal message — it names the
  exact rule in the way. Often another class or that room is already there.
- **The timetable looks empty on Export:** you haven't generated a draft yet, or
  you're viewing a cohort/room that has no classes. Generate first.

---

*Timetable Studio — created by Ritwik Balo. This manual and the app use a
neutral imaginary "sample college" for all examples.*
