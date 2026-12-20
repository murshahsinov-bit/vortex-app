import React, { useEffect, useRef, useState } from 'react';
import { api, getTg } from './api';
import { Sfx } from './lib/sound';
import en from './i18n/en.json';
import ru from './i18n/ru.json';

type User = { id:number; telegramId:string; username?:string; firstName?:string; balanceKopecks:number; refCode:string; isAdmin:boolean; languageCode?:string; fullName?:string; birthDate?:string; countryCode?:string; phoneNumber?:string|null; phoneLinked?:boolean; isVerified?:boolean; termsAccepted?:boolean; excludedUntil?:string|null };
type Tab = 'games'|'wallet'|'bonuses'|'profile'|'admin'|'legal';

const I18N: Record<string, Record<string,string>> = { en: en as any, ru: ru as any };
const tg = () => getTg();
const fmt = (kopecks:number) => `${(kopecks/100).toLocaleString('ru-RU', { minimumFractionDigits: 2, maximumFractionDigits: 2 })} \u20BD`;
const langDesc = (t:(k:string)=>string, key:string) => t(key + '_desc') || key;

function haptic(kind: 'light'|'medium'|'heavy'|'rigid'|'soft'|'selection'|'success'|'warning'|'error') {
  try {
    if (kind === 'selection' || kind === 'light') Sfx.click();
    else if (kind === 'medium' || kind === 'heavy') Sfx.spin();
    else if (kind === 'success') Sfx.win();
    else if (kind === 'error') Sfx.lose();
    else if (kind === 'warning') Sfx.hit();
  } catch {}
  try {
    const hf = tg()?.HapticFeedback;
    if (!hf) return;
    if (kind === 'selection') return hf.selectionChanged?.();
    if (kind === 'success' || kind === 'warning' || kind === 'error') return hf.notificationOccurred?.(kind);
    return hf.impactOccurred?.(kind);
  } catch {}
}

function useInterval(cb: () => void, ms: number | null) {
  const ref = useRef(cb);
  useEffect(()=>{ ref.current = cb; }, [cb]);
  useEffect(()=>{
    if (ms === null) return;
    const t = setInterval(()=>ref.current(), ms);
    return ()=>clearInterval(t);
  }, [ms]);
}

export function App() {
  const [tab, setTab] = useState<Tab>('games');
  const [user, setUser] = useState<User | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [notice, setNotice] = useState<string | null>(null);
  const [activeGame, setActiveGame] = useState<string | null>(null);
  const [lang, setLang] = useState<'en'|'ru'>(() => (localStorage.getItem('lang') as any) || 'ru');
  const [soundOn, setSoundOn] = useState<boolean>(() => localStorage.getItem('sound') !== 'off');
  const t = (k:string) => (I18N[lang] && I18N[lang][k]) || (I18N.en as any)[k] || k;
  const setLanguage = async (l:'en'|'ru') => { haptic('selection'); setLang(l); localStorage.setItem('lang', l); try { await api('/api/user/language', {method:'POST', body: JSON.stringify({languageCode:l})}); } catch {} };

  useEffect(()=>{ Sfx.setEnabled(soundOn); }, []);
  const refreshMe = async () => {
    try { const r = await api<{ok:true; user:User}>('/api/me'); setUser(r.user); } catch {}
  };

  useEffect(() => {
    const w = tg();
    try { w?.ready?.(); w?.expand?.(); w?.setHeaderColor?.('#08090F'); w?.setBackgroundColor?.('#08090F'); } catch {}
    const params = new URLSearchParams(window.location.search);
    const tabParam = params.get('tab') as Tab | null;
    if (tabParam && ['games','wallet','bonuses','profile','admin','legal'].includes(tabParam)) setTab(tabParam);
    (async () => {
      setLoading(true); setError(null);
      try {
        const initData = w?.initData || '';
        if (!initData) {
          setError(lang === 'ru' ? 'Откройте Mini App внутри Telegram.' : 'Open this Mini App inside Telegram.');
        } else {
          const r = await api<{ok:true; user:User}>('/api/auth/telegram', { method:'POST', body: JSON.stringify({ initData }) });
          setUser(r.user);
          const ul = (r.user as any).languageCode;
          if (ul === 'ru' || ul === 'en') { setLang(ul); localStorage.setItem('lang', ul); }
        }
        try { await api<any>('/api/rates'); } catch {}
      } catch (e:any) { setError(e.message || 'Auth failed'); }
      finally { setLoading(false); }
    })();
  }, []);

  const onBalance = (balanceKopecks:number) => setUser(u => u ? { ...u, balanceKopecks } : u);
  const switchTab = (k:Tab) => { haptic('selection'); setTab(k); setActiveGame(null); setNotice(null); setError(null); };

  return (
    <div className="app">
      <div className="header">
        <div className="brand">
          <div className="logo">V</div>
          <div>
            <h1>Vortex</h1>
            <div className="sub">{t('play_fair')}</div>
          </div>
        </div>
        <div className="header-right">
          <button className="lang-toggle" onClick={()=>{ const v=!soundOn; setSoundOn(v); localStorage.setItem('sound', v?'on':'off'); Sfx.setEnabled(v); Sfx.click(); }} title="Sound">{soundOn ? '🔊' : '🔇'}</button>
          <button className="lang-toggle" onClick={()=>setLanguage(lang === 'ru' ? 'en' : 'ru')}>{lang.toUpperCase()}</button>
          <div className="balance-pill">
            <div className="label">{t('balance')}</div>
            <div className="val">{user ? fmt(user.balanceKopecks) : '—'}</div>
          </div>
        </div>
      </div>

      {error && <div className="error">{error}</div>}
      {notice && <div className="success">{notice}</div>}
      {loading && <div className="card"><span className="muted">{t('loading')}</span></div>}

      {!loading && user && !user.isVerified && (
        <div className="card center" style={{padding:'28px 20px'}}>
          <div style={{fontSize:44, marginBottom:10}}>??</div>
          <h2 style={{marginBottom:8}}>{lang==='ru' ? 'Завершите регистрацию в боте' : 'Complete registration in the bot'}</h2>
          <p className="muted" style={{marginBottom:16}}>
            {lang==='ru'
              ? 'Регистрация, правила и подтверждение номера проходят в Telegram-боте. Откройте бота, завершите шаги и вернитесь сюда.'
              : 'Registration, rules acceptance and phone verification are completed in the Telegram bot. Open the bot, finish the steps, then return here.'}
          </p>
          <button className="btn" onClick={()=>{ try { tg()?.close?.(); } catch {} }}>{lang==='ru' ? 'Вернуться в бот' : 'Return to bot'}</button>
          <div className="muted small" style={{marginTop:12}}>{lang==='ru' ? 'После подтверждения нажмите «Обновить».' : 'After verification tap Refresh.'}</div>
          <button className="btn secondary" style={{marginTop:10}} onClick={refreshMe}>{t('refresh')}</button>
        </div>
      )}

      {!loading && (!user || user.isVerified) && (
        <>
          <div className="content-wrap">
            {tab==='games' && <GamesTab onBalance={onBalance} activeGame={activeGame} setActiveGame={setActiveGame} t={t} lang={lang} />}
            {tab==='wallet' && <WalletTab user={user} onBalance={onBalance} refreshMe={refreshMe} t={t} />}
            {tab==='bonuses' && <BonusesTab t={t} />}
            {tab==='profile' && <ProfileTab user={user} refreshMe={refreshMe} t={t} lang={lang} />}
            {tab==='legal' && <LegalTab t={t} />}
            {tab==='admin' && user?.isAdmin && <AdminTab t={t} />}
          </div>

          <nav className="bottom-nav">
            {([
              ['games', '🎮', t('games')],
              ['wallet', '💳', t('wallet')],
              ['bonuses', '🎁', t('bonuses')],
              ['profile', '👤', t('profile')],
              ['legal', '📜', t('legal')],
              ...(user?.isAdmin ? [['admin', '🛠', t('admin')]] as [Tab,string,string][] : []),
            ] as [Tab,string,string][]).map(([k,icon,label]) => (
              <button key={k} className={`nav-item ${tab===k?'active':''}`} onClick={()=>switchTab(k)}>
                <span className="nav-icon">{icon}</span>
                <span className="nav-label">{label}</span>
              </button>
            ))}
          </nav>
        </>
      )}

      <div className="footer-note">{t('footer')}</div>
    </div>
  );
}

function GamesTab({ onBalance, activeGame, setActiveGame, t, lang }: { onBalance:(n:number)=>void; activeGame:string|null; setActiveGame:(g:string|null)=>void; t:(k:string)=>string; lang:'en'|'ru' }) {
  const [feed, setFeed] = useState<any[]>([]);
  useEffect(()=>{ (async()=>{ try{ const r=await api<any>('/api/feed/recent'); setFeed(r.items||[]);} catch{} })(); }, [activeGame]);
  const games = [
    { id:'crash', icon:'🚀', name:'Crash', desc: langDesc(t,'crash'), badge:'x1000' },
    { id:'slots', icon:'🎰', name:'Slots', desc: langDesc(t,'slots'), badge:'x50' },
    { id:'dice', icon:'🎲', name:'Dice', desc: langDesc(t,'dice'), badge:'x6' },
    { id:'roulette', icon:'🎡', name:'Roulette', desc: langDesc(t,'roulette'), badge:'x14' },
    { id:'mines', icon:'💣', name:'Mines', desc: langDesc(t,'mines'), badge:'24 mines' },
    { id:'plinko', icon:'🟣', name:'Plinko', desc: langDesc(t,'plinko'), badge:'x1000' },
    { id:'blackjack', icon:'🃏', name:'Blackjack', desc: langDesc(t,'blackjack'), badge:'x2' },
    { id:'coinflip', icon:'🪙', name:'Coin Flip', desc: langDesc(t,'coinflip'), badge:'50/50' },
    { id:'rps', icon:'?', name:'RPS', desc: langDesc(t,'rps'), badge:'x2' },
    { id:'sectors', icon:'🎯', name:'Sectors', desc: langDesc(t,'sectors'), badge:'x3' },
    { id:'emoji', icon:'🎳', name:'Emoji', desc: langDesc(t,'emoji'), badge:'TG Dice' },
  ];
  const cover = (id:string) => import.meta.env.BASE_URL + `assets/games/${id}.svg`;
  if (activeGame) {
    const g = games.find(x=>x.id===activeGame);
    return (
      <div>
        <button className="btn secondary" onClick={()=>setActiveGame(null)} style={{marginBottom:12}}>← {t('games')}</button>
        <div className="game-hero">
          <img className="cover" src={cover(g?.id || 'hero-bg')} alt="" />
          <div className="cover-overlay" />
          <div className="gh-body">
            <div className="muted small">{g?.icon} {g?.name}</div>
            <h2>{g?.name}</h2>
          </div>
        </div>
        {activeGame==='crash' && <CrashGame onBalance={onBalance} t={t} />}
        {activeGame==='slots' && <SlotsGame onBalance={onBalance} t={t} />}
        {activeGame==='dice' && <DiceGame onBalance={onBalance} t={t} />}
        {activeGame==='roulette' && <RouletteGame onBalance={onBalance} t={t} />}
        {activeGame==='mines' && <MinesGame onBalance={onBalance} t={t} />}
        {activeGame==='plinko' && <PlinkoGame onBalance={onBalance} t={t} />}
        {activeGame==='blackjack' && <BlackjackGame onBalance={onBalance} t={t} />}
        {activeGame==='coinflip' && <CoinFlipGame onBalance={onBalance} t={t} />}
        {activeGame==='rps' && <RpsGame onBalance={onBalance} t={t} />}
        {activeGame==='sectors' && <WheelGame onBalance={onBalance} t={t} />}
        {activeGame==='emoji' && <EmojiGame kind='dice' icon={'🎲'} title='🎲 Dice' onBalance={onBalance} t={t} />}
      </div>
    );
  }
  return (
    <div>
      <div className="hero-banner">
        <img className="hero-bg" src={import.meta.env.BASE_URL + 'assets/games/hero-bg.svg'} alt="" />
        <div className="hero-overlay" />
        <div className="hero-body">
          <h2>Vortex Casino</h2>
          <p>{lang==='ru' ? 'Честные игры на серверном RNG. Выберите игру и начните.' : 'Fair games powered by server-side RNG. Pick a game and start playing.'}</p>
        </div>
      </div>
      <div className="grid games">
        {games.map(g => (
          <div key={g.id} className="game-card" onClick={()=>setActiveGame(g.id)}>
            <img className="cover" src={cover(g.id)} alt="" loading="lazy" />
            <div className="cover-overlay" />
            <div className="badge">{g.badge}</div>
            <div className="gc-body">
              <div className="icon">{g.icon}</div>
              <div className="name">{g.name}</div>
              <div className="desc">{g.desc}</div>
            </div>
          </div>
        ))}
      </div>
      <div className="card" style={{marginTop:14}}>
        <h3>{t('fairness_title')}</h3>
        <p className="muted small">{t('fairness_desc')}</p>
      </div>
      <div className="card">
        <h3>{lang==='ru' ? 'Лента игр' : 'Live feed'}</h3>
        <div className="list">
          {feed.length===0 && <div className="muted">{lang==='ru' ? 'Пока пусто' : 'No recent games yet'}</div>}
          {feed.map((f:any,i:number)=>(
            <div className="list-item" key={i}>
              <span><b>{f.username||'Player'}</b> <span className="muted small">{f.game}</span></span>
              <span className={f.profit_kopecks>=0?'pill good num':'pill bad num'}>{f.profit_kopecks>=0?'+':''}{fmt(f.profit_kopecks)}</span>
            </div>
          ))}
        </div>
      </div>
    </div>
  );
}

function BetInput({ value, onChange, t }: { value:number; onChange:(v:number)=>void; t:(k:string)=>string }) {
  return (
    <div className="field">
      <label>{t('bet')}</label>
      <div className="row">
        <input className="input num" type="number" min="1" step="1" value={value} onChange={e=>onChange(Number(e.target.value))} />
        <button className="btn secondary" onClick={()=>{ haptic('selection'); onChange(Math.max(1, Math.floor(value/2))); }}>1/2</button>
        <button className="btn secondary" onClick={()=>{ haptic('selection'); onChange(Math.max(1, Math.floor(value*2))); }}>2x</button>
      </div>
    </div>
  );
}

function langMsg(t:(k:string)=>string, key:string) {
  const ru = t('games') === (I18N.ru as any).games;
  const m: Record<string,[string,string]> = {
    bet_placed: ['Bet placed.', 'Ставка принята.'],
    no_win: ['No win.', 'Без выигрыша.'],
    you_won: ['Win', 'Выигрыш'],
    you_lost: ['Loss', 'Проигрыш'],
  };
  const v = m[key]; if(!v) return key; return ru ? v[1] : v[0];
}

function CrashGame({ onBalance, t }: { onBalance:(n:number)=>void; t:(k:string)=>string }) {
  const [bet, setBet] = useState(100);
  const [auto, setAuto] = useState<number | ''>('');
  const [state, setState] = useState<any>(null);
  const [busy, setBusy] = useState(false);
  const [msg, setMsg] = useState<string | null>(null);
  const [err, setErr] = useState<string | null>(null);
  const canvasRef = useRef<HTMLCanvasElement|null>(null);
  const pointsRef = useRef<{x:number;y:number}[]>([]);
  const lastPhaseRef = useRef<string>('');

  const load = async () => { try { const r = await api<any>('/api/games/crash/state'); setState(r); } catch {} };
  useEffect(()=>{ load(); }, []);
  useInterval(load, 1000);

  const phase = state?.phase;
  const myBet = state?.myBet;
  const canBet = phase === 'betting' && !myBet;
  const canCashout = phase === 'running' && myBet && myBet.status === 'active';
  const mult = state?.currentMultiplier ?? 1;

  useEffect(() => {
    if (phase !== lastPhaseRef.current) {
      if (phase === 'betting') { pointsRef.current = []; }
      if (phase === 'running' && lastPhaseRef.current !== 'running') { pointsRef.current = [{x:0,y:1}]; }
      lastPhaseRef.current = phase || '';
    }
  }, [phase]);

  useEffect(() => {
    if (phase === 'running') {
      const pts = pointsRef.current;
      const last = pts.length ? pts[pts.length-1].x : 0;
      const nx = last + 0.6;
      pts.push({x:nx, y:mult});
      if (pts.length > 300) pts.shift();
    }
  }, [mult, phase]);

  useEffect(() => {
    const canvas = canvasRef.current;
    if (!canvas) return;
    const ctx = canvas.getContext('2d');
    if (!ctx) return;
    const dpr = window.devicePixelRatio || 1;
    const W = canvas.clientWidth;
    const H = canvas.clientHeight;
    canvas.width = Math.floor(W * dpr);
    canvas.height = Math.floor(H * dpr);
    ctx.setTransform(dpr,0,0,dpr,0,0);
    ctx.clearRect(0,0,W,H);

    ctx.strokeStyle = 'rgba(139,92,246,0.08)';
    ctx.lineWidth = 1;
    for (let i=0;i<5;i++){ const y = H-20 - (i*(H-40)/4); ctx.beginPath(); ctx.moveTo(30,y); ctx.lineTo(W-10,y); ctx.stroke(); }
    for (let i=0;i<6;i++){ const x = 30 + (i*(W-50)/5); ctx.beginPath(); ctx.moveTo(x,10); ctx.lineTo(x,H-20); ctx.stroke(); }

    const pts = pointsRef.current.length ? pointsRef.current : [{x:0,y:1},{x:1,y:mult}];
    const maxY = Math.max(2, ...pts.map(p=>p.y)) * 1.15;
    const minX = pts[0].x;
    const maxX = Math.max(minX+5, pts[pts.length-1].x);
    const mapX = (x:number) => 30 + ((x-minX)/(maxX-minX || 1)) * (W-50);
    const mapY = (y:number) => (H-20) - ((y-1)/(maxY-1 || 1)) * (H-40);

    const grad = ctx.createLinearGradient(0,0,W,0);
    grad.addColorStop(0,'#8B5CF6');
    grad.addColorStop(1, phase==='crashed' ? '#F87171' : '#06B6D4');
    ctx.save();
    ctx.shadowColor = phase==='crashed' ? '#F87171' : '#06B6D4';
    ctx.shadowBlur = 18;
    ctx.strokeStyle = grad;
    ctx.lineWidth = 3;
    ctx.beginPath();
    pts.forEach((p,i)=>{ const x=mapX(p.x), y=mapY(p.y); if(i===0) ctx.moveTo(x,y); else ctx.lineTo(x,y); });
    ctx.stroke();
    ctx.restore();

    const lastPt = pts[pts.length-1];
    const lx = mapX(lastPt.x), ly = mapY(lastPt.y);
    const area = ctx.createLinearGradient(0,ly,0,H-20);
    area.addColorStop(0, phase==='crashed' ? 'rgba(248,113,113,0.25)' : 'rgba(6,182,212,0.25)');
    area.addColorStop(1, 'rgba(6,182,212,0)');
    ctx.fillStyle = area;
    ctx.beginPath();
    pts.forEach((p,i)=>{ const x=mapX(p.x), y=mapY(p.y); if(i===0) ctx.moveTo(x,y); else ctx.lineTo(x,y); });
    ctx.lineTo(lx, H-20); ctx.lineTo(mapX(pts[0].x), H-20); ctx.closePath(); ctx.fill();

    ctx.beginPath();
    ctx.fillStyle = phase==='crashed' ? '#F87171' : '#06B6D4';
    ctx.shadowColor = phase==='crashed' ? '#F87171' : '#06B6D4';
    ctx.shadowBlur = 20;
    ctx.arc(lx, ly, 5, 0, Math.PI*2);
    ctx.fill();
    ctx.shadowBlur = 0;

    ctx.fillStyle = 'rgba(148,163,184,0.7)';
    ctx.font = '10px JetBrains Mono, monospace';
    for (let i=0;i<5;i++){ const v = 1 + (i*(maxY-1)/4); const y = H-20 - (i*(H-40)/4); ctx.fillText(v.toFixed(2)+'x', 2, y+3); }
  }, [state, phase, mult]);

  const placeBet = async () => {
    setBusy(true); setErr(null); setMsg(null); haptic('medium');
    try {
      const r = await api<any>('/api/games/crash/bet', { method:'POST', body: JSON.stringify({ betRub: bet, autoCashoutX: auto===''?null:Number(auto) }) });
      onBalance(r.balanceKopecks); setMsg(langMsg(t,'bet_placed')); haptic('success'); await load();
    } catch(e:any){ setErr(e.message); haptic('error'); } finally { setBusy(false); }
  };
  const cashout = async () => {
    if (!state?.roundId) return;
    setBusy(true); setErr(null); setMsg(null); haptic('medium');
    try {
      const r = await api<any>('/api/games/crash/cashout', { method:'POST', body: JSON.stringify({ roundId: state.roundId }) });
      onBalance(r.balanceKopecks); setMsg(`${t('cash_out')}: ${r.multiplier.toFixed(2)}x (+${fmt(r.payoutKopecks)})`); haptic('success'); await load();
    } catch(e:any){ setErr(e.message); haptic('error'); } finally { setBusy(false); }
  };

  const multClass = phase === 'crashed' ? 'bad' : phase === 'running' ? 'run' : 'good';

  return (
    <div className="card">
      <h2>Crash</h2>
      <div className="crash-box">
        <div className="crash-phase">{phase || '...'}</div>
        <canvas ref={canvasRef} className="crash-canvas" />
        <div className="crash-overlay">
          <div className={`crash-mult ${multClass}`}>{Number(mult).toFixed(2)}x</div>
        </div>
      </div>
      <div className="row" style={{justifyContent:'space-between', marginTop:10}}>
        <span className="muted">Round <b style={{color:'white'}} className="num">#{state?.roundId || '-'}</b></span>
        {phase === 'crashed' && <span className="pill bad num">{Number(state?.crashPoint||0).toFixed(2)}x</span>}
      </div>
      {myBet && <div className="notice" style={{marginTop:10}}>{t('bet')}: <span className="num">{fmt(myBet.bet_kopecks)}</span> {myBet.status !== 'active' ? `(${myBet.status}${myBet.cashed_out_at_x ? ` @ ${Number(myBet.cashed_out_at_x).toFixed(2)}x` : ''})` : ''}</div>}
      {err && <div className="error" style={{marginTop:10}}>{err}</div>}
      {msg && <div className="success" style={{marginTop:10}}>{msg}</div>}
      <div className="split" style={{marginTop:12}}>
        <BetInput value={bet} onChange={setBet} t={t} />
        <div className="field">
          <label>Auto cashout (x)</label>
          <input className="input num" type="number" min="1.01" step="0.1" placeholder="2.00" value={auto} onChange={e=>setAuto(e.target.value===''?'':Number(e.target.value))} />
        </div>
      </div>
      <div className="row">
        <button className="btn block" disabled={!canBet || busy} onClick={placeBet}>{t('place_bet')}</button>
        <button className="btn good block" disabled={!canCashout || busy} onClick={cashout}>{t('cash_out')}</button>
      </div>
      <div style={{marginTop:12}}>
        <div className="muted small">{t('recent_bets')}</div>
        <div className="list">
          {(state?.bets||[]).slice(0,8).map((b:any,i:number)=>(
            <div className="list-item" key={i}>
              <span>{b.first_name || b.username || 'Player'}</span>
              <span className="muted num">{fmt(b.bet_kopecks)}</span>
              <span className={b.status==='cashed_out'?'pill good num':b.status==='lost'?'pill bad num':'pill warn num'}>{b.status}{b.cashed_out_at_x?` ${Number(b.cashed_out_at_x).toFixed(2)}x`:''}</span>
            </div>
          ))}
        </div>
      </div>
    </div>
  );
}

function SlotsGame({ onBalance, t }: { onBalance:(n:number)=>void; t:(k:string)=>string }) {
  const symbols = ['\u{1F352}','\u{1F34B}','\u{1F347}','\u{1F349}','\u{1F514}','\u{2B50}','\u{1F48E}','7\uFE0F\u20E3'];
  const [bet, setBet] = useState(100);
  const [reels, setReels] = useState<string[]>(['\u{1F352}','\u{1F34B}','\u{1F514}']);
  const [spinning, setSpinning] = useState([false,false,false]);
  const [msg, setMsg] = useState<string|null>(null);
  const [err, setErr] = useState<string|null>(null);
  const [busy, setBusy] = useState(false);
  const timers = useRef<any[]>([]);
  useEffect(()=>()=>{ timers.current.forEach(clearTimeout); },[]);

  const spin = async () => {
    if (busy) return;
    setBusy(true); setErr(null); setMsg(null); haptic('medium');
    setSpinning([true,true,true]);
    const ivs:any[] = [];
    for (let i=0;i<3;i++) {
      ivs[i] = setInterval(()=>{ setReels(prev => { const n=[...prev]; n[i]=symbols[Math.floor(Math.random()*symbols.length)]; return n; }); }, 70);
    }
    try {
      const r = await api<any>('/api/games/slots/spin', { method:'POST', body: JSON.stringify({ betRub: bet }) });
      const finalReels = r.result.outcome.reels.map((x:any)=>x.icon);
      const delays = [600, 1000, 1400];
      delays.forEach((d, i) => {
        const tt = setTimeout(()=>{
          clearInterval(ivs[i]);
          setReels(prev => { const n=[...prev]; n[i]=finalReels[i]; return n; });
          setSpinning(prev => { const n=[...prev]; n[i]=false; return n; });
          haptic('light');
          if (i===2) {
            onBalance(r.balanceKopecks);
            if (r.result.payoutKopecks > 0) { setMsg(`${langMsg(t,'you_won')}: ${fmt(r.result.payoutKopecks)} (${r.result.multiplier}x)`); haptic('success'); }
            else { setMsg(langMsg(t,'no_win')); haptic('light'); }
            setBusy(false);
          }
        }, d);
        timers.current.push(tt);
      });
    } catch(e:any){
      ivs.forEach(clearInterval);
      setSpinning([false,false,false]);
      setErr(e.message); haptic('error'); setBusy(false);
    }
  };

  return (
    <div className="card">
      <h2>Slots</h2>
      <div className="slots-reels">
        {reels.map((r,i)=>(
          <div className={`reel ${spinning[i]?'spinning':''}`} key={i} style={{transition:'transform .15s', filter: spinning[i]?'blur(1.5px)':'none', transform: spinning[i]?'translateY(-2px)':'none'}}>
            <span style={{display:'inline-block', animation: spinning[i]?'slotBounce .12s infinite alternate':'none'}}>{r}</span>
          </div>
        ))}
      </div>
      {err && <div className="error">{err}</div>}
      {msg && <div className={msg.includes(fmt(0).slice(-1)) || msg.startsWith('Win') || msg.includes('\u0412\u044b\u0438\u0433') ? 'success':'notice'}>{msg}</div>}
      <BetInput value={bet} onChange={setBet} t={t} />
      <button className="btn block" disabled={busy} onClick={spin}>{busy?'...' : t('spin')}</button>
      <p className="muted small" style={{marginTop:10}}>RTP 95%. 3 matching symbols pay 3x-20x. Two cherries pay 1.5x.</p>
    </div>
  );
}

function DiceGame({ onBalance, t }: { onBalance:(n:number)=>void; t:(k:string)=>string }) {
  const [bet, setBet] = useState(100);
  const [mode, setMode] = useState<'exact'|'over'|'under'>('over');
  const [target, setTarget] = useState(3);
  const [res, setRes] = useState<any>(null);
  const [err, setErr] = useState<string|null>(null);
  const [busy, setBusy] = useState(false);
  const [rolling, setRolling] = useState(false);
  const [displayRoll, setDisplayRoll] = useState(1);
  const [rot, setRot] = useState({x:0,y:0});
  const play = async () => {
    setBusy(true); setRolling(true); setErr(null); setRes(null); haptic('medium');
    const iv = setInterval(()=>{ setDisplayRoll(1+Math.floor(Math.random()*6)); setRot(r=>({x:r.x+60+Math.random()*40,y:r.y+70+Math.random()*40})); }, 80);
    try {
      const r = await api<any>('/api/games/dice/play', { method:'POST', body: JSON.stringify({ betRub: bet, mode, target }) });
      setTimeout(()=>{
        clearInterval(iv);
        const roll = r.result.outcome.roll;
        setDisplayRoll(roll);
        setRot({x:360,y:360});
        setRolling(false);
        setRes(r.result); onBalance(r.balanceKopecks); haptic(r.result.payoutKopecks>0?'success':'light');
        setBusy(false);
      }, 900);
    } catch(e:any){ clearInterval(iv); setRolling(false); setBusy(false); setErr(e.message); haptic('error'); }
  };
  return (
    <div className="card">
      <h2>Dice</h2>
      {err && <div className="error">{err}</div>}
      <div style={{display:'flex',justifyContent:'center',margin:'12px 0 16px',perspective:600}}>
        <div style={{width:96,height:96,borderRadius:18,background:'linear-gradient(145deg,#fff,#dbe4f0)',display:'flex',alignItems:'center',justifyContent:'center',fontSize:46,fontWeight:800,color:'#111827',boxShadow:'0 10px 30px rgba(0,0,0,.35)',transform:`rotateX(${rot.x}deg) rotateY(${rot.y}deg)`,transition: rolling?'transform .08s linear':'transform .35s cubic-bezier(.2,.8,.2,1)'}}>
          {displayRoll}
        </div>
      </div>
      {res && <div className={res.payoutKopecks>0?'success':'notice'} style={{marginBottom:12}}>Roll: <b className="num">{res.outcome.roll}</b>. {res.payoutKopecks>0?`${langMsg(t,'you_won')}: ${fmt(res.payoutKopecks)}`:langMsg(t,'no_win')}</div>}
      <div className="split">
        <div className="field">
          <label>{t('mode')}</label>
          <select className="input" value={mode} onChange={e=>{ haptic('selection'); setMode(e.target.value as any); }}>
            <option value="exact">{t('exact')}</option><option value="over">{t('over_under')} ({'>'}=)</option><option value="under">{t('over_under')} ({'<'}=)</option>
          </select>
        </div>
        <div className="field"><label>{t('target')}</label><input className="input num" type="number" min={1} max={6} value={target} onChange={e=>setTarget(Number(e.target.value))} /></div>
      </div>
      <BetInput value={bet} onChange={setBet} t={t} />
      <button className="btn block" disabled={busy} onClick={play}>{busy?'...' : t('roll_dice')}</button>
    </div>
  );
}

function CoinFlipGame({ onBalance, t }: { onBalance:(n:number)=>void; t:(k:string)=>string }) {
  const [bet, setBet] = useState(100);
  const [choice, setChoice] = useState<'heads'|'tails'>('heads');
  const [res, setRes] = useState<any>(null);
  const [err, setErr] = useState<string|null>(null);
  const [busy, setBusy] = useState(false);
  const play = async () => {
    setBusy(true); setErr(null); haptic('medium');
    try {
      const r = await api<any>('/api/games/coinflip/play', { method:'POST', body: JSON.stringify({ betRub: bet, choice }) });
      setRes(r.result); onBalance(r.balanceKopecks);
      if (r.result.payoutKopecks>0) haptic('success'); else haptic('light');
    } catch(e:any){ setErr(e.message); haptic('error'); } finally { setBusy(false); }
  };
  return (
    <div className="card">
      <h2>Coin Flip</h2>
      <div className="big-result">{res ? (res.outcome.result === 'heads' ? '\u{1FA99} Heads' : '\u{1FA99} Tails') : '\u{1FA99}'}</div>
      {res && <div className={res.payoutKopecks>0?'success':'notice'}>{res.payoutKopecks>0 ? `${langMsg(t,'you_won')}: ${fmt(res.payoutKopecks)} (1.98x)` : `${langMsg(t,'you_lost')}. ${res.outcome.result}.`}</div>}
      {err && <div className="error">{err}</div>}
      <div className="row" style={{marginBottom:12}}>
        <button className={`btn ${choice==='heads'?'':'secondary'}`} onClick={()=>{ haptic('selection'); setChoice('heads'); }}>Heads</button>
        <button className={`btn ${choice==='tails'?'':'secondary'}`} onClick={()=>{ haptic('selection'); setChoice('tails'); }}>Tails</button>
      </div>
      <BetInput value={bet} onChange={setBet} t={t} />
      <button className="btn block" disabled={busy} onClick={play}>{busy?'...' : t('flip')}</button>
      <p className="muted small" style={{marginTop:10}}>Payout 1.98x on win.</p>
    </div>
  );
}

function RouletteGame({ onBalance, t }: { onBalance:(n:number)=>void; t:(k:string)=>string }) {
  const [bet, setBet] = useState(100);
  const [choice, setChoice] = useState<'red'|'black'|'green'|'even'|'odd'|'low'|'high'>('red');
  const [res, setRes] = useState<any>(null);
  const [err, setErr] = useState<string|null>(null);
  const [busy, setBusy] = useState(false);
  const [angle, setAngle] = useState(0);
  const [spinning, setSpinning] = useState(false);
  const wheelRef = useRef<HTMLDivElement|null>(null);
  const nums = [0,32,15,19,4,21,2,25,17,34,6,27,13,36,11,30,8,23,10,5,24,16,33,1,20,14,31,9,22,18,29,7,28,12,35,3,26];
  const redSet = new Set([1,3,5,7,9,12,14,16,18,19,21,23,25,27,30,32,34,36]);
  const seg = 360/nums.length;
  const colorOf = (n:number)=> n===0?'#22c55e':(redSet.has(n)?'#ef4444':'#1f2937');

  const play = async () => {
    setBusy(true); setSpinning(true); setErr(null); setRes(null); haptic('medium');
    try {
      const r = await api<any>('/api/games/roulette/spin', { method:'POST', body: JSON.stringify({ betRub: bet, choice }) });
      const resultNum = Number(r.result.outcome.number);
      const idx = Math.max(0, nums.indexOf(resultNum));
      // target angle so that pointer (top) lands on idx
      const base = 360*5; // 5 full spins
      const target = base + (360 - (idx * seg) - seg/2);
      setAngle(a => a + target - (a % 360));
      setTimeout(()=>{
        setSpinning(false);
        setRes(r.result); onBalance(r.balanceKopecks); haptic(r.result.payoutKopecks>0?'success':'light'); setBusy(false);
      }, 3200);
    } catch(e:any){ setSpinning(false); setBusy(false); setErr(e.message); haptic('error'); }
  };

  return (
    <div className="card">
      <h2>Roulette</h2>
      {err && <div className="error">{err}</div>}
      <div style={{display:'flex',justifyContent:'center',margin:'8px 0 12px',position:'relative'}}>
        <div style={{position:'absolute',top:-2,left:'50%',transform:'translateX(-50%)',width:0,height:0,borderLeft:'10px solid transparent',borderRight:'10px solid transparent',borderTop:'18px solid #fbbf24',zIndex:5,filter:'drop-shadow(0 0 6px rgba(251,191,36,.8))'}} />
        <div ref={wheelRef} style={{width:260,height:260,borderRadius:'50%',border:'6px solid #f59e0b',position:'relative',overflow:'hidden',transform:`rotate(${angle}deg)`,transition: spinning?'transform 3.1s cubic-bezier(.12,.8,.1,1)':'none',boxShadow:'0 0 30px rgba(245,158,11,.25)'}}>
          <svg viewBox="0 0 200 200" style={{width:'100%',height:'100%'}}>
            {nums.map((n,i)=>{
              const a1=(i*seg-90)*Math.PI/180; const a2=((i+1)*seg-90)*Math.PI/180;
              const x1=100+100*Math.cos(a1), y1=100+100*Math.sin(a1);
              const x2=100+100*Math.cos(a2), y2=100+100*Math.sin(a2);
              const large = seg>180?1:0;
              const mid=((i+0.5)*seg-90)*Math.PI/180;
              const tx=100+72*Math.cos(mid), ty=100+72*Math.sin(mid);
              return <g key={i}>
                <path d={`M100 100 L ${x1} ${y1} A 100 100 0 ${large} 1 ${x2} ${y2} Z`} fill={colorOf(n)} stroke="#0b1020" strokeWidth="0.8" />
                <text x={tx} y={ty} fill="#fff" fontSize="5.5" fontWeight="700" textAnchor="middle" dominantBaseline="middle" transform={`rotate(${(i+0.5)*seg}, ${tx}, ${ty})`}>{n}</text>
              </g>;
            })}
            <circle cx="100" cy="100" r="18" fill="#111827" stroke="#fbbf24" strokeWidth="2" />
          </svg>
        </div>
      </div>
      {res && (
        <div className={res.payoutKopecks>0?'success':'notice'} style={{marginBottom:12}}>
          {langMsg(t,'number')}: <b className="num">{res.outcome.number}</b> ({res.outcome.color}). {res.payoutKopecks>0?`${langMsg(t,'you_won')}: ${fmt(res.payoutKopecks)}`:langMsg(t,'no_win')}
        </div>
      )}
      <div className="field">
        <label>{t('bet_type')}</label>
        <select className="input" value={choice} onChange={e=>{ haptic('selection'); setChoice(e.target.value as any); }}>
          <option value="red">Red (x2)</option>
          <option value="black">Black (x2)</option>
          <option value="green">Green 0 (x14)</option>
          <option value="even">Even (x2)</option>
          <option value="odd">Odd (x2)</option>
          <option value="low">Low 1-18 (x2)</option>
          <option value="high">High 19-36 (x2)</option>
        </select>
      </div>
      <BetInput value={bet} onChange={setBet} t={t} />
      <button className="btn block" disabled={busy} onClick={play}>{busy?'...' : t('spin')}</button>
      <p className="muted small" style={{marginTop:10}}>European roulette (single zero). Server-side result.</p>
    </div>
  );
}

function MinesGame({ onBalance, t }: { onBalance:(n:number)=>void; t:(k:string)=>string }) {
  const [bet, setBet] = useState(100);
  const [minesCount, setMinesCount] = useState(3);
  const [roundId, setRoundId] = useState<number|null>(null);
  const [revealed, setRevealed] = useState<number[]>([]);
  const [boom, setBoom] = useState<number|null>(null);
  const [mineSet, setMineSet] = useState<number[]>([]);
  const [over, setOver] = useState(false);
  const [mult, setMult] = useState(1);
  const [err, setErr] = useState<string|null>(null);
  const [msg, setMsg] = useState<string|null>(null);
  const [busy, setBusy] = useState(false);
  const [animKey, setAnimKey] = useState(0);

  const start = async () => {
    setBusy(true); setErr(null); setMsg(null); haptic('medium');
    try {
      const r = await api<any>('/api/games/mines/start', { method:'POST', body: JSON.stringify({ betRub: bet, minesCount }) });
      setRoundId(r.roundId); setRevealed([]); setBoom(null); setMineSet([]); setOver(false); setMult(1); setAnimKey(k=>k+1); onBalance(r.balanceKopecks); haptic('success');
    } catch(e:any){ setErr(e.message); haptic('error'); } finally { setBusy(false); }
  };

  const reveal = async (i:number) => {
    if (!roundId || over || revealed.includes(i) || busy) return;
    setBusy(true); setErr(null); haptic('light');
    try {
      const r = await api<any>('/api/games/mines/reveal', { method:'POST', body: JSON.stringify({ roundId, tileIndex: i }) });
      onBalance(r.balanceKopecks);
      if (r.hitMine) { setBoom(i); setOver(true); setMineSet(r.mines || []); setMsg(t('boom')); haptic('error'); }
      else {
        setRevealed(r.revealed || []); setMult(r.multiplier || 1); setOver(!!r.over);
        if (r.over) { setMineSet(r.mines || []); setMsg(`${langMsg(t,'you_won')}: ${fmt(r.payoutKopecks)}`); haptic('success'); }
        else { haptic('medium'); }
      }
    } catch(e:any){ setErr(e.message); haptic('error'); } finally { setBusy(false); }
  };

  const cashout = async () => {
    if (!roundId || over) return;
    setBusy(true); setErr(null); haptic('medium');
    try {
      const r = await api<any>('/api/games/mines/cashout', { method:'POST', body: JSON.stringify({ roundId }) });
      setOver(true); setMineSet(r.mines || []); setMult(r.multiplier); onBalance(r.balanceKopecks); setMsg(`${t('cash_out')}: ${fmt(r.payoutKopecks)} (${r.multiplier}x)`); haptic('success');
    } catch(e:any){ setErr(e.message); haptic('error'); } finally { setBusy(false); }
  };

  const tiles = Array.from({length:25}, (_,i)=>i);
  return (
    <div className="card">
      <h2>Mines</h2>
      {err && <div className="error">{err}</div>}
      {msg && <div className={(msg === t('boom') || msg.toLowerCase().includes('boom') || msg.includes('Мина'))?'error':'success'}>{msg}</div>}
      <div className="row" style={{justifyContent:'space-between', marginBottom:8}}>
        <span className="muted">{t('mines')}: <b style={{color:'white'}} className="num">{minesCount}</b></span>
        <span className="muted">Multiplier: <b style={{color:'var(--gold)'}} className="num">{mult.toFixed(2)}x</b></span>
      </div>
      <div className="mines-grid">
        {tiles.map(i => {
          const isRev = revealed.includes(i);
          const isBoom = boom === i;
          const isMine = over && mineSet.includes(i);
          const cls = isBoom ? 'mine-tile boom' : (isRev ? 'mine-tile safe' : (isMine ? 'mine-tile boom' : 'mine-tile'));
          return <button key={`${animKey}-${i}-${isRev?1:0}-${isBoom?1:0}-${isMine&&over?1:0}`} className={cls} disabled={!roundId || over || isRev || busy} onClick={()=>reveal(i)}>{isBoom?'\u{1F4A3}':isRev?'\u{1F48E}':(isMine && over ? '\u{1F4A3}':'')}</button>;
        })}
      </div>
      <div className="split">
        <BetInput value={bet} onChange={setBet} t={t} />
        <div className="field">
          <label>{t('mines')} (2-24)</label>
          <input className="input num" type="number" min={2} max={24} value={minesCount} onChange={e=>setMinesCount(Number(e.target.value))} />
        </div>
      </div>
      <div className="row">
        <button className="btn block" disabled={busy || (!!roundId && !over)} onClick={start}>{t('new_game')}</button>
        <button className="btn good block" disabled={busy || !roundId || over || revealed.length===0} onClick={cashout}>{t('cash_out')}</button>
      </div>
      <p className="muted small" style={{marginTop:10}}>House edge 4%. Each safe tile increases the multiplier.</p>
    </div>
  );
}

function BlackjackGame({ onBalance, t }: { onBalance:(n:number)=>void; t:(k:string)=>string }) {
  const [bet, setBet] = useState(100);
  const [roundId, setRoundId] = useState<string|undefined>();
  const [res, setRes] = useState<any>(null);
  const [err, setErr] = useState<string|null>(null);
  const [busy, setBusy] = useState(false);
  const [showCount, setShowCount] = useState(99);

  const revealGradually = (r:any) => {
    const total = (r?.outcome?.player?.length || 0) + (r?.outcome?.dealer?.length || 0);
    setShowCount(0);
    let i = 0;
    const iv = setInterval(()=>{ i++; setShowCount(i); haptic('light'); if(i>=total){ clearInterval(iv); } }, 280);
  };

  const deal = async () => {
    setBusy(true); setErr(null); setRes(null); haptic('medium');
    try {
      const r = await api<any>('/api/games/blackjack/deal', { method:'POST', body: JSON.stringify({ betRub: bet }) });
      setRoundId(r.roundId); setRes(r.result); onBalance(r.balanceKopecks); revealGradually(r.result);
      if (r.result.done) haptic(r.result.payoutKopecks>0?'success':'light');
    } catch(e:any){ setErr(e.message); haptic('error'); } finally { setBusy(false); }
  };
  const act = async (action:string) => {
    if (!roundId) return; setBusy(true); setErr(null);
    try {
      const r = await api<any>('/api/games/blackjack/action', { method:'POST', body: JSON.stringify({ roundId, action }) });
      setRes(r.result); onBalance(r.balanceKopecks); setShowCount(99);
      if (r.result.done) { setRoundId(undefined); haptic(r.result.payoutKopecks>0?'success':'light'); }
      else haptic('light');
    } catch(e:any){ setErr(e.message); haptic('error'); } finally { setBusy(false); }
  };
  const card = (c:any, i:number, visibleIndex:number) => {
    const hidden = i >= showCount;
    if (hidden) return <div className="playing-card back" key={i} style={{animation:'cardFlip .28s ease'}}>??</div>;
    return <div className="playing-card" key={i} style={{animation:'cardDeal .28s ease', transformOrigin:'left bottom'}}>{c.r}{c.s}</div>;
  };

  const player = res?.outcome?.player || [];
  const dealer = res?.outcome?.dealer || [];
  const splitAt = player.length; // dealer cards revealed after player
  return (
    <div className="card">
      <h2>Blackjack</h2>
      {err && <div className="error">{err}</div>}
      {res && (
        <>
          <div style={{marginBottom:10}}><div className="muted small">Dealer ({res.outcome.dealerValue})</div><div className="cards">{dealer.map((c:any,i:number)=>card(c, splitAt+i, i))}</div></div>
          <div style={{marginBottom:10}}><div className="muted small">You ({res.outcome.playerValue})</div><div className="cards">{player.map((c:any,i:number)=>card(c, i, i))}</div></div>
          {res.done && <div className={res.payoutKopecks>0?'success':'notice'} style={{marginBottom:10}}>
            {res.outcome.result === 'player_bust' ? t('player_bust') : res.outcome.result === 'dealer_bust' ? t('dealer_bust') : (res.outcome.result === 'push' ? t('push') : res.outcome.result)}. {res.payoutKopecks>0?`${langMsg(t,'you_won')}: ${fmt(res.payoutKopecks)}`:''}
          </div>}
        </>
      )}
      {!roundId ? (
        <>
          <BetInput value={bet} onChange={setBet} t={t} />
          <button className="btn block" disabled={busy} onClick={deal}>{busy?'...' : t('deal')}</button>
        </>
      ) : (
        <div className="row">
          <button className="btn" disabled={busy} onClick={()=>act('hit')}>{t('hit')}</button>
          <button className="btn secondary" disabled={busy} onClick={()=>act('stand')}>{t('stand')}</button>
          <button className="btn gold" disabled={busy} onClick={()=>act('double')}>{t('double')}</button>
        </div>
      )}
      <p className="muted small" style={{marginTop:10}}>Blackjack pays 3:2. Dealer stands on 17.</p>
    </div>
  );
}

function PlinkoGame({ onBalance, t }: { onBalance:(n:number)=>void; t:(k:string)=>string }) {
  const [bet,setBet]=useState(100);
  const [rows,setRows]=useState(10);
  const [res,setRes]=useState<any>(null);
  const [err,setErr]=useState<string|null>(null);
  const [busy,setBusy]=useState(false);
  const canvasRef = useRef<HTMLCanvasElement|null>(null);
  const animRef = useRef<number>(0);
  const ballRef = useRef<{x:number;y:number;vx:number;vy:number;path:number[];step:number;targetBucket:number;done:boolean}|null>(null);

  const draw = (bucketHighlight?:number) => {
    const canvas = canvasRef.current; if (!canvas) return;
    const ctx = canvas.getContext('2d'); if (!ctx) return;
    const dpr = window.devicePixelRatio || 1;
    const W = canvas.clientWidth; const H = canvas.clientHeight;
    canvas.width = Math.floor(W*dpr); canvas.height = Math.floor(H*dpr);
    ctx.setTransform(dpr,0,0,dpr,0,0);
    ctx.clearRect(0,0,W,H);
    const top = 20; const bottom = H-28;
    const usableH = bottom-top;
    const cols = rows + 1;
    const spacingY = usableH/(rows+1);
    const spacingX = Math.min(34, (W-40)/cols);
    const centerX = W/2;

    // pegs
    for (let r=0;r<rows;r++) {
      const pegs = r+1;
      for (let p=0;p<pegs;p++) {
        const x = centerX - (r*spacingX/2) + p*spacingX;
        const y = top + (r+1)*spacingY;
        ctx.beginPath();
        ctx.fillStyle = 'rgba(139,92,246,0.55)';
        ctx.arc(x,y,3,0,Math.PI*2);
        ctx.fill();
      }
    }
    // bins
    for (let b=0;b<cols;b++) {
      const x = centerX - (rows*spacingX/2) + b*spacingX;
      const y = bottom + 2;
      const isTarget = bucketHighlight === b;
      ctx.fillStyle = isTarget ? 'rgba(245,158,11,0.9)' : 'rgba(6,182,212,0.18)';
      const bw = spacingX-4;
      ctx.fillRect(x-bw/2, y, bw, 18);
      if (isTarget) {
        ctx.strokeStyle = '#F59E0B';
        ctx.lineWidth = 1;
        ctx.strokeRect(x-bw/2, y, bw, 18);
      }
    }
    // ball
    const ball = ballRef.current;
    if (ball) {
      ctx.save();
      ctx.shadowColor = '#06B6D4';
      ctx.shadowBlur = 16;
      ctx.fillStyle = '#67E8F9';
      ctx.beginPath();
      ctx.arc(ball.x, ball.y, 6, 0, Math.PI*2);
      ctx.fill();
      ctx.restore();
    }
  };

  useEffect(()=>{ draw(res?.outcome?.bucket); return ()=>cancelAnimationFrame(animRef.current); }, [rows, res]);

  const animateToBucket = (bucket:number) => {
    const canvas = canvasRef.current; if (!canvas) return;
    const W = canvas.clientWidth; const H = canvas.clientHeight;
    const top = 20; const bottom = H-28; const usableH = bottom-top;
    const spacingY = usableH/(rows+1);
    const spacingX = Math.min(34, (W-40)/(rows+1));
    const centerX = W/2;
    // build a path that ends at bucket (bucket = number of right moves)
    const rightsNeeded = bucket;
    const path: number[] = [];
    let rights = 0;
    for (let i=0;i<rows;i++) {
      const remaining = rows - i;
      const need = rightsNeeded - rights;
      let goRight = 0;
      if (need >= remaining) goRight = 1;
      else if (need <= 0) goRight = 0;
      else goRight = Math.random() < (need/remaining) ? 1 : 0;
      if (goRight) rights++;
      path.push(goRight);
    }
    // fix if off
    while (rights < rightsNeeded) { for(let i=0;i<rows && rights<rightsNeeded;i++){ if(path[i]===0){path[i]=1;rights++;} } }
    while (rights > rightsNeeded) { for(let i=0;i<rows && rights>rightsNeeded;i++){ if(path[i]===1){path[i]=0;rights--;} } }

    let step = 0;
    let x = centerX;
    let y = top;
    let targetY = top + spacingY;
    let targetX = x;
    ballRef.current = {x,y,vx:0,vy:0,path,step,targetBucket:bucket,done:false};

    const tick = () => {
      const b = ballRef.current; if (!b) return;
      const targetRow = b.step;
      const ty = top + (targetRow+1)*spacingY;
      const rightsSoFar = b.path.slice(0,targetRow).reduce((a,c)=>a+c,0);
      const tx = centerX - (targetRow*spacingX/2) + rightsSoFar*spacingX + (b.path[targetRow] ? spacingX/2 : -spacingX/2);
      // ease toward
      b.x += (tx - b.x) * 0.18;
      b.y += (ty - b.y) * 0.18;
      if (Math.abs(b.y - ty) < 1.5 && Math.abs(b.x - tx) < 1.5) {
        b.step++;
        if (b.step >= rows) {
          // final drop to bucket
          const finalX = centerX - (rows*spacingX/2) + bucket*spacingX;
          b.x += (finalX - b.x) * 0.25;
          b.y += ((bottom-4) - b.y) * 0.25;
          draw(bucket);
          if (Math.abs(b.y - (bottom-4)) < 1.5) { b.done = true; draw(bucket); return; }
          animRef.current = requestAnimationFrame(tick);
          return;
        }
      }
      draw(undefined);
      animRef.current = requestAnimationFrame(tick);
    };
    cancelAnimationFrame(animRef.current);
    animRef.current = requestAnimationFrame(tick);
  };

  const play=async()=>{
    setBusy(true); setErr(null); haptic('medium');
    try{
      const r=await api<any>('/api/games/plinko/drop',{method:'POST', body: JSON.stringify({betRub:bet, rows})});
      setRes(r.result); onBalance(r.balanceKopecks);
      animateToBucket(r.result.outcome.bucket);
      if (r.result.payoutKopecks>0) haptic('success'); else haptic('light');
    }catch(e:any){setErr(e.message); haptic('error');}finally{setBusy(false);}
  };

  return (
    <div className="card">
      <h2>Plinko</h2>
      {err&&<div className="error">{err}</div>}
      <div className="plinko-wrap">
        <canvas ref={canvasRef} className="plinko-canvas" />
      </div>
      {res&&<div className={`plinko-result ${res.payoutKopecks>0?'success':'notice'}`}>Bucket <span className="num">{res.outcome.bucket}</span> | x<span className="num">{res.multiplier}</span> | {res.payoutKopecks>0?`+${fmt(res.payoutKopecks)}`:langMsg(t,'no_win')}</div>}
      <div className="field"><label>Rows</label><select className="input" value={rows} onChange={e=>{ haptic('selection'); setRows(Number(e.target.value)); }}><option value={8}>8</option><option value={10}>10</option><option value={12}>12</option></select></div>
      <BetInput value={bet} onChange={setBet} t={t} />
      <button className="btn block" disabled={busy} onClick={play}>{busy?'...' : t('drop_ball')}</button>
      <p className="muted small" style={{marginTop:10}}>RTP 96%. Multipliers depend on row count and bucket.</p>
    </div>
  );
}

function RpsGame({ onBalance, t }: { onBalance:(n:number)=>void; t:(k:string)=>string }) {
  const [bet, setBet] = useState(100);
  const [choice, setChoice] = useState<'rock'|'paper'|'scissors'>('rock');
  const [res, setRes] = useState<any>(null);
  const [err, setErr] = useState<string|null>(null);
  const [busy, setBusy] = useState(false);
  const [shake, setShake] = useState(false);
  const [showHands, setShowHands] = useState<{p:string;h:string}|null>(null);
  const hand = (v:string) => v==='rock' ? '✊' : v==='paper' ? '✋' : '✌️';
  const play = async () => {
    setBusy(true); setErr(null); setRes(null); setShowHands(null); setShake(true); haptic('medium');
    try {
      const r = await api<any>('/api/games/rps/play', { method:'POST', body: JSON.stringify({ betRub: bet, choice }) });
      setTimeout(()=>{
        setShake(false);
        setShowHands({p: hand(r.result.outcome.player), h: hand(r.result.outcome.house)});
        setRes(r.result); onBalance(r.balanceKopecks); haptic(r.result.payoutKopecks>0?'success':'light'); setBusy(false);
      }, 900);
    } catch(e:any){ setShake(false); setErr(e.message); haptic('error'); setBusy(false); }
  };
  return (
    <div className="card">
      <h2>Rock Paper Scissors</h2>
      {err && <div className="error">{err}</div>}
      <div style={{display:'flex',justifyContent:'space-around',alignItems:'center',margin:'10px 0 16px',fontSize:56}}>
        <div style={{textAlign:'center'}}>
          <div style={{fontSize:12,color:'#94a3b8',marginBottom:6}}>You</div>
          <div style={{display:'inline-block',animation: shake ? 'rpsShake .25s infinite' : 'none'}}>{showHands ? showHands.p : '✊'}</div>
        </div>
        <div style={{fontSize:20,color:'#94a3b8'}}>VS</div>
        <div style={{textAlign:'center'}}>
          <div style={{fontSize:12,color:'#94a3b8',marginBottom:6}}>House</div>
          <div style={{display:'inline-block',animation: shake ? 'rpsShake .25s infinite' : 'none',transform:'scaleX(-1)'}}>{showHands ? showHands.h : '✊'}</div>
        </div>
      </div>
      {res && <div className={res.payoutKopecks>0?'success':(res.result.outcome.result==='draw'?'notice':'error')} style={{marginBottom:12}}>
        {res.result.outcome.result.toUpperCase()}. {res.payoutKopecks>0?`${langMsg(t,'you_won')}: ${fmt(res.payoutKopecks)}`:''}
      </div>}
      <div className="row" style={{marginBottom:12}}>
        {(['rock','paper','scissors'] as const).map(c=> (
          <button key={c} className={`btn ${choice===c?'':'secondary'}`} onClick={()=>{ haptic('selection'); setChoice(c); }}>{c==='rock'?'Rock':c==='paper'?'Paper':'Scissors'}</button>
        ))}
      </div>
      <BetInput value={bet} onChange={setBet} t={t} />
      <button className="btn block" disabled={busy} onClick={play}>{busy?'...' : t('play')}</button>
    </div>
  );
}

function WheelGame({ onBalance, t }: { onBalance:(n:number)=>void; t:(k:string)=>string }) {
  const [bet, setBet] = useState(100);
  const [choice, setChoice] = useState(1);
  const [res, setRes] = useState<any>(null);
  const [err, setErr] = useState<string|null>(null);
  const [busy, setBusy] = useState(false);
  const [angle, setAngle] = useState(0);
  const play = async () => {
    setBusy(true); setErr(null); setRes(null); haptic('medium');
    try {
      const r = await api<any>('/api/games/sectors/play', { method:'POST', body: JSON.stringify({ betRub: bet, choice }) });
      const sector = Number(r.result.outcome.resultSector || 1); // 1-3
      const seg = 120;
      const target = 360*5 + (360 - ((sector-1)*seg + seg/2));
      setAngle(a => a + target - (a%360));
      setTimeout(()=>{ setRes(r.result); onBalance(r.balanceKopecks); haptic(r.result.payoutKopecks>0?'success':'light'); setBusy(false); }, 2600);
    } catch(e:any){ setErr(e.message); haptic('error'); setBusy(false); }
  };
  const labels = ['1','2','3'];
  const colors = ['#7c3aed','#ef4444','#22c55e'];
  return (
    <div className="card">
      <h2>Wheel 1/2/3</h2>
      {err&&<div className="error">{err}</div>}
      <div style={{display:'flex',justifyContent:'center',margin:'8px 0 12px',position:'relative'}}>
        <div style={{position:'absolute',top:-2,left:'50%',transform:'translateX(-50%)',width:0,height:0,borderLeft:'10px solid transparent',borderRight:'10px solid transparent',borderTop:'18px solid #fbbf24',zIndex:5}} />
        <div style={{width:240,height:240,borderRadius:'50%',border:'6px solid #f59e0b',position:'relative',overflow:'hidden',transform:`rotate(${angle}deg)`,transition: busy?'transform 2.5s cubic-bezier(.12,.8,.1,1)':'none',boxShadow:'0 0 24px rgba(124,58,237,.25)'}}>
          <svg viewBox="0 0 200 200" style={{width:'100%',height:'100%'}}>
            {[0,1,2].map(i=>{
              const a1=(i*120-90)*Math.PI/180, a2=((i+1)*120-90)*Math.PI/180;
              const x1=100+100*Math.cos(a1), y1=100+100*Math.sin(a1);
              const x2=100+100*Math.cos(a2), y2=100+100*Math.sin(a2);
              const mid=((i+0.5)*120-90)*Math.PI/180;
              const tx=100+55*Math.cos(mid), ty=100+55*Math.sin(mid);
              return <g key={i}>
                <path d={`M100 100 L ${x1} ${y1} A 100 100 0 0 1 ${x2} ${y2} Z`} fill={colors[i]} stroke="#0b1020" strokeWidth="2" />
                <text x={tx} y={ty} fill="#fff" fontSize="28" fontWeight="900" textAnchor="middle" dominantBaseline="middle">{labels[i]}</text>
              </g>;
            })}
            <circle cx="100" cy="100" r="16" fill="#111827" stroke="#fbbf24" strokeWidth="2" />
          </svg>
        </div>
      </div>
      {res&&<div className={res.outcome.win?'success':'error'} style={{marginBottom:10}}>Sector <span className="num">{res.outcome.resultSector}</span> - {res.outcome.win?`${langMsg(t,'you_won')}: ${fmt(res.payoutKopecks)} (x3)`: langMsg(t,'you_lost')}</div>}
      <div className="row" style={{marginBottom:12}}>{[1,2,3].map(n=><button key={n} className={`btn ${choice===n?'':'secondary'}`} onClick={()=>{ haptic('selection'); setChoice(n); }}>{n}</button>)}</div>
      <BetInput value={bet} onChange={setBet} t={t} />
      <button className="btn block" disabled={busy} onClick={play}>{busy?'...' : t('spin')}</button>
      <p className="muted small" style={{marginTop:10}}>32% win chance, payout x3. House edge 4%.</p>
    </div>
  );
}

function EmojiGame({ kind, icon, title, onBalance, t }: { kind:string; icon:string; title:string; onBalance:(n:number)=>void; t:(k:string)=>string }) {
  const [bet, setBet] = useState(100);
  const [res, setRes] = useState<any>(null);
  const [err, setErr] = useState<string|null>(null);
  const [busy, setBusy] = useState(false);
  const canvasRef = useRef<HTMLCanvasElement|null>(null);
  const raf = useRef<number>(0);
  useEffect(()=>()=>cancelAnimationFrame(raf.current),[]);

  const drawScene = (value:number, win:boolean) => {
    const c = canvasRef.current; if(!c) return;
    const ctx = c.getContext('2d'); if(!ctx) return;
    const W=c.width, H=c.height;
    const t0 = performance.now();
    const duration = 1400;

    const drawDarts = (p:number) => {
      ctx.clearRect(0,0,W,H);
      ctx.fillStyle='#0b1220'; ctx.fillRect(0,0,W,H);
      const cx=W*0.68, cy=H*0.52, R=Math.min(W,H)*0.28;
      const rings = ['#ef4444','#f8fafc','#ef4444','#111827','#22c55e'];
      for(let i=5;i>=1;i--){ ctx.beginPath(); ctx.arc(cx,cy,R*i/5,0,Math.PI*2); ctx.fillStyle=rings[i-1]; ctx.fill(); }
      ctx.strokeStyle='rgba(255,255,255,.25)';
      for(let i=1;i<=5;i++){ ctx.beginPath(); ctx.arc(cx,cy,R*i/5,0,Math.PI*2); ctx.stroke(); }
      ctx.fillStyle='#fbbf24'; ctx.beginPath(); ctx.arc(cx,cy,R*0.12,0,Math.PI*2); ctx.fill();
      const ringIndex = Math.max(0, Math.min(5, 6 - value));
      const targetR = (ringIndex + 0.5) * (R/5);
      const ang = -Math.PI/3 + (value*0.35);
      const tx = cx + Math.cos(ang)*targetR*0.7;
      const ty = cy + Math.sin(ang)*targetR*0.7;
      const startX=W*0.12, startY=H*0.75;
      const pp = Math.min(1, p/0.75);
      const ease = 1 - Math.pow(1-pp,3);
      const dx = startX + (tx-startX)*ease;
      const dy = startY + (ty-startY)*ease - Math.sin(pp*Math.PI)*80;
      const scale = 1.2 - 0.5*ease;
      ctx.strokeStyle='rgba(251,191,36,.5)'; ctx.lineWidth=3; ctx.beginPath(); ctx.moveTo(startX,startY); ctx.quadraticCurveTo((startX+tx)/2, (startY+ty)/2-80, dx, dy); ctx.stroke();
      ctx.save(); ctx.translate(dx,dy); ctx.rotate(Math.atan2(ty-startY, tx-startX)); ctx.scale(scale,scale);
      ctx.fillStyle='#fbbf24'; ctx.fillRect(-18,-2,36,4);
      ctx.fillStyle='#94a3b8'; ctx.beginPath(); ctx.moveTo(18,0); ctx.lineTo(28,-5); ctx.lineTo(28,5); ctx.closePath(); ctx.fill();
      ctx.fillStyle='#ef4444'; ctx.fillRect(-24,-8,6,16);
      ctx.restore();
      if (p>0.75){ const sp = (p-0.75)/0.25; for(let i=0;i<8;i++){ const a=i*Math.PI/4; const r2=sp*18; ctx.fillStyle='rgba(251,191,36,'+(1-sp)+')'; ctx.fillRect(tx+Math.cos(a)*r2, ty+Math.sin(a)*r2,2,2); } }
      ctx.fillStyle='#fff'; ctx.font='bold 16px Inter,Arial'; ctx.fillText('Darts: '+value, 12, 24);
    };

    const drawBowling = (p:number) => {
      ctx.clearRect(0,0,W,H);
      ctx.fillStyle='#0b1220'; ctx.fillRect(0,0,W,H);
      ctx.fillStyle='#7c4a1e'; ctx.fillRect(W*0.18, H*0.15, W*0.64, H*0.75);
      ctx.fillStyle='#9a6232'; ctx.fillRect(W*0.22,H*0.15,W*0.56,H*0.75);
      ctx.fillStyle='#334155'; ctx.fillRect(W*0.12,H*0.15,W*0.06,H*0.75); ctx.fillRect(W*0.82,H*0.15,W*0.06,H*0.75);
      const pinBaseY = H*0.28; const pinCx = W*0.5;
      const pinPos = [[0,0],[-10,14],[10,14],[-20,28],[0,28],[20,28],[-30,42],[-10,42],[10,42],[30,42]];
      const knocked = Math.max(0, Math.min(10, value>=6?10: value>=5?8: value>=4?6: value>=3?4: value>=2?2:1));
      const bp = Math.min(1, p/0.7);
      const ballY = H*0.85 - (H*0.55)*bp;
      const ballX = W*0.5 + Math.sin(bp*8)*10*(1-bp);
      for(let i=0;i<10;i++){
        const [ox,oy]=pinPos[i];
        let px=pinCx+ox, py=pinBaseY+oy;
        const isHit = i < knocked;
        if (bp>0.65 && isHit){ const fp = (p-0.65)/0.35; px += (ox*0.8 + (i%2?18:-18)) * Math.min(1,fp*1.5); py += -Math.abs(18* Math.sin(fp*Math.PI)) - fp*10; }
        ctx.fillStyle = (bp>0.65 && isHit) ? '#fca5a5' : '#f8fafc';
        ctx.beginPath(); ctx.ellipse(px,py,7,12,0,0,Math.PI*2); ctx.fill();
        ctx.fillStyle='#ef4444'; ctx.fillRect(px-6,py-2,12,3);
      }
      ctx.fillStyle='#2563eb'; ctx.beginPath(); ctx.arc(ballX, ballY, 16, 0, Math.PI*2); ctx.fill();
      ctx.fillStyle='#0f172a'; ctx.beginPath(); ctx.arc(ballX-4,ballY-3,2.5,0,Math.PI*2); ctx.fill(); ctx.beginPath(); ctx.arc(ballX+4,ballY-4,2.5,0,Math.PI*2); ctx.fill();
      ctx.fillStyle='#fff'; ctx.font='bold 16px Inter,Arial'; ctx.fillText('Bowling: '+value, 12, 24);
    };

    const drawFootball = (p:number) => {
      ctx.clearRect(0,0,W,H);
      ctx.fillStyle='#0a2a14'; ctx.fillRect(0,0,W,H);
      ctx.fillStyle='#14532d'; ctx.fillRect(0,H*0.55,W,H*0.45);
      ctx.strokeStyle='#fff'; ctx.lineWidth=4; ctx.strokeRect(W*0.2,H*0.18,W*0.6,H*0.38);
      ctx.strokeStyle='rgba(255,255,255,.2)'; ctx.lineWidth=1;
      for(let x=W*0.2;x<=W*0.8;x+=20){ ctx.beginPath(); ctx.moveTo(x,H*0.18); ctx.lineTo(x,H*0.56); ctx.stroke(); }
      for(let y=H*0.18;y<=H*0.56;y+=20){ ctx.beginPath(); ctx.moveTo(W*0.2,y); ctx.lineTo(W*0.8,y); ctx.stroke(); }
      const kx = W*0.5 + (win? -W*0.12 : Math.sin(p*4)*W*0.12);
      ctx.fillStyle='#f59e0b'; ctx.fillRect(kx-12,H*0.34,24,40);
      ctx.fillStyle='#fde68a'; ctx.beginPath(); ctx.arc(kx,H*0.3,10,0,Math.PI*2); ctx.fill();
      const bp=Math.min(1,p/0.75);
      const startX=W*0.5, startY=H*0.88;
      const goalX = win ? W*0.72 : W*0.5;
      const goalY = win ? H*0.38 : H*0.33;
      const bx = startX + (goalX-startX)*bp;
      const by = startY + (goalY-startY)*bp - Math.sin(bp*Math.PI)*140;
      ctx.fillStyle='rgba(0,0,0,.25)'; ctx.beginPath(); ctx.ellipse(bx, H*0.9, 14*(1-bp*0.5), 5, 0,0,Math.PI*2); ctx.fill();
      ctx.fillStyle='#fff'; ctx.beginPath(); ctx.arc(bx,by,13,0,Math.PI*2); ctx.fill();
      ctx.strokeStyle='#111827'; ctx.lineWidth=1.5; ctx.stroke();
      ctx.beginPath(); ctx.arc(bx,by,5,0,Math.PI*2); ctx.stroke();
      if (win && p>0.8){ ctx.fillStyle='#22c55e'; ctx.font='bold 28px Arial'; ctx.fillText('GOAL!', W*0.42, H*0.15); }
      ctx.fillStyle='#fff'; ctx.font='bold 16px Inter,Arial'; ctx.fillText('Football: '+value, 12, 24);
    };

    const drawBasketball = (p:number) => {
      ctx.clearRect(0,0,W,H);
      ctx.fillStyle='#111827'; ctx.fillRect(0,0,W,H);
      ctx.fillStyle='#1f2937'; ctx.fillRect(0,H*0.65,W,H*0.35);
      ctx.fillStyle='#e5e7eb'; ctx.fillRect(W*0.62,H*0.18,10,90);
      ctx.strokeStyle='#ef4444'; ctx.lineWidth=2; ctx.strokeRect(W*0.55,H*0.22,60,50);
      ctx.strokeStyle='#ef4444'; ctx.lineWidth=4; ctx.beginPath(); ctx.ellipse(W*0.48,H*0.35,38,10,0,0,Math.PI*2); ctx.stroke();
      ctx.strokeStyle='rgba(255,255,255,.6)'; ctx.lineWidth=1;
      for(let i=0;i<6;i++){ ctx.beginPath(); ctx.moveTo(W*0.44+i*16,H*0.35); ctx.lineTo(W*0.46+i*8,H*0.48); ctx.stroke(); }
      const bp=Math.min(1,p/0.75);
      const startX=W*0.15, startY=H*0.8;
      const txp = win ? W*0.48 : W*0.44;
      const typ = win ? H*0.42 : H*0.32;
      const bx = startX + (txp-startX)*bp;
      const by = startY + (typ-startY)*bp - Math.sin(bp*Math.PI)*180;
      if (p>0.75 && win){
        const dp=(p-0.75)/0.25; const bx2=W*0.48; const by2=H*0.42 + dp*40;
        ctx.fillStyle='#f97316'; ctx.beginPath(); ctx.arc(bx2,by2,14,0,Math.PI*2); ctx.fill();
      } else {
        ctx.fillStyle='#f97316'; ctx.beginPath(); ctx.arc(bx,by,14,0,Math.PI*2); ctx.fill();
        ctx.strokeStyle='#7c2d12'; ctx.lineWidth=1.5; ctx.beginPath(); ctx.arc(bx,by,14,0,Math.PI*2); ctx.stroke();
        ctx.beginPath(); ctx.moveTo(bx-14,by); ctx.lineTo(bx+14,by); ctx.stroke();
        ctx.beginPath(); ctx.moveTo(bx,by-14); ctx.lineTo(bx,by+14); ctx.stroke();
      }
      if (!win && p>0.78){ ctx.fillStyle='#f87171'; ctx.font='bold 20px Arial'; ctx.fillText('MISS', W*0.42, H*0.18); }
      ctx.fillStyle='#fff'; ctx.font='bold 16px Inter,Arial'; ctx.fillText('Basketball: '+value, 12, 24);
    };

    const step = (now:number) => {
      const p = Math.min(1, (now - t0) / duration);
      if (kind==='dart') drawDarts(p);
      else if (kind==='bowling') drawBowling(p);
      else if (kind==='football') drawFootball(p);
      else if (kind==='basketball') drawBasketball(p);
      if (p < 1) raf.current = requestAnimationFrame(step);
    };
    raf.current = requestAnimationFrame(step);
  };

  const play = async () => {
    setBusy(true); setErr(null); setRes(null); haptic('medium'); Sfx.throw();
    try {
      const r = await api<any>('/api/games/emoji/play', { method:'POST', body: JSON.stringify({ betRub: bet, kind }) });
      const v = Number(r.result.outcome.value || 0);
      const win = r.result.payoutKopecks > 0;
      drawScene(v, win);
      setTimeout(()=>{ setRes(r.result); onBalance(r.balanceKopecks); haptic(win?'success':'light'); setBusy(false); if(win) Sfx.win(); else Sfx.lose(); }, 1450);
    } catch(e:any){ setBusy(false); setErr(e.message); haptic('error'); }
  };

  const isScene = kind==='dart' || kind==='bowling' || kind==='football' || kind==='basketball';

  return (
    <div className="card">
      <h2>{title}</h2>
      {err && <div className="error">{err}</div>}
      {isScene ? (
        <canvas ref={canvasRef} width={520} height={300} style={{width:'100%', maxWidth:520, height:220, background:'#0b1220', borderRadius:12, display:'block', margin:'8px auto 12px'}} />
      ) : (
        <div style={{display:'flex',justifyContent:'center',margin:'12px 0 16px',perspective:700}}>
          <div style={{width:110,height:110,borderRadius:24,background:'linear-gradient(145deg,#1f2937,#0b1220)',display:'flex',alignItems:'center',justifyContent:'center',fontSize:48,boxShadow:'0 10px 30px rgba(0,0,0,.35)'}}>
            {icon}
          </div>
        </div>
      )}
      {res && <div className={res.payoutKopecks>0?'success':'notice'} style={{marginBottom:12}}>{icon} <b className="num">{res.outcome.value}</b> {res.payoutKopecks>0?('- ' + langMsg(t,'you_won') + ': ' + fmt(res.payoutKopecks)) : ('- ' + langMsg(t,'you_lost'))}</div>}
      <BetInput value={bet} onChange={setBet} t={t} />
      <button className="btn block" disabled={busy} onClick={play}>{busy?'...' : t('play')}</button>
    </div>
  );
}

function WalletTab({ user, onBalance, refreshMe, t }: { user:User|null; onBalance:(n:number)=>void; refreshMe:()=>Promise<void>; t:(k:string)=>string }) {
  const [cfg, setCfg] = useState<any>(null);
  const [amountRub, setAmountRub] = useState(1000);
  const [asset, setAsset] = useState('USDT');
  const [payUrl, setPayUrl] = useState<string|null>(null);
  const [lastInv, setLastInv] = useState<any>(null);
  const [provider, setProvider] = useState<'cryptobot'|'xrocket'>('cryptobot');
  const [wdProvider, setWdProvider] = useState<'cryptobot'|'xrocket'>('cryptobot');
  const [txHash, setTxHash] = useState('');
  const [tonAmount, setTonAmount] = useState(1);
  const [wdRub, setWdRub] = useState(1000);
  const [wdCurrency, setWdCurrency] = useState('USDT');
  const [wdNetwork, setWdNetwork] = useState('TON');
  const [wdAddress, setWdAddress] = useState('');
  const [msg, setMsg] = useState<string|null>(null);
  const [err, setErr] = useState<string|null>(null);
  const [busy, setBusy] = useState(false);

  useEffect(()=>{ (async()=>{ try{ setCfg(await api('/api/wallet/config')); } catch{} })(); }, []);
  const rate = cfg?.rates?.[asset] || 0;
  const cryptoAmount = rate > 0 ? (amountRub / rate) : 0;
  const wdRate = cfg?.rates?.[wdCurrency] || 0;
  const wdCrypto = wdRate > 0 ? (wdRub / wdRate) : 0;

  const depositCreate = async () => {
    setBusy(true); setErr(null); setMsg(null); setPayUrl(null); setLastInv(null); haptic('medium');
    try {
      const r = await api<any>('/api/wallet/deposit/create', { method:'POST', body: JSON.stringify({ provider, amountRub, asset }) });
      setPayUrl(r.payUrl || r.miniAppUrl || r.webAppUrl); setLastInv(r);
      setMsg(`${r.provider}: ${r.cryptoAmount} ${r.asset} = ${fmt(Math.round(r.amountRub*100))}.`);
      const w = tg();
      const link = r.miniAppUrl || r.payUrl;
      if (link) { try { w?.openTelegramLink?.(link) || w?.openLink?.(link); } catch { window.open(link, '_blank'); } }
      haptic('success');
    } catch(e:any){ setErr(e.message); haptic('error'); } finally { setBusy(false); }
  };
  const checkDeposit = async () => {
    if (!lastInv?.invoiceId) return;
    setBusy(true); setErr(null); haptic('light');
    try {
      const r = await api<any>('/api/wallet/deposit/check', { method:'POST', body: JSON.stringify({ provider: lastInv.provider || provider, invoiceId: lastInv.invoiceId }) });
      if (r.status === 'paid') { setMsg('Deposit credited.'); await refreshMe(); haptic('success'); }
      else { setMsg(`Status: ${r.status || 'pending'}.`); haptic('light'); }
    } catch(e:any){ setErr(e.message); haptic('error'); } finally { setBusy(false); }
  };

  const submitTon = async () => {
    setBusy(true); setErr(null); setMsg(null); haptic('medium');
    try {
      const r = await api<any>('/api/wallet/deposit/ton/submit', { method:'POST', body: JSON.stringify({ txHash, amountCrypto: tonAmount }) });
      setMsg(r.message || `Submitted. Credited amount: ${fmt(Math.round((r.amountRub||0)*100))}.`); setTxHash(''); haptic('success');
    } catch(e:any){ setErr(e.message); haptic('error'); } finally { setBusy(false); }
  };

  const withdraw = async () => {
    setBusy(true); setErr(null); setMsg(null); haptic('medium');
    try {
      const r = await api<any>('/api/wallet/withdraw', { method:'POST', body: JSON.stringify({ amountRub: wdRub, currency: wdCurrency, network: wdNetwork, address: wdAddress, provider: wdProvider }) });
      onBalance(r.balanceKopecks); setMsg(r.auto ? `Withdrawal #${r.withdrawalId} sent: ${r.cryptoAmount} ${r.asset}.` : `Withdrawal #${r.withdrawalId} created: ${r.cryptoAmount} ${r.asset}. Status: pending review.`); setWdAddress(''); haptic('success');
    } catch(e:any){ setErr(e.message); haptic('error'); } finally { setBusy(false); }
  };

  return (
    <div>
      <div className="card">
        <h2>{t('wallet')}</h2>
        <p className="muted">{t("wallet_desc")}</p>
        {err && <div className="error">{err}</div>}
        {msg && <div className="success">{msg}</div>}
      </div>

      <div className="card">
        <h3>{t('deposit')} (Crypto Pay / xRocket)</h3>
        {!cfg?.cryptobotEnabled && !cfg?.xrocketEnabled && <div className="notice">Crypto Pay / xRocket not available right now.</div>}
        <div className="split">
          <div className="field"><label>{t("provider")}</label>
            <select className="input" value={provider} onChange={e=>{ haptic('selection'); setProvider(e.target.value as any); }}>
              {cfg?.cryptobotEnabled && <option value="cryptobot">Crypto Pay (@CryptoBot)</option>}
              {cfg?.xrocketEnabled && <option value="xrocket">xRocket Pay (@xRocket)</option>}
            </select>
          </div>
          <div className="field"><label>{t("asset")}</label><select className="input" value={asset} onChange={e=>setAsset(e.target.value)}>{(cfg?.supportedAssets||['USDT','TON','BTC','ETH','LTC','USDC']).map((a:string)=><option key={a} value={a}>{a}</option>)}</select></div>
        </div>
        <div className="field"><label>{t("amount_rub")}</label><input className="input num" type="number" min="100" step="50" value={amountRub} onChange={e=>setAmountRub(Number(e.target.value))} /></div>
        <div className="notice" style={{marginBottom:10}}>
          {rate>0 ? <>Rate: 1 {asset} = <span className="num">{rate.toLocaleString('ru-RU')}</span> RUB. You pay: <b className="num">{cryptoAmount.toFixed(['BTC','ETH'].includes(asset)?8:['TON','LTC'].includes(asset)?4:2)} {asset}</b></> : t('loading_rate')}
        </div>
        <div className="row">
          <button className="btn block" disabled={busy || (provider==='cryptobot' && !cfg?.cryptobotEnabled) || (provider==='xrocket' && !cfg?.xrocketEnabled)} onClick={depositCreate}>{t('deposit')}</button>
          <button className="btn secondary" disabled={busy || !lastInv?.invoiceId} onClick={checkDeposit}>{t("check_status")}</button>
        </div>
        {payUrl && <div className="notice" style={{marginTop:10}}>Payment link: <a href={payUrl} target="_blank" rel="noreferrer">{payUrl}</a></div>}
      </div>

<div className="card">
        <h3>{t('withdraw')}</h3>
        <p className="muted small">Minimum depends on the asset. Crypto Pay/xRocket can send automatically. Manual requests are reviewed by admin.</p>
        <div className="split">
          <div className="field"><label>{t("amount_rub")}</label><input className="input num" type="number" min="500" step="100" value={wdRub} onChange={e=>setWdRub(Number(e.target.value))} /></div>
          <div className="field"><label>{t("asset")}</label><select className="input" value={wdCurrency} onChange={e=>setWdCurrency(e.target.value)}>{(cfg?.supportedAssets||['USDT','TON','BTC','ETH','LTC','USDC']).map((a:string)=><option key={a} value={a}>{a}</option>)}</select></div>
        </div>
        <div className="split">
          <div className="field"><label>{t('method')}</label>
            <select className="input" value={wdProvider} onChange={e=>setWdProvider(e.target.value as any)}>
              {cfg?.cryptobotEnabled && <option value="cryptobot">Crypto Pay (to @CryptoBot)</option>}
              {cfg?.xrocketEnabled && <option value="xrocket">xRocket (to @xRocket)</option>}
              
            </select>
          </div>
          <div className="field"><label>{t('network')}</label><select className="input" value={wdNetwork} onChange={e=>setWdNetwork(e.target.value)}>{(cfg?.networks||['TON','TRC20','BTC','ETH','BEP20','ERC20']).map((n:string)=><option key={n} value={n}>{n}</option>)}</select></div>
        </div>
        
        <div className="notice" style={{marginBottom:10}}>{t('sent_to_telegram').replace('{provider}', wdProvider === 'cryptobot' ? 'CryptoBot' : 'xRocket')}</div>
        <div className="notice" style={{marginBottom:10}}>
          {wdRate>0 ? <>{t('rate_label')}: 1 {wdCurrency} = <span className="num">{wdRate.toLocaleString('ru-RU')}</span> RUB. {t('you_pay')}: <b className="num">{wdCrypto.toFixed(['BTC','ETH'].includes(wdCurrency)?8:['TON','LTC'].includes(wdCurrency)?4:2)} {wdCurrency}</b></> : t('loading_rate')}
        </div>
        <button className="btn bad block" disabled={busy} onClick={withdraw}>{t('withdraw')}</button>
      </div>
    </div>
  );
}

function BonusesTab({ t }: { t:(k:string)=>string }) {
  const [ref, setRef] = useState<any>(null);
  const [promo, setPromo] = useState('');
  const [msg, setMsg] = useState<string|null>(null);
  const [err, setErr] = useState<string|null>(null);
  const [contests, setContests] = useState<any[]>([]);
  useEffect(()=>{ (async()=>{ try{ setRef(await api('/api/referrals')); } catch{} try{ const c=await api<any>('/api/contests'); setContests(c.contests||[]);} catch{} })(); }, []);
  const redeem = async () => {
    setErr(null); setMsg(null); haptic('medium');
    try { const r = await api<any>('/api/promo/redeem', { method:'POST', body: JSON.stringify({ code: promo }) }); setMsg(`Promo: +${fmt(r.bonusKopecks)}`); haptic('success'); }
    catch(e:any){ setErr(e.message); haptic('error'); }
  };
  const copy = async () => {
    const link = ref?.link || '';
    try { await navigator.clipboard.writeText(link); setMsg('Copied.'); haptic('success'); } catch { setMsg(link); }
  };
  const joinContest = async (contestId:number) => { setErr(null); setMsg(null); haptic('light'); try { await api('/api/contests/join',{method:'POST', body: JSON.stringify({contestId})}); setMsg(`Joined #${contestId}`); haptic('success'); } catch(e:any){ setErr(e.message); haptic('error');} };
  return (
    <div>
      <div className="card">
        <h2>{t('bonuses')}</h2>
        {err && <div className="error">{err}</div>}
        {msg && <div className="success">{msg}</div>}
        <div className="stat" style={{marginBottom:12}}>
          <div className="k">{t('ref_link')}</div>
          <div className="v" style={{fontSize:13, wordBreak:'break-all', fontFamily:'Inter, sans-serif'}}>{ref?.link || '...'}</div>
        </div>
        <div className="row">
          <button className="btn" onClick={copy}>{t('copy_link')}</button>
          <div className="muted small">Referrals: <span className="num">{ref?.count ?? 0}</span> | Earned: <span className="num">{fmt(ref?.bonusKopecks ?? 0)}</span></div>
        </div>
      </div>
      <div className="card">
        <h3>{t('contests')}</h3>
        <div className="list">
          {contests.length===0 && <div className="muted small">{t('no_contests')}</div>}
          {contests.map((c:any)=>(<div className="list-item" key={c.id}><span><b>#{c.id} {c.title}</b> <span className="muted small">{c.status} | {fmt(c.prize_kopecks||0)}</span></span><button className="btn secondary" onClick={()=>joinContest(c.id)}>{t('join')}</button></div>))}
        </div>
      </div>
      <div className="card">
        <h3>{t('promo')}</h3>
        <div className="row">
          <input className="input" style={{flex:1}} value={promo} onChange={e=>setPromo(e.target.value)} placeholder="PROMO" />
          <button className="btn" onClick={redeem}>{t('redeem')}</button>
        </div>
      </div>
    </div>
  );
}

function ProfileTab({ user, refreshMe, t, lang }: { user:User|null; refreshMe:()=>Promise<void>; t:(k:string)=>string; lang:'en'|'ru' }) {
  const [bets, setBets] = useState<any[]>([]);
  const [txs, setTxs] = useState<any[]>([]);
  const [msg,setMsg]=useState<string|null>(null);
  const [err,setErr]=useState<string|null>(null);
  useEffect(()=>{ (async()=>{
    try { const b = await api<any>('/api/bets'); setBets(b.bets||[]); } catch {}
    try { const tr = await api<any>('/api/transactions'); setTxs(tr.transactions||[]); } catch {}
  })(); }, []);
  const selfExclude = async (hours:number)=>{ setErr(null); setMsg(null); haptic('heavy'); try { const r=await api<any>('/api/responsible/self-exclude',{method:'POST', body: JSON.stringify({hours})}); setMsg(`${t('excluded')}: ${r.excludedUntil}`); await refreshMe(); haptic('success'); } catch(e:any){ setErr(e.message); haptic('error'); } };
  const maskedPhone = user?.phoneLinked && user?.phoneNumber ? user.phoneNumber : (lang==='ru' ? 'Не привязан' : 'Not linked');

  return (
    <div>
      <div className="card">
        <h2>{t('profile_title')}</h2>
        {err && <div className="error">{err}</div>}
        {msg && <div className="success">{msg}</div>}
        <div className="split">
          <div className="stat"><div className="k">Telegram</div><div className="v" style={{fontSize:16}}>@{user?.username || user?.telegramId}</div></div>
          <div className="stat"><div className="k">{t('balance')}</div><div className="v">{fmt(user?.balanceKopecks||0)}</div></div>
        </div>
        <div className="row" style={{marginTop:10}}>
          <span className={user?.isVerified ? 'pill good':'pill bad'}>{user?.isVerified ? (lang==='ru' ? '✅ Аккаунт подтверждён' : '✅ Account verified') : (lang==='ru' ? 'Не подтверждён' : 'Not verified')}</span>
          <span className={user?.termsAccepted ? 'pill good':'pill bad'}>{user?.termsAccepted ? (lang==='ru' ? 'Правила приняты' : 'Terms accepted') : (lang==='ru' ? 'Правила не приняты' : 'Terms pending')}</span>
        </div>
        <div className="list" style={{marginTop:12}}>
          <div className="list-item"><span className="muted">ID</span><span className="num">{user?.telegramId}</span></div>
          <div className="list-item"><span className="muted">{lang==='ru' ? 'Телефон' : 'Phone'}</span><span className="num">{maskedPhone}</span></div>
          <div className="list-item"><span className="muted">{lang==='ru' ? 'Имя' : 'Name'}</span><span>{user?.fullName || '-'}</span></div>
          <div className="list-item"><span className="muted">{lang==='ru' ? 'Страна' : 'Country'}</span><span>{user?.countryCode || '-'}</span></div>
        </div>
        {!user?.isVerified && (
          <div className="notice" style={{marginTop:12}}>
            {lang==='ru' ? 'Регистрация и подтверждение номера выполняются в Telegram-боте. Откройте бота и следуйте шагам.' : 'Registration and phone verification are completed in the Telegram bot. Open the bot and follow the steps.'}
          </div>
        )}
      </div>

      <div className="card">
        <h3>{t('responsible')}</h3>
        <p className="muted small">{t('responsible_desc')}</p>
        <div className="row">
          <button className="btn secondary" onClick={()=>selfExclude(24)}>24h</button>
          <button className="btn secondary" onClick={()=>selfExclude(24*7)}>7d</button>
          <button className="btn secondary" onClick={()=>selfExclude(24*30)}>30d</button>
        </div>
      </div>

      <div className="card">
        <h3>{t('recent_bets')}</h3>
        <div className="list">
          {bets.length===0 && <div className="muted">{t('no_bets')}</div>}
          {bets.map((b:any)=>(
            <div className="list-item" key={b.id}>
              <span><b>{b.game}</b> <span className="muted small">{new Date(b.created_at).toLocaleString()}</span></span>
              <span className="muted num">{fmt(b.bet_kopecks)}</span>
              <span className={b.profit_kopecks>=0?'pill good num':'pill bad num'}>{b.profit_kopecks>=0?'+':''}{fmt(b.profit_kopecks)}</span>
            </div>
          ))}
        </div>
      </div>
      <div className="card">
        <h3>{t('transactions')}</h3>
        <div className="list">
          {txs.length===0 && <div className="muted">{t('no_tx')}</div>}
          {txs.map((tr:any)=>(
            <div className="list-item" key={tr.id}>
              <span><b>{tr.type}</b> <span className="muted small">{tr.status}</span></span>
              <span className={tr.amount_kopecks>=0?'pill good num':'pill bad num'}>{tr.amount_kopecks>=0?'+':''}{fmt(tr.amount_kopecks)}</span>
            </div>
          ))}
        </div>
      </div>
    </div>
  );
}

function LegalTab({ t }: { t:(k:string)=>string }) {
  return (
    <div className="card">
      <h2>{t('legal_title')}</h2>
      <h3>Terms</h3>
      <p className="muted small">18+ only. You are responsible for local law compliance. Restricted jurisdictions include US, UK, FR, NL, DE, ES, AT, AU, KP, IR, SY, AF, MM, CU and any territory where online gambling is prohibited. Bets are final after server acceptance. Withdrawals may require verification and AML review.</p>
      <h3>Privacy</h3>
      <p className="muted small">We store Telegram ID, username, phone number, bet and transaction history, and technical logs for security and fraud prevention. Personal data is not sold. Secrets are stored in environment variables.</p>
      <h3>AML and Soft-KYC</h3>
      <p className="muted small">Basic level uses Telegram account, phone confirmation, and a 6-digit bot code. Administration may request extra checks for fraud or AML risk. Suspicious withdrawals can be delayed for manual review.</p>
      <h3>Responsible gaming</h3>
      <p className="muted small">Use self-exclusion (24h, 7d, 30d) in Profile. If gambling causes harm, contact local professional support.</p>
      <h3>Fairness</h3>
      <p className="muted small">Game results use server-side CSPRNG (crypto.getRandomValues). Crash rounds use a server seed hash published before the round and revealed after settlement.</p>
    </div>
  );
}

function AdminTab({ t }: { t:(k:string)=>string }) {
  const [stats, setStats] = useState<any>(null);
  const [msg, setMsg] = useState<string|null>(null);
  const [err, setErr] = useState<string|null>(null);
  const [promo, setPromo] = useState({ code:'WELCOME10', bonusRub:1000, usesLeft:100 });
  const [adj, setAdj] = useState({ telegramId:'', deltaRub:1000 });
  const [broadcast, setBroadcast] = useState('');
  const [lookup, setLookup] = useState('');
  const [found, setFound] = useState<any>(null);
  const [contest, setContest] = useState({ title:'Daily wager race', prizeRub:1000, type:'wager_race', endsAt:'' } as any);

  const load = async () => { try { const r = await api<any>('/api/admin/stats'); setStats(r.stats); } catch(e:any){ setErr(e.message); } };
  useEffect(()=>{ load(); }, []);

  const createPromo = async () => { setErr(null); setMsg(null); haptic('medium'); try { await api('/api/admin/promo/create', { method:'POST', body: JSON.stringify({ code: promo.code, bonusRub: (promo as any).bonusRub, usesLeft: promo.usesLeft }) }); setMsg('Promo created.'); haptic('success'); } catch(e:any){ setErr(e.message); haptic('error'); } };
  const adjust = async () => { setErr(null); setMsg(null); haptic('medium'); try { const r = await api<any>('/api/admin/adjust-balance', { method:'POST', body: JSON.stringify({ telegramId: (adj as any).telegramId, deltaRub: (adj as any).deltaRub }) }); setMsg(`Balance: ${fmt(r.balanceKopecks)}`); haptic('success'); } catch(e:any){ setErr(e.message); haptic('error'); } };
  const sendBroadcast = async () => { setErr(null); setMsg(null); haptic('heavy'); try { const r = await api<any>('/api/admin/broadcast', { method:'POST', body: JSON.stringify({ text: broadcast }) }); setMsg(`Sent: ${r.sent}, failed: ${r.failed}`); haptic('success'); } catch(e:any){ setErr(e.message); haptic('error'); } };
  const findUser = async () => { setErr(null); setMsg(null); try { const r = await api<any>('/api/admin/user?q='+encodeURIComponent(lookup)); setFound(r); setMsg('Found.'); } catch(e:any){ setErr(e.message); setFound(null);} };
  const annulRef = async () => { if(!found?.user?.telegramId) return; setErr(null); setMsg(null); try { const r = await api<any>('/api/admin/annul-referral', { method:'POST', body: JSON.stringify({ telegramId: found.user.telegramId }) }); setMsg(`Annulled. Bonus: ${r.annulledBonusKopecks} kopecks`); await findUser(); } catch(e:any){ setErr(e.message);} };
  const createContest = async () => { setErr(null); setMsg(null); try { await api('/api/admin/contests/create', { method:'POST', body: JSON.stringify({ ...contest, endsAt: contest.endsAt || new Date(Date.now()+24*3600*1000).toISOString() }) }); setMsg('Contest created.'); } catch(e:any){ setErr(e.message);} };
  const finishContest = async () => { setErr(null); setMsg(null); const id = Number(prompt('Contest ID to finish?')||0); if(!id) return; try { const r=await api<any>('/api/admin/contests/finish', { method:'POST', body: JSON.stringify({ contestId:id }) }); setMsg(`Finished. Winner: ${r.winnerUserId||'none'}`);} catch(e:any){ setErr(e.message);} };

  return (
    <div>
      <div className="card">
        <h2>{t('admin')}</h2>
        {err && <div className="error">{err}</div>}
        {msg && <div className="success">{msg}</div>}
        {stats && (
          <div className="grid" style={{gridTemplateColumns:'repeat(auto-fit,minmax(140px,1fr))'}}>
            <div className="stat"><div className="k">Users</div><div className="v">{stats.users}</div></div>
            <div className="stat"><div className="k">Bets</div><div className="v">{stats.bets}</div></div>
            <div className="stat"><div className="k">Wagered</div><div className="v">{fmt(stats.wageredKopecks)}</div></div>
            <div className="stat"><div className="k">GGR</div><div className="v">{fmt(stats.ggrKopecks)}</div></div>
            <div className="stat"><div className="k">Deposits</div><div className="v">{fmt(stats.depositsKopecks)}</div></div>
            <div className="stat"><div className="k">Withdrawals</div><div className="v">{fmt(stats.withdrawalsKopecks)}</div></div>
          </div>
        )}
        <button className="btn secondary" style={{marginTop:10}} onClick={load}>{t('refresh')}</button>
      </div>
      <div className="card">
        <h3>{t('create_promo')}</h3>
        <div className="split">
          <div className="field"><label>Code</label><input className="input" value={promo.code} onChange={e=>setPromo({...promo, code:e.target.value})} /></div>
          <div className="field"><label>Bonus (RUB)</label><input className="input num" type="number" value={(promo as any).bonusRub} onChange={e=>setPromo({...promo, bonusRub:Number(e.target.value)})} /></div>
        </div>
        <div className="field"><label>Uses</label><input className="input num" type="number" value={promo.usesLeft} onChange={e=>setPromo({...promo, usesLeft:Number(e.target.value)})} /></div>
        <button className="btn" onClick={createPromo}>{t('create_promo')}</button>
      </div>
      <div className="card">
        <h3>{t('adjust_balance')}</h3>
        <div className="split">
          <div className="field"><label>User Telegram ID</label><input className="input" value={adj.telegramId} onChange={e=>setAdj({...adj, telegramId:e.target.value})} /></div>
          <div className="field"><label>Delta (RUB)</label><input className="input num" type="number" value={(adj as any).deltaRub} onChange={e=>setAdj({...adj, deltaRub:Number(e.target.value)})} /></div>
        </div>
        <button className="btn" onClick={adjust}>{t('apply')}</button>
      </div>
      <div className="card">
        <h3>Find user</h3>
        <div className="row">
          <input className="input" style={{flex:1}} value={lookup} onChange={e=>setLookup(e.target.value)} placeholder="Telegram ID or @username" />
          <button className="btn" onClick={findUser}>{t('find')}</button>
        </div>
        {found && <div className="notice" style={{marginTop:10}}>ID: {found.user.telegramId} @{found.user.username||''} | Balance: <span className="num">{fmt(found.raw?.balanceKopecks||0)}</span> | Ref bonus: <span className="num">{fmt(found.raw?.refBonusKopecks||0)}</span> | Referrals: <span className="num">{found.raw?.referrals||0}</span></div>}
        <div className="row" style={{marginTop:10}}><button className="btn bad" onClick={annulRef} disabled={!found}>Annul referral</button></div>
      </div>
      <div className="card">
        <h3>Contests</h3>
        <div className="split">
          <div className="field"><label>Title</label><input className="input" value={contest.title} onChange={e=>setContest({...contest,title:e.target.value})} /></div>
          <div className="field"><label>Prize (RUB)</label><input className="input num" type="number" value={contest.prizeRub} onChange={e=>setContest({...contest,prizeRub:Number(e.target.value)})} /></div>
        </div>
        <div className="field"><label>Ends at (ISO)</label><input className="input" value={contest.endsAt} onChange={e=>setContest({...contest,endsAt:e.target.value})} placeholder="2026-12-21T00:00:00Z" /></div>
        <div className="row"><button className="btn" onClick={createContest}>Create</button><button className="btn secondary" onClick={finishContest}>Finish by ID</button></div>
      </div>
      <div className="card">
        <h3>Broadcast</h3>
        <div className="field"><label>Message</label><textarea className="input" rows={4} value={broadcast} onChange={e=>setBroadcast(e.target.value)} /></div>
        <button className="btn bad" onClick={sendBroadcast}>{t('send_broadcast')}</button>
        <p className="muted small">Server rate limit: 20 messages/sec.</p>
      </div>
    </div>
  );
}
