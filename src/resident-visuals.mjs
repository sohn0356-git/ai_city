import { hashSeed } from './simulation/catalog.mjs';

// The first 22 historical sprites stay exactly as published. Each of the next
// 168 residents has a stable, distinct variation of the existing pixel art.
export function residentSprite(id) {
  const key = String(id);
  if (key === 'p022') return { file: 'maintenance-v17.png', columns: 2, rows: 2, index: 0 };
  const match = /^p(\d+)$/.exec(key);
  const n = match ? Number(match[1]) : 0;
  if (n >= 1 && n <= 21) return { file: 'residents-v12.png', columns: 5, rows: 5, index: n - 1 };
  const index = Number.isSafeInteger(n) && n >= 23 ? (n - 23) % 168 : hashSeed(key) % 168;
  return { file: 'resident-variants-v23.png', columns: 12, rows: 14, index };
}

export function spriteBackground({ columns, rows, index }) {
  return { backgroundSize: `${columns*100}% ${rows*100}%`,
    backgroundPosition: `${(index%columns)/(columns-1)*100}% ${Math.floor(index/columns)/(rows-1)*100}%` };
}
