import {test} from 'vitest';
import assert from 'node:assert/strict';
import {waitForDatabaseDisconnect} from '../tests-db/waitForDatabaseDisconnect';
const clock=()=>{let ms=0;return {now:()=>ms,pause:async(n:number)=>{ms+=n;}};};
test('waits for backend disappearance after completed socket closes',async()=>{
  const c=clock();let reads=0;
  assert.equal(await waitForDatabaseDisconnect(async()=>++reads<3?1:0,{...c,timeoutMs:100,intervalMs:25}),0);
  assert.equal(reads,3);assert.equal(c.now(),50);
});
test('persistent connection remains a failure count at the deadline, never terminated or ignored',async()=>{
  const c=clock();let reads=0;
  assert.equal(await waitForDatabaseDisconnect(async()=>{reads++;return 2;},{...c,timeoutMs:100,intervalMs:30}),2);
  assert.equal(c.now(),100);assert.equal(reads,5);
});
test('probe errors and invalid counts propagate; zero does not delay',async()=>{
  const c=clock();assert.equal(await waitForDatabaseDisconnect(async()=>0,c),0);assert.equal(c.now(),0);
  await assert.rejects(waitForDatabaseDisconnect(async()=>{throw Error('probe failed');},c),/probe failed/);
  await assert.rejects(waitForDatabaseDisconnect(async()=>NaN,c),/INVALID_CONNECTION_COUNT/);
});
