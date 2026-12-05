import { shiftDate, trendWeeks } from "./date.js";

export function workoutTrendWindow(today) {
  const weeks = trendWeeks(today, 4);
  return { weeks, since: shiftDate(weeks[0].start, -28) };
}

export function trainingTrend(sessions, sets, today) {
  const { weeks: calendar, since } = workoutTrendWindow(today);
  const completed = new Map(sessions.filter(session =>
    session.status === "completed" && session.performed_on >= since && session.performed_on <= today
  ).map(session => [session.id, session]));

  const weeks = calendar.map(({ start, end, isCurrent }) => {
    const counts = { strength: 0, walking: 0, swimming: 0 };
    for (const session of completed.values()) {
      if (session.performed_on >= start && session.performed_on <= end && Object.hasOwn(counts, session.kind)) {
        counts[session.kind]++;
      }
    }
    return { start, end, isCurrent, counts, total: counts.strength + counts.walking + counts.swimming };
  });
  return { weeks };
}
