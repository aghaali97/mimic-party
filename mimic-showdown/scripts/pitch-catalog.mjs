// Recompute reference pitch contours with exactly the same code as the scorer.
import {clips} from "../game/catalog.mjs";
import {pitchCurve} from "../game/pitch.mjs";
import {execFileSync} from "node:child_process";
import {writeFileSync} from "node:fs";
for(const c of clips){
 const raw=execFileSync("ffmpeg",["-loglevel","error","-xerror","-i","voices/"+c.folder+"/"+c.id+".mp3","-ac","1","-ar","16000","-f","s16le","-"]);
 const p=new Int16Array(c.ms*16);new Uint8Array(p.buffer).set(raw);
 c.pitch=pitchCurve(p);
}
writeFileSync("game/catalog.mjs","export const clips = "+JSON.stringify(clips)+";\n");
