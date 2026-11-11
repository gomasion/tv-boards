import * as THREE from 'three';
import { VRButton } from 'three/addons/webxr/VRButton.js';

// ---------- 基本セットアップ ----------
const container = document.getElementById('app');
const scene = new THREE.Scene();
scene.background = new THREE.Color(0x0b1020);
scene.fog = new THREE.Fog(0x0b1020, 9, 22);

const camera = new THREE.PerspectiveCamera(70, innerWidth / innerHeight, 0.1, 100);
camera.rotation.order = 'YXZ';
const player = new THREE.Group();
player.add(camera);
scene.add(player);
camera.position.set(0, 1.6, 0);

const renderer = new THREE.WebGLRenderer({ antialias: true });
renderer.setSize(innerWidth, innerHeight);
renderer.setPixelRatio(Math.min(devicePixelRatio, 2));
renderer.xr.enabled = true;
renderer.xr.setReferenceSpaceType('local-floor');
container.appendChild(renderer.domElement);
document.body.appendChild(VRButton.createButton(renderer));

scene.add(new THREE.HemisphereLight(0xbfd8ff, 0x334, 1.1));
const sun = new THREE.DirectionalLight(0xffffff, 1.6);
sun.position.set(3, 6, 2);
scene.add(sun);

const floor = new THREE.Mesh(
  new THREE.CircleGeometry(9, 48),
  new THREE.MeshStandardMaterial({ color: 0x1b2440, roughness: 1 })
);
floor.rotation.x = -Math.PI / 2;
scene.add(floor);
const grid = new THREE.GridHelper(18, 36, 0x3a4a7a, 0x27335c);
grid.position.y = 0.01;
scene.add(grid);

// ---------- 音（WebAudioの簡単なビープ） ----------
let actx = null;
function beep(freq, dur = 0.12, type = 'sine', vol = 0.18, when = 0) {
  try {
    if (!actx) actx = new (window.AudioContext || window.webkitAudioContext)();
    if (actx.state === 'suspended') actx.resume();
    const t = actx.currentTime + when;
    const o = actx.createOscillator();
    const g = actx.createGain();
    o.type = type; o.frequency.value = freq;
    g.gain.setValueAtTime(vol, t);
    g.gain.exponentialRampToValueAtTime(0.001, t + dur);
    o.connect(g).connect(actx.destination);
    o.start(t); o.stop(t + dur + 0.02);
  } catch (e) { /* 音が出なくても遊べる */ }
}
const sndHit = p => beep(p >= 30 ? 920 : p >= 20 ? 700 : 540, 0.14, 'triangle', 0.22);
const sndSpawn = () => beep(300, 0.05, 'sine', 0.05);
const sndEnd = () => { beep(520, 0.15, 'square', 0.15); beep(392, 0.15, 'square', 0.15, 0.16); beep(330, 0.3, 'square', 0.15, 0.32); };
const sndStart = () => { beep(523, 0.1, 'triangle', 0.18); beep(659, 0.1, 'triangle', 0.18, 0.1); beep(784, 0.16, 'triangle', 0.18, 0.2); };

// ---------- スコア表示パネル（VR内） ----------
const panelCanvas = document.createElement('canvas');
panelCanvas.width = 512; panelCanvas.height = 256;
const pctx = panelCanvas.getContext('2d');
const panelTex = new THREE.CanvasTexture(panelCanvas);
panelTex.colorSpace = THREE.SRGBColorSpace;
const panel = new THREE.Mesh(
  new THREE.PlaneGeometry(1.7, 0.85),
  new THREE.MeshBasicMaterial({ map: panelTex, transparent: true })
);
panel.position.set(0, 2.45, -3.4);
scene.add(panel);

const statusEl = document.getElementById('status');
const msgEl = document.getElementById('msg');
function drawPanel(big = '') {
  pctx.clearRect(0, 0, 512, 256);
  pctx.fillStyle = 'rgba(10,16,34,0.78)';
  pctx.beginPath(); pctx.roundRect(6, 6, 500, 244, 28); pctx.fill();
  pctx.strokeStyle = '#ffcf3f'; pctx.lineWidth = 5;
  pctx.beginPath(); pctx.roundRect(6, 6, 500, 244, 28); pctx.stroke();
  pctx.fillStyle = '#ffffff'; pctx.textAlign = 'center';
  if (big) {
    pctx.font = 'bold 64px sans-serif';
    pctx.fillText(big, 256, 118);
    pctx.font = 'bold 44px sans-serif';
    pctx.fillText('スコア ' + score, 256, 190);
  } else {
    pctx.font = 'bold 58px sans-serif';
    pctx.fillText('スコア ' + score, 256, 108);
    pctx.font = 'bold 50px sans-serif';
    pctx.fillText('残り ' + Math.max(0, Math.ceil(timeLeft)) + ' 秒', 256, 188);
  }
  panelTex.needsUpdate = true;
  statusEl.textContent = 'スコア ' + score + ' ・ 残り ' + Math.max(0, Math.ceil(timeLeft)) + '秒';
}

// ---------- 的 ----------
function bullseyeTexture() {
  const c = document.createElement('canvas');
  c.width = c.height = 256;
  const x = c.getContext('2d');
  const ring = (r, col) => { x.fillStyle = col; x.beginPath(); x.arc(128, 128, r, 0, Math.PI * 2); x.fill(); };
  ring(126, '#f5f5f5'); ring(100, '#e33f4e'); ring(66, '#f5f5f5'); ring(38, '#e33f4e'); ring(14, '#ffcf3f');
  const t = new THREE.CanvasTexture(c);
  t.colorSpace = THREE.SRGBColorSpace;
  return t;
}
const targetTex = bullseyeTexture();
const targets = [];
let targetSeq = 0;

function spawnTarget() {
  const g = new THREE.Group();
  const disc = new THREE.Mesh(
    new THREE.CircleGeometry(0.3, 40),
    new THREE.MeshBasicMaterial({ map: targetTex })
  );
  disc.name = 'disc';
  const rim = new THREE.Mesh(
    new THREE.TorusGeometry(0.31, 0.022, 10, 40),
    new THREE.MeshStandardMaterial({ color: 0x8899bb, roughness: 0.4, metalness: 0.6 })
  );
  g.add(disc); g.add(rim);
  const az = THREE.MathUtils.degToRad(THREE.MathUtils.randFloatSpread(100));
  const dist = THREE.MathUtils.randFloat(2.6, 5.2);
  const h = THREE.MathUtils.randFloat(0.8, 2.3);
  g.position.set(Math.sin(az) * dist, h, -Math.cos(az) * dist);
  g.lookAt(0, h, 0);
  g.scale.setScalar(0.01);
  scene.add(g);
  targets.push({ g, disc, born: performance.now(), ttl: 4500, id: ++targetSeq, dying: 0 });
  sndSpawn();
}

function removeTarget(t) {
  scene.remove(t.g);
  targets.splice(targets.indexOf(t), 1);
}

// ---------- 得点ポップ ----------
const pops = [];
function spawnPop(text, pos, color = '#ffcf3f') {
  const c = document.createElement('canvas');
  c.width = 256; c.height = 128;
  const x = c.getContext('2d');
  x.font = 'bold 72px sans-serif'; x.textAlign = 'center';
  x.lineWidth = 10; x.strokeStyle = 'rgba(0,0,0,0.65)';
  x.strokeText(text, 128, 84); x.fillStyle = color; x.fillText(text, 128, 84);
  const tex = new THREE.CanvasTexture(c);
  tex.colorSpace = THREE.SRGBColorSpace;
  const s = new THREE.Sprite(new THREE.SpriteMaterial({ map: tex, transparent: true, depthTest: false }));
  s.position.copy(pos); s.scale.set(0.6, 0.3, 1);
  scene.add(s);
  pops.push({ s, born: performance.now() });
}

// ---------- ゲーム状態 ----------
let state = 'ready'; // ready | playing | finished
let score = 0;
let timeLeft = 60;
let spawnTimer = 0;
let lastPanelSec = -1;

function startGame() {
  for (const t of [...targets]) removeTarget(t);
  score = 0; timeLeft = 60; spawnTimer = 0; lastPanelSec = -1;
  state = 'playing';
  msgEl.textContent = 'トリガー（またはクリック）で撃ってね。中心ほど高得点！';
  document.getElementById('startBtn').style.display = 'none';
  sndStart();
  drawPanel();
}

function endGame() {
  state = 'finished';
  for (const t of [...targets]) removeTarget(t);
  msgEl.textContent = 'おつかれさま！最終スコアは ' + score + ' 点。もう一度はスタートボタンかトリガーで';
  document.getElementById('startBtn').style.display = '';
  document.getElementById('startBtn').textContent = 'もう一度遊ぶ';
  sndEnd();
  drawPanel('終了！');
}

// ---------- 射撃 ----------
const raycaster = new THREE.Raycaster();
const tmpMat = new THREE.Matrix4();

function shoot(origin, dir) {
  if (state !== 'playing') { startGame(); return; }
  raycaster.set(origin, dir);
  const discs = targets.filter(t => !t.dying).map(t => t.disc);
  const hits = raycaster.intersectObjects(discs, false);
  if (hits.length) {
    const hit = hits[0];
    const t = targets.find(tt => tt.disc === hit.object);
    const frac = hit.uv ? Math.hypot(hit.uv.x - 0.5, hit.uv.y - 0.5) * 2 : 1;
    const pts = frac <= 0.3 ? 30 : frac <= 0.65 ? 20 : 10;
    score += pts;
    t.dying = performance.now();
    spawnPop('+' + pts, hit.point, pts >= 30 ? '#ffcf3f' : '#ffffff');
    sndHit(pts);
    drawPanel();
  } else {
    beep(180, 0.06, 'sawtooth', 0.05);
  }
}

// コントローラー（トリガー＆レーザー）
function makeController(i) {
  const c = renderer.xr.getController(i);
  const geo = new THREE.BufferGeometry().setFromPoints([new THREE.Vector3(0, 0, 0), new THREE.Vector3(0, 0, -5)]);
  const line = new THREE.Line(geo, new THREE.LineBasicMaterial({ color: 0xffcf3f, transparent: true, opacity: 0.7 }));
  c.add(line);
  c.addEventListener('selectstart', () => {
    tmpMat.identity().extractRotation(c.matrixWorld);
    const origin = new THREE.Vector3().setFromMatrixPosition(c.matrixWorld);
    const dir = new THREE.Vector3(0, 0, -1).applyMatrix4(tmpMat);
    shoot(origin, dir);
  });
  player.add(c);
  return c;
}
makeController(0); makeController(1);

renderer.xr.addEventListener('sessionstart', () => { if (state !== 'playing') startGame(); });

// ---------- 2Dフォールバック（ドラッグで見回し、クリックで射撃） ----------
let dragging = false, px = 0, py = 0, yaw = 0, pitch = 0;
const el = renderer.domElement;
el.addEventListener('pointerdown', e => { dragging = true; px = e.clientX; py = e.clientY; });
addEventListener('pointerup', e => {
  if (!dragging) return;
  dragging = false;
  if (Math.abs(e.clientX - px) + Math.abs(e.clientY - py) < 6 && e.target === el) {
    const origin = new THREE.Vector3();
    camera.getWorldPosition(origin);
    const dir = new THREE.Vector3();
    camera.getWorldDirection(dir);
    shoot(origin, dir);
  }
});
addEventListener('pointermove', e => {
  if (!dragging || renderer.xr.isPresenting) return;
  yaw -= (e.clientX - px) * 0.004;
  pitch = THREE.MathUtils.clamp(pitch - (e.clientY - py) * 0.004, -1.2, 1.2);
  px = e.clientX; py = e.clientY;
  player.rotation.y = yaw;
  camera.rotation.x = pitch;
});

document.getElementById('startBtn').addEventListener('click', startGame);

// ---------- メインループ ----------
const clock = new THREE.Clock();
function animate() {
  const dt = Math.min(clock.getDelta(), 0.05);
  const now = performance.now();

  if (state === 'playing') {
    timeLeft -= dt;
    spawnTimer -= dt;
    if (spawnTimer <= 0 && targets.length < 3) { spawnTarget(); spawnTimer = 1.1; }
    if (Math.ceil(timeLeft) !== lastPanelSec) { lastPanelSec = Math.ceil(timeLeft); drawPanel(); }
    if (timeLeft <= 0) endGame();
  }

  for (const t of [...targets]) {
    const age = now - t.born;
    if (t.dying) {
      const k = 1 - (now - t.dying) / 160;
      t.g.scale.setScalar(Math.max(0.01, k));
      if (k <= 0) removeTarget(t);
      continue;
    }
    const s = Math.min(1, age / 220);
    t.g.scale.setScalar(s);
    t.g.position.y += Math.sin(now / 600 + t.id) * 0.0006;
    if (age > t.ttl) t.dying = now;
  }

  for (const p of [...pops]) {
    const age = (now - p.born) / 700;
    p.s.position.y += dt * 0.7;
    p.s.material.opacity = 1 - age;
    if (age >= 1) { scene.remove(p.s); pops.splice(pops.indexOf(p), 1); }
  }

  renderer.render(scene, camera);
}
renderer.setAnimationLoop(animate);
drawPanel();

addEventListener('resize', () => {
  camera.aspect = innerWidth / innerHeight;
  camera.updateProjectionMatrix();
  renderer.setSize(innerWidth, innerHeight);
});
