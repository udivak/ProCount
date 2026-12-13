import { useEffect, useState } from "react";
import { workoutDateLabel } from "../lib/date.js";
import { groupExercisesByMuscle, targetReps } from "../lib/workout.js";
import { workoutPerformance } from "../lib/workout-reading.js";
import { button, card, controls, input, muted, quiet, rowButton, setCell, stack } from "./workoutStyles.js";

function PlanSets({ item, exercise, data, onEditSets, onEditExercise }) {
  const [result, setResult] = useState(null);
  const [retry, setRetry] = useState(0);
  useEffect(() => {
    let active = true;
    data.loadPlanPrevious(item.exercise_id, data.today).then((response) => {
      if (active) setResult(response);
    }).catch(() => { if (active) setResult({ error: true }); });
    return () => { active = false; };
  }, [item.exercise_id, data.today, retry]);

  const prior = result?.data;
  const byPosition = new Map(prior?.sets.map((set) => [set.position, set]));
  const positions = [...new Set([...item.target_sets.keys(), ...byPosition.keys()])].sort((a, b) => a - b);

  return <div style={{ padding: "0 12px 12px", ...stack }}>
    <div style={muted}>מנוחה {item.rest_seconds} שניות בין הסטים</div>
    {!result && <div role="status" style={muted}>טוען ביצוע קודם…</div>}
    {result?.error && <div role="alert" style={muted}>טעינת הביצוע הקודם נכשלה. <button type="button" style={quiet}
      onClick={() => { setResult(null); setRetry((value) => value + 1); }}>נסה שוב</button></div>}
    <table aria-label={`יעד וביצוע קודם לתרגיל ${exercise?.name || "בארכיון"}`}
      style={{ width: "100%", tableLayout: "fixed", borderCollapse: "collapse", fontSize: 14 }}>
      <thead><tr>
        <th scope="col" style={{ ...setCell, ...muted, width: "14%" }}>סט</th>
        <th scope="col" style={{ ...setCell, ...muted }}>יעד</th>
        <th scope="col" style={{ ...setCell, ...muted }}>ביצוע קודם{prior && <time dateTime={prior.date} style={{ display: "block" }}>{workoutDateLabel(prior.date)}</time>}</th>
      </tr></thead>
      <tbody>{positions.map((position) => {
        const target = item.target_sets[position];
        const set = byPosition.get(position);
        return <tr key={position}>
          <th scope="row" style={setCell}>{position + 1}</th>
          <td style={setCell}>{target ? workoutPerformance(targetReps(target), target.load_kg, exercise || {}) : "—"}</td>
          <td style={setCell}>{set ? workoutPerformance(set.reps, set.load_kg, prior) : result && !result.error ? "אין ביצוע קודם" : "—"}</td>
        </tr>;
      })}</tbody>
    </table>
    <div style={controls}>
      <button style={quiet} onClick={onEditSets}>ערוך סטים</button>
      {exercise && !exercise.archived_at && <button style={quiet} onClick={() => onEditExercise(exercise)}>ערוך תרגיל</button>}
    </div>
  </div>;
}

export default function WorkoutPlan({ data, busy, templates, selected, items, settings, onSettings, onSelect,
  onStart, onResume, onCardio, onEditTemplate, onEditExercise, onNewExercise }) {
  const [manageExerciseId, setManageExerciseId] = useState("");
  const { grouped = false, choosePlan = false, itemId, groupName } = settings;
  const exercises = new Map(data.exercises.map((exercise) => [exercise.id, exercise]));
  const groups = groupExercisesByMuscle(items, (item) => exercises.get(item.exercise_id)?.muscle_group);
  const manageExercise = exercises.get(manageExerciseId);
  const planName = (selected?.name || "").replace(/^אימון\s+/, "");

  const renderItem = (item) => {
    const exercise = exercises.get(item.exercise_id);
    const open = itemId === item.id;
    return <section key={item.id} style={{ ...card, padding: 0 }}>
      <button data-workout-focus={`plan-exercise-${item.id}`} style={{ ...rowButton, border: 0, padding: "10px 12px" }}
        aria-expanded={open} aria-controls={`plan-exercise-${item.id}`}
        onClick={() => onSettings({ ...settings, itemId: open ? null : item.id })}>
        <span>{exercise?.name || "תרגיל בארכיון"}</span><span aria-hidden="true">{open ? "▾" : "◂"}</span>
      </button>
      <div id={`plan-exercise-${item.id}`} hidden={!open}>
        {open && <PlanSets item={item} exercise={exercise} data={data}
          onEditSets={() => onEditTemplate(selected, items.indexOf(item))} onEditExercise={onEditExercise} />}
      </div>
    </section>;
  };

  return <>
    {(selected || data.open) && <section style={{ ...card, ...stack, borderColor: "#315747" }}>
      {data.open && <button data-workout-focus="plan-start" disabled={busy} style={button}
        onClick={(event) => onResume(data.open.id, event.currentTarget)}>המשך אימון · {data.open.template_name}</button>}
      {selected && <>
        <div style={{ ...controls, alignItems: "center", justifyContent: "space-between" }}>
          <div><h2 style={{ margin: 0, fontSize: 20 }}>{selected.name}</h2>
            <div style={muted}>{items.length === 1 ? "תרגיל אחד" : `${items.length} תרגילים`}</div></div>
          {templates.length > 1 && <button data-workout-focus="plan-choose" style={quiet} aria-expanded={choosePlan} aria-controls="workout-plan-picker"
            onClick={() => onSettings({ ...settings, choosePlan: !choosePlan })}>החלף תכנית</button>}
        </div>
        <div id="workout-plan-picker" hidden={!choosePlan}>
          <div style={controls}>{templates.map((template) => <button key={template.id} aria-pressed={selected.id === template.id}
            style={selected.id === template.id ? button : quiet} onClick={() => {
              onSelect(template.id);
              onSettings({ ...settings, itemId: null, groupName: null, choosePlan: false });
            }}>{template.name}</button>)}</div>
        </div>
        {!data.open && <button data-workout-focus="plan-start" style={button} disabled={busy || !items.length}
          onClick={(event) => onStart(data.today, event.currentTarget)}>התחל אימון {planName}</button>}
      </>}
    </section>}
    <div role="group" aria-label="תיעוד פעילות" style={controls}>
      <button data-workout-focus="plan-walking" style={{ ...quiet, flex: 1 }} disabled={busy} onClick={(event) => onCardio("walking", null, event.currentTarget)}>תיעוד הליכה</button>
      <button data-workout-focus="plan-swimming" style={{ ...quiet, flex: 1 }} disabled={busy} onClick={(event) => onCardio("swimming", null, event.currentTarget)}>תיעוד שחייה</button>
    </div>
    {selected ? <section aria-label="התרגילים בתכנית" style={stack}>
      <div style={{ ...controls, alignItems: "center", justifyContent: "space-between" }}>
        <h3 style={{ margin: 0 }}>סדר התרגילים</h3>
        <button data-workout-focus="plan-group" style={quiet} aria-describedby="plan-order"
          onClick={() => onSettings({ ...settings, grouped: !grouped, groupName: groups.find((group) => group.items.some((item) => item.id === itemId))?.name })}>{grouped ? "הצג לפי סדר התכנית" : "קבץ לפי שריר"}</button>
      </div>
      <div role="status" id="plan-order" style={muted}>{grouped ? "התצוגה מקובצת לפי שריר" : "התצוגה לפי סדר התכנית"}</div>
      {!items.length && <div style={muted}>אין תרגילים בתכנית הזאת.</div>}
      {grouped ? groups.map((group, index) => {
        const open = groupName === group.name;
        return <section key={group.name} style={{ ...card, padding: 0 }}>
          <button data-workout-focus={`plan-group-${index}`} style={rowButton} aria-expanded={open} aria-controls={`plan-muscle-${index}`}
            onClick={() => onSettings({ ...settings, groupName: open ? null : group.name, itemId: null })}>
            <span>{group.name}<small style={{ ...muted, display: "block" }}>{group.items.length === 1 ? "תרגיל אחד" : `${group.items.length} תרגילים`}</small></span>
            <span aria-hidden="true">{open ? "▾" : "◂"}</span>
          </button>
          <div id={`plan-muscle-${index}`} hidden={!open}>
            {open && <div style={{ ...stack, padding: 8 }}>{group.items.map(renderItem)}</div>}
          </div>
        </section>;
      }) : <ol style={{ ...stack, margin: 0, paddingInlineStart: 26 }}>
        {items.map((item) => <li key={item.id}>{renderItem(item)}</li>)}
      </ol>}
    </section> : !data.loading && data.loaded && <div style={{ ...card, ...muted }}>אין תכנית כוח. אפשר ליצור תכנית ולהוסיף לה תרגילים.</div>}
    <details style={card}>
      <summary data-workout-focus="plan-management" style={{ cursor: "pointer", paddingBlock: 8 }}>ניהול תכניות ותרגילים</summary>
      <div style={stack}>
        <div style={controls}>
          {selected && <button style={quiet} onClick={() => onEditTemplate(selected)}>עריכת תכנית</button>}
          <button style={quiet} onClick={() => onEditTemplate(null)}>יצירת תכנית כוח</button>
          <button style={quiet} onClick={onNewExercise}>יצירת תרגיל אישי</button>
        </div>
        {data.exercises.some((exercise) => !exercise.archived_at) && <div style={{ ...controls, alignItems: "end" }}>
          <label style={{ ...muted, flex: "1 1 160px", minWidth: 0 }}>ניהול תרגיל קיים
            <select style={input} value={manageExerciseId} onChange={(event) => setManageExerciseId(event.target.value)}>
              <option value="">בחר תרגיל</option>
              {data.exercises.filter((exercise) => !exercise.archived_at).map((exercise) => <option key={exercise.id} value={exercise.id}>{exercise.name}</option>)}
            </select>
          </label>
          <button style={quiet} disabled={!manageExercise} onClick={() => onEditExercise(manageExercise)}>ערוך תרגיל</button>
        </div>}
      </div>
    </details>
  </>;
}
