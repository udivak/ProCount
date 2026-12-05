import NutritionTrends from "./NutritionTrends.jsx";
import TrainingTrends from "./TrainingTrends.jsx";

const domains = [["nutrition", "תזונה"], ["training", "אימונים"]];

export default function Trends({ domain, onDomain, workoutTrends, trainingWeek, onTrainingWeek, openGain, onGain, openMuscle, onMuscle, ...nutrition }) {
  const navigate = event => {
    const index = domains.findIndex(([key]) => key === domain);
    const direction = { ArrowLeft: 1, ArrowRight: -1 }[event.key];
    const next = direction ? (index + direction + domains.length) % domains.length
      : event.key === "Home" ? 0 : event.key === "End" ? domains.length - 1 : null;
    if (next === null) return;
    event.preventDefault();
    onDomain(domains[next][0]);
    event.currentTarget.querySelectorAll('[role="tab"]')[next].focus({ preventScroll: true });
  };

  return <div className="trends-neon">
    <div className="trend-range" role="tablist" aria-label="תחום המגמות" onKeyDown={navigate}>
      {domains.map(([key, label]) => <button key={key} id={`trends-tab-${key}`} type="button" role="tab"
        aria-selected={domain === key} aria-controls={`trends-${key}`} tabIndex={domain === key ? 0 : -1} onClick={() => onDomain(key)}>{label}</button>)}
    </div>
    <div role="tabpanel" id="trends-nutrition" aria-labelledby="trends-tab-nutrition" hidden={domain !== "nutrition"}>
      {domain === "nutrition" && <NutritionTrends {...nutrition} />}
    </div>
    <div role="tabpanel" id="trends-training" aria-labelledby="trends-tab-training" hidden={domain !== "training"}>
      {domain === "training" && <TrainingTrends {...workoutTrends} selectedWeek={trainingWeek} onWeek={onTrainingWeek} openGain={openGain} onGain={onGain} openMuscle={openMuscle} onMuscle={onMuscle} />}
    </div>
  </div>;
}
