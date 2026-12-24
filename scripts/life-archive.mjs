import { createReadStream, createWriteStream } from 'node:fs';
import { createGunzip, createGzip } from 'node:zlib';
import { pipeline } from 'node:stream/promises';
import { Readable } from 'node:stream';

// Parse individual top-level fields and individual logs, never the entire archive string.
export async function readArchive(path) {
  const result = {};
  let key = null, token = '', depth = 0, quoted = false, escaped = false;
  let mode = 'start';
  function finish() {
    const value = JSON.parse(token);
    token = '';
    if (mode === 'key') { key = value; mode = 'colon'; }
    else if (mode === 'log') { result.logs.push(value); mode = 'logEnd'; }
    else { Object.defineProperty(result, key, { value, enumerable: true, writable: true, configurable: true }); mode = 'fieldEnd'; }
  }
  await pipeline(createReadStream(path), createGunzip(), async function (source) {
    source.setEncoding('utf8');
    for await (const chunk of source) {
      for (const c of chunk) {
        if (token) {
          if (!quoted && depth === 0 && /[\s,\]}]/.test(c)) {
            finish();
          } else {
            token += c;
            if (quoted) {
              if (escaped) escaped = false;
              else if (c === '\\') escaped = true;
              else if (c === '"') quoted = false;
            } else if (c === '"') quoted = true;
            else if (c === '{' || c === '[') depth++;
            else if (c === '}' || c === ']') depth--;
            if (!quoted && depth === 0 && (c === '"' || c === '}' || c === ']')) finish();
            continue;
          }
        }
        if (/\s/.test(c)) continue;
        if (mode === 'start' && c === '{') { mode = 'firstKey'; continue; }
        if (mode === 'firstKey' && c === '}') { mode = 'done'; continue; }
        if ((mode === 'firstKey' || mode === 'nextKey') && c === '"') mode = 'key';
        else if (mode === 'colon' && c === ':') { mode = 'value'; continue; }
        else if (mode === 'value' && key === 'logs' && c === '[') { result.logs = []; mode = 'firstLog'; continue; }
        else if (mode === 'firstLog' && c === ']') { mode = 'fieldEnd'; continue; }
        else if (mode === 'firstLog' || mode === 'nextLog') mode = 'log';
        else if (mode === 'logEnd' && c === ',') { mode = 'nextLog'; continue; }
        else if (mode === 'logEnd' && c === ']') { mode = 'fieldEnd'; continue; }
        else if (mode === 'fieldEnd' && c === ',') { mode = 'nextKey'; continue; }
        else if (mode === 'fieldEnd' && c === '}') { mode = 'done'; continue; }
        else if (mode !== 'value') throw new SyntaxError('Invalid archive JSON: ' + mode);
        token = c;
        quoted = c === '"';
        depth = c === '{' || c === '[' ? 1 : 0;
      }
    }
  });
  if (mode !== 'done' || token || !Array.isArray(result.logs)) throw new SyntaxError('Incomplete archive');
  return result;
}

export async function writeArchive(path, archive) {
  function* chunks() {
    yield '{';
    let first = true;
    for (const [key, value] of Object.entries(archive)) {
      if (value === undefined) continue;
      if (!first) yield ',';
      first = false;
      yield JSON.stringify(key) + ':';
      if (key !== 'logs') { yield JSON.stringify(value); continue; }
      yield '[';
      for (let i = 0; i < value.length; i++) {
        if (i) yield ',';
        yield JSON.stringify(value[i]);
      }
      yield ']';
    }
    yield '}';
  }
  await pipeline(Readable.from(chunks()), createGzip({ level: 9 }), createWriteStream(path));
}
