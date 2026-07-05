// The only keys the generic data API will read or write.
// Everything the app stores lives under one of these names in the
// `settings` table (key text, value jsonb).

export const ALLOWED_KEYS = [
  "time_grid",
  "general",
  "dataset:combinations",
  "dataset:papers",
  "dataset:teachers",
  "dataset:enrolment",
  "dataset:rooms",
  "timetable:draft",
  "timetable:versions",
  "timetable:assignments",
  "test_note",
] as const;

export function isAllowedKey(key: string): boolean {
  return (ALLOWED_KEYS as readonly string[]).includes(key);
}
