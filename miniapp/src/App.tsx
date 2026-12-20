import React, { useEffect, useRef, useState } from 'react';
import { api, getTg } from './api';
import en from './i18n/en.json';
import ru from './i18n/ru.json';

type User = { id:number; telegramId:string; username?:string; firstName?:string; balanceKopecks:number; refCode:string; isAdmin:boolean; languageCode?:string; fullName?:string; birthDate?:string; countryCode?:string; phoneLinked?:boolean; isVerified?:boolean; termsAccepted?:boolean; excludedUntil?:string|null };
type Tab = 'games'|'wallet'|'bonuses'|'profile'|'admin'|'legal';

const I18N: Record<string, Record<string,string>> = { en: en as any, ru: ru as any };
const tg = () => getTg();
const fmt = (kopecks:number) => `${(kopecks/100).toLocaleString('ru-RU', { minimumFractionDigits: 2, maximumFractionDigits: 2 })} \u20BD`;

function haptic(kind: 'light'|'medium'|'heavy'|'rigid'|'soft'|'selection'|'success'|'warning'|'error') {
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
  const t = (k:string) => (I18N[lang] && I18N[lang][k]) || (I18N.en as any)[k] || k;
  const setLanguage = async (l:'en'|'ru') => { haptic('selection'); setLang(l); localStorage.setItem('lang', l); try { await api('/api/user/language', {method:'POST', body: JSON.stringify({languageCode:l})}); } catch {} };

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

      {!loading && (
        <>
          <div className="tabs">
            {([
              ['games', t('games')],
              ['wallet', t('wallet')],
              ['bonuses', t('bonuses')],
              ['profile', t('profile')],
              ['legal', t('legal')],
              ...(user?.isAdmin ? [['admin', t('admin')]] as [Tab,string][] : []),
            ] as [Tab,string][]).map(([k,label]) => (
              <button key={k} className={`tab ${tab===k?'active':''}`} onClick={()=>switchTab(k)}>{label}</button>
            ))}
          </div>

          {tab==='games' && <GamesTab onBalance={onBalance} activeGame={activeGame} setActiveGame={setActiveGame} t={t} />}
          {tab==='wallet' && <WalletTab user={user} onBalance={onBalance} refreshMe={refreshMe} t={t} />}
          {tab==='bonuses' && <BonusesTab t={t} />}
          {tab==='profile' && <ProfileTab user={user} refreshMe={refreshMe} t={t} />}
          {tab==='legal' && <LegalTab t={t} />}
          {tab==='admin' && user?.isAdmin && <AdminTab t={t} />}
        </>
      )}

      <div className="footer-note">{t('footer')}</div>
    </div>
  );
}

function GamesTab({ onBalance, activeGame, setActiveGame, t }: { onBalance:(n:number)=>void; activeGame:string|null; setActiveGame:(g:string|null)=>void; t:(k:string)=>string }) {
  const [feed, setFeed] = useState<any[]>([]);
  useEffect(()=>{ (async()=>{ try{ const r=await api<any>('/api/feed/recent'); setFeed(r.items||[]);} catch{} })(); }, [activeGame]);
  const games = [
    { id:'crash', icon:'\u{1F680}', name:'Crash', desc: langDesc(t,'crash') },
    { id:'slots', icon:'\u{1F3B0}', name:'Slots', desc: langDesc(t,'slots') },
    { id:'dice', icon:'\u{1F3B2}', name:'Dice', desc: langDesc(t,'dice') },
    { id:'coinflip', icon:'\u{1FA99}', name:'Coin Flip', desc: langDesc(t,'coinflip') },
    { id:'mines', icon:'\u{1F4A3}', name:'Mines', desc: langDesc(t,'mines') },
    { id:'roulette', icon:'\u{1F3A1}', name:'Roulette', desc: langDesc(t,'roulette') },
    { id:'blackjack', icon:'\u{1F0CF}', name:'Blackjack', desc: langDesc(t,'blackjack') },
    { id:'plinko', icon:'\u{1F7E3}', name:'Plinko', desc: langDesc(t,'plinko') },
  ];
  if (activeGame) {
    return (
      <div>
        <button className="btn secondary" style={{marginBottom:12}} onClick={()=>{ haptic('selection'); setActiveGame(null); }}>{t('back')}</button>
        {activeGame==='crash' && <CrashGame onBalance={onBalance} t={t} />}
        {activeGame==='slots' && <SlotsGame onBalance={onBalance} t={t} />}
        {activeGame==='dice' && <DiceGame onBalance={onBalance} t={t} />}
        {activeGame==='coinflip' && <CoinFlipGame onBalance={onBalance} t={t} />}
        {activeGame==='mines' && <MinesGame onBalance={onBalance} t={t} />}
        {activeGame==='roulette' && <RouletteGame onBalance={onBalance} t={t} />}
        {activeGame==='blackjack' && <BlackjackGame onBalance={onBalance} t={t} />}
        {activeGame==='plinko' && <PlinkoGame onBalance={onBalance} t={t} />}
        {activeGame==='rps' && <RpsGame onBalance={onBalance} t={t} />}
        {activeGame==='wheel' && <WheelGame onBalance={onBalance} t={t} />}
        {activeGame==='emoji_dice' && <EmojiGame kind='dice' icon='\u{1F3B2}' title='Emoji Dice' onBalance={onBalance} t={t} />}
        {activeGame==='emoji_darts' && <EmojiGame kind='darts' icon='\u{1F3AF}' title='Darts' onBalance={onBalance} t={t} />}
        {activeGame==='emoji_bowling' && <EmojiGame kind='bowling' icon='\u{1F3B3}' title='Bowling' onBalance={onBalance} t={t} />}
        {activeGame==='emoji_football' && <EmojiGame kind='football' icon='\u26BD' title='Football' onBalance={onBalance} t={t} />}
        {activeGame==='emoji_basketball' && <EmojiGame kind='basketball' icon='\u{1F3C0}' title='Basketball' onBalance={onBalance} t={t} />}
      </div>
    );
  }
  return (
    <div>
      <div className="card">
        <h2>{t('choose_game')}</h2>
        <p className="muted">{t('games_sub')}</p>
      </div>
      <div className="grid games">
        {games.map(g => (
          <div key={g.id} className="game-card" onClick={()=>{ haptic('light'); setActiveGame(g.id); }}>
            <div className="icon">{g.icon}</div>
            <div className="name">{g.name}</div>
            <div className="desc">{g.desc}</div>
          </div>
        ))}
      </div>
      <div className="card" style={{marginTop:12}}>
        <h3>{t('how_to_play')}</h3>
        <p className="muted small">Crash: cash out before the crash. Mines: 3-24 mines, cash out after any safe tile. Plinko: 8-12 rows, RTP 96%. RPS: 47% win x2, 4% draw x1, 49% lose. Wheel 1/2/3: 32% win x3. Emoji Dice: 4-6 pays x1.94. Darts/Bowling: 5-6 pays x2.9. Football/Basketball: 4-5 pays x2.4.</p>
      </div>
      <div className="card" style={{marginTop:12}}>
        <h3>{t('live_wins')}</h3>
        <div className="list">
          {feed.length===0 && <div className="muted small">{t('no_wins')}</div>}
          {feed.slice(0,10).map((f:any,i:number)=>(
            <div className="list-item" key={i}>
              <span><b>{f.username || f.first_name || 'Player'}</b> <span className="muted small">{f.game}</span></span>
              <span className="pill good num">+{fmt((f.payout_kopecks||0)-(f.bet_kopecks||0))}</span>
            </div>
          ))}
        </div>
      </div>
    </div>
  );
}

function langDesc(t:(k:string)=>string, id:string) {
  const ru = (I18N.ru as any);
  const isRu = t('games') === ru.games;
  const map: Record<string,[string,string]> = {
    crash: ['Cash out before the crash', 'Заберите ставку до краша'],
    slots: ['3 reels, fixed payouts', '3 барабана, фиксированные выплаты'],
    dice: ['Over, under, or exact', 'Больше, меньше или точное число'],
    coinflip: ['Heads or tails, 1.98x', 'Орёл или решка, 1.98x'],
    mines: ['Open safe tiles, avoid mines', 'Открывайте безопасные клетки'],
    roulette: ['European roulette, 0-36', 'Европейская рулетка, 0-36'],
    blackjack: ['Beat the dealer to 21', 'Наберите больше дилера, до 21'],
    plinko: ['Drop a ball, 8-12 rows', 'Бросьте шар, 8-12 рядов'],
  };
  const v = map[id] || ['',''];
  return isRu ? v[1] : v[0];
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
  const [bet, setBet] = useState(100);
  const [reels, setReels] = useState<string[]>(['\u{1F352}','\u{1F34B}','\u{1F514}']);
  const [msg, setMsg] = useState<string|null>(null);
  const [err, setErr] = useState<string|null>(null);
  const [busy, setBusy] = useState(false);
  const spin = async () => {
    setBusy(true); setErr(null); setMsg(null); haptic('medium');
    try {
      const r = await api<any>('/api/games/slots/spin', { method:'POST', body: JSON.stringify({ betRub: bet }) });
      setReels(r.result.outcome.reels.map((x:any)=>x.icon));
      onBalance(r.balanceKopecks);
      if (r.result.payoutKopecks > 0) { setMsg(`${langMsg(t,'you_won')}: ${fmt(r.result.payoutKopecks)} (${r.result.multiplier}x)`); haptic('success'); }
      else { setMsg(langMsg(t,'no_win')); haptic('light'); }
    } catch(e:any){ setErr(e.message); haptic('error'); } finally { setBusy(false); }
  };
  return (
    <div className="card">
      <h2>Slots</h2>
      <div className="slots-reels">{reels.map((r,i)=><div className={`reel ${busy?'spinning':''}`} key={i}>{r}</div>)}</div>
      {err && <div className="error">{err}</div>}
      {msg && <div className={msg.includes(fmt(0).slice(-1)) || msg.startsWith('Win') || msg.startsWith('Выигрыш') ? 'success':'notice'}>{msg}</div>}
      <BetInput value={bet} onChange={setBet} t={t} />
      <button className="btn block" disabled={busy} onClick={spin}>{busy?'...' : t('spin')}</button>
      <p className="muted small" style={{marginTop:10}}>RTP 95%. 3 matching symbols pay 3x-20x. Two cherries pay 1.5x.</p>
    </div>
  );
}

function DiceGame({ onBalance, t }: { onBalance:(n:number)=>void; t:(k:string)=>string }) {
  const [bet, setBet] = useState(100);
  const [mode, setMode] = useState<'over'|'under'|'exact'>('over');
  const [target, setTarget] = useState(3);
  const [res, setRes] = useState<any>(null);
  const [err, setErr] = useState<string|null>(null);
  const [busy, setBusy] = useState(false);
  const play = async () => {
    setBusy(true); setErr(null); haptic('medium');
    try {
      const r = await api<any>('/api/games/dice/play', { method:'POST', body: JSON.stringify({ betRub: bet, mode, target }) });
      setRes(r.result); onBalance(r.balanceKopecks);
      if (r.result.payoutKopecks>0) haptic('success'); else haptic('light');
    } catch(e:any){ setErr(e.message); haptic('error'); } finally { setBusy(false); }
  };
  return (
    <div className="card">
      <h2>Dice</h2>
      <div className="big-result">{res ? `\u{1F3B2} ${res.outcome.roll}` : '\u{1F3B2}'}</div>
      {res && <div className={res.payoutKopecks>0?'success':'notice'}>{res.payoutKopecks>0 ? `${langMsg(t,'you_won')}: ${fmt(res.payoutKopecks)} (${res.multiplier}x)` : `${langMsg(t,'you_lost')}. ${res.outcome.roll}`}</div>}
      {err && <div className="error">{err}</div>}
      <div className="split">
        <div className="field">
          <label>Mode</label>
          <select className="input" value={mode} onChange={e=>{ haptic('selection'); setMode(e.target.value as any); }}>
            <option value="over">Over</option>
            <option value="under">Under</option>
            <option value="exact">Exact</option>
          </select>
        </div>
        <div className="field">
          <label>Target (1-6)</label>
          <input className="input num" type="number" min={1} max={6} value={target} onChange={e=>setTarget(Number(e.target.value))} />
        </div>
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
  const [betType, setBetType] = useState('red');
  const [number, setNumber] = useState(7);
  const [dozen, setDozen] = useState(1);
  const [res, setRes] = useState<any>(null);
  const [err, setErr] = useState<string|null>(null);
  const [busy, setBusy] = useState(false);
  const spin = async () => {
    setBusy(true); setErr(null); haptic('medium');
    try {
      let betObj:any = { type: betType };
      if (betType === 'number') betObj = { type:'number', value: Number(number) };
      if (betType === 'dozen') betObj = { type:'dozen', value: Number(dozen) };
      const r = await api<any>('/api/games/roulette/spin', { method:'POST', body: JSON.stringify({ betRub: bet, bet: betObj }) });
      setRes(r.result); onBalance(r.balanceKopecks);
      if (r.result.payoutKopecks>0) haptic('success'); else haptic('light');
    } catch(e:any){ setErr(e.message); haptic('error'); } finally { setBusy(false); }
  };
  return (
    <div className="card">
      <h2>Roulette</h2>
      <div className="big-result num">{res ? res.outcome.roll : '0'}</div>
      {res && <div className={res.payoutKopecks>0?'success':'notice'}>
        {String(res.outcome.color).toUpperCase()} {res.outcome.roll} - {res.payoutKopecks>0 ? `${langMsg(t,'you_won')}: ${fmt(res.payoutKopecks)} (${res.multiplier}x)` : langMsg(t,'you_lost')}
      </div>}
      {err && <div className="error">{err}</div>}
      <div className="split">
        <div className="field">
          <label>Bet type</label>
          <select className="input" value={betType} onChange={e=>{ haptic('selection'); setBetType(e.target.value); }}>
            <option value="red">Red</option>
            <option value="black">Black</option>
            <option value="even">Even</option>
            <option value="odd">Odd</option>
            <option value="low">Low (1-18)</option>
            <option value="high">High (19-36)</option>
            <option value="dozen">Dozen</option>
            <option value="number">Straight number</option>
          </select>
        </div>
        {betType==='number' && <div className="field"><label>Number (0-36)</label><input className="input num" type="number" min={0} max={36} value={number} onChange={e=>setNumber(Number(e.target.value))} /></div>}
        {betType==='dozen' && <div className="field"><label>Dozen</label><select className="input" value={dozen} onChange={e=>setDozen(Number(e.target.value))}><option value={1}>1st (1-12)</option><option value={2}>2nd (13-24)</option><option value={3}>3rd (25-36)</option></select></div>}
      </div>
      <BetInput value={bet} onChange={setBet} t={t} />
      <button className="btn block" disabled={busy} onClick={spin}>{busy?'...' : t('spin')}</button>
      <p className="muted small" style={{marginTop:10}}>European roulette (single zero). Straight number pays 35:1.</p>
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
      if (r.hitMine) { setBoom(i); setOver(true); setMineSet(r.mines || []); setMsg('Boom.'); haptic('error'); }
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
      {msg && <div className={msg.includes('Boom')?'error':'success'}>{msg}</div>}
      <div className="row" style={{justifyContent:'space-between', marginBottom:8}}>
        <span className="muted">Mines: <b style={{color:'white'}} className="num">{minesCount}</b></span>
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
          <label>Mines (2-24)</label>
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
  const [roundId, setRoundId] = useState<number|null>(null);
  const [state, setState] = useState<any>(null);
  const [err, setErr] = useState<string|null>(null);
  const [busy, setBusy] = useState(false);

  const start = async () => {
    setBusy(true); setErr(null); haptic('medium');
    try {
      const r = await api<any>('/api/games/blackjack/start', { method:'POST', body: JSON.stringify({ betRub: bet }) });
      setRoundId(r.roundId); setState(r.state); onBalance(r.balanceKopecks); haptic('light');
    } catch(e:any){ setErr(e.message); haptic('error'); } finally { setBusy(false); }
  };
  const act = async (action:'hit'|'stand'|'double') => {
    if (!roundId) return;
    setBusy(true); setErr(null); haptic('light');
    try {
      const r = await api<any>(`/api/games/blackjack/${action}`, { method:'POST', body: JSON.stringify({ roundId }) });
      setState(r.state); onBalance(r.balanceKopecks);
      if (r.state?.over) { if (r.state.payoutKopecks > r.state.betKopecks) haptic('success'); else if (r.state.payoutKopecks === r.state.betKopecks) haptic('light'); else haptic('error'); }
    } catch(e:any){ setErr(e.message); haptic('error'); } finally { setBusy(false); }
  };

  const renderCard = (c:any, i:number) => {
    if (c.r === '?') return <div className="playing-card back" key={i}>?</div>;
    const red = c.s === '\u2665' || c.s === '\u2666';
    return <div className="playing-card" key={i} style={{color:red?'#d33':'#111'}}>{c.r}{c.s}</div>;
  };

  return (
    <div className="card">
      <h2>Blackjack</h2>
      {err && <div className="error">{err}</div>}
      {state && (
        <>
          <div style={{marginBottom:8}}>
            <div className="muted small">Dealer ({state.dealerValue})</div>
            <div className="cards">{state.dealer.map(renderCard)}</div>
          </div>
          <div style={{marginBottom:8}}>
            <div className="muted small">You ({state.playerValue})</div>
            <div className="cards">{state.player.map(renderCard)}</div>
          </div>
          {state.over && <div className={state.payoutKopecks>state.betKopecks ? 'success' : state.payoutKopecks===state.betKopecks ? 'notice' : 'error'}>
            {state.result} {state.payoutKopecks ? ` - ${fmt(state.payoutKopecks)}` : ''}
          </div>}
        </>
      )}
      <BetInput value={bet} onChange={setBet} t={t} />
      <div className="row">
        {(!state || state.over) && <button className="btn block" disabled={busy} onClick={start}>{t('deal')}</button>}
        {state && !state.over && <>
          <button className="btn" disabled={busy} onClick={()=>act('hit')}>{t('hit')}</button>
          <button className="btn secondary" disabled={busy} onClick={()=>act('stand')}>{t('stand')}</button>
          <button className="btn secondary" disabled={busy || state.player?.length!==2} onClick={()=>act('double')}>{t('double')}</button>
        </>}
      </div>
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
  const [bet,setBet]=useState(100); const [choice,setChoice]=useState<'rock'|'paper'|'scissors'>('rock'); const [res,setRes]=useState<any>(null); const [err,setErr]=useState<string|null>(null); const [busy,setBusy]=useState(false);
  const play=async()=>{ setBusy(true); setErr(null); haptic('medium'); try{ const r=await api<any>('/api/games/rps/play',{method:'POST', body: JSON.stringify({betRub:bet, choice})}); setRes(r.result); onBalance(r.balanceKopecks); if(r.result.payoutKopecks>r.result.betKopecks) haptic('success'); else if(r.result.payoutKopecks>0) haptic('light'); else haptic('error'); }catch(e:any){setErr(e.message); haptic('error');}finally{setBusy(false);} };
  const icon=(v:string)=>v==='rock'?'\u{1FAA8}':v==='paper'?'\u{1F4C4}':'\u2702\uFE0F';
  return <div className="card"><h2>Rock Paper Scissors</h2>{err&&<div className="error">{err}</div>}{res&&<div className={res.payoutKopecks>res.betKopecks?'success':res.payoutKopecks>0?'notice':'error'}>{icon(res.outcome.choice)} vs {icon(res.outcome.housePick)} - {res.outcome.result.toUpperCase()} {res.payoutKopecks>0?`(${fmt(res.payoutKopecks)})`:''}</div>}<div className="row" style={{marginBottom:12}}>{(['rock','paper','scissors'] as const).map(c=><button key={c} className={`btn ${choice===c?'':'secondary'}`} onClick={()=>{ haptic('selection'); setChoice(c); }}>{icon(c)} {c}</button>)}</div><BetInput value={bet} onChange={setBet} t={t} /><button className="btn block" disabled={busy} onClick={play}>{busy?'...' : t('play')}</button><p className="muted small" style={{marginTop:10}}>47% win x2, 4% draw x1, 49% lose. House edge 2%.</p></div>;
}

function WheelGame({ onBalance, t }: { onBalance:(n:number)=>void; t:(k:string)=>string }) {
  const [bet,setBet]=useState(100); const [choice,setChoice]=useState(1); const [res,setRes]=useState<any>(null); const [err,setErr]=useState<string|null>(null); const [busy,setBusy]=useState(false);
  const play=async()=>{ setBusy(true); setErr(null); haptic('medium'); try{ const r=await api<any>('/api/games/wheel/spin',{method:'POST', body: JSON.stringify({betRub:bet, choice})}); setRes(r.result); onBalance(r.balanceKopecks); if(r.result.outcome.win) haptic('success'); else haptic('error'); }catch(e:any){setErr(e.message); haptic('error');}finally{setBusy(false);} };
  return <div className="card"><h2>Wheel 1/2/3</h2>{err&&<div className="error">{err}</div>}{res&&<div className={res.outcome.win?'success':'error'}>Sector <span className="num">{res.outcome.resultSector}</span> - {res.outcome.win?`${langMsg(t,'you_won')}: ${fmt(res.payoutKopecks)} (x3)`: langMsg(t,'you_lost')}</div>}<div className="row" style={{marginBottom:12}}>{[1,2,3].map(n=><button key={n} className={`btn ${choice===n?'':'secondary'}`} onClick={()=>{ haptic('selection'); setChoice(n); }}>{n}</button>)}</div><BetInput value={bet} onChange={setBet} t={t} /><button className="btn block" disabled={busy} onClick={play}>{busy?'...' : t('spin')}</button><p className="muted small" style={{marginTop:10}}>32% win chance, payout x3. House edge 4%.</p></div>;
}

function EmojiGame({ kind, icon, title, onBalance, t }: { kind:string; icon:string; title:string; onBalance:(n:number)=>void; t:(k:string)=>string }) {
  const [bet,setBet]=useState(100); const [res,setRes]=useState<any>(null); const [err,setErr]=useState<string|null>(null); const [busy,setBusy]=useState(false);
  const play=async()=>{ setBusy(true); setErr(null); haptic('medium'); try{ const r=await api<any>('/api/games/emoji/play',{method:'POST', body: JSON.stringify({betRub:bet, kind})}); setRes(r.result); onBalance(r.balanceKopecks); if(r.result.payoutKopecks>0) haptic('success'); else haptic('light'); }catch(e:any){setErr(e.message); haptic('error');}finally{setBusy(false);} };
  const rules:Record<string,string>={dice:'Win on 4-6 (x1.94)', darts:'Win on 5-6 (x2.9)', bowling:'Win on 5-6 (x2.9)', football:'Win on 4-5 (x2.4)', basketball:'Win on 4-5 (x2.4)'};
  return <div className="card"><h2>{icon} {title}</h2>{err&&<div className="error">{err}</div>}<div className="big-result">{icon} {res?.outcome?.value ?? '?'}</div>{res&&<div className={res.payoutKopecks>0?'success':'error'}>{res.payoutKopecks>0?`${langMsg(t,'you_won')}: ${fmt(res.payoutKopecks)} (x${res.multiplier})`:`${langMsg(t,'you_lost')}: ${fmt(res.betKopecks)}`}</div>}<BetInput value={bet} onChange={setBet} t={t} /><button className="btn block" disabled={busy} onClick={play}>{busy?'...' : t('play')}</button><p className="muted small" style={{marginTop:10}}>{rules[kind]}. Result from server-side RNG.</p></div>;
}

function WalletTab({ user, onBalance, refreshMe, t }: { user:User|null; onBalance:(n:number)=>void; refreshMe:()=>Promise<void>; t:(k:string)=>string }) {
  const [cfg, setCfg] = useState<any>(null);
  const [amountRub, setAmountRub] = useState(1000);
  const [asset, setAsset] = useState('USDT');
  const [payUrl, setPayUrl] = useState<string|null>(null);
  const [lastInv, setLastInv] = useState<any>(null);
  const [provider, setProvider] = useState<'cryptobot'|'xrocket'>('cryptobot');
  const [wdProvider, setWdProvider] = useState<'cryptobot'|'xrocket'|'manual'>('cryptobot');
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
        <p className="muted">Balance is in RUB. Deposits and withdrawals are in crypto at the current rate.</p>
        {err && <div className="error">{err}</div>}
        {msg && <div className="success">{msg}</div>}
      </div>

      <div className="card">
        <h3>{t('deposit')} (Crypto Pay / xRocket)</h3>
        {!cfg?.cryptobotEnabled && !cfg?.xrocketEnabled && <div className="notice">Crypto providers are not configured. Use TON manual deposit below.</div>}
        <div className="split">
          <div className="field"><label>Provider</label>
            <select className="input" value={provider} onChange={e=>{ haptic('selection'); setProvider(e.target.value as any); }}>
              {cfg?.cryptobotEnabled && <option value="cryptobot">Crypto Pay (@CryptoBot)</option>}
              {cfg?.xrocketEnabled && <option value="xrocket">xRocket Pay (@xRocket)</option>}
            </select>
          </div>
          <div className="field"><label>Asset</label><select className="input" value={asset} onChange={e=>setAsset(e.target.value)}>{(cfg?.supportedAssets||['USDT','TON','BTC','ETH','LTC','USDC']).map((a:string)=><option key={a} value={a}>{a}</option>)}</select></div>
        </div>
        <div className="field"><label>Amount (RUB)</label><input className="input num" type="number" min="100" step="50" value={amountRub} onChange={e=>setAmountRub(Number(e.target.value))} /></div>
        <div className="notice" style={{marginBottom:10}}>
          {rate>0 ? <>Rate: 1 {asset} = <span className="num">{rate.toLocaleString('ru-RU')}</span> RUB. You pay: <b className="num">{cryptoAmount.toFixed(['BTC','ETH'].includes(asset)?8:['TON','LTC'].includes(asset)?4:2)} {asset}</b></> : 'Loading rate...'}
        </div>
        <div className="row">
          <button className="btn block" disabled={busy || (provider==='cryptobot' && !cfg?.cryptobotEnabled) || (provider==='xrocket' && !cfg?.xrocketEnabled)} onClick={depositCreate}>{t('deposit')}</button>
          <button className="btn secondary" disabled={busy || !lastInv?.invoiceId} onClick={checkDeposit}>Check status</button>
        </div>
        {payUrl && <div className="notice" style={{marginTop:10}}>Payment link: <a href={payUrl} target="_blank" rel="noreferrer">{payUrl}</a></div>}
      </div>

      <div className="card">
        <h3>TON manual deposit</h3>
        <p className="muted small">Send TON to the address and submit the transaction hash. The amount is credited at the current rate.</p>
        <div className="field"><label>Wallet address</label><input className="input num" value={cfg?.tonAddress || 'Not configured (TON_WALLET_ADDRESS)'} readOnly /></div>
        <div className="field"><label>Memo</label><input className="input" value={cfg?.tonMemo || ''} readOnly /></div>
        <div className="split">
          <div className="field"><label>Amount (TON)</label><input className="input num" type="number" min="0.1" step="0.1" value={tonAmount} onChange={e=>setTonAmount(Number(e.target.value))} /></div>
          <div className="field"><label>Tx hash</label><input className="input" value={txHash} onChange={e=>setTxHash(e.target.value)} placeholder="Transaction hash" /></div>
        </div>
        {cfg?.rates?.TON ? <div className="notice" style={{marginBottom:10}}>Estimated credit: <b className="num">{fmt(Math.round(tonAmount * cfg.rates.TON * 100))}</b> (1 TON = {cfg.rates.TON.toLocaleString('ru-RU')} RUB)</div> : null}
        <button className="btn secondary block" disabled={busy} onClick={submitTon}>Submit for review</button>
      </div>

      <div className="card">
        <h3>{t('withdraw')}</h3>
        <p className="muted small">Minimum depends on the asset. Crypto Pay/xRocket can send automatically. Manual requests are reviewed by admin.</p>
        <div className="split">
          <div className="field"><label>Amount (RUB)</label><input className="input num" type="number" min="500" step="100" value={wdRub} onChange={e=>setWdRub(Number(e.target.value))} /></div>
          <div className="field"><label>Asset</label><select className="input" value={wdCurrency} onChange={e=>setWdCurrency(e.target.value)}>{(cfg?.supportedAssets||['USDT','TON','BTC','ETH','LTC','USDC']).map((a:string)=><option key={a} value={a}>{a}</option>)}</select></div>
        </div>
        <div className="split">
          <div className="field"><label>Method</label>
            <select className="input" value={wdProvider} onChange={e=>setWdProvider(e.target.value as any)}>
              {cfg?.cryptobotEnabled && <option value="cryptobot">Crypto Pay (to @CryptoBot)</option>}
              {cfg?.xrocketEnabled && <option value="xrocket">xRocket (to @xRocket)</option>}
              <option value="manual">Manual to wallet</option>
            </select>
          </div>
          <div className="field"><label>Network</label><select className="input" value={wdNetwork} onChange={e=>setWdNetwork(e.target.value)}>{(cfg?.networks||['TON','TRC20','BTC','ETH','BEP20','ERC20']).map((n:string)=><option key={n} value={n}>{n}</option>)}</select></div>
        </div>
        {wdProvider === 'manual' && <div className="field"><label>Wallet address</label><input className="input" value={wdAddress} onChange={e=>setWdAddress(e.target.value)} placeholder="Address" /></div>}
        {wdProvider !== 'manual' && <div className="notice" style={{marginBottom:10}}>Sent to your Telegram-linked {wdProvider === 'cryptobot' ? 'CryptoBot' : 'xRocket'} account.</div>}
        <div className="notice" style={{marginBottom:10}}>
          {wdRate>0 ? <>Rate: 1 {wdCurrency} = <span className="num">{wdRate.toLocaleString('ru-RU')}</span> RUB. You receive: <b className="num">{wdCrypto.toFixed(['BTC','ETH'].includes(wdCurrency)?8:['TON','LTC'].includes(wdCurrency)?4:2)} {wdCurrency}</b></> : 'Loading rate...'}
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

function ProfileTab({ user, refreshMe, t }: { user:User|null; refreshMe:()=>Promise<void>; t:(k:string)=>string }) {
  const [bets, setBets] = useState<any[]>([]);
  const [txs, setTxs] = useState<any[]>([]);
  const [msg,setMsg]=useState<string|null>(null);
  const [err,setErr]=useState<string|null>(null);
  const [fullName,setFullName]=useState(user?.fullName||'');
  const [birthDate,setBirthDate]=useState(user?.birthDate||'');
  const [countryCode,setCountryCode]=useState(user?.countryCode||'');
  const [acceptedAge,setAcceptedAge]=useState(false);
  const [acceptedTerms,setAcceptedTerms]=useState(false);
  const [code,setCode]=useState('');
  useEffect(()=>{ (async()=>{
    try { const b = await api<any>('/api/bets'); setBets(b.bets||[]); } catch {}
    try { const tr = await api<any>('/api/transactions'); setTxs(tr.transactions||[]); } catch {}
  })(); }, []);
  const saveProfile = async ()=>{ setErr(null); setMsg(null); haptic('medium'); try { await api('/api/verification/profile',{method:'POST', body: JSON.stringify({fullName,birthDate,countryCode,acceptedAge,acceptedTerms})}); setMsg(t('verify_desc')); await refreshMe(); haptic('success'); } catch(e:any){ setErr(e.message); haptic('error'); } };
  const requestCode = async ()=>{ setErr(null); setMsg(null); haptic('light'); try { await api('/api/verification/request-code',{method:'POST', body:'{}'}); setMsg('Code sent to bot.'); haptic('success'); } catch(e:any){ setErr(e.message); haptic('error'); } };
  const confirmCode = async ()=>{ setErr(null); setMsg(null); haptic('medium'); try { await api('/api/verification/confirm-code',{method:'POST', body: JSON.stringify({code})}); setMsg('Verified.'); await refreshMe(); haptic('success'); } catch(e:any){ setErr(e.message); haptic('error'); } };
  const selfExclude = async (hours:number)=>{ setErr(null); setMsg(null); haptic('heavy'); try { const r=await api<any>('/api/responsible/self-exclude',{method:'POST', body: JSON.stringify({hours})}); setMsg(`${t('excluded')}: ${r.excludedUntil}`); await refreshMe(); haptic('success'); } catch(e:any){ setErr(e.message); haptic('error'); } };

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
          <span className={user?.isVerified ? 'pill good':'pill bad'}>{user?.isVerified ? 'Verified' : 'Not verified'}</span>
          <span className={user?.termsAccepted ? 'pill good':'pill bad'}>{user?.termsAccepted ? 'Terms accepted' : 'Terms pending'}</span>
          <span className={user?.phoneLinked ? 'pill good':'pill bad'}>{user?.phoneLinked ? 'Phone linked' : 'No phone'}</span>
        </div>
      </div>

      <div className="card">
        <h3>{t('verify_title')}</h3>
        <p className="muted small">{t('verify_desc')}</p>
        <div className="field"><label>Full name / nickname</label><input className="input" value={fullName} onChange={e=>setFullName(e.target.value)} /></div>
        <div className="split">
          <div className="field"><label>Birth date (YYYY-MM-DD)</label><input className="input" value={birthDate} onChange={e=>setBirthDate(e.target.value)} placeholder="2000-01-31" /></div>
          <div className="field"><label>Country (ISO-2)</label><input className="input" value={countryCode} onChange={e=>setCountryCode(e.target.value.toUpperCase())} placeholder="TR" /></div>
        </div>
        <label className="small" style={{display:'block', marginBottom:8}}><input type="checkbox" checked={acceptedAge} onChange={e=>setAcceptedAge(e.target.checked)} /> {t('age')}</label>
        <label className="small" style={{display:'block', marginBottom:12}}><input type="checkbox" checked={acceptedTerms} onChange={e=>setAcceptedTerms(e.target.checked)} /> {t('terms')}</label>
        <button className="btn" onClick={saveProfile}>{t('save_profile')}</button>
        <hr className="sep" />
        <p className="muted small">{t('step2')}. {t('step3')}.</p>
        <div className="row" style={{marginBottom:10}}>
          <button className="btn secondary" onClick={requestCode}>{t('send_code_bot')}</button>
        </div>
        <div className="row">
          <input className="input num" style={{flex:1}} value={code} onChange={e=>setCode(e.target.value)} placeholder="000000" />
          <button className="btn good" onClick={confirmCode}>{t('confirm_code')}</button>
        </div>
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
