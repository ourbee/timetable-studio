/*
 * Copyright © 2026 Ritwik Balo. All rights reserved.
 * https://github.com/ourbee
 */

// Who can teach what, and when. The solver, the feasibility check and the
// Teachers page all ask here, so they always agree.

import { DEFAULT_IN_ROW, Datasets, GeneralSettings, RoomRow, TeacherRow, normName } from "./types";
import { covers, parseTimes } from "./times";

const has = (list: string[] | undefined, name: string) =>
  (list ?? []).some((x) => normName(x) === normName(name));

/** Teaches in other departments too, and has not said which: any of them. */
export const teachesAnywhere = (t: TeacherRow): boolean =>
  !!t.multiDept && (t.otherDepartments ?? []).length === 0;

/** The teacher's own department, or one named for a teacher who takes several. */
export const namedFor = (t: TeacherRow, department: string): boolean =>
  normName(t.department) === normName(department) || (!!t.multiDept && has(t.otherDepartments, department));

export const teachesDepartment = (t: TeacherRow, department: string): boolean =>
  namedFor(t, department) || teachesAnywhere(t);

/** A teacher with a list of papers takes only those; a subject name counts for all its papers. */
export const teachesPaper = (t: TeacherRow, paper: string, subject: string): boolean =>
  (t.papers ?? []).length === 0 || has(t.papers, paper) || has(t.papers, subject);

/** Most successive classes: the teacher's own limit, else the college's. */
export const maxInRow = (t: TeacherRow, general: GeneralSettings): number =>
  general.deptsAllot ? Infinity : t.maxInRow || general.maxInRow || DEFAULT_IN_ROW;

/**
 * The data as the timetable should treat it. When departments allot their own
 * teachers, who takes which paper and how a teacher's day looks are theirs to
 * settle. What is left is how many teachers there are at any one time, and the
 * classes a week they need and can take.
 */
export const planningData = (data: Datasets, general: GeneralSettings): Datasets =>
  general.deptsAllot
    ? { ...data, teachers: data.teachers.map((t) => ({ ...t, papers: [], maxPerDay: 0, maxInRow: 0 })) }
    : data;

/** Off-day, or a time marked as unavailable. */
export function isAway(t: TeacherRow): (day: string, period: number) => boolean {
  const { times } = parseTimes(t.unavailable);
  return (day, period) => normName(t.offDay) === normName(day) || covers(times, day, period);
}

/** May this department use the room at all? */
export const roomOpenTo = (room: RoomRow, department: string): boolean =>
  !room.homeOnly || (room.homeDepartments ?? []).length === 0 || has(room.homeDepartments, department);

export const isHomeRoom = (room: RoomRow, department: string): boolean =>
  has(room.homeDepartments, department);
