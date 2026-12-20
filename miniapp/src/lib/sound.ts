let ctx: AudioContext | null = null;
let enabled = true;

function getCtx(): AudioContext | null {
  if (!enabled) return null;
  try {
    if (!ctx) ctx = new (window.AudioContext || (window as any).webkitAudioContext)();
    if (ctx.state === 'suspended') ctx.resume().catch(()=>{});
    return ctx;
  } catch { return null; }
}

function beep(freq: number, dur=0.08, type: OscillatorType='sine', vol=0.06, when=0, slideTo?: number) {
  const c = getCtx(); if (!c) return;
  const o = c.createOscillator();
  const g = c.createGain();
  o.type = type;
  o.frequency.setValueAtTime(freq, c.currentTime + when);
  if (slideTo) o.frequency.exponentialRampToValueAtTime(Math.max(40, slideTo), c.currentTime + when + dur);
  g.gain.setValueAtTime(0.0001, c.currentTime + when);
  g.gain.exponentialRampToValueAtTime(vol, c.currentTime + when + 0.01);
  g.gain.exponentialRampToValueAtTime(0.0001, c.currentTime + when + dur);
  o.connect(g); g.connect(c.destination);
  o.start(c.currentTime + when);
  o.stop(c.currentTime + when + dur + 0.02);
}

function noise(dur=0.08, vol=0.04, when=0) {
  const c = getCtx(); if (!c) return;
  const bufferSize = Math.floor(c.sampleRate * dur);
  const buffer = c.createBuffer(1, bufferSize, c.sampleRate);
  const data = buffer.getChannelData(0);
  for (let i=0;i<bufferSize;i++) data[i] = (Math.random()*2-1) * (1 - i/bufferSize);
  const src = c.createBufferSource(); src.buffer = buffer;
  const g = c.createGain(); g.gain.value = vol;
  src.connect(g); g.connect(c.destination);
  src.start(c.currentTime + when);
}

export const Sfx = {
  setEnabled(v:boolean){ enabled = v; if(!v && ctx && ctx.state==='running') ctx.suspend().catch(()=>{}); if(v && ctx && ctx.state==='suspended') ctx.resume().catch(()=>{}); },
  isEnabled(){ return enabled; },
  click(){ beep(700,0.04,'square',0.03); },
  spin(){ beep(220,0.08,'sawtooth',0.03); beep(330,0.08,'sawtooth',0.025,0.05); beep(440,0.1,'sawtooth',0.02,0.1); },
  tick(){ beep(900,0.03,'square',0.02); },
  throw(){ beep(300,0.12,'triangle',0.05,0,900); noise(0.05,0.02,0); },
  hit(){ noise(0.06,0.06,0); beep(180,0.08,'triangle',0.04); },
  bounce(){ beep(520,0.04,'sine',0.03); },
  goal(){ beep(523,0.12,'sine',0.06,0); beep(659,0.12,'sine',0.06,0.1); beep(784,0.2,'sine',0.07,0.2); },
  win(){ beep(523,0.12,'sine',0.06,0); beep(659,0.12,'sine',0.06,0.1); beep(784,0.18,'sine',0.07,0.2); beep(1046,0.25,'sine',0.06,0.32); },
  lose(){ beep(220,0.18,'sawtooth',0.04,0,90); beep(140,0.2,'sawtooth',0.03,0.12,70); },
  reveal(){ beep(880,0.05,'sine',0.03); },
  boom(){ noise(0.25,0.12,0); beep(90,0.25,'sawtooth',0.06,0,40); },
};
