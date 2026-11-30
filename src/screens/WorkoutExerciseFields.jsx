const fields = [
  ["name", "שם התרגיל", 120], ["muscle_group", "קבוצת שרירים", 80], ["equipment", "ציוד"], ["notes", "דגשים"],
];
const choices = [
  ["load_mode", "סוג עומס", [["external", "משקל חיצוני"], ["bodyweight", "משקל גוף"], ["assisted", "סיוע"]]],
  ["weight_basis", "המשקל נרשם", [["total", "בסך הכול"], ["per_hand", "לכל יד"]]],
  ["reps_basis", "החזרות נרשמות", [["total", "בסך הכול"], ["per_side", "לכל צד"]]],
];
const labelStyle = { display: "block", marginBottom: 11, color: "#8a9994", fontSize: 13 };
const input = { width: "100%", minWidth: 0, minHeight: 44, border: "1px solid #354039", borderRadius: 11, background: "#171b18", color: "#f4f7f6", font: "700 15px Heebo, sans-serif", padding: "8px 11px" };

export const blankExercise = () => ({
  id: crypto.randomUUID(), name: "", muscle_group: "", equipment: "", load_mode: "external",
  weight_basis: "total", reps_basis: "total", notes: "",
});

export default function WorkoutExerciseFields({ value, onChange }) {
  return <>
    {fields.map(([key, label, maxLength]) => <label key={key} style={labelStyle}>{label}
      <input style={input} value={value[key]} maxLength={maxLength} onChange={(event) => onChange({ [key]: event.target.value })} />
    </label>)}
    {choices.map(([key, label, options]) => <label key={key} style={labelStyle}>{label}
      <select style={input} value={value[key]} onChange={(event) => onChange({ [key]: event.target.value })}>
        {options.map(([value, title]) => <option key={value} value={value}>{title}</option>)}
      </select>
    </label>)}
  </>;
}
