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
