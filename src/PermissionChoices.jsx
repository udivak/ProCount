const groups = [
  ["פעולות ביומן", [["water","הוספת מים"],["meals","הוספת ארוחות ומחיקת פריטי מזון באישור"],["workouts","הוספת אימונים שבוצעו"]]],
  ["ניהול מאגרים", [["food_catalog","הוספת מאכלים לקטלוג"],["workout_catalog","ניהול תרגילים ותבניות אימון"]]],
  ["עדכון אימונים", [["workout_edit","תיקון, ביטול ושחזור אימונים"]]],
];

export default function PermissionChoices({ values, disabled, onChange }) {
  return groups.map(([title, choices]) => <fieldset key={title} disabled={disabled} style={{border:0, borderTop:"1px solid #344239", margin:"12px 0 0", padding:0}}>
    <legend style={{color:"#a2b1a8", fontSize:14}}>{title}</legend>
    {choices.map(([key, label]) => <label key={key} style={{display:"flex", alignItems:"center", minHeight:44, gap:10}}>
      <input type="checkbox" checked={!!values[key]} onChange={event => onChange(key, event.target.checked)}
        style={{appearance:"auto", WebkitAppearance:"checkbox", accentColor:"var(--pc-protein)", width:22, height:22, margin:0}} />{label}
    </label>)}
  </fieldset>);
}
