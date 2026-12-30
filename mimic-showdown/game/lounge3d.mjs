import * as T from './vendor/three.module.min.js';
import {RoundedBoxGeometry} from './vendor/RoundedBoxGeometry.js';
import {WHEEL} from './wheel.mjs';
export function create3D(stage,onLost){
const scene=new T.Scene();scene.background=new T.Color('#35121f');scene.fog=new T.FogExp2('#351320',.025);
const software=false;
const renderer=new T.WebGLRenderer({antialias:true,powerPreference:'low-power'});
renderer.setPixelRatio(Math.min(devicePixelRatio,1.5));renderer.outputColorSpace=T.SRGBColorSpace;renderer.toneMapping=T.ACESFilmicToneMapping;renderer.toneMappingExposure=1.25;stage.append(renderer.domElement);
const camera=new T.PerspectiveCamera(46,1,.1,100);
const material=(color,extra={})=>new T.MeshStandardMaterial({color,roughness:.75,...extra});
const mat={wall:material('#581a35'),panel:material('#411126'),rib:material('#300d20'),wood:material('#aa5730'),woodTrim:material('#603019'),gold:material('#d99843',{metalness:.5,roughness:.32}),light:material('#ffcb65',{emissive:'#ff9b18',emissiveIntensity:2}),black:material('#231a24'),cone:material('#3d303a'),coneCenter:material('#170f17'),skin:material('#d79b70'),hair:material('#482619'),pants:material('#302938'),white:material('#f4eddd'),dark:material('#2a1321'),fern:material('#4e7734'),leaf:material('#568141')};
const geometries=new Map();
function mesh(g,m,p,x=0,y=0,z=0){const o=new T.Mesh(g,m);o.position.set(x,y,z);(p||scene).add(o);return o;}
function box(p,w,h,d,m,x=0,y=0,z=0,rad=0){const k=[w,h,d,rad].join(':');if(!geometries.has(k))geometries.set(k,rad&&!software?new RoundedBoxGeometry(w,h,d,3,Math.min(rad,w/3,h/3,d/3)):new T.BoxGeometry(w,h,d));return mesh(geometries.get(k),m,p,x,y,z);}
const sphereGeo=new T.SphereGeometry(1,software?10:24,software?6:16);
function sphere(p,x,y,z,sx,sy,sz,m){const o=mesh(sphereGeo,m,p,x,y,z);o.scale.set(sx,sy,sz);return o;}
function cylinder(p,r1,r2,h,m,x,y,z,segments=software?10:32){return mesh(new T.CylinderGeometry(r1,r2,h,segments),m,p,x,y,z);}
function group(p,x=0,y=0,z=0){const g=new T.Group();g.position.set(x,y,z);(p||scene).add(g);return g;}
function lineBetween(p,a,b,r,m){const d=new T.Vector3().subVectors(b,a);const o=cylinder(p,r,r,d.length(),m,0,0,0,10);o.position.copy(a).addScaledVector(d,.5);o.quaternion.setFromUnitVectors(new T.Vector3(0,1,0),d.normalize());return o;}
const wallZ=-3.8;
box(scene,30,10,.35,mat.wall,0,4.7,wallZ);
box(scene,30,.22,.3,mat.woodTrim,0,.18,wallZ+.25);
box(scene,30,.14,30,material('#864328'),0,-.09,3);
for(let i=-15;i<15;i++){const color=new T.Color('#ab6338').multiplyScalar(.75+.23*((i*7%11+11)%11)/10);box(scene,.98,.025,23,material(color),i+.5,-.01,4);for(let j=0;j<4;j++){const z=(j*5.5-7)+(i%3)*.42;box(scene,.95,.009,.014,mat.woodTrim,i+.5,.009,z);}}
for(let i=-10;i<=10;i++){if(Math.abs(i)<4)continue;box(scene,.17,6.8,.09,mat.rib,i*.7,3.5,wallZ+.23);}
for(const x of [-6.5,6.5]) box(scene,3.8,3.2,.12,mat.panel,x,4.0,wallZ+.21);
const signCanvas=document.createElement('canvas');signCanvas.width=1024;signCanvas.height=512;const ctx=signCanvas.getContext('2d');ctx.textAlign='center';ctx.lineJoin='round';ctx.font='1000 178px system-ui';ctx.strokeStyle='#3c1024';ctx.lineWidth=24;ctx.shadowColor='#ff9717';ctx.shadowBlur=20;ctx.strokeText('MIMIC',512,205);ctx.fillStyle='#ffad35';ctx.fillText('MIMIC',512,205);ctx.font='1000 132px system-ui';ctx.shadowColor='#ec487b';ctx.strokeText('SHOWDOWN',512,392,870);ctx.fillStyle='#ee4d83';ctx.fillText('SHOWDOWN',512,392,870);ctx.shadowBlur=0;ctx.strokeStyle='#ffbb4e';ctx.lineWidth=15;for(const side of [-1,1]){for(let i=0;i<3;i++){let x=512+side*(340+i*37);ctx.beginPath();ctx.moveTo(x,260-25*(3-i));ctx.lineTo(x,260+25*(3-i));ctx.stroke()}}
const signTexture=new T.CanvasTexture(signCanvas);signTexture.colorSpace=T.SRGBColorSpace;const sign=mesh(new T.PlaneGeometry(6.2,3.1),new T.MeshBasicMaterial({map:signTexture,transparent:true,depthWrite:false}),scene,0,4.7,wallZ+.27);
const accentLights=[];
function pendant(x,y){cylinder(scene,.035,.035,2,mat.dark,x,y+1.2,-2.7);const shade=mesh(new T.SphereGeometry(.38,software?12:28,software?6:16,0,Math.PI*2,0,Math.PI*.5),mat.gold,scene,x,y,-2.7);sphere(scene,x,y-.025,-2.7,.29,.055,.29,mat.light);const l=new T.PointLight('#ffb650',9,5,2);l.position.set(x,y-.25,-2.7);scene.add(l);accentLights.push(l);}
[-5,-3.7,3.7,5].forEach((x,i)=>pendant(x,i===1||i===2?5.9:5.2));
for(const x of [-7,-4,-2,2,4,7]) {box(scene,.6,.06,.18,mat.light,x,.12,wallZ+.64,.04);const light=new T.PointLight('#ff8827',5,4,2);light.position.set(x,.25,wallZ+.65);scene.add(light);accentLights.push(light)}

const ambient=new T.HemisphereLight('#ffedda','#633246',2.4);scene.add(ambient);
const key=new T.DirectionalLight('#ffe0ae',2.5);key.position.set(-1,7,7);scene.add(key);
const fill=new T.DirectionalLight('#ff8dba',.55);fill.position.set(6,4,0);scene.add(fill);
function speaker(x,z){const g=group(scene,x,0,z);box(g,1.55,2.95,1.12,material("#245d99"),0,1.475,0,.12);
for(const [y,r] of [[2.14,.48],[.98,.59]]){const ring=mesh(new T.TorusGeometry(r,.065,software?5:12,software?16:40),mat.gold,g,0,y,.586);const cone=mesh(new T.CylinderGeometry(r-.055,r-.12,.095,software?12:40),mat.cone,g,0,y,.57);cone.rotation.x=Math.PI/2;sphere(g,0,y,.637,r*.42,r*.42,.16,mat.coneCenter);}box(g,.52,.13,.03,material('#79543e'),0,.34,.575,.025);return g;}
speaker(-5.0,-2.8).rotation.y=.12;speaker(5.0,-2.8).rotation.y=-.12;
function rug(x,z,color){const r=mesh(new T.CircleGeometry(1,software?16:48),new T.MeshBasicMaterial({color}),scene,x,.015,z);r.rotation.x=-Math.PI/2;r.scale.set(2.1,1.65,1)}
function chair(x,z,color,angle){rug(x,z,'#72233d');const g=group(scene,x,0,z);g.rotation.y=angle;const m=material(color);box(g,1.9,.4,1.53,m,0,.61,0,.18);box(g,1.83,1.4,.45,m,0,1.26,-.58,.2);for(const k of [-1,1]){box(g,.38,.85,1.45,m,k*.85,1.01,0,.14);for(const l of [-1,1]){cylinder(g,.055,.085,.42,mat.woodTrim,k*.65,.23,l*.52)}}box(g,1.45,.2,1.1,m,0,.88,.12,.09);box(g,.58,.58,.18,material('#e6a246'),.32,1.25,-.31,.15).rotation.z=-.15;return g;}
chair(-6.8,-1.7,'#be3546',.25);
const couch=group(scene,6.8,0,-1.6),green=material('#388460');couch.rotation.y=-.15;
box(couch,3.1,.48,1.40,green,-.15,.59,0,.16);box(couch,3.1,1.05,.44,green,-.15,1.20,-.61,.15);
box(couch,1.17,.48,2.26,green,1.0,.59,.48,.16);box(couch,.34,.8,2.24,green,1.55,.9,.48,.14);box(couch,.34,.8,1.35,green,-1.65,.9,0,.14);
for(const x of [-1.1,-.15,.82])box(couch,.88,.18,1.08,material('#4faa76'),x,.88,.13,.08);
rug(6.2,.4,'#b0418f');rug(0,0,'#6f326d');
function table(x,z){const g=group(scene,x,0,z);cylinder(g,.55,.55,.12,mat.wood,0,.66,0);for(const a of [0,2.1,4.2])lineBetween(g,new T.Vector3(Math.cos(a)*.4,.0,Math.sin(a)*.4),new T.Vector3(Math.cos(a)*.3,.65,Math.sin(a)*.3),.045,mat.woodTrim);cylinder(g,.15,.15,.31,mat.light,.05,.88,0);return g;}
table(-6.7,.15);table(6.8,.15);
function plant(x,z,fern=false){const g=group(scene,x,0,z);cylinder(g,.35,.26,.62,mat.gold,0,.31,0);cylinder(g,.33,.33,.035,material('#422419'),0,.63,0);
for(let i=0;i<(fern?10:7);i++){const a=i*2.39996;const len=1.1+(i%3)*.18;const start=new T.Vector3(0,.64,0),end=new T.Vector3(Math.cos(a)*.7,len+.48,Math.sin(a)*.7);lineBetween(g,start,end,.024,mat.fern);if(fern){for(let k=2;k<8;k++){const t=k/8;const base=start.clone().lerp(end,t);for(const s of [-1,1]){const l=sphere(g,base.x+Math.cos(a+s*1.2)*.15,base.y+.04,base.z+Math.sin(a+s*1.2)*.15,.25*(1-t/2),.038,.085,mat.fern);l.rotation.y=-a-s*1.2;}}}else{const leaf=sphere(g,end.x,end.y,end.z,.35,.04,.56,mat.leaf);leaf.rotation.set(Math.cos(a)*.4,a,Math.sin(a)*.4);}}
}
plant(-6.3,-3.0,true);plant(6.4,-3.1,false);
function framedArt(x,label){const g=group(scene,x,3.75,wallZ+.25);box(g,1.35,1.65,.11,mat.gold,0,0,0,.04);box(g,1.2,1.5,.03,mat.panel,0,0,.068);const c=document.createElement('canvas');c.width=256;c.height=300;const f=c.getContext('2d');f.fillStyle='#792748';f.fillRect(0,0,256,300);f.fillStyle='#ffb450';f.font='bold 160px system-ui';f.textAlign='center';f.textBaseline='middle';f.fillText(label,128,150);const t=new T.CanvasTexture(c);t.colorSpace=T.SRGBColorSpace;if(!software)mesh(new T.PlaneGeometry(1.1,1.4),new T.MeshBasicMaterial({map:t}),g,0,0,.093);}
framedArt(-6.7,'◎');framedArt(6.7,'♪');
const silver=material('#b6c4cc',{metalness:.8,roughness:.24});
const neon=document.createElement('canvas');neon.width=1024;neon.height=192;const nc=neon.getContext('2d');nc.fillStyle='#ff82c9';nc.shadowColor='#ff2593';nc.shadowBlur=25;nc.textAlign='center';nc.font='900 100px system-ui';nc.fillText('GOOD VIBES ONLY',512,120,1000);const nt=new T.CanvasTexture(neon);nt.colorSpace=T.SRGBColorSpace;mesh(new T.PlaneGeometry(3.6,.68),new T.MeshBasicMaterial({map:nt,transparent:true}),scene,-6.5,5.6,wallZ+.3);
box(scene,3.7,.14,.53,mat.wood,6.4,3.5,wallZ+.45,.03);
for(let i=0;i<12;i++){const x=-8+i*1.45,y=6.12+.19*Math.cos(i*.65);if(i)lineBetween(scene,new T.Vector3(x-1.45,6.12+.19*Math.cos((i-1)*.65),-2.9),new T.Vector3(x,y,-2.9),.025,mat.dark);sphere(scene,x,y-.11,-2.9,.065,.10,.065,mat.light);}
for(let i=0;i<9;i++)sphere(scene,4.8+i*.4,3.42+.08*Math.sin(i),wallZ+.72,.055,.075,.055,mat.light);
const mic=group(scene,0,0,1.25);cylinder(mic,.29,.34,.08,silver,0,.04,0);cylinder(mic,.037,.037,1.47,silver,0,.77,0);
const spotlight=new T.SpotLight('#ffe5b1',0,13,Math.PI/8,.55,1.3);spotlight.position.set(0,7,3.5);spotlight.target.position.set(0,1,0.5);scene.add(spotlight,spotlight.target);
const pulseRings=[];for(let i=0;i<3;i++){const ring=mesh(new T.TorusGeometry(.2,.012,8,32),new T.MeshBasicMaterial({color:'#ffcb77',transparent:true,opacity:0,depthWrite:false}),mic,0,1.7,.12);ring.visible=false;pulseRings.push(ring);}
const micHead=box(mic,.29,.49,.28,silver,0,1.7,0,.13);for(let i=0;i<6;i++)box(mic,.28,.022,.035,mat.black,0,1.86-i*.057,.145,.006);
const shTexture=(()=>{const c=document.createElement('canvas');c.width=c.height=64;const a=c.getContext('2d');const gr=a.createRadialGradient(32,32,0,32,32,32);gr.addColorStop(0,'rgba(31,12,19,.65)');gr.addColorStop(.55,'rgba(31,12,19,.3)');gr.addColorStop(1,'rgba(31,12,19,0)');a.fillStyle=gr;a.fillRect(0,0,64,64);return new T.CanvasTexture(c)})();
function shadow(x,z,w,d){if(software)return null;const o=mesh(new T.PlaneGeometry(w,d),new T.MeshBasicMaterial({map:shTexture,transparent:true,depthWrite:false}),scene,x,.026,z);o.rotation.x=-Math.PI/2;return o;}
function avatar(x,color){const shade=shadow(x,-.9,1.4,.9);const g=group(scene,x,0,-.9),hoodie=material(color);const body=group(g,0,.98,0);const arms=[],legs=[],eyes=[];
box(body,.83,.81,.56,hoodie,0,.35,0,.25);sphere(body,0,.77,0,.39,.24,.29,hoodie);box(body,.45,.2,.05,hoodie,0,.08,.30,.06);
for(const s of [-1,1]){const leg=group(g,s*.235,.49,0);legs.push({node:leg,side:s});box(leg,.3,.75,.36,mat.pants,0,-.03,0,.12);box(leg,.41,.23,.60,mat.white,0,-.36,.09,.10);box(leg,.38,.18,.49,mat.white,0,-.27,.045,.08);const arm=group(body,s*.46,.63,0);arm.rotation.z=s*.24;arms.push({node:arm,side:s});box(arm,.27,.62,.29,hoodie,0,-.28,0,.12);sphere(arm,0,-.6,0,.16,.18,.16,mat.skin);}
const head=group(g,0,2.02,0);sphere(head,0,0,0,.53,.57,.45,mat.skin);
sphere(head,0,.27,-.05,.54,.37,.46,mat.hair);for(let i=0;i<4;i++)sphere(head,-.36+i*.22,.37,.24,.20,.16,.2,mat.hair);
for(const s of [-1,1]){sphere(head,s*.50,-.02,0,.10,.16,.10,mat.skin);const eye=group(head,s*.18,.02,.414);eyes.push(eye);sphere(eye,0,0,0,.12,.15,.055,mat.white);sphere(eye,0,-.006,.045,.066,.085,.03,mat.dark);sphere(eye,-.019,.02,.069,.022,.025,.012,mat.white);sphere(head,s*.18,.205,.418,.13,.036,.035,mat.hair).rotation.z=s*.1;}
sphere(head,0,-.10,.451,.081,.07,.052,mat.skin);const mouth=sphere(head,0,-.225,.429,.13,.055,.035,mat.dark);const teeth=sphere(head,0,-.205,.452,.08,.016,.012,mat.white);
return {g,shade,body,head,arms,legs,eyes,mouth,teeth,homeX:x,homeZ:-.9};}

// A real extruded game-show wheel with a fixed pointer and shared-clock rotation.
const wheelRoot=group(scene,0,0,1.65);wheelRoot.visible=false;
const wheelStand=group(wheelRoot);box(wheelStand,1.5,.16,.85,mat.gold,0,.08,0,.07);
box(wheelStand,.22,2.2,.24,mat.gold,0,1.15,-.15,.05);
const disc=group(wheelRoot,0,2.12,0);
const wheelRadius=1.54;
const rimBack=cylinder(disc,wheelRadius,wheelRadius,.30,mat.gold,0,0,0,64);rimBack.rotation.x=Math.PI/2;
const faceBack=cylinder(disc,1.40,1.40,.055,mat.black,0,0,.185,64);faceBack.rotation.x=Math.PI/2;
for(let i=0;i<WHEEL.length;i++){
 const info=WHEEL[i],theta=Math.PI/2-i*2*Math.PI/WHEEL.length;
 const shape=new T.Shape();shape.moveTo(0,0);shape.lineTo(1.39*Math.cos(theta-Math.PI/WHEEL.length),1.39*Math.sin(theta-Math.PI/WHEEL.length));shape.absarc(0,0,1.39,theta-Math.PI/WHEEL.length+.012,theta+Math.PI/WHEEL.length-.012,false);shape.lineTo(0,0);
 mesh(new T.ExtrudeGeometry(shape,{depth:.055,bevelEnabled:true,bevelThickness:.014,bevelSize:.012,bevelSegments:1,curveSegments:20}),material(info.color,{roughness:.53}),disc,0,0,.19);
 const c=document.createElement('canvas');c.width=512;c.height=300;const text=c.getContext('2d');text.textAlign='center';text.textBaseline='middle';text.font='900 84px system-ui';text.fillStyle='#fff1d3';text.shadowColor='#231523';text.shadowBlur=10;text.fillText(info.label,256,98,480);text.font='950 140px system-ui';text.fillText(info.value,256,207,450);const tx=new T.CanvasTexture(c);tx.colorSpace=T.SRGBColorSpace;
 const label=mesh(new T.PlaneGeometry(.83,.49),new T.MeshBasicMaterial({map:tx,transparent:true,depthWrite:false}),disc,Math.cos(theta)*.78,Math.sin(theta)*.78,.27);label.rotation.z=theta-Math.PI/2;
}
mesh(new T.TorusGeometry(1.49,.055,12,64),mat.gold,disc,0,0,.22);
const bulbs=[];for(let i=0;i<24;i++){const a=i*Math.PI/12,bulbMat=material('#fff2b5',{emissive:'#ffb351',emissiveIntensity:1.8,roughness:.25});bulbs.push(sphere(disc,Math.cos(a)*1.48,Math.sin(a)*1.48,.29,.045,.045,.04,bulbMat));}
const hub=cylinder(disc,.22,.22,.12,mat.gold,0,0,.29,40);hub.rotation.x=Math.PI/2;sphere(disc,0,0,.37,.135,.135,.04,mat.dark);
const pointer=group(wheelRoot,0,2.12+1.55,.46);const pointerShape=new T.Shape();pointerShape.moveTo(-.19,.27);pointerShape.lineTo(.19,.27);pointerShape.lineTo(0,-.21);pointerShape.closePath();
mesh(new T.ExtrudeGeometry(pointerShape,{depth:.085,bevelEnabled:true,bevelSize:.022,bevelThickness:.022,bevelSegments:2}),mat.gold,pointer,0,0,0);
const avatars=new Map();
let oldW=0,oldH=0,camX=0,camY=4.25,camZ=11.3,targetX=0,targetY=2.4;
function syncPlayers(items){const ids=new Set(items.map(p=>p.id));for(const [id,p] of avatars)if(!ids.has(id)){scene.remove(p.g,p.shade);avatars.delete(id);}
for(const item of items)if(!avatars.has(item.id))avatars.set(item.id,avatar(item.x,item.color));}
function draw(frame){syncPlayers(frame.players);const w=stage.clientWidth,h=stage.clientHeight;if(w<4||h<4)return;
if(w!==oldW||h!==oldH){oldW=w;oldH=h;camera.aspect=w/h;camera.fov=46;const ratio=w/h;const dist=ratio<1.15?Math.min(24,11.3/Math.max(.56,ratio)):11.3;camera.position.set(0,4.25+(dist-11.3)*.18,dist);camera.lookAt(0,2.40,-1);camera.updateProjectionMatrix();renderer.setSize(w,h,false);}
const ratio=w/h,dist=ratio<1.15?Math.min(24,11.3/Math.max(.56,ratio)):11.3;const zoom=frame.close;
camX+=((zoom?zoom.x:0)-camX)*.14;camY+=((zoom?2.55:4.25+(dist-11.3)*.18)-camY)*.14;camZ+=((zoom?Math.max(5.1,3.8/Math.max(.65,ratio)):dist)-camZ)*.14;targetX+=((zoom?zoom.x:0)-targetX)*.14;targetY+=((zoom?1.45:2.40)-targetY)*.14;camera.position.set(camX,camY,camZ);camera.lookAt(targetX,targetY,-1);
key.intensity=2.5;ambient.intensity=2.4;spotlight.intensity=0;
wheelRoot.visible=!!frame.wheel;mic.visible=!frame.wheel;
if(frame.wheel){const spin=frame.wheel;disc.rotation.z=-spin.angle;pointer.rotation.z=spin.settled||spin.reduce?0:.09*Math.sin(spin.angle*12);for(let i=0;i<bulbs.length;i++)bulbs[i].material.emissiveIntensity=spin.settled||spin.reduce?2.6:((i+Math.floor(spin.progress*58))%4?2.1:.2);}

for(const item of frame.players){const p=avatars.get(item.id);p.g.position.set(item.x,item.y,item.z);p.g.rotation.y=item.turn;p.g.scale.setScalar(1);if(p.shade){p.shade.position.x=item.x;p.shade.position.z=item.z;}
p.body.rotation.x=item.lean;p.body.rotation.z=item.sway;p.body.scale.y=item.stretch;p.head.rotation.set(item.headX,item.headY,item.headZ);p.mouth.scale.set(item.mouthW,item.jaw,.035);p.teeth.visible=item.jaw>.045;for(const e of p.eyes)e.scale.y=item.eye;
for(const {node,side} of p.arms){node.rotation.x=item.micHand&&side===1?-.85:item.armX;node.rotation.z=side*(item.micHand&&side===1?.50:item.armZ);}for(const {node,side} of p.legs)node.rotation.x=side*item.walk;}
for(let i=0;i<pulseRings.length;i++){const ring=pulseRings[i],wave=(frame.time*2+i/3)%1;ring.visible=frame.ring>0;ring.scale.setScalar(1+wave*5);ring.material.opacity=frame.ring*(1-wave)*.6;}
renderer.render(scene,camera);}
renderer.domElement.addEventListener('webglcontextlost',event=>{event.preventDefault();onLost();},{once:true});
return {draw,dispose(){renderer.dispose();renderer.domElement.remove();}};
}
