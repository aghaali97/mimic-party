// Device-side capture safety only; the round and scored duration remain unchanged.
export const CAPTURE_PRE_MS = 150;
export const CAPTURE_TAIL_MS = 220;
export const CAPTURE_HISTORY_MS = 750;
export function inputLatencyMs(track) {
  const value = Number(track?.getSettings?.()?.latency);
  return Number.isFinite(value) ? Math.min(180, Math.max(0, value * 1000)) : 0;
}
export function captureSpec(window, roomNow, audioNow, id) {
  return {
    id, start:audioNow+(window.at-roomNow-CAPTURE_PRE_MS)/1000,
    seconds:(window.ms+CAPTURE_PRE_MS+CAPTURE_TAIL_MS)/1000
  };
}
// If a syllable is already underway at the nominal boundary, recover its onset
// from the short safety prefix. Never search for a better imitation score.
export function captureOffset(pcm, sampleRate, latencyMs=0) {
  const nominal=Math.round((CAPTURE_PRE_MS+Math.min(180,Math.max(0,latencyMs)))*sampleRate/1000);
  const block=Math.max(1,Math.round(sampleRate*.01));
  function voiced(start) {
    let energy=0;
    for(let j=0;j<block;j++) energy+=(pcm[start+j]||0)**2;
    return Math.sqrt(energy/block)>=.012;
  }
  if(!voiced(nominal)||!voiced(nominal-block)) return nominal;
  // Require a clear silence-to-voice transition within 120ms, not ongoing background audio.
  for(let i=nominal-2*block;i>=Math.max(0,nominal-12*block);i-=block) {
    if(!voiced(i) && i>=block && !voiced(i-block)) return i+block;
  }
  return nominal;
}
export function capturePcm16(pcm, sampleRate, ms, latencyMs=0) {
  const offset=captureOffset(pcm,sampleRate,latencyMs);
  const samples=new Int16Array(ms*16), ratio=sampleRate/16000;
  for(let i=0;i<samples.length;i++){
    const a=offset+Math.round(i*ratio), b=offset+Math.round((i+1)*ratio);
    let sum=0;
    for(let j=a;j<b;j++)sum+=pcm[j]||0;
    samples[i]=Math.max(-32768,Math.min(32767,Math.round(sum*32767/Math.max(1,b-a))));
  }
  return samples;
}
