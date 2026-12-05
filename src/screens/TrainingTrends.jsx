import { weekRangeLabel } from "../lib/date.js";
import { action, card, heading, muted, rounded, shortDate, stack } from "./trendStyles.js";

const activities = [
  ["strength", "כוח", "var(--pc-protein)"],
  ["walking", "הליכה", "var(--pc-calories)"],
  ["swimming", "שחייה", "var(--pc-water)"],
];
const range = (week) => weekRangeLabel([week.start, week.end]);
const countLabel = count => count === 1 ? "אימון אחד" : `${rounded(count)} אימונים`;

const insightEmptyText = {
  no_work: "עדיין אין סטי עבודה בתקופה הזאת",
  no_pair: "נדרש עוד ביצוע דומה כדי להשוות",
  no_gain: "בהשוואה לביצוע הקודם לא נמצא שיפור בחזרות או בעומס",
};
const disclosure = {
  ...action, color: "var(--pc-text)", textAlign: "start", width: "100%",
  padding: "8px 0", borderTop: "1px solid var(--pc-border)", overflowWrap: "anywhere",
  display: "flex", alignItems: "center", justifyContent: "space-between", gap: 8,
};
const precision = new Intl.NumberFormat("he-IL", { maximumSignificantDigits: 21 }).format;
const repetitions = (count, basis) => `${count === 1 ? "חזרה אחת" : `${rounded(count)} חזרות`}${basis === "per_side" ? " לכל צד" : ""}`;

function Load({ kg, mode, weight }) {
  const units = <><bdi>{precision(kg)}</bdi> ק״ג{weight === "per_hand" ? " לכל יד" : ""}</>;
  if (mode === "bodyweight") return kg ? <> במשקל גוף עם תוספת של {units}</> : " במשקל גוף";
  if (mode === "assisted") return <> עם {units} סיוע</>;
  return <> ב־{units}</>;
}

function GainText({ insight, mode, weight, reps }) {
  const { type, delta, latest } = insight;
  if (type === "reps") return <>עוד {repetitions(delta, reps)}<Load kg={latest.loadKg} mode={mode} weight={weight} /></>;
  const weightDelta = <><bdi>{precision(delta)}</bdi> ק״ג{weight === "per_hand" ? " לכל יד" : ""}</>;
  return mode === "assisted" ? <>{repetitions(latest.reps, reps)} עם {weightDelta} פחות סיוע</>
    : <>עוד {weightDelta} ל־{repetitions(latest.reps, reps)}</>;
}

function GainCard({ insights, state, openGain, onGain, onProgress }) {
  const headingId = "trends-gain-heading";
  return <section style={{ ...card, borderColor: "#325448" }} aria-labelledby={headingId}>
    <h2 id={headingId} tabIndex={-1} style={heading}>איפה התקדמתי?</h2>
    <p style={{ ...muted, margin: "2px 0 8px" }}>ב־4 השבועות האחרונים</p>
    {state !== "improved" && <p style={{ margin: 0 }}>{insightEmptyText[state]}</p>}
    {insights.map(insight => {
      const { exerciseId, name, measurement, previous, latest } = insight;
      const open = openGain === exerciseId;
      const id = `trend-gain-${exerciseId}`;
      const [mode, weight, reps] = JSON.parse(measurement);
      const linkId = `trend-progress-${exerciseId}`;
      return <div key={exerciseId}>
        <button type="button" style={disclosure} aria-expanded={open} aria-controls={id}
          onClick={() => onGain(open ? null : exerciseId)}>
          <span>{name}<br /><span style={{ color: "var(--pc-protein)", fontWeight: 700 }}>
            <GainText insight={insight} mode={mode} weight={weight} reps={reps} />
          </span></span><span aria-hidden="true">{open ? "⌃" : "⌄"}</span>
        </button>
        <div id={id} hidden={!open}>
          {[previous, latest].map(proof => <p key={proof.setId} style={{ margin: "4px 0", fontSize: ".875rem" }}>
            <time dateTime={proof.date} style={muted}><bdi>{shortDate(proof.date)}</bdi></time>
            {" · "}{repetitions(proof.reps, reps)}<Load kg={proof.loadKg} mode={mode} weight={weight} />
            {" · "}{proof.template || "אימון כוח"}
          </p>)}
          <button type="button" id={linkId} style={action} onClick={() =>
            onProgress({ kind: "strength", range: "quarter", exerciseId, templateId: "", measurement }, linkId, headingId)
          }>לכל ביצועי התרגיל</button>
        </div>
      </div>;
    })}
  </section>;
}

function ActivityCard({ weeks, selected, onWeek, onProgress }) {
  const scale = Math.max(1, ...weeks.map(week => week.total));
  const untilToday = selected.isCurrent && new Date(selected.end + "T12:00:00").getDay() !== 6;
  const headingId = "trends-activity-heading";
  return <section style={card} aria-labelledby={headingId}>
    <h2 id={headingId} tabIndex={-1} style={heading}>כמה התאמנתי?</h2>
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
    <div style={{ display: "flex", flexWrap: "wrap", columnGap: 12 }}>
      {activities.slice(1).filter(([kind]) => selected.counts[kind] > 0).map(([kind, name]) => {
        const id = `trend-progress-${kind}`;
        return <button key={kind} id={id} type="button" style={action}
          onClick={() => onProgress({ kind, range: "quarter" }, id, headingId)}>להתקדמות ב{name}</button>;
      })}
    </div>
  </section>;
}

const setCount = count => count === 1 ? "סט אחד" : `${rounded(count)} סטים`;

function MuscleCard({ selected, groups, openMuscle, onMuscle }) {
  const scale = Math.max(1, ...groups.map(row => row.count));
  const partial = selected.isCurrent && new Date(selected.end + "T12:00:00").getDay() !== 6;
  return <section style={card} aria-labelledby="trends-muscle-heading">
    <h2 id="trends-muscle-heading" style={heading}>סטי עבודה לפי שריר</h2>
    <p style={{ ...muted, margin: "2px 0 8px" }}>
      {selected.isCurrent ? "השבוע" : "השבוע שנבחר"} מול השבוע הקודם{partial && " · עד אותו יום בשבוע"}
    </p>
    {!groups.length && <p style={{ margin: 0 }}>לא נרשמו סטי עבודה בשבועות האלה</p>}
    {groups.map(({ group, count, previousCount, exercises }, index) => {
      const open = openMuscle === group;
      const id = `trend-muscle-${index}`;
      return <div key={group} style={{ marginBottom: 8 }}>
        <button type="button" aria-controls={id} aria-expanded={open}
          onClick={() => onMuscle(open ? null : group)} style={{ ...disclosure, display: "grid", gap: 4 }}>
          <span style={{ display: "flex", flexWrap: "wrap", alignItems: "baseline", columnGap: 8 }}>
            <span>{group}</span><b>{setCount(count)}</b><small style={muted}>קודם <bdi>{rounded(previousCount)}</bdi></small>
            <span aria-hidden="true">{open ? "⌃" : "⌄"}</span>
          </span>
          <span aria-hidden="true" style={{ height: 6, borderRadius: 4, overflow: "hidden", background: "#26332d" }}>
            <span style={{ display: "block", height: "100%", width: `${count / scale * 100}%`, background: "var(--pc-protein)" }} />
          </span>
        </button>
        <div id={id} hidden={!open}>
          {exercises.length ? <ul style={{ margin: 0, padding: 0, listStyle: "none" }}>
            {exercises.map(exercise => <li key={exercise.exerciseId} style={{ paddingBlock: 4 }}>
              {exercise.name} · {setCount(exercise.count)}
            </li>)}
          </ul> : <p style={muted}>לא נרשמו סטי עבודה לקבוצה בשבוע הזה</p>}
        </div>
      </div>;
    })}
  </section>;
}

export default function TrainingTrends({ status, data, retry, selectedWeek, onWeek, openGain, onGain, openMuscle, onMuscle, onProgress }) {
  if (status === "error") return <div role="alert" style={card}>
    טעינת מגמות האימונים נכשלה <button style={action} type="button" onClick={retry}>נסה שוב</button>
  </div>;
  if (!data) return <div role="status" style={card}>טוען מגמות אימונים…</div>;
  const { weeks } = data;
  const selected = weeks.find(week => week.start === selectedWeek) || weeks.at(-1);
  return <div style={stack}>
    <p style={{ ...muted, margin: 0 }}>4 שבועות · <bdi>{shortDate(weeks[0].start)}–{shortDate(weeks.at(-1).end)}</bdi></p>
    {status === "refreshing" && <span role="status" style={muted}>מעדכן…</span>}
    <GainCard insights={data.insights} state={data.insightState} openGain={openGain} onGain={onGain} onProgress={onProgress} />
    <ActivityCard weeks={weeks} selected={selected} onWeek={onWeek} onProgress={onProgress} />
    <MuscleCard selected={selected} groups={data.muscleWeeks[selected.start]} openMuscle={openMuscle} onMuscle={onMuscle} />
  </div>;
}
