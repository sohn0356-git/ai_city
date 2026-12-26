// Versioned, lossless dictionary for recurring large resident fields.
// JSON-gzip's short sliding window cannot deduplicate distant snapshots.
// Only future hourly archives use it; legacy plain JSON is still accepted.
const encoding = 'resident-fields-v1';
const keys = new Set(['relationships', 'skills', 'memory']);
const marker = '$residentField';

export function packArchiveFields(archive) {
  const dictionary = [], refs = new Map();
  let collision = false;
  const packed = JSON.parse(JSON.stringify(archive, (key, value) => {
    if (value && typeof value === 'object' && Object.hasOwn(value, marker)) collision = true;
    if (!keys.has(key) || !value || typeof value !== 'object') return value;
    const json = JSON.stringify(value);
    if (!refs.has(json)) {
      refs.set(json, dictionary.length);
      dictionary.push(value);
    }
    return { [marker]: refs.get(json) };
  }));
  // Refuse to encode ambiguous input. All original information remains intact.
  if (collision || !dictionary.length) return archive;
  return { archiveEncoding: encoding, dictionary, archive: packed };
}

export function unpackArchiveFields(value) {
  if (!Object.hasOwn(value, 'archiveEncoding')) return value;
  if (value.archiveEncoding !== encoding || !Array.isArray(value.dictionary) || !value.archive)
    throw Error('Invalid archive field dictionary');
  const visit = (node) => {
    if (!node || typeof node !== 'object') return node;
    if (Array.isArray(node)) return node.map(visit);
    if (Object.hasOwn(node, marker)) {
      const index = node[marker];
      if (Object.keys(node).length !== 1 || !Number.isSafeInteger(index) ||
          index < 0 || index >= value.dictionary.length ||
          !value.dictionary[index] || typeof value.dictionary[index] !== 'object')
        throw Error('Invalid archive field reference');
      // Separate copies preserve the original JSON's independent object semantics.
      return structuredClone(value.dictionary[index]);
    }
    return Object.fromEntries(Object.entries(node).map(([key, field]) => [key, visit(field)]));
  };
  return visit(value.archive);
}
