import test from 'node:test';
import assert from 'node:assert/strict';
import { cityLight, residentRoute, residentVisual } from '../src/map-visuals.mjs';
import { observeWorld } from '../src/observation.mjs';

test('map lighting uses KST of the observed frame, not the device or wall clock', () => {
  for (const [utc, phase, clock] of [
    ['2026-12-30T19:59:00Z', 'night', '04:59'],
    ['2026-12-30T20:00:00Z', 'dawn', '05:00'],
    ['2026-12-30T23:00:00Z', 'day', '08:00'],
    ['2026-12-31T08:00:00Z', 'dusk', '17:00'],
    ['2026-12-31T11:00:00Z', 'night', '20:00'],
  ]) {
    assert.equal(cityLight(Date.parse(utc)).phase, phase);
    assert.equal(cityLight(utc).clock, clock);
  }
  assert.equal(cityLight('invalid').phase, 'unknown');
  assert.equal(cityLight(null).clock, '—');
});

test('route only displays genuine active movement with finite map points', () => {
  const points = [{x:20,y:30},{x:20,y:50},{x:70,y:50}];
  const resident = { waiting:false,activity:{kind:'walking',step:{path:points}} };
  const route = residentRoute(resident);
  assert.deepEqual(route,points);
  assert.notEqual(route[0],points[0]);
  assert.equal(residentRoute({...resident,waiting:true}),null);
  for (const kind of ['working','resting','fighting']) {
    assert.equal(residentRoute({...resident,activity:{...resident.activity,kind}}),null);
  }
  for (const path of [[],[points[0]], [points[0], {x:NaN,y:0}], [points[0], {x:101,y:0}], [points[0],points[0]]]) {
    assert.equal(residentRoute({activity:{kind:'walking',step:{path}}}),null);
  }
});

test('activity colors distinguish real conversations, travel and ended schedules', () => {
  assert.equal(residentVisual({activity:{kind:'working',actionType:'social'}}),'social');
  assert.equal(residentVisual({activity:{kind:'walking'}}),'move');
  assert.equal(residentVisual({activity:{kind:'working'}}),'work');
  for (const actionType of ['prepare', 'search', 'fight', 'explore']) {
    assert.equal(residentVisual({activity:{kind:'working',actionType}}),'adventure');
    assert.equal(residentVisual({activity:{kind:'walking',actionType}}),'move');
  }
  assert.equal(residentVisual({activity:{kind:'resting'}}),'rest');
  assert.equal(residentVisual({activity:{kind:'fighting'}}),'adventure');
  assert.equal(residentVisual({waiting:true,activity:{kind:'walking'}}),'waiting');
  assert.equal(residentVisual({activity:null}),'waiting');
});

test('the map read model uses actual paths and waiting/activity status without changing world data', () => {
  const [a,b] = [{x:20,y:30},{x:80,y:50}];
  const path = [a,{x:20,y:50},b];
  const world = { buildings:[{id:'farm',name:'농장',x:20,y:30}], players:[
    {id:'p1',name:'A',location:'farm',currentAction:'이동'},
    {id:'p2',name:'B',location:'farm',currentAction:'대화'},
    {id:'p3',name:'C',location:'farm',currentAction:'대기'},
  ], lifeActivities:{
    p1:{x:20,y:50,kind:'walking',actionType:'move',label:'이동',step:{path}},
    p2:{x:20,y:30,kind:'working',actionType:'social',label:'대화',placeId:'farm'},
    p3:null,
  }};
  const before=JSON.stringify(world);
  const [moving,social,waiting]=observeWorld(world,0).residents;
  assert.deepEqual(residentRoute(moving),path);
  assert.equal(residentRoute(social),null);
  assert.equal(residentRoute(waiting),null);
  assert.equal(residentVisual(moving),'move');
  assert.equal(residentVisual(social),'social');
  assert.equal(residentVisual(waiting),'waiting');
  assert.equal(JSON.stringify(world),before);
});

import { mapActivityCounts, residentMapDepth, residentMapOpacity, showMapNames } from '../src/map-visuals.mjs';

test('activity controls count the exact frame and leave selection, location, and world unchanged', () => {
  const residents = [
    { player:{id:'a'},placeId:'farm',y:40,activity:{kind:'walking'} },
    { player:{id:'b'},placeId:'farm',y:60,activity:{kind:'working',actionType:'social'} },
    { player:{id:'c'},placeId:'hall',y:60,activity:{kind:'resting'} },
    { player:{id:'d'},placeId:'hall',waiting:true,activity:{kind:'walking'} },
  ];
  const original = JSON.stringify(residents);
  assert.deepEqual(mapActivityCounts(residents), {move:1,work:0,social:1,rest:1,adventure:0,waiting:1});
  assert.equal(residentMapOpacity(residents[0],null,'all','move'),1);
  assert.equal(residentMapOpacity(residents[1],null,'all','move'),.26);
  assert.equal(residentMapOpacity(residents[2],null,'farm','all'),.26);
  assert.equal(residentMapOpacity(residents[2],'c','farm','move'),1);
  assert.equal(residentMapOpacity(residents[0],'c','all','all'),.26);
  assert.equal(residentMapOpacity(residents[0],'c','all','move'),1);
  assert.equal(JSON.stringify(residents),original);
});

test('map names appear only at useful scale and depth increases toward the foreground', () => {
  assert.equal(showMapNames(.3),false);
  assert.equal(showMapNames(1.249),false);
  assert.equal(showMapNames(1.25),true);
  assert.equal(showMapNames(1.5),true);
  assert.equal(showMapNames(NaN),false);
  assert.ok(residentMapDepth(60)>residentMapDepth(40));
  assert.equal(residentMapDepth(100),1010);
  assert.equal(residentMapDepth(Infinity),10);
  assert.equal(residentMapDepth(-5),10);
});


import { observationClock, residentActivityCue, residentActivityCaption } from '../src/map-visuals.mjs';

test('delayed world preview moves from the last saved timestamp and stops at the existing horizon', () => {
  const saved = Date.parse('2026-12-18T04:41:28.611Z');
  const seen = saved + 15 * 86400000;
  const stamp = new Date(saved).toISOString();
  assert.deepEqual(observationClock(stamp, seen, seen), {at:saved, delayed:true});
  assert.equal(observationClock(stamp, seen+4999, seen).at, saved);
  assert.equal(observationClock(stamp, seen+5000, seen).at, saved+5000);
  assert.equal(observationClock(stamp, seen+600001, seen).at, saved+600000);
  assert.deepEqual(observationClock(stamp, saved+1000, saved+1000), {at:saved+1000, delayed:false});
  assert.deepEqual(observationClock(stamp, saved+800000, saved+1000), {at:saved+600000, delayed:false});
});

test('compact activity cues use actual stored action types and never invent a current task', () => {
  for(const [actionType,label] of [['move','이동'],['social','대화'],['eat','식사'],['buy_food','장보기'],['fight','전투'],['rest','휴식'],['treat','치료']])
    assert.equal(residentActivityCue({activity:{actionType}}).label,label);
  assert.deepEqual(residentActivityCue({waiting:true,activity:{kind:'walking',actionType:'move'}}),{label:'대기',icon:null});
  assert.equal(residentActivityCue({activity:{actionType:'__proto__'}}).label,'대기');
});

test('the short caption keeps the stored task rather than a generic label', () => {
  assert.equal(residentActivityCaption({activity:{kind:'working',actionType:'work'},summary:'기록 읽고 연구하기'}),'기록 읽고 연구하기');
  assert.equal(residentActivityCaption({activity:{kind:'walking',actionType:'move'},summary:'농장 → 시장'}),'이동');
  assert.equal(residentActivityCaption({waiting:true,summary:'이전 작업'}),'대기');
});
