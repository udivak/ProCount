const codes = [
  [null, 0, 0], ["more_reps", 0, 1], ["fewer_reps", 0, -1],
  ["increase_weight", 1, 0], ["increase_weight_more_reps", 1, 1], ["increase_weight_fewer_reps", 1, -1],
  ["decrease_weight", -1, 0], ["decrease_weight_more_reps", -1, 1], ["decrease_weight_fewer_reps", -1, -1],
];

export function directions(value = null) {
  const entry = codes.find(([code]) => code === value);
  return entry ? { weight: entry[1], reps: entry[2] } : null;
}

export function toggleDirection(value, axis, direction) {
  const pair = directions(value);
  if (!pair || !["weight", "reps"].includes(axis) || ![1,-1].includes(direction)) return value;
  pair[axis] = pair[axis] === direction ? 0 : direction;
  return codes.find(([,w,r]) => pair.weight === w && pair.reps === r)[0];
}
