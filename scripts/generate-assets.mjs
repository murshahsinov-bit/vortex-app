#!/usr/bin/env node
import fs from 'node:fs';
import path from 'node:path';
import https from 'node:https';

const outDir = path.resolve('miniapp/public/assets/games');
fs.mkdirSync(outDir, { recursive: true });

const games = [
  { key: 'crash',    prompt: 'dark cyberpunk neon rocket launching upward with explosive trail, purple cyan gold glow, casino game art, no text, dramatic lighting' },
  { key: 'slots',    prompt: 'dark cyberpunk neon slot machine reels glowing purple cyan gold, casino jackpot vibe, no text, cinematic' },
  { key: 'dice',     prompt: 'dark cyberpunk neon dice floating with purple cyan glow, casino game art, no text, dramatic' },
  { key: 'coinflip', prompt: 'dark cyberpunk neon gold coin flipping in air, purple cyan sparks, casino game art, no text' },
  { key: 'mines',    prompt: 'dark cyberpunk neon minefield gems and bombs, purple cyan glow, treasure hunt, no text, game art' },
  { key: 'plinko',   prompt: 'dark cyberpunk neon plinko board with glowing pegs and ball trail, purple cyan gold, no text' },
  { key: 'roulette', prompt: 'dark cyberpunk neon roulette wheel spinning, purple cyan gold lights, casino luxury, no text' },
  { key: 'blackjack',prompt: 'dark cyberpunk neon playing cards blackjack ace and king, purple cyan gold glow, no text' },
  { key: 'rps',      prompt: 'dark cyberpunk neon rock paper scissors hands energy, purple cyan glow, no text, game art' },
  { key: 'sectors',  prompt: 'dark cyberpunk neon wheel of fortune sectors glowing purple cyan gold, no text, casino' },
  { key: 'emoji',    prompt: 'dark cyberpunk neon dice darts bowling football basketball emojis glowing, purple cyan, no text' },
  { key: 'hero-bg',  prompt: 'dark cyberpunk casino vortex background, neon purple cyan gold abstract energy, no text, wide banner' },
];

function fetchBuffer(url, timeoutMs = 20000) {
  return new Promise((resolve, reject) => {
    const req = https.get(url, { headers: { 'User-Agent': 'vortex-asset-gen/1.0' } }, (res) => {
      if (res.statusCode >= 300 && res.statusCode < 400 && res.headers.location) {
        res.resume();
        return resolve(fetchBuffer(res.headers.location, timeoutMs));
      }
      if (res.statusCode !== 200) { res.resume(); return reject(new Error(`HTTP ${res.statusCode}`)); }
      const chunks = [];
      res.on('data', (d) => chunks.push(d));
      res.on('end', () => resolve(Buffer.concat(chunks)));
    });
    req.on('error', reject);
    req.setTimeout(timeoutMs, () => { req.destroy(new Error('timeout')); });
  });
}

function makeSvgArt(key, prompt) {
  // Deterministic palette per game
  const palettes = {
    crash:    ['#8B5CF6','#06B6D4','#F59E0B'],
    slots:    ['#F59E0B','#8B5CF6','#06B6D4'],
    dice:     ['#06B6D4','#8B5CF6','#34D399'],
    coinflip: ['#F59E0B','#FCD34D','#8B5CF6'],
    mines:    ['#34D399','#06B6D4','#8B5CF6'],
    plinko:   ['#06B6D4','#8B5CF6','#F59E0B'],
    roulette: ['#F87171','#F59E0B','#8B5CF6'],
    blackjack:['#8B5CF6','#F1F5F9','#06B6D4'],
    rps:      ['#06B6D4','#F59E0B','#8B5CF6'],
    sectors:  ['#8B5CF6','#F59E0B','#06B6D4'],
    emoji:    ['#F59E0B','#06B6D4','#8B5CF6'],
    'hero-bg':['#8B5CF6','#06B6D4','#F59E0B'],
  };
  const [a,b,c] = palettes[key] || ['#8B5CF6','#06B6D4','#F59E0B'];
  const icons = { crash:'🚀', slots:'🎰', dice:'🎲', coinflip:'🪙', mines:'💣', plinko:'🟣', roulette:'🎡', blackjack:'🃏', rps:'✊', sectors:'🎯', emoji:'🎳', 'hero-bg':'✦' };
  const icon = icons[key] || '✦';
  const W = key === 'hero-bg' ? 1200 : 512;
  const H = key === 'hero-bg' ? 600 : 512;
  const circles = Array.from({length: 18}, (_,i) => {
    const cx = (i*73 % W); const cy = (i*97 % H); const r = 20 + (i*13 % 90);
    const col = [a,b,c][i%3]; const op = (0.06 + (i%5)*0.02).toFixed(2);
    return `<circle cx="${cx}" cy="${cy}" r="${r}" fill="${col}" fill-opacity="${op}"/>`;
  }).join('');
  const lines = Array.from({length: 12}, (_,i) => {
    const x1 = (i*41%W); const y1 = 0; const x2 = (i*67%W); const y2 = H;
    const col = [a,b,c][i%3];
    return `<line x1="${x1}" y1="${y1}" x2="${x2}" y2="${y2}" stroke="${col}" stroke-opacity="0.08" stroke-width="1"/>`;
  }).join('');
  const grid = `<defs>
    <pattern id="g" width="40" height="40" patternUnits="userSpaceOnUse">
      <path d="M 40 0 L 0 0 0 40" fill="none" stroke="${a}" stroke-opacity="0.10" stroke-width="1"/>
    </pattern>
    <radialGradient id="rg" cx="30%" cy="30%" r="80%">
      <stop offset="0%" stop-color="${a}" stop-opacity="0.35"/>
      <stop offset="50%" stop-color="${b}" stop-opacity="0.18"/>
      <stop offset="100%" stop-color="#08090F" stop-opacity="0.0"/>
    </radialGradient>
    <radialGradient id="rg2" cx="75%" cy="75%" r="70%">
      <stop offset="0%" stop-color="${c}" stop-opacity="0.30"/>
      <stop offset="100%" stop-color="#08090F" stop-opacity="0.0"/>
    </radialGradient>
    <filter id="glow"><feGaussianBlur stdDeviation="6" result="b"/><feMerge><feMergeNode in="b"/><feMergeNode in="SourceGraphic"/></feMerge></filter>
  </defs>`;
  const centerIcon = key === 'hero-bg'
    ? `<text x="${W/2}" y="${H/2+20}" text-anchor="middle" font-size="120" filter="url(#glow)" opacity="0.35">${icon}</text>`
    : `<text x="${W/2}" y="${H/2+28}" text-anchor="middle" font-size="160" filter="url(#glow)" opacity="0.9">${icon}</text>
       <text x="${W/2}" y="${H/2+28}" text-anchor="middle" font-size="160" opacity="0.15">${icon}</text>`;
  return `<?xml version="1.0" encoding="UTF-8"?>
<svg xmlns="http://www.w3.org/2000/svg" width="${W}" height="${H}" viewBox="0 0 ${W} ${H}">
  ${grid}
  <rect width="${W}" height="${H}" fill="#08090F"/>
  <rect width="${W}" height="${H}" fill="url(#rg)"/>
  <rect width="${W}" height="${H}" fill="url(#rg2)"/>
  <rect width="${W}" height="${H}" fill="url(#g)"/>
  ${lines}
  ${circles}
  <ellipse cx="${W*0.3}" cy="${H*0.3}" rx="${W*0.28}" ry="${H*0.22}" fill="${a}" fill-opacity="0.10"/>
  <ellipse cx="${W*0.75}" cy="${H*0.7}" rx="${W*0.24}" ry="${H*0.20}" fill="${b}" fill-opacity="0.10"/>
  ${centerIcon}
  <rect x="0" y="0" width="${W}" height="${H}" fill="none" stroke="${a}" stroke-opacity="0.25" stroke-width="2"/>
</svg>`;
}

async function main() {
  const manifest = {};
  for (const g of games) {
    const jpgPath = path.join(outDir, `${g.key}.jpg`);
    const svgPath = path.join(outDir, `${g.key}.svg`);
    const url = `https://image.pollinations.ai/prompt/${encodeURIComponent(g.prompt)}?width=512&height=512&nologo=true&seed=${Math.floor(Math.random()*100000)}`;
    process.stdout.write(`Generating ${g.key}... `);
    try {
      const buf = await fetchBuffer(url, 25000);
      if (buf && buf.length > 5000) {
        fs.writeFileSync(jpgPath, buf);
        manifest[g.key] = `/assets/games/${g.key}.jpg`;
        console.log(`jpg (${buf.length} bytes)`);
        continue;
      }
      throw new Error('too small');
    } catch (e) {
      const svg = makeSvgArt(g.key, g.prompt);
      fs.writeFileSync(svgPath, svg, 'utf8');
      manifest[g.key] = `/assets/games/${g.key}.svg`;
      console.log(`svg fallback (${e.message})`);
    }
  }
  fs.writeFileSync(path.join(outDir, 'manifest.json'), JSON.stringify(manifest, null, 2) + '\n', 'utf8');
  console.log('Done. Manifest written.');
}

main().catch((e) => { console.error(e); process.exit(1); });
