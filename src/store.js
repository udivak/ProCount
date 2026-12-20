import { currentSubscription, subscribe, setPushOwner } from "./lib/push.js";
import { defaults, isSchedule } from "./lib/notifications.js";
import { CHAT_ENTRY_FIELDS, sameChatContext, saveChatRows } from "./lib/chat.js";
import { createRefreshGuard } from "./lib/refresh.js";
import { readAll } from "./lib/pagination.js";
import { useCallback, useEffect, useRef, useState } from "react";
import { supabase, FUNCTIONS_URL } from "./lib/supabase.js";
import { todayLocal, shiftDate } from "./lib/date.js";
import { gramsPerServing } from "./lib/nutrition.js";
import { findExactFood, insertOrFind, nonNegativeNumber, saveLoggedFood } from "./lib/write.js";
import { reconcileDeletedRow } from "./lib/delete.js";
import { applyReturnedEntry, isValidEntryMealUpdate } from "./lib/meal.js";
import { confirmsWorkoutSet, setOutcome } from "./lib/workout.js";
import { defaultStrengthProgress } from "./lib/workout-reading.js";
import { trainingTrend, workoutTrendWindow } from "./lib/training-trends.js";
import { confirmsWalkSave } from "./lib/walking.js";

const WALK_DETAILS = "workout_walk_details(environment,distance_m,duration_seconds)";

export const RANGE_DAYS = 35; // trends and day navigation

// Central data layer: loads entries/foods/goal for the signed-in user and exposes
// mutations. Entry and food inserts return their explicit database outcome.
export function useData(session) {
  const [entries, setEntries] = useState([]); // last RANGE_DAYS, newest first
  const [foods, setFoods] = useState([]);
  const [proteinGoal, setGoalState] = useState(null);
  const goal = proteinGoal ?? 160;
  const [waterGoal, setWaterGoalState] = useState(3000);
  const [name, setNameState] = useState("");
  const [loading, setLoading] = useState(true);
  const [loadError, setLoadError] = useState(false);
  const [connectorPermissions, setConnectorPermissions] = useState([]);
  const loadConnectorPermissions = useCallback(async () => {
    const result = await supabase.rpc("connector_clients");
    if (!result.error) setConnectorPermissions(result.data || []);
    return result;
  }, []);
  const saveConnectorPermission = async (clientId, values) => {
    const result = await supabase.from("connector_permissions").upsert({ client_id: clientId, ...values }, { onConflict: "user_id,client_id" });
    if (!result.error) await loadConnectorPermissions();
    return result;
  };
  useEffect(() => { loadConnectorPermissions(); }, [loadConnectorPermissions]);
  const refreshGuard = useRef(createRefreshGuard());
  const [today, setToday] = useState(todayLocal);

  useEffect(() => {
    let timer;
    const syncDate = () => {
      clearTimeout(timer);
      const midnight = new Date();
      setToday(todayLocal(midnight));
      midnight.setHours(24, 0, 0, 0);
      timer = setTimeout(syncDate, Math.max(1, midnight.getTime() - Date.now()));
    };
    syncDate();
    window.addEventListener("focus", syncDate);
    document.addEventListener("visibilitychange", syncDate);
    return () => {
      clearTimeout(timer);
      window.removeEventListener("focus", syncDate);
      document.removeEventListener("visibilitychange", syncDate);
    };
  }, []);

  const loadJournal = useCallback(() => refreshGuard.current.readLatest(async () => {
    const since = shiftDate(today, 1 - RANGE_DAYS);
    const [nextEntries, nextFoods, profile] = await Promise.all([
      readAll(() => supabase.from("entries").select("*").gte("eaten_on", since)),
      readAll(() => supabase.from("foods").select("*")),
      supabase.from("profile").select("protein_goal_g, water_goal_ml, name").maybeSingle(),
    ]);
    if (profile.error) throw profile.error;
    return { nextEntries, nextFoods, profile: profile.data };
  }, ({ data, error }) => {
    if (!error) {
      const newestFirst = (a, b) => b.created_at.localeCompare(a.created_at) || a.id.localeCompare(b.id);
      setEntries(data.nextEntries.sort(newestFirst));
      setFoods(data.nextFoods.sort(newestFirst));
      const nextGoal = Number(data.profile?.protein_goal_g);
      setGoalState(Number.isFinite(nextGoal) && nextGoal > 0 ? nextGoal : null);
      setWaterGoalState(Number(data.profile?.water_goal_ml) > 0 ? Number(data.profile.water_goal_ml) : 3000);
      setNameState(data.profile?.name || "");
    }
    setLoadError(!!error);
    setLoading(false);
  }), [today, session.user.id]);

  const reloadJournal = loadJournal;

  useEffect(() => {
    const refresh = () => {
      if (document.visibilityState !== "hidden") reloadJournal();
    };
    loadJournal();
    window.addEventListener("focus", refresh);
    document.addEventListener("visibilitychange", refresh);
    return () => {
      refreshGuard.current.cancelRead();
      window.removeEventListener("focus", refresh);
      document.removeEventListener("visibilitychange", refresh);
    };
  }, [loadJournal, reloadJournal]);

  // date is the YYYY-MM-DD to log onto; defaults to today (retro entries pass a past day).
  const addEntry = useCallback(async (row, date) => {
    const result = await insertOrFind({
      row: { ...row, eaten_on: date || today },
      findById: (id) => supabase.from("entries").select().eq("id", id).maybeSingle(),
      insert: (entry) => supabase.from("entries").insert(entry).select().single(),
    });
    if (result.data) setEntries((cur) => cur.some((entry) => entry.id === result.data.id) ? cur : [result.data, ...cur]);
    return result;
  }, [today]);

  const addQuick = useCallback((food, qty = 1, date, mealType = "snack", entryId) => {
    const n = Number(qty); // servings; foods store per-1-serving macros
    const protein = nonNegativeNumber(food.protein_g);
    const calories = nonNegativeNumber(food.calories);
    if (!Number.isFinite(n) || n <= 0 || protein == null || calories == null || !entryId) return Promise.resolve(failedWrite());
    const perServingG = gramsPerServing(food.unit); // grams if the unit is gram-denominated, else null
    return addEntry({
      id: entryId,
      name: food.name,
      protein_g: protein * n,
      calories: calories * n,
      grams: perServingG != null ? perServingG * n : null,
      source: "saved",
      food_id: food.id,
      meal_type: mealType,
    }, date);
  }, [addEntry]);

  const addWater = useCallback((amount, date) => {
    const waterMl = Math.round(Number(amount));
    if (!(waterMl > 0)) return Promise.resolve({ data: null, error: new Error("invalid_water_amount") });
    return addEntry({
      id: crypto.randomUUID(),
      name: "מים",
      protein_g: 0,
      calories: 0,
      source: "manual",
      entry_kind: "water",
      water_ml: waterMl,
      meal_type: "snack",
    }, date);
  }, [addEntry]);

  const saveFood = useCallback(async ({ id, name, unit, protein, calories, isEdit = false }) => {
    const proteinG = nonNegativeNumber(protein);
    const calorieCount = nonNegativeNumber(calories);
    if (proteinG == null || calorieCount == null || !id) return failedWrite();
    const row = {
      id,
      name: (name || "").trim() || "מאכל",
      unit: (unit || "").trim() || null,
      protein_g: proteinG,
      calories: calorieCount,
    };
    const matchResult = (food) => isEdit
      ? { data: null, error: new Error("duplicate_food"), reused: false, conflict: true }
      : { data: food, error: null, reused: true };
    const matchingFood = findExactFood(foods, row, isEdit ? id : undefined);
    if (matchingFood) return matchResult(matchingFood);

    let freshCandidates;
    try {
      freshCandidates = await supabase.from("foods").select().eq("protein_g", proteinG).eq("calories", calorieCount);
    } catch (error) {
      return { data: null, error, reused: false };
    }
    if (freshCandidates.error) return { data: null, error: freshCandidates.error, reused: false };
    const freshMatch = findExactFood(freshCandidates.data || [], row, isEdit ? id : undefined);
    if (freshMatch) {
      if (!isEdit) setFoods((cur) => cur.some((food) => food.id === freshMatch.id) ? cur : [freshMatch, ...cur]);
      return matchResult(freshMatch);
    }
    const updated = isEdit ? await supabase.from("foods").update(row).eq("id", id).select().single() : null;
    const result = isEdit
      ? updated.data || updated.error ? updated : failedWrite()
      : await insertOrFind({
        row,
        findById: (foodId) => supabase.from("foods").select().eq("id", foodId).maybeSingle(),
        insert: (food) => supabase.from("foods").insert(food).select().single(),
      });
    if (result.data) setFoods((cur) => isEdit ? cur.map((food) => food.id === result.data.id ? result.data : food) : cur.some((food) => food.id === result.data.id) ? cur : [result.data, ...cur]);
    return result;
  }, [foods]);

  const addLogged = useCallback((values, date, mealType, source) => saveLoggedFood({ values, date, mealType, source, addEntry, saveFood }), [addEntry, saveFood]);

  const addManual = useCallback((values, date, mealType = "snack") => addLogged(values, date, mealType, "manual"), [addLogged]);
  const addAi = useCallback((values, date, mealType = "snack") => addLogged(values, date, mealType, "ai"), [addLogged]);

  const deleteEntry = useCallback(async (id) => {
    const index = entries.findIndex((entry) => entry.id === id);
    const snapshot = entries[index];
    if (!snapshot) return { data: null, error: new Error("missing_entry") };

    return reconcileDeletedRow({
      snapshot,
      remove: (entryId) => setEntries((current) => current.filter((entry) => entry.id !== entryId)),
      restore: (entry) => setEntries((current) => {
        if (current.some((existing) => existing.id === entry.id)) return current;
        const restoreAt = Math.min(index, current.length);
        return [...current.slice(0, restoreAt), entry, ...current.slice(restoreAt)];
      }),
      deleteRemote: (entryId) => supabase.from("entries").delete().eq("id", entryId).select().maybeSingle(),
      findById: (entryId) => supabase.from("entries").select().eq("id", entryId).maybeSingle(),
    });
  }, [entries]);

  const updateEntry = useCallback(async (id, patch, original = null) => {
    let result;
    try {
      let query = supabase.from("entries").update(patch).eq("id", id).eq("entry_kind", "food");
      if (original) {
        for (const field of Object.keys(patch)) {
          query = original[field] == null ? query.is(field, null) : query.eq(field, original[field]);
        }
      }
      result = await query.select().single();
    } catch (error) {
      result = { data: null, error };
    }
    if (original && !result?.data) {
      try {
        const readback = await supabase.from("entries").select().eq("id", id).eq("entry_kind", "food").maybeSingle();
        if (!readback.error && readback.data && Object.entries(patch).every(([field, value]) => readback.data[field] === value)) {
          result = readback;
        }
      } catch { /* Keep the write error so the user can retry. */ }
    }
    if (result?.error || !result?.data) return { data: null, error: result?.error || new Error("update_failed") };
    setEntries((current) => applyReturnedEntry(current, result));
    return { data: result.data, error: null };
  }, []);

  const updateEntryMeal = (id, mealType) => isValidEntryMealUpdate(id, mealType)
    ? updateEntry(id, { meal_type: mealType }) : Promise.resolve(failedWrite());

  const editFoodEntry = (entry, draft) => {
    const name = draft.name.trim();
    const protein_g = nonNegativeNumber(draft.protein_g);
    const calories = nonNegativeNumber(draft.calories);
    const grams = draft.grams.trim() === "" ? null : Number(draft.grams);
    if (!entry?.id || !name || !draft.protein_g.trim() || !draft.calories.trim() ||
        protein_g == null || calories == null || (grams != null && (!Number.isFinite(grams) || grams < 0))) {
      return Promise.resolve(failedWrite());
    }
    const patch = Object.fromEntries(Object.entries({ name, protein_g, calories, grams })
      .filter(([field, value]) => value !== entry[field]));
    return Object.keys(patch).length ? updateEntry(entry.id, patch, entry) : Promise.resolve({ data: entry, error: null });
  };

  const deleteFood = useCallback(async (id) => {
    setFoods((cur) => cur.filter((f) => f.id !== id));
    await supabase.from("foods").delete().eq("id", id);
  }, []);

  const setGoal = useCallback(async (g) => {
    setGoalState(g);
    await supabase.from("profile").upsert({ protein_goal_g: g }, { onConflict: "user_id" });
  }, []);

  const setWaterGoal = useCallback(async (ml) => {
    const value = Math.round(Number(ml));
    if (!(value > 0)) return;
    setWaterGoalState(value);
    await supabase.from("profile").upsert({ water_goal_ml: value }, { onConflict: "user_id" });
  }, []);

  const setName = useCallback(async (n) => {
    const v = (n || "").trim();
    setNameState(v);
    await supabase.from("profile").upsert({ name: v || null }, { onConflict: "user_id" });
  }, []);

  // Compress client-side then POST to the edge function. Returns { estimate } or { error }.
  const analyzePhoto = useCallback(async (file, guidance = "") => {
    const image = await compressToBase64(file);
    const res = await fetch(`${FUNCTIONS_URL}/analyze-food-photo`, {
      method: "POST",
      headers: { "content-type": "application/json", Authorization: `Bearer ${session.access_token}` },
      body: JSON.stringify({ image, mediaType: "image/jpeg", guidance }),
    });
    const body = await res.json().catch(() => ({}));
    if (!res.ok) return { error: body.error || "error", status: res.status };
    return { estimate: body };
  }, [session]);

  const estimateFoodNutrition = useCallback(async (foodName, unit, quantity = 1, totalGrams = null) => {
    const res = await fetch(`${FUNCTIONS_URL}/analyze-food-photo`, {
      method: "POST",
      headers: { "content-type": "application/json", Authorization: `Bearer ${session.access_token}` },
      body: JSON.stringify({
        mode: "text",
        foodName: String(foodName ?? "").trim(),
        unit: String(unit ?? "").trim(),
        quantity,
        totalGrams,
      }),
    });
    const body = await res.json().catch(() => ({}));
    if (!res.ok) return { error: body.error || "error", status: res.status };
    return { estimate: body };
  }, [session]);

  const estimateMealNutrition = useCallback(async (items) => {
    const endpoint = import.meta.env.VITE_MEAL_ESTIMATE_URL || `${FUNCTIONS_URL}/analyze-food-photo`;
    const res = await fetch(endpoint, {
      method: "POST",
      headers: { "content-type": "application/json", Authorization: `Bearer ${session.access_token}` },
      body: JSON.stringify({ mode: "meal", items }),
    });
    const body = await res.json().catch(() => ({}));
    if (!res.ok) return { error: body.error || "error" };
    if (![body.protein_g, body.calories].every((value) => typeof value === "number" && Number.isFinite(value) && value >= 0)) return { error: "error" };
    return { estimate: body };
  }, [session]);

  const readChatDays = useCallback(async (dates) => {
    try {
      const result = await supabase.from("entries").select(CHAT_ENTRY_FIELDS, {count:"exact"}).in("eaten_on", dates).limit(1001);
      if (result.error || !result.data || !Number.isInteger(result.count) || result.count > 1000 || result.data.length !== result.count) return {error: "context_unavailable"};
      return {data:result.data};
    } catch { return {error:"context_unavailable"}; }
  }, []);

  const applyChatRow = useCallback((row) => {
    setEntries(current => [row, ...current.filter(entry => entry.id !== row.id)]);
  }, []);

  const addChatEntries = useCallback(async (rows, contextRows, allRows = rows) => {
    const dates = [...new Set(allRows.map(r => r.eaten_on))];
    const fresh = await readChatDays(dates);
    if (fresh.error) return {error:fresh.error};
    if (!sameChatContext(contextRows.filter(r => dates.includes(r.eaten_on)), fresh.data, allRows.map(r => r.id))) {
      return {error:"context_changed", contextRows:fresh.data};
    }
    return saveChatRows(rows, addEntry, id => supabase.from("entries").select(CHAT_ENTRY_FIELDS).eq("id", id).maybeSingle(), applyChatRow);
  }, [addEntry, readChatDays, applyChatRow]);

  const inspectChatRows = useCallback((rows) => {
    const find = id => supabase.from("entries").select(CHAT_ENTRY_FIELDS).eq("id", id).maybeSingle();
    return saveChatRows(rows, row => find(row.id), find, applyChatRow);
  }, [applyChatRow]);

  const sendNutritionChat = useCallback(async (request, signal) => {
    const body = JSON.stringify({mode:"chat", ...request});
    if (new TextEncoder().encode(body).byteLength > 4 * 1024 * 1024) return {error:"body_too_large"};
    const res = await fetch(`${FUNCTIONS_URL}/analyze-food-photo`, {
      method:"POST", signal,
      headers:{"content-type":"application/json", Authorization:`Bearer ${session.access_token}`}, body,
    });
    const result = await res.json().catch(() => ({}));
    return res.ok ? {data:result} : {error:result.error || "ai_unavailable"};
  }, [session]);

  const pushCall = async (action,device) => {
    const {data,error} = await supabase.functions.invoke("notifications",{body:{action,device}});
    if (error) throw error;
    return data;
  };
  const loadNotifications = async () => {
    const [prefs,templates,devices,sub,config] = await Promise.all([
      supabase.from("push_preferences").select("settings").maybeSingle(),
      supabase.from("workout_templates").select("id,name").is("archived_at",null).order("position"),
      supabase.from("push_devices").select("id,endpoint"),
      currentSubscription().catch(()=>null),
      pushCall("config").catch(()=>null),
    ]);
    if (prefs.error || templates.error || devices.error) throw Error("read");
    const settings = prefs.data?.settings ?? defaults();
    if (!isSchedule(settings)) throw Error("settings");
    const training = Object.fromEntries(Object.entries(settings.training).filter(([id])=>templates.data.some(t=>t.id===id)));
    return { settings:{ ...settings, training }, templates:templates.data, publicKey:config?.publicKey,
      device:devices.data.find(d=>d.endpoint===sub?.endpoint)?.id };
  };
  const saveNotifications = async settings => {
    if (!isSchedule(settings)) throw Error("settings");
    const result = await supabase.from("push_preferences").upsert({user_id:session.user.id,settings})
      .select("settings");
    if (!result.data?.[0]) throw Error("save");
  };
  const enablePush = async (publicKey,settings) => {
    const sub = await subscribe(publicKey);
    const {data:active} = await supabase.auth.getSession();
    if (active.session?.user.id !== session.user.id) {
      await sub.unsubscribe();
      throw Error("account changed");
    }
    setPushOwner(session.user.id);
    await saveNotifications(settings);
    const {endpoint} = sub;
    const {data} = await supabase.from("push_devices").upsert({
      user_id:session.user.id,endpoint,keys:sub.toJSON().keys,
    },{onConflict:"endpoint"}).select("id");
    if (!data?.[0]) throw Error("register");
    return data[0].id;
  };
  const disablePush = async () => {
    const sub = await currentSubscription();
    if (!sub) return;
    const deletion = await supabase.from("push_devices").delete().eq("endpoint",sub.endpoint);
    await sub.unsubscribe();
    setPushOwner(null);
    if (deletion.error) throw deletion.error;
  };


  const signOut = useCallback(async () => {
    try { await disablePush(); } catch { /* sign-out must remain available offline */ }
    try {
      for (const key of Object.keys(localStorage)) {
        if (key.startsWith(`workout-draft:${session.user.id}:`)) localStorage.removeItem(key);
      }
    } catch { /* unavailable storage must not prevent signing out */ }
    return supabase.auth.signOut();
  }, [session.user.id]);

  return {
    notifications: { load:loadNotifications, save:saveNotifications, enable:enablePush, disable:disablePush,
      test:device=>pushCall("test", device) },
    connectorPermissions, loadConnectorPermissions, saveConnectorPermission, loading, loadError, reloadJournal, entries, foods, goal, proteinGoal, waterGoal, name, today, email: session.user.email,
    ...Object.fromEntries(Object.entries({ addQuick, addWater, addManual, addAi, addChatEntries, inspectChatRows, deleteEntry, updateEntryMeal, editFoodEntry, setGoal }).map(([key, operation]) =>
      [key, (...args) => refreshGuard.current.mutate(() => operation(...args))])),
    ...Object.fromEntries(Object.entries({ saveFood, deleteFood, setWaterGoal, setName }).map(([key, operation]) =>
      [key, (...args) => refreshGuard.current.mutate(() => operation(...args))])),
    readChatDays, sendNutritionChat, compressChatImage: compressToBase64, analyzePhoto, estimateFoodNutrition, estimateMealNutrition, signOut,
  };
}

const trendExercise = "workout_session_exercises";
const trendSession = `${trendExercise}.workout_sessions`;
const trendSetFields = `id,kind,position,reps,load_kg,session_exercise_id,${trendExercise}!inner(id,session_id,exercise_id,exercise_name,muscle_group,load_mode,weight_basis,reps_basis,workout_sessions!inner(id,performed_on,status,kind))`;

export function useWorkoutTrends(userId, today, enabled) {
  const [result, setResult] = useState(null);
  const request = useRef(null);
  const key = enabled ? `${userId}:${today}` : null;

  useEffect(() => {
    if (!key) {
      setResult(null);
      return;
    }
    let active = true;
    let pending = false;
    const { since } = workoutTrendWindow(today);
    const refresh = async () => {
      if (!active || pending) return;
      pending = true;
      setResult(previous => ({
        key, status: previous?.key === key && previous.data ? "refreshing" : "loading",
        data: previous?.key === key ? previous.data : null,
      }));
      try {
        const [sessions, sets] = await Promise.allSettled([
          readAll(() => supabase.from("workout_sessions").select("id,performed_on,created_at,kind,status,template_name")
            .eq("user_id", userId).eq("status", "completed").gte("performed_on", since).lte("performed_on", today)),
          readAll(() => supabase.from("workout_sets").select(trendSetFields).eq("user_id", userId).eq("kind", "work")
            .eq(`${trendSession}.status`, "completed").eq(`${trendSession}.kind`, "strength")
            .gte(`${trendSession}.performed_on`, since).lte(`${trendSession}.performed_on`, today)),
        ]);
        if (!active) return;
        if (sessions.status === "rejected" || sets.status === "rejected") {
          setResult({ key, status: "error", data: null });
        } else {
          setResult({ key, status: "ready", data: trainingTrend(sessions.value, sets.value, today) });
        }
      } catch {
        if (active) setResult({ key, status: "error", data: null });
      } finally {
        pending = false;
      }
    };
    const resume = () => { if (document.visibilityState !== "hidden") refresh(); };
    request.current = refresh;
    refresh();
    window.addEventListener("focus", resume);
    document.addEventListener("visibilitychange", resume);
    return () => {
      active = false;
      request.current = null;
      window.removeEventListener("focus", resume);
      document.removeEventListener("visibilitychange", resume);
    };
  }, [key, today, userId]);

  const retry = () => request.current?.();
  return key && result?.key === key ? { status: result.status, data: result.data, retry }
    : { status: "loading", data: null, retry };
}

// Workout data is loaded only after the workout tab opens. History and progress are separate queries.
export function useWorkouts(session, enabled, today) {
  const [catalog, setCatalog] = useState({ exercises: [], templates: [], items: [], open: null, weeklyGoal: 3 });
  const [detail, setDetail] = useState(null);
  const [history, setHistory] = useState([]);
  const [hasMore, setHasMore] = useState(false);
  const [consistency, setConsistency] = useState(null);
  const [consistencyError, setConsistencyError] = useState(false);
  const consistencyRequest = useRef(0);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState("");
  const historyRequest = useRef(0);
  const detailRequest = useRef(0);
  const requestedSession = useRef(null);

  const loadCatalog = useCallback(async () => {
    setLoading(true);
    const [exercises, templates, items, open, profile] = await Promise.all([
      supabase.from("training_exercises").select("*").order("name"),
      supabase.from("workout_templates").select("*").order("position"),
      supabase.from("workout_template_exercises").select("*").order("position"),
      supabase.from("workout_sessions").select("*").eq("status", "in_progress").order("created_at", { ascending: false }).limit(1),
      supabase.from("profile").select("workout_goal_weekly").maybeSingle(),
    ]);
    const failure = [exercises, templates, items, open, profile].find((result) => result.error)?.error;
    if (failure) setError(failure.message);
    else {
      setError("");
      setCatalog({ loaded: true, exercises: exercises.data || [], templates: templates.data.filter((row) => !row.archived_at),
        progressTemplates: templates.data.filter((row) => row.kind === "strength"), items: items.data || [],
        open: open.data?.[0] || null, weeklyGoal: profile.data?.workout_goal_weekly || 3 });
    }
    setLoading(false);
    return { error: failure || null };
  }, []);

  useEffect(() => { if (enabled) loadCatalog(); }, [enabled, loadCatalog]);

  const saveExercise = async (values, current = null) => {
    const row = {
      name: values.name.trim(), muscle_group: values.muscle_group.trim(), equipment: values.equipment.trim() || null,
      load_mode: values.load_mode, weight_basis: values.weight_basis, reps_basis: values.reps_basis,
      notes: values.notes.trim() || null,
    };
    const query = current
      ? supabase.from("training_exercises").update({ ...row, revision: current.revision + 1 }).eq("id", current.id).eq("revision", current.revision)
      : supabase.from("training_exercises").insert({ id: values.id, ...row });
    const result = await query.select().maybeSingle();
    if (result.data) await loadCatalog();
    return { data: result.data, error: result.error || (!result.data ? new Error("stale") : null) };
  };

  const archiveExercise = async (exercise) => {
    const result = await supabase.from("training_exercises")
      .update({ archived_at: new Date().toISOString(), revision: exercise.revision + 1 })
      .eq("id", exercise.id).eq("revision", exercise.revision).select().maybeSingle();
    if (result.data) await loadCatalog();
    return { data: result.data, error: result.error || (!result.data ? new Error("stale") : null) };
  };

  const saveTemplate = async (values, current = null) => {
    const result = await supabase.rpc("save_workout_template", {
      p_id: values.id, p_name: values.name.trim(), p_position: values.position,
      p_preferred_day: values.preferred_day, p_items: values.items,
      p_expected_revision: current?.revision || 0,
    });
    if (result.data) await loadCatalog();
    return result;
  };

  const archiveTemplate = async (template) => {
    const result = await supabase.from("workout_templates")
      .update({ archived_at: new Date().toISOString(), revision: template.revision + 1 })
      .eq("id", template.id).eq("revision", template.revision).select().maybeSingle();
    if (result.data) await loadCatalog();
    return { data: result.data, error: result.error || (!result.data ? new Error("stale") : null) };
  };

  const mutation = useRef(0);
  const locks = useRef(new Set());
  const volatile = useRef(new Map());
  const [, refresh] = useState(0);
  useEffect(() => {
    const warn = event => {
      if ([...volatile.current].some(([k,v]) => k.startsWith("workout-draft:") && v)) {
        event.preventDefault();
        event.returnValue = true;
      }
    };
    window.addEventListener("beforeunload", warn);
    return () => window.removeEventListener("beforeunload", warn);
  }, []);
  const readLocal = key => {
    if (volatile.current.has(key)) return volatile.current.get(key);
    try { return JSON.parse(localStorage.getItem(key)); } catch { return null; }
  };
  const writeLocal = (key, value) => {
    try {
      if (value == null) localStorage.removeItem(key);
      else localStorage.setItem(key, JSON.stringify(value));
      volatile.current.delete(key);
    } catch { volatile.current.set(key, value); }
    refresh(n => n + 1);
  };
  const sessionDrafts = id => {
    const prefix = `workout-draft:${session.user.id}:${id}:`;
    const keys = new Set(volatile.current.keys());
    try { Object.keys(localStorage).forEach(k => keys.add(k)); } catch { /* memory only */ }
    return [...keys].filter(k => k.startsWith(prefix)).flatMap(key => {
      const [exerciseId, pos] = key.slice(prefix.length).split(":");
      const d = readLocal(key);
      if (!d?.id || !/^\d+$/.test(pos)) return [];
      return [{ ...d, key, exerciseId, position: Number(pos), temporary: volatile.current.has(key),
        phase: locks.current.has(key) ? "saving" : d.phase }];
    });
  };
  const blocked = id => sessionDrafts(id).some(d => d.attempt);

  const confirmAttempt = (key, draft, open) => {
    const { token, revision, rest, started } = draft.attempt;
    if (readLocal(key)?.attempt?.token !== token) return false;
    writeLocal(key, null);
    if (open && !revision && rest) {
      const timerKey = `workout-timer:${session.user.id}:${draft.sessionId}`;
      const timer = readLocal(timerKey);
      if (!timer || typeof timer === "number" || timer.started < started)
        writeLocal(timerKey, { started, until: started + rest * 1000, token });
    }
    return true;
  };

  const loadSession = async (id) => {
    const version = mutation.current;
    requestedSession.current = id;
    const request = ++detailRequest.current;
    const [sessionResult, exercisesResult, swimResult] = await Promise.all([
      supabase.from("workout_sessions").select(`*,${WALK_DETAILS}`).eq("id", id).maybeSingle(),
      supabase.from("workout_session_exercises").select("*").eq("session_id", id).order("position"),
      supabase.from("workout_swim_details").select("duration_seconds,distance_m,pool_length_m,length_count,stroke").eq("session_id", id).maybeSingle(),
    ]);
    const failure = sessionResult.error || exercisesResult.error || swimResult.error;
    if (failure || !sessionResult.data || sessionResult.data.id !== id || sessionResult.data.user_id !== session.user.id) return { error: failure || new Error("missing_session") };
    const exercises = exercisesResult.data || [];
    const sets = [];
    for (let offset = 0; exercises.length; offset += 1000) {
      const result = await supabase.from("workout_sets").select("*,workout_session_exercises!inner(session_id)")
        .eq("workout_session_exercises.session_id", id).order("position").order("id").range(offset, offset + 999);
      if (result.error) return { error: result.error };
      sets.push(...result.data.map(({ workout_session_exercises, ...set }) => set));
      if (result.data.length < 1000) break;
    }
    const { workout_walk_details: walk, ...sessionRow } = sessionResult.data;
    if (sessionRow.kind === "walking" && !walk) return { error: new Error("missing_walk_details") };
    const next = { session: sessionRow, exercises, sets, swim: swimResult.data, walk };
    if (request !== detailRequest.current) return { error: new Error("stale") };
    if (version !== mutation.current) return loadSession(id);
    for (const draft of sessionDrafts(id)) {
      if (!draft.attempt || locks.current.has(draft.key)) continue;
      const { values, revision } = draft.attempt;
      const row = sets.find(r => r.session_exercise_id === draft.exerciseId && r.position === draft.position);
      if (confirmsWorkoutSet(row, values, revision)) confirmAttempt(draft.key, draft, sessionRow.status === "in_progress");
    }
    setDetail((old) => old?.session.id === id && old.session.revision > next.session.revision ? old : next);
    return { data: next, error: null };
  };

  const startSession = async (templateId, id, date, retroactive) => {
    const result = await supabase.rpc("start_workout", {
      p_template_id: templateId, p_session_id: id, p_performed_on: date, p_retroactive: retroactive,
    });
    if (result.data) {
      setCatalog((current) => ({ ...current, open: result.data }));
      const detailResult = await loadSession(result.data.id);
      if (detailResult.error) return detailResult;
    }
    return result;
  };

  const saveSet = async (key, draft, checkOnly = false) => {
    const { values, revision, token } = draft.attempt;
    if (locks.current.has(key)) return { error: "busy" };
    const initialRead = detailRequest.current;
    locks.current.add(key);
    writeLocal(key, { ...draft, phase: "unknown" });
    let result = {};
    let phase = "unknown";
    let row;
    try {
      if (!checkOnly) {
        try {
          result = await supabase.rpc("save_workout_set", {
            p_id: values.id, p_session_exercise_id: values.session_exercise_id,
            p_position: values.position, p_kind: values.kind, p_load_kg: values.load_kg,
            p_reps: values.reps, p_note: values.note || null, p_expected_revision: revision,
          });
        } catch (error) { result = { error }; }
      }
      // A session reload may already have observed an edit or removal after the RPC committed.
      const acknowledged = !result.error && confirmsWorkoutSet(result.data, values, revision);
      if (acknowledged && initialRead === detailRequest.current) {
        phase = "saved";
        row = result.data;
      } else {
        const [byId, bySlot] = await Promise.all([
          supabase.from("workout_sets").select("*").eq("id", values.id).maybeSingle(),
          supabase.from("workout_sets").select("*").eq("session_exercise_id", values.session_exercise_id)
            .eq("position", values.position).maybeSingle(),
        ]);
        if (!byId.error && !bySlot.error) {
          const rows = [byId.data, bySlot.data].filter(Boolean);
          if (rows.length === 2 && rows[0].id === rows[1].id && rows[0].revision === rows[1].revision) rows.pop();
          phase = setOutcome(values, revision, rows, ["invalid_set", "23514", "42501"].includes(result.error?.message) ||
            ["23514", "42501"].includes(result.error?.code));
          row = rows[0];
          if (phase === "unknown" && checkOnly) phase = "retry";
          if (acknowledged && phase !== "saved") phase = "conflict";
          if (phase === "conflict" && requestedSession.current === draft.sessionId) {
            const latest = await loadSession(draft.sessionId);
            if (latest.error) phase = "unknown";
          }
        }
      }
    } catch { phase = "unknown"; }
    finally { locks.current.delete(key); refresh(n => n + 1); }
    if (readLocal(key)?.attempt?.token !== token) return { error: "superseded" };
    if (phase !== "saved") {
      const unresolved = phase === "unknown" || phase === "retry";
      writeLocal(key, { ...draft, phase, attempt: unresolved ? draft.attempt : null });
      return { error: phase };
    }
    if (!confirmAttempt(key, draft, detail.session.status === "in_progress")) return { error: "superseded" };
    mutation.current++;
    setDetail((old) => {
      if (!old?.exercises.some((item) => item.id === row.session_exercise_id) ||
        old.sets.some((set) => set.id === row.id && set.revision > row.revision)) return old;
      const sets = old.sets.filter((set) => set.id !== row.id &&
        !(set.session_exercise_id === row.session_exercise_id && set.position === row.position));
      return { ...old, sets: [...sets, row].sort((a, b) => a.position - b.position) };
    });
    return { data: row };
  };

  const addSessionExercise = async ({ sessionId, itemId, exerciseId, newExercise }) => {
    const result = await supabase.rpc("add_workout_session_exercise", {
      p_session_id: sessionId, p_item_id: itemId, p_exercise_id: exerciseId, p_new_exercise: newExercise,
    });
    if (result.error) return result;
    const { session: updated, item, exercise } = result.data || {};
    if (updated?.id !== sessionId || item?.id !== itemId || item.session_id !== sessionId ||
      item.exercise_id !== exerciseId || exercise?.id !== exerciseId) {
      return { data: null, error: new Error("unconfirmed_exercise") };
    }
    setDetail((old) => {
      if (old?.session.id !== sessionId) return old;
      const current = old.exercises.find((row) => row.id === itemId);
      const exercises = current?.revision >= item.revision ? old.exercises
        : [...old.exercises.filter((row) => row.id !== itemId), item].sort((a, b) => a.position - b.position);
      return { ...old, session: old.session.revision > updated.revision ? old.session : updated, exercises };
    });
    setCatalog((old) => {
      const current = old.exercises.find((row) => row.id === exerciseId);
      const exercises = current?.revision >= exercise.revision ? old.exercises
        : [...old.exercises.filter((row) => row.id !== exerciseId), exercise].sort((a, b) => a.name.localeCompare(b.name, "he"));
      let open = old.open;
      if (open?.id === sessionId && open.revision <= updated.revision) {
        open = updated.status === "in_progress" ? updated : null;
      }
      return { ...old, open, exercises };
    });
    return result;
  };

  const renameExercise = (parent, item, name) =>
    updateExercise(parent, item, "rename_workout_exercise", { p_name: name }, "display_name_override", name);
  const setWorkoutAction = (parent, item, action) =>
    updateExercise(parent, item, "set_workout_action", { p_action: action }, "next_workout_action", action);

  const updateExercise = async (parent, item, rpc, params, field, value) => {
    const matches = (sessionRow, child) => sessionRow?.id === parent.id && sessionRow.status === "in_progress" &&
      sessionRow.revision === parent.revision + 1 && child?.session_id === parent.id && child.id === item.id &&
      child[field] === value && child.revision === item.revision + 1;
    let result;
    try {
      result = await supabase.rpc(rpc, {
        p_session_id: parent.id, p_item_id: item.id, ...params,
        p_session_revision: parent.revision, p_item_revision: item.revision,
      });
    } catch { /* reconcile below */ }
    let { session: updated, item: child } = result?.data || {};
    if (result?.error || !matches(updated, child)) {
      const read = await loadSession(parent.id);
      if (read.error) return read;
      updated = read.data.session;
      child = read.data.exercises.find(e => e.id === item.id);
      if (!matches(updated, child)) return { error: new Error(
        updated.revision === parent.revision && child?.revision === item.revision ? "unconfirmed" : "stale") };
    }
    mutation.current++;
    setDetail(old => old?.session.id !== updated.id || old.session.revision > updated.revision ? old :
      { ...old, session: updated, exercises: old.exercises.map(e => e.id === child.id && e.revision <= child.revision ? child : e) });
    setCatalog(old => old.open?.id === updated.id && old.open.revision <= updated.revision ? { ...old, open: updated } : old);
    return { data: child };
  };

  const setExerciseStatus = async (item, status) => {
    if (blocked(item.session_id)) return { error: "pending" };
    const matches = row => row?.id === item.id && row.session_id === item.session_id &&
      row.status === status && row.revision === item.revision + 1;
    let row;
    try {
      const result = await supabase.rpc("set_workout_exercise_status", {
        p_id: item.id, p_status: status, p_expected_revision: item.revision,
      });
      if (!result.error) row = result.data;
    } catch { /* reconcile below */ }
    if (!matches(row)) {
      const read = await loadSession(item.session_id);
      row = read.data?.exercises.find(e => e.id === item.id);
      if (!matches(row)) return { error: read.error || new Error("stale") };
    }
    mutation.current++;
    setDetail(old => old?.session.id !== item.session_id ? old : { ...old,
      exercises: old.exercises.map(e => e.id === row.id && e.revision <= row.revision ? row : e) });
    return { data: row };
  };

  const finishSession = async (sessionRow, partial) => {
    if (blocked(sessionRow.id) || sessionRow.status !== "in_progress") return { error: new Error("pending") };
    const matches = row => row?.id === sessionRow.id && row.user_id === session.user.id &&
      row.status === "completed" && row.partial === partial && row.revision === sessionRow.revision + 1;
    let row;
    try {
      const result = await supabase.from("workout_sessions")
        .update({ status: "completed", partial, completed_at: sessionRow.started_at ? new Date().toISOString() : null,
          revision: sessionRow.revision + 1 })
        .eq("user_id", session.user.id).eq("id", sessionRow.id).eq("revision", sessionRow.revision)
        .eq("status", "in_progress").select().maybeSingle();
      if (!result.error) row = result.data;
    } catch { /* reconcile below */ }
    if (!matches(row)) {
      const read = await loadSession(sessionRow.id);
      row = read.data?.session;
      if (!matches(row)) return { error: read.error || new Error("stale") };
    }
    mutation.current++;
    setDetail(old => old?.session.id === row.id && old.session.revision <= row.revision ? { ...old, session: row } : old);
    setCatalog(old => ({ ...old, open: old.open?.id === row.id ? null : old.open }));
    return { data: row };
  };

  const loadHistory = async (page = 0, includeCancelled = false, kind = "", pageCount = 1) => {
    const revision = page === 0 ? ++historyRequest.current : historyRequest.current;
    const readPage = async (index) => {
      let query = supabase.from("workout_sessions")
        .select(`*,workout_swim_details(duration_seconds,distance_m,pool_length_m,length_count,stroke),${WALK_DETAILS}`)
        .in("status", includeCancelled ? ["completed", "cancelled"] : ["completed"]);
      if (kind) query = query.eq("kind", kind);
      const result = await query.order("performed_on", { ascending: false }).order("created_at", { ascending: false })
        .order("id").range(index * 20, index * 20 + 20);
      if (result.error) return result;

      const rows = result.data.slice(0, 20).map(({ workout_swim_details: swim, workout_walk_details: walk, ...row }) => ({ ...row, swim, walk }));
      const ids = rows.filter((row) => row.kind === "strength").map((row) => row.id);
      const bySession = new Map(ids.map((id) => [id, { exercises: new Set(), recorded: 0 }]));
      for (let offset = 0; ids.length; offset += 1000) {
        const sets = await supabase.from("workout_sets")
          .select("session_exercise_id,workout_session_exercises!inner(session_id)")
          .in("workout_session_exercises.session_id", ids).order("id").range(offset, offset + 999);
        if (sets.error) return sets;
        for (const set of sets.data) {
          const counts = bySession.get(set.workout_session_exercises.session_id);
          counts.recorded++;
          counts.exercises.add(set.session_exercise_id);
        }
        if (sets.data.length < 1000) break;
      }
      return { data: rows.map((row) => {
        const counts = bySession.get(row.id);
        return counts ? { ...row, setCounts: { recorded: counts.recorded, exercises: counts.exercises.size } } : row;
      }), hasMore: result.data.length > 20 };
    };
    const pages = await Promise.all(Array.from({ length: pageCount }, (_, offset) => readPage(page + offset)));
    if (revision !== historyRequest.current) return { data: null, error: null };
    const failure = pages.find((result) => result.error);
    if (failure) return failure;
    const rows = pages.flatMap((result) => result.data);
    setHistory((old) => [...new Map([...(page ? old : []), ...rows].map((row) => [row.id, row])).values()]);
    setHasMore(pages.at(-1).hasMore);
    return { data: rows, error: null };
  };

  const loadProgress = async (exerciseId, since, until, templateId = null) => {
    const rows = [];
    for (let page = 0; ; page++) {
      const result = await supabase.rpc("workout_progress", {
        p_exercise_id: exerciseId, p_since: since, p_until: until, p_template_id: templateId,
      }).range(page * 1000, page * 1000 + 999);
      if (result.error) return result;
      rows.push(...(result.data || []));
      if ((result.data || []).length < 1000) break;
    }
    return { data: rows, error: null };
  };

  const loadProgressChoices = async (since, until) => {
    const points = [];
    for (let offset = 0; ; offset += 50) {
      const result = await supabase.from("workout_sessions")
        .select("id,performed_on,template_id,template_name,workout_session_exercises!inner(exercise_id,position,load_mode,weight_basis,reps_basis,workout_sets!inner(kind,load_kg,reps))")
        .eq("kind", "strength").eq("status", "completed").gte("performed_on", since).lte("performed_on", until)
        .eq("workout_session_exercises.workout_sets.kind", "work")
        .order("performed_on", { ascending: false }).order("created_at", { ascending: false }).order("id", { ascending: false })
        .range(offset, offset + 49);
      if (result.error) return result;
      for (const session of result.data) {
        for (const exercise of session.workout_session_exercises.sort((a, b) => a.position - b.position)) {
          const { weight_basis, reps_basis } = exercise;
          points.push({
            sessionId: session.id, templateId: session.template_id, exerciseId: exercise.exercise_id,
            mode: exercise.load_mode, sets: exercise.workout_sets.map((set) => ({ ...set, weight_basis, reps_basis })),
          });
        }
      }
      if (result.data.length < 50) break;
    }
    return { data: {
      selection: defaultStrengthProgress(points),
      recent: [...new Set(points.map((point) => point.exerciseId))].slice(0, 4),
    }, error: null };
  };

  const loadPrevious = (exerciseId, date, excludeSessionId = null) => supabase.rpc("workout_previous_action", {
    p_exercise_id: exerciseId, p_before: date, p_exclude_session_id: excludeSessionId,
  });

  const loadPlanPrevious = async (exerciseId, until) => {
    const { data, error } = await supabase.from("workout_sessions")
      .select("performed_on,workout_session_exercises!inner(position,load_mode,weight_basis,reps_basis,workout_sets!inner(position,kind,load_kg,reps))")
      .eq("kind", "strength").eq("status", "completed").lte("performed_on", until)
      .eq("workout_session_exercises.exercise_id", exerciseId).eq("workout_session_exercises.workout_sets.kind", "work")
      .order("performed_on", { ascending: false }).order("created_at", { ascending: false })
      .order("id", { ascending: false }).limit(1).maybeSingle();
    if (error || !data) return { data: null, error };
    const [exercise] = data.workout_session_exercises.sort((a, b) => a.position - b.position);
    return { data: { ...exercise, date: data.performed_on, sets: exercise.workout_sets }, error: null };
  };

  const loadConsistency = useCallback(async () => {
    const revision = ++consistencyRequest.current;
    const start = shiftDate(today, -new Date(`${today}T00:00:00`).getDay());
    const { data, error } = await supabase.rpc("analytics_workout_summary", { p_from: start, p_to: today }, { get: true });
    if (revision !== consistencyRequest.current) return;
    setConsistencyError(!!error);
    if (!error) setConsistency(data);
  }, [today, session.user.id]);

  const findSwimOnDate = async (date) => supabase.from("workout_sessions").select("id")
    .eq("kind", "swimming").eq("performed_on", date).neq("status", "cancelled").maybeSingle();

  const saveWalk = async (attempt) => {
    const result = await supabase.rpc("save_walk_workout", {
      p_session_id: attempt.sessionId, p_date: attempt.date, p_environment: attempt.walk.environment,
      p_distance_m: attempt.walk.distance_m, p_duration_seconds: attempt.walk.duration_seconds, p_timezone: attempt.timezone,
      p_allow_same_day: attempt.allowSameDay === true,
    });
    if (result.error || confirmsWalkSave(result.data, attempt)) return result;
    return { data: null, error: new Error("unconfirmed_walk") };
  };

  const saveSwim = async (attempt) => {
    const common = { p_request_id: attempt.requestId, p_session_id: attempt.sessionId, p_expected_revision: attempt.expectedRevision };
    const result = attempt.status
      ? await supabase.rpc("set_swim_workout_status", { ...common, p_status: attempt.status })
      : await supabase.rpc("save_swim_workout", { ...common, p_date: attempt.date, p_swim: attempt.swim, p_notes: attempt.notes, p_timezone: attempt.timezone });
    if (!result.error && result.data?.session && result.data?.swim) {
      setDetail({ ...result.data, exercises: [], sets: [] });
      // The write is confirmed even if a subsequent list refresh fails.
      await loadCatalog();
    }
    return result;
  };

  const loadCardioProgress = async (kind, since, until) => {
    const fields = kind === "walking" ? WALK_DETAILS : "workout_swim_details(duration_seconds,distance_m,pool_length_m,length_count,stroke)";
    const rows = [];
    for (let page = 0; ; page++) {
      const result = await supabase.from("workout_sessions").select(`id,kind,status,performed_on,${fields}`)
        .eq("kind", kind).eq("status", "completed").gte("performed_on", since).lte("performed_on", until)
        .order("performed_on", { ascending: false }).order("created_at", { ascending: false })
        .order("id", { ascending: false }).range(page * 1000, page * 1000 + 999);
      if (result.error) return result;
      rows.push(...(result.data || []).map(({ workout_swim_details: swim, workout_walk_details: walk, ...row }) => ({ ...row, swim, walk })));
      if ((result.data || []).length < 1000) break;
    }
    return { data: rows, error: null };
  };

  const loadLatestSwim = (before) => supabase.from("workout_sessions").select("id,performed_on")
    .eq("kind", "swimming").eq("status", "completed").lt("performed_on", before)
    .order("performed_on", { ascending: false }).order("created_at", { ascending: false })
    .order("id", { ascending: false }).limit(1).maybeSingle();

  const setWeeklyGoal = async (goal) => {
    const result = await supabase.from("profile").upsert({ workout_goal_weekly: goal }, { onConflict: "user_id" })
      .select("workout_goal_weekly").single();
    if (result.data) setCatalog((old) => ({ ...old, weeklyGoal: result.data.workout_goal_weekly }));
    return result;
  };

  const changeSessionDate = async (sessionRow, date) => {
    const result = await supabase.from("workout_sessions")
      .update({ performed_on: date, revision: sessionRow.revision + 1 })
      .eq("id", sessionRow.id).eq("revision", sessionRow.revision).select().maybeSingle();
    if (result.data) setDetail((old) => old && ({ ...old, session: result.data }));
    return { data: result.data, error: result.error || (!result.data ? new Error("stale") : null) };
  };

  return { ...catalog, detail, history, hasMore, today, consistency: consistency?.to === today ? consistency : null, consistencyError, loading, error, userId: session.user.id,
    loadCatalog, saveExercise, archiveExercise, saveTemplate, archiveTemplate,
    saveSwim, findSwimOnDate, loadCardioProgress, loadLatestSwim, loadProgressChoices, saveWalk,
    readLocal, writeLocal, sessionDrafts, loadSession, startSession, saveSet, addSessionExercise, renameExercise, setWorkoutAction, setExerciseStatus, finishSession, loadHistory, loadProgress, loadPrevious, loadPlanPrevious, changeSessionDate, loadConsistency, setWeeklyGoal };
}

function compressToBase64(file, max = 1024, quality = 0.8) {
  return new Promise((resolve, reject) => {
    const img = new Image();
    const src = URL.createObjectURL(file);
    img.onload = () => {
      const scale = Math.min(1, max / Math.max(img.width, img.height));
      const w = Math.round(img.width * scale);
      const h = Math.round(img.height * scale);
      const canvas = document.createElement("canvas");
      canvas.width = w;
      canvas.height = h;
      canvas.getContext("2d").drawImage(img, 0, 0, w, h);
      URL.revokeObjectURL(src);
      resolve(canvas.toDataURL("image/jpeg", quality).split(",")[1]);
    };
    img.onerror = (e) => { URL.revokeObjectURL(src); reject(e); };
    img.src = src;
  });
}

function failedWrite() {
  return { data: null, error: new Error("invalid_write"), reused: false };
}
