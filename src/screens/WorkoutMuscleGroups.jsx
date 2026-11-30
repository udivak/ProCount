import { useEffect, useId, useRef, useState } from "react";

export default function WorkoutMuscleGroups({ groups, renderHeading, renderExercise, summary, reveal }) {
  const [openGroup, setOpenGroup] = useState(null);
  const id = useId();
  useEffect(() => { if (reveal) setOpenGroup(reveal.group); }, [reveal]);

  return <div style={{ display: "flex", flexDirection: "column", gap: 12 }}>
    {groups.map((group, index) => {
      const open = openGroup === group.name;
      const panelId = `${id}-${index}`;
      return <section key={group.name} style={{ border: `1px solid ${open ? "#315747" : "#27302c"}`, borderRadius: 18, background: "#111512" }}>
        <button type="button" aria-expanded={open} aria-controls={panelId} onClick={() => setOpenGroup(open ? null : group.name)}
          style={{ display: "flex", alignItems: "center", justifyContent: "space-between", gap: 12, width: "100%", minHeight: 56, padding: "12px 16px", border: 0, borderRadius: 18, background: "transparent", color: open ? "#8ff0ce" : "#f4f7f6", font: "700 16px Heebo, sans-serif", textAlign: "right", cursor: "pointer" }}>
          <span><strong>{group.name}</strong><span style={{ display: "block", color: "#8a9994", fontSize: 12, fontWeight: 400 }}>{group.items.length === 1 ? "תרגיל אחד" : `${group.items.length} תרגילים`}{summary ? ` · ${summary(group.items)}` : ""}</span></span>
          <span aria-hidden="true" style={{ flexShrink: 0 }}>{open ? "▾" : "◂"}</span>
        </button>
        {/* Keep hidden content mounted so folding preserves drafts and pending saves. */}
        <div id={panelId} hidden={!open}>
          <div style={{ display: "flex", flexDirection: "column", gap: 8, padding: "0 12px 12px" }}>
            {group.items.map((item) => <ExerciseDrawer key={item.id} heading={renderHeading(item)}
              reveal={reveal?.id === item.id}>
              {renderExercise(item)}
            </ExerciseDrawer>)}
          </div>
        </div>
      </section>;
    })}
  </div>;
}

function ExerciseDrawer({ heading, reveal, children }) {
  const [open, setOpen] = useState(false);
  const id = useId();
  const trigger = useRef(null);
  const revealed = useRef(false);
  useEffect(() => { if (reveal) setOpen(true); }, [reveal]);
  useEffect(() => {
    if (!reveal || !open || revealed.current) return;
    revealed.current = true;
    trigger.current.focus({ preventScroll: true });
    trigger.current.scrollIntoView({ block: "nearest" });
  }, [reveal, open]);

  return <section style={{ border: "1px solid #27302c", borderRadius: 14, background: "#171b18" }}>
    <button ref={trigger} type="button" aria-controls={id} aria-expanded={open} onClick={() => setOpen(!open)}
      style={{ minHeight: 48, width: "100%", display: "flex", alignItems: "center", justifyContent: "space-between", gap: 10, padding: "9px 12px", border: 0, borderRadius: 14, background: "transparent", color: open ? "#8ff0ce" : "#f4f7f6", textAlign: "right", font: "700 15px Heebo, sans-serif", cursor: "pointer" }}>
      {heading}
      <span aria-hidden="true" style={{ flexShrink: 0 }}>{open ? "▾" : "◂"}</span>
    </button>
    <div id={id} hidden={!open} style={{ padding: "0 12px 12px" }}>{children}</div>
  </section>;
}
