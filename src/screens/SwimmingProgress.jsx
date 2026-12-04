import { SWIM_STROKES, swimPace, swimSummary, swimLabel } from "../lib/swimming.js";

import { workoutDateLabel } from "../lib/date.js";
import { card, rowButton } from "./workoutStyles.js";

export default function SwimmingProgress({ sessions, latestSwim, onOpen, children }) {
  if (!sessions.length) return <>
    <div style={card}>אין אימוני שחייה בתקופה הזאת.
      {latestSwim && <button data-workout-focus={`cardio-${latestSwim.id}`} style={{ ...rowButton, marginTop: 10 }} onClick={(event) => onOpen(latestSwim.id, event.currentTarget)}>
        <span>לשחייה האחרונה · <time dateTime={latestSwim.performed_on}>{workoutDateLabel(latestSwim.performed_on)}</time></span>
      </button>}
    </div>
    {children}
  </>;
  const totals = swimSummary(sessions);
  return <div style={{ display: "flex", flexDirection: "column", gap: 12 }}>
    <div style={card}>
      <strong>שחייה בתקופה שנבחרה</strong>
      <div style={{ display: "grid", gridTemplateColumns: "repeat(3,minmax(0,1fr))", gap: 8, marginTop: 14 }}>
        {[[totals.count, "אימונים"], [totals.distance_m.toLocaleString("he-IL"), "מטר מתועדים"], [Math.round(totals.duration_seconds / 60), "דקות כולל מנוחות"]].map(([value, label]) => <div key={label}><div style={{ color: "#39e6b2", fontSize: 23, fontWeight: 900 }}>{value}</div><div style={{ color: "#8a9994", fontSize: 12 }}>{label}</div></div>)}
      </div>
      <p style={{ color: "#8a9994", fontSize: 13, marginBottom: 0 }}>מרחק תועד ב־{totals.withDistance} מתוך {totals.count} אימונים. הקצב כולל מנוחות.</p>
    </div>
    {children}
    {sessions.map((session) => <button key={session.id} data-workout-focus={`cardio-${session.id}`} onClick={(event) => onOpen(session.id, event.currentTarget)} style={rowButton}>
      <span>
      <div>{workoutDateLabel(session.performed_on)} · {swimLabel(session.swim)}</div>
      <div style={{ color: "#8a9994", fontSize: 13, marginTop: 5 }}>{SWIM_STROKES[session.swim?.stroke] || "ללא סגנון"}{swimPace(session.swim) ? ` · ${swimPace(session.swim)} ל־100 מ׳ כולל מנוחות` : ""}</div>
      </span><span aria-hidden="true" style={{ color: "#8ff0ce", fontSize: 22 }}>‹</span>
    </button>)}
  </div>;
}
