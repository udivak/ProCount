import { dailyTotals, dailyWaterTotal, CALORIE_GOAL } from "./nutrition.js";

const meals = { breakfast: "בוקר", lunch: "צהריים", dinner: "ערב" };
const times = { first: "12:00", second: "17:00", protein: "19:00", breakfast: "10:00", lunch: "15:00", dinner: "21:00", summary: "22:00" };
export function defaults() {
  return { water:true, protein:true, meals:true, breakfast:true, lunch:true, dinner:true,
    workouts:true, summary:true, times:{ ...times }, training:{} };
}

const clock = new Intl.DateTimeFormat("en-GB", {
  timeZone:"Asia/Jerusalem", year:"numeric", month:"2-digit", day:"2-digit",
  hour:"2-digit", minute:"2-digit", hourCycle:"h23",
});
export function israelTime(now) {
  const {year,month,day,hour,minute} = Object.fromEntries(clock.formatToParts(now).map(p=>[p.type,p.value]));
  return {date:year+"-"+month+"-"+day, time:hour+":"+minute};
}
const validTime = value => typeof value === "string" && /^([01]\d|2[0-3]):[0-5]\d$/.test(value);
export function isSchedule(p) {
  return !!p && Object.keys(defaults()).every(k=>k==="times" || k==="training" || typeof p[k] === "boolean") &&
    Object.keys(times).every(k=>validTime(p.times?.[k])) &&
    !!p.training && typeof p.training==="object" && !Array.isArray(p.training) &&
    Object.entries(p.training).every(([id,row])=>/^[a-f0-9]{8}(-[a-f0-9]{4}){3}-[a-f0-9]{12}$/i.test(id) &&
      validTime(row?.time) && Array.isArray(row.days) && row.days.every(d=>Number.isInteger(d) && d>=0 && d<7));
}

export function notificationsDue({ date, time, settings:p, entries, sessions, templates, waterGoal=3000, goal=160 }) {
  if (!isSchedule(p)) return [];
  const result = [];
  const add = (id,target,body) => result.push({id,target,body});
  const {protein,calories,count} = dailyTotals(entries,date);
  const water = dailyWaterTotal(entries,date);
  const today = sessions.filter(s=>s.performed_on===date && s.status!=="cancelled");
  const weekday = new Date(date+"T12:00:00Z").getUTCDay();
  if (p.water) for (const [key,n] of [["first",1],["second",2]]) {
    if (p.times[key]===time && water*3 < n*waterGoal)
      add("water-"+key,"water",water ? `זמן לשתות מים. נרשמו ${water} מתוך ${waterGoal} מ״ל` : "זמן לשתות מים. עוד לא נרשמו מים היום");
  }
  if (p.protein && p.times.protein===time && protein<goal)
    add("protein","today",count ? `לפי היומן חסרים עוד ${Math.ceil(goal-protein)} גרם חלבון ליעד` : "עוד לא נרשם חלבון היום");
  if (p.meals) for (const [meal,name] of Object.entries(meals)) {
    if (p[meal] && p.times[meal]===time && !entries.some(e=>e.eaten_on===date && e.entry_kind!=="water" && e.meal_type===meal))
      add(meal,meal,`ארוחת ${name} עדיין לא נרשמה`);
  }
  if (p.workouts) for (const t of templates) {
    const rule = p.training[t.id];
    if (rule?.time===time && rule.days.includes(weekday) && !today.some(s=>s.template_id===t.id))
      add("workout-"+t.id,"workouts","תזכורת לאימון " + t.name);
  }
  if (p.summary && p.times.summary===time) {
    const food = count ? `חלבון ${Math.round(protein)}/${goal} ג׳ · ${Math.round(calories)}/${CALORIE_GOAL} קלוריות` : "לא נרשם אוכל";
    const drink = water ? `מים ${water}/${waterGoal} מ״ל` : "לא נרשמו מים";
    const done = today.filter(s=>s.status==="completed").length;
    const workout = [done && "אימונים שהושלמו " + done, today.some(s=>s.status==="in_progress") && "אימון פתוח"].filter(Boolean).join(" · ");
    add("summary","today",[food,drink,workout || "לא נרשם אימון"].join(" · "));
  }
  return result;
}
