const TIME = /^([01]\d|2[0-3]):[0-5]\d$/;
const DAY = /^\d{4}-\d{2}-\d{2}$/;

export function zonedWallTimeToUtc(date: string, time: string, timeZone = "Europe/London"): Date {
  if (!DAY.test(date) || !TIME.test(time)) throw new Error("Invalid date or time");
  const [year, month, day] = date.split("-").map(Number);
  const [hour, minute] = time.split(":").map(Number);
  const utcGuess = Date.UTC(year, month - 1, day, hour, minute, 0);
  const parts = wallParts(new Date(utcGuess), timeZone);
  const asUtc = Date.UTC(parts.year, parts.month - 1, parts.day, parts.hour, parts.minute, parts.second);
  return new Date(utcGuess - (asUtc - utcGuess));
}

export function shiftInterval(
  date: string,
  start: string,
  end: string,
  now = new Date(),
  timeZone = "Europe/London",
): { ok: true; startsAt: Date; endsAt: Date } | { ok: false; error: string } {
  if (!DAY.test(date) || !TIME.test(start) || !TIME.test(end)) {
    return { ok: false, error: "Choose a valid date and times" };
  }
  if (start === end) return { ok: false, error: "The start and end times are the same" };
  const startsAt = zonedWallTimeToUtc(date, start, timeZone);
  const endDate = end <= start ? addDays(date, 1) : date;
  const endsAt = zonedWallTimeToUtc(endDate, end, timeZone);
  if (!(endsAt > startsAt)) return { ok: false, error: "The shift must end after it starts" };
  if (endsAt.getTime() - startsAt.getTime() > 16 * 60 * 60 * 1000) return { ok: false, error: "A shift can be at most 16 hours" };
  if (startsAt.getTime() <= now.getTime()) return { ok: false, error: "Choose a shift that starts in the future" };
  return { ok: true, startsAt, endsAt };
}

export function addDays(date: string, days: number): string {
  const [year, month, day] = date.split("-").map(Number);
  const next = new Date(Date.UTC(year, month - 1, day + days));
  return next.toISOString().slice(0, 10);
}

export function zonedToday(timeZone = "Europe/London", now = new Date()): string {
  return new Intl.DateTimeFormat("en-CA", {
    timeZone,
    year: "numeric",
    month: "2-digit",
    day: "2-digit",
  }).format(now);
}

export function londonToday(now = new Date()): string {
  return zonedToday("Europe/London", now);
}

export function mondayOf(date: string): string {
  const [year, month, day] = date.split("-").map(Number);
  const utc = new Date(Date.UTC(year, month - 1, day));
  const weekday = utc.getUTCDay();
  const delta = weekday === 0 ? -6 : 1 - weekday;
  utc.setUTCDate(utc.getUTCDate() + delta);
  return utc.toISOString().slice(0, 10);
}

export function wallDateTime(value: string | Date, timeZone = "Europe/London"): { date: string; time: string } {
  const instant = typeof value === "string" ? new Date(value) : value;
  const parts = new Intl.DateTimeFormat("en-GB", {
    timeZone,
    hourCycle: "h23",
    year: "numeric",
    month: "2-digit",
    day: "2-digit",
    hour: "2-digit",
    minute: "2-digit",
  }).formatToParts(instant);
  const read = (type: string) => parts.find((part) => part.type === type)?.value ?? "";
  const hour = read("hour") === "24" ? "00" : read("hour");
  return { date: `${read("year")}-${read("month")}-${read("day")}`, time: `${hour}:${read("minute")}` };
}

function wallParts(instant: Date, timeZone: string) {
  const parts = new Intl.DateTimeFormat("en-US", {
    timeZone,
    hourCycle: "h23",
    year: "numeric",
    month: "2-digit",
    day: "2-digit",
    hour: "2-digit",
    minute: "2-digit",
    second: "2-digit",
  }).formatToParts(instant);
  const value = (type: string) => Number(parts.find((part) => part.type === type)?.value);
  return { year: value("year"), month: value("month"), day: value("day"), hour: value("hour"), minute: value("minute"), second: value("second") };
}
