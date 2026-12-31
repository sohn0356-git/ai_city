import { useCallback, useEffect, useRef, useState } from 'react';
import { emptyLife, loadLife } from './life-poll.mjs';

export default function useLife(enabled) {
  const [data, setData] = useState(emptyLife), [error, setError] = useState('');
  const accepted = useRef(data);
  const refreshRef = useRef(() => {});
  useEffect(() => {
    if (!enabled) return;
    let alive = true, controller = null;
    const refresh = async (force = false) => {
      if (controller || !alive) return;
      const request = new AbortController();
      controller = request;
      const timeout = setTimeout(() => request.abort(), 60000);
      try {
        const next = await loadLife(import.meta.env.BASE_URL, accepted.current, { signal: request.signal, force });
        if (alive && !request.signal.aborted) {
          if (next !== accepted.current) {
            accepted.current = next;
            setData(next);
          }
          setError('');
        }
      } catch {
        if (alive) setError('자율 세계의 최신 저장 기록을 가져오지 못했어요.');
      } finally {
        clearTimeout(timeout);
        if (controller === request) controller = null;
      }
    };
    const visible = () => {
      if (!document.hidden) refresh();
    };
    refreshRef.current = () => refresh(true);
    refresh();
    const interval = setInterval(visible, 30000);
    document.addEventListener('visibilitychange', visible);
    window.addEventListener('online', visible);
    return () => {
      alive = false;
      controller?.abort();
      refreshRef.current = () => {};
      clearInterval(interval);
      document.removeEventListener('visibilitychange', visible);
      window.removeEventListener('online', visible);
    };
  }, [enabled]);
  return { life: data.life, history: data.history, error, reload: useCallback(() => refreshRef.current(), []) };
}
