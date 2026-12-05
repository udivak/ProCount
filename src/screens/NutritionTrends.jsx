import { weekdayLabel, weekRangeLabel } from "../lib/date.js";
import { action, card, heading, muted, rounded, shortDate, stack } from "./trendStyles.js";

const plotGrid = { display: "grid", gridAutoFlow: "column", gridAutoColumns: "minmax(0,1fr)", gap: 4, textAlign: "center" };
const summaryGrid = { display: "grid", gridTemplateColumns: "repeat(auto-fit,minmax(min(100%,148px),1fr))", gap: 12 };
const valueStyle = { margin: 0, fontSize: "1.65rem", fontWeight: 800 };
const dayModes = [["weekdays", "א׳–ה׳"], ["all", "כל השבוע"]];
const ranges = [["week", "השבוע"], ["month", "4 שבועות"]];

function Choices({ label, options, chosen, onChoose }) {
  return <div className="trend-range" role="group" aria-label={label}>
    {options.map(([id, name]) => (
      <button type="button" key={id} aria-pressed={chosen === id} onClick={() => onChoose(id)}>{name}</button>
    ))}
  </div>;
}

function proteinText(value, goal) {
  // When rounding would misrepresent goal attainment, retain the recorded precision in the details.
  return goal !== null && (value >= goal) !== (Math.round(value) >= goal) ? value.toLocaleString("he-IL", { maximumSignificantDigits: 21 }) : rounded(value);
}

function NutritionChart({ model, monthly, today }) {
  const { goal, groups } = model;
  const points = monthly ? groups.map(group => ({
    key: group.start, label: weekRangeLabel([group.start, group.end]), value: group.proteinMean,
    date: `${shortDate(group.start)}–${shortDate(group.end)}`, coverage: `${group.loggedDays} מתוך ${group.eligibleDays} ימי מעקב`,
  })) : groups[0].rows.map(row => ({
    key: row.date, label: weekdayLabel(row.date, today), date: shortDate(row.date),
    value: row.food_entries ? row.protein_g : null, calories: row.calories,
  }));
  const scale = Math.ceil(Math.max(25, goal ?? 0, ...points.map(point => point.value ?? 0)) / 25) * 25;
  return <>
    {points.length > 0 && <div aria-hidden="true" style={{ marginBlock: "1.4rem 4px" }}>
      <div style={{ ...plotGrid, position: "relative", height: 112, borderBottom: "1px solid #46534c" }}>
        {goal !== null && <span data-trend-goal style={{ position: "absolute", insetInline: 0, bottom: `${goal / scale * 100}%`, borderTop: "1px dashed #80b19e" }} />}
        {points.map(({ key, value }) => <div key={key} style={{ position: "relative", height: "100%" }}>
          <div data-trend-bar style={{
            position: "absolute", insetInline: "24%", bottom: 0, height: `${(value ?? 0) / scale * 100}%`,
            borderRadius: "5px 5px 0 0", background: "var(--pc-protein)",
          }} />
          <bdi style={{ position: "absolute", insetInline: 0, bottom: `${(value ?? 0) / scale * 100}%`, fontSize: ".75rem", lineHeight: 1.1 }}>
            {value === null ? "—" : rounded(value)}
          </bdi>
        </div>)}
      </div>
      <div style={{ ...plotGrid, ...muted, marginTop: 4 }}>
        {points.map(point => <bdi key={point.key}>{point.label}</bdi>)}
      </div>
    </div>}
    <details>
      <summary style={{ ...action, color: "var(--pc-text)", alignContent: "center" }}>{monthly ? "פירוט לפי שבוע" : "פירוט לפי יום"}</summary>
      <ul style={{ margin: 0, padding: 0, listStyle: "none" }}>
        {points.map(({ key, label, date, value, calories, coverage }) => <li key={key} style={{ borderTop: "1px solid var(--pc-border)", paddingBlock: 6 }}>
          {!monthly && <span>{label} </span>}<bdi>{date}</bdi> · {" "}
          {value === null ? <span>ללא תיעוד</span> : <><span><bdi>{proteinText(value, goal)}</bdi> גרם</span>{!monthly && <> · <bdi>{rounded(calories)}</bdi> קק״ל</>}</>}
          {monthly && <> · {coverage}</>}
        </li>)}
      </ul>
    </details>
  </>;
}

export default function NutritionTrends({ model, today, range, onRange, dayMode, onDayMode, loading, error, retry }) {
  return <div style={{ ...stack, paddingBottom: 42 }}>
    <Choices label="טווח התזונה" options={ranges} chosen={range} onChoose={onRange} />
    <div style={{ display: "flex", alignItems: "center", flexWrap: "wrap", gap: 8 }}>
      <strong style={muted}>ימי מעקב</strong>
      <Choices label="ימי מעקב" options={dayModes} chosen={dayMode} onChoose={onDayMode} />
    </div>
    {error ? <div role="alert" style={card}>טעינת נתוני התזונה נכשלה. <button type="button" style={action} onClick={retry}>טעינה מחדש</button></div>
      : loading ? <div role="status" style={card}>טוען נתוני תזונה…</div>
      : <NutritionCards model={model} monthly={range === "month"} today={today} />}
  </div>;
}

function NutritionCards({ model, monthly, today }) {
  const { eligibleDays, loggedDays, proteinMean, caloriesMean, goal, goalDays } = model;
  return <>
    <section style={{ ...card, borderColor: "#325448" }}>
      <h2 style={heading}>חלבון ליום מתועד</h2>
      <p style={{ ...valueStyle, fontSize: "2.25rem", lineHeight: 1.2, marginBlock: 4 }}>
        <bdi>{proteinMean === null ? "—" : rounded(proteinMean)}</bdi>{proteinMean !== null && <small style={{ fontSize: "1.1rem" }}> גרם</small>}
      </p>
      {loggedDays ? <p style={{ margin: 0 }}>תיעדת אוכל ב־{loggedDays} מתוך {eligibleDays} ימי מעקב</p>
        : <p style={{ margin: 0 }}>אין רישומי אוכל בימי המעקב שנבחרו<br />0 מתוך {eligibleDays} ימי מעקב</p>}
      {goal !== null && <p style={{ ...muted, margin: 0 }}>יעד יומי · <bdi>{goal}</bdi> גרם</p>}
      <NutritionChart model={model} monthly={monthly} today={today} />
    </section>
    <div style={summaryGrid}>
      <section style={card}>
        <h2 style={heading}>קלוריות ליום מתועד</h2>
        <p style={{ ...valueStyle, color: "var(--pc-calories)" }}><bdi>{caloriesMean === null ? "—" : rounded(caloriesMean)}</bdi></p>
        {caloriesMean !== null && <small style={muted}>קק״ל</small>}
      </section>
      <section style={card}>
        <h2 style={heading}>ימים ביעד החלבון</h2>
        <p style={valueStyle}>{loggedDays && goal !== null ? `${goalDays} מתוך ${loggedDays}` : "—"}</p>
        <small style={muted}>{goal === null ? "לא הוגדר יעד חלבון" : <>לפי היעד הנוכחי · <bdi>{goal}</bdi> גרם</>}</small>
      </section>
    </div>
  </>;
}
