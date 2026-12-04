import { useEffect, useRef, useState } from "react";
import { WorkoutHistoryCard } from "./WorkoutArchive.jsx";
import { activityKinds, card, controls, input, muted, quiet, stack } from "./workoutStyles.js";

export default function WorkoutHistory({ active, data, revision, onOpen, onRecord }) {
  const [filtersOpen, setFiltersOpen] = useState(false);
  const [kind, setKind] = useState("");
  const [includeCancelled, setIncludeCancelled] = useState(false);
  const [page, setPage] = useState(0);
  const [result, setResult] = useState(null);
  const [retry, setRetry] = useState(0);
  const [moreLoading, setMoreLoading] = useState(false);
  const [moreError, setMoreError] = useState(false);
  const request = useRef(0);
  const pagesLoaded = useRef(1);
  const filter = JSON.stringify([kind, includeCancelled]);
  const query = JSON.stringify([filter, revision, retry]);
  const current = result?.filter === filter ? result : null;
  const needsLoad = current?.query !== query;

  useEffect(() => {
    if (!active || !needsLoad) return;
    const token = ++request.current;
    setMoreLoading(false);
    setMoreError(false);
    const count = pagesLoaded.current;
    data.loadHistory(0, includeCancelled, kind, count).then((response) => {
      if (token !== request.current) return;
      setPage(count - 1);
      setResult({ filter, query, error: !!response.error });
    }).catch(() => { if (token === request.current) setResult({ filter, query, error: true }); });
    return () => { request.current++; };
  }, [query, active, needsLoad]);

  const changeFilters = (change) => {
    request.current++;
    pagesLoaded.current = 1;
    change();
  };
  const loadMore = async () => {
    const token = ++request.current;
    setMoreLoading(true);
    setMoreError(false);
    try {
      const response = await data.loadHistory(page + 1, includeCancelled, kind);
      if (token !== request.current) return;
      if (response.error) setMoreError(true);
      else if (response.data !== null) {
        pagesLoaded.current = page + 2;
        setPage(page + 1);
      }
    } catch {
      if (token === request.current) setMoreError(true);
    } finally {
      if (token === request.current) setMoreLoading(false);
    }
  };

  return <div style={stack}>
    <div style={{ ...controls, justifyContent: "space-between" }}>
      <button style={quiet} onClick={onRecord}>+ תיעוד אימון קודם</button>
      <button style={quiet} aria-expanded={filtersOpen} aria-controls="workout-history-filters" onClick={() => setFiltersOpen(!filtersOpen)}>
        סינון{(kind || includeCancelled) && " · פעיל"}
      </button>
    </div>
    <div hidden={!filtersOpen} id="workout-history-filters" style={card}>
      <label style={muted}>סוג פעילות<select style={input} value={kind}
        onChange={(event) => changeFilters(() => setKind(event.target.value))}>
        <option value="">כל הפעילויות</option>
        {activityKinds.map(([value, label]) => <option key={value} value={value}>{label}</option>)}
      </select></label>
      <label style={{ ...muted, display: "flex", alignItems: "center", minHeight: 44, gap: 8 }}>
        <input type="checkbox" style={{ WebkitAppearance: "checkbox", accentColor: "#39e6b2" }} checked={includeCancelled}
          onChange={(event) => changeFilters(() => setIncludeCancelled(event.target.checked))} />
        הצג גם אימונים מבוטלים
      </label>
    </div>
    {!current ? <div role="status" style={muted}>טוען היסטוריה…</div> : current.error ?
      <div role="alert" style={card}>טעינת ההיסטוריה נכשלה. <button style={quiet} onClick={() => setRetry((value) => value + 1)}>נסה שוב</button></div> : <>
        {data.history.length === 0 && <div style={card}>{kind ? "אין אימונים שמתאימים לסינון." : "אין אימונים שהושלמו עדיין."}</div>}
        {data.history.map((session) => <WorkoutHistoryCard key={session.id} session={session} onOpen={onOpen} />)}
        {moreError && <div role="alert" style={muted}>טעינת אימונים נוספים נכשלה.</div>}
        {data.hasMore && <button style={quiet} disabled={moreLoading || needsLoad} onClick={loadMore}>{moreLoading ? "טוען…" : "טען אימונים נוספים"}</button>}
      </>}
  </div>;
}
