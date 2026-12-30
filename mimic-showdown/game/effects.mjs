// Original, non-musical UI effects. No prompts or recordings use this bus.
let noiseBuffer;
function tone(ac,at,f,to,ms,gain=.07){if(!ac||ac.state!=="running")return;const o=ac.createOscillator(),g=ac.createGain();o.type="sine";o.frequency.setValueAtTime(f,at);o.frequency.exponentialRampToValueAtTime(Math.max(20,to),at+ms);g.gain.setValueAtTime(.001,at);g.gain.linearRampToValueAtTime(gain,at+.007);g.gain.exponentialRampToValueAtTime(.001,at+ms);o.connect(g).connect(ac.destination);o.start(at);o.stop(at+ms+.02);}
function noise(ac,at,ms,vol=.1,f=1100,type="bandpass"){if(!ac||ac.state!=="running")return;if(!noiseBuffer||noiseBuffer.sampleRate!==ac.sampleRate){noiseBuffer=ac.createBuffer(1,ac.sampleRate,ac.sampleRate);const b=noiseBuffer.getChannelData(0);for(let i=0;i<b.length;i++)b[i]=Math.random()*2-1;}const s=ac.createBufferSource(),g=ac.createGain(),filter=ac.createBiquadFilter();s.buffer=noiseBuffer;filter.type=type;filter.frequency.value=f;g.gain.setValueAtTime(vol,at);g.gain.exponentialRampToValueAtTime(.001,at+ms);s.connect(filter).connect(g).connect(ac.destination);s.start(at,Math.random()*.2,ms);}
export function uiSfx(ac,kind,value=0){if(!ac||ac.state!=="running")return;const t=ac.currentTime;
 if(kind==="beep")tone(ac,t,750,750,.09,.10);
 if(kind==="tick")tone(ac,t,350+Math.min(160,value)*12,470+Math.min(160,value)*14,.065,.035);
 if(kind==="splat"){noise(ac,t,.27,.28,400,"lowpass");tone(ac,t,235,55,.19,.14);}
 if(kind==="cheer"||kind==="applause"){noise(ac,t,.55,.16,1800);for(let i=0;i<24;i++)noise(ac,t+.035*i+Math.random()*.026,.05,.07,2500);if(kind==="cheer"){tone(ac,t,700,1250,.18,.09);noise(ac,t,.08,.22,7000);}}
}
export const SCORE_THRESHOLDS={lowMax:37,highMin:84};
export function scoreTier(value,thresholds=SCORE_THRESHOLDS){return value<=thresholds.lowMax?"low":value>=thresholds.highMin?"high":"mid";}
export function stageFX(node,kind,seatIndex=2,seatCount=5,reduced=false){
 if(reduced)return;
 const color=["#ffce50","#ed4c9a","#6ef4c2","#79bcff","#bb80f4"];
 if(kind==="high"||kind==="entrance")for(let i=0;i<56;i++){
  const el=document.createElement("i");el.className="fx-confetti";el.style.background=color[i%color.length];el.style.left=((i*137.5)%100)+"%";node.append(el);
  const a=el.animate([{transform:"translateY(-100px) rotate(0deg)",opacity:1},{transform:"translate("+((i%2?1:-1)*65)+"px,110vh) rotate("+(540+i*31)+"deg)",opacity:0}],{duration:950+i%9*95,delay:i%10*20});a.onfinish=()=>el.remove();
 }
 if(kind!=="low"&&kind!=="high")return;
 const target=50+(seatIndex-(seatCount-1)/2)*12;
 for(let i=0;i<5;i++){const el=document.createElement("span");el.className="fx-prop";el.textContent=kind==="low"?"🍅":"🌹";node.append(el);const start=i%2?-16:110,end=target+(i-2)*5;el.style.left=end+"%";el.style.top=(66+i%3*4)+"%";const a=el.animate([{left:start+"%",top:"22%",transform:"rotate(-80deg) scale(.6)"},{left:end+"%",top:(66+i%3*4)+"%",transform:"rotate(180deg) scale(1.1)"}],{duration:420+i*65,delay:i*45,fill:"forwards",easing:"cubic-bezier(.2,.55,.6,1)"});a.onfinish=()=>{if(kind==="low"){el.textContent="";el.className="fx-splat";}setTimeout(()=>el.remove(),650);};}
}
