import { useRef, useState } from "react";
import { todayLocal, workoutDateLabel } from "../lib/date.js";
import { validateWalk, WALK_ENVIRONMENTS, walkPace, walkTitle } from "../lib/walking.js";

const card = { border: "1px solid #27302c", borderRadius: 18, background: "#111512", padding: 16 };
const input = { width: "100%", minWidth: 0, minHeight: 44, border: "1px solid #354039", borderRadius: 11, background: "#171b18", color: "#f4f7f6", font: "700 16px Heebo, sans-serif", padding: "8px 11px" };
const button = { minHeight: 44, border: "1px solid #39e6b2", borderRadius: 12, background: "#39e6b2", color: "#03120d", font: "800 14px Heebo, sans-serif", padding: "8px 13px", cursor: "pointer" };
const quiet = { ...button, background: "#17231e", color: "#8ff0ce", borderColor: "#315747" };
const muted = { color: "#a0ada7", fontSize: 14 };
const errorStyle = { color: "#fb8b91", fontSize: 14 };

export function WalkingDetails({ detail, onBack, backLabel }) {
  const { session, walk } = detail;
  const pace = walkPace(walk);
  return <section aria-label="פרטי הליכה">
    <button data-workout-back style={quiet} onClick={onBack}>{backLabel}</button>
    <div style={{ ...card, marginTop: 14 }}>
      <h2 style={{ margin: "0 0 6px" }}>{walkTitle(walk)}</h2>
      <div style={muted}>{workoutDateLabel(session.performed_on)}</div>
      {walk && <dl style={{ display: "grid", gridTemplateColumns: "repeat(2, minmax(0, 1fr))", gap: 12, marginBottom: 0 }}>
        <div><dt style={muted}>מרחק</dt><dd style={{ margin: 0, fontSize: 21, fontWeight: 800 }}>{Number(walk.distance_m) / 1000} ק״מ</dd></div>
        <div><dt style={muted}>משך</dt><dd style={{ margin: 0, fontSize: 21, fontWeight: 800 }}>{Number((walk.duration_seconds / 60).toFixed(2))} דקות</dd></div>
        {pace && <div style={{ gridColumn: "1 / -1", borderTop: "1px solid #27302c", paddingTop: 10 }}>
          <dt style={muted}>קצב ממוצע</dt><dd style={{ margin: 0, fontWeight: 800 }}><bdi dir="ltr">{pace}</bdi> דקות לק״מ</dd>
        </div>}
      </dl>}
    </div>
  </section>;
}

export default function WalkingSession({ userId, initialDate = todayLocal(), onSave, onSaved, onBack }) {
  const key = `walk-pending:${userId}`;
  const [initial] = useState(() => {
    try { return JSON.parse(localStorage.getItem(key) || "null"); }
    catch { return null; }
  });
  const [draft, setDraft] = useState(initial?.draft || { date: initialDate, environment: "", distance: "", minutes: "" });
  const [pending, setPending] = useState(initial?.attempt || null);
  const [busy, setBusy] = useState(false);
  const [errors, setErrors] = useState({});
  const [error, setError] = useState("");
  const [sameDay, setSameDay] = useState(false);
  const lock = useRef(false);

  const persist = (attempt) => {
    setPending(attempt);
    try {
      if (attempt) localStorage.setItem(key, JSON.stringify({ draft, attempt }));
      else localStorage.removeItem(key);
    } catch { /* The open form still retains the retry identity. */ }
  };
  const change = (field, value) => {
    setDraft((old) => ({ ...old, [field]: value }));
    setErrors((old) => ({ ...old, [field]: undefined }));
    setError("");
    setSameDay(false);
  };
  const submit = async (event) => {
    event.preventDefault();
    if (lock.current) return;
    const parsed = validateWalk(draft);
    if (!pending && !parsed.walk) { setErrors(parsed.errors); return; }
    const attempt = pending || {
      sessionId: crypto.randomUUID(), date: draft.date, walk: parsed.walk,
      timezone: Intl.DateTimeFormat().resolvedOptions().timeZone,
      allowSameDay: sameDay,
    };
    lock.current = true;
    setBusy(true);
    setError("");
    persist(attempt);
    try {
      const result = await onSave(attempt);
      if (!result.error) {
        persist(null);
        onSaved();
      } else if (result.error.message === "possible_duplicate_workout") {
        persist(null);
        setSameDay(true);
        setError("כבר תועדה הליכה בתאריך הזה. אם זו הליכה נפרדת, אפשר לשמור אותה בנוסף.");
      } else if (["invalid_walk", "walk_request_conflict", "first_party_only"].includes(result.error.message)) {
        persist(null);
        setError("השמירה נכשלה. הפרטים נשארו בטופס.");
      } else {
        setError("עדיין אין אישור שמירה. אפשר לנסות שוב עם אותם פרטים.");
      }
    } catch {
      setError("עדיין אין אישור שמירה. אפשר לנסות שוב עם אותם פרטים.");
    } finally {
      lock.current = false;
      setBusy(false);
    }
  };

  const fieldError = (field) => errors[field] && <div id={`walk-${field}-error`} role="alert" style={errorStyle}>{errors[field]}</div>;
  const errorProps = (field) => errors[field] ? { "aria-invalid": true, "aria-describedby": `walk-${field}-error` } : {};

  return <section aria-label="רישום הליכה">
    <button data-workout-back style={quiet} disabled={busy} onClick={onBack}>חזרה</button>
    <h2 style={{ margin: "14px 0 8px" }}>הליכה</h2>
    <form onSubmit={submit} noValidate style={{ display: "grid", gap: 12 }}>
      <fieldset disabled={busy || !!pending} style={{ ...card, display: "grid", gap: 12, margin: 0, minWidth: 0 }}>
        <div role="group" aria-label="איפה הלכת?" {...errorProps("environment")}>
          <div style={muted}>איפה הלכת?</div>
          <div style={{ display: "flex", gap: 8, marginTop: 4 }}>
            {Object.entries(WALK_ENVIRONMENTS).map(([value, label]) =>
              <button key={value} type="button" aria-pressed={draft.environment === value}
                style={{ ...(draft.environment === value ? button : quiet), flex: 1 }}
                onClick={() => change("environment", value)}>{label}</button>)}
          </div>
          {fieldError("environment")}
        </div>
        <div>
          <label style={muted}>תאריך האימון
            <input type="date" style={input} max={todayLocal()} required value={draft.date}
              onChange={(event) => change("date", event.target.value)} {...errorProps("date")} />
          </label>
          {fieldError("date")}
        </div>
        <div>
          <label style={muted}>מרחק בק״מ
            <input dir="ltr" type="text" inputMode="decimal" style={input} required value={draft.distance}
              onChange={(event) => change("distance", event.target.value)} {...errorProps("distance")} />
          </label>
          {fieldError("distance")}
        </div>
        <div>
          <label style={muted}>משך בדקות
            <input dir="ltr" type="text" inputMode="decimal" style={input} required value={draft.minutes}
              onChange={(event) => change("minutes", event.target.value)} {...errorProps("minutes")} />
          </label>
          {fieldError("minutes")}
        </div>
      </fieldset>
      {pending && <div style={muted}>יש שמירה קודמת שממתינה לאימות. אפשר לנסות שוב עם הפרטים המוצגים.</div>}
      {error && <div role="alert" style={errorStyle}>{error}</div>}
      <button type="submit" style={button} disabled={busy}>
        {busy ? "שומר…" : pending ? "נסה שוב לשמור" : sameDay ? "שמור הליכה נוספת" : "שמור הליכה"}
      </button>
    </form>
  </section>;
}
