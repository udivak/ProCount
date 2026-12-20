import test from "node:test";
import assert from "node:assert/strict";
import { defaults, israelTime, notificationsDue, isSchedule } from "./notifications.js";

const date="2026-12-20", id="11111111-1111-4111-8111-111111111111";
const prefs=defaults();
const due=(time,overrides={},settings=prefs)=>notificationsDue({date,time,settings,entries:[],sessions:[],templates:[], ...overrides});
test("Israel calendar crosses local midnight even with DST",()=>{
  assert.deepEqual(israelTime(new Date("2026-12-19T22:00Z")),{date,time:"00:00"});
  assert.equal(israelTime(new Date("2026-07-20T09:00Z")).time,"12:00");
});
test("water thresholds follow goal and ignore other dates",()=>{
  const entries=[{entry_kind:"water",water_ml:1000,eaten_on:date}];
  assert.equal(due("11:59").length,0);
  assert.equal(due("12:00",{entries}).length,0);
  assert.equal(due("17:00",{entries})[0].target,"water");
  assert.equal(due("17:00",{entries,waterGoal:1500}).length,0);
  assert.equal(due("12:00",{entries:[{...entries[0],eaten_on:"2026-12-19"}]}).length,1);
  assert.equal(due("12:00",{}, {...prefs,water:false}).length,0);
});
test("only an actual meal suppresses its reminder, protein uses current goal",()=>{
  const entries=[{entry_kind:"water",meal_type:"lunch",eaten_on:date},{eaten_on:date,meal_type:"snack",protein_g:150,calories:500}];
  assert.equal(due("15:00",{entries})[0].target,"lunch");
  assert.equal(due("19:00",{entries,goal:150}).length,0);
  assert.equal(due("19:00",{entries,goal:155}).length,1);
  entries.push({eaten_on:date,meal_type:"lunch",protein_g:0,calories:1});
  assert.equal(due("15:00",{entries}).length,0);
  assert.equal(due("15:00",{}, {...prefs,meals:false}).length,0);
  assert.equal(due("15:00",{}, {...prefs,lunch:false}).length,0);
  assert.match(due("22:00",{entries})[0].body,/501/);
  assert.match(due("22:00")[0].body,/לא נרש/);
});
test("workout rule requires an explicit weekday and active template; cancelled is eligible",()=>{
  const settings={...prefs,training:{[id]:{days:[0,2],time:"18:30"}}};
  const data={templates:[{id,name:"C"}]};
  assert.equal(due("18:30",data,settings).length,1);
  assert.equal(due("18:30",{...data,date:"2026-12-21"},settings).length,0);
  assert.equal(due("18:30",{},settings).length,0);
  for (const status of ["in_progress","completed","cancelled"]) {
    const sessions=[{performed_on:date,template_id:id,status}];
    assert.equal(due("18:30",{...data,sessions},settings).length,status==="cancelled"?1:0);
  }
  assert(isSchedule(settings));
  assert(!isSchedule({...settings,training:{bad:{days:[0],time:"10:00"}}}));
  assert(!isSchedule({...settings,times:{...prefs.times,protein:"25:00"}}));
  assert.equal(due("20:30",{}, {...prefs,times:{...prefs.times,protein:"20:30"}})[0].id,"protein");
});
