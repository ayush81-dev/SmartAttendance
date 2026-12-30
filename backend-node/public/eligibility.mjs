// Compare integer counts. A displayed, rounded percentage must not decide eligibility.
export function estimate(marks, target, excludeLeave) {
  if (!Number.isInteger(target) || target < 1 || target > 100) throw new RangeError('Use a target of 1–100%.');
  const attended = marks.filter(m => m.present).length;
  const excused = marks.filter(m => !m.present && m.excused).length;
  const total = marks.length - (excludeLeave ? excused : 0);
  const deficit = target * total - 100 * attended;
  const met = total ? deficit <= 0 : null;
  const needed = met === false ? (target === 100 ? null : Math.ceil(deficit / (100 - target))) : 0;
  return { attended, total, excused, met, needed, rate: total ? Math.round(1000 * attended / total) / 10 : null };
}
