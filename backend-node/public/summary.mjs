// All rates use eligible, closed classes only. Compare integer counts before rounding.
export function standing(present, total) {
  const short = 3 * total - 4 * present;
  return {
    total, present,
    rate: total ? Math.round(1000 * present / total) / 10 : null,
    below: short > 0,
    needed: Math.max(short, 0)
  };
}

export function summarize({ labels, rows }) {
  const groups = new Map(labels.map(label => [label.id, { ...label, marks: [] }]));
  const dates = new Map();
  for (const row of rows) {
    groups.get(row.id)?.marks.push(row);
    if (!dates.has(row.date)) dates.set(row.date, []);
    dates.get(row.date).push(row);
  }
  function count(marks) {
    return standing(marks.filter(m => m.present).length, marks.length);
  }
  return {
    ...count(rows),
    days: [...dates].map(([date, marks]) => ({ date, ...count(marks) })),
    entries: [...groups.values()].map(item => ({ ...item, ...count(item.marks) }))
  };
}
