import * as T from './vendor/three.module.min.js';
import {RoundedBoxGeometry} from './vendor/RoundedBoxGeometry.js';
import {WHEEL} from './wheel.mjs';
export function create3D(stage,onLost){
const scene=new T.Scene();scene.background=new T.Color('#184da4');scene.fog=new T.FogExp2('#234d93',.014);
const software=false;
const renderer=new T.WebGLRenderer({antialias:true,powerPreference:'low-power'});
renderer.setPixelRatio(Math.min(devicePixelRatio,1.5));renderer.outputColorSpace=T.SRGBColorSpace;renderer.toneMapping=T.ACESFilmicToneMapping;renderer.toneMappingExposure=1.05;stage.append(renderer.domElement);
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
// Retro TV Studio, built as real 3D geometry. Leave the performers/mic path clear.
const wallZ=-3.8, blue=material('#184da4'), deepBlue=material('#123778'),
 orange=material('#f16a15'), tangerine=material('#ff9b16'), cream=material('#fff0ce'),
 pale=material('#fbd9a0'), coral=material('#d93e18'), screen=material('#589e9d',{roughness:.28}),
 navy=material('#192332'), yellow=material('#ffc524'), shadeBlue=material('#2768c8');
box(scene,30,11,.35,blue,0,4.7,wallZ);
box(scene,30,.22,.3,deepBlue,0,.18,wallZ+.25);
// Fine, deterministic terrazzo flecks, one draw call for the entire floor.
const floorCanvas=document.createElement('canvas');floorCanvas.width=floorCanvas.height=512;
const fc=floorCanvas.getContext('2d');fc.fillStyle='#f1daba';fc.fillRect(0,0,512,512);
let seed=3417;const random=()=>((seed=(seed*1664525+1013904223)>>>0)/4294967296);
const flecks=['#cc5529','#275892','#e3a442','#6e8d91','#c18b61','#f8e9d1'];
for(let i=0;i<520;i++){
 const x=random()*512,y=random()*512,r=1+random()*4.3;
 fc.save();fc.translate(x,y);fc.rotate(random()*Math.PI);fc.fillStyle=flecks[i%flecks.length];
 fc.beginPath();fc.moveTo(-r,-r*.33);fc.lineTo(-r*.5,r*.65);fc.lineTo(r*.9,r*.4);fc.lineTo(r,-r*.5);fc.lineTo(r*.25,-r*.9);fc.closePath();fc.fill();fc.restore();
}
const floorTex=new T.CanvasTexture(floorCanvas);floorTex.colorSpace=T.SRGBColorSpace;
floorTex.wrapS=floorTex.wrapT=T.RepeatWrapping;floorTex.repeat.set(6,6);floorTex.anisotropy=Math.min(4,renderer.capabilities.getMaxAnisotropy());
const floor=mesh(new T.PlaneGeometry(31,30),material('#ffffff',{map:floorTex,roughness:.84}),scene,0,-.035,3);
floor.rotation.x=-Math.PI/2;
// Flat-faced, genuinely rounded extrusions for the sculpted mid-century wall.
function panel(p,w,h,d,r,m,x,y,z){
 const l=-w/2,b=-h/2,R=w/2,top=h/2;const shape=new T.Shape();
 r=Math.min(r,w/2-.001,h/2-.001);
 shape.moveTo(l+r,b);shape.lineTo(R-r,b);shape.quadraticCurveTo(R,b,R,b+r);
 shape.lineTo(R,top-r);shape.quadraticCurveTo(R,top,R-r,top);shape.lineTo(l+r,top);
 shape.quadraticCurveTo(l,top,l,top-r);shape.lineTo(l,b+r);shape.quadraticCurveTo(l,b,l+r,b);
 return mesh(new T.ExtrudeGeometry(shape,{depth:d,bevelEnabled:true,bevelSize:.025,bevelThickness:.025,bevelSegments:1,curveSegments:8}),m,p,x,y,z);
}
const studioBulbs=[];
function bulb(x,y,z,r=.077){studioBulbs.push({x,y,z,r});}
function bracketLights(x,y,w,h,z){
 const step=.48;
 for(let px=x-w/2+.42;px<=x+w/2-.40;px+=step){bulb(px,y+h/2-.20,z);bulb(px,y-h/2+.20,z);}
 for(let py=y-h/2+.62;py<y+h/2-.56;py+=step){bulb(x-w/2+.18,py,z);bulb(x+w/2-.18,py,z);}
}
// Bold asymmetrically layered television-set panels flank the logo.
for(const side of [-1,1]){
 const x=side*7.2;
 panel(scene,5.2,7.4,.20,1.25,tangerine,x,3.9,wallZ+.21);
 panel(scene,4.65,6.85,.20,1.05,orange,x,3.9,wallZ+.42);
 panel(scene,3.85,5.95,.10,.90,deepBlue,x,3.9,wallZ+.64);
 panel(scene,2.32,2.05,.08,.52,cream,x,4.72,wallZ+.76);
 panel(scene,1.35,1.08,.12,.34,orange,x,4.72,wallZ+.87);
 for(let i=0;i<11;i++)bulb(x-side*2.03,1.23+i*.50,wallZ+.91,.071);
 for(let i=0;i<6;i++)bulb(x-side*1.65+side*i*.50,7.06,wallZ+.91,.071);
}
// Back wall decorative bands and low illuminated studio riser behind lineup.
for(const [x,c] of [[-2.1,orange],[-1.70,cream],[1.70,cream],[2.1,orange]])
 box(scene,.25,3.7,.16,c,x,2.0,wallZ+.24,.06);
panel(scene,6.4,.73,.43,.30,orange,0,.42,wallZ+.32);
panel(scene,6.0,.49,.10,.21,cream,0,.5,wallZ+.80);
panel(scene,5.78,.30,.12,.14,shadeBlue,0,.22,wallZ+.92);
for(let i=0;i<15;i++)bulb(-2.70+i*.385,.49,wallZ+1.00,.068);
// Central two-tone marquee logo on sculpted plates, with constant warm bulbs.
panel(scene,6.08,2.7,.16,.64,deepBlue,0,4.86,wallZ+.22);
panel(scene,5.95,2.57,.18,.60,tangerine,0,4.91,wallZ+.39);
panel(scene,5.36,2.01,.12,.47,blue,0,4.93,wallZ+.60);
bracketLights(0,4.91,5.95,2.57,wallZ+.70);
panel(scene,6.25,1.05,.18,.44,coral,0,4.30,wallZ+.79);
panel(scene,6.02,.86,.12,.35,orange,0,4.30,wallZ+.98);
for(let i=0;i<13;i++)bulb(-2.66+i*.443,3.88,wallZ+1.17,.071);
const signCanvas=document.createElement('canvas');signCanvas.width=1280;signCanvas.height=640;
const ctx=signCanvas.getContext('2d');ctx.textAlign='center';ctx.lineJoin='round';ctx.textBaseline='middle';
ctx.font='italic 1000 214px system-ui,sans-serif';ctx.fillStyle='#ffe9bb';ctx.strokeStyle='#163979';ctx.lineWidth=13;
ctx.shadowColor='#092458';ctx.shadowBlur=6;ctx.shadowOffsetY=7;ctx.strokeText('MIMIC',640,199,1150);ctx.fillText('MIMIC',640,199,1150);
ctx.font='italic 1000 150px system-ui,sans-serif';ctx.strokeStyle='#ab3517';ctx.shadowColor='#8a2c16';ctx.lineWidth=11;ctx.strokeText('SHOWDOWN',640,478,1220);ctx.fillText('SHOWDOWN',640,478,1220);ctx.shadowBlur=0;
const signTexture=new T.CanvasTexture(signCanvas);signTexture.colorSpace=T.SRGBColorSpace;
mesh(new T.PlaneGeometry(5.75,2.45),new T.MeshBasicMaterial({map:signTexture,transparent:true,depthWrite:false}),scene,0,4.83,wallZ+1.15);
// Batched marquee bulbs are bright without dozens of mobile-expensive point lights.
const bulbMat=material('#fff5cb',{emissive:'#ffb84b',emissiveIntensity:1.8,roughness:.28});
const bulbsInst=new T.InstancedMesh(sphereGeo,bulbMat,studioBulbs.length);const bulbMatrix=new T.Matrix4(),bulbScale=new T.Vector3(),bulbPos=new T.Vector3(),bulbQuat=new T.Quaternion();
studioBulbs.forEach((b,i)=>{bulbScale.set(b.r,b.r,b.r*.7);bulbPos.set(b.x,b.y,b.z);bulbMatrix.compose(bulbPos,bulbQuat,bulbScale);bulbsInst.setMatrixAt(i,bulbMatrix);});
bulbsInst.instanceMatrix.needsUpdate=true;scene.add(bulbsInst);

// Flat warm studio lighting. No score-dependent lighting changes.
const ambient=new T.HemisphereLight('#fff4db','#5677b4',2.0);scene.add(ambient);
const key=new T.DirectionalLight('#fff0d0',2.0);key.position.set(-2,7,7);scene.add(key);
const fill=new T.DirectionalLight('#c8e3ff',.85);fill.position.set(6,4,0);scene.add(fill);
function speaker(x,z){const g=group(scene,x,0,z);box(g,1.56,2.95,1.12,navy,0,1.475,0,.17);
 box(g,1.40,2.80,.16,material('#242d3c'),0,1.47,.55,.08);
 for(const [y,r] of [[2.14,.48],[.98,.59]]){mesh(new T.TorusGeometry(r,.062,10,36),mat.gold,g,0,y,.66);
 const cone=mesh(new T.CylinderGeometry(r-.055,r-.12,.09,32),mat.cone,g,0,y,.65);cone.rotation.x=Math.PI/2;
 sphere(g,0,y,.715,r*.41,r*.41,.12,mat.coneCenter);}
 box(g,.39,.10,.05,mat.gold,0,.33,.66,.03);return g;
}
speaker(-5.0,-2.8).rotation.y=.10;speaker(5.0,-2.8).rotation.y=-.10;
// Retro CRT and mushroom lamp on low orange pedestal, left of the speakers.
const tv=group(scene,-6.8,0,-1.9);tv.rotation.y=.07;
box(tv,2.27,.64,1.36,orange,0,.32,0,.13);
box(tv,1.63,1.31,.80,coral,-.24,1.38,-.15,.18);
box(tv,1.46,1.13,.16,pale,-.24,1.38,.28,.055);
box(tv,1.21,.91,.14,navy,-.30,1.42,.40,.043);
box(tv,1.12,.82,.16,screen,-.30,1.42,.50,.052);
sphere(tv,.40,1.39,.51,.08,.08,.045,mat.gold);sphere(tv,.40,1.13,.51,.06,.06,.04,mat.gold);
for(const side of [-1,1])lineBetween(tv,new T.Vector3(-.25,2.02,-.13),new T.Vector3(-.25+side*.51,2.55,-.10),.025,mat.gold);
sphere(tv,-.76,2.55,-.1,.055,.055,.055,mat.gold);sphere(tv,.26,2.55,-.1,.055,.055,.055,mat.gold);
const lamp=group(scene,-7.92,0,-2.80);
cylinder(lamp,.24,.30,.12,mat.gold,0,.72,0);cylinder(lamp,.06,.06,.46,mat.gold,0,.99,0);
mesh(new T.SphereGeometry(.47,24,12,0,Math.PI*2,0,Math.PI*.5),yellow,lamp,0,1.28,0);
sphere(lamp,0,1.26,0,.40,.055,.40,bulbMat);
// Atomic starburst ornament and broad-leaf houseplant, right side.
const plinth=group(scene,6.8,0,-1.9);
box(plinth,2.3,.58,1.45,shadeBlue,0,.29,0,.14);box(plinth,1.0,.42,1.22,tangerine,.67,.76,-.02,.11);
const star=group(scene,6.0,1.66,-2.4);cylinder(star,.055,.055,1.4,mat.gold,0,-.65,0);
sphere(star,0,0,0,.12,.12,.08,mat.gold);
for(let i=0;i<8;i++){const a=i*Math.PI/4;const endpoint=new T.Vector3(Math.cos(a)*.54,Math.sin(a)*.54,0);
 lineBetween(star,new T.Vector3(0,0,0),endpoint,.025,mat.gold);sphere(star,endpoint.x,endpoint.y,0,.079,.079,.07,bulbMat);}
const plant=group(scene,7.4,0,-2.0);cylinder(plant,.37,.27,.54,cream,0,1.26,0);
cylinder(plant,.34,.34,.035,mat.woodTrim,0,1.55,0);
for(let i=0;i<7;i++){const a=i*2.39996,start=new T.Vector3(0,1.55,0),end=new T.Vector3(Math.cos(a)*.58,2.2+(i%3)*.25,Math.sin(a)*.38);
 lineBetween(plant,start,end,.025,mat.fern);const leaf=sphere(plant,end.x,end.y,end.z,.21,.055,.47,i%2?mat.leaf:mat.fern);leaf.rotation.set(.6*Math.cos(a),a,.5*Math.sin(a));}
const silver=material('#c4cdd3',{metalness:.77,roughness:.24});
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
key.intensity=2.0;ambient.intensity=2.0;spotlight.intensity=0;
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
