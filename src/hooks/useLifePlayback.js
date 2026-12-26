import { useCallback, useEffect, useRef, useState } from 'react';
import { readArchiveResponse, readGzipJSON, createArchiveSelection } from '../simulation/archive-client.mjs';
export default function useLifePlayback(life, clock) {
  const [source, setSource] = useState(null),
    [cursor, setCursor] = useState(null),
    [playing, setPlaying] = useState(false),
    [speed, setSpeed] = useState(30);
  const [loading, setLoading] = useState(false),
    [error, setError] = useState('');
  const request = useRef(null),
    last = useRef(clock);
  if (!request.current) request.current = createArchiveSelection();
  const state = source || life;
  const begin = state ? Date.parse(state.replayStartsAt) : 0,
    end = state ? Date.parse(state.updatedAt) : 0;
  useEffect(() => {
    const elapsed = Math.min(2000, Math.max(0, clock - last.current));
    last.current = clock;
    if (!playing || cursor === null || !state) return;
    const next = Math.min(end, cursor + elapsed * speed);
    setCursor(next);
    if (next >= end) setPlaying(false);
  }, [clock, playing, cursor, speed, end, state]);
  useEffect(() => () => request.current.cancel(), []);
  const seek = useCallback(
    (at) => {
      if (!state) return;
      setSource(state);
      setCursor(Math.max(begin, Math.min(end, at)));
      setPlaying(false);
    },
    [state, begin, end],
  );
  function play() {
    if (!state) return;
    setSource(state);
    setCursor(cursor === null || cursor >= end ? begin : cursor);
    setPlaying(true);
  }
  function live() {
    request.current.cancel();
    setSource(null);
    setCursor(null);
    setPlaying(false);
    setError('');
    setLoading(false);
  }
  async function archive(entry) {
    if (!entry) {
      live();
      return;
    }
    await request.current.load(async (signal) => {
      const response = await fetch(import.meta.env.BASE_URL + entry.path, {
        cache: 'no-store',
        signal,
      });
      if (!response.ok) throw Error('Archive unavailable');
      return readArchiveResponse(response, async (path) => {
        const chunk = await fetch(import.meta.env.BASE_URL + path, { signal });
        if (!chunk.ok) throw Error('Archive ledger unavailable');
        return readGzipJSON(chunk);
      });
    }, {
      onStart: () => { setLoading(true); setPlaying(false); setError(''); },
      onValue: (value) => {
        setSource(value);
        setCursor(Date.parse(value.replayStartsAt));
      },
      onError: (error) => setError(error?.message === 'Archive too large for safe replay'
        ? '이 날짜의 기록은 보존되어 있지만 너무 커서 기기에서 안전하게 재생할 수 없어요.'
        : '이 날짜의 일상을 불러오지 못했어요.'),
      onFinish: () => setLoading(false),
    });
  }
  return {
    state,
    replay: cursor !== null,
    time: cursor,
    playing,
    speed,
    setSpeed,
    seek,
    play,
    pause: () => setPlaying(false),
    live,
    archive,
    begin,
    end,
    loading,
    error,
  };
}
