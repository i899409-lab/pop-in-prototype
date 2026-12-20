import * as THREE from './vendor/three.module.js';

/* ============================================================
   POP-IN 3D — DEARI(디어리) 마을
   순수 Three.js 기반 3인칭 자유이동 미니 메타버스 프로토타입
   ============================================================ */

/* ---------------- 기본 상수 ---------------- */
const PLAYER_R = 0.5;
const SPEED = 5.4;
const GRAVITY = 17;
const JUMP_FORCE = 6.6;
const WORLD_R = 56;
// 고정각 아이소메트릭 카메라 오프셋 (캐릭터가 도는 방향과 무관하게 항상 같은 각도에서
// 따라오도록 고정값으로 변경 — 조이스틱을 민 방향이 화면에서 항상 같은 방향으로
// 느껴지도록 하기 위함. 더 이상 "캐릭터 뒤"를 쫓아다니며 회전하지 않는다.)
const CAM_OFFSET = new THREE.Vector3(0, 9.4, 11.6);
// 건물(전시존 발판) 안에 들어갔을 때 자동으로 바뀌는, 더 가깝고 낮은 실내용 카메라 각도.
const CAM_OFFSET_INDOOR = new THREE.Vector3(0, 2.0, 3.6);
const CAM_LOOK_HEIGHT = 1.1;

// DEARI(디어리) 캐릭터 매핑 — 이름·외형색은 이지민의 확정된 DEARI 브랜드 설정을 따름
// (미오=고양이: 연한 갈색/크림 바탕 + 세로 줄무늬로 확정된 색 반영. 로이/보리/봄이는
// 색이 별도로 확정되어 있지 않아, 각 캐릭터 이름·분위기에 어울리는 색으로 보완함.)
const ANIMALS = ['cat', 'fox', 'dog', 'rabbit'];
const ANIMAL_INFO = {
  cat:    { emoji: '🐱', label: '미오', body: 0xfdf6e9, accent: 0xc9a47e, dark: 0xb6855a, catchphrase: '괜찮아? 더 필요한 거 없어?' },
  fox:    { emoji: '🦊', label: '로이', body: 0xf3b38a, accent: 0xfff1e2, dark: 0xd98c5a, catchphrase: '근데 만약에…' },
  dog:    { emoji: '🐶', label: '보리', body: 0xe8c89a, accent: 0xfff3dd, dark: 0xc9a06a, catchphrase: '…나도 가도 돼?' },
  rabbit: { emoji: '🐰', label: '봄이', body: 0xfff1f3, accent: 0xffd6de, dark: 0xf0b9c4, catchphrase: '앗, 저거 봐!' },
};
// 캐릭터 일러스트 원본 이미지 가로세로 비율 (스프라이트가 찌그러지지 않도록)
const CHAR_ASPECT = { dog: 512 / 498, cat: 512 / 427, fox: 512 / 491, rabbit: 392 / 512 };
const charTextureCache = {};
// 각 전시존 발판(높이 0.3)의 중심 — 스프라이트 캐릭터가 발판 가장자리를 지날 때
// 발판 테두리에 몸이 걸쳐 파묻혀 보이지 않도록, 발판 위에서는 캐릭터를 그만큼 띄워준다.
const ZONE_CENTERS = [{ x: 0, z: -18 }, { x: -18, z: 0 }, { x: 18, z: 0 }, { x: 0, z: 18 }];
const ZONE_PLATFORM_R = 5.4;
const ZONE_PLATFORM_H = 0.3;
function getFloorHeight(x, z) {
  let maxH = 0;
  const edge = 0.6;
  for (const c of ZONE_CENTERS) {
    const d = Math.hypot(x - c.x, z - c.z);
    let h = 0;
    if (d < ZONE_PLATFORM_R - edge) h = ZONE_PLATFORM_H;
    else if (d < ZONE_PLATFORM_R + edge) {
      const t = (ZONE_PLATFORM_R + edge - d) / (edge * 2);
      h = ZONE_PLATFORM_H * Math.max(0, Math.min(1, t));
    }
    if (h > maxH) maxH = h;
  }
  return maxH;
}
// 현재 서 있는 발판의 중심 (가장 가까운 전시존). 실내 카메라를 플레이어가 아니라
// 이 고정된 지점 기준으로 띄워야, 안쪽 간판·장식 옆을 지날 때 카메라가 그 소품에
// 바짝 붙어버리는 일 없이 항상 입구 쪽의 안전한 자리에서 방 안을 바라보게 된다.
function getNearestZoneCenter(x, z) {
  let best = null, bestD = Infinity;
  for (const c of ZONE_CENTERS) {
    const d = Math.hypot(x - c.x, z - c.z);
    if (d < ZONE_PLATFORM_R && d < bestD) { best = c; bestD = d; }
  }
  return best;
}
function getCharTexture(type) {
  if (!charTextureCache[type]) {
    const tex = new THREE.TextureLoader().load(`./assets/char-${type}.png`);
    if ('colorSpace' in tex) tex.colorSpace = THREE.SRGBColorSpace;
    charTextureCache[type] = tex;
  }
  return charTextureCache[type];
}

/* ---------------- 전역 상태 ---------------- */
const state = {
  phase: 'loading', // loading -> select -> playing
  charType: null,
  pos: new THREE.Vector3(0, 0, 4),
  facing: 0,
  velY: 0,
  grounded: true,
  walking: false,
  controlsEnabled: true,
  activeZone: null,
  pendingArchiveToast: false,
  quiz: { index: 0, correct: 0 },
  coupon: '',
  cameraReady: false,
};

const keys = {};
const joyVector = { x: 0, y: 0 };
let joyActive = false, joyPointerId = null;
const colliders = []; // {type:'circle', x,z,r} | {type:'rect', x,z,hw,hd}
const interactables = []; // {key,x,z,r,onTrigger}
const clickables = []; // {mesh, onClick}
const cameraOccluders = []; // 지붕/벽처럼 카메라가 뚫고 들어가면 안 되는 메시들

let scene, camera, renderer, player, playerParts, toonGrad;
let grassTex, woodTex, pathTex;
let raycaster, pointer, camRay;
const clock = new THREE.Clock();

/* ---------------- 유틸 ---------------- */
function lerpAngle(a, b, t) {
  let diff = ((b - a + Math.PI * 3) % (Math.PI * 2)) - Math.PI;
  return a + diff * t;
}
function forwardVector(angle) {
  return new THREE.Vector3(-Math.sin(angle), 0, -Math.cos(angle));
}
function roundRect(ctx, x, y, w, h, r) {
  ctx.beginPath();
  ctx.moveTo(x + r, y);
  ctx.arcTo(x + w, y, x + w, y + h, r);
  ctx.arcTo(x + w, y + h, x, y + h, r);
  ctx.arcTo(x, y + h, x, y, r);
  ctx.arcTo(x, y, x + w, y, r);
  ctx.closePath();
}
function makeToonGradient() {
  const c = document.createElement('canvas');
  c.width = 6; c.height = 1;
  const ctx = c.getContext('2d');
  const steps = [78, 118, 158, 198, 230, 255];
  const img = ctx.createImageData(6, 1);
  for (let i = 0; i < 6; i++) {
    img.data[i * 4] = steps[i]; img.data[i * 4 + 1] = steps[i];
    img.data[i * 4 + 2] = steps[i]; img.data[i * 4 + 3] = 255;
  }
  ctx.putImageData(img, 0, 0);
  const tex = new THREE.CanvasTexture(c);
  tex.minFilter = THREE.NearestFilter; tex.magFilter = THREE.NearestFilter;
  return tex;
}
function toonMat(color, map) {
  const opt = { color, gradientMap: toonGrad };
  if (map) opt.map = map;
  return new THREE.MeshToonMaterial(opt);
}

/* ---- 절차적 텍스처 (실제 자연스러운 질감을 흉내내기 위한 캔버스 생성 텍스처) ---- */
function hexToRgb(hex) { return [(hex >> 16) & 255, (hex >> 8) & 255, hex & 255]; }
function shade([r, g, b], amt) {
  return `rgb(${Math.max(0, Math.min(255, r + amt))},${Math.max(0, Math.min(255, g + amt))},${Math.max(0, Math.min(255, b + amt))})`;
}
function makeGrassTexture(baseHex) {
  const size = 256;
  const c = document.createElement('canvas'); c.width = size; c.height = size;
  const ctx = c.getContext('2d');
  const base = hexToRgb(baseHex);
  ctx.fillStyle = shade(base, 0); ctx.fillRect(0, 0, size, size);
  for (let i = 0; i < 2600; i++) {
    const x = Math.random() * size, y = Math.random() * size;
    const dark = Math.random() < 0.5;
    ctx.fillStyle = shade(base, dark ? -(10 + Math.random() * 20) : (8 + Math.random() * 18));
    ctx.globalAlpha = 0.5;
    ctx.fillRect(x, y, 1.6, 1.6);
  }
  ctx.globalAlpha = 1;
  // 풀잎 느낌의 짧은 선
  for (let i = 0; i < 500; i++) {
    const x = Math.random() * size, y = Math.random() * size;
    ctx.strokeStyle = shade(base, -(15 + Math.random() * 25));
    ctx.lineWidth = 1;
    ctx.beginPath(); ctx.moveTo(x, y); ctx.lineTo(x + (Math.random() - 0.5) * 3, y - 3 - Math.random() * 3); ctx.stroke();
  }
  const tex = new THREE.CanvasTexture(c);
  tex.wrapS = tex.wrapT = THREE.RepeatWrapping;
  tex.repeat.set(26, 26);
  return tex;
}
function makeWoodTexture(baseHex) {
  const size = 128;
  const c = document.createElement('canvas'); c.width = size; c.height = size;
  const ctx = c.getContext('2d');
  const base = hexToRgb(baseHex);
  ctx.fillStyle = shade(base, 0); ctx.fillRect(0, 0, size, size);
  for (let i = 0; i < 20; i++) {
    const x = (i / 20) * size + (Math.random() - 0.5) * 4;
    ctx.strokeStyle = shade(base, Math.random() < 0.5 ? -22 : 14);
    ctx.globalAlpha = 0.5 + Math.random() * 0.3;
    ctx.lineWidth = 1 + Math.random() * 2;
    ctx.beginPath();
    ctx.moveTo(x, 0);
    for (let y = 0; y <= size; y += 16) ctx.lineTo(x + Math.sin(y * 0.1 + i) * 3, y);
    ctx.stroke();
  }
  ctx.globalAlpha = 1;
  const tex = new THREE.CanvasTexture(c);
  tex.wrapS = tex.wrapT = THREE.RepeatWrapping;
  tex.repeat.set(1, 3);
  return tex;
}
function makeRoofTexture(baseHex) {
  const size = 256;
  const c = document.createElement('canvas'); c.width = size; c.height = size;
  const ctx = c.getContext('2d');
  const base = hexToRgb(baseHex);
  ctx.fillStyle = shade(base, 10); ctx.fillRect(0, 0, size, size);
  const rows = 8, cols = 8;
  for (let r = 0; r < rows; r++) {
    for (let col = 0; col < cols; col++) {
      const w = size / cols, h = size / rows;
      const x = col * w + (r % 2 === 0 ? 0 : w / 2);
      const y = r * h;
      ctx.fillStyle = shade(base, (r + col) % 2 === 0 ? -14 : 4);
      ctx.beginPath();
      ctx.arc(x, y + h * 0.3, w * 0.62, 0, Math.PI, false);
      ctx.fill();
    }
  }
  const tex = new THREE.CanvasTexture(c);
  tex.wrapS = tex.wrapT = THREE.RepeatWrapping;
  tex.repeat.set(3, 2);
  return tex;
}
function makePathTexture(baseHex) {
  const size = 256;
  const c = document.createElement('canvas'); c.width = size; c.height = size;
  const ctx = c.getContext('2d');
  const base = hexToRgb(baseHex);
  ctx.fillStyle = shade(base, 0); ctx.fillRect(0, 0, size, size);
  for (let i = 0; i < 70; i++) {
    const x = Math.random() * size, y = Math.random() * size, r = 10 + Math.random() * 16;
    ctx.fillStyle = shade(base, Math.random() < 0.5 ? -10 : 8);
    ctx.globalAlpha = 0.55;
    ctx.beginPath(); ctx.ellipse(x, y, r, r * 0.7, Math.random() * Math.PI, 0, Math.PI * 2); ctx.fill();
  }
  ctx.globalAlpha = 1;
  const tex = new THREE.CanvasTexture(c);
  tex.wrapS = tex.wrapT = THREE.RepeatWrapping;
  tex.repeat.set(4, 10);
  return tex;
}
function makeStripeTexture(color1, color2) {
  const size = 64;
  const c = document.createElement('canvas'); c.width = size; c.height = size;
  const ctx = c.getContext('2d');
  const hex = (n) => '#' + n.toString(16).padStart(6, '0');
  const stripes = 8;
  for (let i = 0; i < stripes; i++) {
    ctx.fillStyle = i % 2 === 0 ? hex(color1) : hex(color2);
    ctx.fillRect(i * (size / stripes), 0, size / stripes, size);
  }
  const tex = new THREE.CanvasTexture(c);
  tex.wrapS = tex.wrapT = THREE.RepeatWrapping;
  return tex;
}
function buildAwning(x, z, color1, color2) {
  // 가게 입구 위 줄무늬 차양 — 상점가 느낌을 내기 위한 소품 (존마다 색이 달라 외형 구분이 쉬워짐)
  const g = new THREE.Group();
  const tex = makeStripeTexture(color1, color2);
  const canopy = new THREE.Mesh(new THREE.BoxGeometry(3.4, 0.12, 1.1), new THREE.MeshToonMaterial({ color: 0xffffff, map: tex, gradientMap: toonGrad }));
  canopy.rotation.x = -0.25;
  canopy.position.set(0, 2.55, 1.75);
  canopy.castShadow = true;
  g.add(canopy);
  for (let i = 0; i < 9; i++) {
    const t = i / 8;
    const scallop = new THREE.Mesh(new THREE.ConeGeometry(0.19, 0.3, 8), new THREE.MeshToonMaterial({ color: i % 2 === 0 ? color1 : color2, gradientMap: toonGrad }));
    scallop.rotation.x = Math.PI;
    scallop.position.set((t - 0.5) * 3.3, 2.18, 2.26);
    g.add(scallop);
  }
  [-1.55, 1.55].forEach((dx) => {
    const pole = new THREE.Mesh(new THREE.CylinderGeometry(0.035, 0.035, 2.55, 6), toonMat(0xffffff));
    pole.position.set(dx, 1.28, 2.26);
    g.add(pole);
  });
  g.position.set(x, 0, z);
  scene.add(g);
}
function buildCraftTable(x, z) {
  const g = new THREE.Group();
  const table = new THREE.Mesh(new THREE.BoxGeometry(1.3, 0.62, 0.7), toonMat(0xead9b6, woodTex));
  table.position.y = 0.31; table.castShadow = true; table.receiveShadow = true;
  g.add(table);
  const kiln = new THREE.Mesh(new THREE.CylinderGeometry(0.22, 0.26, 0.4, 12), toonMat(0xf3b38a));
  kiln.position.set(-0.25, 0.82, 0); kiln.castShadow = true;
  g.add(kiln);
  const glow = new THREE.Mesh(new THREE.SphereGeometry(0.1, 10, 10), new THREE.MeshBasicMaterial({ color: 0xfff3c9 }));
  glow.position.set(-0.25, 0.9, 0.2);
  g.add(glow);
  const basket = new THREE.Mesh(new THREE.CylinderGeometry(0.18, 0.14, 0.22, 12), toonMat(0xc9a47e, woodTex));
  basket.position.set(0.35, 0.73, 0.05); basket.castShadow = true;
  g.add(basket);
  [0xfdf6e9, 0xff9ec4, 0xcfe9ff].forEach((col, i) => {
    const yarn = new THREE.Mesh(new THREE.SphereGeometry(0.08, 8, 8), toonMat(col));
    yarn.position.set(0.35 + Math.cos(i * 2) * 0.08, 0.86, 0.05 + Math.sin(i * 2) * 0.08);
    g.add(yarn);
  });
  g.position.set(x, 0, z);
  scene.add(g);
}
function makeLabelSprite(emoji, text, bg = 'rgba(255,255,255,0.95)') {
  const c = document.createElement('canvas');
  c.width = 256; c.height = 108;
  const ctx = c.getContext('2d');
  ctx.fillStyle = bg;
  roundRect(ctx, 4, 4, 248, 100, 26); ctx.fill();
  ctx.textAlign = 'center';
  ctx.font = '52px sans-serif';
  ctx.fillText(emoji, 128, 62);
  ctx.font = 'bold 24px sans-serif';
  ctx.fillStyle = '#5B4636';
  ctx.fillText(text, 128, 94);
  const tex = new THREE.CanvasTexture(c);
  const mat = new THREE.SpriteMaterial({ map: tex, depthTest: true });
  const spr = new THREE.Sprite(mat);
  spr.scale.set(2.4, 1.0, 1);
  return spr;
}
function addCircleCollider(x, z, r) { colliders.push({ type: 'circle', x, z, r }); }
function addRectCollider(x, z, hw, hd) { colliders.push({ type: 'rect', x, z, hw, hd }); }
function addInteractable(def) { interactables.push(def); }
function addClickable(mesh, onClick) { mesh.userData.__onClick = onClick; clickables.push(mesh); }

/* ---------------- 캐릭터(동물) 생성 ---------------- */
function buildCharacter(type, scale = 1) {
  // 2D 일러스트 스프라이트 기반 캐릭터 (사용자가 전달한 레퍼런스 이미지 사용).
  // 항상 카메라를 향하는 빌보드라, 이동 방향에 따라 실제로 도는 모습은 없지만
  // 그만큼 절차적 3D 모델로는 낼 수 없던 그림체를 그대로 보여줄 수 있다.
  const g = new THREE.Group();
  g.userData.type = type;

  const aspect = CHAR_ASPECT[type] || 1;
  const height = 1.6 * scale;
  const width = height * aspect;

  const tex = getCharTexture(type);
  const mat = new THREE.SpriteMaterial({ map: tex, transparent: true });
  const sprite = new THREE.Sprite(mat);
  sprite.center.set(0.5, 0);
  sprite.scale.set(width, height, 1);
  sprite.position.y = 0;
  sprite.userData.baseScale = { w: width, h: height };
  g.add(sprite);

  // 그림자(바닥 블롭)
  const shadow = new THREE.Mesh(
    new THREE.CircleGeometry(0.4 * scale, 16),
    new THREE.MeshBasicMaterial({ color: 0x000000, transparent: true, opacity: 0.18 })
  );
  shadow.rotation.x = -Math.PI / 2;
  shadow.position.y = 0.02;
  g.add(shadow);

  return { group: g, parts: { sprite } };
}

/* ---------------- 장식 소품 ---------------- */
function addTree(x, z) {
  const g = new THREE.Group();
  const trunk = new THREE.Mesh(new THREE.CylinderGeometry(0.14, 0.18, 0.9, 8), toonMat(0xb98a5a));
  trunk.position.y = 0.45; trunk.castShadow = true;
  g.add(trunk);
  const leafColors = [0x8fd868, 0x7fd168, 0x9fe078];
  for (let i = 0; i < 3; i++) {
    const leaf = new THREE.Mesh(new THREE.SphereGeometry(0.55 - i * 0.08, 10, 10), toonMat(leafColors[i % leafColors.length]));
    leaf.position.set(Math.sin(i) * 0.12, 1.15 + i * 0.38, Math.cos(i) * 0.1);
    leaf.castShadow = true;
    g.add(leaf);
  }
  g.position.set(x, 0, z);
  scene.add(g);
  addCircleCollider(x, z, 0.5);
}
function addBush(x, z) {
  const g = new THREE.Group();
  for (let i = 0; i < 3; i++) {
    const s = new THREE.Mesh(new THREE.SphereGeometry(0.28 + Math.random() * 0.08, 8, 8), toonMat(0x8fd868));
    s.position.set((Math.random() - 0.5) * 0.4, 0.22, (Math.random() - 0.5) * 0.4);
    s.castShadow = true; s.receiveShadow = true;
    g.add(s);
  }
  g.position.set(x, 0, z);
  scene.add(g);
}
function addFlower(x, z, color) {
  const g = new THREE.Group();
  const stem = new THREE.Mesh(new THREE.CylinderGeometry(0.015, 0.015, 0.22, 5), toonMat(0x6fae4a));
  stem.position.y = 0.11;
  g.add(stem);
  const bloom = new THREE.Mesh(new THREE.SphereGeometry(0.06, 6, 6), toonMat(color));
  bloom.position.y = 0.24;
  g.add(bloom);
  g.position.set(x, 0, z);
  scene.add(g);
}
function buildRestTree(x, z) {
  const g = new THREE.Group();
  const trunk = new THREE.Mesh(new THREE.CylinderGeometry(0.34, 0.46, 2.6, 10), toonMat(0xc9a47e, woodTex));
  trunk.position.y = 1.3; trunk.castShadow = true;
  g.add(trunk);
  const leafColors = [0xd6d8c2, 0xc3cf9e, 0xaebf86];
  for (let i = 0; i < 3; i++) {
    const leaf = new THREE.Mesh(new THREE.SphereGeometry(1.55 - i * 0.22, 12, 12), toonMat(leafColors[i]));
    leaf.position.set(Math.sin(i * 2) * 0.3, 3.1 + i * 0.95, Math.cos(i * 2) * 0.25);
    leaf.castShadow = true;
    g.add(leaf);
  }
  // 이끼 쿠션(벤치 대용) — DEARI 팝업 기획의 '이끼 위 잠든 미오' 디테일을 오마주
  const cushion = new THREE.Mesh(new THREE.SphereGeometry(0.62, 14, 10), toonMat(0xaebf86));
  cushion.scale.set(1, 0.42, 1);
  cushion.position.set(1.5, 0.22, 0.6);
  cushion.castShadow = true; cushion.receiveShadow = true;
  g.add(cushion);
  g.position.set(x, 0, z);
  scene.add(g);
  addCircleCollider(x, z, 0.55);
  addCircleCollider(x + 1.5, z + 0.6, 0.6);
}

/* ---------------- 파빌리온(4개 공간) ---------------- */
/* ---- 소품 키트 (공간이 휑해 보이지 않도록 밀도를 채우는 재사용 장식 함수들) ---- */
function buildLamp(x, z) {
  const g = new THREE.Group();
  const pole = new THREE.Mesh(new THREE.CylinderGeometry(0.05, 0.07, 1.6, 8), toonMat(0xcfae7a, woodTex));
  pole.position.y = 0.8; pole.castShadow = true;
  g.add(pole);
  const capBase = new THREE.Mesh(new THREE.ConeGeometry(0.22, 0.22, 8), toonMat(0xe09aae));
  capBase.position.y = 1.72; g.add(capBase);
  const glow = new THREE.Mesh(new THREE.SphereGeometry(0.13, 10, 10), new THREE.MeshBasicMaterial({ color: 0xfff3c9 }));
  glow.position.y = 1.54; g.add(glow);
  g.position.set(x, 0, z);
  scene.add(g);
}
function buildBench(x, z, rotY = 0) {
  const g = new THREE.Group();
  const seat = new THREE.Mesh(new THREE.BoxGeometry(1.1, 0.1, 0.42), toonMat(0xd9b98a, woodTex));
  seat.position.y = 0.42; seat.castShadow = true; seat.receiveShadow = true;
  g.add(seat);
  const back = new THREE.Mesh(new THREE.BoxGeometry(1.1, 0.4, 0.08), toonMat(0xd9b98a, woodTex));
  back.position.set(0, 0.66, -0.18); back.castShadow = true;
  g.add(back);
  [-0.46, 0.46].forEach((lx) => {
    const leg = new THREE.Mesh(new THREE.BoxGeometry(0.08, 0.4, 0.38), toonMat(0xb98a5a));
    leg.position.set(lx, 0.2, 0); g.add(leg);
  });
  g.rotation.y = rotY;
  g.position.set(x, 0, z);
  scene.add(g);
}
function buildFlowerBed(x, z, colors) {
  const ring = new THREE.Mesh(new THREE.TorusGeometry(0.56, 0.08, 8, 16), toonMat(0xc9a47e, woodTex));
  ring.rotation.x = Math.PI / 2; ring.position.set(x, 0.09, z);
  scene.add(ring);
  const dirt = new THREE.Mesh(new THREE.CircleGeometry(0.5, 16), toonMat(0x8a6a48));
  dirt.rotation.x = -Math.PI / 2; dirt.position.set(x, 0.07, z);
  scene.add(dirt);
  for (let i = 0; i < 6; i++) {
    const a = (i / 6) * Math.PI * 2;
    addFlower(x + Math.cos(a) * 0.32, z + Math.sin(a) * 0.32, colors[i % colors.length]);
  }
}
function buildBunting(x, z, rotY, width, colors, height = 2.5) {
  const count = Math.max(5, Math.round(width / 0.35));
  const g = new THREE.Group();
  for (let i = 0; i < count; i++) {
    const t = i / (count - 1);
    const lx = (t - 0.5) * width;
    const sag = Math.sin(t * Math.PI) * 0.16;
    const flag = new THREE.Mesh(new THREE.ConeGeometry(0.12, 0.2, 3), toonMat(colors[i % colors.length]));
    flag.rotation.z = Math.PI;
    flag.position.set(lx, -sag, 0);
    g.add(flag);
  }
  g.rotation.y = rotY;
  g.position.set(x, height, z);
  scene.add(g);
}
function buildCrateStack(x, z) {
  const g = new THREE.Group();
  [[0, 0.17, 0, 0xc9a47e], [0.32, 0.17, 0.06, 0xd9b98a], [0.14, 0.5, 0.02, 0xead9b6]].forEach(([dx, dy, dz, col]) => {
    const c = new THREE.Mesh(new THREE.BoxGeometry(0.34, 0.32, 0.34), toonMat(col, woodTex));
    c.position.set(dx, dy, dz); c.castShadow = true; c.receiveShadow = true;
    g.add(c);
  });
  g.position.set(x, 0, z);
  scene.add(g);
}
function buildShelfUnit(x, z, rotY) {
  const g = new THREE.Group();
  const back = new THREE.Mesh(new THREE.BoxGeometry(1.7, 1.35, 0.08), toonMat(0xead9b6, woodTex));
  back.position.set(0, 0.76, -0.1); g.add(back);
  const itemCols = [0xfdf6e9, 0xf3b38a, 0xd6d8c2, 0xe8e2cf];
  [0.22, 0.72, 1.22].forEach((y, row) => {
    const shelf = new THREE.Mesh(new THREE.BoxGeometry(1.6, 0.05, 0.34), toonMat(0xc9a47e, woodTex));
    shelf.position.set(0, y, 0.06); shelf.castShadow = true;
    g.add(shelf);
    for (let i = 0; i < 3; i++) {
      const item = new THREE.Mesh(new THREE.SphereGeometry(0.1, 8, 8), toonMat(itemCols[(row + i) % itemCols.length]));
      item.position.set(-0.55 + i * 0.55, y + 0.12, 0.06);
      item.castShadow = true;
      g.add(item);
    }
  });
  g.rotation.y = rotY;
  g.position.set(x, 0, z);
  scene.add(g);
}
function buildRug(x, z, r, color) {
  const rug = new THREE.Mesh(new THREE.CircleGeometry(r, 24), toonMat(color));
  rug.rotation.x = -Math.PI / 2;
  rug.position.set(x, 0.17, z);
  rug.receiveShadow = true;
  scene.add(rug);
}
function buildGiftBoxPile(x, z) {
  const g = new THREE.Group();
  [[0, 0.18, 0, 0.36, 0xffd0dc], [0.3, 0.13, 0.22, 0.26, 0xcfe9ff], [-0.26, 0.15, 0.18, 0.3, 0xfff1c9]].forEach(([dx, dy, dz, s, col]) => {
    const box = new THREE.Mesh(new THREE.BoxGeometry(s, s, s), toonMat(col));
    box.position.set(dx, dy, dz); box.castShadow = true;
    g.add(box);
    const ribbon = new THREE.Mesh(new THREE.BoxGeometry(s * 1.02, s * 0.18, s * 0.18), toonMat(0xffffff));
    ribbon.position.set(dx, dy, dz); g.add(ribbon);
    const ribbon2 = new THREE.Mesh(new THREE.BoxGeometry(s * 0.18, s * 0.18, s * 1.02), toonMat(0xffffff));
    ribbon2.position.set(dx, dy, dz); g.add(ribbon2);
  });
  g.position.set(x, 0, z);
  scene.add(g);
}
function buildTreasureChest(x, z) {
  const g = new THREE.Group();
  const base = new THREE.Mesh(new THREE.BoxGeometry(0.62, 0.34, 0.4), toonMat(0xc9a47e, woodTex));
  base.position.y = 0.2; base.castShadow = true;
  g.add(base);
  const lid = new THREE.Mesh(new THREE.CylinderGeometry(0.21, 0.21, 0.4, 12, 1, false, 0, Math.PI), toonMat(0xd9b98a, woodTex));
  lid.rotation.z = Math.PI / 2; lid.position.set(0, 0.37, 0); lid.castShadow = true;
  g.add(lid);
  const latch = new THREE.Mesh(new THREE.SphereGeometry(0.06, 8, 8), toonMat(0xffd66b));
  latch.position.set(0, 0.34, 0.2); g.add(latch);
  g.position.set(x, 0, z);
  scene.add(g);
}
function buildBalloonCluster(x, z, colors) {
  colors.forEach((col, i) => {
    const g = new THREE.Group();
    const balloon = new THREE.Mesh(new THREE.SphereGeometry(0.22, 10, 10), toonMat(col));
    balloon.scale.set(1, 1.2, 1);
    balloon.position.y = 1.7 + i * 0.05;
    balloon.castShadow = true;
    g.add(balloon);
    const string = new THREE.Mesh(new THREE.CylinderGeometry(0.01, 0.01, 1.3, 4), toonMat(0xcccccc));
    string.position.y = 1.0; g.add(string);
    g.position.set(x + (i - (colors.length - 1) / 2) * 0.3, 0, z);
    scene.add(g);
    g.userData.baseY = 0;
    g.userData.phase = i * 1.3;
    g.userData.__floating = true;
    floatingItems.push(g);
  });
}
function buildFencePost(x, z, rotY, len = 1.2) {
  const g = new THREE.Group();
  [-len / 2, len / 2].forEach((dx) => {
    const post = new THREE.Mesh(new THREE.CylinderGeometry(0.04, 0.04, 0.5, 6), toonMat(0xead9b6, woodTex));
    post.position.set(dx, 0.25, 0); g.add(post);
  });
  const rail = new THREE.Mesh(new THREE.BoxGeometry(len, 0.07, 0.04), toonMat(0xead9b6, woodTex));
  rail.position.y = 0.34; g.add(rail);
  const rail2 = new THREE.Mesh(new THREE.BoxGeometry(len, 0.07, 0.04), toonMat(0xead9b6, woodTex));
  rail2.position.y = 0.15; g.add(rail2);
  g.rotation.y = rotY;
  g.position.set(x, 0, z);
  scene.add(g);
}
function buildStreetPhotoSpot(x, z, c1, c2, label) {
  // 4개 전시존 말고도 오솔길 중간중간에 그냥 들러서 찍을 수 있는 작은 포토 스팟
  const g = new THREE.Group();
  const arch = new THREE.Mesh(new THREE.TorusGeometry(1.05, 0.12, 10, 20, Math.PI), toonMat(c1));
  arch.position.set(0, 1.2, 0);
  arch.castShadow = true;
  g.add(arch);
  [-1.05, 1.05].forEach((dx) => {
    const pole = new THREE.Mesh(new THREE.CylinderGeometry(0.075, 0.075, 1.2, 8), toonMat(c2));
    pole.position.set(dx, 0.6, 0);
    pole.castShadow = true;
    g.add(pole);
  });
  const heart = new THREE.Mesh(new THREE.SphereGeometry(0.17, 10, 10), toonMat(0xff9ec4));
  heart.position.set(0, 1.2, 0.08);
  g.add(heart);
  const mark = new THREE.Mesh(new THREE.RingGeometry(0.32, 0.42, 20), new THREE.MeshBasicMaterial({ color: 0xffffff, side: THREE.DoubleSide }));
  mark.rotation.x = -Math.PI / 2;
  mark.position.set(0, 0.03, 0.6);
  g.add(mark);
  g.position.set(x, 0, z);
  scene.add(g);
  buildFlowerBed(x - 1.5, z + 0.8, [c1, 0xffffff]);
  buildFlowerBed(x + 1.5, z + 0.8, [c1, 0xffffff]);
  addInteractable({ key: `streetphoto-${x}-${z}`, x, z: z + 0.7, r: 2.3, emoji: '📷', name: label || '포토 스팟', isPhoto: true });
}
function buildFountain(x, z) {
  // 마을 광장 느낌을 더하는 분수대 — 동숲 스타일 랜드마크
  const g = new THREE.Group();
  const base = new THREE.Mesh(new THREE.CylinderGeometry(1.5, 1.6, 0.4, 20), toonMat(0xe9e2d0));
  base.position.y = 0.2; base.castShadow = true; base.receiveShadow = true; g.add(base);
  const water = new THREE.Mesh(new THREE.CylinderGeometry(1.3, 1.3, 0.12, 20), new THREE.MeshToonMaterial({ color: 0x9adfe8, gradientMap: toonGrad, transparent: true, opacity: 0.88 }));
  water.position.y = 0.46; g.add(water);
  const mid = new THREE.Mesh(new THREE.CylinderGeometry(0.22, 0.3, 0.9, 12), toonMat(0xe9e2d0));
  mid.position.y = 0.85; mid.castShadow = true; g.add(mid);
  const bowl = new THREE.Mesh(new THREE.CylinderGeometry(0.55, 0.5, 0.18, 16), toonMat(0xffffff));
  bowl.position.y = 1.3; bowl.castShadow = true; g.add(bowl);
  const spout = new THREE.Mesh(new THREE.ConeGeometry(0.16, 0.4, 10), toonMat(0xffd66b));
  spout.position.y = 1.58; g.add(spout);
  for (let i = 0; i < 5; i++) {
    const ang = (i / 5) * Math.PI * 2;
    const pad = new THREE.Mesh(new THREE.CircleGeometry(0.22, 10), toonMat(0x8fd98a));
    pad.rotation.x = -Math.PI / 2;
    pad.position.set(Math.cos(ang) * 1.0, 0.53, Math.sin(ang) * 1.0);
    pad.userData.__floating = true; pad.userData.baseY = 0.53; pad.userData.phase = i * 1.3;
    g.add(pad); floatingItems.push(pad);
  }
  g.position.set(x, 0, z);
  scene.add(g);
  addCircleCollider(x, z, 1.7);
  buildFlowerBed(x - 2.2, z - 1.1, [0x7fd1e8, 0xffffff]);
  buildFlowerBed(x + 2.2, z + 1.1, [0x7fd1e8, 0xffffff]);
}
function buildMarketStall(x, z, c1, c2) {
  // 작은 노점 — 길거리에 생활감을 더하는 소품 (상호작용 없음)
  const g = new THREE.Group();
  const counter = new THREE.Mesh(new THREE.BoxGeometry(1.9, 0.72, 0.75), toonMat(0xf7e5c9, woodTex));
  counter.position.y = 0.36; counter.castShadow = true; g.add(counter);
  const board = new THREE.Mesh(new THREE.BoxGeometry(1.9, 0.08, 0.78), toonMat(0xffffff));
  board.position.y = 0.73; g.add(board);
  [[-0.55, 0xffd0dc], [0, 0xfff1c9], [0.55, 0xcfe9ff]].forEach(([dx, c]) => {
    const jar = new THREE.Mesh(new THREE.CylinderGeometry(0.17, 0.17, 0.3, 10), toonMat(c));
    jar.position.set(dx, 0.9, 0);
    jar.castShadow = true;
    g.add(jar);
  });
  g.position.set(x, 0, z);
  scene.add(g);
  addRectCollider(x, z, 1.0, 0.45);
  buildAwning(x, z - 0.1, c1, c2);
  buildCrateStack(x + 1.4, z + 0.6);
}
function buildPlayground(x, z) {
  // 그네 — 마을이 살아있는 느낌을 주는 놀이기구 소품
  const g = new THREE.Group();
  const frameMat = toonMat(0xead9b6, woodTex);
  [-0.9, 0.9].forEach((dx) => {
    const leg1 = new THREE.Mesh(new THREE.CylinderGeometry(0.06, 0.06, 1.6, 8), frameMat);
    leg1.position.set(dx, 0.8, -0.5); leg1.rotation.x = 0.22; leg1.castShadow = true; g.add(leg1);
    const leg2 = new THREE.Mesh(new THREE.CylinderGeometry(0.06, 0.06, 1.6, 8), frameMat);
    leg2.position.set(dx, 0.8, 0.5); leg2.rotation.x = -0.22; leg2.castShadow = true; g.add(leg2);
  });
  const bar = new THREE.Mesh(new THREE.CylinderGeometry(0.06, 0.06, 1.9, 8), frameMat);
  bar.rotation.z = Math.PI / 2; bar.position.y = 1.55; g.add(bar);
  [-0.5, 0.5].forEach((dx, i) => {
    const rope1 = new THREE.Mesh(new THREE.CylinderGeometry(0.02, 0.02, 0.95, 6), toonMat(0xd9b98a));
    rope1.position.set(dx - 0.12, 1.1, 0); g.add(rope1);
    const rope2 = new THREE.Mesh(new THREE.CylinderGeometry(0.02, 0.02, 0.95, 6), toonMat(0xd9b98a));
    rope2.position.set(dx + 0.12, 1.1, 0); g.add(rope2);
    const seat = new THREE.Mesh(new THREE.BoxGeometry(0.4, 0.06, 0.22), toonMat([0xffb3c6, 0x9fd0ea][i]));
    seat.position.set(dx, 0.62, 0); seat.castShadow = true; g.add(seat);
  });
  g.position.set(x, 0, z);
  scene.add(g);
  addRectCollider(x, z, 1.1, 0.7);
}
function buildMailbox(x, z) {
  const g = new THREE.Group();
  const pole = new THREE.Mesh(new THREE.CylinderGeometry(0.05, 0.06, 0.75, 8), toonMat(0xead9b6, woodTex));
  pole.position.y = 0.38; g.add(pole);
  const box = new THREE.Mesh(new THREE.CapsuleGeometry(0.17, 0.32, 4, 10), toonMat(0xff9ec4));
  box.rotation.z = Math.PI / 2;
  box.position.set(0, 0.8, 0);
  box.castShadow = true;
  g.add(box);
  const flag = new THREE.Mesh(new THREE.ConeGeometry(0.1, 0.18, 8), toonMat(0xffd66b));
  flag.position.set(0.22, 0.95, 0);
  flag.rotation.z = -Math.PI / 2;
  g.add(flag);
  g.position.set(x, 0, z);
  scene.add(g);
}

function buildPavilionShell(x, z, roofColor, roofType) {
  const g = new THREE.Group();
  const baseR = 5.4;

  const platform = new THREE.Mesh(new THREE.CylinderGeometry(baseR, baseR, 0.3, 24), toonMat(0xfdf6e9, woodTex));
  platform.position.y = 0.15;
  platform.receiveShadow = true;
  platform.castShadow = true;
  g.add(platform);

  const pillarPositions = [
    [-3.3, -3.3], [3.3, -3.3], [-3.3, 3.3], [3.3, 3.3],
  ];
  pillarPositions.forEach(([px, pz]) => {
    const pillar = new THREE.Mesh(new THREE.CylinderGeometry(0.22, 0.26, 2.7, 10), toonMat(0xead9b6, woodTex));
    pillar.position.set(px, 1.65, pz);
    pillar.castShadow = true; pillar.receiveShadow = true;
    g.add(pillar);
    addCircleCollider(x + px, z + pz, 0.42);
  });

  // 지붕은 발판 반경(baseR=5.4)보다 작게 만들어서, 추적 카메라가 발판 바깥에 있을 때
  // 항상 지붕 바깥에도 있도록 보장한다 (카메라가 지붕에 파묻히는 문제 방지).
  let roof;
  if (roofType === 'cone' || roofType === 'coneFlag') {
    roof = new THREE.Mesh(new THREE.ConeGeometry(4.9, 1.9, 20), toonMat(roofColor, makeRoofTexture(roofColor)));
  } else {
    roof = new THREE.Mesh(new THREE.BoxGeometry(10.0, 0.5, 8.0), toonMat(roofColor, makeRoofTexture(roofColor)));
    roof.rotation.x = -0.09;
  }
  roof.position.y = 3.35;
  roof.castShadow = true;
  g.add(roof);
  cameraOccluders.push(roof);

  if (roofType === 'coneFlag') {
    const pole = new THREE.Mesh(new THREE.CylinderGeometry(0.03, 0.03, 0.6, 6), toonMat(0xd9c9a8));
    pole.position.y = 4.4;
    g.add(pole);
    const flag = new THREE.Mesh(new THREE.ConeGeometry(0.22, 0.4, 3), toonMat(0xff9ec4));
    flag.rotation.z = Math.PI / 2;
    flag.position.set(0.18, 4.5, 0);
    g.add(flag);
  }

  // 뒷벽 (충돌 O)
  const wall = new THREE.Mesh(new THREE.BoxGeometry(6.6, 2.4, 0.3), toonMat(0xfdf6e9, woodTex));
  wall.position.set(0, 1.5, -4.6);
  wall.castShadow = true; wall.receiveShadow = true;
  g.add(wall);
  addRectCollider(x, z - 4.6, 3.35, 0.3);
  cameraOccluders.push(wall);

  g.position.set(x, 0, z);
  scene.add(g);
  return g;
}

function buildSignPost(x, z, emoji, text, bg) {
  const sprite = makeLabelSprite(emoji, text, bg);
  sprite.position.set(x, 3.0, z);
  scene.add(sprite);
}

/* ===== 웰컴존 ===== */
function buildWelcomeZone(npcType) {
  const x = 0, z = -18;
  buildPavilionShell(x, z, 0xe9a9b8, 'cone');
  buildSignPost(x, z, '🏠', '웰컴존', 'rgba(255,236,245,0.96)');
  buildAwning(x, z, 0xe9a9b8, 0xfff0f4);

  const { group: npc } = buildCharacter(npcType, 1.05);
  npc.position.set(x, ZONE_PLATFORM_H, z + 1.6);
  npc.rotation.y = Math.PI;
  scene.add(npc);

  // 작은 환영 배너
  const banner = new THREE.Mesh(new THREE.PlaneGeometry(2.4, 0.9), new THREE.MeshToonMaterial({ color: 0xffffff, gradientMap: toonGrad, side: THREE.DoubleSide }));
  banner.position.set(x, 2.1, z - 4.3);
  scene.add(banner);

  // 공간을 채우는 소품들: 러그, 벤치, 선물상자, 풍선, 입구 깃발 장식
  buildRug(x, z + 1.0, 1.9, 0xffe3ee);
  buildBench(x - 2.5, z + 0.2, Math.PI * 0.32);
  buildBench(x + 2.5, z + 0.2, -Math.PI * 0.32);
  buildGiftBoxPile(x - 2.4, z - 2.7);
  buildBalloonCluster(x + 2.3, z - 2.7, [0xff9ec4, 0xffd66b, 0xcfe9ff]);
  buildBunting(x, z + 3.3, 0, 6.0, [0xff9ec4, 0xffd66b, 0xcfe9ff, 0xffffff], 2.75);
  buildFlowerBed(x - 4.4, z + 2.2, [0xff9ec4, 0xffffff]);
  buildFlowerBed(x + 4.4, z + 2.2, [0xff9ec4, 0xffffff]);

  addInteractable({
    key: 'welcome', x, z: z + 0.6, r: 3.0,
    emoji: ANIMAL_INFO[npcType].emoji, name: ANIMAL_INFO[npcType].label,
    lines: [
      `안녕! 나는 디어리 마을에 사는 ${ANIMAL_INFO[npcType].label}이야. "${ANIMAL_INFO[npcType].catchphrase}"`,
      'DEARI(디어리)는 "사랑하는, 나에게."라는 마음으로 만든 작은 친구들의 힐링 캐릭터 브랜드야.',
      '여기는 그 디어리 마을을 그대로 옮겨온 메타버스 팝업스토어 "POP-IN"이야.',
      '디어리 상점, 포토존, 미션굿즈존까지 전부 걸어서 자유롭게 둘러볼 수 있어. 편하게 즐기다 가!',
    ],
  });
}

/* ===== 쇼룸존 (디어리 굿즈 — 이지민의 DEARI 브랜드 확정 굿즈 라인업 반영) ===== */
const PRODUCTS = [
  { name: '말랑이 키링 인형', price: '22,000원', shape: 'plush', color: 0xfdf6e9 },
  { name: '스토리 키링북', price: '9,000원', shape: 'book', color: 0xf7e5c9 },
  { name: '사쉐 키링', price: '12,000원', shape: 'sachet', color: 0xd6d8c2 },
  { name: '워리스톤', price: '7,000원', shape: 'stone', color: 0xe8e2cf },
];
function buildProductMesh(p) {
  const g = new THREE.Group();
  if (p.shape === 'plush') {
    const body = new THREE.Mesh(new THREE.SphereGeometry(0.24, 14, 14), toonMat(p.color));
    body.scale.set(1, 0.92, 1);
    body.position.y = 0.28; g.add(body);
    [-1, 1].forEach((s) => {
      const ear = new THREE.Mesh(new THREE.ConeGeometry(0.07, 0.13, 8), toonMat(p.color));
      ear.position.set(s * 0.13, 0.48, 0); g.add(ear);
    });
    const ring = new THREE.Mesh(new THREE.TorusGeometry(0.06, 0.016, 8, 16), toonMat(0xcfcfcf));
    ring.position.set(0, 0.56, 0); g.add(ring);
  } else if (p.shape === 'book') {
    const body = new THREE.Mesh(new THREE.BoxGeometry(0.3, 0.38, 0.08), toonMat(p.color));
    body.position.y = 0.3; g.add(body);
    const spine = new THREE.Mesh(new THREE.BoxGeometry(0.03, 0.38, 0.08), toonMat(0xc9a47e));
    spine.position.set(-0.135, 0.3, 0); g.add(spine);
    const ring = new THREE.Mesh(new THREE.TorusGeometry(0.05, 0.014, 8, 16), toonMat(0xcfcfcf));
    ring.position.set(-0.1, 0.51, 0); g.add(ring);
  } else if (p.shape === 'sachet') {
    const body = new THREE.Mesh(new THREE.CapsuleGeometry(0.14, 0.14, 6, 10), toonMat(p.color));
    body.position.y = 0.3; g.add(body);
    const ribbon = new THREE.Mesh(new THREE.TorusGeometry(0.07, 0.025, 6, 12, Math.PI), toonMat(0xf3b38a));
    ribbon.position.set(0, 0.46, 0); ribbon.rotation.x = Math.PI / 2; g.add(ribbon);
    const ring = new THREE.Mesh(new THREE.TorusGeometry(0.05, 0.014, 8, 16), toonMat(0xcfcfcf));
    ring.position.set(0, 0.56, 0); g.add(ring);
  } else if (p.shape === 'stone') {
    const body = new THREE.Mesh(new THREE.SphereGeometry(0.22, 16, 12), toonMat(p.color));
    body.scale.set(1, 0.55, 0.78);
    body.position.y = 0.17; g.add(body);
  }
  return g;
}
function buildShowroomZone() {
  const x = -18, z = 0;
  buildPavilionShell(x, z, 0xa8c9d6, 'box');
  buildSignPost(x, z, '🛍️', '쇼룸존', 'rgba(230,248,255,0.96)');
  buildAwning(x, z, 0xa8c9d6, 0xeaf6ff);

  const angles = [-0.9, -0.3, 0.3, 0.9];
  PRODUCTS.forEach((p, i) => {
    const px = x + Math.sin(angles[i]) * 2.9;
    const pz = z - 2.0 + Math.cos(angles[i]) * 1.0;
    const pedestal = new THREE.Mesh(new THREE.CylinderGeometry(0.42, 0.46, 0.55, 14), toonMat(0xffffff));
    pedestal.position.set(px, 0.42, pz);
    pedestal.castShadow = true; pedestal.receiveShadow = true;
    scene.add(pedestal);
    addRectCollider(px, pz, 0.48, 0.48);

    const item = buildProductMesh(p);
    item.position.set(px, 0.7, pz);
    item.userData.baseY = 0.7;
    item.userData.phase = i;
    scene.add(item);
    addClickable(item, () => openProductDialogue(p));
    item.children.forEach((c) => addClickable(c, () => openProductDialogue(p)));
    item.userData.__floating = true;
    floatingItems.push(item);
  });

  // 공간을 채우는 소품들: 선반, 러그, 입구 장식, 화분
  buildShelfUnit(x - 2.3, z - 4.0, 0);
  buildShelfUnit(x + 2.3, z - 4.0, 0);
  buildRug(x, z - 1.4, 2.3, 0xeaf6ff);
  buildCrateStack(x - 2.6, z + 2.6);
  buildFlowerBed(x + 2.7, z + 2.6, [0x7fd1e8, 0xffffff]);
  buildBunting(x, z + 3.3, 0, 6.0, [0xa8c9d6, 0xffffff, 0xf3b38a, 0xfdf6e9], 2.75);

  // 디어리 굿즈 제작 체험 (상품 제작/가공 화면 데모)
  buildCraftTable(x + 1.7, z + 0.9);
  addInteractable({
    key: 'craft', x: x + 1.7, z: z + 0.9, r: 1.8,
    emoji: '🧵', name: '디어리 공방',
    onTrigger: () => openCraft(),
  });

  addInteractable({
    key: 'showroom', x, z: z - 1.2, r: 3.4,
    emoji: '🛍️', name: '디어리 상점',
    lines: ['디어리 굿즈 상점이에요. 선반 위 상품을 직접 클릭해서 구경해보세요!'],
  });
}
const floatingItems = [];

/* ---------------- 마을을 돌아다니는 디어리 캐릭터들 ---------------- */
const wanderers = [];
function spawnWanderer(type, x, z) {
  const built = buildCharacter(type, 0.95);
  built.group.position.set(x, 0, z);
  scene.add(built.group);
  wanderers.push({
    group: built.group,
    sprite: built.parts.sprite,
    pos: { x, z },
    target: { x, z },
    speed: 0.7 + Math.random() * 0.5,
    pauseUntil: 0,
    phase: Math.random() * 10,
  });
}
function pickWanderTarget() {
  const ang = Math.random() * Math.PI * 2;
  const r = 4 + Math.random() * 17;
  return { x: Math.cos(ang) * r, z: Math.sin(ang) * r };
}
function spawnVillageWanderers(excludeType) {
  const types = ANIMALS.filter((a) => a !== excludeType);
  const count = 5;
  for (let i = 0; i < count; i++) {
    const type = types[i % types.length];
    const start = pickWanderTarget();
    spawnWanderer(type, start.x, start.z);
  }
}
function updateWanderers(dt, t) {
  wanderers.forEach((w) => {
    const dx = w.target.x - w.pos.x;
    const dz = w.target.z - w.pos.z;
    const dist = Math.hypot(dx, dz);
    if (dist < 0.3) {
      if (!w.pauseUntil) w.pauseUntil = t + 1 + Math.random() * 2.5;
      if (t >= w.pauseUntil) {
        w.target = pickWanderTarget();
        w.pauseUntil = 0;
      }
    } else {
      const step = Math.min(w.speed * dt, dist);
      w.pos.x += (dx / dist) * step;
      w.pos.z += (dz / dist) * step;
      if (w.sprite && Math.abs(dx) > 0.01) {
        const base = w.sprite.userData.baseScale;
        w.sprite.scale.x = dx < 0 ? -Math.abs(base.w) : Math.abs(base.w);
      }
    }
    const bob = Math.abs(Math.sin(t * 5 + w.phase)) * 0.05;
    w.group.position.set(w.pos.x, getFloorHeight(w.pos.x, w.pos.z) + bob, w.pos.z);
  });
}

function openProductDialogue(p) {
  openDialogue({
    emoji: '🛍️', name: p.name,
    lines: [`${p.name} · ${p.price}`, '디어리 작은 친구들과 함께하는 굿즈예요. 지금 팝업에서만 만날 수 있어요.'],
    opts: [{ text: '🛒 스토어로 이동하기(목업)', action: () => { closeDialogue(); showToastNow('🛍️ 실제 서비스에서는 여기서 스토어로 연결돼요 (프로토타입 목업).'); } }],
  });
}

/* ===== 포토존 ===== */
function buildPhotoZone() {
  const x = 18, z = 0;
  buildPavilionShell(x, z, 0xe8c06e, 'cone');
  buildSignPost(x, z, '📸', '포토존', 'rgba(255,248,230,0.96)');
  buildAwning(x, z, 0xe8c06e, 0xfff6e0);

  const backdrop = new THREE.Mesh(
    new THREE.CylinderGeometry(3.6, 3.6, 2.6, 24, 1, true, Math.PI * 0.25, Math.PI * 1.5),
    new THREE.MeshToonMaterial({ color: 0xffe3ee, gradientMap: toonGrad, side: THREE.BackSide })
  );
  backdrop.position.set(x, 1.3, z - 1.2);
  backdrop.receiveShadow = true;
  scene.add(backdrop);

  const arch = new THREE.Mesh(new THREE.TorusGeometry(1.5, 0.16, 10, 24, Math.PI), toonMat(0xff9ec4));
  arch.position.set(x, 1.7, z - 2.4);
  arch.castShadow = true;
  scene.add(arch);
  addRectCollider(x, z - 2.4, 1.6, 0.3);

  const mark = new THREE.Mesh(new THREE.RingGeometry(0.4, 0.5, 20), new THREE.MeshBasicMaterial({ color: 0xffffff, side: THREE.DoubleSide }));
  mark.rotation.x = -Math.PI / 2;
  mark.position.set(x, 0.17, z + 1.0);
  scene.add(mark);

  // 공간을 채우는 소품들: 풍선, 화단, 가로등, 마스코트 인형
  buildBalloonCluster(x - 2.0, z - 2.0, [0xffd0dc, 0xfff1c9, 0xcfe9ff]);
  buildBalloonCluster(x + 2.0, z - 2.0, [0xffd0dc, 0xfff1c9, 0xcfe9ff]);
  buildFlowerBed(x - 2.7, z + 2.4, [0xffd66b, 0xffffff]);
  buildFlowerBed(x + 2.7, z + 2.4, [0xffd66b, 0xffffff]);
  buildLamp(x - 2.1, z - 0.2);
  buildLamp(x + 2.1, z - 0.2);
  const mascot = buildProductMesh({ shape: 'plush', color: 0xfdf6e9 });
  mascot.scale.set(2.1, 2.1, 2.1);
  mascot.position.set(x, 0, z - 3.2);
  scene.add(mascot);

  addInteractable({
    key: 'photo', x, z: z + 1.0, r: 2.8,
    emoji: '📸', name: '포토존',
    isPhoto: true,
  });
}

/* ===== 미션굿즈존 ===== */
const QUIZ = [
  { q: 'DEARI(디어리)의 슬로건은 무엇일까요?', opts: ['사랑하는, 나에게.', '언제나 네 곁에.', '오늘도 수고했어.'], correct: 0 },
  { q: '디어리 마을 캐릭터 미오는 어떤 동물일까요?', opts: ['여우', '고양이', '친칠라'], correct: 1 },
  { q: '이 팝업 공간은 시즌이 끝나면 어떻게 될까요?', opts: ['완전히 사라진다', '상설 아카이브로 남아 다시 방문할 수 있다', '다른 브랜드로 바뀐다'], correct: 1 },
];
function buildMissionZone(npcType) {
  const x = 0, z = 18;
  buildPavilionShell(x, z, 0xa3b97c, 'coneFlag');
  buildSignPost(x, z, '🎯', '미션굿즈존', 'rgba(240,250,230,0.96)');
  buildAwning(x, z, 0xa3b97c, 0xeef5e0);

  const { group: npc } = buildCharacter(npcType, 1.0);
  npc.position.set(x, ZONE_PLATFORM_H, z - 1.4);
  scene.add(npc);

  // 떠다니는 미션 상자
  for (let i = 0; i < 3; i++) {
    const box = new THREE.Mesh(new THREE.BoxGeometry(0.34, 0.34, 0.34), toonMat([0xffd66b, 0xff9ec4, 0x7fd1e8][i]));
    box.position.set(x + Math.cos(i * 2.1) * 2.6, 1.3 + i * 0.1, z + Math.sin(i * 2.1) * 2.6 - 1);
    box.rotation.y = i;
    box.castShadow = true;
    scene.add(box);
    box.userData.__spin = true;
    floatingItems.push(box);
  }

  // 공간을 채우는 소품들: 러그, 보물상자, 깃발, 화단
  buildRug(x, z - 1.2, 2.0, 0xeef5e0);
  buildTreasureChest(x - 2.3, z - 2.8);
  buildTreasureChest(x + 2.3, z - 2.8);
  buildFlowerBed(x - 4.3, z + 2.2, [0xffd66b, 0xff9ec4]);
  buildFlowerBed(x + 4.3, z + 2.2, [0xffd66b, 0xff9ec4]);
  buildBunting(x, z + 3.3, 0, 6.0, [0xa3b97c, 0xffd66b, 0xffffff, 0xff9ec4], 2.75);

  addInteractable({
    key: 'mission', x, z: z - 0.4, r: 3.0,
    emoji: ANIMAL_INFO[npcType].emoji, name: ANIMAL_INFO[npcType].label,
    onTrigger: () => startQuiz(),
  });
}

/* ---------------- 퀴즈 / 쿠폰 ---------------- */
function startQuiz() {
  state.quiz.index = 0;
  state.quiz.correct = 0;
  askQuizQuestion();
}
function askQuizQuestion() {
  const q = QUIZ[state.quiz.index];
  openDialogue({
    emoji: '🎯', name: `미션 ${state.quiz.index + 1}/${QUIZ.length}`,
    lines: [q.q],
    opts: q.opts.map((opt, i) => ({
      text: opt,
      action: () => answerQuiz(i === q.correct),
    })),
  });
}
function answerQuiz(isCorrect) {
  if (isCorrect) state.quiz.correct++;
  state.quiz.index++;
  if (state.quiz.index < QUIZ.length) {
    askQuizQuestion();
  } else {
    finishQuiz();
  }
}
function finishQuiz() {
  const code = 'DEARI' + Math.floor(10 + Math.random() * 89);
  state.coupon = code;
  openDialogue({
    emoji: '🎁', name: '미션 완료!',
    lines: [
      `${QUIZ.length}문제 중 ${state.quiz.correct}문제를 맞혔어요. 수고하셨어요!`,
      '아래 쿠폰 코드로 디어리 굿즈 구매 시 할인을 받을 수 있어요.',
      `🎫 쿠폰 코드: ${code}`,
    ],
    opts: [{ text: '확인', action: () => closeDialogue() }],
  });
  state.pendingArchiveToast = true;
}

/* ---------------- 대화창 UI ---------------- */
const dlgEl = document.getElementById('dialogue');
const dlgPortrait = document.getElementById('dlgPortrait');
const dlgName = document.getElementById('dlgName');
const dlgText = document.getElementById('dlgText');
const dlgOpts = document.getElementById('dlgOpts');
const dlgClose = document.getElementById('dlgClose');

function openDialogue({ emoji, name, lines, opts }) {
  state.controlsEnabled = false;
  dlgEl.classList.remove('hidden');
  dlgPortrait.textContent = emoji;
  dlgName.textContent = name;
  dlgText.innerHTML = lines.map((l) => `<p style="margin:0 0 6px;">${l}</p>`).join('');
  dlgOpts.innerHTML = '';
  if (opts && opts.length) {
    opts.forEach((o) => {
      const btn = document.createElement('button');
      btn.className = 'dlg-opt' + (opts.length === 1 ? ' primary' : '');
      btn.textContent = o.text;
      btn.onclick = o.action;
      dlgOpts.appendChild(btn);
    });
  } else {
    const btn = document.createElement('button');
    btn.className = 'dlg-opt primary';
    btn.textContent = '닫기';
    btn.onclick = () => closeDialogue();
    dlgOpts.appendChild(btn);
  }
}
function closeDialogue() {
  dlgEl.classList.add('hidden');
  state.controlsEnabled = true;
  if (state.pendingArchiveToast) {
    state.pendingArchiveToast = false;
    setTimeout(showToast, 300);
  }
}
dlgClose.onclick = closeDialogue;

/* ---------------- 기획 설명 (마을 설명서) ---------------- */
const planGuideEl = document.getElementById('planGuide');
const planGuideBtn = document.getElementById('planGuideBtn');
function openPlanGuide() {
  state.controlsEnabled = false;
  planGuideEl.classList.remove('hidden');
}
function closePlanGuide() {
  planGuideEl.classList.add('hidden');
  state.controlsEnabled = true;
}
document.getElementById('planGuideClose').addEventListener('click', closePlanGuide);
document.getElementById('planGuideStart').addEventListener('click', closePlanGuide);
planGuideBtn.addEventListener('click', openPlanGuide);

/* ---------------- 디어리 굿즈 제작 체험 ---------------- */
const CRAFT_RECIPES = {
  fluff: { emoji: '🐾', name: '말랑이 키링 인형' },
  ribbon: { emoji: '🎀', name: '사쉐 키링' },
  wood: { emoji: '📖', name: '스토리 키링북' },
};
const craftEl = document.getElementById('craftPanel');
const craftIngredientsEl = document.getElementById('craftIngredients');
const craftOvenEl = document.getElementById('craftOven');
const craftBarEl = document.getElementById('craftBar');
const craftStatusEl = document.getElementById('craftStatus');
const craftResultEl = document.getElementById('craftResult');
const craftMakeBtn = document.getElementById('craftMakeBtn');
const craftSubEl = document.getElementById('craftSub');
let craftSelected = null;
let craftTimer = null;

function resetCraftPanel() {
  craftSelected = null;
  craftSubEl.textContent = '재료를 하나 골라서 나만의 굿즈를 만들어보세요';
  craftStatusEl.textContent = '재료를 선택해주세요';
  craftBarEl.style.width = '0%';
  craftMakeBtn.disabled = true;
  craftMakeBtn.textContent = '제작하기';
  craftIngredientsEl.classList.remove('hidden');
  craftOvenEl.classList.remove('hidden');
  craftResultEl.classList.add('hidden');
  document.querySelectorAll('.craft-ing').forEach((b) => b.classList.remove('selected'));
  if (craftTimer) { clearInterval(craftTimer); craftTimer = null; }
}
function openCraft() {
  resetCraftPanel();
  state.controlsEnabled = false;
  craftEl.classList.remove('hidden');
}
function closeCraft() {
  craftEl.classList.add('hidden');
  state.controlsEnabled = true;
  if (craftTimer) { clearInterval(craftTimer); craftTimer = null; }
}
document.querySelectorAll('.craft-ing').forEach((btn) => {
  btn.addEventListener('click', () => {
    if (craftMakeBtn.textContent !== '제작하기') return;
    document.querySelectorAll('.craft-ing').forEach((b) => b.classList.remove('selected'));
    btn.classList.add('selected');
    craftSelected = btn.dataset.ing;
    craftMakeBtn.disabled = false;
    craftStatusEl.textContent = '준비 완료! 제작하기를 눌러보세요';
  });
});
craftMakeBtn.addEventListener('click', () => {
  if (!craftResultEl.classList.contains('hidden')) { resetCraftPanel(); return; }
  if (!craftSelected || craftMakeBtn.disabled) return;
  craftMakeBtn.disabled = true;
  const steps = ['재료 손질 중...', '모양 잡는 중...', '마무리 중...'];
  let pct = 0, stepIdx = 0;
  craftStatusEl.textContent = steps[0];
  craftTimer = setInterval(() => {
    pct += 4;
    craftBarEl.style.width = Math.min(pct, 100) + '%';
    const nextStep = Math.floor(pct / 34);
    if (nextStep !== stepIdx && nextStep < steps.length) { stepIdx = nextStep; craftStatusEl.textContent = steps[stepIdx]; }
    if (pct >= 100) {
      clearInterval(craftTimer); craftTimer = null;
      const result = CRAFT_RECIPES[craftSelected];
      document.getElementById('craftResultEmoji').textContent = result.emoji;
      document.getElementById('craftResultName').textContent = result.name;
      craftIngredientsEl.classList.add('hidden');
      craftOvenEl.classList.add('hidden');
      craftResultEl.classList.remove('hidden');
      craftMakeBtn.textContent = '다시 만들기';
      craftMakeBtn.disabled = false;
    }
  }, 60);
});
document.getElementById('craftClose').addEventListener('click', closeCraft);

/* ---------------- 토스트 ---------------- */
const toastEl = document.getElementById('archiveToast');
function showToast() {
  toastEl.classList.add('show');
  setTimeout(() => toastEl.classList.remove('show'), 4200);
}
function showToastNow(text) {
  toastEl.innerHTML = text;
  showToast();
    setTimeout(() => { toastEl.innerHTML = '🍃 팝업이 끝나도 이 마을은 <b>상설 아카이브</b>로 남아요. 디어리 친구들이 언제든 기다리고 있을게요.'; }, 4300);
}

/* ---------------- 포즈 / 촬영 UI ---------------- */
const poseBar = document.getElementById('poseBar');
const snapBtn = document.getElementById('snapBtn');
let currentPose = null;
function setPose(pose) {
  currentPose = pose;
  const sprite = playerParts.sprite;
  if (sprite) {
    const base = sprite.userData.baseScale;
    if (pose === 'wave') {
      sprite.scale.set(base.w * 1.12, base.h * 1.12, 1);
      sprite.material.rotation = 0.14;
    } else if (pose === 'heart') {
      sprite.scale.set(base.w * 1.12, base.h * 1.12, 1);
      sprite.material.rotation = -0.1;
    } else if (pose === 'jump') {
      sprite.scale.set(base.w * 1.08, base.h * 1.08, 1);
    }
  }
  if (pose === 'jump' && state.grounded) { state.velY = JUMP_FORCE * 0.85; state.grounded = false; }
}
function resetPose() {
  currentPose = null;
  const sprite = playerParts.sprite;
  if (sprite) {
    const base = sprite.userData.baseScale;
    sprite.scale.set(base.w, base.h, 1);
    sprite.material.rotation = 0;
  }
}
document.querySelectorAll('.pose-btn[data-pose]').forEach((btn) => {
  btn.addEventListener('click', () => setPose(btn.dataset.pose));
});
snapBtn.addEventListener('click', () => capturePhoto());

function capturePhoto() {
  renderer.render(scene, camera);
  const srcCanvas = renderer.domElement;
  const out = document.createElement('canvas');
  out.width = srcCanvas.width;
  out.height = srcCanvas.height;
  const ctx = out.getContext('2d');
  ctx.drawImage(srcCanvas, 0, 0);

  const pad = Math.round(out.width * 0.03);
  ctx.fillStyle = 'rgba(255,255,255,0.92)';
  roundRect(ctx, pad, out.height - pad - out.height * 0.09, out.width - pad * 2, out.height * 0.09, 18);
  ctx.fill();
  ctx.fillStyle = '#5B4636';
  ctx.font = `bold ${Math.round(out.height * 0.035)}px sans-serif`;
  ctx.textAlign = 'left';
  ctx.fillText('🐾 DEARI × POP-IN', pad + 18, out.height - pad - out.height * 0.035);
  ctx.textAlign = 'right';
  ctx.font = `${Math.round(out.height * 0.022)}px sans-serif`;
  ctx.fillText(new Date().toLocaleDateString('ko-KR'), out.width - pad - 18, out.height - pad - out.height * 0.035);

  const url = out.toDataURL('image/png');
  const a = document.createElement('a');
  a.href = url;
  a.download = 'deari-popin-3d-photo.png';
  document.body.appendChild(a);
  a.click();
  a.remove();
  showToastNow('📸 사진이 다운로드 폴더에 저장됐어요!');
}

/* ---------------- 입력 ---------------- */
window.addEventListener('keydown', (e) => {
  const k = e.key.toLowerCase();
  keys[k] = true;
  if (['w', 'a', 's', 'd', 'arrowup', 'arrowdown', 'arrowleft', 'arrowright', ' '].includes(k)) e.preventDefault();
  if (k === ' ' && state.phase === 'playing') doJump();
  if (k === 'e' && state.phase === 'playing') tryInteract();
});
window.addEventListener('keyup', (e) => { keys[e.key.toLowerCase()] = false; });

function doJump() {
  if (state.grounded && state.controlsEnabled) {
    state.velY = JUMP_FORCE;
    state.grounded = false;
  }
}

/* 조이스틱 */
const joyBase = document.getElementById('joyBase');
const joyKnob = document.getElementById('joyKnob');
const MAX_R = 32;
function joyHandlePointer(e) {
  const rect = joyBase.getBoundingClientRect();
  const cx = rect.left + rect.width / 2, cy = rect.top + rect.height / 2;
  let dx = e.clientX - cx, dy = e.clientY - cy;
  const dist = Math.hypot(dx, dy);
  if (dist > MAX_R) { dx = (dx / dist) * MAX_R; dy = (dy / dist) * MAX_R; }
  joyKnob.style.transform = `translate(calc(-50% + ${dx}px), calc(-50% + ${dy}px))`;
  joyVector.x = dx / MAX_R;
  joyVector.y = dy / MAX_R;
}
joyBase.addEventListener('pointerdown', (e) => {
  joyActive = true; joyPointerId = e.pointerId;
  joyBase.setPointerCapture(e.pointerId);
  joyHandlePointer(e);
});
joyBase.addEventListener('pointermove', (e) => { if (joyActive && e.pointerId === joyPointerId) joyHandlePointer(e); });
function joyRelease(e) {
  if (!joyActive || e.pointerId !== joyPointerId) return;
  joyActive = false; joyVector.x = 0; joyVector.y = 0;
  joyKnob.style.transform = 'translate(-50%,-50%)';
}
joyBase.addEventListener('pointerup', joyRelease);
joyBase.addEventListener('pointercancel', joyRelease);

document.getElementById('jumpBtn').addEventListener('click', doJump);
document.getElementById('interactBtn').addEventListener('click', tryInteract);

function getInputVector() {
  let x = 0, z = 0;
  if (keys['w'] || keys['arrowup']) z -= 1;
  if (keys['s'] || keys['arrowdown']) z += 1;
  if (keys['a'] || keys['arrowleft']) x -= 1;
  if (keys['d'] || keys['arrowright']) x += 1;
  x += joyVector.x; z += joyVector.y;
  const len = Math.hypot(x, z);
  if (len > 1) { x /= len; z /= len; }
  return { x, z };
}

/* ---------------- 클릭/탭 → 상품 레이캐스트 ---------------- */
function onPointerTap(clientX, clientY) {
  if (!raycaster || state.phase !== 'playing' || !dlgEl.classList.contains('hidden')) return;
  const rect = renderer.domElement.getBoundingClientRect();
  pointer.x = ((clientX - rect.left) / rect.width) * 2 - 1;
  pointer.y = -((clientY - rect.top) / rect.height) * 2 + 1;
  raycaster.setFromCamera(pointer, camera);
  const hits = raycaster.intersectObjects(clickables, true);
  if (hits.length) {
    let obj = hits[0].object;
    while (obj && !obj.userData.__onClick) obj = obj.parent;
    if (obj && obj.userData.__onClick) obj.userData.__onClick();
  }
}
window.addEventListener('pointerdown', (e) => {
  if (e.target.closest('#hud') || e.target.closest('.overlay-screen') || e.target.closest('.dialogue')) return;
  onPointerTap(e.clientX, e.clientY);
});

/* ---------------- 상호작용 근접 체크 ---------------- */
const promptBubble = document.getElementById('promptBubble');
const interactBtn = document.getElementById('interactBtn');
let nearTarget = null;

function tryInteract() {
  if (!nearTarget || !dlgEl.classList.contains('hidden')) return;
  if (nearTarget.onTrigger) nearTarget.onTrigger();
  else openDialogue({ emoji: nearTarget.emoji, name: nearTarget.name, lines: nearTarget.lines });
}

function checkProximity() {
  let found = null;
  for (const it of interactables) {
    const d = Math.hypot(state.pos.x - it.x, state.pos.z - it.z);
    if (d < it.r) { found = it; break; }
  }
  nearTarget = found && !found.isPhoto ? found : null;
  promptBubble.classList.toggle('hidden', !nearTarget || !dlgEl.classList.contains('hidden'));
  interactBtn.classList.toggle('hidden', !nearTarget || !dlgEl.classList.contains('hidden'));

  const inPhoto = found && found.isPhoto;
  poseBar.classList.toggle('hidden', !inPhoto);
  if (!inPhoto && currentPose) resetPose();
}

/* ---------------- 충돌 처리 ---------------- */
function resolveCollision(nx, nz) {
  let x = nx, z = nz;
  for (const c of colliders) {
    if (c.type === 'circle') {
      const dx = x - c.x, dz = z - c.z;
      const dist = Math.hypot(dx, dz) || 0.0001;
      const minDist = c.r + PLAYER_R;
      if (dist < minDist) {
        const push = minDist - dist;
        x += (dx / dist) * push;
        z += (dz / dist) * push;
      }
    } else {
      const halfW = c.hw + PLAYER_R, halfD = c.hd + PLAYER_R;
      const dx = x - c.x, dz = z - c.z;
      if (Math.abs(dx) < halfW && Math.abs(dz) < halfD) {
        const overlapX = halfW - Math.abs(dx);
        const overlapZ = halfD - Math.abs(dz);
        if (overlapX < overlapZ) x += Math.sign(dx || 1) * overlapX;
        else z += Math.sign(dz || 1) * overlapZ;
      }
    }
  }
  const d0 = Math.hypot(x, z);
  if (d0 > WORLD_R) { x = (x / d0) * WORLD_R; z = (z / d0) * WORLD_R; }
  return { x, z };
}

/* ---------------- 월드 생성 ---------------- */
function buildWorld(playerType) {
  scene = new THREE.Scene();
  scene.background = new THREE.Color(0xd9f0f5);
  scene.fog = new THREE.Fog(0xd9f0f5, 36, 95);

  camera = new THREE.PerspectiveCamera(55, window.innerWidth / window.innerHeight, 0.1, 400);

  const canvas = document.getElementById('c');
  renderer = new THREE.WebGLRenderer({ canvas, antialias: true, preserveDrawingBuffer: true });
  renderer.setPixelRatio(Math.min(window.devicePixelRatio, 2));
  renderer.setSize(window.innerWidth, window.innerHeight);
  renderer.shadowMap.enabled = true;
  renderer.shadowMap.type = THREE.PCFSoftShadowMap;
  if ('outputColorSpace' in renderer) renderer.outputColorSpace = THREE.SRGBColorSpace;

  toonGrad = makeToonGradient();
  grassTex = makeGrassTexture(0x9fd66f);
  woodTex = makeWoodTexture(0xf7e5c9);
  pathTex = makePathTexture(0xe6d3ab);

  const hemi = new THREE.HemisphereLight(0xfff8ec, 0xc7cdae, 1.05);
  scene.add(hemi);
  const sun = new THREE.DirectionalLight(0xfff1d9, 1.5);
  sun.position.set(14, 22, 10);
  sun.castShadow = true;
  sun.shadow.mapSize.set(1536, 1536);
  sun.shadow.camera.left = -42; sun.shadow.camera.right = 42;
  sun.shadow.camera.top = 42; sun.shadow.camera.bottom = -42;
  sun.shadow.camera.far = 70;
  sun.shadow.bias = -0.0015;
  scene.add(sun);

  // 바닥
  const ground = new THREE.Mesh(new THREE.CircleGeometry(60, 56), toonMat(0x9fd66f, grassTex));
  ground.rotation.x = -Math.PI / 2;
  ground.receiveShadow = true;
  scene.add(ground);

  // 중앙 광장 + 이정표
  const plaza = new THREE.Mesh(new THREE.CircleGeometry(3.2, 28), toonMat(0xfff0d8));
  plaza.rotation.x = -Math.PI / 2;
  plaza.position.y = 0.01;
  plaza.receiveShadow = true;
  scene.add(plaza);
  const signPole = new THREE.Mesh(new THREE.CylinderGeometry(0.08, 0.1, 1.6, 8), toonMat(0xd9b98a));
  signPole.position.y = 0.8;
  scene.add(signPole);
  const signBoard = new THREE.Mesh(new THREE.BoxGeometry(1.3, 0.5, 0.08), toonMat(0xffffff));
  signBoard.position.y = 1.55;
  scene.add(signBoard);
  // 중앙 이정표는 얇은 장식물이라 충돌 처리를 두지 않음 (주 이동 경로를 막지 않도록)

  // 휴식의 나무 — DEARI 팝업 기획의 '휴식의 숲 · 중앙 큰 나무' 모티프를 작은
  // 상징물로 가져온 랜드마크 (오솔길을 막지 않도록 대각선 빈 공간에 배치)
  buildRestTree(8.2, 7.4);
  buildRestTree(-8.2, -7.4);

  // 경로
  const pathMat = toonMat(0xe6d3ab, pathTex);
  [[0, -9, 0, 18, false], [0, 9, 0, 18, false], [-9, 0, 18, 0, true], [9, 0, 18, 0, true]].forEach(([cx, cz, w, l, rotated]) => {
    const path = new THREE.Mesh(new THREE.PlaneGeometry(rotated ? l : w + 2.2, rotated ? w + 2.2 : l), pathMat);
    path.rotation.x = -Math.PI / 2;
    path.position.set(cx, 0.008, cz);
    path.receiveShadow = true;
    scene.add(path);
  });

  // 장식
  const flowerColors = [0xff9ec4, 0xffd66b, 0xffffff, 0x7fd1e8];
  for (let i = 0; i < 26; i++) {
    const ang = Math.random() * Math.PI * 2;
    const r = 24 + Math.random() * 28;
    const x = Math.cos(ang) * r, z = Math.sin(ang) * r;
    if (Math.random() < 0.5) addTree(x, z); else addBush(x, z);
  }
  for (let i = 0; i < 34; i++) {
    const ang = Math.random() * Math.PI * 2;
    const r = 6 + Math.random() * 46;
    addFlower(Math.cos(ang) * r, Math.sin(ang) * r, flowerColors[i % flowerColors.length]);
  }
  // 안쪽(오솔길 주변) 여백도 휑하지 않도록 소품으로 채움
  for (let i = 0; i < 16; i++) {
    const ang = Math.random() * Math.PI * 2;
    const r = 9 + Math.random() * 11;
    if (Math.random() < 0.6) addBush(Math.cos(ang) * r, Math.sin(ang) * r);
    else addFlower(Math.cos(ang) * r, Math.sin(ang) * r, flowerColors[i % flowerColors.length]);
  }

  // 오솔길 양옆 꾸미기 (화단 → 가로등 → 벤치/울타리 순으로 안쪽→바깥쪽 배치)
  const pathDirs = [
    { dx: 0, dz: -1 }, { dx: 0, dz: 1 }, { dx: -1, dz: 0 }, { dx: 1, dz: 0 },
  ];
  pathDirs.forEach((d) => {
    const perp = d.dz !== 0 ? { dx: 1, dz: 0 } : { dx: 0, dz: 1 };
    [-1, 1].forEach((side) => {
      const off = side * 2.1;
      const p1 = { x: d.dx * 7 + perp.dx * off, z: d.dz * 7 + perp.dz * off };
      buildFlowerBed(p1.x, p1.z, flowerColors);
      const p2 = { x: d.dx * 11.5 + perp.dx * off, z: d.dz * 11.5 + perp.dz * off };
      buildLamp(p2.x, p2.z);
      const p3 = { x: d.dx * 15.3 + perp.dx * off, z: d.dz * 15.3 + perp.dz * off };
      if (side > 0) buildBench(p3.x, p3.z, Math.atan2(d.dx, d.dz) + Math.PI / 2 * side);
      else buildCrateStack(p3.x, p3.z);
    });
    // 광장 쪽 작은 울타리 포인트(입구 느낌)
    const gatePerp = perp;
    [-1, 1].forEach((side) => {
      const gx = d.dx * 4.6 + gatePerp.dx * side * 1.6;
      const gz = d.dz * 4.6 + gatePerp.dz * side * 1.6;
      buildFencePost(gx, gz, Math.atan2(gatePerp.dx, gatePerp.dz));
    });
  });

  // 동숲 느낌으로 길거리 곳곳에 들를거리 추가
  buildFountain(-11, 11);
  buildMailbox(12, 6);
  buildMarketStall(11, -11, 0xffb3c6, 0xfff1c9);
  buildPlayground(6, -12);
  buildStreetPhotoSpot(3.0, -9, 0xffb3c6, 0xffffff, '오솔길 포토 스팟');
  buildStreetPhotoSpot(3.0, 9, 0xa3b97c, 0xffffff, '숲길 포토 스팟');
  buildStreetPhotoSpot(-8.5, 12.5, 0x7fd1e8, 0xffffff, '분수대 포토 스팟');

  // 4개 공간
  const pool = ANIMALS.filter((a) => a !== playerType);
  buildWelcomeZone(pool[0] || 'dog');
  buildShowroomZone();
  buildPhotoZone();
  buildMissionZone(pool[1] || pool[0] || 'cat');

  // 마을을 자유롭게 돌아다니는 디어리 친구들
  spawnVillageWanderers(playerType);

  // 플레이어
  const built = buildCharacter(playerType, 1);
  player = built.group;
  playerParts = built.parts;
  player.position.copy(state.pos);
  scene.add(player);

  raycaster = new THREE.Raycaster();
  pointer = new THREE.Vector2();
  camRay = new THREE.Raycaster();

  window.addEventListener('resize', onResize);
}
function onResize() {
  if (!camera || !renderer) return;
  camera.aspect = window.innerWidth / window.innerHeight;
  camera.updateProjectionMatrix();
  renderer.setSize(window.innerWidth, window.innerHeight);
}

/* ---------------- 메인 루프 ---------------- */
function animate() {
  requestAnimationFrame(animate);
  const dt = Math.min(clock.getDelta(), 0.05);
  if (state.phase !== 'playing') return;

  const input = getInputVector();
  if (state.controlsEnabled) {
    if (Math.abs(input.x) > 0.001 || Math.abs(input.z) > 0.001) {
      const nx = state.pos.x + input.x * SPEED * dt;
      const nz = state.pos.z + input.z * SPEED * dt;
      const resolved = resolveCollision(nx, nz);
      state.pos.x = resolved.x;
      state.pos.z = resolved.z;
      const targetAngle = Math.atan2(-input.x, -input.z);
      state.facing = lerpAngle(state.facing, targetAngle, 1 - Math.pow(0.0001, dt));
      state.walking = true;
    } else {
      state.walking = false;
    }
  } else {
    state.walking = false;
  }

  state.velY -= GRAVITY * dt;
  state.pos.y += state.velY * dt;
  if (state.pos.y <= 0) { state.pos.y = 0; state.velY = 0; state.grounded = true; }

  const bob = state.walking ? Math.abs(Math.sin(performance.now() * 0.012)) * 0.06 : 0;
  const playerFloorY = getFloorHeight(state.pos.x, state.pos.z);
  player.position.set(state.pos.x, playerFloorY + state.pos.y + bob, state.pos.z);
  player.rotation.y = state.facing;

  // 카메라 추적: 캐릭터가 바라보는 방향과 무관하게 항상 같은 각도(고정 아이소메트릭)로
  // 따라오게 해서, 조이스틱/키보드 입력 방향이 화면에서 항상 같은 방향으로 느껴지게 한다.
  // (지붕/벽에 파묻히지 않도록 레이캐스트로 거리만 보정)
  // 캐릭터가 발판(건물 바닥) 위에 서 있을 때는 그만큼 띄워서 그리므로, 카메라가 보는 지점과
  // 카메라 자신의 높이도 같이 올려줘야 캐릭터가 화면 중앙에 제대로 들어온다.
  // 발판 위(건물 안)에 들어선 정도에 맞춰 바깥용/실내용 카메라 각도를 자동으로 섞는다.
  const indoorT = Math.max(0, Math.min(1, playerFloorY / ZONE_PLATFORM_H));
  // 실내에서는 화면 아래쪽 상호작용 버튼에 캐릭터 다리 쪽이 가리지 않도록, 보는 지점을
  // 캐릭터 발쪽에 더 가깝게 낮춰서 캐릭터 전체가 화면 중앙보다 위로 올라오게 한다.
  const lookHeightNow = CAM_LOOK_HEIGHT - indoorT * 0.3;
  const lookTarget = new THREE.Vector3(state.pos.x, playerFloorY + state.pos.y + lookHeightNow, state.pos.z);
  const outdoorIdealCamPos = new THREE.Vector3(
    state.pos.x + CAM_OFFSET.x,
    state.pos.y + CAM_OFFSET.y,
    state.pos.z + CAM_OFFSET.z
  );
  let idealCamPos = outdoorIdealCamPos;
  if (indoorT > 0.001) {
    // 실내용 카메라는 플레이어를 따라다니지 않고, 그 존의 입구 쪽 고정된 한 자리에서
    // 플레이어 쪽으로 고개만 돌리듯 바라본다 (방 안을 돌아다녀도 간판·장식 옆으로
    // 카메라가 바짝 붙는 일이 없게 하기 위함).
    const zc = getNearestZoneCenter(state.pos.x, state.pos.z) || { x: state.pos.x, z: state.pos.z - CAM_OFFSET_INDOOR.z };
    const indoorAnchor = new THREE.Vector3(zc.x + CAM_OFFSET_INDOOR.x, CAM_OFFSET_INDOOR.y, zc.z + CAM_OFFSET_INDOOR.z);
    idealCamPos = outdoorIdealCamPos.clone().lerp(indoorAnchor, indoorT);
  }
  const diff = idealCamPos.clone().sub(lookTarget);
  const fullDist = diff.length() || 0.0001;
  const dir3 = diff.clone().multiplyScalar(1 / fullDist);
  let finalDist = fullDist;
  // 실내용 오프셋은 이미 자기 지붕/벽에 안 걸리게 맞춰둔 값이라, 발판 위(건물 안)에서는
  // 레이캐스트 보정을 쓰지 않는다 (안 그러면 자기 지붕 경사면에 레이가 걸려 카메라가
  // 지붕 밑에 파묻히듯 지나치게 가까워지는 문제가 생긴다).
  if (camRay && cameraOccluders.length && indoorT < 0.001) {
    camRay.set(lookTarget, dir3);
    camRay.near = 0.05;
    camRay.far = fullDist;
    const hits = camRay.intersectObjects(cameraOccluders, false);
    // 캐릭터가 2D 스프라이트라 카메라가 너무 가까워지면 화면이 캐릭터 얼굴로 꽉 차면서
    // 마치 땅에 파묻힌 것처럼 보이므로, 벽/지붕에 막혀도 최소 거리를 넉넉하게 유지한다.
    if (hits.length) finalDist = Math.max(5.6, hits[0].distance - 0.35);
  }
  const desired = lookTarget.clone().add(dir3.clone().multiplyScalar(finalDist));
  if (!state.cameraReady) {
    camera.position.copy(desired); // 시작하자마자 바로 올바른 위치로 (lerp 수렴 대기 없이)
    state.cameraReady = true;
  } else {
    const camT = finalDist < fullDist - 0.1 ? 0.55 : 1 - Math.pow(0.00001, dt);
    camera.position.lerp(desired, camT);
  }
  camera.lookAt(lookTarget);

  // 떠다니는 아이템 애니메이션
  const t = performance.now() * 0.001;
  floatingItems.forEach((it) => {
    if (it.userData.__floating) it.position.y = it.userData.baseY + Math.sin(t * 1.6 + it.userData.phase) * 0.06;
    if (it.userData.__spin) it.rotation.y += dt * 0.8;
  });

  updateWanderers(dt, t);
  checkProximity();
  renderer.render(scene, camera);
}

/* ---------------- 시작 흐름 ---------------- */
const loadingEl = document.getElementById('loading');
const selectEl = document.getElementById('charSelect');
const hudEl = document.getElementById('hud');
const startBtn = document.getElementById('startBtn');

document.querySelectorAll('.char-card').forEach((card) => {
  card.addEventListener('click', () => {
    document.querySelectorAll('.char-card').forEach((c) => c.classList.remove('selected'));
    card.classList.add('selected');
    state.charType = card.dataset.type;
    startBtn.disabled = false;
  });
});

startBtn.addEventListener('click', () => {
  selectEl.classList.remove('active');
  hudEl.classList.remove('hidden');
  buildWorld(state.charType);
  state.phase = 'playing';
  clock.start();
  setTimeout(openPlanGuide, 500);
});

function beginLoadToSelect() {
  loadingEl.classList.add('active');
  setTimeout(() => {
    loadingEl.classList.remove('active');
    selectEl.classList.add('active');
    state.phase = 'select';
  }, 650);
}

/* ---------------- 노코드 팝업 템플릿 체험 위저드 ---------------- */
(function setupBrandWizard() {
  const wizardEl = document.getElementById('brandWizard');
  const panels = [null, document.getElementById('wizPanel1'), document.getElementById('wizPanel2'), document.getElementById('wizPanel3')];
  const dots = [null, document.getElementById('wizDot1'), document.getElementById('wizDot2'), document.getElementById('wizDot3')];
  const nameInput = document.getElementById('wizBrandName');
  const sloganInput = document.getElementById('wizSlogan');
  let selectedTpl = null;

  function goToStep(n) {
    for (let i = 1; i <= 3; i++) {
      panels[i].classList.toggle('active', i === n);
      dots[i].classList.toggle('active', i <= n);
    }
  }

  document.querySelectorAll('.wiz-template').forEach((card) => {
    card.addEventListener('click', () => {
      document.querySelectorAll('.wiz-template').forEach((c) => c.classList.remove('selected'));
      card.classList.add('selected');
      selectedTpl = card.dataset.tpl;
      document.getElementById('wizNext1').disabled = false;
    });
  });

  document.getElementById('wizNext1').addEventListener('click', () => goToStep(2));

  document.getElementById('wizNext2').addEventListener('click', () => {
    const name = (nameInput.value || '디어리').trim();
    const slogan = (sloganInput.value || '사랑하는, 나에게.').trim();
    const slug = name
      .toLowerCase()
      .replace(/\s+/g, '-')
      .replace(/[^a-z0-9가-힣-]/g, '') || 'deari';
    document.getElementById('wizResultName').textContent = name;
    document.getElementById('wizResultSlogan').textContent = slogan;
    document.getElementById('wizResultLink').textContent = `pop-in.app/pop/${slug}`;
    goToStep(3);
  });

  document.getElementById('wizCopyBtn').addEventListener('click', () => {
    const link = document.getElementById('wizResultLink').textContent;
    const btn = document.getElementById('wizCopyBtn');
    const done = () => { btn.textContent = '✅ 복사 완료!'; setTimeout(() => { btn.textContent = '🔗 링크 복사하기'; }, 1400); };
    if (navigator.clipboard && navigator.clipboard.writeText) {
      navigator.clipboard.writeText(`https://${link}`).then(done).catch(done);
    } else {
      done();
    }
  });

  document.getElementById('wizEnterBtn').addEventListener('click', () => {
    wizardEl.classList.remove('active');
    beginLoadToSelect();
  });
})();

animate();

// 디버그 훅 (개발 확인용, 플레이에는 영향 없음)
window.__POPIN__ = {
  state, getCamera: () => camera, getScene: () => scene,
  get colliders() { return colliders; },
  get interactables() { return interactables; },
  get nearTarget() { return nearTarget; },
  get joyVector() { return { ...joyVector }; },
  get phase() { return state.phase; },
  teleport: (x, z) => { state.pos.x = x; state.pos.z = z; },
  tryInteract, startQuiz, setPose, capturePhoto, closeDialogue,
  getDialogueVisible: () => !dlgEl.classList.contains('hidden'),
};
