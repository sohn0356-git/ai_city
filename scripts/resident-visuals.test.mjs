import test from 'node:test';
import assert from 'node:assert/strict';
import { residentSprite, spriteBackground } from '../src/resident-visuals.mjs';
import { residentHeading } from '../src/map-visuals.mjs';
test('the 190 stable citizen IDs select unique cells; legacy identities remain unchanged',()=>{
  const sprites=Array.from({length:190},(_,i)=>residentSprite('p'+String(i+1).padStart(3,'0')));
  assert.equal(new Set(sprites.map(s=>s.file+':'+s.index)).size,190);
  assert.deepEqual(sprites[0],{file:'residents-v12.png',columns:5,rows:5,index:0});
  assert.deepEqual(spriteBackground(sprites[20]),{backgroundSize:'500% 500%',backgroundPosition:'0% 100%'});
  assert.deepEqual(sprites[21],{file:'maintenance-v17.png',columns:2,rows:2,index:0});
  assert.deepEqual(sprites[99],{file:'resident-variants-v23.png',columns:12,rows:14,index:77});
  assert.deepEqual(residentSprite('future-resident'),residentSprite('future-resident'));
});
test('movement heading follows the active segment and is absent on ended or unknown routes',()=>{
  const path=[{x:10,y:10},{x:30,y:10},{x:30,y:30},{x:10,y:30}];
  const r=progress=>({activity:{kind:'walking',progress,step:{path}}});
  assert.equal(residentHeading(r(0)),0);
  assert.equal(residentHeading(r(.34)),90);
  assert.equal(residentHeading(r(.8)),180);
  assert.equal(residentHeading(r(1)),null);
  assert.equal(residentHeading({...r(.4),waiting:true}),null);
  assert.equal(residentHeading({activity:{kind:'working',progress:.5,step:{path}}}),null);
  assert.equal(residentHeading({activity:{kind:'walking',step:{path}}}),null);
  assert.equal(residentHeading({activity:{kind:'walking',progress:.1,step:{path:[{x:10,y:10},{x:10,y:10},{x:20,y:10}]}}}),0);
});
