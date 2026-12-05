export default function Trends({ model, range, onRange }) {
  return (
    <div className="trends-neon">
      <div className="trend-range" role="group" aria-label="טווח המגמה">
        <button type="button" aria-pressed={range === "week"} onClick={() => onRange("week")}>השבוע</button>
        <button type="button" aria-pressed={range === "month"} onClick={() => onRange("month")}>4 שבועות</button>
      </div>
      {model && (
        <section className="trend-chart">
          <h2>חלבון ליום מתועד</h2>
          <strong><bdi>{model.proteinMean === null ? "—" : Math.round(model.proteinMean)}</bdi> גרם</strong>
          <p>תיעדת אוכל ב־{model.loggedDays} מתוך {model.eligibleDays} ימי מעקב</p>
        </section>
      )}
    </div>
  );
}
