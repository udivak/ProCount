import { weekRangeLabel } from "../lib/date.js";
import { action, card, heading, muted, rounded, shortDate, stack } from "./trendStyles.js";

const activities = [
  ["strength", "כוח", "var(--pc-protein)"],
  ["walking", "הליכה", "var(--pc-calories)"],
  ["swimming", "שחייה", "var(--pc-water)"],
];
const range = (week) => weekRangeLabel([week.start, week.end]);
const countLabel = count => count === 1 ? "אימון אחד" : `${rounded(count)} אימונים`;

function ActivityCard({ weeks, selected, onWeek }) {
  const scale = Math.max(1, ...weeks.map(week => week.total));
  const untilToday = selected.isCurrent && new Date(selected.end + "T12:00:00").getDay() !== 6;
  return <section style={card}>
    <h2 style={heading}>כמה התאמנתי?</h2>
    <div aria-live="polite">
      <p style={{ margin: "6px 0 2px", fontWeight: 800 }}>
        {selected.total === 0 ? "לא תועדו אימונים" : countLabel(selected.total)}{" "}
        {selected.isCurrent ? <>השבוע{untilToday && " · עד היום"}</> : <bdi>{range(selected)}</bdi>}
      </p>
      <div style={{ ...muted, display: "flex", gap: 8, flexWrap: "wrap" }}>
        {activities.map(([kind, name, color]) => <span key={kind}>
          <span aria-hidden="true" style={{ display: "inline-block", borderRadius: 2, width: 8, height: 8, background: color, marginInlineEnd: 4 }} />
          {rounded(selected.counts[kind])} {name}
        </span>)}
      </div>
    </div>
    <div role="group" aria-label="שבועות אימון" style={{ display: "grid", gridTemplateColumns: "repeat(4,minmax(0,1fr))", gap: 4, marginTop: 12 }}>
      {weeks.map(week => <button key={week.start} type="button" aria-pressed={week.start === selected.start}
        aria-label={`${range(week)}, ${countLabel(week.total)}, ${activities.map(([kind, name]) => `${week.counts[kind]} ${name}`).join(", ")}`}
        onClick={() => onWeek(week.start)}
        style={{ ...action, ...muted, color: "var(--pc-text)", padding: "0 1px 4px", overflowWrap: "anywhere",
          display: "grid", gridTemplateRows: "1fr auto", alignContent: "end", borderBottom: `2px solid ${week.start === selected.start ? "var(--pc-protein)" : "transparent"}` }}>
        <span aria-hidden="true" style={{ display: "flex", alignSelf: "end", flexDirection: "column", alignItems: "center", justifyContent: "end", minHeight: 112 }}>
          <bdi>{rounded(week.total)}</bdi>
          <span style={{ width: "50%", maxWidth: 30, display: "flex", flexDirection: "column-reverse", overflow: "hidden", borderRadius: "5px 5px 0 0" }}>
            {activities.map(([kind, , color]) => <span key={kind} style={{ height: week.counts[kind] / scale * 112, background: color }} />)}
          </span>
        </span>
        <bdi aria-hidden="true" style={muted}>{range(week)}</bdi>
      </button>)}
    </div>
  </section>;
}

export default function TrainingTrends({ status, data, retry, selectedWeek, onWeek }) {
  if (status === "error") return <div role="alert" style={card}>
    טעינת מגמות האימונים נכשלה <button style={action} type="button" onClick={retry}>נסה שוב</button>
  </div>;
  if (!data) return <div role="status" style={card}>טוען מגמות אימונים…</div>;
  const { weeks } = data;
  const selected = weeks.find(week => week.start === selectedWeek) || weeks.at(-1);
  return <div style={stack}>
    <p style={{ ...muted, margin: 0 }}>4 שבועות · <bdi>{shortDate(weeks[0].start)}–{shortDate(weeks.at(-1).end)}</bdi></p>
    {status === "refreshing" && <span role="status" style={muted}>מעדכן…</span>}
    <ActivityCard weeks={weeks} selected={selected} onWeek={onWeek} />
  </div>;
}
