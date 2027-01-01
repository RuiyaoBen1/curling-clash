// Curling Clash entry (see index.html for the playable single-file build)

'use strict';
const cv = document.getElementById('game'), ctx = cv.getContext('2d');
const W = cv.width, H = cv.height;
// Sheet geometry
const house = { x: W/2, y: 150 };          // button
const RINGS = [ [110,'#2f7fd0'], [78,'#ffffff'], [46,'#d33f3f'], [16,'#ffffff'] ];
const HOG_Y = 330;                          // hog line
const START = { x: W/2, y: H - 90 };
const STONE_R = 17;
const FRICTION = 62;                        // px/s^2 deceleration
const ENDS = 3, STONES_PER_END = 4;

let stones = [];        // {x,y,vx,vy,team,spin,moving,dead}
let state = 'aim';      // aim | sliding | aiWait | endOver | matchOver
let end = 1, turn = 'you', thrown = { you:0, ai:0 };
let score = { you:0, ai:0 };
let drag = null;        // {sx,sy,cx,cy}
let sweepHeat = 0, lastPointer = null, sweepTrail = [];
let aiTimer = 0, bannerAction = null;
let particles = [];

const $ = id => document.getElementById(id);
function msg(t){ $('msg').textContent = t; }
function updateHUD(){
  $('scoreYou').textContent = score.you;
  $('scoreAI').textContent = score.ai;
  $('endNo').textContent = Math.min(end,ENDS) + ' / ' + ENDS;
  const left = STONES_PER_END - thrown.you;
  $('stonesLeft').textContent = '●'.repeat(Math.max(0,left)) + '○'.repeat(STONES_PER_END-Math.max(0,left));
  $('stonesLeft').style.color = '#ff7b7b';
}
function resetEnd(){
  stones = []; thrown = { you:0, ai:0 }; turn = 'you'; state = 'aim'; drag = null;
  updateHUD(); msg('End ' + end + ' — drag back from the stone and release to throw.');
}
function newMatch(){ score = { you:0, ai:0 }; end = 1; hideBanner(); resetEnd(); }
function showBanner(title, text, btn, action){
  $('bannerTitle').textContent = title; $('bannerText').textContent = text;
  $('bannerBtn').textContent = btn; bannerAction = action;
  $('banner').style.display = 'flex';
}
function hideBanner(){ $('banner').style.display = 'none'; }
$('bannerBtn').onclick = () => { hideBanner(); if (bannerAction) bannerAction(); };
$('newGame').onclick = newMatch;
$('curl').oninput = e => {
  const v = +e.target.value;
  $('curlVal').textContent = v === 0 ? 'straight' : (v < 0 ? '◀ curl ' + (-v) : 'curl ' + v + ' ▶');
};

function throwStone(team, vx, vy, spin){
  stones.push({ x: START.x, y: START.y, vx, vy, team, spin, moving:true, dead:false, rot: Math.random()*6.28 });
  thrown[team]++; state = 'sliding'; sweepHeat = 0; sweepTrail = [];
  updateHUD();
}
function aiThrow(){
  // Aim at the button, or knock out the player's best stone if it is in the house.
  let tx = house.x + (Math.random()*36-18), ty = house.y + (Math.random()*36-18);
  const mine = stones.filter(s=>s.team==='you' && !s.dead && dist(s,house) < 110)
                     .sort((a,b)=>dist(a,house)-dist(b,house))[0];
  const guard = stones.some(s=>s.team==='ai' && !s.dead && dist(s,house) < 60);
  if (mine && !guard && Math.random() < 0.75){ tx = mine.x; ty = mine.y; }
  const dx = tx - START.x, dy = ty - START.y, d = Math.hypot(dx,dy);
  // Speed so the stone stops near target (extra if taking out)
  let v = Math.sqrt(2 * FRICTION * d) * (mine && tx===mine.x ? 1.22 : 1.0);
  v *= 1 + (Math.random()*0.07 - 0.035);
  const ang = Math.atan2(dy,dx) + (Math.random()*0.02 - 0.01);
  throwStone('ai', Math.cos(ang)*v, Math.sin(ang)*v, (Math.random()*2-1)*0.6);
  msg('AI throws…');
}
function dist(a,b){ return Math.hypot(a.x-b.x, a.y-b.y); }

function scoreEnd(){
  const live = stones.filter(s=>!s.dead && dist(s,house) <= 110 + STONE_R);
  if (!live.length) return { team:null, points:0, text:'Blank end — nobody in the house.' };
  live.sort((a,b)=>dist(a,house)-dist(b,house));
  const winner = live[0].team;
  let points = 0;
  for (const s of live){ if (s.team === winner) points++; else break; }
  score[winner] += points;
  return { team:winner, points,
    text: (winner==='you' ? 'You score ' : 'AI scores ') + points + (points===1?' point.':' points.') +
          '  Match: You ' + score.you + ' – ' + score.ai + ' AI.' };
}
function afterShot(){
  // Hog-line rule: a stone that stops short of the hog line (and hit nothing) is removed.
  for (const s of stones){
    if (!s.dead && !s.touched && s.y - STONE_R > HOG_Y && s.thrownByTurn) s.dead = true;
  }
  stones.forEach(s=>s.thrownByTurn=false);
  if (thrown.you >= STONES_PER_END && thrown.ai >= STONES_PER_END){
    const r = scoreEnd(); updateHUD();
    if (end >= ENDS){
      state = 'matchOver';
      const title = score.you > score.ai ? '🏆 You win!' : score.you < score.ai ? 'AI wins' : '🤝 Draw';
      showBanner(title, r.text + ' Final score — You ' + score.you + ', AI ' + score.ai + '.', 'Play again', newMatch);
    } else {
      state = 'endOver';
      showBanner('End ' + end + ' done', r.text, 'Next end', () => { end++; resetEnd(); });
    }
    return;
  }
  turn = turn === 'you' ? 'ai' : 'you';
  if (turn === 'ai'){ state = 'aiWait'; aiTimer = 0.9; msg('AI is lining up…'); }
  else { state = 'aim'; msg('Your throw — drag back and release.'); }
}

// Physics
function step(dt){
  let anyMoving = false;
  for (const s of stones){
    if (s.dead || !s.moving) continue;
    anyMoving = true;
    const sp = Math.hypot(s.vx, s.vy);
    if (sp > 0){
      // Curl: lateral acceleration grows as the stone slows.
      const curlAmt = s.spin * 26 * Math.max(0, 1 - sp/420);
      const px = -s.vy/sp, py = s.vx/sp;
      s.vx += px * curlAmt * dt; s.vy += py * curlAmt * dt;
      // Sweeping (player stone only): less friction, less curl.
      let fric = FRICTION;
      if (s.team === 'you' && sweepHeat > 0.25){ fric *= 0.55; s.vx -= px*curlAmt*dt*0.7; s.vy -= py*curlAmt*dt*0.7; }
      const nsp = Math.max(0, sp - fric*dt);
      if (nsp === 0){ s.vx = 0; s.vy = 0; s.moving = false; }
      else { s.vx *= nsp/sp; s.vy *= nsp/sp; }
    } else s.moving = false;
    s.x += s.vx*dt; s.y += s.vy*dt; s.rot += sp*dt*0.01;
    if (s.x < STONE_R-6 || s.x > W-STONE_R+6 || s.y < -30 || s.y > H+30){ s.dead = true; s.moving = false; }
    if (Math.random() < sp/900) particles.push({x:s.x+(Math.random()*20-10), y:s.y+STONE_R*0.7, life:0.5, r:2+Math.random()*3});
  }
  // Collisions (equal mass, elastic-ish)
  for (let i=0;i<stones.length;i++) for (let j=i+1;j<stones.length;j++){
    const a = stones[i], b = stones[j];
    if (a.dead || b.dead) continue;
    const dx = b.x-a.x, dy = b.y-a.y, d = Math.hypot(dx,dy), min = STONE_R*2;
    if (d > 0 && d < min){
      const nx = dx/d, ny = dy/d, overlap = (min-d)/2;
      a.x -= nx*overlap; a.y -= ny*overlap; b.x += nx*overlap; b.y += ny*overlap;
      const rvx = b.vx-a.vx, rvy = b.vy-a.vy, vn = rvx*nx + rvy*ny;
      if (vn < 0){
        const e = 0.92, imp = -(1+e)*vn/2;
        a.vx -= imp*nx; a.vy -= imp*ny; b.vx += imp*nx; b.vy += imp*ny;
        a.touched = b.touched = true;
        if (Math.hypot(a.vx,a.vy) > 4) a.moving = true;
        if (Math.hypot(b.vx,b.vy) > 4) b.moving = true;
        for (let k=0;k<8;k++) particles.push({x:(a.x+b.x)/2, y:(a.y+b.y)/2, life:0.35, r:1.5+Math.random()*2.5});
      }
    }
  }
  sweepHeat = Math.max(0, sweepHeat - dt*1.6);
  particles = particles.filter(p => (p.life -= dt) > 0);
  if (state === 'sliding' && !stones.some(s=>s.moving && !s.dead)) afterShot();
  if (state === 'aiWait'){ aiTimer -= dt; if (aiTimer <= 0) aiThrow(); }
}

// Drawing
function drawStone(s){
  ctx.save(); ctx.translate(s.x, s.y);
  ctx.beginPath(); ctx.ellipse(3,5,STONE_R,STONE_R*0.92,0,0,6.29); ctx.fillStyle='rgba(0,0,0,.25)'; ctx.fill();
  const g = ctx.createRadialGradient(-6,-7,3,0,0,STONE_R+2);
  g.addColorStop(0,'#fdfdfd'); g.addColorStop(0.6,'#cfd8e0'); g.addColorStop(1,'#8fa0ae');
  ctx.beginPath(); ctx.arc(0,0,STONE_R,0,6.29); ctx.fillStyle=g; ctx.fill();
  ctx.lineWidth=1.5; ctx.strokeStyle='rgba(40,60,80,.5)'; ctx.stroke();
  ctx.beginPath(); ctx.arc(0,0,STONE_R*0.62,0,6.29);
  ctx.fillStyle = s.team==='you' ? '#d33f3f' : '#f2b705'; ctx.fill();
  ctx.rotate(s.rot);
  ctx.beginPath(); ctx.roundRect(-9,-3.2,18,6.4,3.2);
  ctx.fillStyle = s.team==='you' ? '#8f1d1d' : '#9a7300'; ctx.fill();
  ctx.restore();
}
function draw(){
  // Ice
  const g = ctx.createLinearGradient(0,0,0,H);
  g.addColorStop(0,'#eaf6ff'); g.addColorStop(0.5,'#d7ecfb'); g.addColorStop(1,'#c3e2f7');
  ctx.fillStyle = g; ctx.fillRect(0,0,W,H);
  ctx.strokeStyle = 'rgba(90,150,200,.18)'; ctx.lineWidth = 1;
  for (let x=26; x<W; x+=26){ ctx.beginPath(); ctx.moveTo(x,0); ctx.lineTo(x,H); ctx.stroke(); }
  // Side lines
  ctx.strokeStyle = '#2f7fd0'; ctx.lineWidth = 3;
  ctx.beginPath(); ctx.moveTo(18,0); ctx.lineTo(18,H); ctx.moveTo(W-18,0); ctx.lineTo(W-18,H); ctx.stroke();
  // Centre line
  ctx.strokeStyle = 'rgba(47,127,208,.45)'; ctx.lineWidth = 2; ctx.setLineDash([8,8]);
  ctx.beginPath(); ctx.moveTo(W/2,0); ctx.lineTo(W/2,H); ctx.stroke(); ctx.setLineDash([]);
  // Tee line + back line
  ctx.strokeStyle = 'rgba(211,63,63,.55)';
  ctx.beginPath(); ctx.moveTo(18,house.y); ctx.lineTo(W-18,house.y); ctx.stroke();
  ctx.beginPath(); ctx.moveTo(18,house.y-128); ctx.lineTo(W-18,house.y-128); ctx.stroke();
  // House rings
  for (const [r,c] of RINGS){ ctx.beginPath(); ctx.arc(house.x,house.y,r,0,6.29); ctx.fillStyle=c; ctx.fill(); }
  ctx.beginPath(); ctx.arc(house.x,house.y,4,0,6.29); ctx.fillStyle='#123a5e'; ctx.fill();
  // Hog line
  ctx.strokeStyle = '#d33f3f'; ctx.lineWidth = 5;
  ctx.beginPath(); ctx.moveTo(18,HOG_Y); ctx.lineTo(W-18,HOG_Y); ctx.stroke();
  ctx.fillStyle = 'rgba(211,63,63,.8)'; ctx.font = 'bold 11px sans-serif';
  ctx.fillText('HOG LINE', 24, HOG_Y-8);
  // Hack
  ctx.fillStyle = '#5b7a94'; ctx.fillRect(W/2-26, START.y+26, 52, 7);
  // Sweep trail
  if (sweepTrail.length > 1 && sweepHeat > 0.1){
    ctx.strokeStyle = 'rgba(255,183,3,' + Math.min(0.8, sweepHeat) + ')';
    ctx.lineWidth = 14; ctx.lineCap = 'round'; ctx.beginPath();
    ctx.moveTo(sweepTrail[0].x, sweepTrail[0].y);
    for (const p of sweepTrail) ctx.lineTo(p.x,p.y);
    ctx.stroke();
  }
  // Particles
  for (const p of particles){ ctx.beginPath(); ctx.arc(p.x,p.y,p.r,0,6.29); ctx.fillStyle='rgba(255,255,255,'+(p.life*1.4)+')'; ctx.fill(); }
  // Stones
  for (const s of stones) if (!s.dead) drawStone(s);
  // Stone to throw + aim guide
  if (state === 'aim'){
    drawStone({ x:START.x, y:START.y, team:'you', rot:0 });
    if (drag){
      const vx = (drag.sx-drag.cx)*3.4, vy = (drag.sy-drag.cy)*3.4;
      // dotted predicted path (straight-line preview, curl not shown)
      ctx.fillStyle = 'rgba(18,58,94,.55)';
      let x=START.x, y=START.y, pvx=vx, pvy=vy;
      for (let i=0;i<90;i++){
        const sp = Math.hypot(pvx,pvy); if (sp<=0) break;
        const nsp = Math.max(0, sp - FRICTION*0.05); pvx*=nsp/sp; pvy*=nsp/sp;
        x+=pvx*0.05; y+=pvy*0.05;
        if (i%4===0){ ctx.beginPath(); ctx.arc(x,y,3.2,0,6.29); ctx.fill(); }
        if (y<0||x<0||x>W) break;
      }
      const power = Math.min(1, Math.hypot(vx,vy)/640);
      ctx.fillStyle='rgba(18,58,94,.25)'; ctx.fillRect(W/2-70, H-34, 140, 10);
      ctx.fillStyle = power>0.85 ? '#d33f3f' : '#ffb703';
      ctx.fillRect(W/2-70, H-34, 140*power, 10);
      ctx.fillStyle='#123a5e'; ctx.font='bold 11px sans-serif'; ctx.textAlign='center';
      ctx.fillText('POWER', W/2, H-40); ctx.textAlign='left';
    }
  }
  if (state === 'aiWait') drawStone({ x:START.x, y:START.y, team:'ai', rot:0 });
}

// Input
function pos(e){
  const r = cv.getBoundingClientRect();
  const t = e.touches ? e.touches[0] : e;
  return { x:(t.clientX-r.left)*W/r.width, y:(t.clientY-r.top)*H/r.height };
}
cv.addEventListener('pointerdown', e => {
  const p = pos(e); lastPointer = p;
  if (state === 'aim') drag = { sx:p.x, sy:p.y, cx:p.x, cy:p.y };
});
cv.addEventListener('pointermove', e => {
  const p = pos(e);
  if (drag){ drag.cx = p.x; drag.cy = p.y; }
  if (state === 'sliding' && lastPointer){
    const d = Math.hypot(p.x-lastPointer.x, p.y-lastPointer.y);
    if (d > 6){ sweepHeat = Math.min(1, sweepHeat + d/160); sweepTrail.push(p); if (sweepTrail.length>14) sweepTrail.shift(); }
  }
  lastPointer = p;
});
function release(){
  if (!drag || state !== 'aim'){ drag = null; return; }
  const vx = (drag.sx-drag.cx)*3.4, vy = (drag.sy-drag.cy)*3.4;
  drag = null;
  if (vy > -60){ msg('Pull down farther to throw up the sheet.'); return; }
  const spin = (+$('curl').value)/100 * 1.4;
  throwStone('you', vx, vy, spin);
  stones[stones.length-1].thrownByTurn = true;
  msg('Sweep! Rub the ice fast to help it along.');
}
cv.addEventListener('pointerup', release);
cv.addEventListener('pointercancel', () => drag = null);

let last = performance.now();
function frame(now){
  const dt = Math.min(0.033, (now-last)/1000); last = now;
  step(dt); draw();
  requestAnimationFrame(frame);
}
newMatch();
requestAnimationFrame(frame);
