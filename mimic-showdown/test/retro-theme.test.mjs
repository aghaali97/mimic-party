import test from "node:test";
import assert from "node:assert/strict";
import {readFileSync} from "node:fs";
const read=name=>readFileSync(new URL("../game/"+name,import.meta.url),"utf8");
test("both retro compatibility backgrounds feature the same marquee and props",()=>{
  for(const name of ["lounge-bg.svg","lounge-mobile.svg"]){
    const svg=read(name);
    assert.match(svg,/MIMIC<\/text>/);
    assert.match(svg,/SHOWDOWN<\/text>/);
    assert.match(svg,/id="tv"/);assert.match(svg,/id="speaker"/);assert.match(svg,/id="plant"/);
    assert.match(svg,/id="bulb"/);
    assert.doesNotMatch(svg,/GOOD VIBES ONLY/);
  }
});
test("3D stage has a retro marquee and no changes to the character/wheel paths",()=>{
  const stage=read("lounge3d.mjs");
  assert.match(stage,/Retro TV Studio/);
  assert.match(stage,/InstancedMesh\(sphereGeo,bulbMat/);
  assert.match(stage,/floorTex/);
  assert.match(stage,/const mic=group\(scene,0,0,1.25\)/);
  assert.match(stage,/function avatar\(x,color\)/);
  assert.match(stage,/const wheelRoot=group\(scene,0,0,1.65\)/);
});

test("real Three.js scene constructs and draws frames without requiring a physical GPU",async()=>{
  // Retain real Three.js geometry, textures, matrix transforms and scene graph;
  // replace only the GPU renderer with a no-op that checks its draw inputs.
  let source=read("lounge3d.mjs"), renders=0;
  const originalDocument=globalThis.document,originalDpr=globalThis.devicePixelRatio;
  const three=new URL("../game/vendor/three.module.min.js",import.meta.url).href;
  const rounded=new URL("../game/vendor/RoundedBoxGeometry.js",import.meta.url).href;
  const wheel=new URL("../game/wheel.mjs",import.meta.url).href;
  source=source.replace("import * as T from './vendor/three.module.min.js';",`import * as real from '${three}';
    const T={...real,WebGLRenderer:class {
      constructor(){this.domElement={addEventListener(){},remove(){}};this.capabilities={getMaxAnisotropy:()=>4};}
      setPixelRatio(){} setSize(){} dispose(){}
      render(scene,camera) { scene.updateMatrixWorld(true);camera.updateMatrixWorld(true);
        if(!scene.children.some(x=>x.isInstancedMesh))throw Error("Missing marquee bulbs");
        scene.traverse(o=>{if(!o.matrixWorld.elements.every(Number.isFinite))throw Error("Invalid scene transform");});
        globalThis.__retroFrameCount++;
      }
    }};`)
    .replace("'./vendor/RoundedBoxGeometry.js'","'"+rounded+"'").replace("'./wheel.mjs'","'"+wheel+"'");
  const noop=()=>{};
  const context=new Proxy({}, {get:(target,key)=>key==="createRadialGradient"?()=>({addColorStop:noop}):noop,set:()=>true});
  globalThis.document={createElement:()=>({width:0,height:0,getContext:()=>context})};
  globalThis.devicePixelRatio=1;globalThis.__retroFrameCount=0;
  try{
    const {create3D}=await import("data:text/javascript;base64,"+Buffer.from(source).toString("base64"));
    const {buildFrame}=await import("../game/lounge.mjs");
    const stage={clientWidth:1200,clientHeight:620,append:noop};
    const studio=create3D(stage,noop);
    const players=[0,1,2,3,4].map(i=>({id:"p"+i,name:"Player "+i,scores:[]}));
    const state={players,phase:"lobby",at:100,end:null,round:0,order:[],received:[],fx:{},me:"p0"};
    studio.draw(buildFrame(state,120,1));stage.clientWidth=390;stage.clientHeight=640;
    studio.draw(buildFrame(state,140,2));
    studio.draw(buildFrame({...state,phase:"wheel",round:1,end:10100,spins:{p0:2}},4200,3));
    renders=globalThis.__retroFrameCount;studio.dispose();
    assert.equal(renders,3);
  }finally{
    if(originalDocument===undefined)delete globalThis.document;else globalThis.document=originalDocument;
    if(originalDpr===undefined)delete globalThis.devicePixelRatio;else globalThis.devicePixelRatio=originalDpr;
    delete globalThis.__retroFrameCount;
  }
});
