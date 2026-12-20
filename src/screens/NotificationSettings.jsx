import { useState } from "react";
import { pushAvailability } from "../lib/push.js";
import { isSchedule } from "../lib/notifications.js";

const panel = {background:"#111512",border:"1px solid #27302c",borderRadius:16,padding:"0 14px"};
const row = {display:"flex", alignItems:"center", justifyContent:"space-between",gap:8,minHeight:48};
const note = {fontSize:13,color:"#b7c6bf",lineHeight:1.5,margin:"6px 0 12px"};
const action = {borderRadius:12,border:"1px solid #315747",background:"#17231e",color:"#9ef2d2",
  minHeight:44,font:"700 14px Heebo,sans-serif",cursor:"pointer",padding:"8px 12px"};
const primary = {...action,width:"100%",background:"#39e6b2",color:"#03120d"};
const weekdays = ["ראשון","שני","שלישי","רביעי","חמישי","שישי","שבת"];
const meals = [["breakfast","בוקר"],["lunch","צהריים"],["dinner","ערב"]];

function Toggle({label,on,change}) {
  return <button type="button" role="switch" aria-checked={on} onClick={()=>change(!on)}
    style={{...row,width:"100%",background:"none",border:0,padding:0,cursor:"pointer",font:"700 16px Heebo,sans-serif",color:"#f4f7f6"}}>
    {label}
    <span aria-hidden="true" style={{width:46,height:27,display:"flex",direction:"ltr",padding:3,
      justifyContent:on?"flex-end":"flex-start",borderRadius:16,background:on?"#39e6b2":"#48544f"}}>
      <span style={{width:21,height:21,borderRadius:"50%",background:on?"#062219":"#eee"}}/>
    </span>
  </button>;
}

function Time({title,value,change}) {
  return <label style={{...row,color:"#c6d4ce",fontSize:14}}>
    {title}
    <input type="time" dir="ltr" aria-label={title} value={value} onChange={e=>change(e.target.value)}
      style={{...action,padding:5,width:110,minWidth:0,colorScheme:"dark"}}/>
  </label>;
}

export default function NotificationSettings({api}) {
  const [open,setOpen] = useState(false);
  const [model,setModel] = useState(null);
  const [busy,setBusy] = useState(false);
  const [message,setMessage] = useState("");
  const [error,setError] = useState("");
  const [dirty,setDirty] = useState(false);
  const unavailable = pushAvailability();
  const run = async (job,success="")=>{
    if (busy) return;
    setBusy(true);
    setMessage("");
    setError("");
    try { await job(); setMessage(success); }
    catch (err) {
      setError(err.message==="denied" ? "נדרשת הרשאה לקבלת התראות." :
        err.context?.status===429 ? "אפשר לשלוח בדיקה אחת בדקה." :
        "הפעולה לא הושלמה. בדקו את החיבור ונסו שוב.");
    } finally {setBusy(false);}
  };
  const load = ()=>run(async()=>setModel(await api.load()));
  const p = model?.settings;
  const change = patch=>{
    setDirty(true);
    setMessage("");
    setError("");
    setModel({...model,settings:{...p,...patch}});
  };
  const toggle = (key,label)=><Toggle label={label} on={p[key]} change={on=>change({[key]:on})}/>;
  const time = (key,title)=><Time title={title} value={p.times[key]} change={value=>change({times:{...p.times,[key]:value}})}/>;
  return <section style={{...panel,marginTop:16}}>
    <button type="button" aria-expanded={open} onClick={()=>{
      setOpen(!open);
      if(!open && !model) load();
    }} style={{...row,width:"100%",background:"none",color:"#f4f7f6",font:"800 17px Heebo,sans-serif",border:0,padding:0,cursor:"pointer"}}>
      התראות <span aria-hidden="true" style={{color:"#39e6b2"}}>{open?"−":"+"}</span>
    </button>
    {open && <>
      <div style={note}>כל השעות לפי שעון ישראל</div>
      {unavailable && <p style={note}>{unavailable}</p>}
      {!model && !busy && <button style={action} onClick={load}>טעינה מחדש</button>}
      {model && <fieldset disabled={busy} style={{border:0,padding:0,margin:0,minWidth:0,opacity:busy ? 0.7 : 1}}>
        {!model.publicKey && <p style={note}>שירות ההתראות עדיין לא הוגדר.</p>}
        {model.device ? <>
          <div style={note}>המכשיר רשום להתראות</div>
          <div style={{display:"flex",gap:6,flexWrap:"wrap"}}>
            <button style={action} disabled={!!unavailable || !model.publicKey} onClick={()=>run(()=>api.test(model.device),"התראה נשלחה לבדיקה. בדקו את מסך הנעילה.")}>שליחת התראת בדיקה</button>
            <button style={action} onClick={()=>run(async()=>{
              await api.disable();
              setModel({...model,device:null});
            },"ההתראות כובו במכשיר")}>כיבוי במכשיר</button>
          </div>
        </> : <>
          <p style={note}>הפעלה תשמור את הבחירות. תוכן התזכורות והסיכום יכול להופיע במסך הנעילה.</p>
          <button style={primary} disabled={!!unavailable || !model.publicKey || !isSchedule(p)}
            onClick={()=>run(async()=>{
              const device = await api.enable(model.publicKey,p);
              setDirty(false);
              setModel({...model,device});
            },"המכשיר נרשם להתראות")}>הפעלת התראות במכשיר</button>
        </>}
        <div role="status" style={{...note,color:"#9ef2d2"}}>{message!=="ההגדרות נשמרו" && message}</div>
        {toggle("water","שתיית מים")}
        {p.water && <>{time("first","שליש מהיעד")}{time("second","שני שלישים מהיעד")}</>}
        {toggle("protein","השלמת חלבון")}
        {p.protein && time("protein","שעת תזכורת לחלבון")}
        {toggle("meals","תיעוד ארוחות")}
        {p.meals && meals.map(([key,name])=><div key={key} style={{paddingInlineStart:12}}>
          {toggle(key,"ארוחת "+name)}
          {p[key] && time(key,"שעת תזכורת ל"+name)}
        </div>)}
        {toggle("workouts","תזכורות אימון")}
        {p.workouts && <>
          <p style={note}>בחרו ימים ושעת תזכורת לכל אימון. בלי בחירת יום לא תישלח תזכורת.</p>
          {model.templates.map(({id,name})=>{
            const rule = p.training[id] || {days:[],time:"18:00"};
            const edit = patch=>change({training:{...p.training,[id]:{...rule,...patch}}});
            return <div key={id} style={{borderTop:"1px solid #27302c",paddingBlock:12}}>
              <strong>{name}</strong>
              <div style={{display:"grid",gridTemplateColumns:"repeat(7, minmax(0,1fr))",gap:3,marginBlock:8}}>
                {weekdays.map((day,i)=>{
                  const on = rule.days.includes(i);
                  return <button key={day} aria-label={name+" · יום "+day} aria-pressed={on}
                    style={{...action,padding:0,...(on?{background:"#39e6b2",color:"#03120d"}:{})}}
                    onClick={()=>edit({days:on?rule.days.filter(d=>d!==i):[...rule.days,i]})}>{"אבגדהוש"[i]}</button>;
                })}
              </div>
              {rule.days.length>0 && <Time title={"שעת אימון "+name} value={rule.time} change={time=>edit({time})}/>}
            </div>;
          })}
        </>}
        {toggle("summary","סיכום יומי")}
        {p.summary && time("summary","שעת סיכום יומי")}
        <div style={{paddingBlock:10,background:"#111512"}}>
          <button style={primary} disabled={!isSchedule(p)} onClick={()=>run(async()=>{
            await api.save(p);setDirty(false);
          },"ההגדרות נשמרו")}>שמירת הגדרות</button>
          <div style={note}>{!isSchedule(p)?"יש להשלים שעות תקינות":dirty?"יש שינויים שטרם נשמרו":message==="ההגדרות נשמרו"?message:""}</div>
        </div>
      </fieldset>}
      {busy && <p style={note}>מעדכן…</p>}
      {error && <p role="alert" style={{color:"#ff9b9b"}}>{error}</p>}
    </>}
  </section>;
}
