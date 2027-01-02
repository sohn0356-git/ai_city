import { WIDTH, HEIGHT } from './mapLayout.mjs';

// Presentation-only. The observed time and currently stored route determine
// what is drawn: no new actions, positions or simulation records are created.
export function cityLight(at) {
  const value = typeof at === 'number' ? at : Date.parse(at);
  const local = new Date(value + 9 * 60 * 60 * 1000); // fixed KST (UTC+9)
  if (!Number.isFinite(local.getTime())) return { phase: 'unknown', label: '시각 미확인', clock: '—', icon: null };
  const hour = local.getUTCHours();
  const minute = local.getUTCMinutes();
  const clock = String(hour).padStart(2, '0') + ':' + String(minute).padStart(2, '0');
  if (hour < 5 || hour >= 20) return { phase: 'night', label: '밤', clock, icon: 'moon' };
  if (hour < 8) return { phase: 'dawn', label: '아침', clock, icon: 'sun' };
  if (hour < 17) return { phase: 'day', label: '낮', clock, icon: 'sun' };
  return { phase: 'dusk', label: '저녁', clock, icon: 'sunset' };
}

export function residentVisual(resident) {
  if (resident.waiting) return 'waiting';
  if (resident.activity?.actionType === 'social') return 'social';
  switch (resident.activity?.kind) {
    case 'walking': return 'move';
    case 'working': return ['prepare', 'search', 'explore', 'fight'].includes(resident.activity.actionType) ? 'adventure' : 'work';
    case 'resting': return 'rest';
    case 'fighting': return 'adventure';
    default: return 'waiting';
  }
}

// The life view and older saved plans both expose their actual step.path.
// Never infer a destination from a label or draw a route for ended activities.
export function residentRoute(resident) {
  if (!resident || resident.waiting || resident.activity?.kind !== 'walking') return null;
  const path = resident.activity.step?.path;
  if (!Array.isArray(path) || path.length < 2 || path.length > 128 ||
      !path.every(p => Number.isFinite(p?.x) && Number.isFinite(p?.y) &&
        p.x >= 0 && p.x <= 100 && p.y >= 0 && p.y <= 100)) return null;
  if (!path.some(p => p.x !== path[0].x || p.y !== path[0].y)) return null;
  return path.map(({ x, y }) => ({ x, y }));
}

// CSS arrow points along the actual active segment, not the final destination.
// Position interpolation uses the same normalized path distance as the engine.
export function residentHeading(resident) {
  const path = residentRoute(resident);
  const progress = resident?.activity?.progress;
  if (!path || !Number.isFinite(progress) || progress < 0 || progress >= 1) return null;
  const segments = path.slice(1).map((point,i) => ({dx:point.x-path[i].x,dy:point.y-path[i].y}))
    .map(s => ({...s,len:Math.hypot(s.dx,s.dy)})).filter(s=>s.len>0);
  let distance = progress * segments.reduce((sum,s)=>sum+s.len,0);
  for (const [i,s] of segments.entries()) {
    if (distance < s.len || i === segments.length-1)
      return Math.atan2(s.dy*HEIGHT,s.dx*WIDTH)*180/Math.PI;
    distance -= s.len;
  }
  return null;
}

// Presentation-only observation controls. Activity counts are derived from the
// exact frame (including replay); zero is a legitimate observation.
export const MAP_ACTIVITIES = [
  ['move', '이동'], ['work', '일'], ['social', '대화'],
  ['rest', '휴식'], ['adventure', '탐험'], ['waiting', '대기'],
];
export function mapActivityCounts(residents) {
  const counts = Object.fromEntries(MAP_ACTIVITIES.map(([kind]) => [kind, 0]));
  for (const resident of residents) counts[residentVisual(resident)]++;
  return counts;
}

// Nearer residents draw above those farther back. The selection and keyboard
// focus are elevated by CSS so a dense crowd never obscures the inspected one.
export function residentMapDepth(y) {
  return 10 + Math.round(Math.max(0, Math.min(100, Number.isFinite(y) ? y : 0)) * 10);
}

export function residentMapOpacity(resident, selected, building, activity) {
  if (selected && resident.player.id === selected) return 1;
  if ((selected && activity === 'all' && resident.player.id !== selected) ||
      (building !== 'all' && resident.placeId !== building) ||
      (activity !== 'all' && residentVisual(resident) !== activity)) return 0.26;
  return 1;
}

export const showMapNames = scale => Number.isFinite(scale) && scale >= 1.25;

// When storage is behind, show a bounded local preview from the last real
// snapshot as it evolves rather than jumping to its frozen horizon instantly.
// Never claim this is the actual wall-clock state or persist a preview.
export function observationClock(updatedAt, now, seenAt, horizon = 10 * 60000) {
  const saved = Date.parse(updatedAt);
  if (![saved, now, seenAt, horizon].every(Number.isFinite) || horizon <= 0)
    return { at: null, delayed: false };
  const delayed = seenAt > saved + horizon;
  const elapsed = Math.max(0, now - seenAt);
  const time = delayed ? saved + Math.floor(elapsed / 5000) * 5000 : now;
  return { at: Math.max(saved, Math.min(saved + horizon, time)), delayed };
}

export function residentActivityCue(resident) {
  const type = resident?.waiting ? null : resident?.activity?.actionType;
  const cues = {
    move: ['이동', 'map'], work: ['작업', 'zap'], buy_food: ['장보기', 'coins'],
    social: ['대화', 'users'], eat: ['식사', 'utensils'], rest: ['휴식', 'moon'],
    treat: ['치료', 'heart'], prepare: ['준비', 'sparkles'], search: ['수색', 'search'],
    explore: ['탐험', 'sparkles'], fight: ['전투', 'zap'],
  };
  const fallback = { move:['이동','map'], work:['작업','zap'], social:['대화','users'],
    rest:['휴식','moon'], adventure:['탐험','sparkles'], waiting:['대기',null] };
  const [label, icon] = (Object.hasOwn(cues, type) ? cues[type] : fallback[residentVisual(resident || {})]);
  return { label, icon };
}

export function residentActivityCaption(resident) {
  const cue = residentActivityCue(resident);
  if (resident?.waiting || resident?.activity?.kind === 'walking' || !resident?.activity) return cue.label;
  const label = typeof resident.summary === 'string' ? resident.summary.trim() : '';
  return label ? Array.from(label).slice(0, 24).join('') + (Array.from(label).length > 24 ? '…' : '') : cue.label;
}
