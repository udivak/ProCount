import { useState } from "react";
import { workoutDateLabel } from "../lib/date.js";
import { finishCounts, workoutLoadLabel } from "../lib/workout.js";
import { swimLabel, swimPace, SWIM_STROKES } from "../lib/swimming.js";
import { walkTitle, walkMetrics } from "../lib/walking.js";
import { card, controls, muted, quiet, rowButton, setCell, stack } from "./workoutStyles.js";

const setCountLabel = (count) => count === 1 ? "סט אחד" : `${count} סטים`;

export function WorkoutHistoryCard({ session, onOpen }) {
  const { kind, walk, swim, setCounts, performed_on: date } = session;
  const title = kind === "walking" ? walkTitle(walk) : session.template_name;
  const status = session.status === "cancelled" ? "מבוטל" : session.partial ? "חלקי" : "";
  let summary = "";
  if (kind === "strength" && setCounts) summary = setCountLabel(Number(setCounts.work_sets) + Number(setCounts.warmup_sets));
  if (kind === "walking" && walk) summary = walkMetrics(walk);
  if (kind === "swimming" && swim) summary = swimLabel(swim);

  return <button style={rowButton} onClick={(event) => onOpen(session.id, event.currentTarget)}>
    <span>
      <time dateTime={date} style={{ ...muted, display: "block", fontWeight: 500 }}>{workoutDateLabel(date)}{status && ` · ${status}`}</time>
      <strong style={{ display: "block", fontSize: 17, marginBlock: 2 }}>{title}</strong>
      {summary && <span style={{ color: "#d6e4dc", fontSize: 15 }}>{summary}</span>}
    </span>
    <span aria-hidden="true" style={{ color: "#8ff0ce", fontSize: 22 }}>‹</span>
  </button>;
}

export function StrengthDetails({ detail, initialExerciseId, onBack, backLabel, onEdit }) {
  const { session, exercises, sets } = detail;
  const [expanded, setExpanded] = useState(initialExerciseId || null);
  const counts = finishCounts(exercises, sets);
  const warmups = sets.filter((set) => set.kind === "warmup").length;

  return <section aria-label="פרטי אימון כוח" style={stack}>
    <div style={{ ...controls, justifyContent: "space-between" }}>
      <button data-workout-back style={quiet} onClick={onBack}>{backLabel}</button>
      {session.status === "completed" && <button style={quiet} onClick={() => onEdit(expanded)}>עריכת אימון</button>}
    </div>
    <div style={card}>
      <time dateTime={session.performed_on} style={muted}>{workoutDateLabel(session.performed_on)}</time>
      <h2 style={{ margin: "5px 0", fontSize: 23 }}>{session.template_name}</h2>
      <div>{exercises.length === 1 ? "תרגיל אחד" : `${exercises.length} תרגילים`} · {setCountLabel(sets.length)}
        {session.status === "cancelled" ? " · מבוטל" : session.partial ? " · חלקי" : ""}
      </div>
      <div style={{ ...muted, marginTop: 4 }}>{counts.saved} מתוך {counts.total} סטי יעד{warmups > 0 && ` · ${warmups} לחימום`}</div>
      {session.notes && <p style={{ ...muted, marginBottom: 0 }}>{session.notes}</p>}
    </div>
    {exercises.map((exercise) => {
      const recorded = sets.filter((set) => set.session_exercise_id === exercise.id);
      const open = expanded === exercise.id;
      const panelId = `workout-history-exercise-${exercise.id}`;
      return <div key={exercise.id} style={{ ...card, padding: 0 }}>
        <button aria-expanded={open} aria-controls={panelId} style={{ ...rowButton, border: 0, borderRadius: 18, minHeight: 58, padding: "10px 16px" }}
          onClick={() => setExpanded(open ? null : exercise.id)}>
          <span>{exercise.exercise_name}<span style={{ ...muted, display: "block" }}>{setCountLabel(recorded.length)}{exercise.status === "skipped" && " · דולג"}</span></span>
          <span aria-hidden="true" style={{ color: "#8ff0ce" }}>{open ? "▾" : "◂"}</span>
        </button>
        <div id={panelId} hidden={!open} style={{ padding: "0 16px 12px" }}>
          {recorded.length ? <>
            <table aria-label={`סטים שבוצעו בתרגיל ${exercise.exercise_name}`} style={{ width: "100%", borderCollapse: "collapse", fontSize: 14 }}>
              <thead><tr>
                <th scope="col" style={{ ...setCell, ...muted }}>סט</th>
                <th scope="col" style={{ ...setCell, ...muted }}>ק״ג{exercise.load_mode === "assisted" && " סיוע"}{exercise.weight_basis === "per_hand" && " ליד"}</th>
                <th scope="col" style={{ ...setCell, ...muted }}>חזרות{exercise.reps_basis === "per_side" && " לצד"}</th>
              </tr></thead>
              <tbody>{recorded.map((set) => <tr key={set.id}>
                <th scope="row" style={setCell}>{set.position + 1}{set.kind === "warmup" && <small style={{ ...muted, display: "block" }}>חימום</small>}</th>
                <td style={setCell}><bdi>{workoutLoadLabel(set.load_kg, exercise.load_mode)}</bdi></td>
                <td style={setCell}>{set.reps}</td>
              </tr>)}</tbody>
            </table>
            {recorded.filter((set) => set.note).map((set) => <p key={set.id} style={muted}>סט {set.position + 1} · {set.note}</p>)}
          </> : <div style={muted}>אין סטים מתועדים לתרגיל.</div>}
          {exercise.notes && <p style={{ ...muted, marginBottom: 0 }}>{exercise.notes}</p>}
        </div>
      </div>;
    })}
  </section>;
}

export function SwimmingDetails({ detail, onBack, backLabel, onEdit }) {
  const { session, swim } = detail;
  const pace = swimPace(swim);
  return <section aria-label="פרטי שחייה" style={stack}>
    <div style={{ ...controls, justifyContent: "space-between" }}>
      <button data-workout-back style={quiet} onClick={onBack}>{backLabel}</button>
      <button style={quiet} onClick={onEdit}>{session.status === "cancelled" ? "אפשרויות שחזור" : "עריכת שחייה"}</button>
    </div>
    <div style={card}>
      <time dateTime={session.performed_on} style={muted}>{workoutDateLabel(session.performed_on)}</time>
      <h2 style={{ margin: "5px 0" }}>שחייה בבריכה</h2>
      {session.status === "cancelled" && <div style={muted}>אימון מבוטל</div>}
      {swim && <strong>{swimLabel(swim)}</strong>}
      {pace && <div style={{ marginTop: 8 }}>קצב כולל מנוחות · <bdi dir="ltr">{pace}</bdi> ל־100 מ׳</div>}
      {swim?.stroke && <div style={muted}>{SWIM_STROKES[swim.stroke]}</div>}
      {session.notes && <p style={{ ...muted, marginBottom: 0 }}>{session.notes}</p>}
    </div>
  </section>;
}
