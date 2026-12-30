import test from "node:test";
import assert from "node:assert/strict";
import vm from "node:vm";
import {readFileSync} from "node:fs";
import {makeRoom,player,start,current,recordingWindow,projectRecordingPhase,duration,grade,submit,tick} from "../game/rules.mjs";
import {captureSpec,capturePcm16,captureOffset,inputLatencyMs,CAPTURE_PRE_MS,CAPTURE_TAIL_MS,CAPTURE_HISTORY_MS} from "../game/capture-timing.mjs";

test("cue, demo, countdown and recording independently agree on the exact take deadline",()=>{
  const r=makeRoom(player("a","Test"),1,true);r.players[0].ready=true;start(r,"a",10000);
  const voice=current(r), win=recordingWindow(r);
  assert.equal(win.at,r.end+voice.ms+300+duration.count);
  assert.equal(win.end-win.at,voice.ms);
  const cue={...r}, listen=projectRecordingPhase(cue,r.end);
  const count=projectRecordingPhase(cue,win.at-1);
  const go=projectRecordingPhase(cue,win.at);
  const seal=projectRecordingPhase(cue,win.end);
  assert.equal(listen.phase,"listen");
  assert.equal(count.phase,"count");assert.deepEqual(recordingWindow(count),win);
  assert.equal(go.phase,"take");assert.equal(go.at,win.at);assert.deepEqual(recordingWindow(go),win);
  assert.equal(seal.phase,"seal");assert.equal(seal.at,win.end);
  assert.equal(cue.phase,"cue");assert.equal(go.version,cue.version);
  assert.equal(projectRecordingPhase(seal,seal.end+5000),seal); // never predict scores
  assert.equal(captureSpec(win,win.at-3000,8,"round").start,10.85);
});
function harness(rate) {
  let processor;
  const messages=[];
  const ctx=vm.createContext({
    sampleRate:rate,currentFrame:0,CAPTURE_HISTORY_MS,
    AudioWorkletProcessor:class {constructor(){this.port={postMessage:data=>messages.push(data)};}},
    registerProcessor:(name,C)=>{assert.equal(name,"capture");processor=new C();}
  });
  const code=readFileSync(new URL("../game/capture.mjs",import.meta.url),"utf8").replace(/^import .*?;\n/,"");
  vm.runInContext(code,ctx);
  const send=data=>processor.port.onmessage({data});
  const runTo=(frame,signal)=>{
    while(ctx.currentFrame<frame){
      const a=new Float32Array(128);
      for(let j=0;j<a.length;j++)a[j]=signal(ctx.currentFrame+j);
      processor.process([[a]]);
      ctx.currentFrame+=a.length;
    }
  };
  return {send,runTo,messages,at:()=>ctx.currentFrame};
}
for(const rate of [44100,48000]) {
  for(const delay of [-3000,190]) test(`capture preserves first syllable at ${rate}Hz with arm ${delay}ms relative to GO`,()=>{
    const h=harness(rate),go=4*rate,ms=1000;
    h.send({type:"enable"});
    // A deliberately short first syllable at GO and a second burst at the end.
    const signal=i=> i>=go&&i<go+rate*.065 ? .52*Math.sin(2*Math.PI*220*(i-go)/rate)
      : i>=go+rate*.90&&i<go+rate ? .4*Math.sin(2*Math.PI*160*(i-go)/rate) : 0;
    h.runTo(go+Math.round(delay*rate/1000),signal);
    assert.equal(h.messages.filter(m=>m.type==="input-ready").length,1);
    h.send(captureSpec({at:4000,end:5000,ms},h.at()/rate*1000,h.at()/rate,"one"));
    h.runTo(go+rate,signal);
    assert.equal(h.messages.filter(m=>m.pcm).length,0,"one-shot remains armed through safety tail");
    h.runTo(go+rate*1.25,signal);
    const takes=h.messages.filter(m=>m.pcm);assert.equal(takes.length,1);
    assert.equal(takes[0].missing,0);
    const pcm=capturePcm16(takes[0].pcm,rate,ms);
    assert.equal(pcm.length,16000);
    assert.ok(pcm.slice(0,800).some(v=>Math.abs(v)>10000),"opening retained");
    assert.ok(pcm.slice(-800).some(v=>Math.abs(v)>8000),"ending retained");
  });
}
test("early syllable crossing the GO boundary survives without lengthening the scored clip",()=>{
  const rate=48000, ms=1000;
  const pcm=new Float32Array(rate*(ms+CAPTURE_PRE_MS+CAPTURE_TAIL_MS)/1000);
  const onset=rate*.10;
  for(let i=onset;i<onset+rate*.12;i++)pcm[i]=.3*Math.sin(2*Math.PI*140*i/rate);
  const offset=captureOffset(pcm,rate);
  assert.ok(offset<=onset && offset>=onset-rate*.02);
  assert.equal(capturePcm16(pcm,rate,ms).length,16000);
  assert.equal(inputLatencyMs({getSettings:()=>({latency:.075})}),75);
  assert.equal(inputLatencyMs({getSettings:()=>({latency:5})}),180);
  assert.equal(inputLatencyMs({getSettings:()=>({})}),0);
});
test("known input latency preserves a full-length take while the score algorithm stays unchanged",()=>{
  const rate=48000,ms=1000,latency=100;
  const pcm=new Float32Array(rate*(ms+CAPTURE_PRE_MS+CAPTURE_TAIL_MS)/1000);
  const start=(CAPTURE_PRE_MS+latency)*rate/1000;
  for(let i=start;i<start+rate;i++)pcm[i]=.3*Math.sin(2*Math.PI*220*(i-start)/rate);
  const samples=capturePcm16(pcm,rate,ms,latency);
  assert.equal(samples.length,16000);
  assert.ok(samples.slice(0,320).some(v=>Math.abs(v)>7000));
  assert.ok(samples.slice(-320).some(v=>Math.abs(v)>7000));
});
test("mic off discards pending capture and transient history",()=>{
  const h=harness(48000);h.send({type:"enable"});
  h.runTo(48000,()=>.3);
  h.send({id:"cancelled",start:1,seconds:1});h.send(null);
  h.runTo(3*48000,()=>.3);
  assert.equal(h.messages.filter(m=>m.pcm).length,0);
  h.send({type:"enable"});h.runTo(4*48000,()=>0);
  h.send({id:"fresh",start:4,seconds:1});h.runTo(5*48000+128,()=>0);
  const pcm=h.messages.find(m=>m.id==="fresh").pcm;assert.ok(pcm.every(x=>x===0));
});
test("guarded recordings still upload at the exact round length and score once",()=>{
  const r=makeRoom(player("a","Test"),1,true);r.players[0].ready=true;start(r,"a",10000);
  const {at,end,ms}=recordingWindow(r);
  tick(r,end+220);
  assert.equal(r.phase,"seal");
  const rate=48000, input=new Float32Array(Math.round(rate*(ms+CAPTURE_PRE_MS+CAPTURE_TAIL_MS)/1000));
  for(let i=Math.round(rate*CAPTURE_PRE_MS/1000);i<input.length;i++)input[i]=.3*Math.sin(2*Math.PI*200*i/rate);
  const samples=capturePcm16(input,rate,ms);
  assert.equal(samples.length,current(r).ms*16);
  assert.equal(submit(r,"a",r.match,r.round,samples,end+220),true);
  assert.equal(submit(r,"a",r.match,r.round,samples,end+230),false);
  assert.equal(r.takes.size,1);
  assert.equal(grade(current(r),samples).kind,"valid");
});
