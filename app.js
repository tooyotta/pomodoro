import * as L from './logic.js';
import { createSand, paletteFor } from './sand.js';
import { renderShare } from './share.js';

const $ = id => document.getElementById(id);
const params = new URLSearchParams(location.search);
// ?demo fills believable history in memory only, for screenshots and trying things out.
const demo = params.has('demo');

const KEYS = { sessions: 'sunapomo.sessions', state: 'sunapomo.state', settings: 'sunapomo.settings' };
const read = (key, fallback) => { try { return JSON.parse(localStorage.getItem(key)) ?? fallback; } catch { return fallback; } };
const write = (key, value) => { if (demo) return; try { localStorage.setItem(key, JSON.stringify(value)); } catch { /* private mode */ } };

const DEFAULT_SETTINGS = { ...L.DEFAULT_DURATIONS, autoBreak: false, flip: true, sound: true, notify: false, awake: true };
const settings = { ...DEFAULT_SETTINGS, ...read(KEYS.settings, {}) };
const durations = () => ({ focus: settings.focus, shortBreak: settings.shortBreak, longBreak: settings.longBreak, cycle: settings.cycle });

let sessions = demo ? demoSessions() : read(KEYS.sessions, { sessions: [] }).sessions || [];
let state = read(KEYS.state, null) || L.initial('pomodoro', durations());
if (demo) state = L.initial(params.get('demo') === 'life' ? 'life' : 'pomodoro', durations());
if (params.has('elapsed')) state = L.start(state, Date.now() - Number(params.get('elapsed')) * 1000);

const sand = createSand($('glass'));

function saveSessions() { write(KEYS.sessions, { version: 1, sessions }); }
function commit() { write(KEYS.state, state); render(); syncWakeLock(); }

// ---- Clock ------------------------------------------------------------

function refresh() {
  const result = L.settle(state, Date.now(), durations(), settings.autoBreak);
  if (!result.completions.length) return;
  state = result.state;
  for (const done of result.completions) {
    if (done.phase === 'focus') sessions.push({ end: L.isoSeconds(done.end), minutes: done.minutes });
  }
  saveSessions();
  const latest = result.completions.at(-1);
  if (Date.now() - latest.end < 3000) celebrate(latest.phase);
  commit();
}

setInterval(() => { refresh(); render(); }, 250);
document.addEventListener('visibilitychange', () => { refresh(); render(); });

// ---- Rendering --------------------------------------------------------

const PHASE_LABEL = { shortBreak: '休憩', longBreak: '長い休憩', life: '睡眠を除いた、一日の時間' };

function format(ms) {
  const total = Math.ceil(ms / 1000);
  const h = Math.floor(total / 3600), m = Math.floor(total % 3600 / 60), s = total % 60;
  const pad = n => String(n).padStart(2, '0');
  return h ? `${h}:${pad(m)}:${pad(s)}` : `${pad(m)}:${pad(s)}`;
}

function statusText() {
  if (state.finished) {
    if (state.phase === 'focus') return '1ポモ完了。ひっくり返して休憩へ';
    if (state.phase === 'life') return 'おつかれさまでした';
    return '休憩おわり。ひっくり返して次の集中へ';
  }
  if (L.isRunning(state)) {
    return { focus: '砂が落ちきるまで、ひとつのことに', life: '大切な時間が、流れています' }[state.phase] || 'ひと息ついて';
  }
  if (L.isPaused(state)) return '一時停止中';
  return motionActive ? 'スマホを逆さに返すと始まります' : '準備ができました';
}

function primaryText() {
  if (L.isRunning(state)) return ['❚❚', '一時停止'];
  if (L.isPaused(state)) return ['▶', '再開'];
  if (state.finished) {
    if (state.mode === 'life') return ['▶', 'もう一度'];
    return ['▶', state.phase === 'focus' ? '休憩する' : '次の集中へ'];
  }
  return ['▶', L.isBreak(state.phase) ? '休憩する' : '集中をはじめる'];
}

function todayStats() {
  const days = L.byDay(sessions);
  return { days, today: days.get(L.dayKey(Date.now())) || { count: 0, minutes: 0 }, streak: L.streak(days, Date.now()) };
}

let lastSummary = '';
function render() {
  const now = Date.now();
  const d = durations();
  document.body.dataset.phase = state.phase;
  const time = format(L.remaining(state, now));
  $('time').textContent = time;
  $('phaseLabel').textContent = state.phase === 'focus'
    ? `集中 ${Math.min(state.completedInCycle + 1, d.cycle)}/${d.cycle}` : PHASE_LABEL[state.phase];
  const dots = $('cycleDots');
  if (state.mode === 'pomodoro') {
    dots.innerHTML = Array.from({ length: d.cycle }, (_, i) => `<i class="${i < state.completedInCycle ? 'on' : ''}"></i>`).join('');
  } else dots.innerHTML = '';
  $('status').textContent = statusText();
  const [icon, label] = primaryText();
  $('primaryIcon').textContent = icon;
  $('primaryLabel').textContent = label;
  $('reset').disabled = L.isPristine(state);
  $('skip').classList.toggle('hidden', state.mode !== 'pomodoro');
  const canChange = !L.isRunning(state) && !L.isPaused(state);
  for (const button of document.querySelectorAll('[data-mode]')) {
    button.setAttribute('aria-checked', String(button.dataset.mode === state.mode));
    button.disabled = !canChange && button.dataset.mode !== state.mode;
  }
  const summary = JSON.stringify([sessions.length, L.dayKey(now)]);
  if (summary !== lastSummary) {
    lastSummary = summary;
    const { today, streak } = todayStats();
    $('todayCount').textContent = today.count;
    $('streakCount').textContent = streak;
    $('todayChip').setAttribute('aria-label', `今日${today.count}ポモ、${streak}日連続。記録を見る`);
  }
  document.title = L.isRunning(state) ? `${time} ${$('phaseLabel').textContent}｜ポモドーロ砂時計` : 'ポモドーロ砂時計｜ひっくり返して集中するタイマー';
  sand.update(1 - L.progress(state, now), L.isRunning(state), paletteFor(state.phase));
}

// ---- Actions ----------------------------------------------------------

function act(change) {
  unlockAudio();
  askNotifications();
  state = change(state);
  commit();
}

$('primary').onclick = () => { requestMotion(); act(s => L.toggle(s, Date.now(), durations())); };
$('glass').onclick = () => act(s => L.toggle(s, Date.now(), durations()));
$('reset').onclick = () => act(L.reset);
$('skip').onclick = () => act(s => L.skip(s, durations()));
for (const button of document.querySelectorAll('[data-mode]')) {
  button.onclick = () => {
    if (button.dataset.mode === state.mode || L.isRunning(state) || L.isPaused(state)) return;
    state = L.initial(button.dataset.mode, durations());
    commit();
  };
}
document.addEventListener('keydown', event => {
  if (event.target.closest('input, dialog') || event.metaKey || event.ctrlKey || event.altKey) return;
  if (event.code === 'Space') { event.preventDefault(); $('primary').click(); }
  if (event.key === 'r' || event.key === 'R') $('reset').click();
});

// ---- Sound, notifications, wake lock ----------------------------------

let audio;
function unlockAudio() {
  if (!settings.sound) return;
  try { audio ||= new (window.AudioContext || window.webkitAudioContext)(); audio.resume(); } catch { /* unsupported */ }
}

function chime() {
  if (!settings.sound || !audio) return;
  [523.25, 659.25, 783.99].forEach((hz, i) => {
    const o = audio.createOscillator(), g = audio.createGain(), t = audio.currentTime + i * 0.2;
    o.frequency.value = hz;
    g.gain.setValueAtTime(0, t);
    g.gain.linearRampToValueAtTime(0.09, t + 0.02);
    g.gain.exponentialRampToValueAtTime(0.001, t + 1.2);
    o.connect(g); g.connect(audio.destination);
    o.start(t); o.stop(t + 1.3);
  });
}

function askNotifications() {
  if (settings.notify && 'Notification' in window && Notification.permission === 'default') Notification.requestPermission();
}

function celebrate(phase) {
  chime();
  navigator.vibrate?.([80, 60, 80]);
  const text = phase === 'focus' ? ['1ポモ完了', 'おつかれさま。ひっくり返して休憩しましょう。']
    : phase === 'life' ? ['命の砂時計', '砂が落ちきりました。'] : ['休憩おわり', '次の集中を始めましょう。'];
  $('announce').textContent = text.join('。');
  if (settings.notify && document.hidden && 'Notification' in window && Notification.permission === 'granted') {
    try { new Notification(text[0], { body: text[1], icon: 'assets/icon-192.png' }); } catch { /* mobile requires a service worker */ }
  }
}

let wakeLock = null;
async function syncWakeLock() {
  const want = settings.awake && L.isRunning(state) && !document.hidden;
  try {
    if (want && !wakeLock && 'wakeLock' in navigator) {
      wakeLock = await navigator.wakeLock.request('screen');
      wakeLock.addEventListener('release', () => { wakeLock = null; });
    } else if (!want && wakeLock) {
      await wakeLock.release();
      wakeLock = null;
    }
  } catch { wakeLock = null; }
}
document.addEventListener('visibilitychange', syncWakeLock);

// ---- Turning the phone over -------------------------------------------

const detector = new L.FlipDetector();
const touch = matchMedia('(pointer: coarse)').matches;
let motionActive = false, listening = false;

function onMotion(event) {
  const g = event.accelerationIncludingGravity;
  if (!g || g.x === null) return;
  motionActive = true;
  const n = 9.81;
  // Sign conventions differ between browsers; a flip only compares opposite poses.
  if (settings.flip && detector.ingest(g.x / n, g.y / n, g.z / n)) {
    const result = L.flip(state, Date.now(), durations());
    if (result.acted) { navigator.vibrate?.(40); act(() => result.state); }
  }
}

function onOrientation(event) {
  if (event.beta === null) return;
  // beta is about +90° held upright and −90° held upside down on every browser.
  const app = $('app');
  if (event.beta < -45) app.classList.add('upside-down');
  else if (event.beta > 45) app.classList.remove('upside-down');
}

function listen() {
  if (listening) return;
  listening = true;
  addEventListener('devicemotion', onMotion);
  addEventListener('deviceorientation', onOrientation);
  $('motionEnable').hidden = true;
}

async function requestMotion() {
  if (!touch || !settings.flip || listening) return;
  try {
    if (typeof DeviceMotionEvent?.requestPermission === 'function') {
      const [motion] = await Promise.all([DeviceMotionEvent.requestPermission(), DeviceOrientationEvent.requestPermission?.()]);
      if (motion !== 'granted') return;
    }
    listen();
  } catch { /* denied or not from a tap */ }
}

if (touch && settings.flip) {
  if (typeof window.DeviceMotionEvent?.requestPermission === 'function') $('motionEnable').hidden = false;
  else listen();
}
$('motionEnable').onclick = requestMotion;

// ---- Sheets -----------------------------------------------------------

for (const button of document.querySelectorAll('[data-open]')) button.onclick = () => open(button.dataset.open);
$('todayChip').onclick = () => open('history');
for (const button of document.querySelectorAll('[data-close]')) button.onclick = () => button.closest('dialog').close();
for (const dialog of document.querySelectorAll('dialog')) {
  dialog.addEventListener('click', event => { if (event.target === dialog) dialog.close(); });
}

function open(name) {
  ({ history: renderHistory, share: renderSharePreview, settings: renderSettings })[name]();
  $(name).showModal();
}

const minutesLabel = m => m >= 60 ? `${Math.floor(m / 60)}時間${m % 60}分` : `${m}分`;

function renderHistory() {
  const { days, today, streak } = todayStats();
  $('tToday').textContent = today.count;
  $('tTodayMin').textContent = minutesLabel(today.minutes);
  $('tStreak').textContent = streak;
  $('tLongest').textContent = L.longestStreak(days);
  $('tTotal').textContent = sessions.length;
  $('tTotalMin').textContent = minutesLabel(sessions.reduce((sum, s) => sum + s.minutes, 0));

  const todayKey = L.dayKey(Date.now());
  const grass = $('grass');
  grass.innerHTML = '';
  for (const week of L.weeks(Date.now(), 26)) {
    for (const key of week) {
      const cell = document.createElement('button');
      const count = days.get(key)?.count || 0;
      cell.dataset.l = L.level(count);
      cell.setAttribute('aria-label', `${key.replace(/^\d+-0?(\d+)-0?(\d+)$/, '$1月$2日')} ${count}ポモ`);
      if (key > todayKey) { cell.className = 'future'; cell.tabIndex = -1; }
      cell.onclick = () => {
        grass.querySelector('[aria-selected="true"]')?.removeAttribute('aria-selected');
        cell.setAttribute('aria-selected', 'true');
        const stat = days.get(key) || { count: 0, minutes: 0 };
        const date = new Date(`${key}T12:00:00`);
        $('grassInfo').textContent = `${date.toLocaleDateString('ja-JP', { month: 'long', day: 'numeric', weekday: 'short' })}　${stat.count}ポモ・${minutesLabel(stat.minutes)}`;
      };
      grass.append(cell);
    }
  }
  $('recent').innerHTML = sessions.length
    ? sessions.slice(-20).reverse().map(s => {
      const date = new Date(s.end);
      return `<li><span>${date.toLocaleString('ja-JP', { month: 'long', day: 'numeric', hour: '2-digit', minute: '2-digit' })}</span><span>${s.minutes}分</span></li>`;
    }).join('')
    : '<p class="muted">まだ記録がありません。砂が落ちきると1ポモです。</p>';
}

let shareStyle = 'sticker' === params.get('style') ? 'sticker' : 'card', shareBlob = null, previewURL = '';
for (const button of document.querySelectorAll('[data-style]')) {
  button.onclick = () => { shareStyle = button.dataset.style; renderSharePreview(); };
}

async function renderSharePreview() {
  for (const button of document.querySelectorAll('[data-style]')) button.setAttribute('aria-checked', String(button.dataset.style === shareStyle));
  const { days, today, streak } = todayStats();
  shareBlob = await renderShare({ count: today.count, minutes: today.minutes, streak, days, sticker: shareStyle === 'sticker' });
  if (previewURL) URL.revokeObjectURL(previewURL);
  previewURL = URL.createObjectURL(shareBlob);
  $('sharePreview').src = previewURL;
}

$('shareButton').onclick = async () => {
  if (!shareBlob) return;
  const file = new File([shareBlob], `sunapomo-${L.dayKey(Date.now())}.png`, { type: 'image/png' });
  if (navigator.canShare?.({ files: [file] })) {
    try { await navigator.share({ files: [file], title: '今日のポモドーロ' }); } catch { /* cancelled */ }
  } else {
    download(file);
  }
};

function download(file) {
  const a = document.createElement('a');
  a.href = URL.createObjectURL(file);
  a.download = file.name;
  a.click();
  setTimeout(() => URL.revokeObjectURL(a.href), 1000);
}

// ---- Settings ---------------------------------------------------------

const NUMBER_FIELDS = { sFocus: ['focus', 1, 120], sShort: ['shortBreak', 1, 60], sLong: ['longBreak', 1, 60], sCycle: ['cycle', 2, 8] };
const CHECK_FIELDS = { sAuto: 'autoBreak', sFlip: 'flip', sSound: 'sound', sNotify: 'notify', sAwake: 'awake' };

function renderSettings() {
  for (const [id, [key]] of Object.entries(NUMBER_FIELDS)) $(id).value = settings[key];
  for (const [id, key] of Object.entries(CHECK_FIELDS)) $(id).checked = settings[key];
  $('settingsMessage').textContent = '';
}

for (const [id, [key, min, max]] of Object.entries(NUMBER_FIELDS)) {
  $(id).onchange = () => {
    const value = Math.round(Number($(id).value));
    settings[key] = Number.isFinite(value) ? Math.min(max, Math.max(min, value)) : DEFAULT_SETTINGS[key];
    $(id).value = settings[key];
    write(KEYS.settings, settings);
    state = L.apply(state, durations());
    commit();
  };
}
for (const [id, key] of Object.entries(CHECK_FIELDS)) {
  $(id).onchange = () => {
    settings[key] = $(id).checked;
    write(KEYS.settings, settings);
    if (key === 'notify' && settings.notify) askNotifications();
    if (key === 'flip' && settings.flip) requestMotion();
    if (key === 'flip' && !settings.flip) $('app').classList.remove('upside-down');
    commit();
  };
}

$('exportBtn').onclick = () => {
  const blob = new Blob([JSON.stringify({ version: 1, sessions }, null, 2)], { type: 'application/json' });
  download(new File([blob], 'sunapomo-sessions.json', { type: 'application/json' }));
};

$('importFile').onchange = async () => {
  const file = $('importFile').files[0];
  if (!file) return;
  try {
    const incoming = L.parseArchive(await file.text());
    const merged = new Map([...sessions, ...incoming].map(s => [`${s.end}|${s.minutes}`, s]));
    sessions = [...merged.values()].sort((a, b) => Date.parse(a.end) - Date.parse(b.end));
    saveSessions();
    $('settingsMessage').textContent = `${incoming.length}件の記録を読み込みました。`;
    lastSummary = '';
    render();
  } catch {
    $('settingsMessage').textContent = '読み込めませんでした。ポモドーロ砂時計で書き出したJSONを選んでください。';
  }
  $('importFile').value = '';
};

$('eraseBtn').onclick = () => {
  if (!sessions.length || !confirm('すべての記録を消去しますか?元に戻せません。')) return;
  sessions = [];
  saveSessions();
  lastSummary = '';
  render();
};

// ---- Demo data --------------------------------------------------------

function demoSessions() {
  const list = [];
  const today = new Date();
  for (let back = 0; back < 150; back++) {
    const roll = (back * 37 + 11) % 10;
    const count = back < 12 ? 2 + (back * 5) % 6 : roll < 3 ? 0 : roll < 6 ? 2 : roll < 9 ? 4 : 8;
    for (let i = 0; i < count; i++) {
      const end = new Date(today.getFullYear(), today.getMonth(), today.getDate() - back, 9 + i, 25);
      if (end < today) list.push({ end: L.isoSeconds(end.getTime()), minutes: 25 });
    }
  }
  return list.sort((a, b) => Date.parse(a.end) - Date.parse(b.end));
}

refresh();
render();
if (params.get('open')) open(params.get('open'));
