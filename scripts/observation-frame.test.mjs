import test from 'node:test';
import assert from 'node:assert/strict';
import { createObservationFrameSelector } from '../src/simulation/observation-frame.mjs';
import { liveProjectionTarget, LIVE_PROJECTION_HORIZON_MS } from '../src/simulation/replay.mjs';
const start=Date.parse('2026-12-10T04:41:28Z');
const state={updatedAt:new Date(start).toISOString(),logs:[],actors:Array.from({length:100},(_,i)=>({id:'p'+i}))};
function fixture(){
  const counts={projection:0,world:0};
  const select=createObservationFrameSelector({
    project:(source,at)=>{counts.projection++;return {state:source,at,behind:false};},
    toWorld:(base,source,at,opts)=>{counts.world++;return {players:source.actors,at,replay:opts?.replay};}
  });
  return {counts,select};
}
test('100-resident delayed live frame builds just once for 60 wall-clock updates',()=>{
  const {select,counts}=fixture(),base={};
  const at=liveProjectionTarget(state,start+86400000);
  const first=select(base,state,at);
  for(let n=1;n<=60;n++)assert.strictEqual(select(base,state,liveProjectionTarget(state,start+86400000+n*1000)),first);
  assert.equal(first.world.players.length,100);
  assert.deepEqual(counts,{projection:1,world:1});
  assert.equal(at,start+LIVE_PROJECTION_HORIZON_MS);
  assert.equal(first.world.lastUpdated,state.updatedAt);
});
test('new snapshots, base, advancing time, and replay/live mode invalidate safely',()=>{
  const {select,counts}=fixture(),base={};
  const a=select(base,state,start);
  assert.notStrictEqual(select(base,state,start+1000),a);
  const paused=select(base,state,start+1000,true);
  assert.strictEqual(select(base,state,start+1000,true),paused);
  assert.equal(paused.world.replay,true);
  const other={...state,actors:[...state.actors]};
  assert.notStrictEqual(select(base,other,start+1000,true),paused);
  assert.notStrictEqual(select({},other,start+1000,true),paused);
  assert.equal(select(base,null,start),null);
  assert.notStrictEqual(select(base,state,start),a);
  assert.deepEqual(counts,{projection:3,world:6});
});
test('live_projection_target preserves clock bounds and catches up naturally',()=>{
  assert.equal(liveProjectionTarget(state,start-500),start);
  assert.equal(liveProjectionTarget(state,start+1000),start+1000);
  assert.equal(liveProjectionTarget(state,start+LIVE_PROJECTION_HORIZON_MS+1),start+LIVE_PROJECTION_HORIZON_MS);
  assert.equal(liveProjectionTarget(state,start+1000,200),start+200);
});
