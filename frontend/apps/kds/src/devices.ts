let audio:AudioContext|undefined,lock:WakeLockSentinel|undefined,video:HTMLVideoElement|undefined
let running=false
async function wake(){
 if(!running||document.hidden||lock&&!lock.released)return
 try{lock=await navigator.wakeLock.request('screen');if(!running)await lock.release()}
 catch{
 // A muted live video is a best-effort fallback for older tablets.
 if(video||!running||!HTMLCanvasElement.prototype.captureStream)return
 const canvas=document.createElement('canvas')
 canvas.width=canvas.height=1
 video=document.createElement('video')
 video.muted=video.playsInline=video.loop=true
 video.width=video.height=1
 video.style.position='fixed'
 video.srcObject=canvas.captureStream(1)
 document.body.append(video)
 canvas.getContext('2d')?.fillRect(0,0,1,1)
 await video.play().catch(()=>{})
 }
}
export function unlock(){
 running=true
 if(window.AudioContext){
 audio??=new AudioContext()
 void audio.resume()
 const source=audio.createBufferSource()
 source.buffer=audio.createBuffer(1,Math.ceil(audio.sampleRate*.05),audio.sampleRate)
 source.connect(audio.destination)
 source.start()
 }
 void wake()
 document.addEventListener('visibilitychange',wake)
 void document.documentElement.requestFullscreen?.().catch(()=>{})
}
export function release(){
 running=false
 document.removeEventListener('visibilitychange',wake)
 void lock?.release();lock=undefined
 if(video?.srcObject instanceof MediaStream)video.srcObject.getTracks().forEach(track=>track.stop())
 video?.remove();video=undefined
}
export function ring(low=false){
 if(!audio)return
 const ctx=audio
 for(const [i,f] of (low?[440]:[880,660]).entries()){
 const osc=ctx.createOscillator(),gain=ctx.createGain(),at=ctx.currentTime+i*.26,end=at+(low?.3:.18)
 osc.frequency.value=f
 gain.gain.setValueAtTime(0,at).linearRampToValueAtTime(.8,at+.02).setValueAtTime(.8,end-.02).linearRampToValueAtTime(0,end)
 osc.connect(gain).connect(ctx.destination)
 osc.start(at);osc.stop(end)
 }
}