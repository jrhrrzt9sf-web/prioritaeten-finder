export const STATUS = ['Neu', 'Offen', 'In Bearbeitung', 'Wartend', 'Erledigt', 'Archiviert'];
export const active = task => !task.data.deleted && !['Erledigt', 'Archiviert'].includes(task.data.status);
export const pairKey = (a, b) => [a,b].sort().join(':');

export function pending(tasks, answers = {}) {
  const ids = tasks.filter(active).map(task => task.id).sort();
  const pairs = [];
  for (let i=0; i<ids.length; i++) {
    for (let j=i+1; j<ids.length; j++) {
      const key = pairKey(ids[i], ids[j]);
      if (!(key in answers)) pairs.push([ids[i], ids[j], key]);
    }
  }
  return pairs;
}

export function ranking(tasks, answers = {}, eisenhower = {}) {
  const rows = new Map(tasks.filter(active).map(task => [task.id, {task, score:0, played:0}]));
  for (const [pair, winner] of Object.entries(answers)) {
    const [a,b] = pair.split(':');
    if (!rows.has(a) || !rows.has(b)) continue;
    for (const id of [a,b]) {
      const row = rows.get(id);
      row.score += winner === '=' ? 0.5 : Number(winner === id);
      row.played++;
    }
  }
  const scores = new Map();
  for (const row of rows.values()) scores.set(row.score, (scores.get(row.score) || 0)+1);
  const complete = [...rows.values()].every(row => row.played === rows.size-1);
  for (const row of rows.values()) {
    row.tied = complete && scores.get(row.score) > 1;
    row.quadrant = row.tied ? eisenhower[row.task.id] ?? 4 : 4;
  }
  const result = [...rows.values()].sort((a,b) => b.score-a.score || a.quadrant-b.quadrant || a.task.data.title.localeCompare(b.task.data.title, 'de'));
  result.forEach((row,i) => {
    const previous = result[i-1];
    row.rank = row.played || (complete && rows.size===1)
      ? previous?.score===row.score && previous?.quadrant===row.quadrant && previous.rank ? previous.rank : i+1
      : null;
  });
  return result;
}

export function findTasks(tasks, filters, allTasks = tasks) {
  const completed = new Set(allTasks.filter(t => t.data.status==='Erledigt' && !t.data.deleted).map(t => t.id));
  return tasks.filter(task => {
    const d = task.data;
    return active(task) && d.status!=='Wartend' &&
      (!filters.person || d.assignees?.includes(filters.person)) &&
      (!filters.place || !d.place || d.place.toLowerCase().includes(filters.place.toLowerCase())) &&
      ['minutes','energy','physical','mental','estimate'].every(key => filters[key]==null || d[key]==null || d[key]<=filters[key]) &&
      (d.dependencies || []).every(id => completed.has(id));
  });
}

export function nextDate(date, days) {
  const value = new Date((date || new Date().toISOString().slice(0,10))+'T12:00:00Z');
  value.setUTCDate(value.getUTCDate()+Number(days));
  return value.toISOString().slice(0,10);
}

export function csv(rows) {
  const cell = value => {
    const text = String(value ?? '');
    return '"'+(/^[\s]*[=+@-]/.test(text) ? "'" : '')+text.replaceAll('"','""')+'"';
  };
  return '\uFEFFTitel;Status;Rang;Punkte;Fälligkeit;Zuständig;Kategorie;Geschätzt;Tatsächlich\r\n'+rows.map(row =>
    [row.task.data.title,row.task.data.status,row.rank,row.score,row.task.data.due,row.people,row.task.data.category,row.task.data.estimate,row.task.data.actual].map(cell).join(';')
  ).join('\r\n');
}
