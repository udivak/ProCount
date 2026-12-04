import { shiftDate, todayLocal } from "./date.js";

export const WALK_ENVIRONMENTS = { outdoor: "בחוץ", treadmill: "על הליכון" };

export function validateWalk(draft, today = todayLocal()) {
  const errors = {};
  const distance = draft.distance.trim().replace(",", ".");
  const minutes = draft.minutes.trim().replace(",", ".");
  if (!Object.hasOwn(WALK_ENVIRONMENTS, draft.environment)) errors.environment = "בחר איפה הלכת.";
  if (!/^\d{4}-\d{2}-\d{2}$/.test(draft.date) || shiftDate(draft.date, 0) !== draft.date || draft.date > today) {
    errors.date = "בחר תאריך תקין עד היום.";
  }
  if (!/^\d*(?:\.\d{1,3})?$/.test(distance) || !(Number(distance) >= 0.001 && Number(distance) <= 100)) {
    errors.distance = "הזן 0.001 עד 100 ק״מ, עד שלוש ספרות אחרי הנקודה.";
  }
  if (!/^\d*(?:\.\d{1,2})?$/.test(minutes) || !(Number(minutes) >= 0.01 && Number(minutes) <= 1440)) {
    errors.minutes = "הזן 0.01 עד 1,440 דקות, עד שתי ספרות אחרי הנקודה.";
  }
  return { errors, walk: Object.keys(errors).length ? null : {
    environment: draft.environment,
    distance_m: Math.round(Number(distance) * 1000),
    duration_seconds: Number((Number(minutes) * 60).toFixed(1)),
  } };
}

export function walkTitle(walk) {
  const environment = WALK_ENVIRONMENTS[walk?.environment];
  return environment ? `הליכה ${environment}` : "הליכה";
}

export function walkMetrics(walk) {
  const minutes = Number((walk.duration_seconds / 60).toFixed(2));
  return `${walk.distance_m / 1000} ק״מ · ${minutes} דקות`;
}

export function walkPace(walk) {
  const distance = Number(walk?.distance_m);
  const duration = Number(walk?.duration_seconds);
  if (!Number.isFinite(distance) || !Number.isFinite(duration) || distance <= 0 || duration <= 0) return null;
  const perKm = Math.round(duration * 1000 / distance);
  return `${Math.floor(perKm / 60)}:${String(perKm % 60).padStart(2, "0")}`;
}

export function walkSummary(sessions) {
  return sessions.reduce((totals, { walk }) => {
    const distance = Number(walk?.distance_m) || 0;
    const duration = Number(walk?.duration_seconds) || 0;
    totals.distance_m += distance;
    totals.duration_seconds += duration;
    if (distance > 0 && duration > 0) {
      totals.pace.distance_m += distance;
      totals.pace.duration_seconds += duration;
    }
    return totals;
  }, { distance_m: 0, duration_seconds: 0, pace: { distance_m: 0, duration_seconds: 0 } });
}

export function confirmsWalkSave(result, attempt) {
  const { session, walk } = result || {};
  return session?.id === attempt.sessionId && session.kind === "walking" && session.status === "completed" &&
    session.performed_on === attempt.date && walk?.session_id === attempt.sessionId &&
    walk.environment === attempt.walk.environment && walk.distance_m === attempt.walk.distance_m &&
    walk.duration_seconds === attempt.walk.duration_seconds;
}
