// Presentation only: the authoritative effect remains in room.fx[playerId].
export const WHEEL = [
 {label:"BONUS",value:"+1",color:"#39a591",light:"#a5ffe0",dark:"#196b60"},
 {label:"SURGE",value:"×1.5",color:"#eab34e",light:"#ffebaa",dark:"#9c571f"},
 {label:"ECHO",value:"FX",color:"#c64c83",light:"#ffc2df",dark:"#85234f"},
 {label:"RADIO",value:"FX",color:"#8066b6",light:"#dfd0ff",dark:"#4e347b"},
 {label:"BONUS",value:"+5",color:"#358ebd",light:"#b1e9ff",dark:"#174f7a"},
 {label:"BONUS",value:"+10",color:"#58a44d",light:"#e4ff9c",dark:"#34692d"},
 {label:"BONUS",value:"+20",color:"#db734d",light:"#ffe0a5",dark:"#a44236"}
];
const TAU=Math.PI*2,clamp=(v,a,b)=>Math.max(a,Math.min(b,v));
export function spinState(index,progress,reduce=false,durationMs=4600){
 if(!Number.isInteger(index)||index<0||index>=WHEEL.length)return null;
 const p=clamp(progress,0,1),q=reduce?1:clamp(p*durationMs/2900,0,1);
 return{index,progress:p,q,settled:q===1,angle:(TAU*4-index*TAU/WHEEL.length)*(1-(1-q)**3),bonus:index!==2&&index!==3,reduce};
}
export function landedIndex(angle){
 const n=((Math.round(-angle/(TAU/WHEEL.length))%WHEEL.length)+WHEEL.length)%WHEEL.length;return n;
}
function circle(ctx,x,y,r,color){ctx.beginPath();ctx.arc(x,y,r,0,TAU);ctx.fillStyle=color;ctx.fill()}
function gradient(ctx,x,y,r,stops){const g=ctx.createRadialGradient(x-r*.3,y-r*.35,r*.04,x,y,r);for(const [f,c] of stops)g.addColorStop(f,c);return g}
function line(ctx,x1,y1,x2,y2,color,width){ctx.strokeStyle=color;ctx.lineWidth=width;ctx.lineCap="round";ctx.beginPath();ctx.moveTo(x1,y1);ctx.lineTo(x2,y2);ctx.stroke()}
export function drawWheel(ctx,w,h,state){
 if(!state||w<1||h<1)return;
 const r=Math.min(w*.42,h*.385),cy=h*.47,x=w*.5;
 ctx.save();ctx.translate(x,cy);
 // Pedestal, foot and rim shadow.
 const baseY=Math.min(h*.97-cy,r*1.55);
 ctx.fillStyle="#1b0c1c50";ctx.beginPath();ctx.ellipse(0,baseY+3,r*.67,r*.1,0,0,TAU);ctx.fill();
 const brass=ctx.createLinearGradient(-r*.6,0,r*.6,0);brass.addColorStop(0,"#6a3527");brass.addColorStop(.35,"#e6ad67");brass.addColorStop(.65,"#efc588");brass.addColorStop(1,"#6d392a");
 ctx.fillStyle=brass;ctx.fillRect(-r*.105,r*.60,r*.21,Math.max(0,baseY-r*.60));ctx.beginPath();ctx.roundRect(-r*.55,baseY-r*.12,r*1.1,r*.13,r*.04);ctx.fill();
 circle(ctx,0,r*.055,r*1.01,"#26101d");circle(ctx,0,0,r*1.045,gradient(ctx,0,0,r*1.045,[[0,"#5c382e"],[.70,"#9e622f"],[.87,"#ffe3a6"],[.92,"#b7793f"],[1,"#6a352b"]]));
 circle(ctx,0,0,r*.89,"#251221");
 // The face rotates to the actual assigned result.
 ctx.save();ctx.rotate(state.angle);
 for(let i=0;i<WHEEL.length;i++){const info=WHEEL[i],dir=-Math.PI/2+i*TAU/WHEEL.length;
  ctx.beginPath();ctx.moveTo(0,0);ctx.arc(0,0,r*.865,dir-Math.PI/WHEEL.length,dir+Math.PI/WHEEL.length);ctx.closePath();
  const grad=ctx.createLinearGradient(0,0,Math.cos(dir)*r,Math.sin(dir)*r);grad.addColorStop(0,info.dark);grad.addColorStop(.40,info.color);grad.addColorStop(1,info.light);ctx.fillStyle=grad;ctx.fill();
  ctx.strokeStyle="#ffd7a761";ctx.lineWidth=Math.max(1,r*.012);ctx.stroke();
  ctx.save();ctx.translate(Math.cos(dir)*r*.50,Math.sin(dir)*r*.50);ctx.rotate(dir+Math.PI/2);
  ctx.textAlign="center";ctx.textBaseline="middle";ctx.shadowColor="#11111166";ctx.shadowBlur=r*.03;ctx.fillStyle="#fff4d4";ctx.font="900 "+Math.round(r*.10)+"px system-ui";ctx.fillText(info.label,0,-r*.07);
  ctx.font="950 "+Math.round(r*.17)+"px system-ui";ctx.fillText(info.value,0,r*.10);ctx.restore();
 }
 for(let i=0;i<24;i++){const a=i*TAU/24,dx=Math.cos(a)*r*.957,dy=Math.sin(a)*r*.957;const bright=state.settled||state.reduce||((i+Math.floor(state.progress*58))%4!==0);circle(ctx,dx,dy,r*.040,"#563624");ctx.shadowColor=bright?"#ffbc5d":"transparent";ctx.shadowBlur=bright?r*.065:0;circle(ctx,dx,dy,r*.029,bright?"#ffe4a5":"#a76637");ctx.shadowBlur=0;}
 ctx.restore();
 circle(ctx,0,0,r*.17,gradient(ctx,0,0,r*.17,[[0,"#fff1b4"],[.55,"#e8b65e"],[1,"#744528"]]));
 circle(ctx,0,0,r*.104,"#4a2134");ctx.fillStyle="#ffd27a";ctx.textAlign="center";ctx.textBaseline="middle";ctx.font="950 "+Math.round(r*.09)+"px system-ui";ctx.fillText("MS",0,0);
 // Fixed pointer: its tip always lands on the assigned wedge.
 ctx.save();ctx.translate(0,-r*1.02);if(!state.settled&&!state.reduce)ctx.rotate(.09*Math.sin(state.angle*12));
 ctx.shadowColor="#130815";ctx.shadowBlur=r*.07;ctx.shadowOffsetY=r*.025;ctx.fillStyle=state.settled?"#fff1c7":"#f6c371";ctx.strokeStyle="#714324";ctx.lineWidth=r*.02;ctx.beginPath();ctx.moveTo(-r*.115,-r*.19);ctx.quadraticCurveTo(0,-r*.23,r*.115,-r*.19);ctx.lineTo(0,r*.16);ctx.closePath();ctx.fill();ctx.stroke();ctx.restore();
 if(state.settled){const info=WHEEL[state.index];ctx.strokeStyle=info.light;ctx.lineWidth=Math.max(2,r*.027);ctx.beginPath();ctx.arc(0,0,r*1.048,-Math.PI/2-Math.PI/WHEEL.length,-Math.PI/2+Math.PI/WHEEL.length);ctx.stroke();
  if(state.bonus&&!state.reduce){for(let j=0;j<10;j++){const angle=j*TAU/10+.35,r2=r*(1.16+.05*Math.sin(j*2));const px=Math.cos(angle)*r2,py=Math.sin(angle)*r2;ctx.fillStyle=j%2?info.light:"#ffe3a0";ctx.fillRect(px,py,r*.025,r*.07);}}
 }
 ctx.restore();
}
