// ===== POP-IN 프로토타입 =====
const zones = {
  welcome:  { x:'50%', y:'18%' },
  showroom: { x:'18%', y:'50%' },
  photo:    { x:'82%', y:'50%' },
  mission:  { x:'50%', y:'82%' },
};

const state = { missionDone:false, quizIndex:0, quizScore:0 };

const $ = (sel, root=document) => root.querySelector(sel);
const $$ = (sel, root=document) => [...root.querySelectorAll(sel)];

const screens = { landing:$('#landing'), loading:$('#loading'), map:$('#map') };
const avatar = $('#avatar');
const panelOverlay = $('#panelOverlay');
const panelBody = $('#panelBody');
const toast = $('#archiveToast');

function showScreen(name){
  Object.values(screens).forEach(s=>s.classList.remove('active'));
  screens[name].classList.add('active');
}

// ---- 랜딩 -> 로딩 -> 맵 ----
$('#enterBtn').addEventListener('click', ()=>{
  showScreen('loading');
  setTimeout(()=>{
    showScreen('map');
    moveAvatarTo('welcome', true);
  }, 1200);
});

// ---- 아바타 이동 ----
function moveAvatarTo(zoneKey, openPanel){
  const z = zones[zoneKey];
  avatar.style.setProperty('--x', z.x);
  avatar.style.setProperty('--y', z.y);

  $$('.zone-tile').forEach(t=>t.classList.toggle('near', t.dataset.zone===zoneKey));
  $$('.nav-btn').forEach(b=>b.classList.toggle('active', b.dataset.zone===zoneKey));

  if(openPanel){
    setTimeout(()=>openZonePanel(zoneKey), 550);
  }
}

$$('.zone-tile').forEach(tile=>{
  tile.addEventListener('click', ()=> moveAvatarTo(tile.dataset.zone, true));
});
$$('.nav-btn').forEach(btn=>{
  btn.addEventListener('click', ()=> moveAvatarTo(btn.dataset.zone, true));
});

$('#archiveInfoBtn').addEventListener('click', ()=> showToast());

// ---- 패널 열기/닫기 ----
function openPanel(html){
  panelBody.innerHTML = html;
  panelOverlay.classList.add('open');
}
function closePanel(){ panelOverlay.classList.remove('open'); }
$('#panelClose').addEventListener('click', closePanel);
panelOverlay.addEventListener('click', (e)=>{ if(e.target===panelOverlay) closePanel(); });

function openZonePanel(zoneKey){
  if(zoneKey==='welcome') return renderWelcome();
  if(zoneKey==='showroom') return renderShowroom();
  if(zoneKey==='photo') return renderPhoto();
  if(zoneKey==='mission') return renderMission();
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
  $$('.chip-btn').forEach(b=>b.addEventListener('click', ()=>{
    closePanel();
    setTimeout(()=> moveAvatarTo(b.dataset.go, true), 200);
  }));
}

// ---- 쇼룸존 ----
const products = [
  {emoji:'🧸', name:'하루핑 인형', price:'18,000원'},
  {emoji:'🏷️', name:'스티커팩', price:'5,000원'},
  {emoji:'☕', name:'머그컵', price:'14,000원'},
  {emoji:'👜', name:'에코백', price:'12,000원'},
];
function renderShowroom(){
  openPanel(`
    <h2>쇼룸존</h2>
    <div class="sub">제품을 눌러서 자세히 보기</div>
    <div class="product-grid">
      ${products.map((p,i)=>`
        <div class="product-card" data-i="${i}">
          <div class="product-thumb" style="background:linear-gradient(135deg,#2a2d31,#1a1c1f);">${p.emoji}</div>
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
  grad.addColorStop(0,'#2a2420');
  grad.addColorStop(1,'#14120f');
  ctx.fillStyle = grad;
  ctx.fillRect(0,0,canvas.width,canvas.height);

  ctx.strokeStyle = 'rgba(201,161,143,0.5)';
  ctx.lineWidth = 3;
  ctx.strokeRect(14,14,canvas.width-28,canvas.height-28);

  ctx.font = '160px sans-serif';
  ctx.textAlign = 'center';
  ctx.fillText('🐰', canvas.width/2, canvas.height/2 + 40);

  ctx.fillStyle = '#F5F4F1';
  ctx.font = '600 22px sans-serif';
  ctx.fillText('HARUPING POP-IN', canvas.width/2, canvas.height - 60);

  ctx.fillStyle = 'rgba(245,244,241,0.6)';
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
      $$('.quiz-opt').forEach(b=>b.disabled = true);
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
    setTimeout(showToast, 900);
  }
}

// ---- 토스트 ----
let toastTimer;
function showToast(){
  clearTimeout(toastTimer);
  toast.classList.add('show');
  toastTimer = setTimeout(()=> toast.classList.remove('show'), 4200);
}
