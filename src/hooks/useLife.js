import { useCallback, useEffect, useRef, useState } from 'react';
import { readGzipJSON } from '../simulation/archive-client.mjs';
export default function useLife(enabled) {
  const [life, setLife] = useState(null),
    [history, setHistory] = useState([]),
    [error, setError] = useState('');
  const refreshRef = useRef(() => {});
  useEffect(() => {
    if (!enabled) return;
    let alive = true,
      controller = null;
    const refresh = async () => {
      if (controller) return;
      controller = new AbortController();
      const timeout = setTimeout(() => controller?.abort(), 60000);
      try {
        const indexResponse = await fetch(`${import.meta.env.BASE_URL}life/index.json`, {
          cache: 'no-store',
          signal: controller.signal,
        });
        if (!indexResponse.ok && indexResponse.status !== 404) throw Error('Life index unavailable');
        const index = indexResponse.ok ? await indexResponse.json() : {};
        const snapshot = index.snapshot;
        if (snapshot && (snapshot.path !== 'life/current.json.gz' || snapshot.encoding !== 'gzip'))
          throw Error('Invalid life snapshot reference');
        const response = await fetch(import.meta.env.BASE_URL + (snapshot?.path || 'life.json'), {
          cache: 'no-store',
          signal: controller.signal,
        });
        if (response.status === 404 && !snapshot) {
          if (alive) {
            setLife(null);
            setError('');
          }
          return;
        }
        if (!response.ok) throw Error('Life unavailable');
        const value = snapshot ? await readGzipJSON(response) : await response.json();
        if (
          value.schemaVersion !== 1 ||
          !Array.isArray(value.actors) ||
          value.actors.length > 100 ||
          !Array.isArray(value.logs) ||
          !value.replayActors ||
          !Number.isFinite(Date.parse(value.updatedAt)) ||
          (snapshot && snapshot.updatedAt !== value.updatedAt)
        )
          throw Error('Invalid life snapshot');
        if (alive) {
          setLife((current) =>
            current && Date.parse(current.updatedAt) >= Date.parse(value.updatedAt)
              ? current
              : value,
          );
          setError('');
        }
        if (alive) setHistory(index.days || []);
      } catch {
        if (alive) setError('자율 세계의 최신 저장 기록을 가져오지 못했어요.');
      } finally {
        clearTimeout(timeout);
        controller = null;
      }
    };
    const visible = () => {
      if (!document.hidden) refresh();
    };
    refreshRef.current = refresh;
    refresh();
    const interval = setInterval(visible, 30000);
    document.addEventListener('visibilitychange', visible);
    window.addEventListener('online', visible);
    return () => {
      alive = false;
      controller?.abort();
      clearInterval(interval);
      document.removeEventListener('visibilitychange', visible);
      window.removeEventListener('online', visible);
    };
  }, [enabled]);
  return { life, history, error, reload: useCallback(() => refreshRef.current(), []) };
}
