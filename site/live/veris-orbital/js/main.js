import * as THREE from 'three';
import { EffectComposer } from 'three/addons/postprocessing/EffectComposer.js';
import { RenderPass } from 'three/addons/postprocessing/RenderPass.js';
import { UnrealBloomPass } from 'three/addons/postprocessing/UnrealBloomPass.js';
import { ShaderPass } from 'three/addons/postprocessing/ShaderPass.js';
import { OutputPass } from 'three/addons/postprocessing/OutputPass.js';
import { RoomEnvironment } from 'three/addons/environments/RoomEnvironment.js';
import { createPlatform } from './platform.js';

const { gsap, ScrollTrigger, Lenis } = window;
gsap.registerPlugin(ScrollTrigger);

/* =========================================================
   Data
   ========================================================= */
const TARGET = { lat: -10.05, lon: -62.84 }; // Rondônia, Amazon
const HOTSPOTS = [
  { id: 'AMZ-0412', lat: -10.05, lon: -62.84, type: 'Forest loss', val: '312 ha' },
  { id: 'CER-0305', lat: -12.5, lon: -46.5, type: 'Grassland burn', val: '930 ha' },
  { id: 'CAL-0146', lat: 39.5, lon: -121.5, type: 'Burn scar', val: '2,150 ha' },
  { id: 'SAH-0064', lat: 13.5, lon: 2.1, type: 'Desertification', val: '18 km²' },
  { id: 'COG-0093', lat: -1.5, lon: 23.5, type: 'Forest loss', val: '86 ha' },
  { id: 'MDG-0029', lat: -18.9, lon: 47.0, type: 'Slash & burn', val: '540 ha' },
  { id: 'ARL-0012', lat: 45.0, lon: 60.0, type: 'Soil degradation', val: '41 km²' },
  { id: 'SIB-0558', lat: 62.0, lon: 124.0, type: 'Wildfire', val: '12,600 ha' },
  { id: 'BRN-0177', lat: 1.2, lon: 114.5, type: 'Peat fire', val: '1,240 ha' },
  { id: 'NSW-0231', lat: -33.5, lon: 150.2, type: 'Burn scar', val: '4,800 ha' },
];
const ORBITS = [
  { r: 1.42, rot: [1.2, 0.0, 0.42], speed: 0.045, sats: ['2A', '2B', '2C', '2D'] },
  { r: 1.52, rot: [0.18, 0.0, -0.12], speed: -0.032, sats: ['3A', '3B', '3C'] },
  { r: 1.62, rot: [0.55, 0.0, 1.05], speed: 0.026, sats: ['4A', '4B', '4C'] },
];
const BANDS = [
  ['B01', '443'], ['B02', '490'], ['B03', '560'], ['B04', '665'], ['B05', '705'], ['B06', '740'],
  ['B07', '783'], ['B08', '842'], ['B8A', '865'], ['B09', '945'], ['B11', '1610'], ['B12', '2190'],
];
const NDVI_SERIES = [0.81, 0.8, 0.81, 0.79, 0.78, 0.77, 0.74, 0.7, 0.66, 0.6, 0.54];

/* =========================================================
   Helpers
   ========================================================= */
const lerp = (a, b, t) => a + (b - a) * t;
const clamp01 = (v) => Math.min(1, Math.max(0, v));
const sstep = (e0, e1, x) => { const t = clamp01((x - e0) / (e1 - e0)); return t * t * (3 - 2 * t); };
function latLonToVec(lat, lon, r = 1) {
  const phi = ((lon + 180) / 360) * Math.PI * 2;
  const theta = ((90 - lat) / 180) * Math.PI;
  return new THREE.Vector3(-Math.cos(phi) * Math.sin(theta), Math.cos(theta), Math.sin(phi) * Math.sin(theta)).multiplyScalar(r);
}
function vecToLatLon(v) {
  const n = v.clone().normalize();
  const lat = 90 - (Math.acos(n.y) * 180) / Math.PI;
  let lon = (Math.atan2(n.z, -n.x) * 180) / Math.PI - 180;
  if (lon < -180) lon += 360;
  return { lat, lon };
}
const isMobile = () => window.innerWidth < 860;

/* =========================================================
   Renderer / scene / camera
   ========================================================= */
const canvas = document.getElementById('webgl');
const renderer = new THREE.WebGLRenderer({ canvas, antialias: true, powerPreference: 'high-performance' });
renderer.setPixelRatio(Math.min(window.devicePixelRatio, 2));
renderer.setSize(window.innerWidth, window.innerHeight);
renderer.toneMapping = THREE.ACESFilmicToneMapping;
renderer.toneMappingExposure = 1.0;
renderer.setClearColor(0x000000, 1);

const scene = new THREE.Scene();
const pmrem = new THREE.PMREMGenerator(renderer);
scene.environment = pmrem.fromScene(new RoomEnvironment(), 0.04).texture;

const camera = new THREE.PerspectiveCamera(35, window.innerWidth / window.innerHeight, 0.001, 200);

const SUN = new THREE.Vector3(0.95, 0.35, 0.75).normalize();
const sunLight = new THREE.DirectionalLight(0xffffff, 3.2);
sunLight.position.copy(SUN).multiplyScalar(10);
scene.add(sunLight);
scene.add(new THREE.AmbientLight(0xffffff, 0.08));

/* =========================================================
   Loading
   ========================================================= */
const manager = new THREE.LoadingManager();
const loaderBar = document.getElementById('loaderBar');
const loaderPct = document.getElementById('loaderPct');
const loadState = { p: 0 };
manager.onProgress = (_u, loaded, total) => {
  gsap.to(loadState, {
    p: loaded / total, duration: 0.4,
    onUpdate: () => {
      loaderBar.style.transform = `scaleX(${loadState.p})`;
      loaderPct.textContent = String(Math.round(loadState.p * 100)).padStart(3, '0') + '%';
    },
  });
};
const texLoader = new THREE.TextureLoader(manager);
const maxAniso = renderer.capabilities.getMaxAnisotropy();
function tex(path, srgb = true) {
  const t = texLoader.load(path);
  t.colorSpace = srgb ? THREE.SRGBColorSpace : THREE.NoColorSpace;
  t.anisotropy = maxAniso;
  return t;
}
const T = 'assets/textures/';
const dayMap = tex(T + '8k_earth_daymap.jpg');
const nightMap = tex(T + '8k_earth_nightmap.jpg');
const specMap = tex(T + 'earth_specular_2048.jpg', false);
const normalMap = tex(T + 'earth_normal_2048.jpg', false);
const cloudMap = tex(T + '2k_earth_clouds.jpg', false);
cloudMap.wrapS = THREE.RepeatWrapping;

/* =========================================================
   Damage field — single source of truth for shader + 3D columns
   (procedural "fishbone" deforestation + burn scars)
   ========================================================= */
function hash2(x, y) {
  let h = (Math.imul(x | 0, 374761393) + Math.imul(y | 0, 668265263)) | 0;
  h = Math.imul(h ^ (h >>> 13), 1274126177);
  h ^= h >>> 16;
  return (h >>> 0) / 4294967295;
}
function vnoise(x, y) {
  const xi = Math.floor(x), yi = Math.floor(y);
  const xf = x - xi, yf = y - yi;
  const u = xf * xf * (3 - 2 * xf), v = yf * yf * (3 - 2 * yf);
  const a = hash2(xi, yi), b = hash2(xi + 1, yi), c = hash2(xi, yi + 1), d = hash2(xi + 1, yi + 1);
  return a + (b - a) * u + (c - a) * v + (a - b - c + d) * u * v;
}
function fbm2(x, y) {
  let v = 0, a = 0.5;
  for (let i = 0; i < 5; i++) { v += a * vnoise(x, y); x = x * 2.03 + 17.7; y = y * 2.03 + 9.1; a *= 0.5; }
  return v;
}
const FN = 128;
const field = new Float32Array(FN * FN);
for (let j = 0; j < FN; j++) {
  for (let i = 0; i < FN; i++) {
    const qx = ((i + 0.5) / FN) * 2 - 1;
    const qy = ((j + 0.5) / FN) * 2 - 1;
    const n = fbm2(qx * 3.1 + 11, qy * 3.1 + 5);
    // main road + fishbone side roads
    const roadY = 0.18 + Math.sin(qx * 2.2) * 0.16 + (fbm2(qx * 2, 3.3) - 0.5) * 0.25;
    const dMain = Math.abs(qy - roadY);
    const sp = 0.21;
    const k = Math.round((qx - 0.05) / sp);
    const fx = 0.05 + k * sp + Math.sin(qy * 4 + k) * 0.03;
    const dSide = Math.abs(qx - fx);
    const sideLen = 0.3 + hash2(k + 40, 9) * 0.55;
    const onSide = dMain < sideLen ? 1 : 0;
    let clear = 0;
    clear = Math.max(clear, sstep(0.13, 0.02, dMain));
    clear = Math.max(clear, onSide * sstep(0.085, 0.01, dSide) * (0.55 + 0.45 * sstep(0.35, 0.55, n)));
    clear = Math.max(clear, sstep(0.6, 0.68, fbm2(qx * 2.3 + 7.3, qy * 2.3 + 2.1)));
    clear *= sstep(0.22, 0.5, n + clear * 0.35);
    const edge = Math.max(Math.abs(qx), Math.abs(qy));
    clear *= 1 - sstep(0.82, 0.98, edge);
    field[j * FN + i] = clamp01(clear);
  }
}
const fieldData = new Uint8Array(FN * FN * 4);
for (let i = 0; i < FN * FN; i++) {
  const v = Math.round(field[i] * 255);
  fieldData.set([v, v, v, 255], i * 4);
}
const fieldTex = new THREE.DataTexture(fieldData, FN, FN, THREE.RGBAFormat);
fieldTex.magFilter = fieldTex.minFilter = THREE.LinearFilter;
fieldTex.needsUpdate = true;

function sampleField(qx, qy) {
  const fx = (qx * 0.5 + 0.5) * FN - 0.5, fy = (qy * 0.5 + 0.5) * FN - 0.5;
  const x0 = Math.max(0, Math.min(FN - 1, Math.floor(fx))), y0 = Math.max(0, Math.min(FN - 1, Math.floor(fy)));
  const x1 = Math.min(FN - 1, x0 + 1), y1 = Math.min(FN - 1, y0 + 1);
  const tx = clamp01(fx - x0), ty = clamp01(fy - y0);
  const a = field[y0 * FN + x0], b = field[y0 * FN + x1], c = field[y1 * FN + x0], d = field[y1 * FN + x1];
  return lerp(lerp(a, b, tx), lerp(c, d, tx), ty);
}

// 16 × 16 analysis cells
const CELLS = 16;
const FLAG_T = 0.5;
const cells = [];
for (let j = 0; j < CELLS; j++)
  for (let i = 0; i < CELLS; i++) {
    const qx = (i + 0.5) / (CELLS / 2) - 1, qy = (j + 0.5) / (CELLS / 2) - 1;
    const v = sampleField(qx, qy);
    let sev = 0;
    for (let a = -1; a <= 1; a++) for (let b = -1; b <= 1; b++) sev += sampleField(qx + a * 0.04, qy + b * 0.04);
    sev /= 9;
    cells.push({ i, j, qx, qy, flagged: v > FLAG_T, sev });
  }
const clusters = [];
{
  const seen = new Set();
  for (const c of cells) {
    if (!c.flagged || seen.has(c)) continue;
    const list = [], stack = [c];
    seen.add(c);
    while (stack.length) {
      const k = stack.pop();
      list.push(k);
      for (const [di, dj] of [[1, 0], [-1, 0], [0, 1], [0, -1]]) {
        const ni = k.i + di, nj = k.j + dj;
        if (ni < 0 || nj < 0 || ni >= CELLS || nj >= CELLS) continue;
        const nb = cells[nj * CELLS + ni];
        if (nb.flagged && !seen.has(nb)) { seen.add(nb); stack.push(nb); }
      }
    }
    clusters.push(list);
  }
  clusters.sort((a, b) => b.length - a.length);
}
const flaggedTotal = cells.filter((c) => c.flagged).length || 1;

/* =========================================================
   Earth
   ========================================================= */
const earthGroup = new THREE.Group();
scene.add(earthGroup);

const targetLocal = latLonToVec(TARGET.lat, TARGET.lon).normalize();
const hotLocal = HOTSPOTS.map((h) => latLonToVec(h.lat, h.lon).normalize());
const t1L = new THREE.Vector3(0, 1, 0).cross(targetLocal).normalize();
const t2L = targetLocal.clone().cross(t1L);
const FOOT = 0.055;
const tilePoint = (qx, qy, r = 1.0) =>
  targetLocal.clone().addScaledVector(t1L, qx * FOOT).addScaledVector(t2L, qy * FOOT).normalize().multiplyScalar(r);

const earthUniforms = {
  uDay: { value: dayMap }, uNight: { value: nightMap }, uSpec: { value: specMap },
  uNormal: { value: normalMap }, uClouds: { value: cloudMap }, uField: { value: fieldTex },
  uSun: { value: SUN }, uTime: { value: 0 }, uCloudOffset: { value: 0 },
  uTarget: { value: targetLocal }, uFoot: { value: FOOT },
  uScan: { value: 0 }, uSweep: { value: 0 }, uBand: { value: 0 }, uView: { value: 1 },
  uAnalyze: { value: 0 }, uContour: { value: 0 }, uDetect: { value: 0 },
  uCompare: { value: 0 }, uSplit: { value: 1 },
  uHot: { value: hotLocal }, uHotAmt: { value: 0 },
  uAlert: { value: new THREE.Color(0xff5a1f) },
};

const earthMat = new THREE.ShaderMaterial({
  uniforms: earthUniforms,
  vertexShader: /* glsl */ `
    varying vec2 vUv; varying vec3 vN; varying vec3 vLN; varying vec3 vWP;
    void main() {
      vUv = uv;
      vLN = normalize(position);
      vN = normalize(mat3(modelMatrix) * normal);
      vec4 wp = modelMatrix * vec4(position, 1.0);
      vWP = wp.xyz;
      gl_Position = projectionMatrix * viewMatrix * wp;
    }
  `,
  fragmentShader: /* glsl */ `
    uniform sampler2D uDay, uNight, uSpec, uNormal, uClouds, uField;
    uniform vec3 uSun, uTarget, uAlert;
    uniform float uTime, uCloudOffset, uFoot, uScan, uSweep, uBand, uView, uAnalyze, uContour, uDetect, uCompare, uSplit, uHotAmt;
    uniform vec3 uHot[${HOTSPOTS.length}];
    varying vec2 vUv; varying vec3 vN; varying vec3 vLN; varying vec3 vWP;

    float hash(vec2 p) { return fract(sin(dot(p, vec2(127.1, 311.7))) * 43758.5453); }
    float noise(vec2 p) {
      vec2 i = floor(p), f = fract(p); f = f * f * (3.0 - 2.0 * f);
      return mix(mix(hash(i), hash(i + vec2(1, 0)), f.x), mix(hash(i + vec2(0, 1)), hash(i + vec2(1, 1)), f.x), f.y);
    }
    float luma(vec3 c) { return dot(c, vec3(0.299, 0.587, 0.114)); }

    void main() {
      vec3 n0 = normalize(vN);
      vec3 V = normalize(cameraPosition - vWP);
      vec3 L = normalize(uSun);
      vec3 ln = normalize(vLN);

      vec3 tN = texture2D(uNormal, vUv).xyz * 2.0 - 1.0;
      vec3 east = normalize(cross(vec3(0.0, 1.0, 0.0), n0) + 1e-5);
      vec3 north = cross(n0, east);
      vec3 n = normalize(n0 + (east * tN.x + north * tN.y) * 0.35);

      float ndl = dot(n, L);
      float ndl0 = dot(n0, L);
      float dayMix = smoothstep(-0.2, 0.25, ndl0);
      float light = max(ndl, 0.0) * 1.05 + 0.01;

      vec3 day = texture2D(uDay, vUv).rgb;
      float ocean = texture2D(uSpec, vUv).r;
      float cs = texture2D(uClouds, vUv + vec2(uCloudOffset - 0.0025, 0.0015)).r;

      // ---------- tile space ----------
      vec3 Tn = normalize(uTarget);
      vec3 t1 = normalize(cross(vec3(0.0, 1.0, 0.0), Tn));
      vec3 t2 = cross(Tn, t1);
      float facing = step(0.0, dot(ln, Tn));
      vec2 q = vec2(dot(ln, t1), dot(ln, t2)) / uFoot;
      vec2 aq = abs(q);
      float edge = max(aq.x, aq.y);
      float inside = step(edge, 1.0) * facing;
      vec2 fw = fwidth(q);
      float px = max(fw.x, fw.y);
      float fieldV = texture2D(uField, clamp(q * 0.5 + 0.5, 0.0, 1.0)).r * inside;
      float present = mix(1.0, step(uSplit, q.x), uCompare);   // left of split = baseline 2016
      float clearing = smoothstep(0.3, 0.7, fieldV) * present;

      // cleared land is physically there — the satellite reveals it
      vec3 soil = mix(vec3(0.46, 0.33, 0.22), vec3(0.62, 0.5, 0.36), noise(q * 60.0)) * (0.8 + 0.4 * noise(q * 14.0));
      day = mix(day, soil, clearing * 0.9);

      vec3 col = day * light * (1.0 - cs * 0.5 * dayMix);
      col = mix(col, col * vec3(0.55, 0.78, 1.05), ocean * 0.55);
      vec3 H = normalize(L + V);
      col += vec3(1.0, 0.93, 0.82) * pow(max(dot(n0, H), 0.0), 120.0) * ocean * 0.35 * dayMix;
      col += texture2D(uNight, vUv).rgb * vec3(1.0, 0.7, 0.4) * (1.0 - dayMix) * 1.6;
      float fr = pow(1.0 - max(dot(n0, V), 0.0), 2.6);
      col = mix(col, vec3(0.32, 0.6, 1.0) * (0.06 + 0.9 * smoothstep(-0.2, 0.6, ndl0)), fr * 0.55);

      // ============ SCAN ============
      float S = uScan;
      float sweepY = mix(1.0, -1.0, uSweep);
      float scanning = step(0.001, uSweep) * step(uSweep, 0.999);
      float scanned = inside * step(sweepY, q.y);

      // spectral bands: VIS → NIR → SWIR
      float ndvi = clamp((day.g - day.r) / (day.g + day.r + 1e-3) * 2.2 + 0.15, 0.0, 1.0);
      float lum = luma(day);
      vec3 bVis  = vec3(pow(clamp(lum * 2.2, 0.0, 1.0), 0.9)) * 0.75;
      vec3 bNir  = vec3(0.03 + pow(ndvi, 1.5) * 0.6);
      vec3 bSwir = vec3(0.02 + smoothstep(0.2, 0.8, fieldV) * 0.85 + (1.0 - ndvi) * 0.06);
      vec3 bandCol = mix(bVis, bNir, clamp(uBand, 0.0, 1.0));
      bandCol = mix(bandCol, bSwir, clamp(uBand - 1.0, 0.0, 1.0));
      bandCol += (hash(floor(q * 110.0) + floor(uTime * 10.0)) - 0.5) * 0.05;

      // leading data front
      float behind = q.y - sweepY;
      float front = inside * step(0.0, behind) * (1.0 - smoothstep(0.0, 0.16, behind)) * scanning;
      vec2 blk = floor(q * vec2(48.0, 90.0));
      float bits = step(0.62, hash(blk + floor(uTime * 22.0))) * front;
      float sweepLine = inside * (1.0 - smoothstep(0.0, px * 2.0, abs(behind))) * scanning;
      float sweepGlow = inside * exp(-abs(behind) * 14.0) * step(0.0, behind) * scanning;
      vec2 dq = fract(q * 12.0) - 0.5;
      float dots = (1.0 - smoothstep(0.05, 0.05 + px * 14.0, length(dq))) * inside * step(0.0, behind) * exp(-behind * 3.0) * scanning;

      // NDVI isolines flowing around the damage
      float cv = fieldV * 9.0 + ndvi * 1.5 - uTime * 0.45;
      float cfw = fwidth(cv);
      float cd = abs(fract(cv) - 0.5);
      float contour = (1.0 - smoothstep(0.5 - cfw * 1.6, 0.5 - cfw * 0.4, cd)) * inside * smoothstep(0.02, 0.18, fieldV + (1.0 - ndvi) * 0.15);
      vec3 contourCol = mix(vec3(1.0), uAlert, smoothstep(0.35, 0.75, fieldV));

      // analysis grid
      vec2 gq = q * 8.0;
      vec2 gf = abs(fract(gq) - 0.5);
      vec2 gw = fwidth(gq);
      float grid = max(step(0.5 - gw.x, gf.x), step(0.5 - gw.y, gf.y));
      float reveal = 1.0 - smoothstep(uAnalyze * 1.6 - 0.15, uAnalyze * 1.6, length(q));

      // flagged cells (same rule as JS)
      vec2 cell = floor(gq);
      vec2 qc = (cell + 0.5) / 8.0;
      float cv2 = texture2D(uField, qc * 0.5 + 0.5).r;
      float flagged = step(${FLAG_T.toFixed(2)}, cv2) * inside;
      float d2c = length(qc);
      float cReveal = step(d2c * 0.75, uDetect * 1.1);
      float cellIn = step(max(gf.x, gf.y), 0.44);
      float cellOutline = (1.0 - step(max(gf.x, gf.y), 0.41)) * cellIn;
      float pulse = 0.7 + 0.3 * sin(uTime * 3.0 - d2c * 6.0);

      // frame, ticks, ruler
      float frame = (1.0 - smoothstep(0.0, px * 1.5, abs(edge - 1.0))) * facing;
      frame *= mix(0.35, 1.0, step(0.78, min(aq.x, aq.y)));
      float ticks = (1.0 - smoothstep(0.0, px * 1.2, abs(edge - 1.08))) * step(0.9, min(aq.x, aq.y)) * facing;
      float rx = fract(q.x * 10.0);
      float rul = step(1.0, aq.y) * step(aq.y, 1.035) * step(aq.x, 1.0) * (1.0 - smoothstep(0.0, fwidth(q.x * 10.0) * 1.5, min(rx, 1.0 - rx))) * facing;

      // before / after divider
      float split = (1.0 - smoothstep(0.0, px * 1.5, abs(q.x - uSplit))) * inside * uCompare;

      vec3 o = col;
      o *= mix(1.0, 0.62, S * (1.0 - inside) * uView);
      vec3 sc = bandCol;
      sc = mix(sc, contourCol, contour * uContour);
      sc = mix(sc, vec3(1.0), grid * reveal * uAnalyze * 0.18);
      o = mix(o, sc, scanned * S * uView * 0.95);
      o += vec3(1.0) * sweepGlow * S * 0.35;
      o = mix(o, vec3(1.0), bits * S * 0.65);
      o = mix(o, vec3(1.0), dots * S * 0.8);
      o = mix(o, vec3(1.0), sweepLine * S);
      o = mix(o, uAlert, flagged * cReveal * cellIn * 0.35 * pulse * S * present);
      o = mix(o, uAlert, flagged * cReveal * cellOutline * S * present);
      o = mix(o, vec3(1.0), split);
      o = mix(o, vec3(1.0), (frame + ticks * 0.6 + rul * 0.5) * S);
      col = o;

      // ============ GLOBAL HOTSPOTS ============
      float hot = 0.0;
      for (int i = 0; i < ${HOTSPOTS.length}; i++) {
        float a = acos(clamp(dot(ln, uHot[i]), -1.0, 1.0));
        float ph = fract(uTime * 0.35 + float(i) * 0.13);
        float ring = (1.0 - smoothstep(0.0, 0.004, abs(a - 0.03 - ph * 0.06))) * (1.0 - ph);
        hot += smoothstep(0.022, 0.0, a) * 0.9 + ring * 0.8;
      }
      col = mix(col, uAlert * 1.4, clamp(hot, 0.0, 1.0) * uHotAmt);

      gl_FragColor = vec4(col, 1.0);
    }
  `,
});
const earth = new THREE.Mesh(new THREE.SphereGeometry(1, 256, 256), earthMat);
earthGroup.add(earth);

// Clouds
const cloudUniforms = { uClouds: { value: cloudMap }, uSun: { value: SUN }, uOffset: { value: 0 }, uTarget: { value: targetLocal }, uClear: { value: 0 } };
earthGroup.add(new THREE.Mesh(
  new THREE.SphereGeometry(1.006, 192, 192),
  new THREE.ShaderMaterial({
    uniforms: cloudUniforms, transparent: true, depthWrite: false,
    vertexShader: /* glsl */ `
      varying vec2 vUv; varying vec3 vN; varying vec3 vLN;
      void main(){ vUv = uv; vLN = normalize(position); vN = normalize(mat3(modelMatrix)*normal);
        gl_Position = projectionMatrix * modelViewMatrix * vec4(position,1.0); }`,
    fragmentShader: /* glsl */ `
      uniform sampler2D uClouds; uniform vec3 uSun, uTarget; uniform float uOffset, uClear;
      varying vec2 vUv; varying vec3 vN; varying vec3 vLN;
      void main(){
        float c = smoothstep(0.12, 0.95, texture2D(uClouds, vUv + vec2(uOffset, 0.0)).r);
        float light = smoothstep(-0.25, 0.4, dot(normalize(vN), normalize(uSun)));
        float a = acos(clamp(dot(normalize(vLN), normalize(uTarget)), -1.0, 1.0));
        float clear = 1.0 - uClear * smoothstep(0.2, 0.08, a);
        gl_FragColor = vec4(vec3(1.0) * (0.03 + light * 0.95), c * 0.85 * clear * (0.25 + 0.75 * light));
      }`,
  })
));

// Atmosphere rim
const ATM_R = 1.035;
scene.add(new THREE.Mesh(
  new THREE.SphereGeometry(ATM_R, 128, 128),
  new THREE.ShaderMaterial({
    uniforms: { uSun: { value: SUN }, uMax: { value: Math.sqrt(1 - 1 / (ATM_R * ATM_R)) } },
    side: THREE.BackSide, transparent: true, depthWrite: false, blending: THREE.AdditiveBlending,
    vertexShader: /* glsl */ `
      varying vec3 vN; varying vec3 vP; varying vec3 vWN;
      void main(){ vN = normalize(normalMatrix*normal); vWN = normalize(mat3(modelMatrix)*normal);
        vec4 mv = modelViewMatrix*vec4(position,1.0); vP = mv.xyz; gl_Position = projectionMatrix*mv; }`,
    fragmentShader: /* glsl */ `
      uniform vec3 uSun; uniform float uMax;
      varying vec3 vN; varying vec3 vP; varying vec3 vWN;
      void main(){
        float d = -dot(normalize(vN), normalize(-vP));
        float i = pow(clamp(d / uMax, 0.0, 1.0), 3.0);
        float lit = smoothstep(-0.35, 0.5, dot(normalize(vWN), normalize(uSun)));
        vec3 c = mix(vec3(0.25, 0.55, 1.0), vec3(0.55, 0.8, 1.0), i);
        gl_FragColor = vec4(c * i * (0.08 + lit * 1.6), 1.0);
      }`,
  })
));

/* =========================================================
   Stars
   ========================================================= */
{
  const N = 2400;
  const pos = new Float32Array(N * 3), size = new Float32Array(N);
  for (let i = 0; i < N; i++) {
    const v = new THREE.Vector3().randomDirection().multiplyScalar(60 + Math.random() * 40);
    pos.set([v.x, v.y, v.z], i * 3);
    size[i] = Math.random();
  }
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.BufferAttribute(pos, 3));
  g.setAttribute('aSize', new THREE.BufferAttribute(size, 1));
  scene.add(new THREE.Points(g, new THREE.ShaderMaterial({
    transparent: true, depthWrite: false,
    uniforms: { uPR: { value: renderer.getPixelRatio() } },
    vertexShader: `attribute float aSize; uniform float uPR; varying float vA;
      void main(){ vA = 0.25 + aSize*0.55; gl_PointSize = (0.6 + aSize*1.3)*uPR; gl_Position = projectionMatrix*modelViewMatrix*vec4(position,1.0);} `,
    fragmentShader: `varying float vA; void main(){ gl_FragColor = vec4(vec3(1.0), vA*0.55); }`,
  })));
}

/* =========================================================
   Satellite (procedural)
   ========================================================= */
function panelTexture() {
  const c = document.createElement('canvas');
  c.width = 512; c.height = 160;
  const x = c.getContext('2d');
  x.fillStyle = '#0b1220'; x.fillRect(0, 0, c.width, c.height);
  const cols = 16, rows = 5;
  for (let i = 0; i < cols; i++)
    for (let j = 0; j < rows; j++) {
      const w = c.width / cols, h = c.height / rows;
      const g = x.createLinearGradient(i * w, j * h, (i + 1) * w, (j + 1) * h);
      g.addColorStop(0, '#1b2a44'); g.addColorStop(1, '#0a1322');
      x.fillStyle = g; x.fillRect(i * w + 1.5, j * h + 1.5, w - 3, h - 3);
    }
  x.strokeStyle = 'rgba(220,230,255,0.35)';
  x.strokeRect(0.5, 0.5, c.width - 1, c.height - 1);
  const t = new THREE.CanvasTexture(c);
  t.colorSpace = THREE.SRGBColorSpace; t.anisotropy = maxAniso;
  return t;
}
function buildSatellite() {
  const g = new THREE.Group();
  const foil = new THREE.MeshStandardMaterial({ color: 0xe9e9ea, metalness: 0.85, roughness: 0.28 });
  const gold = new THREE.MeshStandardMaterial({ color: 0xc9a05a, metalness: 1, roughness: 0.38 });
  const dark = new THREE.MeshStandardMaterial({ color: 0x141518, metalness: 0.5, roughness: 0.45 });
  const panelMat = new THREE.MeshStandardMaterial({ map: panelTexture(), metalness: 0.6, roughness: 0.25, envMapIntensity: 1.4 });
  // lens: not a perfect mirror — at roughness ~0 a sun glint overflows the HDR buffer and bloom smears it into black blocks
  const glass = new THREE.MeshStandardMaterial({ color: 0x0d0f14, metalness: 1, roughness: 0.22, envMapIntensity: 1.4 });
  g.add(new THREE.Mesh(new THREE.BoxGeometry(1, 1, 1.5), foil));
  const wrap = new THREE.Mesh(new THREE.BoxGeometry(1.02, 0.6, 1.0), gold);
  wrap.position.z = -0.15; g.add(wrap);
  const sensor = new THREE.Mesh(new THREE.CylinderGeometry(0.34, 0.38, 0.55, 48), dark);
  sensor.rotation.x = Math.PI / 2; sensor.position.z = 0.98; g.add(sensor);
  const lensM = new THREE.Mesh(new THREE.CircleGeometry(0.28, 48), glass);
  lensM.position.z = 1.26; g.add(lensM);
  for (const s of [-1, 1]) {
    const arm = new THREE.Mesh(new THREE.CylinderGeometry(0.03, 0.03, 0.7, 8), dark);
    arm.rotation.z = Math.PI / 2; arm.position.x = s * 0.85; g.add(arm);
    const panel = new THREE.Mesh(new THREE.BoxGeometry(3.0, 0.035, 0.95), panelMat);
    panel.position.x = s * 2.7; g.add(panel);
    const fr = new THREE.LineSegments(
      new THREE.EdgesGeometry(new THREE.BoxGeometry(3.0, 0.035, 0.95)),
      new THREE.LineBasicMaterial({ color: 0xffffff, transparent: true, opacity: 0.25 })
    );
    fr.position.copy(panel.position); g.add(fr);
  }
  const dish = new THREE.Mesh(new THREE.SphereGeometry(0.32, 32, 16, 0, Math.PI * 2, 0, Math.PI / 3.2), foil);
  dish.position.set(0, 0.62, -0.5); dish.rotation.x = Math.PI; g.add(dish);
  g.scale.setScalar(0.011);
  return g;
}
const satellite = buildSatellite();
scene.add(satellite);

/* =========================================================
   Scan beam: pyramid to tile corners + fan to the sweep line
   ========================================================= */
const beamVS = `attribute float aT; varying float vT; void main(){ vT = aT; gl_Position = projectionMatrix*modelViewMatrix*vec4(position,1.0);} `;
const beamFS = `uniform float uOpacity, uTime, uGain; varying float vT;
  void main(){
    float bands = smoothstep(0.96, 1.0, fract(vT*7.0 - uTime*0.9));
    float a = (0.01 + 0.035*pow(vT,2.0) + bands*0.05) * uOpacity * uGain;
    gl_FragColor = vec4(vec3(1.0), a);
  }`;
function beamMesh(tris, gain) {
  const pos = new Float32Array(tris * 9);
  const t = new Float32Array(tris * 3);
  for (let i = 0; i < tris; i++) t.set([0, 1, 1], i * 3);
  const geo = new THREE.BufferGeometry();
  geo.setAttribute('position', new THREE.BufferAttribute(pos, 3));
  geo.setAttribute('aT', new THREE.BufferAttribute(t, 1));
  const m = new THREE.Mesh(geo, new THREE.ShaderMaterial({
    uniforms: { uOpacity: { value: 0 }, uTime: { value: 0 }, uGain: { value: gain } },
    vertexShader: beamVS, fragmentShader: beamFS,
    transparent: true, depthWrite: false, side: THREE.DoubleSide, blending: THREE.AdditiveBlending,
  }));
  m.frustumCulled = false;
  scene.add(m);
  return m;
}
const beam = beamMesh(4, 1);
const fan = beamMesh(1, 4.5);
const beamLinePos = new Float32Array(6 * 6);
const beamLines = new THREE.LineSegments(
  new THREE.BufferGeometry().setAttribute('position', new THREE.BufferAttribute(beamLinePos, 3)),
  new THREE.LineBasicMaterial({ color: 0xffffff, transparent: true, opacity: 0, depthWrite: false })
);
beamLines.frustumCulled = false;
scene.add(beamLines);

const kc = FOOT / Math.sqrt(1 - 2 * FOOT * FOOT);
const cornersLocal = [[-1, -1], [1, -1], [1, 1], [-1, 1]].map(([a, b]) =>
  targetLocal.clone().addScaledVector(t1L, a * kc).addScaledVector(t2L, b * kc).normalize().multiplyScalar(1.002)
);
const readoutAnchorLocal = tilePoint(1.18, 1.0, 1.002);

/* =========================================================
   Damage columns (3D bar chart standing on flagged cells)
   ========================================================= */
const flaggedCells = cells.filter((c) => c.flagged);
const colGeo = new THREE.BoxGeometry(1, 1, 1);
colGeo.translate(0, 0.5, 0);
const colUniforms = { uGrow: { value: 0 }, uTime: { value: 0 }, uAlert: { value: new THREE.Color(0xff5a1f) } };
const columns = new THREE.InstancedMesh(colGeo, new THREE.ShaderMaterial({
  uniforms: colUniforms,
  transparent: true,
  vertexShader: /* glsl */ `
    attribute float aDelay; attribute float aSev;
    uniform float uGrow, uTime;
    varying vec2 vUv; varying float vH; varying float vTop;
    void main(){
      float g = clamp((uGrow * 1.5 - aDelay) / 0.5, 0.0, 1.0);
      g = 1.0 - pow(1.0 - g, 3.0);
      vec3 p = position;
      p.y *= max(g, 0.001) * (1.0 + 0.05 * sin(uTime * 2.0 + aDelay * 12.0));
      vUv = uv; vH = position.y; vTop = step(0.9, normal.y);
      gl_Position = projectionMatrix * viewMatrix * modelMatrix * instanceMatrix * vec4(p, 1.0);
    }`,
  fragmentShader: /* glsl */ `
    uniform vec3 uAlert;
    varying vec2 vUv; varying float vH; varying float vTop;
    void main(){
      vec3 c = mix(uAlert * 0.25, uAlert * 1.15, vH);
      c = mix(c, vec3(1.0, 0.82, 0.7) * 1.2, vTop * 0.7);
      vec2 e = abs(vUv - 0.5);
      float edge = step(0.43, max(e.x, e.y));
      c = mix(c, vec3(1.0), edge * 0.85);
      gl_FragColor = vec4(c, 0.55 + 0.4 * vH + edge * 0.3);
    }`,
}), Math.max(1, flaggedCells.length));
{
  const m = new THREE.Matrix4();
  const delay = new Float32Array(Math.max(1, flaggedCells.length)), sevA = new Float32Array(Math.max(1, flaggedCells.length));
  const cellW = ((2 * FOOT) / CELLS) * 0.72;
  flaggedCells.forEach((c, k) => {
    const up = tilePoint(c.qx, c.qy).normalize();
    const x = t1L.clone().addScaledVector(up, -t1L.dot(up)).normalize();
    const z = new THREE.Vector3().crossVectors(x, up).normalize();
    const h = 0.0025 + Math.pow(c.sev, 1.3) * 0.02;
    c.h = h;
    m.makeBasis(x, up, z).scale(new THREE.Vector3(cellW, h, cellW)).setPosition(up.clone().multiplyScalar(1.0012));
    columns.setMatrixAt(k, m);
    delay[k] = Math.hypot(c.qx, c.qy) * 0.55 + hash2(c.i, c.j) * 0.15;
    sevA[k] = c.sev;
  });
  colGeo.setAttribute('aDelay', new THREE.InstancedBufferAttribute(delay, 1));
  colGeo.setAttribute('aSev', new THREE.InstancedBufferAttribute(sevA, 1));
  columns.instanceMatrix.needsUpdate = true;
  columns.frustumCulled = false;
  earthGroup.add(columns);
}

/* =========================================================
   Orbits + labels
   ========================================================= */
const orbitGroup = new THREE.Group();
scene.add(orbitGroup);
const orbitMat = new THREE.LineBasicMaterial({ color: 0xffffff, transparent: true, opacity: 0.5, depthWrite: false });
const orbitObjs = ORBITS.map((o) => {
  const pivot = new THREE.Group();
  pivot.rotation.set(...o.rot);
  const pts = [];
  for (let i = 0; i <= 512; i++) { const a = (i / 512) * Math.PI * 2; pts.push(new THREE.Vector3(Math.cos(a) * o.r, 0, Math.sin(a) * o.r)); }
  pivot.add(new THREE.Line(new THREE.BufferGeometry().setFromPoints(pts), orbitMat));
  orbitGroup.add(pivot);
  return { ...o, pivot };
});
const orbitPoint = (o, angle, out) => out.set(Math.cos(angle) * o.r, 0, Math.sin(angle) * o.r).applyEuler(o.pivot.rotation);

const labelsEl = document.getElementById('labels');
const labels = [];
function addLabel({ html, cls = '', getPos, group }) {
  const el = document.createElement('div');
  el.className = 'tag ' + cls;
  el.innerHTML = `<i class="tag__sq"></i><div class="tag__txt">${html}</div>`;
  labelsEl.appendChild(el);
  const l = { el, getPos, group, pos: new THREE.Vector3() };
  labels.push(l);
  return l;
}
const satMarkers = [];
orbitObjs.forEach((o, oi) => {
  o.sats.forEach((name, si) => {
    const phase = (si / o.sats.length) * Math.PI * 2 + oi * 0.9;
    const m = { o, phase, name, main: oi === 0 && si === 0 };
    m.label = addLabel({
      html: m.main ? `Veris VR-${name}<small>Imaging · active</small>` : `Veris VR-${name}`,
      group: 'sat',
      getPos: (out) => (m.main ? out.copy(satellite.position) : orbitPoint(o, phase + time * o.speed, out)),
    });
    satMarkers.push(m);
  });
});
const mainMarker = satMarkers.find((m) => m.main);

const hotTagList = HOTSPOTS.map((h, i) => addLabel({
  html: `<b>${h.id}</b><small>${h.type} · ${h.val}</small>`, cls: 'tag--hot', group: 'hot',
  getPos: (out) => out.copy(hotLocal[i]).multiplyScalar(1.004).applyMatrix4(earthGroup.matrixWorld),
}));
clusters.slice(0, 3).forEach((list, k) => {
  const top = list.reduce((a, b) => (b.h > a.h ? b : a));
  const ha = Math.round((list.length / flaggedTotal) * 312);
  const sev = list.reduce((s, c) => s + c.sev, 0) / list.length;
  const p = tilePoint(top.qx, top.qy, 1.0012 + top.h + 0.0015);
  addLabel({
    html: `<b>CLUSTER ${'ABC'[k]}</b><small>${ha} ha · NDVI −${(0.25 + sev * 0.35).toFixed(2)}</small>`,
    cls: 'tag--cluster', group: 'cluster',
    getPos: (out) => out.copy(p).applyMatrix4(earthGroup.matrixWorld),
  });
});
const cmpL = tilePoint(-0.96, 1.1, 1.002), cmpR = tilePoint(0.5, 1.1, 1.002);
addLabel({ html: 'BASELINE · 2016', cls: 'tag--cmp', group: 'cmp', getPos: (o) => o.copy(cmpL).applyMatrix4(earthGroup.matrixWorld) });
addLabel({ html: 'CURRENT · 2026', cls: 'tag--cmp', group: 'cmp', getPos: (o) => o.copy(cmpR).applyMatrix4(earthGroup.matrixWorld) });

/* =========================================================
   Post-processing: bloom → output → custom lens pass
   ========================================================= */
const composer = new EffectComposer(renderer);
composer.addPass(new RenderPass(scene, camera));
// HDR guard: drop NaN/Inf and clamp extreme highlights before bloom can spread them
composer.addPass(new ShaderPass({
  uniforms: { tDiffuse: { value: null } },
  vertexShader: 'varying vec2 vUv; void main(){ vUv = uv; gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0); }',
  fragmentShader: `uniform sampler2D tDiffuse; varying vec2 vUv;
    void main(){
      vec4 c = texture2D(tDiffuse, vUv);
      // bit-level NaN/Inf test: isnan() gets optimised away by ANGLE (Windows) and Metal
      uvec4 bits = floatBitsToUint(c) & uvec4(0x7f800000u);
      if (any(equal(bits, uvec4(0x7f800000u)))) c = vec4(0.0, 0.0, 0.0, 1.0);
      gl_FragColor = vec4(clamp(c.rgb, 0.0, 8.0), clamp(c.a, 0.0, 1.0));
    }`,
}));
const bloom = new UnrealBloomPass(new THREE.Vector2(window.innerWidth, window.innerHeight), 0.45, 0.6, 0.82);
composer.addPass(bloom);
composer.addPass(new OutputPass());
const lens = new ShaderPass({
  uniforms: {
    tDiffuse: { value: null }, uTime: { value: 0 }, uRes: { value: new THREE.Vector2(1, 1) },
    uVel: { value: 0 }, uGlitch: { value: 0 }, uPixel: { value: 0 },
    uDof: { value: 0 }, uFocus: { value: 0.5 }, uSensor: { value: 0 }, uFlash: { value: 0 },
  },
  vertexShader: `varying vec2 vUv; void main(){ vUv = uv; gl_Position = projectionMatrix*modelViewMatrix*vec4(position,1.0);} `,
  fragmentShader: /* glsl */ `
    uniform sampler2D tDiffuse;
    uniform float uTime, uVel, uGlitch, uPixel, uDof, uFocus, uSensor, uFlash;
    uniform vec2 uRes;
    varying vec2 vUv;
    float h(vec2 p){ return fract(sin(dot(p, vec2(12.9898, 78.233))) * 43758.5453); }
    float luma(vec3 c){ return dot(c, vec3(0.299, 0.587, 0.114)); }
    vec3 tapCA(vec2 uv, vec2 dir, float ca){
      return vec3(texture2D(tDiffuse, uv + dir * ca).r, texture2D(tDiffuse, uv).g, texture2D(tDiffuse, uv - dir * ca).b);
    }
    void main(){
      vec2 asp = vec2(uRes.x / uRes.y, 1.0);
      vec2 uv = vUv;
      vec2 d = uv - 0.5;
      float av = abs(uVel);

      // 1. lens distortion that breathes with scroll speed
      float r2 = dot(d * asp, d * asp);
      uv = 0.5 + d * (1.0 - (0.03 + av * 0.09) * r2);

      // 2. block / pixel transition
      if (uPixel > 0.001) {
        float b = mix(1.0, 56.0, uPixel * uPixel);
        vec2 cellsN = uRes / b;
        vec2 id = floor(uv * cellsN);
        float jitter = step(0.75, h(id + floor(uTime * 12.0))) * uPixel;
        uv = (id + 0.5) / cellsN + vec2(jitter * 0.01, 0.0);
      }

      // 3. glitch slices
      float slice = floor(uv.y * 38.0);
      float gt = floor(uTime * 20.0);
      uv.x += (h(vec2(slice, gt)) - 0.5) * 0.03 * uGlitch * step(0.68, h(vec2(slice * 1.3, gt)));

      // 4. tilt-shift DOF + velocity zoom streak, with chromatic split
      float dofAmt = uDof * smoothstep(0.06, 0.42, abs(vUv.y - uFocus));
      vec2 dofR = vec2(1.0 / asp.x, 1.0) * dofAmt * 0.011;
      vec2 radial = d * av * 0.07;
      float ca = 0.0012 + av * 0.012 + uGlitch * 0.006 + uPixel * 0.006;
      vec3 c = vec3(0.0);
      for (int i = 0; i < 12; i++) {
        float fi = float(i);
        float a = fi * 2.39996;
        float rr = sqrt((fi + 0.5) / 12.0);
        vec2 o = vec2(cos(a), sin(a)) * rr * dofR + radial * (fi / 11.0 - 0.5);
        c += tapCA(uv + o, d, ca);
      }
      c /= 12.0;

      // 5. sensor mode: Sobel edges + interlace
      if (uSensor > 0.001) {
        vec2 t = 1.25 / uRes;
        float tl = luma(texture2D(tDiffuse, uv + t * vec2(-1.0, 1.0)).rgb);
        float tc = luma(texture2D(tDiffuse, uv + t * vec2(0.0, 1.0)).rgb);
        float tr = luma(texture2D(tDiffuse, uv + t * vec2(1.0, 1.0)).rgb);
        float ml = luma(texture2D(tDiffuse, uv + t * vec2(-1.0, 0.0)).rgb);
        float mr = luma(texture2D(tDiffuse, uv + t * vec2(1.0, 0.0)).rgb);
        float bl = luma(texture2D(tDiffuse, uv + t * vec2(-1.0, -1.0)).rgb);
        float bc = luma(texture2D(tDiffuse, uv + t * vec2(0.0, -1.0)).rgb);
        float br = luma(texture2D(tDiffuse, uv + t * vec2(1.0, -1.0)).rgb);
        float gx = -tl - 2.0 * ml - bl + tr + 2.0 * mr + br;
        float gy = -tl - 2.0 * tc - tr + bl + 2.0 * bc + br;
        float e = smoothstep(0.06, 0.32, length(vec2(gx, gy)));
        c = mix(c, c * 0.72 + vec3(e) * 0.55, uSensor);
        c *= 1.0 - uSensor * 0.12 * step(0.5, fract(vUv.y * uRes.y / 4.0));
      }

      // 6. grade: cool shadows / warm highlights, soft S-curve
      c = clamp(c, 0.0, 1.0);
      float L = luma(c);
      c = mix(c, c * vec3(0.9, 0.98, 1.1), (1.0 - smoothstep(0.0, 0.35, L)) * 0.55);
      c = mix(c, c * vec3(1.06, 1.0, 0.93), smoothstep(0.45, 1.0, L) * 0.4);
      c = mix(c, c * c * (3.0 - 2.0 * c), 0.35);

      // 7. flash, vignette, grain
      c += uFlash * 0.35 * max(0.0, 1.0 - length(d) * 1.2);
      float v = smoothstep(1.15, 0.3, length(d * asp) * 0.95);
      c *= mix(0.42, 1.0, v);
      c += (h(vUv * uRes + fract(uTime) * 100.0) - 0.5) * 0.045;
      gl_FragColor = vec4(c, 1.0);
    }
  `,
});
composer.addPass(lens);

/* =========================================================
   Choreography state
   ========================================================= */
const LOCK_AZ = 0.22;
const azLocal = Math.atan2(targetLocal.x, targetLocal.z);
const LOCK_ROT = LOCK_AZ - azLocal;
const N = targetLocal.clone().applyAxisAngle(new THREE.Vector3(0, 1, 0), LOCK_ROT);
const R = new THREE.Vector3(0, 1, 0).cross(N).normalize();
const U = N.clone().cross(R).normalize();
const frame = (n, r, u) => N.clone().multiplyScalar(n).addScaledVector(R, r).addScaledVector(U, u);

const DEFAULTS = {
  lock: 0, spin: 0, scan: 0, sweep: 0, band: 0, view: 1, analyze: 0, contour: 0, detect: 0, columns: 0,
  compare: 0, split: 1, hot: 0, beam: 0, orbits: 1, clear: 0, readout: 0, camOrbit: 0,
  glitch: 0, pixel: 0, dof: 0, sensor: 0, flash: 0, dial: 1, satOut: 0,
  dashIn: 0, dashOut: 0, stream: 0, grow: 0, ingest: 0, detail: 0, hotTags: 1,
};
const S = { cam: new THREE.Vector3(), tgt: new THREE.Vector3(), ...DEFAULTS };

function heroFrame() {
  if (isMobile()) return { cam: new THREE.Vector3(0, -0.1, 7.6), tgt: new THREE.Vector3(0, -0.15, 0) };
  return { cam: new THREE.Vector3(-0.95, 0.05, 6.6), tgt: new THREE.Vector3(-0.95, 0.0, 0) };
}
function detectFrame() {
  if (isMobile()) return { cam: new THREE.Vector3(0, 0.9, 6.6), tgt: new THREE.Vector3(0, 0.8, 0) };
  return { cam: new THREE.Vector3(1.2, 0.35, 5.3), tgt: new THREE.Vector3(1.2, 0.05, 0) };
}

/* =========================================================
   DOM refs
   ========================================================= */
const hud = { lat: document.getElementById('hLat'), lon: document.getElementById('hLon'), alt: document.getElementById('hAlt'), clock: document.getElementById('hClock') };
const readout = document.getElementById('readout');
const r = {
  band: document.getElementById('rBand'), ndvi: document.getElementById('rNdvi'), delta: document.getElementById('rDelta'),
  area: document.getElementById('rArea'), status: document.getElementById('rStatus'),
  spark: document.getElementById('rSpark'), dot: document.getElementById('rSparkDot'),
};
const bandBars = [];
{
  const box = document.getElementById('rBandsViz');
  for (let i = 0; i < 12; i++) { const b = document.createElement('i'); box.appendChild(b); bandBars.push(b); }
}
const sparkPts = NDVI_SERIES.map((v, i) => [(i / (NDVI_SERIES.length - 1)) * 220, 8 + (0.82 - v) * 120]);
r.spark.setAttribute('points', sparkPts.map((p) => p.join(',')).join(' '));
let sparkLen = 0;
for (let i = 1; i < sparkPts.length; i++) sparkLen += Math.hypot(sparkPts[i][0] - sparkPts[i - 1][0], sparkPts[i][1] - sparkPts[i - 1][1]);
r.spark.style.strokeDasharray = sparkLen;

// dial ticks
const dial = document.getElementById('dial');
const dialSpin = document.getElementById('dialSpin');
{
  let s = '<circle r="52" fill="none" stroke="rgba(255,255,255,0.22)" stroke-width="0.12"/>';
  for (let i = 0; i < 120; i++) {
    const a = (i / 120) * Math.PI * 2;
    const long = i % 10 === 0, mid = i % 5 === 0;
    const r0 = 52, r1 = 52 + (long ? 3 : mid ? 1.8 : 1);
    s += `<line x1="${(Math.sin(a) * r0).toFixed(2)}" y1="${(-Math.cos(a) * r0).toFixed(2)}" x2="${(Math.sin(a) * r1).toFixed(2)}" y2="${(-Math.cos(a) * r1).toFixed(2)}" stroke="rgba(255,255,255,${long ? 0.7 : 0.3})" stroke-width="0.15"/>`;
    if (long) s += `<text x="${(Math.sin(a) * 58.5).toFixed(2)}" y="${(-Math.cos(a) * 58.5 + 0.9).toFixed(2)}" text-anchor="middle">${String(i * 3).padStart(3, '0')}</text>`;
  }
  document.getElementById('dialTicks').innerHTML = s;
}
// telemetry list
const teleEl = document.getElementById('tele');
const teleRows = !teleEl ? [] : satMarkers.slice(0, 7).map((m, i) => {
  const li = document.createElement('li');
  if (m.main) li.classList.add('is-main');
  if (i === 5) li.classList.add('is-off');
  li.innerHTML = `<i></i><b>VR-${m.name}</b><span>${m.main ? 'IMAGING' : i === 5 ? 'SAFE MODE' : 'NOMINAL'}</span><em>000.0°</em>`;
  teleEl.appendChild(li);
  return { m, em: li.querySelector('em') };
});

/* =========================================================
   Platform (SaaS dashboard)
   ========================================================= */
const platform = createPlatform({
  hotspots: HOTSPOTS, sampleField, cells, target: TARGET,
  footDeg: THREE.MathUtils.radToDeg(FOOT), ndviSeries: NDVI_SERIES,
});
const hotLabels = hotTagList;

/* =========================================================
   Loop
   ========================================================= */
let time = 0;
let orbitAngle = 0;
let vel = 0;
let lenis = null;
let master = null;
const clock = new THREE.Clock();
const tmp = new THREE.Vector3();
const tmp2 = new THREE.Vector3();
const tgtW = new THREE.Vector3();
const lookT = new THREE.Vector3();
const satOrbitPos = new THREE.Vector3();
const lockPos = new THREE.Vector3();
const ORIGIN = new THREE.Vector3();
const scr = { x: 0, y: 0, z: 0 };
const pointer = { x: 0, y: 0, sx: 0, sy: 0 };
const easeLock = gsap.parseEase('power2.inOut');

function occluded(p) {
  const C = camera.position;
  tmp2.subVectors(p, C);
  const len = tmp2.length();
  tmp2.divideScalar(len);
  const b = C.dot(tmp2);
  const disc = b * b - (C.lengthSq() - 1);
  if (disc <= 0) return false;
  const t = -b - Math.sqrt(disc);
  return t > 0 && t < len;
}
function project(p, out) {
  tmp.copy(p).project(camera);
  out.x = (tmp.x * 0.5 + 0.5) * window.innerWidth;
  out.y = (-tmp.y * 0.5 + 0.5) * window.innerHeight;
  out.z = tmp.z;
  return out;
}
const setTri = (arr, k, a, b, c) => arr.set([a.x, a.y, a.z, b.x, b.y, b.z, c.x, c.y, c.z], k * 9);

let seenW = window.innerWidth, seenH = window.innerHeight;
window.addEventListener('resize', () => { seenW = window.innerWidth; seenH = window.innerHeight; });
function tick() {
  // catch viewport changes that skip the resize event (monitor switch, fullscreen, zoom)
  if (window.innerWidth !== seenW || window.innerHeight !== seenH) {
    seenW = window.innerWidth; seenH = window.innerHeight;
    window.dispatchEvent(new Event('resize'));
  }
  const dt = Math.min(clock.getDelta(), 0.05);
  time += dt;

  // earth rotation
  const heroRot = LOCK_ROT - 1.5 + time * 0.012;
  earthGroup.rotation.y = lerp(heroRot, LOCK_ROT, S.lock) + S.spin;
  earthGroup.updateMatrixWorld(true);

  // satellite: orbit → parked over target
  orbitPoint(mainMarker.o, mainMarker.phase + time * mainMarker.o.speed, satOrbitPos);
  lockPos.copy(frame(1.3 + S.satOut * 0.1, S.satOut * 0.35, S.satOut * 0.45));
  const sl = easeLock(S.lock);
  satellite.position.lerpVectors(satOrbitPos, lockPos, sl);
  if (satellite.position.length() < 1.25) satellite.position.setLength(1.25);
  tgtW.copy(targetLocal).applyMatrix4(earthGroup.matrixWorld);
  satellite.lookAt(sl > 0.01 ? tgtW : ORIGIN);
  satellite.rotateZ(Math.sin(time * 0.4) * 0.03);

  // beam pyramid + sweep fan
  const sp = satellite.position;
  const cw = cornersLocal.map((c) => c.clone().applyMatrix4(earthGroup.matrixWorld));
  const bp = beam.geometry.attributes.position.array;
  for (let i = 0; i < 4; i++) {
    setTri(bp, i, sp, cw[i], cw[(i + 1) % 4]);
    beamLinePos.set([sp.x, sp.y, sp.z, cw[i].x, cw[i].y, cw[i].z], i * 6);
  }
  const sy = lerp(1, -1, S.sweep);
  const fL = tilePoint(-1, sy, 1.003).applyMatrix4(earthGroup.matrixWorld);
  const fR = tilePoint(1, sy, 1.003).applyMatrix4(earthGroup.matrixWorld);
  setTri(fan.geometry.attributes.position.array, 0, sp, fL, fR);
  beamLinePos.set([sp.x, sp.y, sp.z, fL.x, fL.y, fL.z, sp.x, sp.y, sp.z, fR.x, fR.y, fR.z], 24);
  beam.geometry.attributes.position.needsUpdate = true;
  fan.geometry.attributes.position.needsUpdate = true;
  beamLines.geometry.attributes.position.needsUpdate = true;
  const sweeping = S.sweep > 0.001 && S.sweep < 0.999 ? 1 : 0;
  beam.material.uniforms.uOpacity.value = S.beam;
  fan.material.uniforms.uOpacity.value = S.beam * sweeping;
  beam.material.uniforms.uTime.value = fan.material.uniforms.uTime.value = time;
  beamLines.material.opacity = S.beam * 0.4;
  beam.visible = beamLines.visible = S.beam > 0.001;
  fan.visible = S.beam * sweeping > 0.001;

  // earth uniforms
  const E = earthUniforms;
  E.uTime.value = time;
  E.uCloudOffset.value = cloudUniforms.uOffset.value = time * 0.0012;
  cloudUniforms.uClear.value = S.clear;
  E.uScan.value = S.scan; E.uSweep.value = S.sweep; E.uBand.value = S.band; E.uView.value = S.view;
  E.uAnalyze.value = S.analyze; E.uContour.value = S.contour; E.uDetect.value = S.detect;
  E.uCompare.value = S.compare;
  E.uSplit.value = S.split + Math.sin(time * 0.9) * 0.14 * S.compare;
  E.uHotAmt.value = S.hot;
  colUniforms.uGrow.value = S.columns;
  colUniforms.uTime.value = time;
  columns.visible = S.columns > 0.001;
  orbitMat.opacity = 0.42 * S.orbits;
  orbitGroup.visible = S.orbits > 0.01;

  // camera (+ slow orbit around the tile during detection)
  orbitAngle += dt * 0.16 * S.camOrbit;
  if (S.camOrbit < 0.001) orbitAngle = 0;
  const ang = orbitAngle * Math.min(1, S.camOrbit * 3);
  camera.position.copy(S.cam).sub(N).applyAxisAngle(N, ang).add(N);
  lookT.copy(S.tgt).sub(N).applyAxisAngle(N, ang).add(N);
  const drift = 0.006 * (S.cam.length() > 3 ? 4 : 1);
  camera.position.x += Math.sin(time * 0.31) * drift + pointer.sx * drift * 3;
  camera.position.y += Math.cos(time * 0.27) * drift + pointer.sy * drift * 3;
  if (camera.position.length() < 1.06) camera.position.setLength(1.06);
  camera.lookAt(lookT);
  camera.updateMatrixWorld();

  // post uniforms
  const lv = lenis ? lenis.velocity || 0 : 0;
  vel += (Math.max(-1, Math.min(1, lv / 45)) - vel) * 0.08;
  const P = lens.uniforms;
  P.uTime.value = time; P.uVel.value = vel;
  P.uGlitch.value = S.glitch; P.uPixel.value = S.pixel; P.uDof.value = S.dof;
  P.uSensor.value = S.sensor; P.uFlash.value = S.flash;
  project(tgtW, scr);
  const focusY = S.scan > 0.05 ? 1 - scr.y / window.innerHeight : 0.5;
  P.uFocus.value += (focusY - P.uFocus.value) * 0.1;

  // labels
  for (const l of labels) {
    l.getPos(l.pos);
    let amt;
    if (l.group === 'sat') amt = l === mainMarker.label ? Math.max(S.orbits, (1 - S.hot) * (1 - S.columns) * (1 - S.compare)) : S.orbits;
    else if (l.group === 'hot') amt = clamp01((S.hot - 0.6) * 2.5) * S.hotTags;
    else if (l.group === 'cluster') amt = clamp01((S.columns - 0.6) * 2.5);
    else amt = S.compare;
    project(l.pos, scr);
    const visible = scr.z < 1 && amt > 0.01;
    l.el.style.opacity = visible ? amt : 0;
    l.el.style.transform = `translate3d(${scr.x.toFixed(1)}px, ${scr.y.toFixed(1)}px, 0)`;
    l.back = occluded(l.pos);
    l.sx = scr.x; l.sy = scr.y; l.onScreen = scr.z < 1;
    l.el.classList.toggle('is-back', l.back);
  }
  platform.update(S, time, hotLabels, pointer);
  mainMarker.label.el.classList.toggle('is-hidden-sq', S.lock > 0.6);

  // dial around the planet (hero)
  if (S.dial > 0.01 && !isMobile()) {
    project(ORIGIN, scr);
    const camDist = camera.position.length();
    const rad = (Math.tan(Math.asin(1 / camDist)) / Math.tan(THREE.MathUtils.degToRad(camera.fov) / 2)) * (window.innerHeight / 2);
    const size = rad * 2 * 1.2;
    dial.style.width = dial.style.height = size + 'px';
    dial.style.transform = `translate3d(${scr.x - size / 2}px, ${scr.y - size / 2}px, 0) rotate(${(-earthGroup.rotation.y * 20).toFixed(2)}deg)`;
    dial.style.opacity = S.dial;
    dialSpin.setAttribute('transform', `rotate(${((time * 12) % 360).toFixed(2)})`);
    for (const t of teleRows) {
      const deg = ((((t.m.phase + time * t.m.o.speed) * 57.2958) % 360) + 360) % 360;
      t.em.textContent = deg.toFixed(1).padStart(5, '0') + '°';
    }
  } else dial.style.opacity = 0;

  // readout
  if (S.readout > 0.01) {
    tmp.copy(readoutAnchorLocal).applyMatrix4(earthGroup.matrixWorld);
    project(tmp, scr);
    // docked to the right edge, gently following the tile vertically
    const u = window.UI_SCALE || 1;
    const x = window.innerWidth - readout.offsetWidth - Math.max(16 * u, Math.min(48 * u, window.innerWidth * 0.032)) - 8 * u;
    const y = Math.min(Math.max(scr.y - 40 * u, 120 * u), window.innerHeight - readout.offsetHeight - 60 * u);
    readout.style.transform = `translate3d(${x}px, ${y}px, 0)`;
    readout.style.opacity = S.readout;
    readout.style.visibility = S.readout > 0.001 ? 'visible' : 'hidden';
    const bi = Math.min(11, Math.floor(S.sweep * 12));
    bandBars.forEach((b, i) => {
      const on = i <= bi && S.sweep > 0;
      b.classList.toggle('on', on);
      b.style.height = on ? `${(6 + Math.abs(Math.sin(time * (2 + i * 0.4) + i)) * 22) * (window.UI_SCALE || 1)}px` : `${2 * (window.UI_SCALE || 1)}px`;
    });
    r.band.textContent = S.detect > 0.05 ? 'NBR · B08/B12' : S.analyze > 0.05 ? 'NDVI · B08/B04' : `${BANDS[bi][0]} · ${BANDS[bi][1]} NM`;
    r.ndvi.textContent = (0.81 - S.analyze * 0.27).toFixed(3);
    r.delta.textContent = (-S.analyze * 33.4).toFixed(1) + '%';
    r.area.textContent = Math.round(S.detect * 312);
    r.status.textContent = S.compare > 0.3 ? 'VERIFIED' : S.detect > 0.05 ? 'ALERT' : S.analyze > 0.05 ? 'ANALYZING' : 'ACQUIRING';
    const sp2 = clamp01(S.contour * 0.6 + S.detect * 0.4);
    r.spark.style.strokeDashoffset = sparkLen * (1 - sp2);
    const pi = Math.min(sparkPts.length - 1, Math.round(sp2 * (sparkPts.length - 1)));
    r.dot.setAttribute('cx', sp2 > 0.01 ? sparkPts[pi][0] : -10);
    r.dot.setAttribute('cy', sparkPts[pi][1]);
  } else { readout.style.opacity = 0; readout.style.visibility = 'hidden'; }

  // HUD
  tmp.copy(camera.position);
  earthGroup.worldToLocal(tmp);
  const ll = vecToLatLon(tmp);
  hud.lat.textContent = Math.abs(ll.lat).toFixed(3).padStart(6, '0') + '°' + (ll.lat >= 0 ? 'N' : 'S');
  hud.lon.textContent = Math.abs(ll.lon).toFixed(3).padStart(7, '0') + '°' + (ll.lon >= 0 ? 'E' : 'W');
  hud.alt.textContent = Math.round((camera.position.length() - 1) * 6371).toLocaleString('en-US') + ' KM';
  hud.clock.textContent = new Date().toISOString().slice(11, 19);

  composer.render(dt);
}

/* =========================================================
   Pointer parallax
   ========================================================= */
window.addEventListener('pointermove', (e) => {
  pointer.x = (e.clientX / window.innerWidth) * 2 - 1;
  pointer.y = -((e.clientY / window.innerHeight) * 2 - 1);
});
gsap.ticker.add(() => {
  pointer.sx += (pointer.x - pointer.sx) * 0.04;
  pointer.sy += (pointer.y - pointer.sy) * 0.04;
});

/* =========================================================
   Resize
   ========================================================= */
function onResize() {
  const w = window.innerWidth, h = window.innerHeight;
  camera.aspect = w / h;
  camera.updateProjectionMatrix();
  renderer.setSize(w, h);
  composer.setSize(w, h);
  bloom.setSize(w, h);
  lens.uniforms.uRes.value.set(w * renderer.getPixelRatio(), h * renderer.getPixelRatio());
}
window.addEventListener('resize', () => { onResize(); platform.resize(); if (master) buildTimeline(); });
onResize();

/* =========================================================
   Scroll: Lenis + GSAP master timeline
   ========================================================= */
lenis = new Lenis({ lerp: 0.085, smoothWheel: true });
lenis.on('scroll', ScrollTrigger.update);
gsap.ticker.add((t) => lenis.raf(t * 1000));
gsap.ticker.lagSmoothing(0);
lenis.stop();
window.scrollTo(0, 0);

document.querySelectorAll('a[href^="#"]').forEach((a) =>
  a.addEventListener('click', (e) => {
    const id = a.getAttribute('href');
    if (id.length > 1) { e.preventDefault(); lenis.scrollTo(id, { duration: 2.4 }); }
  })
);

function buildTimeline() {
  const progress = master ? master.scrollTrigger.progress : 0;
  if (master) { master.scrollTrigger.kill(); master.kill(); }

  const vh = window.innerHeight;
  const sec = (id) => document.getElementById(id).offsetTop / vh;
  const hero = sec('hero'), scan = sec('scan'), detect = sec('detect'), pf = sec('platform'), cta = sec('cta');
  const total = (document.documentElement.scrollHeight - vh) / vh;
  const scanLen = detect - scan;
  const st = (scanLen - 1) / 4;

  const H = heroFrame();
  const D = detectFrame();
  const F1 = { cam: frame(1.55, 0.1, -0.8), tgt: frame(1.05, -0.05, 0.55) };
  const F2 = { cam: frame(1.7, 0.05, -0.22), tgt: frame(1.12, -0.13, 0.01) };
  const F3 = { cam: frame(1.42, 0.15, -0.12), tgt: frame(1.0, -0.075, 0.0) };
  const F4 = { cam: frame(1.19, 0.085, -0.19), tgt: frame(1.0, -0.012, 0.01) };
  const F5 = { cam: frame(1.29, 0.0, -0.035), tgt: frame(1.0, -0.014, 0.004) };
  const C = isMobile()
    ? { cam: new THREE.Vector3(0, 1.4, 4.6), tgt: new THREE.Vector3(0, 1.25, 0) }
    : { cam: new THREE.Vector3(0, 1.2, 3.9), tgt: new THREE.Vector3(0, 1.32, 0) };

  S.cam.copy(H.cam); S.tgt.copy(H.tgt);
  Object.assign(S, DEFAULTS);

  master = gsap.timeline({
    defaults: { ease: 'power2.inOut' },
    scrollTrigger: { trigger: document.body, start: 'top top', end: 'bottom bottom', scrub: 1.1 },
  });
  const camTo = (f, at, dur, ease) => {
    master.to(S.cam, { x: f.cam.x, y: f.cam.y, z: f.cam.z, duration: dur, ease }, at);
    master.to(S.tgt, { x: f.tgt.x, y: f.tgt.y, z: f.tgt.z, duration: dur, ease }, at);
  };
  const cut = (at, amt = 0.55) => {
    master.to(S, { pixel: amt, flash: 0.6, duration: 0.12, ease: 'power2.in' }, at - 0.12);
    master.to(S, { pixel: 0, flash: 0, duration: 0.3, ease: 'power2.out' }, at);
  };

  // HERO → horizon
  master.to(S, { dial: 0, duration: 0.45, ease: 'none' }, hero + 0.05);
  camTo(F1, hero + 0.25, 1.45);
  master.to(S, { lock: 1, duration: 1.9, ease: 'power1.inOut' }, hero + 0.25);

  // → descend to the satellite
  camTo(F2, scan - 0.35, 0.95, 'power3.inOut');
  master.to(S, { orbits: 0.3, duration: 0.6 }, scan - 0.2);
  master.to(S, { glitch: 1, duration: 0.15, ease: 'none' }, scan - 0.08);
  master.to(S, { glitch: 0, duration: 0.35, ease: 'none' }, scan + 0.07);
  master.to(S, { clear: 1, duration: 0.5 }, scan);

  // 01 ACQUIRE — push-broom sweep through 12 bands
  master.to(S, { beam: 1, scan: 1, readout: 1, duration: 0.4 }, scan + 0.05);
  master.to(S, { sweep: 1, band: 2, duration: st * 0.95, ease: 'none' }, scan + 0.3);

  // 02 ANALYZE — sensor mode, NDVI isolines, grid
  const a0 = scan + st + 0.1;
  camTo(F3, a0 - 0.1, st * 0.8);
  master.to(S, { band: 1, duration: 0.4 }, a0);
  master.to(S, { sensor: 0.55, duration: 0.35 }, a0);
  master.to(S, { contour: 1, duration: st * 0.6, ease: 'power1.out' }, a0 + 0.1);
  master.to(S, { analyze: 1, duration: st * 0.7, ease: 'power1.inOut' }, a0 + 0.15);
  master.to(S, { sensor: 0, duration: 0.3 }, a0 + st * 0.8);

  // 03 DETECT — cells, 3D columns, orbiting camera
  const d0 = scan + st * 2 + 0.1;
  cut(d0);
  camTo(F4, d0 - 0.1, st * 0.7, 'power3.inOut');
  master.to(S, { beam: 0, contour: 0.25, duration: 0.4 }, d0);
  master.to(S, { detect: 1, duration: st * 0.4, ease: 'power1.in' }, d0 + 0.1);
  master.to(S, { columns: 1, duration: st * 0.55, ease: 'power2.out' }, d0 + 0.3);
  master.to(S, { camOrbit: 1, duration: 0.4 }, d0 + 0.3);
  master.to(S, { dof: 0.85, duration: 0.5 }, d0 + 0.2);

  // 04 VERIFY — true colour, before / after wipe
  const v0 = scan + st * 3 + 0.1;
  cut(v0, 0.4);
  master.to(S, { camOrbit: 0, columns: 0, contour: 0, duration: 0.45 }, v0 - 0.1);
  camTo(F5, v0 - 0.1, st * 0.6, 'power3.inOut');
  master.to(S, { view: 0, dof: 0.5, duration: 0.4 }, v0);
  master.to(S, { satOut: 1, duration: 0.6 }, v0 - 0.2);
  master.to(S, { compare: 1, duration: 0.25 }, v0 + 0.05);
  master.to(S, { split: -0.15, duration: st * 0.45, ease: 'power2.inOut' }, v0 + 0.1);

  // DETECTIONS — pull back to the globe
  cut(detect - 0.05, 0.6);
  camTo(D, detect - 0.15, 1.2, 'power3.inOut');
  master.to(S, { scan: 0, analyze: 0, detect: 0, sweep: 0, readout: 0, clear: 0, compare: 0, dof: 0, view: 1, split: 1, duration: 0.4 }, detect - 0.1);
  master.to(S, { hot: 1, orbits: 0.18, duration: 0.5 }, detect + 0.35);
  master.to(S, { spin: -4.4, duration: cta - detect - 0.2, ease: 'none' }, detect + 0.55);

  // PLATFORM — globe sinks bottom-left, data streams into the dashboard
  const PF1 = isMobile()
    ? { cam: new THREE.Vector3(0, 2.1, 7.4), tgt: new THREE.Vector3(0, 2.1, 0) }
    : { cam: new THREE.Vector3(1.95, 1.2, 6.3), tgt: new THREE.Vector3(1.95, 1.2, 0) };
  const PF2 = isMobile()
    ? { cam: new THREE.Vector3(0, 3.4, 7.4), tgt: new THREE.Vector3(0, 3.4, 0) }
    : { cam: new THREE.Vector3(1.95, 2.9, 6.6), tgt: new THREE.Vector3(1.95, 2.9, 0) };
  camTo(PF1, pf - 0.55, 0.9, 'power3.inOut');
  master.to(S, { hotTags: 0, orbits: 0.12, hot: 0.55, duration: 0.3 }, pf - 0.5);
  master.to(S, { dashIn: 1, duration: 0.9, ease: 'power3.out' }, pf - 0.3);
  master.to(S, { stream: 1, duration: 0.25 }, pf);
  master.to(S, { grow: 1, duration: 0.9, ease: 'none' }, pf);
  master.to(S, { ingest: 1, duration: 1.4, ease: 'power1.inOut' }, pf + 0.3);
  master.to(S, { stream: 0, duration: 0.35 }, pf + 1.35);
  camTo(PF2, pf + 1.3, 0.8);
  master.to(S, { detail: 1, duration: 0.8, ease: 'power2.inOut' }, pf + 2.3);
  cut(cta - 1.0, 0.45);
  master.to(S, { dashOut: 1, duration: 0.35, ease: 'power2.in' }, cta - 1.3);

  // CTA
  camTo(C, cta - 0.6, 1.1, 'power3.inOut');
  master.to(S, { hot: 0.45, orbits: 0.55, duration: 0.8 }, cta - 0.4);

  master.set({}, {}, total);
  master.scrollTrigger.scroll(progress * master.scrollTrigger.end);
}

/* =========================================================
   DOM-side scroll effects
   ========================================================= */
/* ---------- Variant B (?v=b) ---------- */
const VARIANT_B = document.documentElement.classList.contains('v-b');
const ORANGE = [255, 90, 31];

function setupHeroB() {
  // typed scan log, cycling through live hotspots
  const log = document.getElementById('hbLog');
  let hi = 0;
  const type = (txt, from, done) => {
    let k = from;
    const t = setInterval(() => { log.textContent = txt.slice(0, ++k); if (k >= txt.length) { clearInterval(t); done(); } }, 34);
  };
  const next = () => {
    const h = HOTSPOTS[hi++ % HOTSPOTS.length];
    const a = `Scanning ${h.id} · ${h.type}`;
    const b = `${a} → ${h.val} flagged`;
    type(a, 0, () => setTimeout(() => type(b, a.length, () => setTimeout(next, 1900)), 650));
  };
  setTimeout(next, 1600);

  // inline tile: damage spreading cell by cell under a sweeping scan line
  const cv = document.getElementById('hbTile'), ctx = cv.getContext('2d');
  const N = 8, C = cv.width / N;
  const base = Array.from({ length: N * N }, () => Math.random());
  let hit = new Float32Array(N * N), scanX = 0, last = 0;
  const seed = () => { hit = new Float32Array(N * N); hit[3 * N + 2] = 1; hit[4 * N + 2] = 1; };
  seed();
  gsap.ticker.add((t) => {
    if (t - last < 0.05) return;
    last = t;
    scanX = (scanX + 1.6) % (cv.width + 24);
    if (Math.random() < 0.35) {
      const k = (Math.random() * N * N) | 0, x = k % N, y = (k / N) | 0;
      const nb = [[1, 0], [-1, 0], [0, 1], [0, -1]].some(([dx, dy]) => hit[(y + dy) * N + x + dx] > 0.5 && x + dx >= 0 && x + dx < N);
      if (nb) hit[k] = Math.max(hit[k], 0.01);
    }
    let sum = 0;
    for (let i = 0; i < hit.length; i++) { if (hit[i] > 0 && hit[i] < 1) hit[i] = Math.min(1, hit[i] + 0.08); sum += hit[i]; }
    if (sum > N * N * 0.55) seed();
    ctx.fillStyle = '#0b0f0c'; ctx.fillRect(0, 0, cv.width, cv.height);
    for (let y = 0; y < N; y++) for (let x = 0; x < N; x++) {
      const i = y * N + x, h = hit[i];
      const seen = x * C < scanX - 6;
      ctx.fillStyle = h > 0 && seen ? `rgba(${ORANGE},${0.35 + h * 0.65})` : `rgba(160,190,150,${0.08 + base[i] * 0.16})`;
      ctx.fillRect(x * C + 1, y * C + 1, C - 2, C - 2);
    }
    const g = ctx.createLinearGradient(scanX - 18, 0, scanX, 0);
    g.addColorStop(0, 'rgba(255,255,255,0)'); g.addColorStop(1, 'rgba(255,255,255,0.25)');
    ctx.fillStyle = g; ctx.fillRect(scanX - 18, 0, 18, cv.height);
    ctx.fillStyle = '#fff'; ctx.fillRect(scanX, 0, 1.5, cv.height);
  });
}

function setupScanB() {
  const roll = document.getElementById('sbRoll'), name = document.getElementById('sbName');
  const stepsB = [...document.querySelectorAll('.sb-step')], tabs = [...document.querySelectorAll('#sbTabs li')];
  const names = ['Acquire', 'Analyze', 'Detect', 'Verify'];
  const cells = [...document.querySelectorAll('.sb__cells i')];
  let cur = -1;
  return {
    set(idx, p) {
      tabs.forEach((t, i) => { t.style.setProperty('--p', clamp01(p - i)); t.classList.toggle('is-on', i === idx); });
      const lit = Math.round(clamp01(p) * cells.length);
      cells.forEach((c, i) => c.classList.toggle('on', i < lit));
      if (idx === cur) return;
      cur = idx;
      roll.style.transform = `translateY(${-idx * 25}%)`;
      name.textContent = names[idx];
      stepsB.forEach((s, i) => { s.classList.toggle('is-active', i === idx); s.classList.toggle('is-past', i < idx); });
    },
  };
}

function setupDetectB() {
  const grid = document.getElementById('dbGrid'), focusEl = document.getElementById('dbFocus');
  const G = 10;
  const rnd = (s) => () => ((s = Math.imul(s ^ (s >>> 15), 2246822507) + 0x9e3779b9) >>> 0) / 4294967296;
  const pattern = (h, i) => {
    const r = rnd(i * 7919 + 13), m = new Float32Array(G * G), t = h.type.toLowerCase();
    for (let y = 0; y < G; y++) for (let x = 0; x < G; x++) {
      let v = 0;
      if (/forest|slash/.test(t)) {
        const spine = 3 + ((i * 3) % 4);
        if (x === spine && y > 0) v = 1;
        else if (y % 3 === 1 && Math.abs(x - spine) < 2 + ((r() * 4) | 0)) v = 0.85;
      } else if (/desert|soil/.test(t)) {
        v = x / G + r() * 0.55 > 0.85 ? 0.5 + r() * 0.5 : 0;
      } else {
        const cx = 4.5 + (r() - 0.5) * 2, cy = 4.5 + (r() - 0.5) * 2;
        const d = Math.hypot(x - cx, (y - cy) * 1.2) + r() * 1.6;
        v = d < 3.6 ? 1 - d / 5 : 0;
      }
      m[y * G + x] = v;
    }
    return m;
  };
  const tiles = HOTSPOTS.map((h, i) => {
    const li = document.createElement('li');
    li.innerHTML = `<canvas width="40" height="40"></canvas><div><b>${h.id}</b><span>${h.type}</span><em>${h.val}</em></div>`;
    grid.appendChild(li);
    return { li, h, i, ctx: li.querySelector('canvas').getContext('2d'), m: pattern(h, i) };
  });
  const draw = (tile, scan) => {
    const { ctx, m } = tile, c = 4;
    ctx.clearRect(0, 0, 40, 40);
    for (let y = 0; y < G; y++) for (let x = 0; x < G; x++) {
      const v = m[y * G + x], seen = scan < 0 || y <= scan;
      ctx.fillStyle = v > 0 && seen ? `rgba(${ORANGE},${0.35 + v * 0.65})` : 'rgba(255,255,255,0.09)';
      ctx.fillRect(x * c, y * c, c - 1, c - 1);
    }
    if (scan >= 0 && scan < G) { ctx.fillStyle = '#fff'; ctx.fillRect(0, scan * c + c - 1, 40, 1); }
  };
  tiles.forEach((t) => draw(t, -1));
  gsap.fromTo('#dbGrid li', { opacity: 0, y: 10 }, {
    opacity: 1, y: 0, stagger: 0.05, duration: 0.5, ease: 'power3.out',
    scrollTrigger: { trigger: '#detect', start: 'top 0%', toggleActions: 'play none none reverse' },
  });
  let fi = 0, t0 = 0;
  const focus = (k) => {
    tiles.forEach((t) => { t.li.classList.toggle('is-focus', t.i === k); draw(t, -1); });
    hotTagList.forEach((l, j) => l.el.classList.toggle('is-focus', j === k));
    focusEl.textContent = HOTSPOTS[k].id;
  };
  focus(0);
  gsap.ticker.add((time) => {
    if (!t0) t0 = time;
    const e = time - t0;
    if (e > 2.2) { fi = (fi + 1) % tiles.length; t0 = time; focus(fi); return; }
    draw(tiles[fi], Math.min(G, Math.floor(e * 9)));
  });
  tiles.forEach((t) => t.li.addEventListener('mouseenter', () => { fi = t.i; t0 = 0; focus(fi); }));
}

function setupDOM() {
  gsap.to('.hero__content, .hero__meta, .hero__scroll, .vf', {
    opacity: 0, y: -50, ease: 'none',
    scrollTrigger: { trigger: '#hero', start: 'top top', end: '+=45%', scrub: true },
  });
  gsap.utils.toArray('.hero__orbit .fade-up').forEach((el, i) => {
    gsap.fromTo(el, { opacity: 0, y: 50 }, {
      opacity: 1, y: 0, ease: 'power2.out',
      scrollTrigger: { trigger: '.hero__orbit', start: `top ${80 - i * 6}%`, end: `top ${45 - i * 6}%`, scrub: true },
    });
  });
  gsap.to('.hero__orbit', { opacity: 0, ease: 'none', scrollTrigger: { trigger: '.hero__orbit', start: 'top 5%', end: 'top -30%', scrub: true } });
  document.querySelectorAll('[data-count]').forEach((el) => {
    const o = { v: 0 };
    gsap.to(o, {
      v: +el.dataset.count, ease: 'power2.out', duration: 1.6,
      onUpdate: () => (el.textContent = Math.round(o.v)),
      scrollTrigger: { trigger: '.stats', start: 'top 80%', once: true },
    });
  });

  const sb = VARIANT_B ? setupScanB() : null;
  if (VARIANT_B) { setupHeroB(); }
  const steps = gsap.utils.toArray('.step');
  const bars = gsap.utils.toArray('.steps__bars i');
  const n = steps.length;
  ScrollTrigger.create({
    trigger: '#scan', start: 'top top', end: 'bottom bottom',
    onUpdate: (self) => {
      const p = self.progress * n;
      const idx = Math.min(n - 1, Math.floor(p));
      steps.forEach((s, i) => { s.classList.toggle('is-active', i === idx); s.classList.toggle('is-past', i < idx); });
      bars.forEach((b, i) => b.style.setProperty('--p', clamp01(p - i)));
      if (sb) sb.set(idx, p);
    },
  });
  gsap.fromTo('.scan__sticky', { opacity: 0 }, { opacity: 1, ease: 'none', scrollTrigger: { trigger: '#scan', start: 'top 60%', end: 'top 10%', scrub: true } });
  gsap.to('.scan__sticky', { opacity: 0, ease: 'none', scrollTrigger: { trigger: '#scan', start: 'bottom 100%', end: 'bottom 70%', scrub: true } });

  const feed = document.getElementById('feed');
  feed.innerHTML = HOTSPOTS.map((h) => `<li><i></i><b>${h.id}</b><span>${h.type}</span><em>${h.val}</em></li>`).join('');
  gsap.fromTo('.detect__panel', { opacity: 0 }, { opacity: 1, ease: 'none', scrollTrigger: { trigger: '#detect', start: 'top 40%', end: 'top 0%', scrub: true } });
  gsap.to('#feed li', {
    opacity: 1, x: 0, stagger: 0.06, duration: 0.6, ease: 'power3.out',
    scrollTrigger: { trigger: '#detect', start: 'top 0%', toggleActions: 'play none none reverse' },
  });
  if (VARIANT_B) setupDetectB();
  gsap.to('.detect__panel', { opacity: 0, y: -40, ease: 'none', scrollTrigger: { trigger: '#detect', start: 'bottom 95%', end: 'bottom 60%', scrub: true } });

  gsap.fromTo('.cta__inner > *', { opacity: 0, y: 40 }, {
    opacity: 1, y: 0, stagger: 0.12, ease: 'power3.out', duration: 1,
    scrollTrigger: { trigger: '#cta', start: 'top 30%', toggleActions: 'play none none reverse' },
  });
  // ~10 Mha of tree cover lost per year ≈ 0.32 ha every second
  const ctaHa = document.getElementById('ctaHa');
  const t0 = performance.now();
  setInterval(() => { ctaHa.textContent = (((performance.now() - t0) / 1000) * 0.32).toLocaleString('en-US', { minimumFractionDigits: 1, maximumFractionDigits: 1 }); }, 250);

  const pfSteps = gsap.utils.toArray('.pf-steps li');
  ScrollTrigger.create({
    trigger: '#platform', start: 'top top', end: 'bottom bottom',
    onUpdate: (self) => {
      const p = self.progress;
      const idx = p < 0.37 ? 0 : p < 0.67 ? 1 : 2;
      pfSteps.forEach((li, i) => li.classList.toggle('is-active', i === idx));
    },
  });
  gsap.to('.platform__copy', { opacity: 0, y: -30, ease: 'none', scrollTrigger: { trigger: '#platform', start: 'bottom 130%', end: 'bottom 100%', scrub: true } });
  gsap.fromTo('.platform__copy', { opacity: 0, y: 30 }, { opacity: 1, y: 0, ease: 'none', scrollTrigger: { trigger: '#platform', start: 'top 70%', end: 'top 10%', scrub: true } });

  const names = ['ORBIT', 'SCAN', 'DETECT', 'PLATFORM', 'ACCESS'];
  const ids = ['hero', 'scan', 'detect', 'platform', 'cta'];
  const hStage = document.getElementById('hStage');
  const hName = document.getElementById('hStageName');
  const hProg = document.getElementById('hProg');
  ids.forEach((id, i) => ScrollTrigger.create({
    trigger: '#' + id, start: 'top 50%', end: 'bottom 50%',
    onToggle: (self) => { if (self.isActive) { hStage.textContent = '0' + (i + 1); hName.textContent = names[i]; } },
  }));
  ScrollTrigger.create({
    trigger: document.body, start: 'top top', end: 'bottom bottom',
    onUpdate: (self) => { hProg.style.transform = `scaleX(${self.progress})`; document.body.classList.toggle('at-end', self.progress > 0.985); },
  });
}

/* =========================================================
   Boot
   ========================================================= */
function intro() {
  gsap.set('.lines .line > span', { yPercent: 110 });
  gsap.set('.reveal', { opacity: 0, y: 20 });
  gsap.set('.nav, .hud', { opacity: 0 });
  const H = heroFrame();
  const startCam = H.cam.clone().multiplyScalar(1.7).add(new THREE.Vector3(1.5, 0.8, 0));
  let built = false;
  let camIntro, focusIntro;
  const ensureBuilt = () => {
    if (built) return;
    built = true;
    camIntro.progress(1);
    focusIntro.progress(1);
    buildTimeline();
  };
  camIntro = gsap.fromTo(S.cam, { x: startCam.x, y: startCam.y, z: startCam.z }, { x: H.cam.x, y: H.cam.y, z: H.cam.z, duration: 3.2, ease: 'expo.out', onComplete: ensureBuilt });
  // lens pull-focus on boot
  focusIntro = gsap.fromTo(S, { dof: 1.6, pixel: 0.5, dial: 0 }, { dof: 0, pixel: 0, dial: 1, duration: 2.4, ease: 'power3.out' });
  lenis.on('scroll', ensureBuilt);
  gsap.timeline()
    .to('#loader', { opacity: 0, duration: 0.8, ease: 'power2.inOut', onComplete: () => document.getElementById('loader').remove() })
    .fromTo(S, { orbits: 0 }, { orbits: 1, duration: 2.0, ease: 'power2.out' }, 0.8)
    .to('.lines .line > span', { yPercent: 0, duration: 1.4, stagger: 0.1, ease: 'expo.out' }, 0.6)
    .to('.reveal', { opacity: 1, y: 0, duration: 1.2, stagger: 0.08, ease: 'expo.out' }, 0.9)
    .to('.nav, .hud', { opacity: 1, duration: 1.2 }, 1.1)
    .add(() => lenis.start(), 1.4);
}

manager.onLoad = () => {
  setupDOM();
  const H = heroFrame();
  S.cam.copy(H.cam); S.tgt.copy(H.tgt);
  renderer.compile(scene, camera);
  platform.init(dayMap.image, specMap.image);
  gsap.ticker.add(tick);
  setTimeout(intro, 250);
};
