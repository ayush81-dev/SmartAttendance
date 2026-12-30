// Use the exact fraction. Rounding the displayed percentage can change the decision.
export function forecast(attended, total, target = 75) {
  if (!Number.isInteger(target) || target < 1 || target > 100) throw new RangeError('Use a target of 1–100%.');
  if (!total) return { met: null, needed: 0, canMiss: null, rate: null, rateLabel: '—' };
  const deficit = target * total - 100 * attended;
  // Each attendance closes (100 - target) points. Each absence costs target points.
  const needed = deficit <= 0 ? 0 : target === 100 ? null : Math.ceil(deficit / (100 - target));
  const canMiss = deficit >= 0 ? 0 : Math.floor(-deficit / target);
  const rate = Math.round(1000 * attended / total) / 10;
  const rateLabel = deficit > 0 && rate === target ? '<' + target + '%' : rate + '%';
  return { met: deficit <= 0, needed, canMiss, rate, rateLabel };
}

export function estimate(marks, target, excludeLeave) {
  const attended = marks.filter(m => m.present).length;
  const excused = marks.filter(m => !m.present && m.excused).length;
  const total = marks.length - (excludeLeave ? excused : 0);
  return { attended, total, excused, ...forecast(attended, total, target) };
}
