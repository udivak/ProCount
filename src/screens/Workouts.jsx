import { useEffect, useLayoutEffect, useRef, useState } from "react";
import { shiftDate, todayLocal } from "../lib/date.js";
import { groupExercisesByMuscle, targetReps, workoutLoadLabel } from "../lib/workout.js";
import WorkoutSession from "./WorkoutSession.jsx";
import WorkoutMuscleGroups from "./WorkoutMuscleGroups.jsx";
import WorkoutExerciseFields, { blankExercise } from "./WorkoutExerciseFields.jsx";
import SwimmingSession from "./SwimmingSession.jsx";
import WalkingSession, { WalkingDetails } from "./WalkingSession.jsx";
import { StrengthDetails, SwimmingDetails } from "./WorkoutArchive.jsx";
import WorkoutHistory from "./WorkoutHistory.jsx";
import WorkoutProgress from "./WorkoutProgress.jsx";
import { button, card, controls, input, muted, quiet, setCell, stack } from "./workoutStyles.js";

const tabLabels = { plan: "תכנית", history: "היסטוריה", progress: "התקדמות" };
const editorHeader = { position: "sticky", top: -16, zIndex: 1, background: card.background, paddingBlock: 8, margin: "-8px 0 10px", display: "flex", alignItems: "center", justifyContent: "space-between", gap: 10, borderBottom: "1px solid #27302c" };
const editorFooter = { position: "sticky", bottom: -16, background: card.background, paddingBlock: 8, marginTop: 12, borderTop: "1px solid #27302c" };
const blankTemplate = (position) => ({ id: crypto.randomUUID(), name: "", position, preferred_day: null, items: [] });
const defaultTargets = () => [{ load_kg: null, reps_min: 8, reps_max: 8 }];

export default function Workouts({ data, onConfirm, scrollRef }) {
  const [view, setView] = useState("plan");
  const [templateId, setTemplateId] = useState("");
  const [exerciseEditor, setExerciseEditor] = useState(null);
  const [templateEditor, setTemplateEditor] = useState(null);
  const [message, setMessage] = useState("");
  const [busy, setBusy] = useState(false);
  const [retroDate, setRetroDate] = useState(() => shiftDate(todayLocal(), -1));
  const [formDate, setFormDate] = useState(null);
  const [origin, setOrigin] = useState("plan");
  const [focusedExercise, setFocusedExercise] = useState(null);
  const [historyRevision, setHistoryRevision] = useState(0);
  const [swimEditorKey, setSwimEditorKey] = useState(0);
  const originLocation = useRef(null);
  const editorLocation = useRef(null);
  const scrollTarget = useRef(null);
  const screenRef = useRef(null);
  const [last, setLast] = useState({});
  const lock = useRef(false);
  const pendingSessionId = useRef(null);

  const strengthTemplates = data.templates.filter((t) => t.kind === "strength");
  useEffect(() => { if (!templateId && strengthTemplates[0]) setTemplateId(strengthTemplates[0].id); }, [data.templates, templateId]);
  useLayoutEffect(() => {
    if (!scrollTarget.current) return;
    const { top, focus } = scrollTarget.current;
    scrollTarget.current = null;
    if (scrollRef.current) scrollRef.current.scrollTop = top;
    const target = focus?.isConnected ? focus : screenRef.current?.querySelector("[data-workout-back]");
    target?.focus({ preventScroll: true });
  }, [view, scrollRef]);

  const go = (next, location = null) => {
    scrollTarget.current = location || { top: 0 };
    setView(next);
  };
  const rememberOrigin = (tab, focus) => {
    originLocation.current = { top: scrollRef.current?.scrollTop || 0, focus };
    setOrigin(tab);
  };
  const back = () => {
    setMessage("");
    go(origin, originLocation.current);
  };
  const rememberDetails = (next) => {
    editorLocation.current = { top: scrollRef.current?.scrollTop || 0, focus: document.activeElement };
    go(next);
  };
  const backToDetails = (next) => {
    setMessage("");
    go(next, editorLocation.current);
  };

  useEffect(() => {
    const refresh = () => {
      if (document.visibilityState === "hidden" || lock.current) return;
      data.loadCatalog();
      if (view === "history") setHistoryRevision((value) => value + 1);
    };
    window.addEventListener("focus", refresh);
    document.addEventListener("visibilitychange", refresh);
    return () => { window.removeEventListener("focus", refresh); document.removeEventListener("visibilitychange", refresh); };
  }, [view, data.loadCatalog]);

  const run = async (operation, success = "נשמר", failure = "השמירה נכשלה. נסה שוב.") => {
    if (lock.current) return;
    lock.current = true;
    setBusy(true);
    setMessage("");
    try {
      const result = await operation();
      if (result?.error) setMessage(result.error.message === "stale" ? "המידע השתנה במקום אחר. רענן ונסה שוב." : failure);
      else setMessage(success);
      return result;
    } catch {
      setMessage(failure);
      return { error: true };
    } finally {
      lock.current = false;
      setBusy(false);
    }
  };

  const closeEditor = (event) => {
    if (document.querySelector('[role="alertdialog"]')) return;
    if (event.key === "Escape" && !busy) {
      event.preventDefault();
      setExerciseEditor(null);
      setTemplateEditor(null);
    }
    if (event.key !== "Tab") return;
    const controls = [...event.currentTarget.querySelectorAll("button, input, select, textarea")]
      .filter((element) => !element.disabled && element.getClientRects().length);
    const first = controls[0];
    const last = controls.at(-1);
    if (event.shiftKey && document.activeElement === first) {
      event.preventDefault();
      last?.focus();
    } else if (!event.shiftKey && document.activeElement === last) {
      event.preventDefault();
      first?.focus();
    }
  };
  const editorOpen = !!(exerciseEditor || templateEditor);
  useEffect(() => {
    if (!editorOpen) return;
    const opener = document.activeElement;
    const dialog = document.querySelector("[data-workout-editor]");
    dialog?.querySelector("button")?.focus({ preventScroll: true });
    return () => opener?.focus();
  }, [editorOpen]);

  const selected = strengthTemplates.find((item) => item.id === templateId) || strengthTemplates[0];
  const selectedItems = data.items.filter((item) => item.template_id === selected?.id).sort((a, b) => a.position - b.position);
  useEffect(() => {
    let alive = true;
    if (view === "plan" && selectedItems.length) Promise.all(selectedItems.map(async (item) => [item.id, await data.loadPrevious(item.exercise_id, todayLocal())]))
      .then((results) => { if (alive) setLast(Object.fromEntries(results.map(([id, result]) => [id, result.data || []]))); });
    return () => { alive = false; };
  }, [view, selected?.id, data.items]);
  const start = async (date, focus) => {
    if (!selected || !date || date > data.today) return;
    if (data.open) return openSession(data.open.id, focus);
    const attemptKey = `${selected.id}:${date}`;
    const id = pendingSessionId.current?.key === attemptKey ? pendingSessionId.current.id : crypto.randomUUID();
    pendingSessionId.current = { key: attemptKey, id };
    const result = await run(() => data.startSession(selected.id, id, date, date !== data.today), "האימון נפתח");
    if (result && !result.error) {
      pendingSessionId.current = null;
      if (view === "plan") rememberOrigin("plan", focus);
      go("session");
    }
  };

  const openSession = async (id, focus, exerciseId = null) => {
    const result = await run(() => data.loadSession(id), "", "טעינת האימון נכשלה. נסה שוב.");
    if (!result || result.error) return;
    if (Object.hasOwn(tabLabels, view)) rememberOrigin(view, focus);
    setFocusedExercise(exerciseId);
    const { kind, status } = result.data.session;
    if (kind === "swimming") go("swimming-detail");
    else if (kind === "walking") go("walking-detail");
    else go(status === "in_progress" ? "session" : "strength-detail");
  };
  const openCardioForm = (kind, date, focus) => {
    if (view === "plan") rememberOrigin("plan", focus);
    setFormDate(date);
    setMessage("");
    go(kind);
  };
  const savedHistory = (notice) => {
    setMessage(notice);
    setHistoryRevision((value) => value + 1);
    go("history", origin === "history" ? originLocation.current : null);
  };
  const editTemplate = (template, focusIndex = null) => setTemplateEditor(template ? {
    ...template, items: data.items.filter((item) => item.template_id === template.id).sort((a, b) => a.position - b.position)
      .map((item) => ({ exercise_id: item.exercise_id, target_sets: item.target_sets, rest_seconds: item.rest_seconds, notes: item.notes || "" })),
    current: template, focusIndex,
  } : blankTemplate(data.templates.length));
  const saveTemplate = async () => {
    if (!templateEditor?.name.trim()) { setMessage("צריך לתת שם לאימון."); return; }
    const values = { ...templateEditor, items: templateEditor.items.map((item, index) => ({ ...item, position: index,
      target_sets: item.target_sets.map(({ load_kg, reps_min, reps_max }) => ({ load_kg, reps_min, reps_max })) })) };
    const result = await run(() => data.saveTemplate(values, templateEditor.current), "התכנית נשמרה");
    if (result && !result.error) { setTemplateId(values.id); setTemplateEditor(null); }
  };
  const saveExercise = async () => {
    if (!exerciseEditor?.name.trim() || !exerciseEditor?.muscle_group.trim()) { setMessage("צריך שם תרגיל וקבוצת שרירים."); return; }
    const result = await run(() => data.saveExercise(exerciseEditor, exerciseEditor.current), "התרגיל נשמר");
    if (result && !result.error) setExerciseEditor(null);
  };
  const updateItem = (index, change) => setTemplateEditor((old) => ({ ...old,
    items: old.items.map((item, i) => i === index ? { ...item, ...change } : item) }));
  const updateTarget = (index, targetIndex, change) => updateItem(index, { target_sets: templateEditor.items[index].target_sets.map((target, i) => i === targetIndex ? { ...target, ...change } : target) });
  const activeTab = Object.hasOwn(tabLabels, view) ? view : origin;
  const backLabel = { plan: "חזרה לתכנית", history: "חזרה להיסטוריה", progress: "חזרה להתקדמות" }[origin];
  const detail = data.detail;
  const moveTab = (key) => {
    if (key !== view) {
      if (key === "history") setHistoryRevision((value) => value + 1);
      go(key);
    }
    setMessage("");
  };
  const navigateTabs = (event) => {
    const tabs = Object.keys(tabLabels);
    const index = tabs.indexOf(activeTab);
    const direction = { ArrowLeft: 1, ArrowRight: -1 }[event.key];
    const next = direction ? (index + direction + tabs.length) % tabs.length :
      event.key === "Home" ? 0 : event.key === "End" ? tabs.length - 1 : null;
    if (next == null || busy) return;
    event.preventDefault();
    moveTab(tabs[next]);
    event.currentTarget.querySelectorAll('[role="tab"]')[next]?.focus({ preventScroll: true });
  };
  const submitPriorWorkout = (event) => {
    event.preventDefault();
    const date = new FormData(event.currentTarget).get("date");
    const kind = event.nativeEvent.submitter?.value;
    setRetroDate(date);
    if (kind === "strength") start(date);
    else if (kind === "walking" || kind === "swimming") openCardioForm(kind, date);
  };

  return <div ref={screenRef} style={{ display: "flex", flexDirection: "column", gap: 14, paddingTop: 4 }}>
    <div role="tablist" aria-label="אימונים" onKeyDown={navigateTabs} style={{ display: "grid", gridTemplateColumns: "repeat(3,1fr)", gap: 5, ...card, padding: 5 }}>
      {Object.entries(tabLabels).map(([key, label]) =>
        <button key={key} role="tab" aria-selected={activeTab === key} tabIndex={activeTab === key ? 0 : -1} disabled={busy} onClick={() => moveTab(key)}
          style={{ ...quiet, border: 0, background: activeTab === key ? "#1a332b" : "transparent", color: activeTab === key ? "#39e6b2" : "#a0ada7", paddingInline: 4 }}>{label}</button>)}
    </div>
    {message && <div role="status" style={{ color: message.includes("נכשל") || message.includes("צריך") || message.includes("השתנה") ? "#fb8b91" : "#8ff0ce", fontSize: 13, fontWeight: 700 }}>{message}</div>}
    {data.error && <div role="alert" style={{ ...card, color: "#fb8b91" }}>נתוני האימונים לא נטענו. בדוק את החיבור ואת מיגרציית האימונים. <button style={quiet} onClick={data.loadCatalog}>נסה שוב</button></div>}
    {data.loading && view === "plan" && !data.templates.length && <div role="status" style={muted}>טוען אימונים…</div>}

    {view === "plan" && !data.error && <>
      {data.open && <button disabled={busy} style={button} onClick={(event) => openSession(data.open.id, event.currentTarget)}>המשך אימון · {data.open.template_name}
        {data.detail?.session.id === data.open.id && <span> · {data.detail.sets.length} סטים נרשמו</span>}</button>}
      <div role="group" aria-label="תיעוד פעילות" style={controls}>
        <button style={{ ...quiet, flex: 1 }} disabled={busy} onClick={(event) => openCardioForm("walking", null, event.currentTarget)}>תיעוד הליכה</button>
        <button style={{ ...quiet, flex: 1 }} disabled={busy} onClick={(event) => openCardioForm("swimming", null, event.currentTarget)}>תיעוד שחייה</button>
      </div>
      <div style={controls}>
        {strengthTemplates.map((template) => <button key={template.id} onClick={() => setTemplateId(template.id)} aria-pressed={selected?.id === template.id}
          style={selected?.id === template.id ? button : quiet}>{template.name}</button>)}
      </div>
      {selected && <>
        <div style={{ ...card, borderColor: "#315747" }}>
          <div style={{ display: "flex", justifyContent: "space-between", gap: 8, alignItems: "center" }}><div><strong style={{ fontSize: 20 }}>{selected.name}</strong><div style={muted}>{selectedItems.length} תרגילים</div></div><button style={quiet} onClick={() => editTemplate(selected)}>עריכת תכנית</button></div>
          {!data.open && <button style={{ ...button, width: "100%", marginTop: 12 }} disabled={busy || !selectedItems.length}
            onClick={(event) => start(data.today, event.currentTarget)}>התחל אימון</button>}
        </div>
      </>}
      {selected ? <WorkoutMuscleGroups key={selected.id} groups={groupExercisesByMuscle(selectedItems, (item) => data.exercises.find((exercise) => exercise.id === item.exercise_id)?.muscle_group)}
          renderHeading={(item) => <span>{data.exercises.find((exercise) => exercise.id === item.exercise_id)?.name || "תרגיל בארכיון"}</span>}
          renderExercise={(item) => {
          const exercise = data.exercises.find((entry) => entry.id === item.exercise_id);
          const prior = last[item.id];
          return <div><div style={muted}>{item.target_sets.length} סטים · מנוחה {item.rest_seconds} שניות בין הסטים</div>
            <table aria-label={`סטים מתוכננים: ${exercise?.name || "תרגיל בארכיון"}`} style={{ width: "100%", tableLayout: "fixed", borderCollapse: "collapse", marginBlock: 12 }}>
              <thead><tr><th scope="col" style={{ ...setCell, ...muted, width: "20%" }}>סט</th><th scope="col" style={{ ...setCell, ...muted }}>ק״ג{exercise?.load_mode === "assisted" ? " סיוע" : ""}{exercise?.weight_basis === "per_hand" ? " לכל יד" : ""}</th><th scope="col" style={{ ...setCell, ...muted }}>חזרות{exercise?.reps_basis === "per_side" ? " לכל צד" : ""}</th></tr></thead>
              <tbody>{item.target_sets.map((target, index) => <tr key={index}><th scope="row" style={{ ...setCell, color: "#8ff0ce" }}>{index + 1}</th><td style={setCell}><bdi>{workoutLoadLabel(target.load_kg, exercise?.load_mode)}</bdi></td><td style={setCell}><bdi dir="ltr">{targetReps(target)}</bdi></td></tr>)}</tbody>
            </table>
            <div style={muted}>פעם קודמת: {prior?.length ? `${prior[0].performed_on} · ${prior.map((set) => `${set.load_kg ?? "משקל גוף"} × ${set.reps}`).join(" · ")}` : "אין תיעוד"}</div>
            <button style={{ ...quiet, marginTop: 10 }} onClick={() => editTemplate(selected, selectedItems.indexOf(item))}>ערוך סטים</button>
            {exercise && !exercise.archived_at && <button style={{ ...quiet, marginTop: 10 }} onClick={() => setExerciseEditor({ ...exercise, equipment: exercise.equipment || "", notes: exercise.notes || "", current: exercise })}>ערוך תרגיל: {exercise.name}</button>}
          </div>;
        }} /> : !data.loading && <div style={{ ...card, ...muted }}>אין תכנית כוח. אפשר ליצור תכנית ולהוסיף לה תרגילים.</div>}
      <div style={controls}>
        <button style={quiet} onClick={() => editTemplate(null)}>+ יצירת תכנית כוח</button>
        <button style={quiet} onClick={() => setExerciseEditor(blankExercise())}>+ תרגיל אישי</button>
      </div>
    </>}

    <div hidden={view !== "history"}>
      <WorkoutHistory active={view === "history"} data={data} revision={historyRevision} onOpen={openSession}
        onRecord={(event) => {
          if (lock.current) return;
          rememberOrigin("history", event.currentTarget);
          setRetroDate(shiftDate(data.today, -1));
          setMessage("");
          go("retro");
        }} />
    </div>

    <div hidden={view !== "progress"}>
      <WorkoutProgress active={view === "progress"} data={data} templates={strengthTemplates} onOpen={openSession}
        onSaveGoal={(goal) => run(() => data.setWeeklyGoal(goal), "היעד נשמר")} />
    </div>

    {view === "retro" && <section style={stack} aria-label="תיעוד אימון קודם">
      <button data-workout-back style={{ ...quiet, justifySelf: "start" }} onClick={back}>{backLabel}</button>
      <form style={{ ...card, ...stack }} onSubmit={submitPriorWorkout}>
        <h2 style={{ margin: 0 }}>תיעוד אימון קודם</h2>
        <label style={muted}>תאריך האימון<input name="date" required type="date" style={input} value={retroDate} max={data.today}
          onChange={(event) => setRetroDate(event.target.value)} /></label>
        <div style={controls}>
          <button type="submit" value="walking" style={quiet} disabled={busy}>תיעוד הליכה</button>
          <button type="submit" value="swimming" style={quiet} disabled={busy}>תיעוד שחייה</button>
        </div>
        <label style={muted}>תכנית כוח<select style={input} value={selected?.id || ""} onChange={(event) => setTemplateId(event.target.value)}>
          {!selected && <option value="">אין תכניות כוח</option>}
          {strengthTemplates.map((item) => <option key={item.id} value={item.id}>{item.name}</option>)}
        </select></label>
        {data.open ? <div style={muted}>יש אימון כוח פתוח. אפשר להמשיך אותו מהתכנית.</div> :
          <button type="submit" value="strength" style={button} disabled={busy || !selectedItems.length}>תיעוד אימון כוח</button>}
      </form>
    </section>}

    {view === "strength-detail" && detail && <StrengthDetails key={detail.session.id} detail={detail} initialExerciseId={focusedExercise}
      onBack={back} backLabel={backLabel} onEdit={(id) => { setFocusedExercise(id); rememberDetails("strength-edit"); }} />}

    {(view === "session" || view === "strength-edit") && detail && <WorkoutSession key={detail.session.id}
      data={data} busy={busy} run={run} onConfirm={onConfirm} initialExerciseId={view === "strength-edit" ? focusedExercise : null}
      backLabel={view === "strength-edit" ? "חזרה לפרטי האימון" : backLabel}
      onBack={() => {
        if (view === "strength-edit") {
          setHistoryRevision((value) => value + 1);
          backToDetails("strength-detail");
        } else back();
      }}
      onFinish={async (partial) => {
        const result = await run(() => data.finishSession(detail.session, partial), "האימון נשמר");
        if (!result || result.error) return "סיום האימון נכשל. נסה שוב.";
        localStorage.removeItem(`workout-timer:${data.userId}:${detail.session.id}`);
        savedHistory("האימון נשמר");
      }} />}

    {view === "swimming-detail" && detail && <SwimmingDetails detail={detail} onBack={back} backLabel={backLabel}
      onEdit={() => rememberDetails("swimming-edit")} />}
    {(view === "swimming" || view === "swimming-edit") && <SwimmingSession key={`${view}-${swimEditorKey}`}
      detail={view === "swimming-edit" ? detail : null} userId={data.userId} initialDate={formDate}
      onSave={data.saveSwim} onFindExisting={data.findSwimOnDate} onOpenExisting={openSession} onConfirm={onConfirm}
      onReload={async (id) => {
        const result = await run(() => data.loadSession(id), "", "טעינת האימון נכשלה. נסה שוב.");
        if (result && !result.error) setSwimEditorKey((value) => value + 1);
      }}
      onBack={() => view === "swimming-edit" ? backToDetails("swimming-detail") : formDate ? go("retro") : back()}
      onSaved={() => {
        if (view === "swimming") savedHistory("אימון השחייה נשמר");
        else {
          setHistoryRevision((value) => value + 1);
          backToDetails("swimming-detail");
          setMessage("אימון השחייה נשמר");
        }
      }} />}

    {view === "walking" && <WalkingSession userId={data.userId} initialDate={formDate || data.today} onSave={data.saveWalk}
      onBack={() => formDate ? go("retro") : back()} onSaved={() => savedHistory("ההליכה נשמרה")} />}
    {view === "walking-detail" && detail && <WalkingDetails detail={detail} onBack={back} backLabel={backLabel} />}

    {exerciseEditor && <div data-workout-editor onKeyDown={closeEditor} role="dialog" aria-modal="true" aria-label="עריכת תרגיל" style={{ ...card, position: "fixed", inset: "8% max(12px, calc((100vw - 456px)/2)) 8%", zIndex: 50, overflowY: "auto", boxShadow: "0 0 0 100vmax rgba(0,0,0,.7)" }}>
      <div style={editorHeader}>
        <h2 style={{ margin: 0 }}>{exerciseEditor.current ? "עריכת תרגיל" : "תרגיל חדש"}</h2>
        <button style={quiet} disabled={busy} onClick={() => setExerciseEditor(null)}>סגור</button>
      </div>
      {message && <div role="status" style={{ color: "#fb8b91" }}>{message}</div>}
      <WorkoutExerciseFields value={exerciseEditor} onChange={(patch) => setExerciseEditor((old) => ({ ...old, ...patch }))} />
      {exerciseEditor.current && <button style={{ ...quiet, color: "#fb8b91", marginTop: 16 }} onClick={() => onConfirm({ title: "העברת תרגיל לארכיון", body: "התיעוד הקודם יישאר זמין בהיסטוריה.", confirmLabel: "העבר לארכיון", onConfirm: async () => { const result = await data.archiveExercise(exerciseEditor.current); if (!result.error) setExerciseEditor(null); return result.error ? "הפעולה נכשלה" : ""; } })}>העבר לארכיון</button>}
      <div style={editorFooter}><button style={button} disabled={busy} onClick={saveExercise}>שמור תרגיל</button></div>
    </div>}

    {templateEditor && <div data-workout-editor onKeyDown={closeEditor} role="dialog" aria-modal="true" aria-label={templateEditor.focusIndex != null ? "עריכת סטים" : templateEditor.current ? "עריכת תכנית" : "יצירת תכנית כוח"} style={{ ...card, position: "fixed", inset: "5% max(12px, calc((100vw - 456px)/2)) 5%", zIndex: 50, overflowY: "auto", boxShadow: "0 0 0 100vmax rgba(0,0,0,.7)" }}>
      <div style={editorHeader}>
        <h2 style={{ margin: 0 }}>{templateEditor.focusIndex != null ? "עריכת סטים" : templateEditor.current ? "עריכת תכנית" : "יצירת תכנית כוח"}</h2>
        <button style={quiet} disabled={busy} onClick={() => setTemplateEditor(null)}>סגור</button>
      </div>
      {message && <div role="status" style={{ color: "#fb8b91" }}>{message}</div>}
      <div hidden={templateEditor.focusIndex != null}>
      <label style={muted}>שם האימון<input style={input} value={templateEditor.name} onChange={(event) => setTemplateEditor((old) => ({ ...old, name: event.target.value }))} placeholder="למשל A — פלג גוף עליון" /></label>
      <label style={{ ...muted, display: "block", marginTop: 10 }}>יום מועדף<select style={input} value={templateEditor.preferred_day ?? ""} onChange={(event) => setTemplateEditor((old) => ({ ...old, preferred_day: event.target.value === "" ? null : Number(event.target.value) }))}><option value="">ללא יום קבוע</option>{["ראשון", "שני", "שלישי", "רביעי", "חמישי", "שישי", "שבת"].map((day, index) => <option key={day} value={index}>{day}</option>)}</select></label>
      </div>
      {templateEditor.items.map((item, index) => {
        if (templateEditor.focusIndex != null && templateEditor.focusIndex !== index) return null;
        const exercise = data.exercises.find((entry) => entry.id === item.exercise_id);
        return <div key={`${item.exercise_id}-${index}`} style={{ ...card, marginTop: 10, padding: 12 }}>
        <strong>{exercise?.name || "תרגיל בארכיון"}</strong>
        <div style={muted}>{exercise?.load_mode === "bodyweight" ? "משקל גוף · אפשר להשאיר את המשקל ריק" : exercise?.load_mode === "assisted" ? "המשקל מציין את הסיוע בק״ג" : "משקל בק״ג"}{exercise?.weight_basis === "per_hand" ? " · לכל יד" : ""}{exercise?.reps_basis === "per_side" ? " · חזרות לכל צד" : ""}</div>
        {templateEditor.focusIndex == null && <div style={{ display: "flex", gap: 6, marginTop: 6 }}><button aria-label={`העבר את ${exercise?.name || "התרגיל"} למעלה`} style={quiet} disabled={index === 0} onClick={() => setTemplateEditor((old) => { const items = [...old.items]; [items[index - 1], items[index]] = [items[index], items[index - 1]]; return { ...old, items }; })}>↑</button><button aria-label={`העבר את ${exercise?.name || "התרגיל"} למטה`} style={quiet} disabled={index === templateEditor.items.length - 1} onClick={() => setTemplateEditor((old) => { const items = [...old.items]; [items[index + 1], items[index]] = [items[index], items[index + 1]]; return { ...old, items }; })}>↓</button><button style={quiet} onClick={() => setTemplateEditor((old) => ({ ...old, items: old.items.filter((_, i) => i !== index) }))}>הסר</button></div>}
        {item.target_sets.map((target, targetIndex) => {
          const range = target.reps_range ?? (target.reps_min !== target.reps_max);
          return <fieldset key={targetIndex} style={{ border: "1px solid #27302c", borderRadius: 12, padding: 10, margin: "12px 0 0", minWidth: 0 }}>
            <legend style={{ color: "#8ff0ce", fontWeight: 700 }}>סט {targetIndex + 1}</legend>
            <div style={{ display: "grid", gridTemplateColumns: "minmax(0,1fr) minmax(0,1fr)", gap: 8 }}>
              <label style={muted}>ק״ג<input dir="ltr" style={input} type="number" inputMode="decimal" min="0" step="any" placeholder={workoutLoadLabel(null, exercise?.load_mode)} value={target.load_kg ?? ""} onChange={(event) => updateTarget(index, targetIndex, { load_kg: event.target.value === "" ? null : Number(event.target.value) })} /></label>
              <label style={muted}>{range ? "חזרות מ־" : "חזרות"}<input dir="ltr" style={input} type="number" inputMode="numeric" min="1" step="1" value={target.reps_min ?? ""} onChange={(event) => updateTarget(index, targetIndex, { reps_min: Number(event.target.value), ...(!range ? { reps_max: Number(event.target.value) } : {}) })} /></label>
              {range && <label style={{ ...muted, gridColumn: 2 }}>חזרות עד<input dir="ltr" style={input} type="number" inputMode="numeric" min={target.reps_min || 1} step="1" value={target.reps_max ?? ""} onChange={(event) => updateTarget(index, targetIndex, { reps_max: Number(event.target.value) })} /></label>}
            </div>
            <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center", gap: 8, marginTop: 7 }}>
              <label style={{ ...muted, display: "flex", alignItems: "center", gap: 5, minHeight: 44 }}><input type="checkbox" checked={range} onChange={(event) => updateTarget(index, targetIndex, { reps_range: event.target.checked, ...(!event.target.checked ? { reps_max: target.reps_min } : {}) })} />טווח חזרות</label>
              <button style={{ ...quiet, paddingInline: 8 }} disabled={item.target_sets.length === 1} aria-label={`הסר סט ${targetIndex + 1}`} onClick={() => updateItem(index, { target_sets: item.target_sets.filter((_, i) => i !== targetIndex) })}>הסר</button>
            </div>
          </fieldset>;
        })}
        <button style={{ ...quiet, marginTop: 7, width: "100%" }} disabled={item.target_sets.length >= 20} onClick={() => updateItem(index, { target_sets: [...item.target_sets, ...defaultTargets()] })}>+ הוסף סט</button>
        <label style={{ ...muted, display: "block", marginTop: 7 }}>מנוחה בשניות<input dir="ltr" style={input} type="number" inputMode="numeric" min="0" max="3600" value={item.rest_seconds} onChange={(event) => updateItem(index, { rest_seconds: Number(event.target.value) })} /></label>
      </div>;
      })}
      {templateEditor.focusIndex == null && <label style={{ ...muted, display: "block", marginTop: 12 }}>הוסף תרגיל קיים<select style={input} value="" onChange={(event) => { if (event.target.value) setTemplateEditor((old) => ({ ...old, items: [...old.items, { exercise_id: event.target.value, target_sets: defaultTargets(), rest_seconds: 60, notes: "" }] })); }}><option value="">בחר תרגיל</option>{data.exercises.filter((exercise) => !exercise.archived_at).map((exercise) => <option key={exercise.id} value={exercise.id}>{exercise.name}</option>)}</select></label>}
      {templateEditor.current && templateEditor.focusIndex == null && <button style={{ ...quiet, color: "#fb8b91", marginTop: 16 }} onClick={() => onConfirm({ title: "העברת אימון לארכיון", body: "האימונים שבוצעו יישארו בהיסטוריה.", confirmLabel: "העבר לארכיון", onConfirm: async () => { const result = await data.archiveTemplate(templateEditor.current); if (!result.error) { setTemplateEditor(null); setTemplateId(""); } return result.error ? "הפעולה נכשלה" : ""; } })}>העבר לארכיון</button>}
      <div style={editorFooter}><button style={button} disabled={busy} onClick={saveTemplate}>{templateEditor.focusIndex != null ? "שמור סטים" : "שמור תכנית"}</button></div>
    </div>}
  </div>;
}
