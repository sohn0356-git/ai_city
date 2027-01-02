import React, { lazy, Suspense, useEffect, useMemo, useReducer, useState } from 'react';
import useObserverAuth from './hooks/useObserverAuth';
import useWorld from './hooks/useWorld';
import useClock from './hooks/useClock';
import useLife from './hooks/useLife';
import useLifePlayback from './hooks/useLifePlayback';
import { LIVE_PROJECTION_HORIZON_MS } from './simulation/replay.mjs';
import { observationClock, residentActivityCaption } from './map-visuals.mjs';
import ResidentAvatar from './ResidentAvatar';
import { createObservationFrameSelector } from './simulation/observation-frame.mjs';
import LifeTimeline from './ui/LifeTimeline';
import useAppUpdates from './hooks/useAppUpdates';
import { layoutWorld } from './mapLayout.mjs';
import { observeWorld, observationReducer } from './observation.mjs';
import CityStage from './CityStage';
import AdBanner from './AdBanner';
import ResidentList from './ui/ResidentList';
import ResidentInspector from './ui/ResidentInspector';
import PlaceInspector from './ui/PlaceInspector';
import Welcome from './ui/Welcome';
import { formatDate } from './ui/format.mjs';
import './app.css';
import {CityIcon, CityLoading} from './ui/CityIcon';
const CityRecords = lazy(() => import('./ui/CityRecords'));
const DungeonView = lazy(() => import('./DungeonView'));
const initialSelection = { view: 'city', residentId: null, placeId: 'all' };

export default function App() {
  const session = useObserverAuth();
  const { world: baseWorld, error, refreshing, reload } = useWorld();
  const now = useClock(Boolean(session.user));
  const lifeData = useLife(Boolean(session.user));
  const playback = useLifePlayback(lifeData.life, now);
  const frameSelector = useMemo(() => createObservationFrameSelector(), []);
  const frameSource = playback.replay ? playback.state : lifeData.life;
  const arrival = useMemo(() => Date.now(), [lifeData.life?.updatedAt]);
  const viewClock = frameSource ? observationClock(frameSource.updatedAt, now, arrival, LIVE_PROJECTION_HORIZON_MS) : null;
  const frameAt = playback.replay ? playback.time : viewClock?.at ?? null;
  // The wall clock still drives the status, but a clamped or paused frame
  // must not repeatedly clone the same simulation and its reward ledger.
  const frame = frameSelector(baseWorld, frameSource, frameAt, playback.replay);
  const behindClock = !playback.replay && frameSource &&
    now > Date.parse(frameSource.updatedAt) + LIVE_PROJECTION_HORIZON_MS;
  const world = frame?.world || baseWorld;
  const viewNow = frame?.at || now;
  const updates = useAppUpdates();
  const [selection, dispatch] = useReducer(observationReducer, initialSelection);
  const [dungeon, setDungeon] = useState(false);
  const [detailsOpen, setDetailsOpen] = useState(false);
  const [timelineOpen, setTimelineOpen] = useState(false);
  const sceneWorld = useMemo(
    () =>
      baseWorld
        ? layoutWorld({ ...baseWorld, metrics: world.metrics, storageState: world.storageState })
        : null,
    [baseWorld, world?.metrics.food, world?.metrics.materials],
  );
  const observation = useMemo(
    () =>
      sceneWorld ? observeWorld({ ...world, buildings: sceneWorld.buildings }, viewNow) : null,
    [sceneWorld, world, viewNow],
  );
  useEffect(() => {
    if (
      !playback.replay &&
      world &&
      selection.residentId &&
      !world.players.some((p) => p.id === selection.residentId)
    )
      dispatch({ type: 'reset' });
  }, [world, selection.residentId, playback.replay]);
  const selected = observation?.residents.find((r) => r.player.id === selection.residentId);
  const validPlace = observation?.places.has(selection.placeId) ? selection.placeId : 'all';
  const follow = (id) => {
    setDetailsOpen(false);
    dispatch({ type: 'resident', id });
    dispatch({ type: 'view', view: 'city' });
  };
  const place = (id) => {
    setDetailsOpen(false);
    dispatch({ type: 'place', id: id || 'all' });
    dispatch({ type: 'view', view: 'city' });
    setDungeon(false);
  };
  const reset = () => { setDetailsOpen(false); dispatch({ type: 'reset' }); };
  const replayRecord = (record) => {
    playback.seek(Date.parse(record.startsAt) - (record.type === 'death' ? 1000 : 0));
    follow(record.actorId);
  };
  async function logout() {
    await session.logout();
    reset();
    setDungeon(false);
  }
  return (
    <main className={`app-shell ${session.user && selection.view === 'city' ? 'city-observer-shell' : ''}`}>
      {updates.worker && (
        <div className="update-notice" role="status" style={{position:'sticky',top:0,zIndex:1000,margin:'0 0 12px',background:'#e4efd9'}}>
          새 버전이 준비됐어요.<button onClick={updates.update} style={{minHeight:44,fontWeight:700}}><CityIcon name="refresh-cw"/>업데이트</button>
        </div>
      )}
      <header className="app-header">
        <a className="app-brand" href={import.meta.env.BASE_URL}>
          <img className="city-brand-icon" src={import.meta.env.BASE_URL+"icon.svg"} alt=""/>
          <span>
            AI CITY<small>주민들의 하루</small>
          </span>
        </a>
        {session.user && (
          <button onClick={logout} className="text-button">
            로그아웃
          </button>
        )}
      </header>
      {session.user ? (
        <>
          <nav className="main-navigation" aria-label="주요 화면">
            {[
              ['city', '도시'],
              ['residents', '주민'],
              ['records', '기록'],
            ].map(([id, label]) => (
              <button
                key={id}
                aria-current={selection.view === id ? 'page' : undefined}
                onClick={() => dispatch({ type: 'view', view: id })}
              >
                <CityIcon name={{city:'map',residents:'users',records:'book-open'}[id]}/>{label}
              </button>
            ))}
          </nav>
          {session.error && (
            <p role="alert" className="app-alert">
              {session.error}
            </p>
          )}
          {error && (
            <div role="alert" className="app-alert">
              <span>
                {error}
                {world && ' 마지막으로 받은 기록을 보여드려요.'}
              </span>
              <button disabled={refreshing} onClick={reload}>
                다시 연결
              </button>
            </div>
          )}
          {!observation ? (
            error ? <div className="empty-state" role="alert">도시를 불러오지 못했어요.</div> : <CityLoading/>
          ) : (
            <>
              {selection.view !== 'city' && (
                <div className="world-status">
                  <span>{world.players.length}명</span>
                  <span>저장 {formatDate(world.lastUpdated)}</span>
                </div>
              )}
              {lifeData.error && (
                <div className="app-alert" role="alert">
                  {lifeData.error}
                  <button onClick={lifeData.reload}>다시 연결</button>
                </div>
              )}
              {selection.view === 'city' && (
                <>
                  <div className="city-observer-toolbar">
                    <div className="city-observer-status">
                      <b>{world.players.length}명</b>
                      <span>{playback.replay ? '기록 재생' : !lifeData.life ? '최근 저장' :
                        behindClock ? (viewClock?.at < Date.parse(frameSource.updatedAt) + LIVE_PROJECTION_HORIZON_MS
                          ? '저장 지연 · 예상 진행' : '저장 지연 · 갱신 대기') :
                        frame?.provisional ? '실시간 예상 진행' : '실시간 관측'}</span>
                      <small>저장 {formatDate(world.lastUpdated)}</small>
                    </div>
                    <div className="city-observer-actions">
                      {playback.replay && <button onClick={playback.live}>현재</button>}
                      <button onClick={() => setDungeon(!dungeon)}>{dungeon ? '도시' : '동굴'}</button>
                      {(selected || validPlace !== 'all') && <button onClick={reset}>전체</button>}
                    </div>
                  </div>
                  <div className="city-layout city-map-first">
                    <div className="city-stage-panel">
                      {dungeon ? (
                        <Suspense
                          fallback={
                            <p role="status" className="empty-state">
                              동굴을 여는 중…
                            </p>
                          }
                        >
                          <DungeonView
                            world={{ ...world, buildings: sceneWorld.buildings }}
                            now={viewNow}
                            residents={observation.residents}
                            selected={selected?.player.id || 'all'}
                            onSelect={follow}
                          />
                        </Suspense>
                      ) : (
                        <CityStage
                          world={sceneWorld}
                          observedAt={viewNow}
                          mapFirst
                          motionSeconds={!playback.replay && viewClock?.delayed ? 5 : 1}
                          residents={observation.residents}
                          selected={selected?.player.id || null}
                          building={validPlace}
                          onSelect={follow}
                          onBuilding={place}
                          onDungeon={() => setDungeon(true)}
                        />
                      )}
                    </div>
                  </div>
                  {selected && (
                    <section className="city-quick-inspect" aria-label="선택한 주민">
                      <ResidentAvatar id={selected.player.id} />
                      <div>
                        <b>{selected.player.name}</b>
                        <span>{selected.location} · {residentActivityCaption(selected)}</span>
                      </div>
                      <button aria-expanded={detailsOpen} onClick={() => setDetailsOpen(!detailsOpen)}>상세</button>
                      <button aria-label="주민 선택 해제" onClick={reset}><CityIcon name="x" /></button>
                    </section>
                  )}
                  {!selected && validPlace !== 'all' && (
                    <section className="city-quick-inspect" aria-label="선택한 장소">
                      <div><b>{observation.places.get(validPlace)?.name}</b>
                        <span>{observation.residents.filter(r => r.placeId === validPlace).length}명</span></div>
                      <button aria-expanded={detailsOpen} onClick={() => setDetailsOpen(!detailsOpen)}>상세</button>
                      <button aria-label="장소 선택 해제" onClick={reset}><CityIcon name="x" /></button>
                    </section>
                  )}
                  {detailsOpen && (selected || validPlace !== 'all') && (
                    <div className="city-expanded-details">
                      {selected ? <ResidentInspector key={selected.player.id} resident={selected} world={world}
                        now={viewNow} onClose={reset} onSelect={follow} />
                        : <PlaceInspector placeId={validPlace} observation={observation} now={viewNow}
                          onClose={reset} onPlace={place} onSelect={follow} />}
                    </div>
                  )}
                  {lifeData.life && (
                    <details className="city-history-fold" open={timelineOpen}
                      onToggle={e => setTimelineOpen(e.currentTarget.open)}>
                      <summary>지난 기록</summary>
                      {timelineOpen && <LifeTimeline life={lifeData.life}
                        playback={playback} history={lifeData.history} selected={selected?.player.id} onRecord={replayRecord} />}
                    </details>
                  )}
                </>
              )}
              {selection.view === 'residents' && (
                <section className="residents-screen">
                  <div className="screen-title">
                    <div>
                      <h1>각자의 하루</h1>
                      <p>지금 하는 일로 주민을 찾아보세요.</p>
                    </div>
                  </div>
                  <ResidentList
                    residents={observation.residents}
                    places={observation.places}
                    placeId={validPlace}
                    onPlace={(id) => dispatch({ type: 'place', id })}
                    onSelect={follow}
                  />
                </section>
              )}
              {selection.view === 'records' && (
                <Suspense
                  fallback={
                    <p role="status" className="empty-state">
                      기록을 여는 중…
                    </p>
                  }
                >
                  <CityRecords
                    world={world}
                    selection={selection}
                    onReset={reset}
                    onSelect={follow}
                    onPlace={place}
                    onReplay={replayRecord}
                  />
                </Suspense>
              )}
            </>
          )}
        </>
      ) : (
        <Welcome session={session} world={world} />
      )}
      <AdBanner />
      <footer className="app-footer">
        <span>AI CITY · 가상 주민의 생활 시뮬레이션</span>
        <div>
          {updates.canInstall && <button onClick={updates.install}>홈 화면에 설치</button>}
          <a href={import.meta.env.BASE_URL + 'privacy.html'}>개인정보 안내</a>
        </div>
      </footer>
    </main>
  );
}
