import test from 'node:test';
import assert from 'node:assert/strict';
import { withStaffNotice } from '../../src/server/taxguard/communications/destriaMail.ts';

const env = { DESTRIA_STAFF_MAIL:'enabled', DESTRIA_VERIFIED_CONTACTS:'{"firm":{"client":"verified@example.org"}}',
  DESTRIA_MAIL_FROM:'office@destriataxservices.com', RESEND_API_KEY:'mock' };
const msg = { own:true, senderKind:'staff', visibility:'CLIENT_VISIBLE', replayed:false, messageId:'msg_1', body:'confidential' };
for (const reply of [false,true]) test(reply ? 'reply' : 'new thread', async () => {
  const saved = reply ? msg : {message:msg,thread:{subject:'confidential'}};
  const calls = [];
  assert.equal(await withStaffNotice(Promise.resolve(saved),'firm','client',reply,env,async (_,o)=>{
    calls.push(o); return {ok:true};
  }),saved);
  assert.equal(calls.length,1);
  const payload = JSON.parse(calls[0].body);
  assert.equal(payload.template.id,reply?'8cf3efdf-d3d8-46c1-9cc6-2d241e9a8729':'37fab0a4-b6e9-4d0a-b113-58674332953c');
  assert.deepEqual(payload.to,['verified@example.org']);
  assert.ok(!calls[0].body.includes('confidential'));
  assert.ok(calls[0].headers['Idempotency-Key']);
});
test('suppresses unsafe and repeated messages',async()=>{
  let count=0;
  const send=async()=>{count++;return {ok:true}};
  for(const patch of [{own:false},{visibility:'INTERNAL_ONLY'},{senderKind:'client'},{replayed:true},{messageId:null}])
    await withStaffNotice(Promise.resolve({...msg,...patch}),'firm','client',true,env,send);
  await withStaffNotice(Promise.resolve(msg),'other','client',true,env,send);
  await withStaffNotice(Promise.resolve(msg),'firm','client',true,{},send);
  await assert.rejects(withStaffNotice(Promise.reject(new Error('denied')),'firm','client',true,env,send));
  assert.equal(count,0);
});
test('provider failure preserves committed result',async()=>{
  assert.equal(await withStaffNotice(Promise.resolve(msg),'firm','client',true,env,async()=>({ok:false})),msg);
});
