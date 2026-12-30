// Fundamental-frequency contour on 40ms windows, 20ms hop. The input is
// the original 16kHz microphone take (never speech recognition).
export function pitchCurve(pcm){
 const out=[],stride=4,rate=4000,w=160,minLag=7,maxLag=57;
 const x=new Float32Array(w),c=new Float32Array(maxLag+1);
 for(let center=160;center<pcm.length;center+=320){
  let mean=0,power=0;
  for(let i=0;i<w;i++){const j=center-w*2+i*stride;let v=0;for(let k=0;k<stride;k++)v+=(pcm[j+k]||0)/32768;v/=stride;x[i]=v;mean+=v;power+=v*v;}
  if(Math.sqrt(power/w)<.012){out.push(0);continue;}mean/=w;
  let best=0,lagBest=0;
  for(let lag=minLag;lag<=maxLag;lag++){let ab=0,aa=0,bb=0;for(let i=0;i<w-lag;i++){const a=x[i]-mean,b=x[i+lag]-mean;ab+=a*b;aa+=a*a;bb+=b*b;}c[lag]=ab/Math.sqrt(aa*bb+1e-10);if(c[lag]>best){best=c[lag];lagBest=lag;}}
  if(best<.67){out.push(0);continue;}
  for(let lag=minLag+1;lag<maxLag;lag++)if(c[lag]>.67&&c[lag]>=best*.90&&c[lag]>=c[lag-1]&&c[lag]>=c[lag+1]){lagBest=lag;break;}
  out.push(Math.round(rate/lagBest));
 }
 return out;
}
export function pitchSimilarity(a,b,shift=0){
 let similarity=0,count=0;
 for(let i=0;i<a.length;i++){
  const x=a[i],y=b[i+shift]||0;if(!x&&!y)continue;count++;
  if(x&&y)similarity+=Math.max(0,1-Math.abs(Math.log2(x/y))*1.1);
 }
 return count?similarity/count:1;
}
