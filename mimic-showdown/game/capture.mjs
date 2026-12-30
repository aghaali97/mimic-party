import { CAPTURE_HISTORY_MS } from "./capture-timing.mjs";
// Audio thread: a short, volatile ring covers late delivery of the arm message.
// Only the single scheduled window is returned; ring history is never uploaded.
class Capture extends AudioWorkletProcessor {
  constructor() {
    super();
    this.history = new Float32Array(Math.ceil(sampleRate * CAPTURE_HISTORY_MS / 1000));
    this.clear();
    this.port.onmessage = ({data}) => {
      if (!data) { this.clear(); return; }
      if (data.type === "enable") { this.clear(); this.enabled=true; return; }
      if (!this.enabled || !Number.isFinite(data.start) || !(data.seconds>0)) return;
      this.start=Math.round(data.start*sampleRate);
      this.id=data.id;
      this.buffer=new Float32Array(Math.round(data.seconds*sampleRate));
      const from=Math.max(this.start,this.historyStart),to=Math.min(this.historyEnd,this.start+this.buffer.length);
      for(let frame=from;frame<to;frame++)
        this.buffer[frame-this.start]=this.history[frame%this.history.length];
      this.missing=Math.max(0,Math.min(this.buffer.length,this.historyStart-this.start));
    };
  }
  clear() {
    this.buffer=null;
    this.history.fill(0);
    this.historyStart=this.historyEnd=currentFrame;
    this.enabled=false;
    this.ready=false;
  }
  process(inputs) {
    const input=inputs[0]?.[0];
    if (!this.enabled) return true;
    if(input) {
      if(!this.ready){this.ready=true;this.port.postMessage({type:"input-ready"});}
      if(currentFrame!==this.historyEnd)this.historyStart=currentFrame;
      for(let i=0;i<input.length;i++) {
        const frame=currentFrame+i;
        this.history[frame%this.history.length]=input[i];
        const k=frame-this.start;
        if(this.buffer && k>=0 && k<this.buffer.length) this.buffer[k]=input[i];
      }
      this.historyEnd=currentFrame+input.length;
      this.historyStart=Math.max(this.historyStart,this.historyEnd-this.history.length);
    }
    // Even if the input becomes silent/disconnected, the clock can close the one-shot.
    const end=currentFrame+(input?.length??128);
    if(this.buffer && end>=this.start+this.buffer.length) {
      this.port.postMessage({id:this.id,pcm:this.buffer,missing:this.missing},[this.buffer.buffer]);
      this.buffer=null;
    }
    return true;
  }
}
registerProcessor("capture",Capture);
