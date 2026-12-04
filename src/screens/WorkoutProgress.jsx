import { useEffect, useRef, useState } from "react";
import { workoutDateLabel } from "../lib/date.js";
import { bestAtLoad, progressPoints, progressSince } from "../lib/workout.js";
import { bestWorkSet, sameMeasurementPoints, strengthComparison, workoutPerformance } from "../lib/workout-reading.js";
import { walkMetrics, walkPace, walkSummary, walkTitle } from "../lib/walking.js";
import SwimmingProgress from "./SwimmingProgress.jsx";
import { activityKinds, button, card, controls, input, muted, quiet, rowButton, stack } from "./workoutStyles.js";

const periods = [["month", "חודש"], ["quarter", "3 חודשים"], ["year", "שנה"]];
const format = (value) => Number(value).toLocaleString("he-IL", { maximumFractionDigits: 2 });
const normalize = (name) => name.toLocaleLowerCase("he-IL").trim();

function WeeklySummary({ data, open, onToggle, onSave }) {
  const [goal, setGoal] = useState(data.weeklyGoal);
  useEffect(() => setGoal(data.weeklyGoal), [data.weeklyGoal]);
  const summary = data.consistency;
  return <details style={{ ...card, paddingBlock: 6 }} open={open}
    onToggle={(event) => { if (event.currentTarget.open !== open) onToggle(event.currentTarget.open); }}>
    <summary data-workout-focus="progress-week" style={{ cursor: "pointer", paddingBlock: 8, fontWeight: 800 }}>
      {summary ? `${summary.sessions} אימונים מתוך יעד של ${data.weeklyGoal}` : "השבוע באימונים"}
    </summary>
    {summary && <div style={muted}>{summary.strength.sessions} כוח · {summary.walking?.sessions ?? 0} הליכה · {summary.swimming.sessions} שחייה</div>}
    {summary?.partial_sessions > 0 && <div style={muted}>{summary.partial_sessions} אימונים חלקיים</div>}
    {data.consistencyError && <p role="alert" style={muted}>
      טעינת הסיכום נכשלה. <button style={quiet} onClick={data.loadConsistency}>נסה שוב</button>
    </p>}
    <form style={{ ...controls, alignItems: "end", marginBlock: 8 }} onSubmit={(event) => { event.preventDefault(); onSave(Number(goal)); }}>
      <label style={muted}>יעד אימונים שבועי<input data-workout-focus="progress-goal" style={{ ...input, width: 96, display: "block" }} type="number" required min="1" max="14" value={goal} onChange={(event) => setGoal(event.target.value)} /></label>
      <button style={quiet}>שמור יעד</button>
    </form>
  </details>;
}

const metrics = { external: "סט העבודה הכבד ביותר", assisted: "סט העבודה עם הסיוע הנמוך ביותר", bodyweight: "הכי הרבה חזרות בסט עבודה" };

function setLabel(set, mode) {
  return set ? workoutPerformance(set.reps, set.load_kg, { ...set, load_mode: mode }) : "ללא סט עבודה";
}

function StrengthComparison({ points, measurement, exercise, allPlans, onOpen }) {
  const [latest, previous] = strengthComparison(points, measurement);
  if (!latest) return <div style={card}>{points.length ? "נרשמו רק סטי חימום בתקופה הזאת." : "אין סטים לתרגיל בתקופה שנבחרה."}</div>;
  const sameLoad = previous && Number(latest.best.load_kg) === Number(previous.best.load_kg);
  return <section style={card} aria-label="השוואת ביצועים">
    <h3 style={{ margin: "0 0 3px" }}>{exercise}</h3>
    <div style={muted}>{allPlans ? "כל התכניות" : latest.template} · {metrics[latest.mode]}</div>
    {!previous && <p style={{ ...muted, marginBlock: "6px 0" }}>ביצוע ראשון בתקופה{points.some((point) => point.sessionId !== latest.sessionId && bestWorkSet(point)) && " ביחידות המדידה האלה"}</p>}
    <div style={{ ...stack, gap: 0, marginTop: 8 }}>
      {[latest, previous].filter(Boolean).map((point) => <button key={point.sessionId}
        data-workout-focus={`compare-${point.sessionId}`}
        style={{ ...rowButton, padding: "8px 0", border: 0, borderTop: card.border, borderRadius: 0, flexWrap: "wrap", gap: 3 }}
        onClick={(event) => onOpen(point.sessionId, event.currentTarget, point.best.session_exercise_id)}>
        <span><time dateTime={point.date} style={muted}>{workoutDateLabel(point.date)}</time>{allPlans && <span style={muted}> · {point.template}</span>}</span>
        <strong>{setLabel(point.best, point.mode)}</strong>
      </button>)}
    </div>
    {sameLoad && <div style={{ color: "#8ff0ce", fontWeight: 800, fontSize: 13 }}>
      {latest.best.reps === previous.best.reps ? "אותו עומס ואותו מספר חזרות" :
        `${Math.abs(latest.best.reps - previous.best.reps)} חזרות ${latest.best.reps > previous.best.reps ? "יותר" : "פחות"} באותו עומס`}
    </div>}
  </section>;
}

function StrengthProgress({ points, measurement, settings, onSettings, onOpen }) {
  const comparable = sameMeasurementPoints(points, measurement);
  const loads = [...new Set(comparable.flatMap((point) => point.sets.filter((set) => set.kind === "work").map((set) => String(set.load_kg ?? ""))))];
  const chosenLoad = loads.includes(settings.recordLoad) ? settings.recordLoad : loads[0];
  const best = bestAtLoad(comparable, chosenLoad === "" ? null : chosenLoad);
  const mode = comparable[0]?.mode;
  const peak = mode && bestWorkSet({ mode, sets: comparable.flatMap((point) => point.sets) });
  const volumePoints = comparable.filter((point) => point.volume != null);
  const maxVolume = Math.max(1, ...volumePoints.map((point) => point.volume));
  if (!points.length) return null;

  return <>
    {loads.length > 0 && <details style={card} open={!!settings.recordsOpen}
      onToggle={(event) => { if (event.currentTarget.open !== !!settings.recordsOpen) onSettings({ recordsOpen: event.currentTarget.open }); }}>
      <summary data-workout-focus="progress-records" style={{ cursor: "pointer" }}>שיאים בתקופה</summary>
      {peak && <p style={muted}>{metrics[mode]} · {setLabel(peak, mode)}</p>}
      <label style={muted}>עומס<select data-workout-focus="progress-record-load" style={input} value={chosenLoad}
        onChange={(event) => onSettings({ recordLoad: event.target.value })}>
        {loads.map((value) => <option key={value} value={value}>{value ? `${format(value)} ק״ג` : "משקל גוף"}</option>)}
      </select></label>
      {best && <div style={{ marginTop: 6 }}>{best.reps} חזרות בתקופה שנבחרה</div>}
    </details>}
    {volumePoints.length > 1 && <section style={card} aria-label="נפח סטי עבודה לפי אימון">
      <h3 style={{ margin: "0 0 4px" }}>נפח סטי עבודה</h3>
      <div style={muted}>סכום המשקל × החזרות בכל אימון (ק״ג × חזרות)
        {comparable[0]?.best.weight_basis === "per_hand" && " · משקל לכל יד"}
        {comparable[0]?.best.reps_basis === "per_side" && " · חזרות לכל צד"}</div>
      <div tabIndex={0} aria-label="גרף נפח לפי תאריך. ניתן לגלול לרוחב." style={{ display: "flex", gap: 8, overflowX: "auto", minWidth: 0, maxWidth: "100%", paddingBlock: 12 }}>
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
      {points.map((point) => <button key={point.sets[0].session_exercise_id} style={rowButton} data-workout-focus={`progress-${point.sets[0].session_exercise_id}`}
        onClick={(event) => onOpen(point.sessionId, event.currentTarget, point.sets[0].session_exercise_id)}>
        <span><time dateTime={point.date} style={muted}>{workoutDateLabel(point.date)}</time>
          <strong style={{ display: "block" }}>{setLabel(bestWorkSet(point), point.mode)}</strong>
          <span style={muted}>{point.template}{point.volume != null && ` · נפח ${format(point.volume)}`}</span></span>
        <span aria-hidden="true" style={{ color: "#8ff0ce", fontSize: 22 }}>‹</span>
      </button>)}
    </section>
  </>;
}

function WalkingProgress({ sessions, onOpen, children }) {
  if (!sessions.length) return <><div style={card}>אין הליכות בתקופה הזאת.</div>{children}</>;
  const totals = walkSummary(sessions);
  const pace = walkPace(totals.pace);
  const [latest, previous] = sessions.filter(({ walk }) => walkPace(walk));
  return <>
    <section style={card} aria-label="סיכום הליכות בתקופה">
      <h3 style={{ margin: "0 0 8px" }}>{sessions.length === 1 ? "הליכה אחת בתקופה" : `${sessions.length} הליכות בתקופה`}</h3>
      <dl style={{ display: "grid", gridTemplateColumns: "repeat(auto-fit, minmax(min(84px, 100%), 1fr))", gap: 8, margin: 0 }}>
        {[["מרחק", format(totals.distance_m / 1000), "ק״מ"], ["משך", format(totals.duration_seconds / 60), "דקות"],
          ["קצב ממוצע", pace || "—", "דקות לק״מ"]].map(([label, value, unit]) => <div key={label}>
          <dt style={muted}>{label}</dt>
          <dd style={{ margin: 0 }}><strong style={{ fontSize: 19 }}><bdi dir="ltr">{value}</bdi></strong><span style={{ ...muted, display: "block" }}>{unit}</span></dd>
        </div>)}
      </dl>
      {previous && <div style={{ marginTop: 12, borderTop: "1px solid #27302c", paddingTop: 8 }}>
        <strong>קצב בשתי ההליכות האחרונות</strong>
        {[latest, previous].map(({ id, performed_on, walk }) => <div key={id} style={muted}>
          {workoutDateLabel(performed_on)} · {walkTitle(walk)} · <bdi>{walkPace(walk)}</bdi> דקות לק״מ
        </div>)}
      </div>}
    </section>
    {children}
    {sessions.map((session) => <button key={session.id} style={rowButton} data-workout-focus={`cardio-${session.id}`} onClick={(event) => onOpen(session.id, event.currentTarget)}>
      <span><time dateTime={session.performed_on} style={muted}>{workoutDateLabel(session.performed_on)}</time>
        <strong style={{ display: "block" }}>{walkTitle(session.walk)}</strong>
        {session.walk && <span>{walkMetrics(session.walk)}</span>}
      </span>
      <span aria-hidden="true" style={{ color: "#8ff0ce", fontSize: 22 }}>‹</span>
    </button>)}
  </>;
}

export default function WorkoutProgress({ active, data, templates, settings, onSettings, onOpen, onSaveGoal }) {
  const { kind = "strength", range = "quarter" } = settings;
  const [search, setSearch] = useState("");
  const [pickerOpen, setPickerOpen] = useState(false);
  const pickerToggle = useRef(null);
  const searchInput = useRef(null);
  const [choices, setChoices] = useState(null);
  const [result, setResult] = useState(null);
  const [refresh, setRefresh] = useState(0);
  const strength = kind === "strength";
  const today = data.today;
  const since = progressSince(range, today);
  const choiceKey = `${since}:${today}`;
  const currentChoices = choices?.key === choiceKey ? choices : null;
  const exerciseId = settings.exerciseId ?? currentChoices?.selection?.exerciseId ?? "";
  const templateId = settings.templateId ?? currentChoices?.selection?.templateId ?? "";
  const measurement = settings.measurement ?? (settings.exerciseId == null ? currentChoices?.selection?.measurement : null);
  const exercise = data.exercises.find((item) => item.id === exerciseId);
  const query = JSON.stringify([kind, since, today, strength ? exerciseId : null, strength ? templateId : null]);
  const current = result?.query === query ? result : null;
  const points = strength && current?.rows ? progressPoints(current.rows).reverse() : [];
  const recent = (currentChoices?.recent || []).map((id) => data.exercises.find((item) => item.id === id)).filter(Boolean);
  const exercises = data.exercises.filter((item) => normalize(item.name).includes(normalize(search)));
  const change = (values) => onSettings({ ...settings, ...values });
  const retry = () => {
    setResult(null);
    setChoices(null);
    setRefresh((value) => value + 1);
  };

  useEffect(() => {
    if (!active) return;
    data.loadConsistency();
    const resume = () => {
      if (document.visibilityState === "hidden") return;
      data.loadConsistency();
      setRefresh((value) => value + 1);
    };
    window.addEventListener("focus", resume);
    document.addEventListener("visibilitychange", resume);
    return () => {
      window.removeEventListener("focus", resume);
      document.removeEventListener("visibilitychange", resume);
    };
  }, [active, data.loadConsistency]);

  useEffect(() => {
    if (!active || !strength) return;
    let alive = true;
    data.loadProgressChoices(since, today).then(({ data: rows, error }) => {
      if (alive) setChoices({ key: choiceKey, ...rows, error });
    }).catch(() => { if (alive) setChoices({ key: choiceKey, error: true }); });
    return () => { alive = false; };
  }, [active, strength, choiceKey, refresh]);

  useEffect(() => {
    if (!active || (strength && !exerciseId)) return;
    let alive = true;
    const request = strength
      ? data.loadProgress(exerciseId, since, today, templateId || null)
      : data.loadCardioProgress(kind, since, today);
    request.then(async ({ data: rows, error }) => {
      const olderSwim = !error && kind === "swimming" && rows.length === 0 ? await data.loadLatestSwim(since) : null;
      if (alive) setResult({ query, rows, error: error || olderSwim?.error, latestSwim: olderSwim?.data });
    }).catch(() => {
      if (alive) setResult({ query, error: true });
    });
    return () => { alive = false; };
  }, [active, query, refresh]);

  const chooseExercise = (id) => {
    change({ exerciseId: id, templateId, measurement: null, recordLoad: null });
    setSearch("");
    setPickerOpen(false);
    requestAnimationFrame(() => pickerToggle.current?.focus({ preventScroll: true }));
  };
  const togglePicker = () => {
    setPickerOpen(!pickerOpen);
    if (!pickerOpen) requestAnimationFrame(() => searchInput.current?.focus({ preventScroll: true }));
  };
  const loaded = strength && !exerciseId ? currentChoices : current;
  const openResult = (...args) => {
    if (strength && exerciseId) change({ exerciseId, templateId, measurement });
    onOpen(...args);
  };
  const periodPicker = <div role="group" aria-label="תקופה" style={controls}>{periods.map(([value, label]) => <button key={value}
    data-workout-focus={`progress-range-${value}`} style={range === value ? button : quiet} aria-pressed={range === value}
    onClick={() => change({ range: value, measurement: null, recordLoad: null })}>{label}</button>)}</div>;
  return <div style={stack} data-workout-ready={active && loaded ? "progress" : undefined}>
    <WeeklySummary data={data} open={!!settings.weekOpen} onToggle={(weekOpen) => change({ weekOpen })} onSave={onSaveGoal} />
    <div role="group" aria-label="סוג פעילות" style={controls}>
      {activityKinds.map(([value, label]) => <button key={value} aria-pressed={kind === value}
        data-workout-focus={`progress-kind-${value}`} style={{ ...(kind === value ? button : quiet), flex: "1 1 60px" }}
        onClick={() => change({ kind: value })}>{label}</button>)}
    </div>
    {!loaded ? <div role="status" style={muted}>טוען ביצועים…</div> : loaded.error ?
      <div role="alert" style={card}>טעינת הביצועים נכשלה. <button style={quiet} onClick={retry}>נסה שוב</button></div> :
      strength ? (exerciseId
        ? <StrengthComparison points={points} measurement={measurement} exercise={exercise?.name || "תרגיל בארכיון"} allPlans={!templateId} onOpen={openResult} />
        : <div style={card}>אין ביצועי כוח בתקופה שנבחרה.</div>) :
      kind === "walking" ? <WalkingProgress sessions={current.rows} onOpen={openResult}>{periodPicker}</WalkingProgress> :
      <SwimmingProgress sessions={current.rows} latestSwim={current.latestSwim} onOpen={openResult}>{periodPicker}</SwimmingProgress>}
    {strength && <section style={{ ...card, paddingBlock: 10 }} aria-label="בחירת תרגיל">
      <div style={{ ...controls, alignItems: "center", justifyContent: "space-between" }}>
        {exercise && <strong>{exercise.name}</strong>}
        <button ref={pickerToggle} data-workout-focus="progress-start" aria-expanded={pickerOpen} aria-controls="workout-exercise-picker" style={quiet}
          onClick={togglePicker}>{pickerOpen ? "סגור בחירה" : exercise ? "החלף תרגיל" : "בחר תרגיל"}</button>
      </div>
      <label style={{ ...muted, display: "block", marginTop: 8 }}>תכנית אימון
        <select data-workout-focus="progress-template" style={input} value={templateId} onChange={(event) => change({ exerciseId, templateId: event.target.value, measurement: null, recordLoad: null })}>
          <option value="">כל התכניות</option>{templates.map((item) => <option key={item.id} value={item.id}>{item.name}</option>)}
        </select>
      </label>
      <div id="workout-exercise-picker" hidden={!pickerOpen} style={{ paddingBlock: 8 }}>
        <label style={muted}>חיפוש תרגיל<input ref={searchInput} type="search" style={input} value={search} onChange={(event) => setSearch(event.target.value)} /></label>
        <div role="group" aria-label={search ? "תוצאות חיפוש" : "תרגילים אחרונים"} style={{ ...controls, marginBlock: 8 }}>
          {!search && recent.length > 0 && <div style={{ ...muted, flexBasis: "100%" }}>תרגילים אחרונים</div>}
          {(search ? exercises : recent).map((item) => <button key={item.id} style={item.id === exerciseId ? button : quiet}
            onClick={() => chooseExercise(item.id)}>{item.name}</button>)}
          {search && !exercises.length && <span style={muted}>אין תרגילים שתואמים לחיפוש.</span>}
        </div>
        {!search && <details>
          <summary style={{ cursor: "pointer", paddingBlock: 8 }}>כל התרגילים</summary>
          <div role="group" aria-label="כל התרגילים" style={controls}>{exercises.map((item) =>
            <button key={item.id} style={quiet} onClick={() => chooseExercise(item.id)}>{item.name}</button>)}</div>
        </details>}
      </div>
    </section>}
    {(strength || !loaded || loaded.error) && periodPicker}
    {strength && points.length > 0 && <StrengthProgress key={query} points={points} measurement={measurement} settings={settings} onSettings={change} onOpen={openResult} />}
  </div>;
}
