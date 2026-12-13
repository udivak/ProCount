import { headerDate, workoutDateLabel } from "../lib/date.js";
import { exerciseName, historyPerformance, workoutPerformance } from "../lib/workout-reading.js";
import { targetReps, workoutLoadLabel } from "../lib/workout.js";
import { swimLabel, swimPace, SWIM_STROKES } from "../lib/swimming.js";
import { walkTitle, walkMetrics } from "../lib/walking.js";
import { button, card, controls, muted, quiet, rowButton, setCell, stack } from "./workoutStyles.js";

const setCountLabel = (count) => count === 1 ? "סט אחד" : `${count} סטים`;
const exerciseCountLabel = (count) => count === 1 ? "תרגיל אחד" : `${count} תרגילים`;
const recordedLabel = (count) => `${setCountLabel(count)} ${count === 1 ? "נרשם" : "נרשמו"}`;
const performedLabel = (count) => `${exerciseCountLabel(count)} ${count === 1 ? "בוצע" : "בוצעו"}`;

export function WorkoutHistoryCard({ session, onOpen }) {
  const { kind, walk, swim, setCounts, performed_on: date } = session;
  const title = kind === "walking" ? walkTitle(walk) : session.template_name;
  const status = session.status === "cancelled" ? "מבוטל" : session.partial ? "חלקי" : "";
  let summary = "";
  if (kind === "strength" && setCounts) summary = `${performedLabel(setCounts.exercises)} · ${recordedLabel(setCounts.recorded)}`;
  if (kind === "walking" && walk) summary = walkMetrics(walk);
  if (kind === "swimming" && swim) summary = swimLabel(swim);

  return <button style={rowButton} data-workout-focus={`history-${session.id}`} onClick={(event) => onOpen(session.id, event.currentTarget)}>
    <span>
      <span style={{ ...controls, alignItems: "baseline", columnGap: 10, rowGap: 2, marginBottom: 5 }}>
        <time dateTime={date} style={{ color: "#8ff0ce", fontSize: 16, fontWeight: 800 }}>{workoutDateLabel(date)}</time>
        <strong style={{ fontSize: 16 }}>{title}</strong>
        {status && <span style={muted}>{status}</span>}
      </span>
      {summary && <span style={{ color: "#d6e4dc", fontSize: 15 }}>{summary}</span>}
    </span>
    <span aria-hidden="true" style={{ color: "#8ff0ce", fontSize: 22 }}>‹</span>
  </button>;
}

export function DetailActions({ backLabel, onBack, onEdit, editLabel = "עריכת אימון" }) {
  return <div style={{ ...controls, justifyContent: "space-between", alignItems: "start" }}>
    <button data-workout-back data-workout-focus="detail-back" style={button} onClick={onBack}>{backLabel}</button>
    {onEdit && <details>
      <summary data-workout-focus="detail-actions" style={{ ...quiet, paddingBlock: 11, fontWeight: 700 }}>פעולות</summary>
      <button style={{ ...quiet, marginTop: 6 }} onClick={onEdit}>{editLabel}</button>
    </details>}
  </div>;
}

export function DetailTitle({ session, title = session.template_name }) {
  return <>
    <h2 style={{ margin: 0, fontSize: 23 }}>
      <time dateTime={session.performed_on}>{session.status === "cancelled" ? "אימון מיום " : "האימון שביצעת ב"}{headerDate(new Date(`${session.performed_on}T00:00:00`))}{session.performed_on.slice(0, 4) !== String(new Date().getFullYear()) && ` ${session.performed_on.slice(0, 4)}`}</time>
    </h2>
    <div style={{ fontSize: 16, marginBlock: "5px 8px" }}>{title}</div>
  </>;
}

export function StrengthDetails({ detail, expanded, onExpand, onBack, backLabel, onEdit }) {
  const { session, exercises, sets } = detail;
  const counts = historyPerformance(exercises, sets);

  return <section aria-label="פרטי אימון כוח" style={stack}>
    <DetailActions onBack={onBack} backLabel={backLabel} onEdit={session.status === "completed" ? () => onEdit(expanded) : null} />
    <div style={card}>
      <DetailTitle session={session} />
      <div><strong>{recordedLabel(counts.recorded)}</strong> · {performedLabel(counts.performedExercises)}
        {session.status === "cancelled" ? " · מבוטל" : session.partial ? " · חלקי" : ""}
      </div>
      <div style={{ ...muted, marginTop: 4 }}>בוצעו {counts.plannedPerformed} מתוך {counts.planned} הסטים שתוכננו
        {counts.extra > 0 && ` · ${counts.extra === 1 ? "סט נוסף" : `${counts.extra} סטים נוספים`}`}
        {counts.warmups > 0 && ` · ${setCountLabel(counts.warmups)} לחימום`}
      </div>
      {session.notes && <p style={{ ...muted, marginBottom: 0 }}>{session.notes}</p>}
    </div>
    {exercises.map((exercise) => {
      const recorded = sets.filter((set) => set.session_exercise_id === exercise.id);
      const open = expanded === exercise.id;
      const panelId = `workout-history-exercise-${exercise.id}`;
      return <div key={exercise.id} style={{ ...card, padding: 0 }}>
        <button data-workout-focus={`exercise-${exercise.id}`} aria-expanded={open} aria-controls={panelId} style={{ ...rowButton, border: 0, borderRadius: 18, minHeight: 58, padding: "10px 16px" }}
          onClick={() => onExpand(open ? null : exercise.id)}>
          <span style={{ minWidth: 0, overflowWrap: "anywhere" }}>{exerciseName(exercise)}{exercise.status === "skipped" && <span style={muted}> · דולג</span>}
            <span style={{ ...controls, ...muted, rowGap: 2, marginTop: 4 }}>
              {recorded.length ? recorded.map((set, index) => <span key={set.id}>
                {index > 0 && <span aria-hidden="true">· </span>}{set.kind === "warmup" && "חימום: "}{workoutPerformance(set.reps, set.load_kg, exercise, index > 0)}
              </span>) : "אין סטים מתועדים"}
            </span>
          </span>
          <span aria-hidden="true" style={{ color: "#8ff0ce" }}>{open ? "▾" : "◂"}</span>
        </button>
        <div id={panelId} hidden={!open} style={{ padding: "0 16px 12px" }}>
          {recorded.length ? <>
            <table aria-label={`סטים שבוצעו בתרגיל ${exerciseName(exercise)}`} style={{ width: "100%", tableLayout: "fixed", borderCollapse: "collapse", fontSize: 14 }}>
              <thead><tr>
                <th scope="col" style={{ ...setCell, ...muted }}>סט</th>
                <th scope="col" style={{ ...setCell, ...muted }}>ק״ג{exercise.load_mode === "assisted" && " סיוע"}{exercise.weight_basis === "per_hand" && " ליד"}</th>
                <th scope="col" style={{ ...setCell, ...muted }}>חזרות{exercise.reps_basis === "per_side" && " לצד"}</th>
                <th scope="col" style={{ ...setCell, ...muted }}>יעד</th>
              </tr></thead>
              <tbody>{recorded.map((set) => <tr key={set.id}>
                <th scope="row" style={setCell}>{set.position + 1}{set.kind === "warmup" && <small style={{ ...muted, display: "block" }}>חימום</small>}</th>
                <td style={setCell}><bdi>{workoutLoadLabel(set.load_kg, exercise.load_mode)}</bdi></td>
                <td style={setCell}>{set.reps}</td>
                <td style={setCell}>{exercise.target_sets[set.position] && set.kind === "work"
                  ? workoutPerformance(targetReps(exercise.target_sets[set.position]), exercise.target_sets[set.position].load_kg, exercise) : "—"}</td>
              </tr>)}</tbody>
            </table>
            {recorded.filter((set) => set.note).map((set) => <p key={set.id} style={muted}>סט {set.position + 1} · {set.note}</p>)}
          </> : <div style={muted}>אין סטים מתועדים לתרגיל.</div>}
          {exercise.target_sets.some((_, index) => !recorded.some((set) => set.position === index && set.kind === "work")) &&
            <ul style={{ ...muted, paddingInlineStart: 22 }}>
              {exercise.target_sets.map((target, index) => !recorded.some((set) => set.position === index && set.kind === "work") &&
                <li key={index}>סט {index + 1} שתוכנן · {workoutPerformance(targetReps(target), target.load_kg, exercise)}</li>)}
            </ul>}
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
    <DetailActions onBack={onBack} backLabel={backLabel} onEdit={onEdit} editLabel={session.status === "cancelled" ? "אפשרויות שחזור" : "עריכת אימון"} />
    <div style={card}>
      <DetailTitle session={session} title="שחייה בבריכה" />
      {session.status === "cancelled" && <div style={muted}>אימון מבוטל</div>}
      {swim && <strong>{swimLabel(swim)}</strong>}
      {pace && <div style={{ marginTop: 8 }}>קצב כולל מנוחות · <bdi dir="ltr">{pace}</bdi> ל־100 מ׳</div>}
      {swim?.stroke && <div style={muted}>{SWIM_STROKES[swim.stroke]}</div>}
      {session.notes && <p style={{ ...muted, marginBottom: 0 }}>{session.notes}</p>}
    </div>
  </section>;
}
