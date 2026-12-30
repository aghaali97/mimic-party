// Room-only, peer-to-peer voice. Recording continues on the original mic track;
// the separate cloned sender and incoming gain are gated by round deadlines.
import {chatOpen} from "./rules.mjs";
export class RoomChat {
  constructor({ac,stream,request,now,me,notify}) {
    this.ac=ac;this.request=request;this.now=now;this.me=me;this.notify=notify;
    this.track=stream.getAudioTracks()[0].clone();this.track.enabled=false;
    this.generation=Array.from(crypto.getRandomValues(new Uint8Array(8)),x=>x.toString(16).padStart(2,"0")).join("");
    this.peers=new Map();this.active=true;this.manual=true;this.open=false;
    this.loop();
  }
  update(view) {
    this.view=view;
    const open=this.active&&this.manual&&chatOpen(view,this.now())&&this.ac.state==="running";
    this.track.enabled=open;
    for(const p of this.peers.values()) if(p.gain) p.gain.gain.value=open?1:0;
    this.open=open;
  }
  toggle(){
    if(this.failed&&this.manual){
      for(const id of this.peers.keys())this.remove(id);
      this.generation=Array.from(crypto.getRandomValues(new Uint8Array(8)),x=>x.toString(16).padStart(2,"0")).join("");
    }else this.manual=!this.manual;
    this.update(this.view);
  }
  get failed(){return [...this.peers.values()].some(p=>p.failed);}
  speaking(id){const p=this.peers.get(id);if(!this.open||!p?.meter)return false;const a=new Float32Array(p.meter.fftSize);p.meter.getFloatTimeDomainData(a);return Math.sqrt(a.reduce((s,x)=>s+x*x,0)/a.length)>.018;}
  get connected(){return [...this.peers.values()].filter(p=>p.pc.connectionState==="connected").length;}
  remove(id){
    const p=this.peers.get(id);if(!p)return;
    p.pc.close();p.source?.disconnect();p.gain?.disconnect();this.peers.delete(id);
  }
  async close(){
    this.active=false;this.track.enabled=false;this.track.stop();
    for(const id of this.peers.keys())this.remove(id);
    try{await this.request("chat",{generation:this.generation,off:true});}catch{}
  }
  make(info){
    const pc=new RTCPeerConnection({iceServers:[{urls:"stun:stun.cloudflare.com:3478"}]});
    const p={pc,generation:info.generation,sent:false,remote:false,busy:false};
    this.peers.set(info.id,p);
    pc.addTrack(this.track,new MediaStream([this.track]));
    pc.ontrack=e=>{
      if(!this.active||this.peers.get(info.id)!==p)return;
      p.source?.disconnect();p.gain?.disconnect();
      p.source=this.ac.createMediaStreamSource(new MediaStream([e.track]));
      p.gain=this.ac.createGain();p.gain.gain.value=this.open?1:0;
      p.meter=this.ac.createAnalyser();p.meter.fftSize=256;p.source.connect(p.meter);p.source.connect(p.gain).connect(this.ac.destination);
    };
    pc.onconnectionstatechange=()=>{this.notify?.();if(pc.connectionState==="failed")p.failed=true;};
    return p;
  }
  async send(info,p,type){
    p.busy=true;
    try{
      const description=type==="offer"?await p.pc.createOffer():await p.pc.createAnswer();
      await p.pc.setLocalDescription(description);
      await new Promise(resolve=>{
        if(p.pc.iceGatheringState==="complete")return resolve();
        const done=()=>{p.pc.removeEventListener("icegatheringstatechange",check);clearTimeout(timer);resolve();};
        const check=()=>{if(p.pc.iceGatheringState==="complete")done();};
        const timer=setTimeout(done,3500);p.pc.addEventListener("icegatheringstatechange",check);
      });
      if(!this.active||this.peers.get(info.id)!==p)return;
      p.out={to:info.id,generation:info.generation,type,sdp:p.pc.localDescription.sdp};
      await this.request("chat",{generation:this.generation,description:p.out});
      p.sent=true;
    }catch{p.retryAt=Date.now()+1800;}
    finally{p.busy=false;}
  }
  async loop(){
    while(this.active){
      try{
        const {peers}=await this.request("chat",{generation:this.generation});
        if(!this.active)return;
        for(const id of this.peers.keys())if(!peers.some(x=>x.id===id))this.remove(id);
        for(const info of peers){
          let p=this.peers.get(info.id);
          if(p&&p.generation!==info.generation){this.remove(info.id);p=null;}
          if(!p)p=this.make(info);
          if(p.busy||p.failed||Date.now()<(p.retryAt||0))continue;
          if(info.description&&!p.remote){
            const d=info.description;
            if(d.type==="offer" && this.me>info.id || d.type==="answer" && this.me<info.id){
              try{await p.pc.setRemoteDescription({type:d.type,sdp:d.sdp});p.remote=true;}catch{p.failed=true;}
            }
          }
          if(p.out&&!p.sent){
            p.busy=true;
            this.request("chat",{generation:this.generation,description:p.out}).then(()=>p.sent=true).catch(()=>p.retryAt=Date.now()+1800).finally(()=>p.busy=false);
          }else if(!p.sent&&!p.out&&(this.me<info.id||p.remote))this.send(info,p,this.me<info.id?"offer":"answer");
        }
        this.notify?.();
      }catch{}
      await new Promise(r=>setTimeout(r,850));
    }
  }
}
