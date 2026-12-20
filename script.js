// ===== POP-IN 프로토타입 (자유 이동 + 동물의숲풍) =====
const buildings = [
  { key:'welcome',  x:400, y:170, r:85 },
  { key:'showroom', x:185, y:420, r:85 },
  { key:'photo',    x:615, y:420, r:85 },
  { key:'mission',  x:400, y:660, r:85 },
];

const state = { missionDone:false, quizIndex:0, quizScore:0 };

const $ = (sel, root=document) => root.querySelector(sel);
const $$ = (sel, root=document) => [...root.querySelectorAll(sel)];

const screens = { landing:$('#landing'), loading:$('#loading'), map:$('#map') };
const world = $('#world');
const worldWrap = $('#worldWrap');
const avatar = $('#avatar');
const panelOverlay = $('#panelOverlay');
const panelBody = $('#panelBody');
const toast = $('#archiveToast');
const moveHint = $('#moveHint');

function showScreen(name){
  Object.values(screens).forEach(s=>s.classList.remove('active'));
  screens[name].classList.add('active');
}

// ---- 월드 크기 맞추기 ----
function fitWorld(){
  const size = Math.min(worldWrap.clientWidth, worldWrap.clientHeight);
  const scale = size / 800;
  world.style.transform = `scale(${scale})`;
}
window.addEventListener('resize', fitWorld);

// ---- 랜딩 -> 로딩 -> 맵 ----
$('#enterBtn').addEventListener('click', ()=>{
  showScreen('loading');
  setTimeout(()=>{
    showScreen('map');
    fitWorld();
    pos.x = 400; pos.y = 300;
    updateAvatarEl();
  }, 1200);
});

// ---- 아바타 상태 & 이동 ----
const pos = { x:400, y:300 };
let activeZone = null;
let controlsEnabled = true;
let hasMoved = false;
const SPEED = 260; // world units / sec

function updateAvatarEl(){
  avatar.style.left = pos.x + 'px';
  avatar.style.top = pos.y + 'px';
}

const keys = {};
window.addEventListener('keydown', (e)=>{
  const k = e.key.toLowerCase();
  if(['arrowup','arrowdown','arrowleft','arrowright','w','a','s','d'].includes(k)){
    keys[k] = true;
    if(k.startsWith('arrow')) e.preventDefault();
  }
});
window.addEventListener('keyup', (e)=>{ keys[e.key.toLowerCase()] = false; });

let joyVector = { x:0, y:0 };
const joyBase = $('#joyBase');
const joyKnob = $('#joyKnob');
let joyCenter = { x:0, y:0 };
const MAX_R = 30;

function updateJoy(clientX, clientY){
  let dx = clientX - joyCenter.x, dy = clientY - joyCenter.y;
  const len = Math.hypot(dx, dy);
  const clamped = Math.min(len, MAX_R);
  const angle = Math.atan2(dy, dx);
  const kx = Math.cos(angle) * clamped, ky = Math.sin(angle) * clamped;
  joyKnob.style.transform = `translate(calc(-50% + ${kx}px), calc(-50% + ${ky}px))`;
  let vx = dx / MAX_R, vy = dy / MAX_R;
  const mag = Math.hypot(vx, vy);
  if(mag > 1){ vx /= mag; vy /= mag; }
  joyVector = { x:vx, y:vy };
}
function endJoy(){
  joyVector = { x:0, y:0 };
  joyKnob.style.transform = 'translate(-50%,-50%)';
}
joyBase.addEventListener('pointerdown', (e)=>{
  const rect = joyBase.getBoundingClientRect();
  joyCenter = { x:rect.left + rect.width/2, y:rect.top + rect.height/2 };
  joyBase.setPointerCapture(e.pointerId);
  updateJoy(e.clientX, e.clientY);
});
joyBase.addEventListener('pointermove', (e)=>{
  if(e.buttons === 0 && e.pointerType !== 'touch') return;
  updateJoy(e.clientX, e.clientY);
});
joyBase.addEventListener('pointerup', endJoy);
joyBase.addEventListener('pointercancel', endJoy);
joyBase.addEventListener('lostpointercapture', endJoy);

function getInputVector(){
  let vx = 0, vy = 0;
  if(keys['arrowup'] || keys['w']) vy -= 1;
  if(keys['arrowdown'] || keys['s']) vy += 1;
  if(keys['arrowleft'] || keys['a']) vx -= 1;
  if(keys['arrowright'] || keys['d']) vx += 1;
  vx += joyVector.x; vy += joyVector.y;
  const len = Math.hypot(vx, vy);
  if(len > 1){ vx /= len; vy /= len; }
  return { x:vx, y:vy };
}

function setActiveNav(key){
  $$('.nav-btn').forEach(b => b.classList.toggle('active', b.dataset.zone === key));
}

function checkProximity(){
  let nearest = null;
  for(const b of buildings){
    const d = Math.hypot(pos.x - b.x, pos.y - b.y);
    const el = document.querySelector(`.building[data-zone="${b.key}"]`);
    if(el) el.classList.toggle('near', d < b.r);
    if(d < b.r) nearest = b.key;
  }
  if(nearest && nearest !== activeZone){
    activeZone = nearest;
    setActiveNav(nearest);
    enterZone(nearest);
  } else if(!nearest && activeZone){
    activeZone = null;
    setActiveNav(null);
  }
}

let lastTime = performance.now();
function loop(t){
  const dt = Math.min((t - lastTime) / 1000, 0.05);
  lastTime = t;
  if(screens.map.classList.contains('active') && controlsEnabled){
    const v = getInputVector();
    if(v.x !== 0 || v.y !== 0){
      if(!hasMoved){ hasMoved = true; moveHint.style.opacity = '0'; }
      pos.x = Math.max(40, Math.min(760, pos.x + v.x * SPEED * dt));
      pos.y = Math.max(40, Math.min(760, pos.y + v.y * SPEED * dt));
      if(v.x < -0.05) avatar.classList.add('face-left');
      else if(v.x > 0.05) avatar.classList.remove('face-left');
      updateAvatarEl();
      checkProximity();
    }
  }
  requestAnimationFrame(loop);
}
requestAnimationFrame(loop);

// ---- 빠른 이동(버튼/건물 클릭) ----
function fastTravel(key){
  const b = buildings.find(x => x.key === key);
  if(!b) return;
  pos.x = b.x; pos.y = b.y + 45;
  updateAvatarEl();
  activeZone = null;
  checkProximity();
}
$$('.nav-btn').forEach(btn => btn.addEventListener('click', ()=> fastTravel(btn.dataset.zone)));
$$('.building').forEach(b => b.addEventListener('click', ()=> fastTravel(b.dataset.zone)));

$('#archiveInfoBtn').addEventListener('click', ()=> showToast());

// ---- 패널 열기/닫기 ----
function openPanel(html){
  panelBody.innerHTML = html;
  panelOverlay.classList.add('open');
  controlsEnabled = false;
}
function closePanel(){
  panelOverlay.classList.remove('open');
  controlsEnabled = true;
  if(state.pendingArchiveToast){
    state.pendingArchiveToast = false;
    setTimeout(showToast, 350);
  }
}
$('#panelClose').addEventListener('click', closePanel);
panelOverlay.addEventListener('click', (e)=>{ if(e.target === panelOverlay) closePanel(); });

function enterZone(zoneKey){
  if(zoneKey === 'welcome') return renderWelcome();
  if(zoneKey === 'showroom') return renderShowroom();
  if(zoneKey === 'photo') return renderPhoto();
  if(zoneKey === 'mission') return renderMission();
}

// ---- 웰컴존 ----
function renderWelcome(){
  openPanel(`
    <div class="brand-intro">
      <div class="brand-avatar">🐰</div>
      <div>
        <h2>하루핑 HARUPING</h2>
        <div class="sub">창업 2년 차 · 캐릭터·굿즈 브랜드</div>
      </div>
    </div>
    <p>작은 토끼 캐릭터 '하루핑'과 함께하는 힐링 굿즈 브랜드예요. 팔로워 1만 명의 팬들에게 처음으로 브랜드 세계관을 직접 보여드리는 팝업을 열었어요.</p>
    <div class="quick-links">
      <button class="chip-btn" data-go="showroom">🛍️ 쇼룸 구경하기</button>
      <button class="chip-btn" data-go="photo">📸 인증샷 남기기</button>
      <button class="chip-btn" data-go="mission">🎟️ 미션 참여하기</button>
    </div>
  `);
  $$('.chip-btn').forEach(b => b.addEventListener('click', ()=>{
    closePanel();
    setTimeout(()=> fastTravel(b.dataset.go), 150);
  }));
}

// ---- 쇼룸존 ----
const products = [
  { emoji:'🧸', name:'하루핑 인형', price:'18,000원' },
  { emoji:'🏷️', name:'스티커팩', price:'5,000원' },
  { emoji:'☕', name:'머그컵', price:'14,000원' },
  { emoji:'👜', name:'에코백', price:'12,000원' },
];
function renderShowroom(){
  openPanel(`
    <h2>쇼룸존</h2>
    <div class="sub">제품을 눌러서 자세히 보기</div>
    <div class="product-grid">
      ${products.map((p,i)=>`
        <div class="product-card" data-i="${i}">
          <div class="product-thumb">${p.emoji}</div>
          <h3>${p.name}</h3>
          <div class="price">${p.price}</div>
        </div>`).join('')}
    </div>
  `);
  $$('.product-card').forEach(card=>{
    card.addEventListener('click', ()=>{
      const p = products[card.dataset.i];
      openPanel(`
        <h2>${p.emoji} ${p.name}</h2>
        <div class="sub">하루핑 HARUPING · ${p.price}</div>
        <p>하루핑 세계관을 담은 데일리 굿즈예요. 지금 스토어로 이동하면 바로 구매할 수 있어요.</p>
        <button class="btn-full" id="goStore">스토어로 이동</button>
        <button class="btn-ghost" id="backShowroom">← 쇼룸으로 돌아가기</button>
      `);
      $('#goStore').addEventListener('click', ()=> alert('실제 서비스에서는 외부 스토어(스마트스토어 등)로 연결됩니다.'));
      $('#backShowroom').addEventListener('click', renderShowroom);
    });
  });
}

// ---- 포토존 ----
function renderPhoto(){
  openPanel(`
    <h2>포토존</h2>
    <div class="sub">브랜드 세계관 배경에서 인증샷을 남겨보세요</div>
    <div class="photo-stage">🐰</div>
    <button class="btn-full" id="downloadPhoto">📥 인증샷 다운로드</button>
  `);
  $('#downloadPhoto').addEventListener('click', downloadPhotoCard);
}

function downloadPhotoCard(){
  const canvas = document.createElement('canvas');
  canvas.width = 480; canvas.height = 600;
  const ctx = canvas.getContext('2d');

  const grad = ctx.createLinearGradient(0,0,0,canvas.height);
  grad.addColorStop(0,'#FFF3DE');
  grad.addColorStop(1,'#FFE3EE');
  ctx.fillStyle = grad;
  ctx.fillRect(0,0,canvas.width,canvas.height);

  ctx.strokeStyle = '#ffffff';
  ctx.lineWidth = 10;
  ctx.strokeRect(5,5,canvas.width-10,canvas.height-10);

  ctx.font = '170px sans-serif';
  ctx.textAlign = 'center';
  ctx.fillText('🐰', canvas.width/2, canvas.height/2 + 50);

  ctx.fillStyle = '#B9924E';
  ctx.font = '700 22px sans-serif';
  ctx.fillText('HARUPING POP-IN', canvas.width/2, canvas.height - 60);

  ctx.fillStyle = '#C9A876';
  ctx.font = '13px sans-serif';
  const today = new Date().toLocaleDateString('ko-KR');
  ctx.fillText(today + ' 방문', canvas.width/2, canvas.height - 36);

  const link = document.createElement('a');
  link.download = 'haruping-popin-photo.png';
  link.href = canvas.toDataURL('image/png');
  link.click();
}

// ---- 미션굿즈존 ----
const quiz = [
  { q:'하루핑은 어떤 동물 캐릭터일까요?', opts:['토끼','고양이','곰'], answer:0 },
  { q:'하루핑 인형의 가격은 얼마일까요?', opts:['12,000원','18,000원','25,000원'], answer:1 },
  { q:'하루핑은 창업 몇 년 차 브랜드일까요?', opts:['1년 차','2년 차','5년 차'], answer:1 },
];

function renderMission(){
  state.quizIndex = 0;
  state.quizScore = 0;
  renderQuizQuestion();
}

function renderQuizQuestion(){
  if(state.quizIndex >= quiz.length) return renderCoupon();
  const q = quiz[state.quizIndex];
  openPanel(`
    <h2>미션굿즈존</h2>
    <div class="sub">질문 ${state.quizIndex+1} / ${quiz.length}</div>
    <div class="quiz-q">
      <p>${q.q}</p>
      <div class="quiz-opts">
        ${q.opts.map((o,i)=>`<button class="quiz-opt" data-i="${i}">${o}</button>`).join('')}
      </div>
    </div>
  `);
  $$('.quiz-opt').forEach(btn=>{
    btn.addEventListener('click', ()=>{
      const i = Number(btn.dataset.i);
      const correct = i === q.answer;
      $$('.quiz-opt').forEach(b => b.disabled = true);
      btn.classList.add(correct ? 'correct' : 'wrong');
      if(correct) state.quizScore++;
      setTimeout(()=>{ state.quizIndex++; renderQuizQuestion(); }, 500);
    });
  });
}

function renderCoupon(){
  const code = 'HARUPING' + Math.floor(Math.random()*90+10);
  openPanel(`
    <h2>미션 완료 🎉</h2>
    <p>${quiz.length}문제 중 ${state.quizScore}문제를 맞혔어요. 탐색 미션 완료 쿠폰을 드릴게요.</p>
    <div class="coupon-box">
      <div class="sub">구매 쿠폰 코드</div>
      <div class="coupon-code">${code}</div>
      <div class="sub">스토어 결제 시 입력하면 할인돼요</div>
    </div>
    <button class="btn-full" id="goStoreFromMission">쿠폰 들고 구매하러 가기</button>
  `);
  $('#goStoreFromMission').addEventListener('click', ()=> alert('실제 서비스에서는 외부 스토어로 연결됩니다.'));

  if(!state.missionDone){
    state.missionDone = true;
    state.pendingArchiveToast = true;
  }
}

// ---- 토스트 ----
let toastTimer;
function showToast(){
  clearTimeout(toastTimer);
  toast.classList.add('show');
  toastTimer = setTimeout(()=> toast.classList.remove('show'), 4200);
}
