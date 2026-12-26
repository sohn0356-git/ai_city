import { unpackArchiveFields } from './archive-fields.mjs';

export async function readGzipJSON(response, { maxBytes = Infinity } = {}) {
  // Some hosts set Content-Encoding and browsers already decompress .json.gz files.
  const bytes = new Uint8Array(await response.arrayBuffer());
  let text;
  if (bytes[0] === 0x1f && bytes[1] === 0x8b) {
    const stream = new Blob([bytes]).stream().pipeThrough(new DecompressionStream('gzip'));
    const reader = stream.getReader(), decoder = new TextDecoder();
    const parts = [];
    let total = 0;
    try {
      for (;;) {
        const { done, value } = await reader.read();
        if (done) break;
        total += value.byteLength;
        if (total > maxBytes) throw Error('Archive too large for safe replay');
        parts.push(decoder.decode(value, { stream: true }));
      }
      parts.push(decoder.decode());
      text = parts.join('');
    } catch (error) {
      await reader.cancel().catch(() => {});
      throw error;
    } finally {
      reader.releaseLock();
    }
  } else {
    if (bytes.byteLength > maxBytes) throw Error('Archive too large for safe replay');
    text = new TextDecoder().decode(bytes);
  }
  return JSON.parse(text);
}

export async function readArchiveResponse(response, loadChunk) {
  const value = unpackArchiveFields(await readGzipJSON(response, { maxBytes: 64 * 1024 * 1024 }));
  if (
    value.schemaVersion !== 1 ||
    !Array.isArray(value.logs) ||
    !Array.isArray(value.replayActors) ||
    !Number.isFinite(Date.parse(value.updatedAt))
  )
    throw Error('Invalid archive');
  if (value.ledgerChunks) {
    if (!loadChunk) throw Error('Missing archive chunk loader');
    const restore = async (entry) => {
      if (Object.hasOwn(entry, 'inline')) return entry.inline;
      if (!Array.isArray(entry.chunks) || !Number.isSafeInteger(entry.count) || entry.count < 0)
        throw Error('Invalid archive ledger');
      const records = [];
      // Keep downloads bounded on mobile, and avoid spreading a huge array.
      for (let i = 0; i < entry.chunks.length; i += 6) {
        const chunks = await Promise.all(entry.chunks.slice(i, i + 6).map(async (path) => {
          if (!/^life\/ledger\/[a-f0-9]{64}\.json\.gz$/.test(path)) throw Error('Invalid chunk path');
          const items = await loadChunk(path);
          if (!Array.isArray(items)) throw Error('Invalid ledger chunk');
          return items;
        }));
        for (const chunk of chunks) for (const item of chunk) records.push(item);
      }
      if (records.length !== entry.count) throw Error('Incomplete archive ledger');
      return records;
    };
    value.ledger = {};
    for (const [key, entry] of Object.entries(value.ledgerChunks)) {
      if (key === 'economy') {
        value.ledger.economy = {};
        for (const [name, part] of Object.entries(entry))
          value.ledger.economy[name] = await restore(part);
      } else value.ledger[key] = await restore(entry);
    }
    delete value.ledgerChunks;
  }
  if (!value.ledger) throw Error('Missing ledger');
  return value;
}

/** Only the current request can change the selected replay or its status. */
export function createArchiveSelection() {
  let current = null;
  return {
    cancel() {
      current?.abort();
      current = null;
    },
    async load(loadValue, { onStart, onValue, onError, onFinish }, timeoutMs = 60000) {
      current?.abort();
      const controller = new AbortController();
      current = controller;
      onStart();
      const timeout = setTimeout(() => controller.abort('timeout'), timeoutMs);
      try {
        const value = await loadValue(controller.signal);
        if (current !== controller) return;
        if (controller.signal.aborted) throw Error('Archive request cancelled');
        if (!value.replayActors || !Array.isArray(value.logs)) throw Error('Invalid archive');
        onValue(value);
      } catch (error) {
        if (current === controller && (!controller.signal.aborted || controller.signal.reason === 'timeout'))
          onError(error);
      } finally {
        clearTimeout(timeout);
        if (current === controller) {
          current = null;
          onFinish();
        }
      }
    },
  };
}
