// Audio features are measured from the actual playback bus, including any effects.
export function measureAudio(samples,sampleRate){
 let sum=0;for(let i=0;i<samples.length;i++)sum+=samples[i]*samples[i];
 const rms=Math.sqrt(sum/Math.max(1,samples.length));
 if(rms<.008)return {rms,pitch:0,voiced:false,tier:'silence'};
 const stride=4,n=Math.floor(samples.length/stride),rate=sampleRate/stride;
 const minLag=Math.max(2,Math.floor(rate/600)),maxLag=Math.min(Math.floor(rate/65),Math.floor(n*.57));
 const corr=new Float32Array(maxLag+1);let mean=0;
 for(let i=0;i<n;i++)mean+=samples[i*stride];mean/=n;
 let best=-Infinity,bestLag=0;
 for(let lag=minLag;lag<=maxLag;lag++){
  let cross=0,a2=0,b2=0;
  for(let i=0;i<n-lag;i++){const a=samples[i*stride]-mean,b=samples[(i+lag)*stride]-mean;cross+=a*b;a2+=a*a;b2+=b*b;}
  corr[lag]=cross/Math.sqrt(a2*b2+1e-12);
  if(corr[lag]>best){best=corr[lag];bestLag=lag;}
 }
 // Earliest sufficiently periodic peak avoids octave errors on repeated cycles.
 for(let lag=minLag+1;lag<maxLag;lag++){
  if(corr[lag]>=corr[lag-1]&&corr[lag]>=corr[lag+1]&&corr[lag]>.72&&corr[lag]>=best*.93){bestLag=lag;break;}
 }
 const voiced=best>.62;
 return {rms,pitch:voiced?rate/bestLag:0,voiced,tier:rms<.047?'quiet':rms<.20?'medium':'loud'};
}
export function performancePose(features,phase,atPause=0){
 const {rms,pitch,tier}=features;
 const pitchFactor=pitch?Math.max(-1,Math.min(1,Math.log2(pitch/170))):0;
 const amount=Math.min(1,rms*3.9);
 if(tier==='silence')return {jaw:.035,lean:.03,tilt:.05,pulse:0,gesture:0,stretch:1,blink:atPause>.18,ring:0};
 if(tier==='quiet')return {jaw:.04+amount*.17,lean:.21,tilt:.06+pitchFactor*.07,pulse:.012*Math.sin(phase*5),gesture:.07,stretch:1,blink:false,ring:0};
 if(tier==='medium')return {jaw:.055+amount*.30,lean:.025,tilt:pitchFactor*.11,pulse:amount*.06*Math.sin(phase*(5+pitchFactor*1.8)),gesture:.24+amount*.44,stretch:1+amount*.045,blink:false,ring:0};
 return {jaw:.16+amount*.13,lean:-.19,tilt:.08+pitchFactor*.15,pulse:.05*Math.sin(phase*20),gesture:.95,stretch:1+.13*Math.sin(phase*12),blink:false,ring:amount};
}
export function scoreReaction(score){return score<40?'laugh':score>=80?'clap':'nod';}
export function ease(t){t=Math.max(0,Math.min(1,t));return t*t*(3-2*t);}
