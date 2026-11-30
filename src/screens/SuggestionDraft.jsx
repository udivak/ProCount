import { useEffect, useRef, useState } from "react";
import { saveSuggestedServings } from "../lib/write.js";
import { withSubmissionLock } from "../lib/submission.js";

const control = { minHeight: 44, padding: "8px 12px", borderRadius: 10, font: "inherit", color: "inherit", background: "#202c26", border: "1px solid #405148" };
export default function SuggestionDraft({ draft, onSave, onClose }) {
  const dialog = useRef(null), lock = useRef(false);
  const [rows, setRows] = useState(draft.rows);
  const [busy, setBusy] = useState(false);
  const [attempted, setAttempted] = useState(false);
  useEffect(() => {
    const node = dialog.current;
    node.showModal();
    return () => node.close();
  }, []);
  const edit = (id, changes) => setRows(current => current.map(row => row.id === id ? {...row, ...changes} : row));
  const submit = () => withSubmissionLock(lock, async () => {
    setBusy(true);
    const pending = await saveSuggestedServings(rows, row => onSave(row.food, Number(row.qty), draft.date, row.meal, row.id));
    setBusy(false);
    if (!pending.length) onClose();
    else { setRows(pending); setAttempted(true); }
  });
  return <dialog ref={dialog} aria-labelledby="suggestion-title" onCancel={e => { e.preventDefault(); if (!lock.current) onClose(); }}
    style={{ width:"min(92vw,420px)", background:"#111b15", color:"#f4f7f6", border:"1px solid #33463a", borderRadius:20, padding:20 }}>
    <h2 id="suggestion-title" style={{margin:0}}>רישום אכילה</h2><bdi>{draft.date}</bdi>
    {rows.map(row => <fieldset key={row.id} disabled={busy || attempted} style={{border:0, padding:"12px 0"}}>
      <legend>{row.food.name}</legend>
      <label>כמות ({row.food.unit || "מנות"}) <input style={{...control,width:75}} type="number" min="0.01" step="any" inputMode="decimal" value={row.qty} onChange={e => edit(row.id,{qty:e.target.value})} /></label>
      <label> ארוחה <select style={control} value={row.meal} onChange={e => edit(row.id,{meal:e.target.value})}>
        {Object.entries({breakfast:"בוקר",lunch:"צהריים",dinner:"ערב",snack:"נשנוש"}).map(([key,label]) => <option key={key} value={key}>{label}</option>)}
      </select></label>
      <div>{Math.round(row.food.protein_g * row.qty)} גרם חלבון · {Math.round(row.food.calories * row.qty)} קל׳</div>
    </fieldset>)}
    {attempted && <p role="alert">אושרו {draft.rows.length - rows.length} מתוך {draft.rows.length}. אפשר לנסות שוב את הפריטים המוצגים.</p>}
    <button style={{...control,background:"#39e6b2",color:"#082017"}} disabled={busy || rows.some(row => !Number.isFinite(Number(row.qty)) || Number(row.qty) <= 0)} onClick={submit}>{busy ? "שומר…" : attempted ? "נסה שוב" : "אישור רישום"}</button>{" "}
    <button style={control} disabled={busy} onClick={onClose}>{attempted ? "סגור" : "ביטול"}</button>
  </dialog>;
}
