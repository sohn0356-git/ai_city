import test from 'node:test';
import assert from 'node:assert/strict';
import { makePublicSummary } from './public-summary.mjs';
import { verifiedSummary, savedStatus } from '../public/chronicle.mjs';
const updatedAt = '2026-12-08T16:41:28.611Z';
const index = { snapshot: { updatedAt } };
const life = { updatedAt, completed: 8, actors: [
  { id: 'private-example', active: {type:'work'}, memory:['private example'] },
  { active: {type:'social'} }, { active: {type:'move'} },
  { active: {type:'eat'} }, { active: {type:'fight'} },
  {active: {type:'unknown'}}, {}, {active: {type:'constructor'}},
], ledger:{private:'not exported'} };
test('public summary exports only aggregates, sums to active population, and handles unknown actions', () => {
  const result = makePublicSummary(life,index);
  assert.deepEqual(result,{schemaVersion:1,updatedAt,residents:8,completed:8,
    activity:{work:1,social:1,move:1,rest:1,adventure:1,waiting:3}});
  assert.deepEqual(verifiedSummary(result,index),result);
  assert.doesNotMatch(JSON.stringify(result),/private|memory|ledger/);
});
test('build and public page reject a mismatched snapshot or inconsistent counts', () => {
  const result = makePublicSummary(life,index);
  assert.throws(()=>makePublicSummary(life,{snapshot:{updatedAt:'2026-12-09T00:00:00.000Z'}}));
  assert.throws(()=>verifiedSummary(result,{snapshot:{updatedAt:'2026-12-09T00:00:00.000Z'}}));
  assert.throws(()=>verifiedSummary({...result,residents:9},index));
  assert.throws(()=>verifiedSummary({...result,activity:{...result.activity,work:-1}},index));
});
test('stale city time is not described as live', () => {
  const t = Date.parse(updatedAt);
  assert.equal(savedStatus(updatedAt,t+5*60000),'최근 저장');
  assert.match(savedStatus(updatedAt,t+49*60*60000),/저장 지연.*2일 1시간/);
  assert.match(savedStatus(updatedAt,t-4*60000),/확인 필요/);
});
