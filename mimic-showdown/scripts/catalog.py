from pathlib import Path
import subprocess, hashlib, json, array, math, sys
clips=[]
seen=set()
for path in sorted(Path("voices").glob("*/manifest.json")):
    manifest=json.loads(path.read_text())
    for c in manifest["clips"]:
        file=path.parent/c["file"]
        raw=file.read_bytes()
        assert c["enabled"] and len(raw)==c["bytes"] and hashlib.sha256(raw).hexdigest()==c["sha256"]
        pcm=array.array('h',subprocess.check_output(['ffmpeg','-loglevel','error','-xerror','-i',str(file),'-ac','1','-ar','16000','-f','s16le','-']))
        if sys.byteorder!='little': pcm.byteswap()
        assert hashlib.sha256(pcm).digest() not in seen
        seen.add(hashlib.sha256(pcm).digest())
        ms=max(2800,math.ceil(len(pcm)/1600)*100+200)
        pcm.extend([0]*(ms*16-len(pcm)))
        rms=[round(math.sqrt(sum(x*x for x in pcm[i:i+320])/320)/32768,6) for i in range(0,len(pcm),320)]
        assert max(rms)>.012
        clips.append(dict(id=c["id"],folder=file.parent.name,pack=manifest["pack"],category=c["category"],title=c.get("title") or file.stem.split('-'+next(x for x in file.stem.split('-') if x.isdigit())+'-')[1].replace('-',' ').title(),language=c["language"],line=c.get("romanization") or c["transcript"],voice=c["voice"].split(' - ')[0].split(' – ')[0],sha=c["sha256"],ms=ms,rms=rms))
assert len(clips)==len(set(c["id"] for c in clips))==len(list(Path("voices").glob("*/*.mp3")))
assert len(clips)>=40
Path('game/catalog.mjs').write_text('export const clips = '+json.dumps(clips,ensure_ascii=False,separators=(',',':'))+';\n')
subprocess.run(["node", "scripts/pitch-catalog.mjs"], check=True)
