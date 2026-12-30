import {spinState} from "./wheel.mjs";
import {measureAudio,performancePose,ease,scoreReaction} from "./performance.mjs";
export const COLORS=["#25877d","#e9a03b","#bc3066","#567ad6","#9064bb"];
const calm=()=>({rms:0,pitch:0,tier:"silence"});
const reduce=globalThis.matchMedia?.("(prefers-reduced-motion: reduce)")??{matches:false};
const clamp=(v,a,b)=>Math.min(b,Math.max(a,v));
export function buildFrame(s,roomNow,time,features=calm(),motion=true){
 const phase=s.phase,elapsed=Math.max(0,(roomNow-s.at)/1000),span=Math.max(.01,((s.end??s.at+1)-s.at)/1000);
 const active=s.order?.[s.i],focus=["focus","play","reveal"].includes(phase)&&!!active;
 const close=["count","take"].includes(phase),players=s.players.map((p,i)=>{
  const homeX=(i-(s.players.length-1)/2)*(s.players.length>3?1.64:1.95),isActive=p.id===active,ph=time*2+i*.77;
  const q={id:p.id,name:p.name,color:COLORS[i%COLORS.length],x:homeX,y:0,z:-.9,turn:0,lean:0,sway:motion?.018*Math.sin(ph):0,stretch:1,headX:0,headY:0,headZ:0,mouthW:.13,jaw:.055,eye:motion?Math.max(.2,1-.8*Math.pow(Math.max(0,Math.cos((time+i)*1.1)),70)):1,armX:motion?.05*Math.sin(ph):0,armZ:.24,walk:0};
  if(phase==="cue"&&s.round===1){const t=ease((elapsed-i*.20)/.75);q.x=-9+(homeX+9)*t;q.turn=t<.98?Math.PI/2:0;if(motion&&t<.98){q.walk=.42*Math.sin(elapsed*16);q.y=.07*Math.abs(Math.sin(elapsed*16));}}
  if(focus&&isActive){
   const amount=phase==="focus"?ease(elapsed/span):phase==="reveal"?1-ease(elapsed/Math.min(span,1.15)):1;
   q.x=homeX*(1-amount);q.z=-.9+1.4*amount;
   if(phase==="focus"||phase==="reveal"&&amount>0){
     q.turn=phase==="reveal"?Math.PI+Math.atan2(homeX,1.4):Math.atan2(-homeX,1.4);
     if(motion){q.y=.07*Math.abs(Math.sin(elapsed*16));q.walk=.42*Math.sin(elapsed*16);}
   }else if(phase==="play"){q.jaw=.055;q.micHand=true;if(motion){q.y=.055*(1+Math.sin(elapsed*6));q.sway=.025*Math.sin(elapsed*6);}}
  }
  return q;
 });
 const wheel=phase==="wheel"?spinState((s.spins?.[s.me]??s.fx?.[s.me]),elapsed/span,!motion,span*1000):null;
 return {players,focus:false,ring:0,time,phase,active,features,wheel,close:close?players.find(p=>p.id===s.me):null};
}
function avatarMarkup(color){
return '<svg viewBox="0 0 124 186" aria-hidden="true"><defs><radialGradient id="skin"><stop stop-color="#ffd5ab"/><stop offset="1" stop-color="#d48d62"/></radialGradient><linearGradient id="hair" x2="0" y2="1"><stop stop-color="#69402a"/><stop offset="1" stop-color="#2c1720"/></linearGradient></defs><ellipse class="ground" cx="62" cy="180" rx="40" ry="5" fill="#160b1566"/><g class="whole"><g class="leg left"><rect x="35" y="129" width="23" height="41" rx="8" fill="#342933"/><rect x="28" y="165" width="32" height="13" rx="6" fill="#5e5b65"/><rect x="28" y="173" width="32" height="7" rx="3" fill="#f6e5d5"/></g><g class="leg right"><rect x="66" y="129" width="23" height="41" rx="8" fill="#342933"/><rect x="64" y="165" width="32" height="13" rx="6" fill="#5e5b65"/><rect x="64" y="173" width="32" height="7" rx="3" fill="#f6e5d5"/></g><g class="body"><g class="arm left"><rect x="22" y="93" width="23" height="42" rx="11" fill="'+color+'" stroke="#26131e55" stroke-width="1.8"/><circle cx="33" cy="138" r="10" fill="#e9aa7d"/></g><g class="arm right"><rect x="79" y="93" width="23" height="42" rx="11" fill="'+color+'" stroke="#26131e55" stroke-width="1.8"/><circle cx="90" cy="138" r="10" fill="#e9aa7d"/></g><rect x="34" y="83" width="56" height="58" rx="18" fill="'+color+'" stroke="#24122244" stroke-width="2"/><ellipse cx="62" cy="87" rx="22" ry="11" fill="'+color+'" stroke="#25132155" stroke-width="2"/><path d="M48 126Q62 116 76 126L76 133H48Z" fill="#0001" stroke="#0002"/><path d="M57 95v13m10-13v13" stroke="#fff1d4" stroke-width="2.5" stroke-linecap="round"/></g><g class="head"><ellipse cx="24" cy="56" rx="9" ry="12" fill="#e7a478"/><ellipse cx="100" cy="56" rx="9" ry="12" fill="#e7a478"/><ellipse cx="62" cy="49" rx="41" ry="40" fill="url(#skin)"/><path d="M24 41Q15 18 35 10Q47-1 61 8Q89-4 100 21L100 41Q89 39 83 23Q69 36 50 29Q42 27 33 39Z" fill="url(#hair)"/><path d="M40 42q9-7 17 0M67 42q9-7 17 0" stroke="#513023" stroke-width="3" stroke-linecap="round" fill="none"/><g class="eyes"><ellipse cx="47" cy="52" rx="10" ry="12" fill="#fff6e8"/><ellipse cx="77" cy="52" rx="10" ry="12" fill="#fff6e8"/><ellipse cx="49" cy="53" rx="5.7" ry="7.8" fill="#2e1c23"/><ellipse cx="75" cy="53" rx="5.7" ry="7.8" fill="#2e1c23"/><circle cx="47" cy="50" r="2" fill="white"/><circle cx="73" cy="50" r="2" fill="white"/></g><ellipse cx="62" cy="61" rx="5.5" ry="4.4" fill="#d98f66"/><ellipse cx="38" cy="66" rx="7" ry="3.6" fill="#dd786d" opacity=".7"/><ellipse cx="86" cy="66" rx="7" ry="3.6" fill="#dd786d" opacity=".7"/><ellipse class="mouth" cx="62" cy="73" rx="10" ry="5" fill="#542223"/><path class="teeth" d="M56 70h12" stroke="#fff0df" stroke-width="2.5" stroke-linecap="round"/></g></g></svg>';
}
function createFallback(node){
 const layer=document.createElement("div");layer.className="lounge-fallback";layer.innerHTML='<div class="lounge-dimmer"></div><div class="lounge-mic"><svg viewBox="0 0 56 215"><defs><linearGradient id="metal"><stop stop-color="#78868e"/><stop offset=".5" stop-color="#f1f9fc"/><stop offset="1" stop-color="#a1a9b0"/></linearGradient></defs><ellipse cx="28" cy="207" rx="26" ry="7" fill="#38232a"/><rect x="25" y="55" width="6" height="150" rx="3" fill="url(#metal)"/><rect x="11" y="8" width="34" height="55" rx="13" fill="url(#metal)" stroke="#5a3330" stroke-width="2"/><path d="M15 20h26M15 27h26M15 34h26M15 41h26M15 48h26" stroke="#38232a" stroke-width="3" stroke-linecap="round"/></svg></div><div class="lounge-rings"></div>';
 node.append(layer);const items=new Map();
 return {draw(frame){
  layer.classList.toggle("spotlit",frame.focus);layer.dataset.players=frame.players.length;layer.style.transformOrigin=frame.close?(50+frame.close.x*(node.clientWidth<500?10:6.96))+"% 70%":"50% 50%";layer.style.transform=frame.close?"scale(1.55)":"scale(1)";const wanted=new Set(frame.players.map(p=>p.id));
  for(const [id,el] of items)if(!wanted.has(id)){el.remove();items.delete(id);}
  for(const item of frame.players){let el=items.get(item.id);if(!el){el=document.createElement("div");el.className="lounge-avatar";el.innerHTML=avatarMarkup(item.color); // unique gradient IDs avoid collisions
    el.innerHTML=el.innerHTML.replaceAll('id="skin"','id="skin'+item.id+'"').replaceAll('url(#skin)','url(#skin'+item.id+')').replaceAll('id="hair"','id="hair'+item.id+'"').replaceAll('url(#hair)','url(#hair'+item.id+')');
    const name=document.createElement("div");name.className="avatar-name";name.textContent=item.name;el.append(name);layer.append(el);items.set(item.id,el);}
   const short=frame.players.length>3?1:1.2;const step=node.clientWidth<500?10:short*5.8;const active=frame.focus&&frame.active===item.id;
   el.style.left=(50+item.x*step)+"%";el.style.bottom=(25-(item.z+.9)*5)+"%";el.style.setProperty("--hop",(-item.y*45)+"px");el.style.setProperty("--depth",active?1.07:1);el.style.zIndex=active?"5":"3";
   const svg=el.firstElementChild;
   svg.querySelector(".whole").style.transform="scaleX("+(Math.cos(item.turn)<-.1?-.9:Math.max(.75,Math.cos(item.turn)))+")";
   svg.querySelector(".body").style.transform="rotate("+item.lean*20+"deg) scaleY("+item.stretch+")";
   svg.querySelector(".head").style.transform="rotate("+item.headZ*34+"deg) skewY("+item.headX*10+"deg) translateX("+item.headY*8+"px)";
   svg.querySelector(".eyes").style.transform="scaleY("+item.eye+")";svg.querySelector(".mouth").setAttribute("ry",Math.max(2,item.jaw*91));svg.querySelector(".mouth").setAttribute("rx",item.mouthW*76);
   for(const [i,dir] of ["left","right"].entries()){const side=i===0?-1:1;svg.querySelector(".arm."+dir).style.transform="rotate("+(-side*(item.micHand&&i===1?.65:item.armZ)*42)+"deg) translateY("+(item.micHand&&i===1?-14:item.armX*8)+"px)";svg.querySelector(".leg."+dir).style.transform="rotate("+(side*item.walk*23)+"deg)";}
  }
  layer.querySelector(".lounge-rings").classList.toggle("on",frame.ring>.1);
 },dispose(){layer.remove();}};
}
export function mountLounge(node,clockNow){
 if(!node)return null;let snapshot=null,meter=null,meterRate=0,feature=calm(),lastMeasure=0,lastDraw=0,renderer=null,closed=false;
 const fallback=createFallback(node);renderer=fallback;node.dataset.renderer="compat";
 async function upgrade(){
  try{
   const test=document.createElement("canvas"),gl=test.getContext("webgl2");if(!gl)return;gl.getExtension("WEBGL_lose_context")?.loseContext();
   const {create3D}=await import("./lounge3d.mjs");if(closed)return;
   const real=create3D(node,()=>{real.dispose();renderer=fallback;fallback.draw(buildFrame(snapshot,clockNow(),performance.now()/1000,feature,!reduce.matches));node.dataset.renderer="compat";node.classList.remove("webgl");});
   renderer=real;node.dataset.renderer="webgl";node.classList.add("webgl");
  }catch{renderer=fallback;node.dataset.renderer="compat";}
 }
 upgrade();
 function frame(ts){if(closed)return;requestAnimationFrame(frame);if(!snapshot||node.clientHeight<10||document.hidden||ts-lastDraw<32)return;lastDraw=ts;
  try{
   if(snapshot.phase==="play"&&meter&&ts-lastMeasure>=45){const data=new Float32Array(meter.fftSize);meter.getFloatTimeDomainData(data);feature=measureAudio(data,meterRate);lastMeasure=ts;}else if(snapshot.phase!=="play")feature=calm();
   const rendered=buildFrame(snapshot,clockNow(),ts/1000,feature,!reduce.matches);
   renderer.draw(rendered);
  }catch{if(renderer!==fallback){try{renderer.dispose()}catch{}renderer=fallback;node.dataset.renderer="compat";node.classList.remove("webgl");}}
 }
 requestAnimationFrame(frame);
 return{update(s){if(!snapshot){node.classList.add("arrive");setTimeout(()=>node.classList.remove("arrive"),380);}snapshot=s;},meter(analyser,rate){meter=analyser;meterRate=rate;},dispose(){closed=true;try{renderer.dispose()}catch{}if(renderer!==fallback)fallback.dispose();}};
}
