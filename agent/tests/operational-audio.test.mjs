import test from 'node:test';
import assert from 'node:assert/strict';
import {createExtendedSystemTools,parseAudioSettings} from '../src/tools/system-extended.mjs';

function fakeMacVolume(initialPercent,initialMuted,{ignoreFirstSet=false}={}){
  const state={percent:initialPercent,muted:initialMuted};
  const calls=[];
  let changes=0;
  const runner=async(_exe,args)=>{
    const command=args[1];calls.push(command);
    if(command==='get volume settings')
      return {stdout:'output volume:'+state.percent+', input volume:35, alert volume:100, output muted:'+state.muted+'\n',stderr:'',code:0};
    const set=command.match(/^set volume output volume (\d+)$/);
    if(set){
      changes++;
      if(!(ignoreFirstSet&&changes===1)){state.percent=Number(set[1]);state.muted=false;}
      return {stdout:'',stderr:'',code:0};
    }
    if(command==='set volume output muted true'){state.muted=true;return {stdout:'',stderr:'',code:0};}
    throw Error('unexpected command '+command);
  };
  return {state,calls,runner};
}
test('audio-state parser rejects incomplete or misleading Apple Events data',()=>{
  assert.deepEqual(parseAudioSettings('output volume:44, input volume:35, alert volume:100, output muted:true'),{percent:44,muted:true});
  assert.throws(()=>parseAudioSettings('output volume:44'),e=>e.code==='VOLUME_STATE_UNVERIFIED');
});

test('volume adjustment preserves existing mute despite AppleScript automatically unmuting',async()=>{
  if(process.platform!=='darwin')return;
  const fake=fakeMacVolume(44,true);
  const r=await createExtendedSystemTools({},{volumeRunner:fake.runner}).setVolume({percent:60});
  assert.deepEqual(r,{percent:60,muted:true,verified:true});
  assert.deepEqual(fake.state,{percent:60,muted:true});
  assert.ok(fake.calls.includes('set volume output muted true'));
});

test('unmuted systems stay unmuted and achieve the new requested output volume',async()=>{
  if(process.platform!=='darwin')return;
  const fake=fakeMacVolume(44,false);
  const r=await createExtendedSystemTools({},{volumeRunner:fake.runner}).setVolume({percent:42});
  assert.deepEqual(r,{percent:42,muted:false,verified:true});
  assert.deepEqual(fake.state,{percent:42,muted:false});
  assert.equal(fake.calls.includes('set volume output muted true'),false);
});

test('tool refuses false-success when audio level change did not take effect and restores state',async()=>{
  if(process.platform!=='darwin')return;
  const fake=fakeMacVolume(44,true,{ignoreFirstSet:true});
  await assert.rejects(
    createExtendedSystemTools({},{volumeRunner:fake.runner}).setVolume({percent:60}),
    e=>e.code==='VOLUME_STATE_UNVERIFIED'
  );
  assert.deepEqual(fake.state,{percent:44,muted:true});
  assert.ok(fake.calls.includes('set volume output volume 44'));
});

test('invalid percentages are rejected without sending Apple Events',async()=>{
  if(process.platform!=='darwin')return;
  const fake=fakeMacVolume(44,true);
  await assert.rejects(createExtendedSystemTools({},{volumeRunner:fake.runner}).setVolume({percent:NaN}),e=>e.code==='INVALID_ARGUMENT');
  await assert.rejects(createExtendedSystemTools({},{volumeRunner:fake.runner}).setVolume({percent:101}),e=>e.code==='INVALID_ARGUMENT');
  assert.equal(fake.calls.length,0);
});

test('a no-op volume request leaves mute untouched without unnecessary writes',async()=>{
  if(process.platform!=='darwin')return;
  const fake=fakeMacVolume(44,true);
  const r=await createExtendedSystemTools({},{volumeRunner:fake.runner}).setVolume({percent:44});
  assert.deepEqual(r,{percent:44,muted:true,verified:true,unchanged:true});
  assert.deepEqual(fake.calls,['get volume settings']);
});
