import React, { useEffect, useMemo, useRef, useState } from 'react';
import TileGround, { BuildingTile } from './TileGround';
import ResidentAvatar from './ResidentAvatar';
import { layoutWorld, WIDTH, HEIGHT } from './mapLayout.mjs';
import { DUNGEON } from './activity.mjs';
import { observeWorld } from './observation.mjs';
import { useMapPinch } from './useMapPinch.mjs';
import { cityLight, residentRoute, residentVisual, residentHeading, MAP_ACTIVITIES, mapActivityCounts, residentMapDepth, residentMapOpacity, showMapNames, residentActivityCue, residentActivityCaption } from './map-visuals.mjs';
import { CityIcon } from './ui/CityIcon';

export default function CityStage({
  world: source,
  residents: providedResidents,
  observedAt,
  motionSeconds = 1,
  mapFirst = false,
  selected: selection,
  building = 'all',
  onSelect,
  onBuilding,
  onDungeon,
  sceneBefore = false,
}) {
  // Comparison scenes use only their saved resident positions, never today's schedule.
  const snapshot = useMemo(
    () =>
      providedResidents
        ? null
        : observeWorld(
            layoutWorld({ ...source, activityPlans: [], queuedActivityPlans: [] }),
            Date.parse(source.lastUpdated),
          ),
    [source, providedResidents, sceneBefore],
  );
  const world = providedResidents ? source : snapshot.world;
  const residents = providedResidents || snapshot.residents;
  const selected = selection === 'all' ? null : selection;
  const viewport = useRef(null);
  const [width, setWidth] = useState(760);
  const [zoom, setZoom] = useState(mapFirst ? '1' : 'fit');
  const [activityFilter, setActivityFilter] = useState('all');
  const [fitHeight, setFitHeight] = useState(() => window.innerHeight * 0.72);
  const suppressClick = useMapPinch(viewport, setZoom);
  useEffect(() => {
    const node = viewport.current;
    // Start at the town center at walking scale, not a tiny full-map overview.
    if (mapFirst) node.scrollTo({ left: Math.max(0, (WIDTH - node.clientWidth) / 2),
      top: Math.max(0, (HEIGHT - node.clientHeight) / 2), behavior: 'instant' });
    const observer = new ResizeObserver(([entry]) => setWidth(entry.contentRect.width));
    observer.observe(node);
    const resize = () => setFitHeight(window.innerHeight * 0.72);
    window.addEventListener('resize', resize);
    return () => {
      observer.disconnect();
      window.removeEventListener('resize', resize);
    };
  }, []);
  const scale = zoom === 'fit' ? Math.min(width / WIDTH, fitHeight / HEIGHT) : Number(zoom);
  const followed = residents.find((r) => r.player.id === selected);
  const light = cityLight(observedAt ?? source.lastUpdated);
  const route = residentRoute(followed);
  const routePoints = route?.map(p => `${p.x / 100 * WIDTH},${p.y / 100 * HEIGHT}`).join(' ');
  const destination = route?.at(-1);
  useEffect(() => {
    if (selected) setZoom(current => current === 'fit' ? '1' : current);
  }, [selected]);
  useEffect(() => {
    const node = viewport.current;
    if (!node || !followed || zoom === 'fit') return;
    const left = (followed.x / 100) * WIDTH * scale - node.clientWidth / 2;
    const top = (followed.y / 100) * HEIGHT * scale - node.clientHeight / 2;
    node.scrollTo({ left, top, behavior: window.matchMedia('(prefers-reduced-motion: reduce)').matches ? 'instant' : 'smooth' });
  }, [selected, followed?.x, followed?.y, scale, zoom]);
  const occupancy = useMemo(() => {
    const counts = new Map();
    for (const resident of residents)
      counts.set(resident.placeId, (counts.get(resident.placeId) || 0) + 1);
    return counts;
  }, [residents]);
  const present = (id) => occupancy.get(id) || 0;
  const activityCounts = useMemo(() => mapActivityCounts(residents), [residents]);
  return (
    <section className="observation-map" aria-label="도시 지도">
      <div className="map-toolbar">
        <span className="map-observation-title">
          {followed && <b>{followed.player.name} · {followed.location}</b>}
          <small className="city-clock" data-light={light.phase}>
            {light.icon && <CityIcon name={light.icon} />}
            {light.clock} · {light.label}
          </small>
        </span>
        <div role="group" aria-label="지도 확대">
          {[
            ['fit', '전체'],
            ['1', '산책'],
            ['1.5', '가까이'],
          ].map(([value, label]) => (
            <button key={value} aria-pressed={zoom === value} onClick={() => setZoom(value)}>
              {label}
            </button>
          ))}
        </div>
      </div>
      <div
        className="observation-viewport"
        ref={viewport}
        tabIndex="0"
        aria-label="도시 지도. 확대 후 스크롤로 이동"
        onClickCapture={(e) => {
          if (suppressClick.current) {
            e.preventDefault();
            e.stopPropagation();
          }
        }}
      >
        <div style={{ width: WIDTH * scale, height: HEIGHT * scale }}>
          <div
            className="city-map visual-map tile-map observation-canvas"
            data-light={light.phase}
            data-labels={showMapNames(scale) ? 'detail' : 'overview'}
            data-action-icons={scale >= .75 ? 'yes' : 'no'}
            style={{ width: WIDTH, height: HEIGHT, transform: `scale(${scale})` }}
          >
            <TileGround world={world} />
            {(light.phase === 'night' || light.phase === 'dusk' || light.phase === 'dawn') && (
              <div className="city-lights" aria-hidden="true">
                {world.buildings.map(place => <span key={place.id} style={{ left: `${place.x}%`, top: `${place.y}%` }} />)}
              </div>
            )}
            {route && (
              <svg className="city-travel-route" viewBox={`0 0 ${WIDTH} ${HEIGHT}`} aria-hidden="true">
                <polyline className="route-outline" points={routePoints} />
                <polyline className="route-line" points={routePoints} />
                <circle className="route-target" cx={destination.x / 100 * WIDTH} cy={destination.y / 100 * HEIGHT} r="12" />
              </svg>
            )}
            {world.buildings.map((place) => (
              <button
                key={place.id}
                className={`building ${building === place.id ? 'selected' : ''}`}
                style={{ left: `${place.x}%`, top: `${place.y}%` }}
                onClick={() => onBuilding(place.id)}
                aria-label={`${place.name}, 현재 ${present(place.id)}명`}
              >
                <BuildingTile id={place.id} />
                <strong>
                  {place.name}
                  <small>{present(place.id)}명</small>
                </strong>
              </button>
            ))}
            <button
              className="dungeon-gate"
              style={{ left: `${DUNGEON.x}%`, top: `${DUNGEON.y}%` }}
              onClick={onDungeon || (() => onBuilding('dungeon'))}
            >
              <span className="dungeon-pixel" />
              <strong>메아리 동굴</strong>
              <small>현재 {present('dungeon')}명</small>
            </button>
            {residents.map((r) => {
              const heading = residentHeading(r);
              const cue = residentActivityCue(r);
              return (
              <button
                key={r.player.id}
                className={`map-resident ${selected === r.player.id ? 'followed' : 'compact'} ${r.waiting ? '' : r.activity?.kind || ''}`}
                data-activity={residentVisual(r)}
                style={{
                  left: `${r.x}%`,
                  top: `${r.y}%`,
                  opacity: residentMapOpacity(r, selected, building, activityFilter),
                  '--resident-depth': residentMapDepth(r.y),
                  '--walk-duration': `${motionSeconds}s`,
                }}
                onClick={() => onSelect(r.player.id)}
                aria-label={`${r.player.name}, ${r.phase}, ${r.label}`}
              >
                {selected === r.player.id && <span className="resident-bubble city-action-bubble">{r.location} · {residentActivityCaption(r)}</span>}
                <span className="city-resident-sprite">
                  <ResidentAvatar id={r.player.id} />
                  <i className="resident-activity-dot" aria-hidden="true" />
                  {cue.icon && <i className="resident-action-icon" aria-hidden="true"><CityIcon name={cue.icon} /></i>}
                  {heading !== null && <i className="resident-heading" aria-hidden="true" style={{ '--heading': `${heading}deg` }} />}
                </span>
                <strong>{r.player.name}</strong>
              </button>
              );
            })}
          </div>
        </div>
      </div>
      <div className="city-map-legend" role="group" aria-label="주민 활동 보기">
        <button type="button" aria-pressed={activityFilter === 'all'} onClick={() => setActivityFilter('all')}>
          전체 <b>{residents.length}</b>
        </button>
        {MAP_ACTIVITIES.map(([kind, label]) =>
          <button key={kind} type="button" data-activity={kind}
            aria-pressed={activityFilter === kind}
            onClick={() => setActivityFilter(current => current === kind ? 'all' : kind)}>
            <i aria-hidden="true" />{label} <b>{activityCounts[kind]}</b>
          </button>
        )}
        {route && <span className="route-caption">점선 · 선택 주민의 이동 경로</span>}
      </div>

    </section>
  );
}
