// U-Lift opening: a PPR block at night. A resident (persona for illustration) walks home,
// presses the lift button, the lift stops between floors and the display goes dead.
// The camera then rises 14 floors to her home. Everything is a pure function of t (seconds).
import * as THREE from "./vendor/three.module.js";

const W = 1920, H = 1080;
const FLOOR_H = 3, LOBBY_H = 3.2, FLOORS = 14;
const floorBase = (n) => (n <= 1 ? 0 : LOBBY_H + (n - 2) * FLOOR_H); // floor 1 = lobby
const clamp = (x, a, b) => Math.min(b, Math.max(a, x));
const smooth = (a, b, x) => { const u = clamp((x - a) / (b - a), 0, 1); return u * u * (3 - 2 * u); };
function rng(seed) { let s = seed >>> 0; return () => ((s = (s * 1664525 + 1013904223) >>> 0) / 4294967296); }

// ---- timeline (seconds) ----------------------------------------------------------------
export const T = {
  walkStart: 0.3, speed: 1.4,      // m/s along the path
  press: 12.9, pressEnd: 13.8,      // arm up to the call button
  descend: 13.8, stall: 15.6,       // display counts down, then the lift stalls
  rise: 19, end: 26,
};

// The resident's path: along the pavement, into the lobby, to the lift door.
const PATH = [[-10, 5.2], [-2.0, 5.2], [-0.6, 3.6], [-0.3, -0.5], [-0.25, -2.95]];
const SEG = [];
let PATH_LEN = 0;
for (let i = 1; i < PATH.length; i++) {
  const [x0, z0] = PATH[i - 1], [x1, z1] = PATH[i];
  const l = Math.hypot(x1 - x0, z1 - z0);
  SEG.push({ x0, z0, x1, z1, l, s0: PATH_LEN });
  PATH_LEN += l;
}
function residentAt(t) {
  const s = clamp((t - T.walkStart) * T.speed, 0, PATH_LEN);
  // ease out over the last metre so she arrives, not stops
  const sEase = s > PATH_LEN - 1 ? PATH_LEN - 1 + smooth(PATH_LEN - 1, PATH_LEN + 0.6, s) * 1 : s;
  let g = SEG[SEG.length - 1];
  for (const q of SEG) if (sEase <= q.s0 + q.l) { g = q; break; }
  const u = clamp((sEase - g.s0) / g.l, 0, 1);
  const x = g.x0 + (g.x1 - g.x0) * u, z = g.z0 + (g.z1 - g.z0) * u;
  // heading: blend between neighbouring segments for a soft turn
  const yawOf = (q) => Math.atan2(q.x1 - q.x0, q.z1 - q.z0);
  let yaw = yawOf(g);
  const k = SEG.indexOf(g);
  if (k < SEG.length - 1 && u > 0.7) {
    const y2 = yawOf(SEG[k + 1]);
    let d = y2 - yaw; d = Math.atan2(Math.sin(d), Math.cos(d));
    yaw += d * smooth(0.7, 1.0, u) * 0.5;
  }
  if (k > 0 && u < 0.3) {
    const y0 = yawOf(SEG[k - 1]);
    let d = y0 - yaw; d = Math.atan2(Math.sin(d), Math.cos(d));
    yaw += d * (1 - smooth(0.0, 0.3, u)) * 0.5;
  }
  // turn a little towards the call button while pressing it
  const face = smooth(T.press - 0.6, T.press, t) * (1 - smooth(T.pressEnd + 0.4, T.pressEnd + 1.2, t));
  yaw += face * 0.45;
  const walking = s > 0 && s < PATH_LEN;
  return { x, z, yaw, s, walking };
}

// ---- camera keyframes: [t, pos, look] -------------------------------------------------
const CAM = [
  [0.0, [11, 2.2, 22], [-2, 8, 0]],
  [5.0, [6.5, 1.9, 14], [-3, 2.6, 2]],
  [9.5, [2.8, 1.75, 6.2], [-0.8, 1.4, 0]],
  [12.6, [1.7, 1.66, 1.4], [-0.1, 1.5, -4]],
  [16.6, [1.3, 1.62, -0.8], [0.0, 2.0, -4]],
  [19.4, [3.2, 2.6, 11], [0.5, 6, 0]],
  [26.0, [4.2, floorBase(14) + 1.8, 15], [1.5, floorBase(14) + 1.6, 0]],
];
const camPosCurve = new THREE.CatmullRomCurve3(CAM.map((k) => new THREE.Vector3(...k[1])), false, "centripetal");
const camLookCurve = new THREE.CatmullRomCurve3(CAM.map((k) => new THREE.Vector3(...k[2])), false, "centripetal");
function camAt(t) {
  const n = CAM.length;
  let i = 0;
  while (i < n - 2 && t >= CAM[i + 1][0]) i++;
  const a = CAM[i][0], b = CAM[i + 1][0];
  let f = clamp((t - a) / (b - a), 0, 1);
  // soft start of the film and a soft landing at floor 14
  if (i === 0) f = f * f * (3 - 2 * f) * 0.35 + f * 0.65;
  if (i === n - 2) f = 1 - Math.pow(1 - f, 2.2);
  const u = (i + f) / (n - 1);
  return { pos: camPosCurve.getPoint(u), look: camLookCurve.getPoint(u) };
}

// What the lift display says at time t.
function displayAt(t) {
  if (t < T.descend) return { text: "9", red: false };
  if (t < T.stall) {
    const floor = 9 - Math.floor((t - T.descend) / 0.6);
    return { text: String(Math.max(floor, 7)), red: false };
  }
  // stalled between floors: blinking dashes
  const blink = Math.floor((t - T.stall) * 2) % 2 === 0;
  return { text: blink ? "– –" : "", red: true };
}
// Lobby light: steady, flickers when the lift stalls, then dimmer.
function lobbyLightAt(t) {
  if (t < T.stall) return 1;
  if (t < T.stall + 1.1) { const k = Math.floor((t - T.stall) * 14); return [1, 0.2, 0.9, 0.1, 0.6, 0.05, 0.8, 0.3, 0.1, 0.7, 0.2, 0.5, 0.15, 0.45, 0.4][k % 15]; }
  return 0.45;
}
// Floor the camera is looking at (for the overlay counter).
export function floorAt(t) {
  const y = camAt(t).look.y;
  return clamp(Math.round((y - LOBBY_H) / FLOOR_H) + 2, 1, FLOORS);
}

// ---- build -----------------------------------------------------------------------------
export function mount(canvas) {
  const renderer = new THREE.WebGLRenderer({ canvas, antialias: true, preserveDrawingBuffer: true });
  renderer.setPixelRatio(1);
  renderer.setSize(W, H, false);
  renderer.toneMapping = THREE.ACESFilmicToneMapping;
  renderer.toneMappingExposure = 1.15;
  renderer.outputColorSpace = THREE.SRGBColorSpace;
  renderer.shadowMap.enabled = true;
  renderer.shadowMap.type = THREE.PCFSoftShadowMap;

  const scene = new THREE.Scene();
  scene.background = new THREE.Color(0x070a12);
  scene.fog = new THREE.Fog(0x070a12, 34, 120);
  const camera = new THREE.PerspectiveCamera(42, W / H, 0.05, 400);

  const mat = (color, o = {}) => new THREE.MeshStandardMaterial({ color, roughness: 0.85, metalness: 0, ...o });
  const box = (w, h, d, m, x, y, z, parent = scene) => {
    const g = new THREE.Mesh(new THREE.BoxGeometry(w, h, d), m);
    g.position.set(x, y, z); g.castShadow = true; g.receiveShadow = true; parent.add(g); return g;
  };

  // lights
  scene.add(new THREE.HemisphereLight(0x4d5c85, 0x0b0b0b, 0.55));
  const moon = new THREE.DirectionalLight(0x8fa6d8, 0.45);
  moon.position.set(-25, 50, 30); scene.add(moon);
  const lamp = new THREE.PointLight(0xffb36b, 60, 22, 1.8);
  lamp.position.set(-5.2, 4.7, 7.4); lamp.castShadow = true; lamp.shadow.mapSize.set(1024, 1024); scene.add(lamp);
  const lobby = new THREE.PointLight(0xdfe9ff, 18, 10, 1.6);
  lobby.position.set(0, 2.95, -2.0); lobby.castShadow = true; lobby.shadow.mapSize.set(1024, 1024); scene.add(lobby);
  const lobbyTube = box(1.6, 0.05, 0.12, new THREE.MeshStandardMaterial({ color: 0xffffff, emissive: 0xe8f0ff, emissiveIntensity: 1 }), 0, 3.15, -2.0);
  lobbyTube.castShadow = false;
  const homeLight = new THREE.PointLight(0xff9a3c, 0, 9, 1.6);
  scene.add(homeLight);

  // ground, pavement, road
  const ground = new THREE.Mesh(new THREE.PlaneGeometry(400, 400), mat(0x141416));
  ground.rotation.x = -Math.PI / 2; ground.receiveShadow = true; scene.add(ground);
  box(80, 0.14, 6.4, mat(0x3a3733), 0, 0.07, 4.8);
  box(80, 0.02, 24, mat(0x101012), 0, 0.01, 20);
  for (let x = -36; x < 40; x += 6) box(2.6, 0.03, 0.18, mat(0xd8d2c0, { emissive: 0x333333 }), x, 0.03, 18);
  box(80, 0.18, 0.25, mat(0x5a5650), 0, 0.09, 8.0); // kerb

  // the PPR block
  const cream = mat(0xb9b09f), creamLight = mat(0xd2c9b7), concrete = mat(0x8e877a);
  const top = floorBase(FLOORS) + FLOOR_H;
  box(32, top - LOBBY_H, 10, cream, 0, LOBBY_H + (top - LOBBY_H) / 2, -5);           // upper floors
  box(12, LOBBY_H, 10, concrete, -10, LOBBY_H / 2, -5);                              // ground floor sides
  box(12, LOBBY_H, 10, concrete, 10, LOBBY_H / 2, -5);
  box(8, 0.06, 4.2, mat(0x8a8580), 0, 0.03, -2);                                      // lobby floor tiles
  box(8, LOBBY_H, 0.2, mat(0x6f6b63), 0, LOBBY_H / 2, -4.1);                          // lobby back wall
  box(0.5, LOBBY_H, 0.5, creamLight, -4, LOBBY_H / 2, 0);                              // pillars
  box(0.5, LOBBY_H, 0.5, creamLight, 4, LOBBY_H / 2, 0);
  // mailboxes on the left lobby wall
  for (let r = 0; r < 4; r++) for (let c = 0; c < 6; c++) box(0.3, 0.22, 0.06, mat(0x56626b, { metalness: 0.3, roughness: 0.6 }), -3.4 + c * 0.32, 1.0 + r * 0.25, -3.97);
  // corridors, railings and windows on every upper floor
  const rand = rng(14);
  const winGeo = new THREE.PlaneGeometry(1.25, 1.35);
  const lit = [], dark = [];
  for (let n = 2; n <= FLOORS; n++) {
    const y = floorBase(n);
    box(32, 0.2, 1.6, creamLight, 0, y - 0.1, 0.8);
    box(32, 1.0, 0.12, creamLight, 0, y + 0.5, 1.55);
    for (let k = 0; k < 10; k++) {
      const x = -13.5 + k * 3;
      const m = new THREE.Matrix4().makeTranslation(x, y + 1.6, 0.02);
      if (n === FLOORS && k === 5) continue; // her home, built separately
      (rand() < 0.42 ? lit : dark).push(m);
    }
  }
  box(32, 0.2, 1.6, creamLight, 0, top - 0.1, 0.8);
  const litMesh = new THREE.InstancedMesh(winGeo, new THREE.MeshStandardMaterial({ color: 0x3a2a14, emissive: 0xffc27a, emissiveIntensity: 0.55 }), lit.length);
  lit.forEach((m, i) => litMesh.setMatrixAt(i, m)); scene.add(litMesh);
  const darkMesh = new THREE.InstancedMesh(winGeo, mat(0x1c2027, { roughness: 0.4, metalness: 0.2 }), dark.length);
  dark.forEach((m, i) => darkMesh.setMatrixAt(i, m)); scene.add(darkMesh);
  const homeWin = new THREE.Mesh(winGeo, new THREE.MeshStandardMaterial({ color: 0x3a2a14, emissive: 0xff8a2a, emissiveIntensity: 0.4 }));
  homeWin.position.set(1.5, floorBase(FLOORS) + 1.6, 0.03); scene.add(homeWin);
  homeLight.position.set(1.5, floorBase(FLOORS) + 1.6, 1.4);
  // water tanks on the roof
  box(3, 2, 2, mat(0x6c7a86, { metalness: 0.3 }), -8, top + 1, -5);
  box(3, 2, 2, mat(0x6c7a86, { metalness: 0.3 }), 8, top + 1, -5);
  // big floor numbers beside the corridor ends (painted on the end wall)
  // street lamp and trees
  box(0.14, 4.8, 0.14, mat(0x2b2b2b, { metalness: 0.5, roughness: 0.5 }), -5.2, 2.4, 7.6);
  box(0.9, 0.12, 0.3, mat(0x2b2b2b), -5.2, 4.8, 7.4);
  const bulb = new THREE.Mesh(new THREE.SphereGeometry(0.16, 16, 12), new THREE.MeshStandardMaterial({ color: 0xffd9a0, emissive: 0xffb36b, emissiveIntensity: 2 }));
  bulb.position.set(-5.2, 4.66, 7.4); scene.add(bulb);
  for (const [x, z] of [[8, 6.8], [14, 6.6], [-13, 6.7]]) {
    box(0.22, 1.8, 0.22, mat(0x3b2a1e), x, 0.9, z);
    const c = new THREE.Mesh(new THREE.IcosahedronGeometry(1.3, 0), mat(0x1f3b26, { flatShading: true }));
    c.position.set(x, 2.8, z); c.castShadow = true; scene.add(c);
  }

  // the lift: frame, doors, display, call panel, sign
  const steel = mat(0x9aa0a6, { metalness: 0.6, roughness: 0.45, envMapIntensity: 0.5 });
  box(1.5, 2.5, 0.1, steel, 0, 1.25, -3.96);
  box(0.6, 2.15, 0.06, mat(0x7c8288, { metalness: 0.55, roughness: 0.5 }), -0.31, 1.08, -3.88);
  box(0.6, 2.15, 0.06, mat(0x767c82, { metalness: 0.55, roughness: 0.5 }), 0.31, 1.08, -3.88);
  box(0.2, 0.38, 0.05, steel, 0.98, 1.15, -3.97);
  const btnMat = new THREE.MeshStandardMaterial({ color: 0x555555, emissive: 0xff7300, emissiveIntensity: 0 });
  const btn = new THREE.Mesh(new THREE.CylinderGeometry(0.045, 0.045, 0.03, 20), btnMat);
  btn.rotation.x = Math.PI / 2; btn.position.set(0.98, 1.22, -3.93); scene.add(btn);
  const btn2 = btn.clone(); btn2.material = mat(0x555555); btn2.position.y = 1.08; scene.add(btn2);

  const dispCanvas = document.createElement("canvas"); dispCanvas.width = 256; dispCanvas.height = 112;
  const dispTex = new THREE.CanvasTexture(dispCanvas); dispTex.colorSpace = THREE.SRGBColorSpace;
  const disp = new THREE.Mesh(new THREE.PlaneGeometry(0.5, 0.22), new THREE.MeshBasicMaterial({ map: dispTex, toneMapped: false }));
  disp.position.set(0, 2.66, -3.9); scene.add(disp);
  let lastDisp = null;
  function drawDisplay(d) {
    const key = d.text + d.red;
    if (key === lastDisp) return; lastDisp = key;
    const g = dispCanvas.getContext("2d");
    g.fillStyle = "#050505"; g.fillRect(0, 0, 256, 112);
    g.fillStyle = d.red ? "#ff3b3b" : "#ff7a1a";
    g.font = "bold 78px Poppins, Arial"; g.textAlign = "center"; g.textBaseline = "middle";
    g.fillText(d.text, 128, 60);
    dispTex.needsUpdate = true;
  }

  const signCanvas = document.createElement("canvas"); signCanvas.width = 512; signCanvas.height = 330;
  { const g = signCanvas.getContext("2d");
    g.fillStyle = "#f3efe4"; g.fillRect(0, 0, 512, 330);
    g.fillStyle = "#c9c2b0"; g.fillRect(0, 0, 512, 10);
    g.fillStyle = "#111"; g.font = "800 92px Poppins, Arial"; g.textAlign = "center"; g.fillText("LIF ROSAK", 256, 150);
    g.fillStyle = "#c62828"; g.font = "700 54px Poppins, Arial"; g.fillText("OUT OF ORDER", 256, 240); }
  const signTex = new THREE.CanvasTexture(signCanvas); signTex.colorSpace = THREE.SRGBColorSpace;
  const sign = new THREE.Mesh(new THREE.PlaneGeometry(0.62, 0.4), new THREE.MeshStandardMaterial({ map: signTex, roughness: 0.9 }));
  sign.position.set(0.02, 1.32, -3.84); sign.rotation.z = -0.05; scene.add(sign);
  // tape strips
  box(0.05, 0.12, 0.005, mat(0xd8d0a8), -0.26, 1.51, -3.835).rotation.z = 0.5;
  box(0.05, 0.12, 0.005, mat(0xd8d0a8), 0.3, 1.49, -3.835).rotation.z = -0.5;

  // ---- the resident (persona for illustration) ----
  const R = new THREE.Group(); scene.add(R);
  const body = new THREE.Group(); R.add(body);
  const dress = mat(0x7a2f3b), scarf = mat(0xc9a7a0), skin = mat(0xb5846a), shoe = mat(0x2a2522);
  const part = (geo, m, x, y, z, p = body) => { const g = new THREE.Mesh(geo, m); g.position.set(x, y, z); g.castShadow = true; p.add(g); return g; };
  part(new THREE.CylinderGeometry(0.17, 0.27, 1.0, 18), dress, 0, 0.58, 0);
  part(new THREE.CylinderGeometry(0.15, 0.18, 0.36, 18), dress, 0, 1.24, 0);
  part(new THREE.CylinderGeometry(0.11, 0.22, 0.26, 18), scarf, 0, 1.36, 0);
  part(new THREE.SphereGeometry(0.125, 20, 16), scarf, 0, 1.5, -0.01);
  part(new THREE.SphereGeometry(0.085, 16, 12), skin, 0, 1.49, 0.065);
  const footL = part(new THREE.BoxGeometry(0.09, 0.06, 0.2), shoe, -0.08, 0.03, 0.02, R);
  const footR = part(new THREE.BoxGeometry(0.09, 0.06, 0.2), shoe, 0.08, 0.03, 0.02, R);
  const armR = new THREE.Group(); armR.position.set(0.19, 1.36, 0); body.add(armR);
  part(new THREE.CylinderGeometry(0.045, 0.04, 0.5, 10), dress, 0, -0.25, 0, armR);
  part(new THREE.SphereGeometry(0.045, 10, 8), skin, 0, -0.52, 0, armR);
  const armL = new THREE.Group(); armL.position.set(-0.19, 1.36, 0); body.add(armL);
  part(new THREE.CylinderGeometry(0.045, 0.04, 0.5, 10), dress, 0, -0.25, 0, armL);
  part(new THREE.SphereGeometry(0.045, 10, 8), skin, 0, -0.52, 0, armL);
  const bag = part(new THREE.BoxGeometry(0.26, 0.3, 0.12), mat(0xe9e3d2), 0, -0.72, 0, armL);
  const cane = new THREE.Group(); R.add(cane);
  part(new THREE.CylinderGeometry(0.014, 0.014, 0.9, 8), mat(0x4a3324), 0, 0.45, 0, cane);
  part(new THREE.CylinderGeometry(0.014, 0.014, 0.12, 8), mat(0x4a3324), 0, 0.9, 0.05, cane).rotation.x = Math.PI / 2;

  function poseResident(t) {
    const r = residentAt(t);
    R.position.set(r.x, 0.14 * (r.z > 1.6 ? 1 : smooth(1.4, 1.8, r.z)), r.z);
    R.rotation.y = r.yaw;
    const ph = r.s / 0.42 * Math.PI;
    const w = r.walking ? 1 : 0;
    body.position.y = w * Math.abs(Math.sin(ph)) * 0.022;
    body.rotation.x = 0.07; // a slight stoop
    body.rotation.z = w * Math.sin(ph) * 0.03;
    footL.position.z = 0.02 + w * Math.sin(ph) * 0.13;
    footR.position.z = 0.02 - w * Math.sin(ph) * 0.13;
    armL.rotation.x = w * -Math.sin(ph) * 0.12;
    bag.rotation.x = w * Math.sin(ph) * 0.15;
    // right hand on the cane, except while pressing the call button
    const press = smooth(T.press - 0.5, T.press, t) * (1 - smooth(T.pressEnd, T.pressEnd + 0.5, t));
    armR.rotation.x = -0.25 + w * Math.sin(ph) * 0.1 - press * 1.15;
    armR.rotation.z = press * 0.15;
    cane.position.set(0.26, 0, 0.18 + w * Math.sin(ph + 1) * 0.08);
    cane.rotation.x = -0.12 + press * 0.1;
    cane.visible = true;
    return press;
  }

  function render(t) {
    t = clamp(t, 0, T.end);
    const press = poseResident(t);
    const lightOn = t >= T.press - 0.05 && t < T.stall + 0.2;
    btnMat.emissiveIntensity = lightOn ? 1.6 : 0;
    drawDisplay(displayAt(t));
    const L = lobbyLightAt(t);
    lobby.intensity = 18 * L; lobbyTube.material.emissiveIntensity = L;
    const home = smooth(21, 24, t);
    homeWin.material.emissiveIntensity = 0.4 + home * 1.1;
    homeLight.intensity = home * 14;
    const c = camAt(t);
    camera.position.copy(c.pos); camera.lookAt(c.look);
    renderer.render(scene, camera);
    return { press };
  }
  render(0);
  return { render, floorAt };
}
