import { useEffect, useRef, useState } from "react";
import { workoutDateLabel } from "../lib/date.js";
import { bestAtLoad, progressPoints, progressSince } from "../lib/workout.js";
import { walkMetrics, walkPace, walkSummary, walkTitle } from "../lib/walking.js";
import SwimmingProgress from "./SwimmingProgress.jsx";
import { activityKinds, button, card, controls, input, muted, quiet, rowButton, stack } from "./workoutStyles.js";

const periods = [["month", "חודש"], ["quarter", "3 חודשים"], ["year", "שנה"]];
const format = (value) => Number(value).toLocaleString("he-IL", { maximumFractionDigits: 2 });
const normalize = (name) => name.toLocaleLowerCase("he-IL").trim();

function WeeklySummary({ data, onSave }) {
  const [goal, setGoal] = useState(data.weeklyGoal);
  useEffect(() => setGoal(data.weeklyGoal), [data.weeklyGoal]);
  const summary = data.consistency;
  return <section aria-label="השבוע באימונים" style={card}>
    <strong style={{ fontSize: 19 }}>{summary ? summary.sessions === 1 ? "אימון אחד השבוע" : `${summary.sessions} אימונים השבוע` : "השבוע באימונים"}</strong>
    <div style={muted}>היעד השבועי {data.weeklyGoal} אימונים</div>
    {summary && <div style={{ marginTop: 9 }}>{summary.strength.sessions} כוח · {summary.walking?.sessions ?? 0} הליכה · {summary.swimming.sessions} שחייה</div>}
    {summary?.partial_sessions > 0 && <div style={muted}>{summary.partial_sessions} אימונים חלקיים</div>}
    {data.consistencyError && <p role="alert" style={muted}>
      טעינת הסיכום נכשלה. <button style={quiet} onClick={data.loadConsistency}>נסה שוב</button>
    </p>}
    <details style={{ marginTop: 10 }}>
      <summary style={{ cursor: "pointer", paddingBlock: 8 }}>עריכת יעד שבועי</summary>
      <form style={{ ...controls, alignItems: "end" }} onSubmit={(event) => { event.preventDefault(); onSave(Number(goal)); }}>
        <label style={muted}>יעד אימונים שבועי<input style={{ ...input, width: 96, display: "block" }} type="number" required min="1" max="14" value={goal} onChange={(event) => setGoal(event.target.value)} /></label>
        <button style={quiet}>שמור יעד</button>
      </form>
    </details>
  </section>;
}

function performanceSet(point) {
  if (point.mode !== "assisted") return point.heaviest;
  return point.sets.filter((set) => set.kind === "work").reduce((best, set) =>
    !best || Number(set.load_kg) < Number(best.load_kg) ||
    (Number(set.load_kg) === Number(best.load_kg) && set.reps > best.reps) ? set : best, null);
}

function setLabel(set, mode) {
  if (!set) return "ללא סט עבודה";
  const load = set.load_kg == null ? "משקל גוף" : `${format(set.load_kg)} ק״ג${mode === "assisted" ? " סיוע" : ""}`;
  return `${set.reps} חזרות${set.reps_basis === "per_side" ? " לצד" : ""} · ${load}${set.weight_basis === "per_hand" && set.load_kg != null ? " ליד" : ""}`;
}

function StrengthProgress({ rows, onOpen }) {
  const points = progressPoints(rows).reverse();
  const recorded = points.filter((point) => performanceSet(point));
  const [latest, previous] = recorded;
  const latestSet = latest && performanceSet(latest);
  const previousSet = previous && performanceSet(previous);
  const sameLoad = latestSet && previousSet && latest.mode === previous.mode &&
    latestSet.load_kg === previousSet.load_kg && latestSet.weight_basis === previousSet.weight_basis &&
    latestSet.reps_basis === previousSet.reps_basis;
  const loads = [...new Set(points.flatMap((point) => point.sets.filter((set) => set.kind === "work").map((set) => String(set.load_kg ?? ""))))];
  const [load, setLoad] = useState(loads[0] ?? "");
  const chosenLoad = loads.includes(load) ? load : loads[0];
  const best = bestAtLoad(points, chosenLoad === "" ? null : chosenLoad);
  const peak = recorded.filter((point) => point.mode === "external").map(performanceSet)
    .reduce((best, set) => !best || Number(set.load_kg) > Number(best.load_kg) ||
      (Number(set.load_kg) === Number(best.load_kg) && set.reps > best.reps) ? set : best, null);
  const volumePoints = points.filter((point) => point.volume != null);
  const maxVolume = Math.max(1, ...volumePoints.map((point) => point.volume));
  if (!points.length) return <div style={card}>אין סטים לתרגיל בתקופה שנבחרה. אפשר לשנות את התקופה או לבחור תרגיל אחר.</div>;

  return <>
    {latest && <section style={card} aria-label={previous ? "השוואת שני הביצועים האחרונים" : "הביצוע האחרון"}>
      <h3 style={{ margin: "0 0 8px" }}>{previous ? "שני הביצועים האחרונים" : "הביצוע האחרון"}</h3>
      {sameLoad && <p style={{ marginBlock: "6px 10px", color: "#8ff0ce", fontWeight: 800 }}>
        {latestSet.reps === previousSet.reps ? "אותו עומס ואותו מספר חזרות" :
          `${Math.abs(latestSet.reps - previousSet.reps)} חזרות ${latestSet.reps > previousSet.reps ? "יותר" : "פחות"} באותו עומס`}
      </p>}
      {[latest, previous].filter(Boolean).map((point) => <div key={point.sets[0].session_exercise_id}
        style={{ display: "flex", flexWrap: "wrap", justifyContent: "space-between", gap: 6, borderTop: "1px solid #27302c", paddingBlock: 8 }}>
        <time dateTime={point.date} style={muted}>{workoutDateLabel(point.date)}</time>
        <strong>{setLabel(performanceSet(point), point.mode)}</strong>
      </div>)}
      <details>
        <summary style={{ cursor: "pointer", paddingBlock: 8 }}>שיאים בתקופה</summary>
        {peak && <p style={muted}>הסט הכבד ביותר · {setLabel(peak, "external")}</p>}
        <label style={muted}>עומס<select style={input} value={chosenLoad} onChange={(event) => setLoad(event.target.value)}>
          {loads.map((value) => <option key={value} value={value}>{value ? `${format(value)} ק״ג` : "משקל גוף"}</option>)}
        </select></label>
        {best && <div style={{ marginTop: 6 }}>{best.reps} חזרות בתקופה שנבחרה</div>}
      </details>
    </section>}
    {volumePoints.length > 1 && <section style={card} aria-label="נפח סטי עבודה לפי אימון">
      <h3 style={{ margin: "0 0 4px" }}>נפח סטי עבודה</h3>
      <div style={muted}>סכום המשקל × החזרות בכל אימון (ק״ג × חזרות)</div>
      <div tabIndex={0} aria-label="גרף נפח לפי תאריך. ניתן לגלול לרוחב." style={{ display: "flex", gap: 8, overflowX: "auto", paddingBlock: 12 }}>
        {volumePoints.map((point) => <div key={point.sets[0].session_exercise_id} style={{ flex: "0 0 64px", textAlign: "center" }}>
          <div style={{ height: 112, display: "flex", flexDirection: "column", justifyContent: "end", alignItems: "center", gap: 4 }}>
            <span style={{ fontSize: 12 }}>{format(point.volume)}</span>
            <div aria-hidden="true" style={{ width: 25, height: 86 * point.volume / maxVolume, background: "#39e6b2", borderRadius: "4px 4px 0 0" }} />
          </div>
          <time style={muted} dateTime={point.date}><bdi>{new Date(`${point.date}T00:00:00`).toLocaleDateString("he-IL", { day: "numeric", month: "numeric" })}</bdi></time>
        </div>)}
      </div>
    </section>}
    <section aria-label="ביצועים אחרונים" style={stack}>
      <h3 style={{ margin: 0 }}>ביצועים אחרונים</h3>
      {points.map((point) => <button key={point.sets[0].session_exercise_id} style={rowButton}
        onClick={(event) => onOpen(point.sessionId, event.currentTarget, point.sets[0].session_exercise_id)}>
        <span><time dateTime={point.date} style={muted}>{workoutDateLabel(point.date)}</time>
          <strong style={{ display: "block" }}>{setLabel(performanceSet(point), point.mode)}</strong>
          <span style={muted}>{point.template}{point.volume != null && ` · נפח ${format(point.volume)}`}</span></span>
        <span aria-hidden="true" style={{ color: "#8ff0ce", fontSize: 22 }}>‹</span>
      </button>)}
    </section>
  </>;
}

function WalkingProgress({ sessions, onOpen }) {
  if (!sessions.length) return <div style={card}>אין הליכות בתקופה הזאת. אפשר לבחור תקופה אחרת.</div>;
  const totals = walkSummary(sessions);
  const pace = walkPace(totals.pace);
  const [latest, previous] = sessions.filter(({ walk }) => walkPace(walk));
  return <>
    <section style={card} aria-label="סיכום הליכות בתקופה">
      <h3 style={{ margin: "0 0 8px" }}>{sessions.length === 1 ? "הליכה אחת בתקופה" : `${sessions.length} הליכות בתקופה`}</h3>
      <div><strong>{format(totals.distance_m / 1000)} ק״מ</strong> · <strong>{format(totals.duration_seconds / 60)} דקות</strong></div>
      {pace && <div style={{ ...muted, marginTop: 4 }}>קצב ממוצע · <bdi>{pace}</bdi> דקות לק״מ</div>}
      {previous && <div style={{ marginTop: 12, borderTop: "1px solid #27302c", paddingTop: 8 }}>
        <strong>קצב בשתי ההליכות האחרונות</strong>
        {[latest, previous].map(({ id, performed_on, walk }) => <div key={id} style={muted}>
          {workoutDateLabel(performed_on)} · {walkTitle(walk)} · <bdi>{walkPace(walk)}</bdi> דקות לק״מ
        </div>)}
      </div>}
    </section>
    {sessions.map((session) => <button key={session.id} style={rowButton} onClick={(event) => onOpen(session.id, event.currentTarget)}>
      <span><time dateTime={session.performed_on} style={muted}>{workoutDateLabel(session.performed_on)}</time>
        <strong style={{ display: "block" }}>{walkTitle(session.walk)}</strong>
        {session.walk && <span>{walkMetrics(session.walk)}</span>}
      </span>
      <span aria-hidden="true" style={{ color: "#8ff0ce", fontSize: 22 }}>‹</span>
    </button>)}
  </>;
}

export default function WorkoutProgress({ active, data, templates, onOpen, onSaveGoal }) {
  const [kind, setKind] = useState("strength");
  const [range, setRange] = useState("quarter");
  const [exerciseId, setExerciseId] = useState("");
  const [search, setSearch] = useState("");
  const [pickerOpen, setPickerOpen] = useState(false);
  const pickerToggle = useRef(null);
  const [templateId, setTemplateId] = useState("");
  const [recentIds, setRecentIds] = useState([]);
  const [result, setResult] = useState(null);
  const [refresh, setRefresh] = useState(0);
  const strength = kind === "strength";
  const exercise = data.exercises.find((item) => item.id === exerciseId);
  const today = data.today;
  const since = progressSince(range, today);
  const query = JSON.stringify([kind, since, today, strength ? exerciseId : null, strength ? templateId : null]);
  // A result only belongs to the filters that produced it, including the local date.
  const current = result?.query === query ? result : null;

  useEffect(() => {
    if (!active) return;
    data.loadConsistency();
    const resume = () => {
      if (document.visibilityState !== "hidden") {
        data.loadConsistency();
        setRefresh((value) => value + 1);
      }
    };
    window.addEventListener("focus", resume);
    document.addEventListener("visibilitychange", resume);
    return () => {
      window.removeEventListener("focus", resume);
      document.removeEventListener("visibilitychange", resume);
    };
  }, [active, data.loadConsistency]);

  useEffect(() => {
    if (!active) return;
    let alive = true;
    data.loadRecentExercises().then((response) => {
      if (alive && !response.error) setRecentIds(response.data.slice(0, 4));
    }).catch(() => { if (alive) setRecentIds([]); });
    return () => { alive = false; };
  }, [active, refresh]);

  useEffect(() => {
    if (!active || (strength && !exerciseId)) return;
    let alive = true;
    const request = strength
      ? data.loadProgress(exerciseId, since, today, templateId || null)
      : data.loadCardioProgress(kind, since, today);
    request.then(({ data: rows, error }) => {
      if (alive) setResult({ query, rows, error });
    }).catch(() => {
      if (alive) setResult({ query, error: true });
    });
    return () => { alive = false; };
  }, [active, query, refresh]);

  const exercises = data.exercises.filter((item) => item.id === exerciseId || normalize(item.name).includes(normalize(search)));
  const recent = recentIds.map((id) => data.exercises.find((item) => item.id === id)).filter(Boolean);
  const chooseExercise = (id) => {
    setExerciseId(id);
    setSearch("");
    setPickerOpen(false);
    if (id) requestAnimationFrame(() => pickerToggle.current?.focus({ preventScroll: true }));
  };
  return <div style={stack}>
    <WeeklySummary data={data} onSave={onSaveGoal} />
    <div role="group" aria-label="סוג פעילות" style={{ ...controls, flexWrap: "nowrap" }}>
      {activityKinds.map(([value, label]) => <button key={value} aria-pressed={kind === value}
        style={{ ...(kind === value ? button : quiet), flex: 1 }} onClick={() => setKind(value)}>{label}</button>)}
    </div>
    {strength && <section style={{ ...card, paddingBlock: 10 }} aria-label="בחירת תרגיל">
      {exercise && <div style={{ ...controls, alignItems: "center", justifyContent: "space-between" }}>
        <strong>{exercise.name}{templateId && <span style={muted}> · סינון פעיל</span>}</strong>
        <button ref={pickerToggle} aria-expanded={pickerOpen} aria-controls="workout-exercise-picker" style={quiet}
          onClick={() => setPickerOpen(!pickerOpen)}>{pickerOpen ? "סגור בחירה" : "החלף תרגיל"}</button>
      </div>}
      <div id="workout-exercise-picker" hidden={!!exercise && !pickerOpen} style={{ paddingBlock: 5 }}>
      {!search && recent.length > 0 && <div style={{ marginBottom: 10 }}>
        <div style={muted}>תרגילים אחרונים</div>
        <div style={{ ...controls, marginTop: 4 }}>{recent.map((item) => <button key={item.id} style={item.id === exerciseId ? button : quiet}
          aria-pressed={item.id === exerciseId} onClick={() => chooseExercise(item.id)}>{item.name}</button>)}</div>
      </div>}
      <label style={muted}>חיפוש תרגיל<input type="search" placeholder="למשל לחיצת חזה" style={input} value={search} onChange={(event) => setSearch(event.target.value)} /></label>
      <label style={{ ...muted, display: "block", marginTop: 8 }}>תרגיל<select style={input} value={exerciseId} onChange={(event) => chooseExercise(event.target.value)}>
        <option value="">בחר תרגיל</option>
        {exercises.map((item) => <option key={item.id} value={item.id}>{item.name}</option>)}
      </select></label>
      <details style={{ marginTop: 6 }}>
        <summary style={{ cursor: "pointer", paddingBlock: 8 }}>סינון לפי תכנית{templateId && " · פעיל"}</summary>
        <label style={muted}>תכנית אימון<select style={input} value={templateId} onChange={(event) => setTemplateId(event.target.value)}>
          <option value="">כל התכניות</option>{templates.map((item) => <option key={item.id} value={item.id}>{item.name}</option>)}
        </select></label>
      </details>
      </div>
    </section>}
    {(!strength || exercise) && <>
      <div role="group" aria-label="תקופה" style={controls}>{periods.map(([value, label]) => <button key={value}
        style={range === value ? button : quiet} aria-pressed={range === value} onClick={() => setRange(value)}>{label}</button>)}</div>
      {!current ? <div role="status" style={muted}>טוען ביצועים…</div> : current.error ?
        <div role="alert" style={card}>טעינת הביצועים נכשלה. <button style={quiet} onClick={() => { setResult(null); setRefresh((value) => value + 1); }}>נסה שוב</button></div> :
        strength ? <StrengthProgress key={query} rows={current.rows} onOpen={onOpen} /> :
        kind === "walking" ? <WalkingProgress sessions={current.rows} onOpen={onOpen} /> :
        <SwimmingProgress sessions={current.rows} onOpen={onOpen} />}
    </>}
  </div>;
}
