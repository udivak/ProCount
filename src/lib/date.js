// Local calendar date as YYYY-MM-DD — built from local Y/M/D, not UTC, so the
// "today" boundary follows the device timezone (design §4).
export function todayLocal(d = new Date()) {
  const y = d.getFullYear();
  const m = String(d.getMonth() + 1).padStart(2, "0");
  const day = String(d.getDate()).padStart(2, "0");
  return `${y}-${m}-${day}`;
}

// "יום רביעי, 18 ביוני"
export function headerDate(d = new Date()) {
  return new Intl.DateTimeFormat("he-IL", { weekday: "long", day: "numeric", month: "long" }).format(d);
}

export function workoutDateLabel(date) {
  return new Intl.DateTimeFormat("he-IL", {
    weekday: "short", day: "numeric", month: "short",
    ...(date.startsWith(String(new Date().getFullYear())) ? {} : { year: "numeric" }),
  }).format(new Date(date + "T00:00:00"));
}

// Last n local dates (YYYY-MM-DD), oldest first, ending today.
export function lastNDates(n, from = new Date()) {
  const out = [];
  for (let i = n - 1; i >= 0; i--) {
    const d = new Date(from);
    d.setDate(from.getDate() - i);
    out.push(todayLocal(d));
  }
  return out;
}

// Last n calendar weeks, each an array of 7 dates (YYYY-MM-DD, oldest first),
// weeks ordered oldest→newest, the last week ending today.
export function lastNWeeks(n, from = new Date()) {
  const days = lastNDates(n * 7, from);
  const weeks = [];
  for (let i = 0; i < n; i++) weeks.push(days.slice(i * 7, i * 7 + 7));
  return weeks;
}

// Short range label for a week bucket: "1.7–7.7" (or "1–7.7" when same month).
export function weekRangeLabel(dates) {
  if (!dates || !dates.length) return "";
  const a = new Date(dates[0] + "T00:00:00");
  const b = new Date(dates[dates.length - 1] + "T00:00:00");
  const am = a.getMonth(), bm = b.getMonth();
  const start = am === bm ? `${a.getDate()}` : `${a.getDate()}.${am + 1}`;
  return `${start}–${b.getDate()}.${bm + 1}`;
}

// Hebrew single-letter weekday for a YYYY-MM-DD; "היום" when it's today.
export function weekdayLabel(dateStr, todayStr = todayLocal()) {
  if (dateStr === todayStr) return "היום";
  const letters = ["א׳", "ב׳", "ג׳", "ד׳", "ה׳", "ו׳", "ש׳"]; // Sun..Sat
  return letters[new Date(dateStr + "T00:00:00").getDay()];
}

// Move a YYYY-MM-DD by ±delta days (handles month/year rollover via Date math).
export function shiftDate(dateStr, delta) {
  const d = new Date(dateStr + "T00:00:00");
  d.setDate(d.getDate() + delta);
  return todayLocal(d);
}

// Header-style label for a selected day: "היום" / "אתמול" / "יום רביעי, 18 ביוני".
export function dayLabel(dateStr, todayStr = todayLocal()) {
  if (dateStr === todayStr) return "היום";
  if (dateStr === shiftDate(todayStr, -1)) return "אתמול";
  return headerDate(new Date(dateStr + "T00:00:00"));
}

// Time-of-day Hebrew greeting. Hours: 5–11 morning, 12–16 noon, 17–20 evening, else night.
export function greeting(name, d = new Date()) {
  const h = d.getHours();
  const part = h >= 5 && h < 12 ? "בוקר טוב"
    : h >= 12 && h < 17 ? "צהריים טוב"
    : h >= 17 && h < 21 ? "ערב טוב"
    : "לילה טוב";
  return name ? `${part}, ${name}` : part;
}

// Sunday-start local weeks, oldest first, with the current week ending today.
export function trendWeeks(today, count) {
  const weekday = new Date(today + "T12:00:00").getDay();
  return Array.from({ length: count }, (_, index) => {
    const isCurrent = index === count - 1;
    const start = shiftDate(today, -weekday - 7 * (count - 1 - index));
    const dates = Array.from({ length: isCurrent ? weekday + 1 : 7 }, (_, day) => shiftDate(start, day));
    return { start, end: dates.at(-1), dates, isCurrent };
  });
}
