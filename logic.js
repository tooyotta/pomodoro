// Pure timer and statistics logic, mirroring the iOS PomodoroModel/Stats.
// Times are epoch milliseconds; nothing here reads the clock or storage.

export const LIFE_MINUTES = 990;
export const DEFAULT_DURATIONS = { focus: 25, shortBreak: 5, longBreak: 15, cycle: 4 };

export function minutesFor(phase, d) {
  return { focus: d.focus, shortBreak: d.shortBreak, longBreak: d.longBreak, life: LIFE_MINUTES }[phase];
}

export const isBreak = phase => phase === 'shortBreak' || phase === 'longBreak';

export function prepare(state, phase, d) {
  const total = minutesFor(phase, d) * 60000;
  return { ...state, phase, total, held: total, deadline: null, finished: false };
}

export function initial(mode, d) {
  return prepare({ mode, completedInCycle: 0 }, mode === 'life' ? 'life' : 'focus', d);
}

export const isRunning = s => s.deadline !== null;
export const isPristine = s => s.deadline === null && !s.finished && s.held === s.total;
export const isPaused = s => s.deadline === null && !s.finished && s.held < s.total;
export const remaining = (s, now) => s.deadline === null ? s.held : Math.max(0, s.deadline - now);
export const progress = (s, now) => s.total > 0 ? Math.min(1, Math.max(0, 1 - remaining(s, now) / s.total)) : 1;

export function nextPhase(s, d) {
  if (s.phase === 'focus') return s.completedInCycle >= d.cycle ? 'longBreak' : 'shortBreak';
  if (s.phase === 'life') return 'life';
  return 'focus';
}

export function advance(s, d) {
  const next = nextPhase(s, d);
  const completedInCycle = s.phase === 'longBreak' ? 0 : s.completedInCycle;
  return prepare({ ...s, completedInCycle }, next, d);
}

export function start(s, now) {
  if (s.deadline !== null) return s;
  const held = s.finished ? s.total : s.held;
  return { ...s, held, finished: false, deadline: now + held };
}

export function pause(s, now) {
  if (s.deadline === null) return s;
  return { ...s, held: remaining(s, now), deadline: null };
}

export const reset = s => ({ ...s, held: s.total, deadline: null, finished: false });

/** Skipping never records: a focus session only counts when the sand runs out. */
export const skip = (s, d) => advance(s, d);

/** Settings apply at once to a phase that has not started yet. */
export const apply = (s, d) => isPristine(s) ? prepare(s, s.phase, d) : s;

/** Finishes every phase whose deadline has passed. With autoBreak, a finished
 *  focus rolls into its break from the moment it ended. */
export function settle(s, now, d, autoBreak) {
  const completions = [];
  while (s.deadline !== null && s.deadline <= now) {
    const end = s.deadline;
    completions.push({ phase: s.phase, end, minutes: Math.round(s.total / 60000) });
    s = { ...s, deadline: null, held: 0, finished: true,
      completedInCycle: s.completedInCycle + (s.phase === 'focus' ? 1 : 0) };
    if (s.phase === 'focus' && autoBreak) {
      s = advance(s, d);
      s = { ...s, deadline: end + s.total };
    }
  }
  return { state: s, completions };
}

export function toggle(s, now, d) {
  if (isRunning(s)) return pause(s, now);
  if (s.finished && s.mode === 'pomodoro') s = advance(s, d);
  return start(s, now);
}

/** Turning the phone over. A running pomodoro ignores it; the life glass restarts. */
export function flip(s, now, d) {
  if (s.mode === 'life') return { state: start(reset(s), now), acted: true };
  if (isRunning(s)) return { state: s, acted: false };
  return { state: toggle(s, now, d), acted: true };
}

// ---- Statistics -------------------------------------------------------

export function dayKey(time) {
  const date = new Date(time);
  return `${date.getFullYear()}-${String(date.getMonth() + 1).padStart(2, '0')}-${String(date.getDate()).padStart(2, '0')}`;
}

function addDays(key, n) {
  const [y, m, d] = key.split('-').map(Number);
  return dayKey(new Date(y, m - 1, d + n, 12).getTime());
}

export function byDay(sessions) {
  const days = new Map();
  for (const { end, minutes } of sessions) {
    const key = dayKey(Date.parse(end));
    const stat = days.get(key) || { count: 0, minutes: 0 };
    stat.count += 1;
    stat.minutes += minutes;
    days.set(key, stat);
  }
  return days;
}

/** Consecutive days ending today; an unworked today does not break it yet. */
export function streak(days, now) {
  let key = dayKey(now);
  if (!days.has(key)) key = addDays(key, -1);
  let count = 0;
  while (days.has(key)) { count += 1; key = addDays(key, -1); }
  return count;
}

export function longestStreak(days) {
  let longest = 0;
  for (const key of days.keys()) {
    if (days.has(addDays(key, -1))) continue;
    let length = 0;
    let cursor = key;
    while (days.has(cursor)) { length += 1; cursor = addDays(cursor, 1); }
    longest = Math.max(longest, length);
  }
  return longest;
}

/** Five shades, like a contribution graph: 0, 1–2, 3–4, 5–7, 8+. */
export const level = count => count < 1 ? 0 : count <= 2 ? 1 : count <= 4 ? 2 : count <= 7 ? 3 : 4;

/** `count` week columns (Sunday first) ending with the current week. */
export function weeks(now, count) {
  const today = new Date(now);
  const sunday = new Date(today.getFullYear(), today.getMonth(), today.getDate() - today.getDay(), 12);
  const columns = [];
  for (let back = count - 1; back >= 0; back--) {
    const column = [];
    for (let i = 0; i < 7; i++) {
      column.push(dayKey(new Date(sunday.getFullYear(), sunday.getMonth(), sunday.getDate() - back * 7 + i, 12).getTime()));
    }
    columns.push(column);
  }
  return columns;
}

/** ISO 8601 without milliseconds, which the iOS decoder also reads. */
export const isoSeconds = time => new Date(time).toISOString().replace(/\.\d{3}Z$/, 'Z');

export function parseArchive(text) {
  const data = JSON.parse(text);
  if (!data || !Array.isArray(data.sessions)) throw new Error('not an archive');
  return data.sessions
    .filter(s => typeof s.end === 'string' && !Number.isNaN(Date.parse(s.end))
      && Number.isInteger(s.minutes) && s.minutes >= 1 && s.minutes <= 240)
    .map(s => ({ end: isoSeconds(Date.parse(s.end)), minutes: s.minutes }));
}

// ---- Flip detection ---------------------------------------------------

/** Two stable, opposite poses in the plane of the screen make a flip. Fed
 *  with the screen-plane gravity direction (x, y) and its out-of-plane part z. */
export class FlipDetector {
  constructor() { this.baseline = null; this.candidate = null; this.samples = 0; }

  ingest(x, y, z) {
    const length = Math.hypot(x, y);
    if (length < 0.8 || Math.abs(z) > 0.55) { this.candidate = null; this.samples = 0; return false; }
    const dir = [x / length, y / length];
    const dot = (a, b) => a[0] * b[0] + a[1] * b[1];
    if (this.candidate && dot(this.candidate, dir) > 0.97) this.samples += 1;
    else { this.candidate = dir; this.samples = 1; }
    if (this.samples !== 6) return false;
    if (!this.baseline) { this.baseline = dir; return false; }
    const alignment = dot(this.baseline, dir);
    if (alignment < -0.91) { this.baseline = dir; return true; }
    if (alignment > 0.95) this.baseline = dir;
    return false;
  }
}
