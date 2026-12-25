import * as THREE from 'three';
import { EffectComposer } from 'three/examples/jsm/postprocessing/EffectComposer.js';
import { RenderPass } from 'three/examples/jsm/postprocessing/RenderPass.js';
import { UnrealBloomPass } from 'three/examples/jsm/postprocessing/UnrealBloomPass.js';
import { ShaderPass } from 'three/examples/jsm/postprocessing/ShaderPass.js';
import { OutputPass } from 'three/examples/jsm/postprocessing/OutputPass.js';
import gsap from 'gsap';

export interface WaterfallSceneElements {
  rootEl: HTMLElement;
  webglCanvas: HTMLCanvasElement;
  dropletCanvas: HTMLCanvasElement;
  preloaderEl: HTMLElement;
  loaderBarEl: HTMLElement;
  loaderMetaEl: HTMLElement;
  heroCardEl: HTMLElement;
  heroLine1El: HTMLElement;
  heroLine2El: HTMLElement;
  heroRuleEl: HTMLElement;
  heroKickerEl: HTMLElement;
  heroDeckEl: HTMLElement;
  curtainCardEl: HTMLElement;
  specimenCardEl: HTMLElement;
  sanctuaryPanelEl: HTMLElement;
  sideRailLeftEl: HTMLElement;
  sideRailRightEl: HTMLElement;
  railTrackFillEl: HTMLElement;
  scrubberFillEl: HTMLElement;
  scrubberPlayheadEl: HTMLElement;
  scrubberPctEl: HTMLElement;
  scrollCueEl: HTMLElement;
}

export interface WaterfallSceneCallbacks {
  isInspectorOpen: () => boolean;
  onMonolithClick: (chartIndex: number) => void;
  onActiveSpecimenChange: (chartIndex: number) => void;
  onStationChange: (stationIndex: number) => void;
  onLowPerformance?: () => void;
}

export function hasWebGLSupport(): boolean {
  if (typeof window === 'undefined' || typeof document === 'undefined') {
    return false;
  }
  try {
    const canvas = document.createElement('canvas');
    const gl =
      canvas.getContext('webgl2') ||
      canvas.getContext('webgl');
    if (!gl) return false;
    const ext = gl.getExtension('WEBGL_lose_context');
    ext?.loseContext();
    return true;
  } catch {
    return false;
  }
}

export interface WaterfallSceneController {
  toggleSound: () => boolean;
  toggleShutter: () => boolean;
  setSanctuaryTilt: (tiltRadians: number) => void;
  scrollToProgress: (progress: number) => void;
  dispose: () => void;
}

class CascadeAudio {
  private ctx: AudioContext | null = null;
  private masterGain: GainNode | null = null;
  private roarFilter: BiquadFilterNode | null = null;
  private sprayFilter: BiquadFilterNode | null = null;
  private grottoResonance: BiquadFilterNode | null = null;
  private enabled = false;

  private init(): void {
    if (this.ctx) return;
    const AudioCtx =
      window.AudioContext ||
      (window as unknown as { webkitAudioContext?: typeof AudioContext })
        .webkitAudioContext;
    if (!AudioCtx) return;

    this.ctx = new AudioCtx();
    const sr = this.ctx.sampleRate;
    const len = sr * 4;
    const buf = this.ctx.createBuffer(2, len, sr);
    for (let ch = 0; ch < 2; ch++) {
      const out = buf.getChannelData(ch);
      let b0 = 0;
      let b1 = 0;
      let b2 = 0;
      let b3 = 0;
      let b4 = 0;
      let b5 = 0;
      let b6 = 0;
      for (let i = 0; i < len; i++) {
        const w = Math.random() * 2 - 1;
        b0 = 0.99886 * b0 + w * 0.0555179;
        b1 = 0.99332 * b1 + w * 0.0750759;
        b2 = 0.969 * b2 + w * 0.153852;
        b3 = 0.8665 * b3 + w * 0.3104856;
        b4 = 0.55 * b4 + w * 0.5329522;
        b5 = -0.7616 * b5 - w * 0.016898;
        out[i] = (b0 + b1 + b2 + b3 + b4 + b5 + b6 + w * 0.5362) * 0.045;
        b6 = w * 0.115926;
      }
    }

    const src = this.ctx.createBufferSource();
    src.buffer = buf;
    src.loop = true;

    this.roarFilter = this.ctx.createBiquadFilter();
    this.roarFilter.type = 'lowpass';
    this.roarFilter.frequency.value = 520;
    const roarGain = this.ctx.createGain();
    roarGain.gain.value = 0.82;

    this.sprayFilter = this.ctx.createBiquadFilter();
    this.sprayFilter.type = 'bandpass';
    this.sprayFilter.frequency.value = 2800;
    this.sprayFilter.Q.value = 0.55;
    const sprayGain = this.ctx.createGain();
    sprayGain.gain.value = 0.25;

    this.grottoResonance = this.ctx.createBiquadFilter();
    this.grottoResonance.type = 'bandpass';
    this.grottoResonance.frequency.value = 135;
    this.grottoResonance.Q.value = 4.6;
    const grottoGain = this.ctx.createGain();
    grottoGain.gain.value = 0.4;

    this.masterGain = this.ctx.createGain();
    this.masterGain.gain.value = 0.0001;

    src.connect(this.roarFilter).connect(roarGain).connect(this.masterGain);
    src.connect(this.sprayFilter).connect(sprayGain).connect(this.masterGain);
    src
      .connect(this.grottoResonance)
      .connect(grottoGain)
      .connect(this.masterGain);
    this.masterGain.connect(this.ctx.destination);
    src.start();
  }

  toggle(): boolean {
    if (!this.ctx) this.init();
    if (!this.ctx || !this.masterGain) return false;
    if (this.ctx.state === 'suspended') {
      void this.ctx.resume();
    }
    this.enabled = !this.enabled;
    const now = this.ctx.currentTime;
    this.masterGain.gain.cancelScheduledValues(now);
    this.masterGain.gain.setTargetAtTime(
      this.enabled ? 0.42 : 0.0001,
      now,
      0.28,
    );
    return this.enabled;
  }

  updateDepth(p: number): void {
    if (
      !this.ctx ||
      !this.enabled ||
      !this.roarFilter ||
      !this.sprayFilter ||
      !this.grottoResonance
    ) {
      return;
    }
    const now = this.ctx.currentTime;
    const curtainPeak = Math.exp(-Math.pow((p - 0.26) / 0.08, 2));
    const sanctuaryPeak = Math.exp(-Math.pow((p - 0.94) / 0.14, 2));
    this.roarFilter.frequency.setTargetAtTime(
      Math.max(160, 520 + curtainPeak * 760 + sanctuaryPeak * 280 - p * 260),
      now,
      0.12,
    );
    this.sprayFilter.frequency.setTargetAtTime(
      Math.max(580, 2800 + curtainPeak * 1100 + sanctuaryPeak * 650 - p * 1450),
      now,
      0.12,
    );
    this.grottoResonance.frequency.setTargetAtTime(135 - p * 24, now, 0.15);
  }

  dispose(): void {
    if (this.ctx) {
      void this.ctx.close().catch(() => {});
      this.ctx = null;
      this.masterGain = null;
      this.roarFilter = null;
      this.sprayFilter = null;
      this.grottoResonance = null;
      this.enabled = false;
    }
  }
}

function hash2D(ix: number, iy: number, seed: number): number {
  let n =
    Math.imul(ix, 374761393) +
    Math.imul(iy, 668265263) +
    Math.imul(seed, 1442695041);
  n = (n ^ (n >>> 13)) >>> 0;
  n = Math.imul(n, 1274126177) >>> 0;
  return ((n ^ (n >>> 16)) >>> 0) / 4294967295;
}

function tileableFbm(
  u: number,
  v: number,
  baseFreq: number,
  octaves: number,
  seed: number,
  sx = 1,
  sy = 1,
): number {
  let sum = 0;
  let amp = 0.5;
  let norm = 0;
  let fx = baseFreq * sx;
  let fy = baseFreq * sy;
  for (let o = 0; o < octaves; o++) {
    const px = Math.max(2, Math.round(fx));
    const py = Math.max(2, Math.round(fy));
    const x = (((u * px) % px) + px) % px;
    const y = (((v * py) % py) + py) % py;
    const ix = Math.floor(x);
    const iy = Math.floor(y);
    const tx = x - ix;
    const ty = y - iy;
    const ux = tx * tx * (3 - 2 * tx);
    const uy = ty * ty * (3 - 2 * ty);
    const a = hash2D(ix % px, iy % py, seed + o * 31);
    const b = hash2D((ix + 1) % px, iy % py, seed + o * 31);
    const c = hash2D(ix % px, (iy + 1) % py, seed + o * 31);
    const d = hash2D((ix + 1) % px, (iy + 1) % py, seed + o * 31);
    sum +=
      (a + (b - a) * ux + (c - a) * uy + (a - b - c + d) * ux * uy) * amp;
    norm += amp;
    amp *= 0.5;
    fx *= 2;
    fy *= 2;
  }
  return sum / norm;
}

function tileableRidged(
  u: number,
  v: number,
  baseFreq: number,
  octaves: number,
  seed: number,
  sx = 1,
  sy = 1,
): number {
  let sum = 0;
  let amp = 0.55;
  let norm = 0;
  let weight = 1.0;
  let fx = baseFreq * sx;
  let fy = baseFreq * sy;
  for (let o = 0; o < octaves; o++) {
    const px = Math.max(2, Math.round(fx));
    const py = Math.max(2, Math.round(fy));
    const x = (((u * px) % px) + px) % px;
    const y = (((v * py) % py) + py) % py;
    const ix = Math.floor(x);
    const iy = Math.floor(y);
    const tx = x - ix;
    const ty = y - iy;
    const ux = tx * tx * (3 - 2 * tx);
    const uy = ty * ty * (3 - 2 * ty);
    const a = hash2D(ix % px, iy % py, seed + o * 47);
    const b = hash2D((ix + 1) % px, iy % py, seed + o * 47);
    const c = hash2D(ix % px, (iy + 1) % py, seed + o * 47);
    const d = hash2D((ix + 1) % px, (iy + 1) % py, seed + o * 47);
    const n = a + (b - a) * ux + (c - a) * uy + (a - b - c + d) * ux * uy;
    let r = 1.0 - Math.abs(n * 2.0 - 1.0);
    r = r * r * weight;
    weight = Math.max(0.22, Math.min(1.0, r * 1.7));
    sum += r * amp;
    norm += amp;
    amp *= 0.5;
    fx *= 2;
    fy *= 2;
  }
  return sum / norm;
}

function buildGeologicalAtlas(size = 512, seed = 23, maxAniso = 16) {
  const height = new Float32Array(size * size);
  const dataCanvas = document.createElement('canvas');
  dataCanvas.width = size;
  dataCanvas.height = size;
  const dCtx = dataCanvas.getContext('2d')!;
  const dImg = dCtx.createImageData(size, size);

  for (let y = 0; y < size; y++) {
    const v = y / size;
    for (let x = 0; x < size; x++) {
      const u = x / size;
      const idx = y * size + x;
      const wu = (tileableFbm(u, v, 3, 3, seed + 11, 1, 1) - 0.5) * 0.14;
      const wv = (tileableFbm(u, v, 3, 3, seed + 29, 1, 1) - 0.5) * 0.14;
      const uu = (((u + wu) % 1) + 1) % 1;
      const vv = (((v + wv) % 1) + 1) % 1;

      const rawStrata = tileableRidged(uu, vv, 4, 4, seed + 53, 1, 2.8);
      const terracedStrata =
        Math.floor(rawStrata * 5.0) / 5.0 * 0.38 + rawStrata * 0.62;
      const cleavage = tileableRidged(uu, vv, 5, 4, seed + 79, 2.8, 1);
      const columnar = Math.pow(
        tileableRidged(uu, vv, 8, 3, seed + 97, 3.6, 0.8),
        1.75,
      );
      const sharpCrack = Math.pow(
        tileableRidged(uu, vv, 9, 4, seed + 113, 1.8, 1.8),
        1.95,
      );
      const microGrain = tileableFbm(u, v, 44, 4, seed + 149, 1, 1);
      const seepage = tileableFbm(u, v, 6, 3, seed + 191, 3.6, 1);

      const h = Math.max(
        0,
        Math.min(
          1,
          terracedStrata * 0.34 +
            cleavage * 0.25 +
            columnar * 0.14 +
            (1.0 - sharpCrack * 0.62) * 0.15 +
            microGrain * 0.12,
        ),
      );
      height[idx] = h;

      const ao = Math.max(
        0.09,
        Math.min(1.0, (0.24 + h * 0.82) * (1.0 - sharpCrack * 0.62)),
      );
      const p4 = idx * 4;
      dImg.data[p4] = Math.round(h * 255);
      dImg.data[p4 + 1] = Math.round(
        Math.max(0, Math.min(255, microGrain * 255)),
      );
      dImg.data[p4 + 2] = Math.round(ao * 255);
      dImg.data[p4 + 3] = Math.round(Math.max(0, Math.min(255, seepage * 255)));
    }
  }
  dCtx.putImageData(dImg, 0, 0);

  const normCanvas = document.createElement('canvas');
  normCanvas.width = size;
  normCanvas.height = size;
  const nCtx = normCanvas.getContext('2d')!;
  const nImg = nCtx.createImageData(size, size);
  const getH = (xx: number, yy: number) =>
    height[((yy + size) % size) * size + ((xx + size) % size)];
  const strength = 9.4;
  for (let y = 0; y < size; y++) {
    for (let x = 0; x < size; x++) {
      const tl = getH(x - 1, y - 1);
      const t = getH(x, y - 1);
      const tr = getH(x + 1, y - 1);
      const l = getH(x - 1, y);
      const r = getH(x + 1, y);
      const bl = getH(x - 1, y + 1);
      const b = getH(x, y + 1);
      const br = getH(x + 1, y + 1);
      const dx = tr + 2 * r + br - (tl + 2 * l + bl);
      const dy = bl + 2 * b + br - (tl + 2 * t + tr);
      const nx = -dx * strength;
      const ny = -dy * strength;
      const nz = 1.0;
      const inv = 1.0 / Math.sqrt(nx * nx + ny * ny + nz * nz);
      const p4 = (y * size + x) * 4;
      nImg.data[p4] = Math.round((nx * inv * 0.5 + 0.5) * 255);
      nImg.data[p4 + 1] = Math.round((ny * inv * 0.5 + 0.5) * 255);
      nImg.data[p4 + 2] = Math.round((nz * inv * 0.5 + 0.5) * 255);
      nImg.data[p4 + 3] = 255;
    }
  }
  nCtx.putImageData(nImg, 0, 0);

  const toTex = (c: HTMLCanvasElement) => {
    const tex = new THREE.CanvasTexture(c);
    tex.wrapS = THREE.RepeatWrapping;
    tex.wrapT = THREE.RepeatWrapping;
    tex.anisotropy = Math.min(16, Math.max(4, maxAniso));
    tex.minFilter = THREE.LinearMipmapLinearFilter;
    tex.magFilter = THREE.LinearFilter;
    tex.needsUpdate = true;
    return tex;
  };
  return { dataTex: toTex(dataCanvas), normalTex: toTex(normCanvas) };
}

function buildMistPuffTexture(size = 256): THREE.CanvasTexture {
  const c = document.createElement('canvas');
  c.width = size;
  c.height = size;
  const ctx = c.getContext('2d')!;
  const img = ctx.createImageData(size, size);
  for (let y = 0; y < size; y++) {
    const v = y / size;
    for (let x = 0; x < size; x++) {
      const u = x / size;
      const dx = (u - 0.5) * 2;
      const dy = (v - 0.5) * 2;
      const radial = Math.max(0, 1 - Math.sqrt(dx * dx + dy * dy));
      const n = tileableFbm(u, v, 4, 4, 307, 1, 1);
      const a =
        Math.pow(radial, 1.85) * Math.max(0, Math.min(1, (n - 0.2) * 1.75));
      const p4 = (y * size + x) * 4;
      img.data[p4] = 236;
      img.data[p4 + 1] = 240;
      img.data[p4 + 2] = 242;
      img.data[p4 + 3] = Math.round(a * 255);
    }
  }
  ctx.putImageData(img, 0, 0);
  const tex = new THREE.CanvasTexture(c);
  tex.needsUpdate = true;
  return tex;
}

function buildFernTexture(size = 256): THREE.CanvasTexture {
  const c = document.createElement('canvas');
  c.width = size;
  c.height = size;
  const ctx = c.getContext('2d')!;
  ctx.clearRect(0, 0, size, size);

  ctx.strokeStyle = '#2A3823';
  ctx.lineWidth = 3.2;
  ctx.beginPath();
  ctx.moveTo(size * 0.5, size * 0.96);
  ctx.quadraticCurveTo(size * 0.48, size * 0.5, size * 0.52, size * 0.06);
  ctx.stroke();

  const pairs = 15;
  for (let i = 0; i < pairs; i++) {
    const t = i / (pairs - 1);
    const y = size * (0.88 - t * 0.78);
    const xCenter = size * (0.5 + Math.sin(t * Math.PI) * -0.015);
    const span =
      size * (0.36 * Math.sin(Math.pow(t, 0.75) * Math.PI * 0.92 + 0.14));
    const leafW = Math.max(3.5, (1 - t * 0.55) * 10);

    for (const dir of [-1, 1]) {
      const tipX = xCenter + dir * span;
      const tipY = y - span * (0.28 + t * 0.35);
      const grad = ctx.createLinearGradient(xCenter, y, tipX, tipY);
      grad.addColorStop(0, '#273521');
      grad.addColorStop(0.65, '#3D4F31');
      grad.addColorStop(1, '#526441');
      ctx.fillStyle = grad;
      ctx.beginPath();
      ctx.moveTo(xCenter, y - leafW * 0.45);
      ctx.quadraticCurveTo(
        xCenter + dir * span * 0.55,
        y - leafW * 0.95,
        tipX,
        tipY,
      );
      ctx.quadraticCurveTo(
        xCenter + dir * span * 0.5,
        y + leafW * 0.45,
        xCenter,
        y + leafW * 0.45,
      );
      ctx.closePath();
      ctx.fill();
    }
  }
  const tex = new THREE.CanvasTexture(c);
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.needsUpdate = true;
  return tex;
}

function buildGrassTexture(size = 256): THREE.CanvasTexture {
  const c = document.createElement('canvas');
  c.width = size;
  c.height = size;
  const ctx = c.getContext('2d')!;
  ctx.clearRect(0, 0, size, size);
  const blades = 26;
  for (let i = 0; i < blades; i++) {
    const t = i / (blades - 1);
    const bx = size * (0.2 + t * 0.6 + Math.sin(i * 4.7) * 0.04);
    const lean = (t - 0.5) * size * 0.55 + Math.cos(i * 3.1) * size * 0.1;
    const h = size * (0.48 + ((i * 37) % 10) * 0.046);
    const tipX = bx + lean;
    const tipY = size * 0.96 - h;
    const cpX = bx + lean * 0.35;
    const cpY = size * 0.96 - h * 0.62;
    const grad = ctx.createLinearGradient(bx, size * 0.96, tipX, tipY);
    grad.addColorStop(0, '#1E2A19');
    grad.addColorStop(0.55, i % 4 === 0 ? '#4B5233' : '#354829');
    grad.addColorStop(1, i % 3 === 0 ? '#76744C' : '#566A3E');
    ctx.strokeStyle = grad;
    ctx.lineWidth = 2.6 + (i % 3) * 0.9;
    ctx.lineCap = 'round';
    ctx.beginPath();
    ctx.moveTo(bx, size * 0.98);
    ctx.quadraticCurveTo(cpX, cpY, tipX, tipY);
    ctx.stroke();
  }
  const tex = new THREE.CanvasTexture(c);
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.needsUpdate = true;
  return tex;
}

function buildFlowMapTexture(size = 256): THREE.DataTexture {
  const data = new Uint8Array(size * size * 4);
  for (let y = 0; y < size; y++) {
    const v = y / (size - 1);
    const wz = -10.0 + v * 48.0;
    for (let x = 0; x < size; x++) {
      const u = x / (size - 1);
      const wx = (u - 0.5) * 44.0;
      const dx = wx;
      const dz = wz - 1.5;
      const d = Math.max(Math.hypot(dx, dz), 0.35);
      const radialW = Math.exp(-d * 0.16);
      let vx = (dx / d) * radialW * 1.45;
      let vz = (dz / d) * radialW * 1.45 + 1.25;
      const meander = Math.cos(wz * 0.105) * 0.65;
      const eddy = (tileableFbm(u, v, 6, 3, 419, 1, 1) - 0.5) * 0.55;
      vx += meander * (1.0 - radialW * 0.5) + eddy;
      vz += 0.55 + (tileableFbm(u, v, 5, 2, 521, 1, 1) - 0.5) * 0.35;
      const len = Math.hypot(vx, vz) || 1;
      const nx = (vx / len) * 0.5 + 0.5;
      const nz = (vz / len) * 0.5 + 0.5;
      const speed = Math.min(1, len / 2.8);
      const p4 = (y * size + x) * 4;
      data[p4] = Math.round(Math.max(0, Math.min(255, nx * 255)));
      data[p4 + 1] = Math.round(Math.max(0, Math.min(255, nz * 255)));
      data[p4 + 2] = Math.round(speed * 255);
      data[p4 + 3] = 255;
    }
  }
  const tex = new THREE.DataTexture(data, size, size, THREE.RGBAFormat);
  tex.wrapS = THREE.ClampToEdgeWrapping;
  tex.wrapT = THREE.ClampToEdgeWrapping;
  tex.minFilter = THREE.LinearFilter;
  tex.magFilter = THREE.LinearFilter;
  tex.needsUpdate = true;
  return tex;
}

function buildPineFoliageTexture(size = 256): THREE.CanvasTexture {
  const c = document.createElement('canvas');
  c.width = size;
  c.height = size;
  const ctx = c.getContext('2d')!;
  ctx.clearRect(0, 0, size, size);

  // Woody central twig
  ctx.strokeStyle = '#2B2219';
  ctx.lineWidth = 4.2;
  ctx.lineCap = 'round';
  ctx.beginPath();
  ctx.moveTo(size * 0.5, size * 0.96);
  ctx.quadraticCurveTo(size * 0.49, size * 0.52, size * 0.5, size * 0.08);
  ctx.stroke();

  // Recursive-style pine bough sprigs + crisp needles for alpha-masked canopy cards
  const boughs = 11;
  for (let i = 0; i < boughs; i++) {
    const t = i / (boughs - 1);
    const by = size * (0.88 - t * 0.74);
    const span = size * (0.42 * (1 - t * 0.58));
    for (const dir of [-1, 1]) {
      const tipX = size * 0.5 + dir * span;
      const tipY = by - span * (0.38 + t * 0.22);
      ctx.strokeStyle = '#222F1C';
      ctx.lineWidth = 2.6 - t * 1.1;
      ctx.beginPath();
      ctx.moveTo(size * 0.5, by);
      ctx.lineTo(tipX, tipY);
      ctx.stroke();

      const needles = 14;
      for (let n = 0; n < needles; n++) {
        const nt = (n + 0.5) / needles;
        const nx = size * 0.5 + dir * span * nt;
        const ny = by + (tipY - by) * nt;
        const nLen = (11 + ((i * 7 + n * 13) % 9)) * (1 - t * 0.35);
        for (const s of [-1, 1]) {
          const ang =
            Math.atan2(tipY - by, tipX - size * 0.5) + s * (0.55 + (n % 3) * 0.14);
          ctx.strokeStyle =
            (i + n) % 3 === 0
              ? '#495E38'
              : (i + n) % 2 === 0
                ? '#2F4426'
                : '#1F311A';
          ctx.lineWidth = 2.2;
          ctx.beginPath();
          ctx.moveTo(nx, ny);
          ctx.lineTo(nx + Math.cos(ang) * nLen, ny + Math.sin(ang) * nLen);
          ctx.stroke();
        }
      }
    }
  }
  const tex = new THREE.CanvasTexture(c);
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.needsUpdate = true;
  return tex;
}

function buildBlossomClusterTexture(size = 256): THREE.CanvasTexture {
  const c = document.createElement('canvas');
  c.width = size;
  c.height = size;
  const ctx = c.getContext('2d')!;
  ctx.clearRect(0, 0, size, size);

  // Delicate dark cherry branchlet + side twigs
  ctx.strokeStyle = '#2a1f1c';
  ctx.lineWidth = 2.6;
  ctx.lineCap = 'round';
  ctx.beginPath();
  ctx.moveTo(size * 0.5, size * 0.94);
  ctx.quadraticCurveTo(size * 0.45, size * 0.56, size * 0.53, size * 0.16);
  ctx.stroke();
  ctx.lineWidth = 1.8;
  ctx.beginPath();
  ctx.moveTo(size * 0.48, size * 0.68);
  ctx.lineTo(size * 0.24, size * 0.46);
  ctx.moveTo(size * 0.50, size * 0.54);
  ctx.lineTo(size * 0.76, size * 0.36);
  ctx.stroke();

  const drawFlower = (cx: number, cy: number, r: number, rot: number, tint: number) => {
    ctx.save();
    ctx.translate(cx, cy);
    ctx.rotate(rot);
    for (let p = 0; p < 5; p++) {
      ctx.save();
      ctx.rotate((p * Math.PI * 2) / 5);
      const grad = ctx.createRadialGradient(0, -r * 0.3, r * 0.05, 0, -r * 0.52, r * 0.88);
      if (tint > 0.5) {
        grad.addColorStop(0, 'rgba(232, 188, 198, 0.96)');
        grad.addColorStop(0.5, 'rgba(248, 232, 236, 0.94)');
        grad.addColorStop(1, 'rgba(255, 250, 251, 0.82)');
      } else {
        grad.addColorStop(0, 'rgba(222, 170, 186, 0.96)');
        grad.addColorStop(0.5, 'rgba(244, 218, 226, 0.92)');
        grad.addColorStop(1, 'rgba(252, 244, 246, 0.80)');
      }
      ctx.fillStyle = grad;
      ctx.beginPath();
      ctx.moveTo(0, 0);
      ctx.bezierCurveTo(-r * 0.4, -r * 0.24, -r * 0.44, -r * 0.84, -r * 0.06, -r * 0.95);
      ctx.lineTo(0, -r * 0.82);
      ctx.lineTo(r * 0.06, -r * 0.95);
      ctx.bezierCurveTo(r * 0.44, -r * 0.84, r * 0.4, -r * 0.24, 0, 0);
      ctx.closePath();
      ctx.fill();
      ctx.restore();
    }
    const core = ctx.createRadialGradient(0, 0, 0, 0, 0, r * 0.24);
    core.addColorStop(0, 'rgba(242, 204, 134, 0.95)');
    core.addColorStop(0.65, 'rgba(196, 118, 136, 0.78)');
    core.addColorStop(1, 'rgba(196, 118, 136, 0.0)');
    ctx.fillStyle = core;
    ctx.beginPath();
    ctx.arc(0, 0, r * 0.24, 0, Math.PI * 2);
    ctx.fill();
    ctx.restore();
  };

  // Airy, natural asymmetrical spray with breathing room around petals
  const cluster = [
    [0.52, 0.21, 0.125, 0.3, 0.9],
    [0.34, 0.34, 0.115, 1.1, 0.4],
    [0.72, 0.33, 0.12, 1.7, 0.8],
    [0.48, 0.44, 0.13, 2.3, 0.9],
    [0.24, 0.49, 0.105, 0.5, 0.3],
    [0.64, 0.54, 0.115, 1.4, 0.7],
    [0.40, 0.64, 0.11, 2.7, 0.5],
    [0.58, 0.74, 0.10, 0.8, 0.8],
  ];
  for (const [fx, fy, fr, rot, tint] of cluster) {
    drawFlower(size * fx, size * fy, size * fr, rot, tint);
  }

  const tex = new THREE.CanvasTexture(c);
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.needsUpdate = true;
  return tex;
}

function buildLanternHaloTexture(size = 128): THREE.CanvasTexture {
  const c = document.createElement('canvas');
  c.width = size;
  c.height = size;
  const ctx = c.getContext('2d')!;
  const half = size * 0.5;
  const g = ctx.createRadialGradient(half, half, 0, half, half, half);
  g.addColorStop(0.0, 'rgba(255, 240, 200, 0.96)');
  g.addColorStop(0.18, 'rgba(255, 198, 122, 0.65)');
  g.addColorStop(0.48, 'rgba(245, 152, 74, 0.22)');
  g.addColorStop(1.0, 'rgba(220, 118, 42, 0.0)');
  ctx.fillStyle = g;
  ctx.fillRect(0, 0, size, size);
  const tex = new THREE.CanvasTexture(c);
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.needsUpdate = true;
  return tex;
}

const GLSL_NOISE = /* glsl */ `
  float hash21(vec2 p) {
    p = fract(p * vec2(234.34, 435.345));
    p += dot(p, p + 34.23);
    return fract(p.x * p.y);
  }
  float vnoise(vec2 p) {
    vec2 i = floor(p);
    vec2 f = fract(p);
    vec2 u = f * f * (3.0 - 2.0 * f);
    return mix(
      mix(hash21(i), hash21(i + vec2(1.0, 0.0)), u.x),
      mix(hash21(i + vec2(0.0, 1.0)), hash21(i + vec2(1.0, 1.0)), u.x),
      u.y
    );
  }
  float fbm5(vec2 p) {
    float v = 0.0, a = 0.5;
    mat2 rot = mat2(0.8, 0.6, -0.6, 0.8);
    for (int i = 0; i < 5; i++) {
      v += a * vnoise(p);
      p = rot * p * 2.03 + vec2(17.1, 31.7);
      a *= 0.5;
    }
    return v;
  }
  float flowFbm(vec2 p) {
    float v = 0.0, a = 0.52;
    for (int i = 0; i < 5; i++) {
      v += a * vnoise(p);
      p = p * vec2(2.14, 1.44) + vec2(13.7, 7.3);
      a *= 0.5;
    }
    return v;
  }
  vec3 safeNorm(vec3 v) {
    return v / max(length(v), 0.0001);
  }
  float causticPattern(vec2 uv, float t) {
    vec2 p1 = uv * 4.4 + vec2(t * 0.26, -t * 0.38);
    vec2 p2 = uv * 6.1 + vec2(-t * 0.32, t * 0.21);
    float w1 = 1.0 - abs(vnoise(p1 + vec2(vnoise(p2) * 1.15)) * 2.0 - 1.0);
    float w2 = 1.0 - abs(vnoise(p2 * 1.25 - vec2(vnoise(p1) * 1.05)) * 2.0 - 1.0);
    float web = clamp(w1 * w2 * 1.35, 0.0001, 1.0);
    return pow(web, 5.2);
  }
`;

const TRIPLANAR_ROCK_VERT = /* glsl */ `
  uniform sampler2D uDataTex;
  uniform float uScale;
  uniform float uDispStrength;
  varying vec3 vWorldPos;
  varying vec3 vWorldNormal;
  void main() {
    vec4 wp0 = modelMatrix * vec4(position, 1.0);
    vec3 wn = normalize(mat3(modelMatrix) * normal);
    if (uDispStrength > 0.001) {
      vec3 wBlend = pow(max(abs(wn), vec3(0.0001)), vec3(4.0));
      wBlend /= max(wBlend.x + wBlend.y + wBlend.z, 0.0001);
      vec3 p = wp0.xyz * uScale;
      float h =
        texture2D(uDataTex, p.zy).r * wBlend.x +
        texture2D(uDataTex, p.xz).r * wBlend.y +
        texture2D(uDataTex, p.xy).r * wBlend.z;
      wp0.xyz += wn * ((h - 0.5) * uDispStrength);
    }
    vWorldPos = wp0.xyz;
    vWorldNormal = wn;
    gl_Position = projectionMatrix * viewMatrix * wp0;
  }
`;

const TRIPLANAR_ROCK_FRAG = /* glsl */ `
  uniform sampler2D uDataTex;
  uniform sampler2D uNormTex;
  uniform float uTime;
  uniform float uScale;
  uniform float uMossStrength;
  uniform float uWetBase;
  uniform float uCausticStrength;
  uniform float uStrataStrength;
  uniform float uCavernMode;
  uniform vec3 uFogColor;
  uniform float uFogDensity;

  varying vec3 vWorldPos;
  varying vec3 vWorldNormal;

  ${GLSL_NOISE}

  vec4 sampleTriplanar(sampler2D tex, vec3 p, vec3 blend) {
    vec4 cx = texture2D(tex, p.zy);
    vec4 cy = texture2D(tex, p.xz);
    vec4 cz = texture2D(tex, p.xy);
    return cx * blend.x + cy * blend.y + cz * blend.z;
  }

  vec3 sampleTriplanarNormal(sampler2D normTex, vec3 p, vec3 n, vec3 blend, float relief) {
    vec3 tx = texture2D(normTex, p.zy).xyz * 2.0 - 1.0;
    vec3 ty = texture2D(normTex, p.xz).xyz * 2.0 - 1.0;
    vec3 tz = texture2D(normTex, p.xy).xyz * 2.0 - 1.0;
    vec3 nx = vec3(n.x, tx.y * relief + n.y, tx.x * relief + n.z);
    vec3 ny = vec3(ty.x * relief + n.x, n.y, ty.y * relief + n.z);
    vec3 nz = vec3(tz.x * relief + n.x, tz.y * relief + n.y, n.z);
    return safeNorm(nx * blend.x + ny * blend.y + nz * blend.z);
  }

  void main() {
    vec3 baseN = safeNorm(vWorldNormal);
    vec3 blend = pow(max(abs(baseN), vec3(0.0001)), vec3(5.6));
    blend /= max(blend.x + blend.y + blend.z, 0.0001);

    vec3 pMacro  = vWorldPos * uScale;
    vec3 pMicro  = vWorldPos * (uScale * 3.85);
    vec3 pDetail = vWorldPos * (uScale * 9.8);

    vec4 dMacro  = sampleTriplanar(uDataTex, pMacro, blend);
    vec4 dMicro  = sampleTriplanar(uDataTex, pMicro, blend);
    vec4 dDetail = sampleTriplanar(uDataTex, pDetail, blend);

    float rockH   = dMacro.r * 0.52 + dMicro.r * 0.32 + dDetail.r * 0.16;
    float grain   = dMacro.g * 0.28 + dMicro.g * 0.42 + dDetail.g * 0.30;
    float aoRaw   = dMacro.b * (0.48 + 0.34 * dMicro.b + 0.18 * dDetail.b);
    float gorgeAO = mix(0.68, 1.0, smoothstep(-4.4, 5.2, vWorldPos.y));
    float ao      = pow(clamp(aoRaw * gorgeAO, 0.04, 1.0), 1.48);
    float seepage = dMacro.a;

    vec3 nMacro  = sampleTriplanarNormal(uNormTex, pMacro, baseN, blend, 1.46);
    vec3 nMicro  = sampleTriplanarNormal(uNormTex, pMicro, baseN, blend, 1.24);
    vec3 nDetail = sampleTriplanarNormal(uNormTex, pDetail, baseN, blend, 0.82);
    vec3 N = safeNorm(mix(mix(nMacro, nMicro, 0.46), nDetail, 0.28));

    vec3 darkBasalt   = vec3(0.011, 0.015, 0.018);
    vec3 midVolcanic  = vec3(0.056, 0.066, 0.072);
    vec3 paleTuff     = vec3(0.168, 0.178, 0.176);
    vec3 warmIronBand = vec3(0.118, 0.088, 0.058);
    vec3 wetGravel    = vec3(0.044, 0.046, 0.043);

    vec3 albedo = mix(darkBasalt, midVolcanic, smoothstep(0.12, 0.68, rockH));
    albedo = mix(albedo, paleTuff, smoothstep(0.58, 0.90, rockH * 0.64 + grain * 0.52) * 0.60);

    float strataPhase = vWorldPos.y * 1.15 + dMacro.r * 3.8 + fbm5(vWorldPos.xz * 0.16) * 2.5;
    float strataWave = sin(strataPhase) * 0.5 + 0.5;
    float strataBand = smoothstep(0.54, 0.86, strataWave) * uStrataStrength;
    float strataGroove = (1.0 - smoothstep(0.06, 0.26, strataWave)) * uStrataStrength;
    albedo = mix(albedo, warmIronBand, strataBand * 0.34);
    albedo *= (1.0 - strataGroove * 0.36);

    float extMask = 1.0 - uCavernMode;
    float bankZone = smoothstep(-4.65, -4.15, vWorldPos.y) * (1.0 - smoothstep(-3.45, -2.55, vWorldPos.y)) * smoothstep(0.32, 0.78, baseN.y) * extMask;
    float pebbleTex = fbm5(vWorldPos.xz * 2.8) * 0.5 + vnoise(vWorldPos.xz * 12.5) * 0.5;
    albedo = mix(albedo, mix(darkBasalt, wetGravel * (0.7 + 0.75 * pebbleTex), pebbleTex), bankZone * 0.65);

    float upward = smoothstep(0.28, 0.74, N.y) * smoothstep(0.16, 0.60, baseN.y);
    float mossPatch = smoothstep(0.26, 0.74, fbm5(vWorldPos.xz * 0.22 + vec2(vWorldPos.y * 0.12, -vWorldPos.y * 0.08)));
    float fineMoss = fbm5(vWorldPos.xz * 1.65 + vWorldPos.y * 0.45);
    float creviceBreak = smoothstep(0.22, 0.64, rockH * 0.62 + ao * 0.56);
    float throatDry = smoothstep(4.6, 8.2, length(vWorldPos.xz - vec2(0.0, 0.6)));
    float aboveWater = smoothstep(-3.85, -2.55, vWorldPos.y);
    float belowAlpine = 1.0 - smoothstep(13.5, 22.0, vWorldPos.y);
    float mossMask = clamp(upward * (0.48 + 0.68 * mossPatch) * creviceBreak * aboveWater * belowAlpine * mix(0.35 + 0.65 * throatDry, 1.0, uCavernMode) * uMossStrength, 0.0, 0.90);

    vec3 deepMoss   = vec3(0.014, 0.038, 0.011);
    vec3 freshMoss  = vec3(0.058, 0.108, 0.028);
    vec3 oliveTurf  = vec3(0.088, 0.102, 0.034);
    vec3 paleLichen = vec3(0.128, 0.148, 0.078);
    vec3 mossCol = mix(deepMoss, freshMoss, smoothstep(0.22, 0.78, grain * 0.50 + fineMoss * 0.60));
    mossCol = mix(mossCol, oliveTurf, smoothstep(0.52, 0.88, mossPatch * 0.60 + fineMoss * 0.50) * 0.54);
    mossCol = mix(mossCol, paleLichen, smoothstep(0.74, 0.94, grain) * 0.30);
    mossCol *= (0.68 + 0.58 * fineMoss);
    albedo = mix(albedo, mossCol, mossMask);

    // Alpine ridge granite & sunlit frost dusting on high mountain peaks
    float alpineElev = smoothstep(11.5, 22.5, vWorldPos.y) * extMask;
    float alpineSlope = smoothstep(0.30, 0.74, N.y) * smoothstep(0.25, 0.82, rockH * 0.65 + grain * 0.55);
    vec3 alpineGranite = vec3(0.20, 0.22, 0.23);
    vec3 alpineFrost   = vec3(0.46, 0.50, 0.52);
    albedo = mix(albedo, alpineGranite, alpineElev * (1.0 - alpineSlope) * 0.38);
    albedo = mix(albedo, alpineFrost, alpineElev * alpineSlope * 0.56);

    float waterLineWet = 1.0 - smoothstep(-4.35, -3.15, vWorldPos.y);
    float sprayWet = (1.0 - smoothstep(3.2, 11.2, length(vWorldPos.xz - vec2(0.0, 1.4)))) * (1.0 - smoothstep(2.0, 7.5, vWorldPos.y));
    float streakWet = smoothstep(0.48, 0.80, seepage) * (1.0 - smoothstep(0.45, 0.85, baseN.y));
    float wetness = clamp(uWetBase + waterLineWet * 0.84 + sprayWet * 0.56 + streakWet * 0.42, 0.0, 1.0);
    wetness *= (1.0 - mossMask * 0.78);

    albedo *= mix(1.0, 0.44, wetness);
    albedo *= (0.36 + 0.64 * ao);

    vec3 viewDir = safeNorm(cameraPosition - vWorldPos);
    vec3 sunDir = normalize(vec3(0.46, 0.74, 0.48));
    vec3 fillDir = normalize(vec3(-0.52, 0.58, 0.62));
    vec3 skyDir = normalize(vec3(0.0, 1.0, 0.12));

    float NdotL = max(dot(N, sunDir), 0.0);
    float NdotFill = max(dot(N, fillDir), 0.0);
    float skyBounce = clamp(dot(N, skyDir) * 0.5 + 0.5, 0.0, 1.0);

    float extLight = 1.0 - uCavernMode * 0.78;
    // Analytical soft canyon self-shadowing (penumbra under overhanging ledges and deep walls)
    float softCanyonShadow =
      smoothstep(-0.12, 0.34, dot(baseN, sunDir)) *
      mix(0.46, 1.0, smoothstep(-3.8, 7.5, vWorldPos.y + vWorldPos.x * 0.22));
    float shadowMask = mix(1.0, softCanyonShadow, extLight);

    vec3 sunCol = vec3(1.12, 1.04, 0.94);
    vec3 skyCol = vec3(0.38, 0.47, 0.54);
    vec3 mistBounce = vec3(0.24, 0.31, 0.35);

    vec3 lit = albedo * (
      skyCol * (0.24 + 0.54 * skyBounce) * ao * extLight +
      sunCol * NdotL * shadowMask * 1.64 * extLight +
      mistBounce * NdotFill * 0.46 * extLight
    );

    vec3 lights[4];
    lights[0] = vec3(0.0, 4.5, -5.5);
    lights[1] = vec3(0.0, 6.2, -19.5);
    lights[2] = vec3(0.0, 6.2, -35.5);
    lights[3] = vec3(0.0, 9.5, -56.5);

    vec3 lCols[4];
    lCols[0] = vec3(0.76, 0.82, 0.84) * 2.4;
    lCols[1] = vec3(0.66, 0.78, 0.74) * 3.4;
    lCols[2] = vec3(0.64, 0.76, 0.80) * 3.4;
    lCols[3] = vec3(0.92, 0.90, 0.85) * 6.5;

    float shininess = mix(18.0, 128.0, wetness);

    vec3 halfSun = safeNorm(sunDir + viewDir);
    float specSun = pow(max(dot(N, halfSun), 0.0001), shininess) * (0.03 + wetness * 0.38) * extLight;
    vec3 halfSky = safeNorm(skyDir + viewDir);
    float specSky = pow(max(dot(N, halfSky), 0.0001), mix(10.0, 48.0, wetness)) * (wetness * 0.18) * extLight;
    lit += sunCol * specSun + skyCol * specSky;

    for (int i = 0; i < 4; i++) {
      vec3 toL = lights[i] - vWorldPos;
      float d2 = max(dot(toL, toL), 4.0);
      vec3 L = safeNorm(toL);
      float atten = 1.0 / (1.0 + d2 * 0.042);
      float diff = max(dot(N, L), 0.0);
      vec3 H = safeNorm(L + viewDir);
      float spec = pow(max(dot(N, H), 0.0001), shininess) * (0.03 + wetness * 0.24);
      lit += (albedo * diff * 2.2 + vec3(0.55, 0.65, 0.68) * spec) * lCols[i] * atten * (0.16 + 0.84 * uCavernMode);
    }

    float extLine = smoothstep(-4.48, -4.18, vWorldPos.y) * (1.0 - smoothstep(-3.98, -3.45, vWorldPos.y));
    float cavLine = smoothstep(-4.40, -3.70, vWorldPos.y) * (1.0 - smoothstep(-3.20, -1.60, vWorldPos.y));
    float waterlineBand = mix(extLine * 0.35, cavLine, uCavernMode);
    float caustics = causticPattern(vWorldPos.xz * 0.35 + vWorldPos.y * 0.18, uTime);
    lit += vec3(0.42, 0.56, 0.56) * caustics * waterlineBand * uCausticStrength * 0.44;

    float fresnel = pow(clamp(1.0 - max(dot(N, viewDir), 0.0), 0.0001, 1.0), 3.4);
    float ridgeRim = fresnel * smoothstep(4.5, 18.0, vWorldPos.y) * extLight;
    lit += mix(skyCol, uFogColor, 0.62) * fresnel * (0.04 + wetness * 0.18);
    lit += vec3(0.62, 0.69, 0.72) * ridgeRim * 0.24;

    float dist = max(length(cameraPosition - vWorldPos), 0.001);
    float heightClear = 1.0 - smoothstep(7.0, 26.0, vWorldPos.y) * 0.34 * extLight;
    float fogFactor = 1.0 - exp(-pow(dist * uFogDensity * heightClear, 1.42));
    float valleyHaze = smoothstep(32.0, 118.0, dist) * (0.14 * heightClear) * extLight;
    vec3 finalCol = mix(lit, uFogColor, clamp(fogFactor + valleyHaze, 0.0, 0.86));

    gl_FragColor = vec4(clamp(finalCol, 0.0, 3.5), 1.0);
  }
`;

const SKY_VERT = /* glsl */ `
  varying vec3 vDir;
  void main() {
    vDir = normalize(position);
    gl_Position = projectionMatrix * viewMatrix * modelMatrix * vec4(position, 1.0);
  }
`;

const SKY_FRAG = /* glsl */ `
  uniform float uInterior;
  uniform float uTime;
  varying vec3 vDir;
  ${GLSL_NOISE}
  void main() {
    float h = clamp(vDir.y * 0.5 + 0.5, 0.0, 1.0);
    vec3 zenith  = vec3(0.11, 0.15, 0.19);
    vec3 midSky  = vec3(0.25, 0.31, 0.35);
    vec3 horizon = vec3(0.45, 0.48, 0.49);

    vec3 sky = mix(horizon, midSky, smoothstep(0.48, 0.69, h));
    sky = mix(sky, zenith, smoothstep(0.67, 0.96, h));

    vec2 cUv = vDir.xz / max(vDir.y + 0.30, 0.14) * 1.15 + vec2(uTime * 0.011, uTime * 0.004);
    float c1 = fbm5(cUv);
    float c2 = fbm5(cUv * 2.5 + vec2(3.8, -1.9));
    float clouds = smoothstep(0.40, 0.82, c1 * 0.68 + c2 * 0.32) * smoothstep(0.46, 0.78, h);
    sky = mix(sky, vec3(0.56, 0.59, 0.60), clouds * 0.45);

    float sunGlow = pow(max(dot(vDir, normalize(vec3(0.22, 0.34, -0.91))), 0.0001), 7.0);
    sky += vec3(0.18, 0.16, 0.13) * sunGlow;

    vec3 cavernDark = vec3(0.012, 0.020, 0.025);
    gl_FragColor = vec4(mix(sky, cavernDark, uInterior), 1.0);
  }
`;

const WATERFALL_VERT = /* glsl */ `
  uniform float uTime;
  uniform float uArchDepth;
  uniform float uSeed;
  varying vec2 vUv;
  varying vec3 vWorldPos;
  varying vec3 vNormal;

  void main() {
    vUv = uv;
    vec3 pos = position;
    float fall = max(1.0 - uv.y, 0.0001);

    float lipRoll = smoothstep(0.0, 0.15, fall);
    float ballistic = sin(pow(fall, 0.56) * 1.5707) * uArchDepth;
    pos.z += ballistic - (1.0 - lipRoll) * 1.48;
    pos.y -= (1.0 - lipRoll) * 0.30;

    // Pronounced sculpted chute channels split by lip rocks
    float lipRock =
      sin(uv.x * 11.2 + uSeed * 1.3) * 0.28 +
      cos(uv.x * 23.0 - uSeed * 1.9) * 0.14 +
      sin(uv.x * 37.5 + uSeed * 0.7) * 0.06;
    pos.z += lipRock * smoothstep(0.0, 0.34, fall);

    float surgeA = sin(fall * 14.5 - uTime * 6.4 + uv.x * 8.4 + uSeed) * 0.14;
    float surgeB = cos(fall * 27.0 - uTime * 10.2 - uv.x * 13.8 + uSeed * 2.1) * 0.075;
    pos.z += (surgeA + surgeB) * smoothstep(0.05, 0.92, fall);
    pos.x *= 1.0 + pow(fall, 1.80) * 0.15;

    vec4 wp = modelMatrix * vec4(pos, 1.0);
    vWorldPos = wp.xyz;
    vNormal = normalize(mat3(modelMatrix) * normal);
    gl_Position = projectionMatrix * viewMatrix * wp;
  }
`;

const WATERFALL_FRAG = /* glsl */ `
  uniform float uTime;
  uniform float uOpacity;
  uniform float uBacklit;
  uniform float uSeed;
  uniform float uIsRivulets;
  uniform float uCrispShutter;
  varying vec2 vUv;
  varying vec3 vWorldPos;
  varying vec3 vNormal;
  ${GLSL_NOISE}

  float evalFallFlow(vec2 uv, float fall, float stretchY, float sway, float t) {
    float tau = pow(max(fall, 0.002), 0.70) * 1.54;
    float wX = (flowFbm(vec2(uv.x * 8.2 + uSeed * 0.9, tau * 1.18 - t * 1.22)) - 0.5) * (0.040 + fall * 0.062);
    float wT = (flowFbm(vec2(uv.x * 12.5 - uSeed * 1.3, tau * 1.44 - t * 1.46)) - 0.5) * (0.14 + fall * 0.22);
    float ux = uv.x + sway + wX;
    float ut = tau + wT;

    // Distinct vertical braided water chutes & fine high-speed strands
    float coreChutes = flowFbm(vec2(ux * 14.5 + uSeed, ut * (stretchY * 0.72) - t * 1.02));
    float braidedRibbons = pow(clamp(1.0 - abs(vnoise(vec2(ux * 22.0 + uSeed * 1.4, ut * (stretchY * 0.92) - t * 1.35)) * 2.0 - 1.0), 0.0001, 1.0), 1.85);
    float plumes = flowFbm(vec2((ux - wX * 0.45) * 28.0 + uSeed * 1.8, ut * (stretchY * 1.42) - t * 1.72));
    float fineStrands = flowFbm(vec2((ux + wX * 0.30) * 62.0 + uSeed * 3.1, ut * (stretchY * 2.35) - t * 2.55));

    float billowRaw = fbm5(vec2(ux * 9.5 + uSeed * 0.6, ut * (stretchY * 1.72) - t * 2.15));
    float billow = smoothstep(0.32, 0.78, billowRaw) * smoothstep(0.03, 0.88, fall);

    float baseFlow = coreChutes * 0.30 + braidedRibbons * 0.24 + plumes * 0.26 + fineStrands * 0.20;
    float sculpted = pow(clamp(baseFlow * 1.32, 0.0001, 1.0), 1.48);
    sculpted += billow * (0.34 + 0.36 * plumes);
    return clamp(sculpted, 0.0, 1.45);
  }

  float evalLiquidMacro(vec2 uv, float fall, float stretchY, float sway, float t) {
    float tau = pow(max(fall, 0.002), 0.70) * 1.54;
    float wX = (flowFbm(vec2(uv.x * 8.2 + uSeed * 0.9, tau * 1.18 - t * 1.22)) - 0.5) * (0.040 + fall * 0.062);
    float ux = uv.x + sway + wX;
    float r1 = flowFbm(vec2(ux * 13.5 + uSeed, tau * (stretchY * 0.76) - t * 1.02));
    float r2 = fbm5(vec2(ux * 21.0 + uSeed * 1.4, tau * (stretchY * 1.52) - t * 1.76));
    return r1 * 0.54 + r2 * 0.46;
  }

  void main() {
    float fall = clamp(1.0 - vUv.y, 0.0, 1.0);
    float stretchY = mix(1.12, 2.45, uCrispShutter);

    float brinkCh = flowFbm(vec2(vUv.x * 5.8 + uSeed * 1.1, 0.42));
    float asymVol =
      0.74 +
      0.38 * exp(-pow((vUv.x - 0.34) / 0.20, 2.0)) +
      0.28 * exp(-pow((vUv.x - 0.68) / 0.15, 2.0)) +
      0.16 * exp(-pow((vUv.x - 0.16) / 0.11, 2.0));
    float rockSplit = smoothstep(0.18, 0.78, brinkCh) * asymVol;

    float tauSway = pow(max(fall, 0.002), 0.75) * 1.1;
    float sway = (flowFbm(vec2(vUv.x * 3.4 + uSeed, tauSway - uTime * 0.38)) - 0.5) * (0.018 + fall * 0.030);

    float fC = evalFallFlow(vUv, fall, stretchY, sway, uTime);
    float mC = evalLiquidMacro(vUv, fall, stretchY, sway, uTime);
    float mX = evalLiquidMacro(vUv + vec2(0.011, 0.0), fall, stretchY, sway, uTime);
    float mY = evalLiquidMacro(vUv + vec2(0.0, 0.015), fall, stretchY, sway, uTime);

    float channelMod = mix(0.28, 1.32, clamp(rockSplit, 0.0, 1.28));
    float density = fC * channelMod;

    float tauDrop = pow(max(fall, 0.002), 0.72) * 32.0;
    float droplets = vnoise(vec2(vUv.x * 124.0 + uSeed, tauDrop - uTime * 8.6));
    density = mix(density * (0.86 + 0.28 * droplets), density * (0.56 + 0.82 * droplets), uCrispShutter * 0.82);

    float crestRoll = smoothstep(0.86, 0.992, vUv.y);
    float crestFoam = crestRoll * (0.32 + 0.56 * fC);
    float plungeBoil = (1.0 - smoothstep(0.015, 0.22, vUv.y)) * (0.68 + 0.54 * fC);

    float edgeWobble = (flowFbm(vec2(uSeed * 2.1, vUv.y * 3.2 + uTime * 0.32)) - 0.5) * 0.13;
    float sideMask = smoothstep(0.02, 0.17, vUv.x + edgeWobble) * smoothstep(0.02, 0.17, 1.0 - vUv.x - edgeWobble);

    vec3 baseN = safeNorm(vNormal);
    float dHx = (mX - mC) * 7.8;
    float dHy = (mY - mC) * 5.2 - crestRoll * 1.15;
    vec3 N = safeNorm(baseN + vec3(-dHx, -dHy, 0.0));
    vec3 viewDir = safeNorm(cameraPosition - vWorldPos);
    vec3 sunDir = normalize(vec3(0.46, 0.74, 0.48));
    vec3 skyDir = normalize(vec3(0.0, 1.0, 0.15));

    vec3 deepLiquid   = vec3(0.006, 0.028, 0.038);
    vec3 glassyStream = vec3(0.055, 0.138, 0.162);
    vec3 shadowFoam   = vec3(0.20, 0.30, 0.35);
    vec3 midFoam      = vec3(0.58, 0.66, 0.69);
    vec3 sunlitFoam   = vec3(1.02, 1.02, 1.00);

    float directLight = clamp(dot(N, sunDir), 0.0, 1.0);
    float wrapLight = clamp(dot(N, sunDir) * 0.5 + 0.5, 0.0, 1.0);
    float skyTilt = clamp(dot(N, skyDir) * 0.5 + 0.5, 0.0, 1.0);

    float foamMask = smoothstep(0.36, 0.80, density + crestFoam * 0.44 + plungeBoil * 0.58);
    float thinSpray = smoothstep(0.16, 0.52, density);

    vec3 liquidCol = mix(deepLiquid, glassyStream, thinSpray);
    float fresnel = pow(clamp(1.0 - abs(dot(N, viewDir)), 0.0001, 1.0), 2.5);
    vec3 skyRefl = vec3(0.40, 0.50, 0.54) * (0.44 + 0.56 * skyTilt);
    liquidCol = mix(liquidCol, skyRefl, clamp(fresnel * 0.64 + crestRoll * 0.42, 0.0, 0.86));

    vec3 halfSun = safeNorm(sunDir + viewDir);
    float spec = pow(max(abs(dot(N, halfSun)), 0.0001), 54.0) * (1.0 - foamMask * 0.45);
    float sparkle = pow(droplets, 5.0) * directLight * (0.45 + 0.55 * foamMask);
    liquidCol += vec3(0.98, 0.96, 0.91) * (spec * 0.72 + sparkle * 0.42);

    vec3 foamCol = mix(shadowFoam, midFoam, smoothstep(0.16, 0.68, wrapLight));
    foamCol = mix(foamCol, sunlitFoam, smoothstep(0.38, 0.90, directLight * 0.68 + density * 0.46 + crestRoll * 0.28));
    vec3 col = mix(liquidCol, foamCol, clamp(foamMask * 0.98 + plungeBoil * 0.42, 0.0, 1.0));

    col *= mix(0.84, 1.08, smoothstep(0.06, 0.92, vUv.y));

    vec3 backlitTone = mix(vec3(0.36, 0.44, 0.46), vec3(0.96, 0.95, 0.92), smoothstep(0.28, 0.84, density));
    col = mix(col, backlitTone, uBacklit * 0.70);

    float topBlend = 1.0 - smoothstep(0.965, 1.0, vUv.y);
    float bottomNoise = (flowFbm(vec2(vUv.x * 15.0 + uSeed, uTime * 0.92)) - 0.5) * 0.085;
    float bottomDissolve = smoothstep(0.0, 0.15, vUv.y + bottomNoise);

    float alphaLo = uIsRivulets > 0.5 ? 0.36 : 0.13;
    float alphaHi = uIsRivulets > 0.5 ? 0.78 : 0.54;
    float alphaBase = smoothstep(alphaLo, alphaHi, density + crestRoll * 0.46 + plungeBoil * 0.34);
    float alpha = sideMask * topBlend * bottomDissolve * alphaBase * uOpacity;
    alpha = clamp(alpha, 0.0, 0.98);
    if (alpha < 0.014) discard;
    gl_FragColor = vec4(clamp(col, 0.0, 3.0), alpha);
  }
`;

const WATER_SURFACE_VERT = /* glsl */ `
  varying vec3 vWorldPos;
  varying vec4 vClipPos;
  void main() {
    vec4 wp = modelMatrix * vec4(position, 1.0);
    vWorldPos = wp.xyz;
    vClipPos = projectionMatrix * viewMatrix * wp;
    gl_Position = vClipPos;
  }
`;

const WATER_SURFACE_FRAG = /* glsl */ `
  uniform float uTime;
  uniform vec3 uFogColor;
  uniform float uFogDensity;
  uniform float uIsCavern;
  uniform float uIsUpperRiver;
  uniform vec4 uRiverRocks[6];
  uniform sampler2D uFlowMapTex;
  uniform sampler2D uReflectionTex;
  uniform float uHasPlanarRefl;
  varying vec3 vWorldPos;
  varying vec4 vClipPos;
  ${GLSL_NOISE}

  float riverCenterX(float z) {
    return sin(z * 0.105) * 1.05 + sin(z * 0.052 + 1.1) * 0.55;
  }
  float riverHalfW(float z) {
    float basin = exp(-pow((z - 3.6) / 4.2, 2.0)) * 1.75;
    float taper = smoothstep(4.5, 22.0, z) * 1.15;
    return 5.25 + basin - taper + sin(z * 0.24) * 0.44;
  }
  float waveHeight(vec2 p, vec2 flow, float ph) {
    vec2 uv = p - flow * ph;
    float w1 = vnoise(uv * vec2(1.45, 0.85));
    float w2 = vnoise(uv * vec2(3.15, 2.05) + vec2(4.7, -3.1));
    float w3 = vnoise(uv * vec2(7.2, 5.1) + vec2(-9.2, 6.4));
    return w1 * 0.52 + w2 * 0.32 + w3 * 0.16;
  }
  float flowRipple(vec2 p, vec2 flow, float t) {
    float ph0 = fract(t * 0.52);
    float ph1 = fract(t * 0.52 + 0.5);
    float blend = abs(2.0 * ph0 - 1.0);
    return mix(waveHeight(p, flow, ph0), waveHeight(p, flow, ph1), blend);
  }

  void main() {
    vec2 p = vWorldPos.xz;
    vec3 viewDir = safeNorm(cameraPosition - vWorldPos);

    if (uIsCavern > 0.5) {
      float r1 = length(p - vec2(-2.1, -15.0));
      float r2 = length(p - vec2(2.4, -27.5));
      float r3 = length(p - vec2(0.0, -56.5));
      float drop1 = sin(r1 * 5.2 - uTime * 3.4) * exp(-r1 * 0.45);
      float drop2 = sin(r2 * 4.8 - uTime * 3.0 + 2.1) * exp(-r2 * 0.45);
      float sanctuaryRip = sin(r3 * 4.6 - uTime * 4.1) * exp(-r3 * 0.18);
      float flow = fbm5(vec2(p.x * 0.85, p.y * 0.65 - uTime * 0.42));
      float micro = vnoise(vec2(p.x * 4.4, p.y * 3.4 - uTime * 1.1));

      vec3 N = safeNorm(vec3(
        (drop1 + drop2) * 0.14 + sanctuaryRip * 0.18 + (flow - 0.5) * 0.20 + (micro - 0.5) * 0.07,
        1.0,
        (drop1 + drop2) * 0.14 + sanctuaryRip * 0.18 + (flow - 0.5) * 0.20 + (micro - 0.5) * 0.07
      ));
      float fresnel = pow(clamp(1.0 - max(dot(N, viewDir), 0.0), 0.0001, 1.0), 3.1);

      float s0 = exp(-pow(length(p - vec2(0.0, -4.5)) / 7.5, 2.0));
      float s1 = exp(-pow(length(p - vec2(0.0, -19.5)) / 5.5, 2.0));
      float s2 = exp(-pow(length(p - vec2(0.0, -35.5)) / 5.5, 2.0));
      float s3 = exp(-pow(r3 / 8.5, 2.0));

      float caust = causticPattern(p * 0.38, uTime);
      vec3 bedCol = vec3(0.008, 0.016, 0.018) + vec3(0.16, 0.24, 0.24) * caust * (s0 + s1 + s2 + s3) * 0.55;
      vec3 skyRefl = vec3(0.08, 0.12, 0.14);
      vec3 col = mix(bedCol, skyRefl, clamp(fresnel * 0.76 + 0.06, 0.0, 0.86));
      col += vec3(0.45, 0.52, 0.52) * (s0 * 0.42 + s1 * 0.30 + s2 * 0.30 + s3 * 0.62) * (0.30 + fresnel * 0.70);

      float sancBoil = exp(-pow(r3 / 2.2, 2.0));
      float sancFoam = smoothstep(0.36, 0.80, sancBoil * 0.86 + fbm5(p * 1.4 - uTime) * 0.55 * sancBoil);
      col = mix(col, vec3(0.76, 0.81, 0.82), clamp(sancFoam * 0.88, 0.0, 0.90));

      float dist = max(length(cameraPosition - vWorldPos), 0.001);
      float fogFactor = 1.0 - exp(-pow(dist * uFogDensity, 1.45));
      col = mix(col, uFogColor, clamp(fogFactor, 0.0, 0.95));
      gl_FragColor = vec4(clamp(col, 0.0, 4.0), 0.97);
      return;
    }

    if (uIsUpperRiver > 0.5) {
      float lipAccel = smoothstep(-10.0, -1.2, p.y);
      vec2 uFlow = vec2(sin(p.y * 0.4) * 0.4, 3.2 + lipAccel * 2.6);
      float hC = flowRipple(p * 0.95, uFlow, uTime * 1.35);
      float hX = flowRipple((p + vec2(0.14, 0.0)) * 0.95, uFlow, uTime * 1.35);
      float hZ = flowRipple((p + vec2(0.0, 0.14)) * 0.95, uFlow, uTime * 1.35);
      vec3 N = safeNorm(vec3((hC - hX) * 2.2, 1.0, (hC - hZ) * 2.2));
      float fresnel = pow(clamp(1.0 - max(dot(N, viewDir), 0.0), 0.0001, 1.0), 2.8);
      vec3 deepCol = vec3(0.016, 0.040, 0.046);
      vec3 skyCol = vec3(0.42, 0.48, 0.51);
      vec3 col = mix(deepCol, skyCol, clamp(fresnel * 0.82 + 0.16, 0.0, 0.90));
      float riffle = smoothstep(0.56, 0.82, fbm5(vec2(p.x * 1.6, p.y * 0.7 - uTime * 2.4)));
      float brinkFoam = smoothstep(-2.8, -1.25, p.y) * (0.45 + 0.55 * riffle);
      col = mix(col, vec3(0.86, 0.90, 0.90), clamp(riffle * 0.45 + brinkFoam * 0.85, 0.0, 0.92));
      float dist = max(length(cameraPosition - vWorldPos), 0.001);
      float fogFactor = 1.0 - exp(-pow(dist * uFogDensity, 1.46));
      col = mix(col, uFogColor, clamp(fogFactor, 0.0, 0.94));
      gl_FragColor = vec4(clamp(col, 0.0, 3.2), 0.96);
      return;
    }

    float cX = riverCenterX(p.y);
    float halfW = riverHalfW(p.y);
    float distFromCenter = abs(p.x - cX);
    float shoreDist = halfW - distFromCenter;

    vec2 fromImpact = p - vec2(0.0, 1.5);
    float impactDist = max(length(fromImpact), 0.25);
    vec2 radialVel = (fromImpact / impactDist) * exp(-impactDist * 0.16) * 2.4;
    float bankSlope = cos(p.y * 0.105) * 0.11 + cos(p.y * 0.052 + 1.1) * 0.029;
    float edgeSlow = smoothstep(-0.4, 2.8, shoreDist);
    vec2 streamVel = vec2(bankSlope * 2.4, 2.35 + edgeSlow * 1.45);
    vec2 flowVel = mix(radialVel + vec2(0.0, 1.2), streamVel, smoothstep(1.8, 7.2, p.y));

    float rockFoam = 0.0;
    float rockRipple = 0.0;
    for (int i = 0; i < 6; i++) {
      vec4 rk = uRiverRocks[i];
      vec2 dR = p - rk.xy;
      float dLen = max(length(dR), 0.05);
      float edgeD = dLen - rk.z;
      float infl = exp(-max(edgeD, 0.0) * 1.45);
      flowVel += (dR / dLen) * infl * 1.15;
      float collar = exp(-pow(max(edgeD, 0.0) / 0.42, 2.0)) * rk.w;
      float collarNoise = vnoise(p * 3.8 - vec2(0.0, uTime * 2.6));
      rockFoam += collar * (0.48 + 0.65 * collarNoise);
      float downZ = dR.y;
      if (downZ > -0.2 && downZ < 6.8) {
        float wakeSpread = rk.z * 0.72 + downZ * 0.24;
        float wakeEdge = abs(abs(dR.x) - wakeSpread * 0.68);
        float vWake = exp(-pow(wakeEdge / (0.28 + downZ * 0.09), 2.0)) * (1.0 - smoothstep(0.2, 6.8, downZ)) * smoothstep(-0.2, 0.45, downZ);
        float centerEddy = exp(-pow(abs(dR.x) / (rk.z * 0.65), 2.0)) * (1.0 - smoothstep(0.1, 3.6, downZ)) * smoothstep(-0.1, 0.3, downZ);
        float wakeTex = fbm5(vec2(p.x * 2.1, p.y * 1.1 - uTime * 2.4));
        rockFoam += (vWake * 0.62 + centerEddy * 0.48) * smoothstep(0.28, 0.74, wakeTex) * rk.w;
        rockRipple += sin(dLen * 5.8 - uTime * 4.4) * exp(-max(edgeD, 0.0) * 1.2) * 0.14;
      }
    }

    vec2 mainImpact = vec2(p.x * 0.44, (p.y - 1.55) * 0.82);
    float rMain = length(mainImpact);
    float rLeft = length(p - vec2(-4.4, 1.35));
    float rRight = length(p - vec2(4.2, 1.45));
    float boilWarp = fbm5(p * 0.55 - vec2(0.0, uTime * 0.72));
    float impactWave =
      sin(rMain * 4.6 - uTime * 4.8 + boilWarp * 2.6) * exp(-rMain * 0.19) * 0.22 +
      sin(rLeft * 5.2 - uTime * 4.4) * exp(-rLeft * 0.45) * 0.10 +
      sin(rRight * 5.0 - uTime * 4.2) * exp(-rRight * 0.45) * 0.10;

    vec2 flowUv = clamp(vec2(p.x / 44.0 + 0.5, (p.y + 10.0) / 48.0), 0.002, 0.998);
    vec3 flowSample = texture2D(uFlowMapTex, flowUv).rgb;
    vec2 mapFlow = (flowSample.rg * 2.0 - 1.0) * (1.2 + flowSample.b * 2.0);
    flowVel = mix(flowVel, mapFlow, 0.45);

    float eps = 0.11;
    float hC = flowRipple(p * 0.78, flowVel, uTime) + flowRipple(p * 2.25, flowVel * 1.40, uTime * 1.30) * 0.38;
    float hX = flowRipple((p + vec2(eps, 0.0)) * 0.78, flowVel, uTime) + flowRipple((p + vec2(eps, 0.0)) * 2.25, flowVel * 1.40, uTime * 1.30) * 0.38;
    float hZ = flowRipple((p + vec2(0.0, eps)) * 0.78, flowVel, uTime) + flowRipple((p + vec2(0.0, eps)) * 2.25, flowVel * 1.40, uTime * 1.30) * 0.38;

    vec3 N = safeNorm(vec3(
      (hC - hX) * 2.65 + impactWave * 0.48 + rockRipple,
      1.0,
      (hC - hZ) * 2.65 + impactWave * 0.58 + rockRipple
    ));

    float fresnel = pow(clamp(1.0 - max(dot(N, viewDir), 0.0), 0.0001, 1.0), 3.2);

    float depthFactor = smoothstep(-0.35, 2.35, shoreDist);
    float bedPebbles = fbm5(p * 2.4) * 0.55 + vnoise(p * 9.5) * 0.45;
    vec3 shallowBed = vec3(0.024, 0.042, 0.036) * (0.68 + 0.85 * bedPebbles);
    // Refractive dual-layer chromatic water caustics along shallow pool floor and banks
    vec2 refrUv = p * 0.46 + N.xz * 0.34 - vec2(0.0, uTime * 0.24);
    float caustR = causticPattern(refrUv + vec2(0.014, 0.008), uTime * 1.05);
    float caustG = causticPattern(refrUv, uTime * 1.05);
    float caustB = causticPattern(refrUv - vec2(0.014, 0.008), uTime * 1.05);
    vec3 caustRGB = vec3(caustR * 0.92, caustG * 1.05, caustB * 1.08);
    float caustMask = (0.34 + 0.66 * (1.0 - depthFactor)) * smoothstep(0.0, 2.2, p.y + 0.8) * (1.0 - smoothstep(14.0, 26.0, p.y));
    vec3 deepWater = vec3(0.008, 0.024, 0.028) + vec3(0.14, 0.23, 0.22) * caustRGB * caustMask;
    vec3 waterBody = mix(shallowBed + vec3(0.12, 0.19, 0.17) * caustRGB * 0.62, deepWater, depthFactor);

    vec3 R = reflect(-viewDir, N);
    float reflX = p.x + R.x * 7.5;
    float fallReflBand = (1.0 - smoothstep(1.6, 5.6, abs(reflX))) * smoothstep(0.02, 0.42, R.y) * (1.0 - smoothstep(2.0, 26.0, p.y));
    float skyGap = 1.0 - smoothstep(2.6, 7.6, abs(reflX - cX * 0.4));
    vec3 cliffRefl = vec3(0.018, 0.030, 0.024);
    vec3 skyRefl = mix(vec3(0.28, 0.35, 0.39), uFogColor, 0.48);
    vec3 envRefl = mix(cliffRefl, skyRefl, skyGap * 0.84);
    float fallShimmer = 0.62 + 0.38 * sin(p.y * 3.8 - uTime * 4.5 + N.z * 9.0);
    envRefl = mix(envRefl, vec3(0.62, 0.68, 0.70), fallReflBand * fallShimmer * 0.48);

    if (uHasPlanarRefl > 0.5) {
      vec2 ndc = (vClipPos.xy / max(vClipPos.w, 0.0001)) * 0.5 + 0.5;
      vec2 reflUv = vec2(ndc.x, 1.0 - ndc.y) + vec2(N.x * 0.042, N.z * 0.032);
      reflUv = clamp(reflUv, vec2(0.005), vec2(0.995));
      vec3 planarCol = texture2D(uReflectionTex, reflUv).rgb;
      envRefl = mix(envRefl, planarCol, 0.76);
    }

    vec3 col = mix(waterBody, envRefl, clamp(fresnel * 0.90 + 0.12, 0.0, 0.94));

    float mainBoil = exp(-pow(rMain / 2.55, 2.0));
    float sideBoil = exp(-pow(rLeft / 1.55, 2.0)) * 0.72 + exp(-pow(rRight / 1.45, 2.0)) * 0.68;
    float boilTex = fbm5(vec2(p.x * 1.55, p.y * 1.25 - uTime * 1.95));
    float boilFoam = smoothstep(0.32, 0.76, (mainBoil + sideBoil) * 0.88 + boilTex * 0.66 * (mainBoil + sideBoil));

    float ph0 = fract(uTime * 0.42);
    float ph1 = fract(uTime * 0.42 + 0.5);
    float fBlend = abs(2.0 * ph0 - 1.0);
    vec2 ribbonUv0 = vec2((p.x - cX) * 1.55, p.y * 0.42) - vec2(0.0, ph0 * 2.5);
    vec2 ribbonUv1 = vec2((p.x - cX) * 1.55, p.y * 0.42) - vec2(0.0, ph1 * 2.5);
    float rib0 = flowFbm(ribbonUv0 * vec2(1.75, 1.0));
    float rib1 = flowFbm(ribbonUv1 * vec2(1.75, 1.0));
    float ribNoise = mix(rib0, rib1, fBlend);
    float ribDetail = vnoise(vec2(p.x * 4.5, p.y * 2.2 - uTime * 3.4));
    float downstreamEnv = smoothstep(1.2, 5.2, p.y) * (1.0 - smoothstep(15.5, 26.0, p.y)) * smoothstep(0.35, 2.0, shoreDist);
    float currentRibbons = smoothstep(0.56, 0.80, ribNoise) * (0.55 + 0.55 * ribDetail) * downstreamEnv * 0.52;

    float bankProximity = exp(-pow(max(shoreDist, 0.0) / 0.45, 2.0)) * smoothstep(-0.45, 0.05, shoreDist);
    float shoreTex = fbm5(vec2(p.x * 2.8, p.y * 1.9 - uTime * 1.8));
    float shoreFoam = bankProximity * smoothstep(0.32, 0.72, shoreTex) * 0.58;

    float totalFoam = clamp(boilFoam * 0.90 + currentRibbons + shoreFoam + rockFoam * 0.82, 0.0, 0.94);
    vec3 foamTone = mix(vec3(0.68, 0.75, 0.77), vec3(0.90, 0.93, 0.93), clamp(0.45 + N.y * 0.35 + boilFoam * 0.25, 0.0, 1.0));
    col = mix(col, foamTone, totalFoam);

    vec3 sunDir = normalize(vec3(0.34, 0.76, 0.55));
    vec3 halfV = safeNorm(sunDir + viewDir);
    float glintSharp = pow(max(dot(N, halfV), 0.0001), 110.0) * 0.85 * (1.0 - totalFoam * 0.65);
    float glintSoft  = pow(max(dot(N, halfV), 0.0001), 26.0) * 0.16;
    col += vec3(0.98, 0.96, 0.91) * (glintSharp + glintSoft);

    // Warm sanctuary lantern reflections dancing across the rippled water
    float lanternFlicker = 0.88 + 0.12 * sin(uTime * 5.2 + sin(uTime * 2.3));
    float dL1 = length((p - vec2(-4.7, 10.4)) * vec2(1.0, 0.45));
    float dL2 = length((p - vec2(4.6, 9.7)) * vec2(1.0, 0.45));
    float lRip = 0.62 + 0.38 * sin(p.y * 6.5 - uTime * 3.8 + N.x * 16.0);
    float lanternPool = (exp(-dL1 * 0.58) + exp(-dL2 * 0.58)) * lRip * lanternFlicker * (1.0 - totalFoam * 0.55);
    col += vec3(1.0, 0.66, 0.30) * lanternPool * 0.52;

    float dist = max(length(cameraPosition - vWorldPos), 0.001);
    float fogFactor = 1.0 - exp(-pow(dist * uFogDensity, 1.46));
    col = mix(col, uFogColor, clamp(fogFactor, 0.0, 0.94));
    gl_FragColor = vec4(clamp(col, 0.0, 3.6), 0.98);
  }
`;

const BLOSSOM_VERT = /* glsl */ `
  uniform float uTime;
  varying vec2 vUv;
  varying vec3 vWorldPos;
  varying vec3 vWorldNormal;
  varying vec3 vColor;
  void main() {
    vUv = uv;
    #ifdef USE_INSTANCING_COLOR
      vColor = instanceColor;
    #else
      vColor = vec3(1.0, 0.92, 0.94);
    #endif
    vec3 pos = position;
    vec4 instOrigin = modelMatrix * instanceMatrix * vec4(0.0, 0.0, 0.0, 1.0);
    float phase = instOrigin.x * 0.9 + instOrigin.z * 0.7 + instOrigin.y * 0.5;
    float breeze = sin(uTime * 1.9 + phase) * 0.08 + sin(uTime * 3.7 + phase * 1.8) * 0.03;
    pos.x += breeze * (0.4 + uv.y * 0.6);
    pos.z += cos(uTime * 1.6 + phase) * 0.05 * uv.y;
    vec4 worldPos = modelMatrix * instanceMatrix * vec4(pos, 1.0);
    vWorldPos = worldPos.xyz;
    vWorldNormal = normalize(mat3(modelMatrix) * mat3(instanceMatrix) * normal);
    gl_Position = projectionMatrix * viewMatrix * worldPos;
  }
`;

const BLOSSOM_FRAG = /* glsl */ `
  uniform sampler2D uMap;
  uniform vec3 uFogColor;
  uniform float uFogDensity;
  uniform float uTime;
  varying vec2 vUv;
  varying vec3 vWorldPos;
  varying vec3 vWorldNormal;
  varying vec3 vColor;
  void main() {
    vec4 tex = texture2D(uMap, vUv);
    if (tex.a < 0.32) discard;

    vec3 N = normalize(vWorldNormal);
    if (!gl_FrontFacing) N = -N;
    vec3 viewDir = normalize(cameraPosition - vWorldPos);
    vec3 sunDir = normalize(vec3(0.42, 0.78, 0.46));

    float ndotl = max(dot(N, sunDir), 0.0);
    float wrapDiff = clamp((dot(N, sunDir) + 0.55) / 1.55, 0.0, 1.0);
    // Backlit subsurface translucency through petals
    vec3 backDir = normalize(sunDir + N * 0.35);
    float sss = pow(clamp(dot(viewDir, -backDir), 0.0, 1.0), 2.4) * 0.82;
    float rimGlow = pow(1.0 - abs(dot(N, viewDir)), 2.2) * 0.34;

    // Warm stone lantern glow bouncing onto nearby overhanging blossoms
    float flicker = 0.90 + 0.10 * sin(uTime * 4.8);
    float l1 = exp(-length(vWorldPos - vec3(-5.2, -2.5, 10.6)) * 0.24);
    float l2 = exp(-length(vWorldPos - vec3(5.1, -2.4, 9.8)) * 0.24);
    vec3 lanternWarmth = vec3(1.0, 0.68, 0.36) * (l1 + l2) * 0.58 * flicker;

    vec3 baseCol = tex.rgb * vColor;
    // Soft misty canyon lighting with natural AO depth and gentle backlit petal glow
    float canopyShade = clamp(0.45 + vUv.y * 0.45, 0.42, 1.0);
    vec3 col = baseCol * (0.28 + wrapDiff * 0.44 + ndotl * 0.16) * canopyShade;
    col += vec3(0.96, 0.84, 0.88) * (sss * 0.42 + rimGlow * 0.26);
    col += baseCol * lanternWarmth * 0.75;

    float dist = max(length(cameraPosition - vWorldPos), 0.001);
    float fogFactor = 1.0 - exp(-pow(dist * uFogDensity * 1.12, 1.44));
    col = mix(col, uFogColor, clamp(fogFactor, 0.0, 0.94));
    gl_FragColor = vec4(clamp(col, 0.0, 1.8), tex.a);
  }
`;

const PETAL_DRIFT_VERT = /* glsl */ `
  uniform float uTime;
  attribute float aPhase;
  attribute float aScale;
  varying float vAlpha;
  varying float vTone;
  void main() {
    vec3 p = position;
    float fallCycle = fract((uTime * 0.085 + aPhase));
    p.y = mix(6.8, -4.1, fallCycle);
    p.x += sin(uTime * 0.85 + aPhase * 12.0) * 1.45 + cos(uTime * 0.42 + aPhase * 5.0) * 0.55;
    p.z += cos(uTime * 0.72 + aPhase * 9.0) * 1.15;
    float edgeFade = smoothstep(0.0, 0.12, fallCycle) * (1.0 - smoothstep(0.84, 1.0, fallCycle));
    vAlpha = edgeFade * 0.85;
    vTone = fract(aPhase * 7.3);
    vec4 mvPos = modelViewMatrix * vec4(p, 1.0);
    gl_PointSize = clamp((aScale * 38.0) / max(-mvPos.z, 1.5), 2.5, 11.0);
    gl_Position = projectionMatrix * mvPos;
  }
`;

const PETAL_DRIFT_FRAG = /* glsl */ `
  varying float vAlpha;
  varying float vTone;
  void main() {
    vec2 uv = gl_PointCoord * 2.0 - 1.0;
    // Soft organic teardrop petal shape
    float r = length(vec2(uv.x * 1.25, uv.y * 0.85 + 0.1 * uv.x * uv.x));
    if (r > 1.0) discard;
    float soft = smoothstep(1.0, 0.25, r);
    vec3 petalCol = mix(vec3(1.0, 0.86, 0.90), vec3(1.0, 0.96, 0.97), vTone);
    gl_FragColor = vec4(petalCol, soft * vAlpha);
  }
`;

const GODRAY_VERT = /* glsl */ `
  varying vec2 vUv;
  varying vec3 vNormal;
  varying vec3 vWorldPos;
  void main() {
    vUv = uv;
    vec4 wp = modelMatrix * vec4(position, 1.0);
    vWorldPos = wp.xyz;
    vNormal = normalize(mat3(modelMatrix) * normal);
    gl_Position = projectionMatrix * viewMatrix * wp;
  }
`;

const GODRAY_FRAG = /* glsl */ `
  uniform float uTime;
  uniform float uIntensity;
  uniform vec3 uColor;
  varying vec2 vUv;
  varying vec3 vNormal;
  varying vec3 vWorldPos;
  ${GLSL_NOISE}
  void main() {
    vec3 viewDir = safeNorm(cameraPosition - vWorldPos);
    float edge = pow(max(abs(dot(safeNorm(vNormal), viewDir)), 0.0001), 1.9);
    float vert = smoothstep(0.0, 0.35, vUv.y) * smoothstep(1.0, 0.70, vUv.y);
    float mist = 0.62 + 0.38 * fbm5(vec2(vUv.x * 5.0 + uTime * 0.08, vUv.y * 2.4 - uTime * 0.16));
    float alpha = edge * vert * mist * uIntensity;
    if (alpha < 0.004) discard;
    gl_FragColor = vec4(uColor, alpha);
  }
`;

const MIST_VERT = /* glsl */ `
  varying vec2 vUv;
  void main() {
    vUv = uv;
    gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0);
  }
`;

const MIST_FRAG = /* glsl */ `
  uniform float uTime;
  uniform float uSeed;
  uniform float uStrength;
  varying vec2 vUv;
  ${GLSL_NOISE}
  void main() {
    vec2 c = vUv - 0.5;
    float radial = 1.0 - smoothstep(0.05, 0.5, length(c * vec2(1.0, 1.3)));
    float cloud = fbm5(vec2(vUv.x * 3.4 + uSeed + sin(uTime * 0.16 + uSeed) * 0.25, vUv.y * 2.5 - uTime * 0.24));
    float puff = smoothstep(0.20, 0.78, cloud) * radial;
    vec3 col = mix(vec3(0.76, 0.81, 0.83), vec3(0.96, 0.97, 0.97), cloud);
    float alpha = puff * uStrength;
    if (alpha < 0.008) discard;
    gl_FragColor = vec4(col, alpha);
  }
`;

const SPRAY_VERT = /* glsl */ `
  uniform float uTime;
  uniform float uPixelRatio;
  attribute float aSeed;
  attribute float aScale;
  attribute float aKind;
  varying float vAlpha;
  varying float vKind;

  void main() {
    vec3 pos = position;
    vKind = aKind;
    if (aKind < 0.5) {
      float cyc = fract(uTime * (0.08 + aSeed * 0.05) + aSeed);
      pos.y += cyc * 4.5;
      pos.x += sin(uTime * 0.3 + aSeed * 12.0) * (1.2 + cyc * 2.4);
      pos.z += cyc * 2.6 + cos(uTime * 0.25 + aSeed * 9.0) * 0.9;
      vAlpha = sin(cyc * 3.14159) * 0.24;
    } else if (aKind < 1.5) {
      float cyc = max(fract(uTime * (0.64 + aSeed * 0.36) + aSeed), 0.0001);
      pos.y = 5.6 - cyc * 10.2;
      pos.z += sin(pow(cyc, 0.56) * 1.57) * 2.55 + (aSeed - 0.5) * 1.1;
      pos.x += (aSeed - 0.5) * 0.7 * cyc;
      vAlpha = sin(cyc * 3.14159) * 0.48;
    } else if (aKind < 2.5) {
      pos.y += sin(uTime * 0.32 + aSeed * 18.0) * 0.45;
      pos.x += cos(uTime * 0.22 + aSeed * 11.0) * 0.35;
      vAlpha = 0.36 + 0.18 * sin(uTime * 0.85 + aSeed * 20.0);
    } else {
      float cyc = fract(uTime * (0.50 + aSeed * 0.34) + aSeed);
      pos.y = 6.2 - cyc * cyc * 10.4;
      vAlpha = smoothstep(0.0, 0.10, cyc) * (1.0 - smoothstep(0.88, 1.0, cyc)) * 0.68;
    }
    vec4 mv = modelViewMatrix * vec4(pos, 1.0);
    gl_Position = projectionMatrix * mv;
    float distScale = 18.0 / max(-mv.z, 1.8);
    float maxPt = aKind < 0.5 ? 120.0 : (aKind > 2.5 ? 5.5 : 6.0);
    gl_PointSize = clamp(aScale * uPixelRatio * distScale, 1.2, maxPt);
  }
`;

const SPRAY_FRAG = /* glsl */ `
  uniform sampler2D uMistTex;
  varying float vAlpha;
  varying float vKind;
  void main() {
    if (vKind < 0.5) {
      vec4 tex = texture2D(uMistTex, gl_PointCoord);
      if (tex.a * vAlpha < 0.01) discard;
      gl_FragColor = vec4(tex.rgb, tex.a * vAlpha);
    } else if (vKind > 2.5) {
      vec2 p = gl_PointCoord - vec2(0.5);
      p.x *= 2.5;
      float d = length(p);
      if (d > 0.5) discard;
      gl_FragColor = vec4(vec3(0.90, 0.95, 0.96), smoothstep(0.5, 0.05, d) * vAlpha);
    } else {
      float d = length(gl_PointCoord - vec2(0.5));
      if (d > 0.5) discard;
      gl_FragColor = vec4(vec3(0.95, 0.97, 0.97), smoothstep(0.5, 0.08, d) * vAlpha);
    }
  }
`;

const HyperFramesOpticsShader = {
  uniforms: {
    tDiffuse: { value: null },
    uTime: { value: 0 },
    uVelocity: { value: 0 },
    uCurtainWash: { value: 0 },
    uVignette: { value: 0.32 },
  },
  vertexShader: /* glsl */ `
    varying vec2 vUv;
    void main() {
      vUv = uv;
      gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0);
    }
  `,
  fragmentShader: /* glsl */ `
    uniform sampler2D tDiffuse;
    uniform float uTime;
    uniform float uVelocity;
    uniform float uCurtainWash;
    uniform float uVignette;
    varying vec2 vUv;

    float grainHash(vec2 p) {
      p = fract(p * vec2(123.34, 456.21));
      p += dot(p, p + 45.32);
      return fract(p.x * p.y);
    }

    void main() {
      vec2 dir = vUv - vec2(0.5);
      float dist = length(dir);

      float blurAmt = clamp(uVelocity * 0.018 + uCurtainWash * 0.008, 0.0, 0.022);
      vec3 acc = vec3(0.0);
      if (blurAmt > 0.0006) {
        for (int i = -2; i <= 2; i++) {
          float fi = float(i) * 0.5;
          vec2 sUv = clamp(vUv - dir * fi * blurAmt, 0.001, 0.999);
          acc += texture2D(tDiffuse, sUv).rgb;
        }
        acc /= 5.0;
      } else {
        acc = texture2D(tDiffuse, vUv).rgb;
      }

      float disp = (0.0008 + uVelocity * 0.003 + uCurtainWash * 0.0022) * pow(max(dist, 0.0001), 1.8);
      float rCh = texture2D(tDiffuse, clamp(vUv + dir * disp, 0.001, 0.999)).r;
      float bCh = texture2D(tDiffuse, clamp(vUv - dir * disp, 0.001, 0.999)).b;
      vec3 col = mix(acc, vec3(rCh, acc.g, bCh), 0.55);

      col = mix(col, col * 1.12 + vec3(0.14, 0.16, 0.17), uCurtainWash * 0.42);

      if (!(col.r >= 0.0)) col.r = 0.0;
      if (!(col.g >= 0.0)) col.g = 0.0;
      if (!(col.b >= 0.0)) col.b = 0.0;
      col = clamp(col, 0.0, 2.0);
      col = mix(col, col * col * (3.0 - 2.0 * clamp(col, 0.0, 1.0)), 0.16);

      float vig = 1.0 - smoothstep(0.42, 1.08, dist) * uVignette;
      col *= vig;

      float luma = dot(col, vec3(0.299, 0.587, 0.114));
      float g = (grainHash(vUv * 920.0 + fract(uTime * 13.7)) - 0.5) * (0.0042 + luma * 0.010);
      col = max(col + vec3(g), vec3(0.0));

      gl_FragColor = vec4(col, 1.0);
    }
  `,
};

function valNoise2D(x: number, z: number, seed = 0): number {
  const ix = Math.floor(x);
  const iz = Math.floor(z);
  const fx = x - ix;
  const fz = z - iz;
  const ux = fx * fx * (3 - 2 * fx);
  const uz = fz * fz * (3 - 2 * fz);
  const a = hash2D(ix, iz, seed);
  const b = hash2D(ix + 1, iz, seed);
  const c = hash2D(ix, iz + 1, seed);
  const d = hash2D(ix + 1, iz + 1, seed);
  return a + (b - a) * ux + (c - a) * uz + (a - b - c + d) * ux * uz;
}

function geoFbm(x: number, z: number, octaves = 4, seed = 17): number {
  let sum = 0;
  let amp = 0.5;
  let norm = 0;
  let fx = x;
  let fz = z;
  for (let o = 0; o < octaves; o++) {
    sum += valNoise2D(fx, fz, seed + o * 37) * amp;
    norm += amp;
    amp *= 0.5;
    fx = fx * 2.04 + 11.3;
    fz = fz * 2.02 - 7.1;
  }
  return sum / norm;
}

function geoRidged(x: number, z: number, octaves = 4, seed = 61): number {
  let sum = 0;
  let amp = 0.54;
  let norm = 0;
  let w = 1.0;
  let fx = x;
  let fz = z;
  for (let o = 0; o < octaves; o++) {
    const n = valNoise2D(fx, fz, seed + o * 53);
    let r = 1.0 - Math.abs(n * 2.0 - 1.0);
    r = r * r * w;
    w = Math.max(0.24, Math.min(1.0, r * 1.65));
    sum += r * amp;
    norm += amp;
    amp *= 0.5;
    fx = fx * 2.06 - 5.9;
    fz = fz * 2.03 + 13.4;
  }
  return sum / norm;
}

function smStep(x: number, edge0: number, edge1: number): number {
  const t = Math.max(0, Math.min(1, (x - edge0) / (edge1 - edge0)));
  return t * t * (3 - 2 * t);
}

function riverCenterX(z: number): number {
  return Math.sin(z * 0.105) * 1.05 + Math.sin(z * 0.052 + 1.1) * 0.55;
}

function riverHalfW(z: number): number {
  const basin = Math.exp(-Math.pow((z - 3.6) / 4.2, 2)) * 1.75;
  const taper = THREE.MathUtils.smoothstep(z, 4.5, 22.0) * 1.15;
  return 5.25 + basin - taper + Math.sin(z * 0.24) * 0.44;
}

function sculptRock<T extends THREE.BufferGeometry>(
  geo: T,
  amp = 0.9,
  freq = 0.4,
  seed = 0,
): T {
  const pos = geo.attributes.position;
  for (let i = 0; i < pos.count; i++) {
    const x = pos.getX(i);
    const y = pos.getY(i);
    const z = pos.getZ(i);
    const ledge = Math.sin(y * 1.1 + seed) * 0.25;
    const n1 =
      Math.sin(x * freq + seed + ledge) * Math.cos(z * freq * 1.15 - seed);
    const n2 = Math.abs(Math.sin(x * freq * 2.3 + z * freq * 1.7 + seed)) * 0.5;
    const n3 = Math.sin(y * 2.0 + x * 0.8 + seed) * 0.16;
    const disp = (n1 * 0.65 + n2 - 0.24 + n3) * amp;
    const len = Math.sqrt(x * x + y * y + z * z) || 1;
    pos.setXYZ(
      i,
      x + (x / len) * disp,
      y + (y / len) * disp * 0.34,
      z + (z / len) * disp,
    );
  }
  geo.computeVertexNormals();
  return geo;
}

function sculptAngularRock<T extends THREE.BufferGeometry>(
  geo: T,
  amp = 0.34,
  seed = 0,
): T {
  const pos = geo.attributes.position;
  for (let i = 0; i < pos.count; i++) {
    let x = pos.getX(i);
    let y = pos.getY(i);
    let z = pos.getZ(i);
    const len = Math.sqrt(x * x + y * y + z * z) || 1;
    const nx = x / len;
    const ny = y / len;
    const nz = z / len;
    const r1 = geoRidged(
      nx * 2.1 + nz * 1.1 + seed,
      ny * 2.3 - nx * 0.8 + seed * 0.7,
      3,
      Math.floor(seed * 13) + 11,
    );
    const r2 = geoFbm(
      nx * 4.4 - ny * 2.2 + seed * 1.7,
      nz * 4.2 + ny * 1.9,
      3,
      Math.floor(seed * 17) + 41,
    );
    const topFlatten = ny > 0.35 ? (ny - 0.35) * 0.26 : 0;
    const disp = ((r1 - 0.42) * 1.15 + (r2 - 0.5) * 0.55) * amp;
    x += nx * disp;
    y += ny * (disp * 0.62 - topFlatten);
    z += nz * disp;
    pos.setXYZ(i, x, y, z);
  }
  geo.computeVertexNormals();
  return geo;
}

function evalSideTerrainY(
  x: number,
  z: number,
  dInland: number,
  side: number,
): number {
  const seedOff = side < 0 ? 11.4 : 47.9;
  const asym = side < 0 ? 1.0 : 1.07;

  const macroFbm = geoFbm(x * 0.085 + seedOff, z * 0.085 - seedOff * 0.5, 4, 23);
  const midRidge = geoRidged(
    x * 0.2 - seedOff * 0.3,
    z * 0.19 + seedOff * 0.4,
    4,
    71,
  );
  const fineCrag = geoFbm(x * 0.58 + seedOff, z * 0.55, 3, 131);

  const underwaterToBank = smStep(dInland, -1.6, 0.28);
  const bankSlope = smStep(dInland, 0.0, 8.5);
  const outerHighland = smStep(dInland, 5.5, 25.0);

  const cliffProx = smStep(z, 12.0, 0.6);
  const cliffWall = smStep(dInland, 0.45, 5.6) * cliffProx;
  const cliffCrest = smStep(dInland, 3.6, 13.5) * smStep(z, 15.0, -1.5);

  let lowerY = -5.6 + underwaterToBank * 1.48;
  lowerY += bankSlope * (2.55 + (1.0 - cliffProx) * 1.45);
  lowerY +=
    cliffWall * (6.15 * asym) +
    cliffCrest * (2.65 + (macroFbm - 0.5) * 3.8);
  lowerY += outerHighland * (4.8 + macroFbm * 3.5);

  const aboveBed = smStep(dInland, -0.3, 1.8);
  const strataStep =
    Math.sin(lowerY * 1.25 + macroFbm * 3.2) *
    0.28 *
    cliffProx *
    smStep(dInland, 0.8, 4.5);
  lowerY +=
    ((midRidge - 0.44) * 1.85 +
      (macroFbm - 0.5) * 2.25 +
      (fineCrag - 0.5) * 0.48 +
      strataStep) *
    aboveBed;

  const upBank = smStep(dInland, -0.5, 4.8);
  const upHills = smStep(dInland, 3.0, 22.0);
  let upperY = 5.02 + upBank * 2.15 + upHills * (4.4 + macroFbm * 4.2);
  upperY +=
    ((midRidge - 0.45) * 1.75 + (fineCrag - 0.5) * 0.42) *
    smStep(dInland, -0.1, 2.0);

  const zWarp = (midRidge - 0.5) * 1.05;
  const upperBlend = smStep(z + zWarp, 1.45, -1.25);
  return THREE.MathUtils.lerp(lowerY, upperY, upperBlend);
}

function getShorelineX(z: number, side: number): number {
  const jitter = (geoFbm(z * 0.24, side * 5.7, 3, 29) - 0.5) * 1.35;
  const lowerShore = riverCenterX(z) + side * (riverHalfW(z) + jitter);
  const upperW = 4.65 + Math.max(0, -z - 2.0) * 0.24 + jitter * 0.52;
  const upperShore = Math.sin(z * 0.14) * 0.55 + side * upperW;
  const blend = smStep(z, 2.0, -1.4);
  let sx = THREE.MathUtils.lerp(lowerShore, upperShore, blend);
  const throatLock = smStep(z, 2.8, 0.6);
  const minAbs = 5.05 * throatLock;
  if (side > 0) sx = Math.max(sx, minAbs);
  else sx = Math.min(sx, -minAbs);
  return sx;
}

export function mountWaterfallScene(
  els: WaterfallSceneElements,
  callbacks: WaterfallSceneCallbacks,
): WaterfallSceneController {
  const setLoad = (pct: number, msg?: string) => {
    els.loaderBarEl.style.transform = `scaleX(${pct})`;
    if (msg) els.loaderMetaEl.textContent = msg;
  };
  setLoad(0.18, 'GENERATING VOLCANIC BASALT ATLAS');

  const audioEngine = new CascadeAudio();

  const scrollToProgress = (p: number) => {
    const se = document.scrollingElement || document.documentElement;
    const maxScroll = Math.max(1, se.scrollHeight - window.innerHeight);
    window.scrollTo({
      top: Math.max(0, Math.min(1, p)) * maxScroll,
      behavior: 'smooth',
    });
  };

  let renderer: THREE.WebGLRenderer | null = null;
  try {
    renderer = new THREE.WebGLRenderer({
      canvas: els.webglCanvas,
      antialias: true,
      powerPreference: 'high-performance',
      alpha: false,
    });
  } catch {
    els.preloaderEl.classList.add('hidden');
    return {
      toggleSound: () => audioEngine.toggle(),
      toggleShutter: () => false,
      setSanctuaryTilt: () => {},
      scrollToProgress,
      dispose: () => audioEngine.dispose(),
    };
  }

  const gl = renderer.getContext();
  const dbgInfo = gl.getExtension('WEBGL_debug_renderer_info');
  const glRendererStr = dbgInfo
    ? String(gl.getParameter(dbgInfo.UNMASKED_RENDERER_WEBGL) ?? '')
    : String(gl.getParameter(gl.RENDERER) ?? '');
  const isSoftwareGl =
    /SwiftShader|llvmpipe|softpipe|Software|Basic Render Driver/i.test(
      glRendererStr,
    );
  const isCompactDevice =
    window.innerWidth <= 768 ||
    Boolean(window.matchMedia?.('(pointer: coarse)').matches);

  // Adaptive quality tiers: 2 = High (desktop), 1 = Medium (mobile / balanced), 0 = Low (software / constrained GPU)
  type QualityTier = 0 | 1 | 2;
  let qualityTier: QualityTier = isSoftwareGl ? 0 : isCompactDevice ? 1 : 2;
  let contextLost = false;

  const getPixelRatioForTier = (tier: QualityTier): number => {
    const raw = window.devicePixelRatio || 1;
    if (isSoftwareGl) return 0.5;
    if (tier === 0) return Math.min(raw, 1.0);
    if (tier === 1) return Math.min(raw, 1.25);
    return Math.min(raw, 1.75);
  };

  const dprCap = getPixelRatioForTier(qualityTier);
  renderer.setPixelRatio(dprCap);
  renderer.setSize(window.innerWidth, window.innerHeight, false);
  renderer.toneMapping = THREE.ACESFilmicToneMapping;
  renderer.toneMappingExposure = 1.08;
  renderer.shadowMap.enabled = qualityTier >= 2;
  renderer.shadowMap.type = THREE.PCFSoftShadowMap;

  const scene = new THREE.Scene();
  const mistExteriorCol = new THREE.Color('#6F7E86');
  const ravineInteriorCol = new THREE.Color('#091013');
  const sanctuaryMistCol = new THREE.Color('#182428');
  const currentFogCol = mistExteriorCol.clone();

  const sceneFog = new THREE.FogExp2(currentFogCol.getHex(), 0.017);
  scene.background = currentFogCol;
  scene.fog = sceneFog;

  const camera = new THREE.PerspectiveCamera(
    44,
    window.innerWidth / window.innerHeight,
    0.1,
    240,
  );
  camera.position.set(0, 2.5, 24.0);

  let composer: EffectComposer | null = null;
  let bloomPass: UnrealBloomPass | null = null;
  let opticsPass: ShaderPass | null = null;
  if (!isSoftwareGl) {
    composer = new EffectComposer(renderer);
    composer.addPass(new RenderPass(scene, camera));
    bloomPass = new UnrealBloomPass(
      new THREE.Vector2(window.innerWidth, window.innerHeight),
      0.42,
      0.62,
      0.72,
    );
    composer.addPass(bloomPass);
    opticsPass = new ShaderPass(HyperFramesOpticsShader);
    composer.addPass(opticsPass);
    composer.addPass(new OutputPass());
  }

  const maxAniso = renderer.capabilities.getMaxAnisotropy();
  const geoAtlas = buildGeologicalAtlas(
    isSoftwareGl ? 128 : 768,
    23,
    maxAniso,
  );
  setLoad(0.56, 'SYNTHESIZING BOTANICAL FERNS, CONIFERS & FLOW MAP');
  const mistPuffTex = buildMistPuffTexture(isSoftwareGl ? 96 : 256);
  const fernTex = buildFernTexture(256);
  fernTex.anisotropy = Math.min(8, maxAniso);
  const grassTex = buildGrassTexture(256);
  grassTex.anisotropy = Math.min(8, maxAniso);
  const flowMapTex = buildFlowMapTexture(isSoftwareGl ? 128 : 256);
  const pineFoliageTex = buildPineFoliageTexture(256);
  pineFoliageTex.anisotropy = Math.min(8, maxAniso);
  const blossomTex = buildBlossomClusterTexture(256);
  blossomTex.anisotropy = Math.min(8, maxAniso);
  const lanternHaloTex = buildLanternHaloTexture(128);

  const dummyReflTex = new THREE.DataTexture(
    new Uint8Array([92, 108, 114, 255]),
    1,
    1,
    THREE.RGBAFormat,
  );
  dummyReflTex.needsUpdate = true;
  const reflectionRT = !isSoftwareGl
    ? new THREE.WebGLRenderTarget(512, 512, {
        minFilter: THREE.LinearFilter,
        magFilter: THREE.LinearFilter,
      })
    : null;
  const reflectionCam = new THREE.PerspectiveCamera(
    44,
    window.innerWidth / window.innerHeight,
    0.1,
    240,
  );

  let envRenderTarget: THREE.WebGLRenderTarget | null = null;
  if (!isSoftwareGl) {
    const pmrem = new THREE.PMREMGenerator(renderer);
    const envScene = new THREE.Scene();
    const envSphereGeo = new THREE.SphereGeometry(20, 20, 14);
    const envSphereMat = new THREE.ShaderMaterial({
      side: THREE.BackSide,
      vertexShader: `varying vec3 vP; void main(){ vP=normalize(position); gl_Position=projectionMatrix*modelViewMatrix*vec4(position,1.0); }`,
      fragmentShader: `varying vec3 vP; void main(){ float y=clamp(vP.y*0.5+0.5,0.0,1.0); vec3 c=mix(vec3(0.06,0.09,0.10),vec3(0.84,0.88,0.88),smoothstep(0.38,0.88,y)); gl_FragColor=vec4(c,1.0); }`,
    });
    envScene.add(new THREE.Mesh(envSphereGeo, envSphereMat));
    envRenderTarget = pmrem.fromScene(envScene, 0.04);
    scene.environment = envRenderTarget.texture;
    envSphereGeo.dispose();
    envSphereMat.dispose();
    pmrem.dispose();
  }

  const sharedEnv = {
    uTime: { value: 0 },
    uFogColor: { value: currentFogCol },
    uFogDensity: { value: 0.0142 },
    uCavernMode: { value: 0.0 },
  };

  function makeTriplanarRockMat(opts: {
    scale: number;
    moss: number;
    wetBase: number;
    caustics: number;
    strata?: number;
    disp?: number;
    doubleSide?: boolean;
  }) {
    return new THREE.ShaderMaterial({
      vertexShader: TRIPLANAR_ROCK_VERT,
      fragmentShader: TRIPLANAR_ROCK_FRAG,
      uniforms: {
        uDataTex: { value: geoAtlas.dataTex },
        uNormTex: { value: geoAtlas.normalTex },
        uTime: sharedEnv.uTime,
        uScale: { value: opts.scale },
        uDispStrength: { value: opts.disp ?? 0.0 },
        uMossStrength: { value: opts.moss },
        uWetBase: { value: opts.wetBase },
        uCausticStrength: { value: opts.caustics },
        uStrataStrength: { value: opts.strata ?? 1.0 },
        uCavernMode: sharedEnv.uCavernMode,
        uFogColor: sharedEnv.uFogColor,
        uFogDensity: sharedEnv.uFogDensity,
      },
      side: opts.doubleSide ? THREE.DoubleSide : THREE.FrontSide,
    });
  }

  const exteriorCliffMat = makeTriplanarRockMat({
    scale: 0.135,
    moss: 1.24,
    wetBase: 0.24,
    caustics: 0.2,
    strata: 1.22,
    disp: 0.26,
    doubleSide: true,
  });
  const mountainRidgeMat = makeTriplanarRockMat({
    scale: 0.058,
    moss: 0.68,
    wetBase: 0.14,
    caustics: 0.0,
    strata: 1.42,
    disp: 0.42,
    doubleSide: true,
  });
  const riverBoulderMat = makeTriplanarRockMat({
    scale: 0.36,
    moss: 0.32,
    wetBase: 0.8,
    caustics: 0.12,
    strata: 0.1,
    disp: 0.1,
  });
  const ravineWallMat = makeTriplanarRockMat({
    scale: 0.14,
    moss: 1.1,
    wetBase: 0.68,
    caustics: 0.35,
    strata: 0.9,
    disp: 0.18,
    doubleSide: true,
  });

  scene.add(new THREE.HemisphereLight('#DCE5E6', '#162022', 1.15));
  const keySun = new THREE.DirectionalLight('#F6F3EB', 1.45);
  keySun.position.set(10, 24, 15);
  if (!isSoftwareGl) {
    keySun.castShadow = true;
    keySun.shadow.mapSize.set(2048, 2048);
    keySun.shadow.camera.left = -26;
    keySun.shadow.camera.right = 26;
    keySun.shadow.camera.top = 26;
    keySun.shadow.camera.bottom = -26;
    keySun.shadow.camera.near = 1;
    keySun.shadow.camera.far = 85;
    keySun.shadow.bias = -0.0005;
    keySun.shadow.normalBias = 0.025;
    keySun.shadow.radius = 6;
  }
  scene.add(keySun);

  const ravineLight1 = new THREE.PointLight('#D6E4E1', 10.0, 26, 1.35);
  ravineLight1.position.set(0, 5.4, -19.5);
  scene.add(ravineLight1);

  const ravineLight2 = new THREE.PointLight('#D2E2E6', 10.0, 26, 1.35);
  ravineLight2.position.set(0, 5.4, -35.5);
  scene.add(ravineLight2);

  const sanctuaryLight = new THREE.PointLight('#F2EFE8', 16.0, 42, 1.25);
  sanctuaryLight.position.set(0, 10.2, -56.5);
  scene.add(sanctuaryLight);

  const skyUniforms = { uInterior: { value: 0.0 }, uTime: sharedEnv.uTime };
  scene.add(
    new THREE.Mesh(
      new THREE.SphereGeometry(150, 32, 20),
      new THREE.ShaderMaterial({
        vertexShader: SKY_VERT,
        fragmentShader: SKY_FRAG,
        uniforms: skyUniforms,
        side: THREE.BackSide,
        depthWrite: false,
      }),
    ),
  );

  const gorgeGroup = new THREE.Group();
  scene.add(gorgeGroup);

  function buildCanyonTerrainSide(side: number) {
    const segU = isSoftwareGl ? 56 : 84;
    const segV = isSoftwareGl ? 72 : 104;
    const geo = new THREE.PlaneGeometry(1, 1, segU, segV);
    geo.rotateX(-Math.PI / 2);
    const pos = geo.attributes.position;

    for (let i = 0; i < pos.count; i++) {
      const u = pos.getX(i) + 0.5;
      const v = pos.getZ(i) + 0.5;
      const z = -17.0 + v * 43.0;
      const shoreU = side > 0 ? u : 1.0 - u;
      const dipUnderwater = smStep(z, 0.8, 2.8) * 1.65;
      const dInland =
        -dipUnderwater + Math.pow(shoreU, 1.46) * (35.5 + dipUnderwater);
      const sx = getShorelineX(z, side);
      const x = sx + side * dInland;
      const y = evalSideTerrainY(x, z, dInland, side);
      pos.setXYZ(i, x, y, z);
    }

    geo.computeVertexNormals();
    const mesh = new THREE.Mesh(geo, exteriorCliffMat);
    gorgeGroup.add(mesh);
    return mesh;
  }

  buildCanyonTerrainSide(-1);
  buildCanyonTerrainSide(1);

  const backWallGeo = new THREE.PlaneGeometry(15.4, 9.4, 36, 28);
  const bwPos = backWallGeo.attributes.position;
  for (let i = 0; i < bwPos.count; i++) {
    const bx = bwPos.getX(i);
    const by = bwPos.getY(i);
    const edgeCurve = Math.pow(Math.min(1, Math.abs(bx) / 7.2), 1.8) * 3.2;
    const crag = (geoRidged(bx * 0.34, by * 0.38, 3, 173) - 0.45) * 0.95;
    const overhang = smStep(by, 1.8, 4.7) * 1.65;
    bwPos.setXYZ(i, bx, by, -5.25 + edgeCurve + crag + overhang);
  }
  backWallGeo.computeVertexNormals();
  const waterfallBackMat = makeTriplanarRockMat({
    scale: 0.13,
    moss: 0.2,
    wetBase: 0.92,
    caustics: 0.15,
    strata: 0.95,
    disp: 0.16,
    doubleSide: true,
  });
  const waterfallBackWall = new THREE.Mesh(backWallGeo, waterfallBackMat);
  waterfallBackWall.position.set(0, -0.05, 0);
  gorgeGroup.add(waterfallBackWall);

  const upperBrinkGeo = new THREE.PlaneGeometry(10.6, 16.4, 52, 34);
  upperBrinkGeo.rotateX(-Math.PI / 2);
  const ubPos = upperBrinkGeo.attributes.position;
  for (let i = 0; i < ubPos.count; i++) {
    const lx = ubPos.getX(i);
    const lz = ubPos.getZ(i);
    const wz = lz - 9.15;
    const mainChannel = Math.exp(-Math.pow((lx + 1.25) / 3.1, 2)) * 0.42;
    const rightChannel = Math.exp(-Math.pow((lx - 2.95) / 1.45, 2)) * 0.34;
    const rockTooth = Math.exp(-Math.pow((lx - 1.85) / 0.72, 2)) * 0.32;
    const bankRise =
      Math.pow(Math.max(0, (Math.abs(lx) - 4.1) / 2.0), 1.6) * 0.95;
    const crag = (geoRidged(lx * 0.45, wz * 0.35, 3, 97) - 0.45) * 0.34;
    const lipDrop = smStep(wz, -2.5, -0.95) * 0.65;
    const y =
      5.1 - mainChannel - rightChannel + rockTooth + bankRise + crag - lipDrop;
    ubPos.setXYZ(i, lx, Math.max(4.52, y), wz);
  }
  upperBrinkGeo.computeVertexNormals();
  gorgeGroup.add(new THREE.Mesh(upperBrinkGeo, exteriorCliffMat));

  const shoulderRocks = [
    { x: -6.25, y: 4.92, z: -2.55, s: [1.95, 0.85, 1.85], rot: [0.05, 0.3, -0.08], seed: 21.3 },
    { x: 6.25, y: 4.96, z: -2.5, s: [1.95, 0.86, 1.8], rot: [0.04, -0.34, 0.1], seed: 27.9 },
    { x: -6.55, y: -2.05, z: 1.55, s: [2.15, 1.35, 2.05], rot: [0.04, 0.42, -0.06], seed: 18.4 },
    { x: 6.45, y: -1.95, z: 1.65, s: [2.1, 1.32, 2.0], rot: [0.05, -0.38, 0.08], seed: 19.6 },
  ];
  for (const rk of shoulderRocks) {
    const m = new THREE.Mesh(
      sculptAngularRock(new THREE.SphereGeometry(1, 24, 18), 0.36, rk.seed),
      exteriorCliffMat,
    );
    m.position.set(rk.x, rk.y, rk.z);
    m.scale.set(rk.s[0], rk.s[1], rk.s[2]);
    m.rotation.set(rk.rot[0], rk.rot[1], rk.rot[2]);
    gorgeGroup.add(m);
  }

  const cliffCrags: Array<[number, number, number, number, number, number, number, number]> = [
    [-7.6, -2.3, 2.8, 1.85, 2.1, 1.75, 0.45, 34.8],
    [-7.1, -3.2, 4.4, 1.65, 1.4, 1.55, 0.85, 36.2],
    [-8.8, -2.0, 5.6, 2.15, 2.2, 1.95, 0.3, 37.5],
    [7.7, -2.2, 3.0, 1.9, 2.1, 1.75, -0.55, 40.3],
    [7.0, -3.1, 4.6, 1.65, 1.4, 1.55, -0.8, 41.7],
    [8.9, -1.9, 5.8, 2.15, 2.2, 1.95, -0.35, 43.1],
  ];
  for (const [x, y, z, sx, sy, sz, ry, seed] of cliffCrags) {
    const m = new THREE.Mesh(
      sculptAngularRock(new THREE.SphereGeometry(1, 20, 14), 0.38, seed),
      exteriorCliffMat,
    );
    m.position.set(x, y, z);
    m.scale.set(sx, sy, sz);
    m.rotation.y = ry;
    gorgeGroup.add(m);
  }

  function addMountainRidge(
    zPos: number,
    width: number,
    depth: number,
    maxH: number,
    seed: number,
    yOff: number,
    peakSpread = 0.036,
  ) {
    const segX = isSoftwareGl ? 116 : 164;
    const segZ = isSoftwareGl ? 28 : 42;
    const geo = new THREE.PlaneGeometry(width, depth, segX, segZ);
    geo.rotateX(-Math.PI / 2);
    const p = geo.attributes.position;
    for (let i = 0; i < p.count; i++) {
      const x = p.getX(i);
      const z = p.getZ(i);
      const valleyDip =
        0.34 +
        0.66 *
          THREE.MathUtils.smoothstep(
            Math.abs(x + Math.sin(seed * 1.4) * 7.5),
            3.5,
            34.0,
          );
      const massif = geoFbm(
        x * 0.026 + seed,
        z * 0.034 - seed * 0.7,
        5,
        Math.floor(seed * 19) + 17,
      );
      // Sharp alpine arête crests & couloir ridges
      const arete = geoRidged(
        x * peakSpread - seed * 1.3,
        z * (peakSpread * 1.15) + seed * 0.5,
        5,
        Math.floor(seed * 23) + 89,
      );
      const sharpCrest = Math.pow(Math.max(0, arete), 1.95);
      const secondaryRidge = Math.pow(
        Math.max(
          0,
          geoRidged(
            x * (peakSpread * 2.1) + seed * 0.8,
            z * (peakSpread * 1.9) - seed * 1.2,
            4,
            Math.floor(seed * 29) + 131,
          ),
        ),
        2.15,
      );
      const cragDetail =
        (geoFbm(
          x * 0.16 + seed * 2.1,
          z * 0.15,
          3,
          Math.floor(seed * 31) + 151,
        ) -
          0.5) *
        3.2;

      const envZ = Math.pow(
        Math.max(0, Math.sin(((z + depth * 0.5) / depth) * Math.PI)),
        0.78,
      );
      const rawH =
        Math.pow(Math.max(0, massif), 1.28) * maxH * 0.44 +
        sharpCrest * maxH * 0.72 +
        secondaryRidge * maxH * 0.24 +
        cragDetail;
      // Subtle basalt step-terracing on cliff shoulders for crisp geological strata
      const terraced = rawH - Math.sin(rawH * 1.45) * 0.36;
      const h = terraced * valleyDip * envZ;
      p.setY(i, h + yOff);
    }
    geo.computeVertexNormals();
    const mesh = new THREE.Mesh(geo, mountainRidgeMat);
    mesh.position.set(0, 0, zPos);
    gorgeGroup.add(mesh);
  }
  addMountainRidge(-38, 138, 34, 15.2, 2.1, 3.8, 0.044);
  addMountainRidge(-66, 178, 46, 23.8, 4.9, 4.8, 0.036);
  addMountainRidge(-102, 236, 58, 33.5, 7.6, 5.4, 0.028);

  const riverRockSpecs = [
    { x: -3.25, y: -4.26, z: 7.4, sx: 1.32, sy: 0.62, sz: 1.15, r: 1.14, wake: 1.0, seed: 31.4 },
    { x: 2.75, y: -4.3, z: 9.2, sx: 1.16, sy: 0.52, sz: 1.02, r: 1.0, wake: 1.0, seed: 42.7 },
    { x: -5.15, y: -3.96, z: 10.6, sx: 1.82, sy: 0.88, sz: 1.52, r: 1.48, wake: 0.88, seed: 53.2 },
    { x: 4.95, y: -4.0, z: 6.4, sx: 1.62, sy: 0.8, sz: 1.38, r: 1.34, wake: 0.88, seed: 64.8 },
    { x: -0.95, y: -4.42, z: 12.1, sx: 0.88, sy: 0.36, sz: 0.76, r: 0.78, wake: 0.92, seed: 75.1 },
    { x: 4.45, y: -4.1, z: 12.6, sx: 1.46, sy: 0.68, sz: 1.28, r: 1.22, wake: 0.84, seed: 86.5 },
  ];
  const riverRockUniforms = riverRockSpecs.map(
    (rk) => new THREE.Vector4(rk.x, rk.z, rk.r, rk.wake),
  );

  for (const rk of riverRockSpecs) {
    const bGeo = sculptAngularRock(
      new THREE.SphereGeometry(1, 24, 18),
      0.36,
      rk.seed,
    );
    const b = new THREE.Mesh(bGeo, riverBoulderMat);
    b.position.set(rk.x, rk.y, rk.z);
    b.scale.set(rk.sx, rk.sy, rk.sz);
    b.rotation.set(
      0.08 * Math.sin(rk.seed),
      rk.seed,
      0.06 * Math.cos(rk.seed),
    );
    gorgeGroup.add(b);
  }

  const bankClusterSeeds: Array<[number, number, number, number, number, number, number]> = [
    [-1, 3.2, 0.3, 1.55, 0.62, 1.3, 101.2],
    [-1, 5.4, 0.1, 1.45, 0.52, 1.2, 104.6],
    [-1, 7.6, 0.5, 1.7, 0.64, 1.42, 108.1],
    [-1, 9.4, 0.05, 1.15, 0.4, 0.98, 111.5],
    [-1, 11.6, 1.1, 1.95, 0.72, 1.6, 114.9],
    [-1, 13.4, 0.25, 1.3, 0.44, 1.12, 118.3],
    [-1, 15.2, 1.5, 2.05, 0.76, 1.65, 121.7],
    [-1, 6.4, 2.1, 1.85, 0.78, 1.55, 125.1],
    [-1, 8.6, -0.3, 0.78, 0.28, 0.68, 128.4],
    [-1, 12.8, -0.25, 0.72, 0.26, 0.64, 131.8],
    [1, 3.4, 0.3, 1.6, 0.64, 1.32, 201.3],
    [1, 5.2, 0.6, 1.75, 0.68, 1.48, 204.7],
    [1, 7.8, 0.15, 1.32, 0.48, 1.12, 208.2],
    [1, 9.6, 0.85, 1.82, 0.68, 1.5, 211.6],
    [1, 11.4, 0.1, 1.22, 0.42, 1.04, 215.0],
    [1, 13.6, 1.2, 1.95, 0.72, 1.62, 218.4],
    [1, 15.5, 0.45, 1.52, 0.54, 1.3, 221.8],
    [1, 6.9, 2.2, 1.88, 0.76, 1.56, 225.2],
    [1, 8.4, -0.3, 0.8, 0.3, 0.7, 228.5],
    [1, 10.6, -0.25, 0.7, 0.26, 0.62, 231.9],
  ];
  for (const [side, z, dInland, sx, sy, sz, seed] of bankClusterSeeds) {
    const sxEdge = getShorelineX(z, side);
    const wx = sxEdge + side * dInland;
    const wy = evalSideTerrainY(wx, z, dInland, side) + sy * 0.08;
    const m = new THREE.Mesh(
      sculptAngularRock(new THREE.SphereGeometry(1, 20, 14), 0.42, seed),
      riverBoulderMat,
    );
    m.position.set(wx, wy, z);
    m.scale.set(sx, sy, sz);
    m.rotation.set(0.1 * Math.sin(seed), seed * 1.3, 0.08 * Math.cos(seed));
    gorgeGroup.add(m);
  }

  const fernGeo = new THREE.PlaneGeometry(1.15, 1.55, 2, 5);
  fernGeo.translate(0, 0.775, 0);
  const fPos = fernGeo.attributes.position;
  for (let i = 0; i < fPos.count; i++) {
    const fy = Math.max(0, fPos.getY(i));
    fPos.setZ(i, Math.pow(fy / 1.55, 1.8) * 0.48);
  }
  fernGeo.computeVertexNormals();

  const fernMat = new THREE.MeshStandardMaterial({
    map: fernTex,
    alphaTest: 0.34,
    roughness: 0.78,
    metalness: 0.0,
    side: THREE.DoubleSide,
  });

  function buildFernClusters(
    parent: THREE.Object3D,
    anchors: Array<[number, number, number, number]>,
  ) {
    const total = anchors.length * 6;
    const inst = new THREE.InstancedMesh(fernGeo, fernMat, total);
    const dummy = new THREE.Object3D();
    let idx = 0;
    anchors.forEach(([ax, ay, az, sc], aIdx) => {
      for (let k = 0; k < 6; k++) {
        const ang = (k / 6) * Math.PI * 2 + aIdx * 0.9;
        dummy.position.set(
          ax + Math.cos(ang) * 0.38,
          ay - 0.12,
          az + Math.sin(ang) * 0.38,
        );
        dummy.rotation.set(
          0.56 + (k % 3) * 0.16,
          ang,
          k % 2 === 0 ? 0.12 : -0.12,
        );
        const s = sc * (0.72 + ((aIdx + k) % 3) * 0.18);
        dummy.scale.set(s, s, s);
        dummy.updateMatrix();
        inst.setMatrixAt(idx++, dummy.matrix);
      }
    });
    inst.instanceMatrix.needsUpdate = true;
    parent.add(inst);
    return inst;
  }

  const bankFernSpec: Array<[number, number, number, number]> = [
    [-1, 5.2, 1.4, 0.95],
    [-1, 7.6, 1.2, 1.02],
    [-1, 10.2, 1.4, 1.08],
    [-1, 12.8, 1.6, 1.12],
    [-1, 15.2, 1.4, 1.05],
    [-1, -2.5, 5.8, 1.15],
    [1, 5.4, 1.5, 0.95],
    [1, 7.8, 1.3, 1.04],
    [1, 10.4, 1.5, 1.08],
    [1, 13.0, 1.5, 1.12],
    [1, 15.4, 1.3, 1.05],
    [1, -2.4, 6.0, 1.15],
  ];
  const extFernAnchors: Array<[number, number, number, number]> = [];
  for (const [side, z, dInland, sc] of bankFernSpec) {
    const sxEdge = getShorelineX(z, side);
    const wx = sxEdge + side * dInland;
    const wy = evalSideTerrainY(wx, z, dInland, side);
    const wy2 = evalSideTerrainY(wx + side * 0.5, z, dInland + 0.5, side);
    if (Math.abs(wy2 - wy) / 0.5 < 1.15) {
      extFernAnchors.push([wx, wy - 0.18, z, sc]);
    }
  }
  const extFerns = buildFernClusters(gorgeGroup, extFernAnchors);

  const grassGeo = new THREE.PlaneGeometry(1.18, 1.02, 1, 2);
  grassGeo.translate(0, 0.44, 0);
  const grassMat = new THREE.MeshStandardMaterial({
    map: grassTex,
    alphaTest: 0.30,
    roughness: 0.84,
    metalness: 0.0,
    side: THREE.DoubleSide,
  });
  const grassSpots: Array<[number, number, number, number]> = [];
  for (const side of [-1, 1]) {
    for (let k = 0; k < 28; k++) {
      const z = 5.0 + (k / 27) * 13.5 + Math.sin(k * 3.7 + side) * 0.3;
      const dInland = 0.65 + ((k * 7) % 4) * 0.8 + Math.cos(k * 2.3) * 0.2;
      const wx = getShorelineX(z, side) + side * dInland;
      const wy = evalSideTerrainY(wx, z, dInland, side);
      const wyStep = evalSideTerrainY(wx + side * 0.5, z, dInland + 0.5, side);
      const slope = Math.abs(wyStep - wy) / 0.5;
      if (wy > -4.05 && wy < 2.2 && slope < 0.92) {
        grassSpots.push([wx, wy - 0.16, z, 0.78 + (k % 4) * 0.15]);
      }
    }
  }
  const extGrass = new THREE.InstancedMesh(
    grassGeo,
    grassMat,
    grassSpots.length * 2,
  );
  {
    const dummy = new THREE.Object3D();
    let gi = 0;
    grassSpots.forEach(([gx, gy, gz, sc], idx) => {
      for (let cross = 0; cross < 2; cross++) {
        dummy.position.set(gx, gy, gz);
        dummy.rotation.set(0.08, idx * 1.1 + cross * (Math.PI * 0.5), 0);
        dummy.scale.set(sc, sc, sc);
        dummy.updateMatrix();
        extGrass.setMatrixAt(gi++, dummy.matrix);
      }
    });
    extGrass.instanceMatrix.needsUpdate = true;
    gorgeGroup.add(extGrass);
  }

  // Recursive fractal canyon conifers with tapered limbs and alpha-masked pine boughs
  function buildFractalTrees(parent: THREE.Object3D) {
    interface BranchSeg {
      start: THREE.Vector3;
      end: THREE.Vector3;
      radius: number;
    }
    interface BoughCard {
      pos: THREE.Vector3;
      quat: THREE.Quaternion;
      scale: THREE.Vector3;
      tint: THREE.Color;
    }
    const branchSegs: BranchSeg[] = [];
    const boughCards: BoughCard[] = [];

    let tSeed = 4219;
    const tRand = () => {
      tSeed = (tSeed * 16807) % 2147483647;
      return (tSeed - 1) / 2147483646;
    };

    const upVec = new THREE.Vector3(0, 1, 0);
    const tmpDir = new THREE.Vector3();
    const tmpQuat = new THREE.Quaternion();
    const tmpEuler = new THREE.Euler();

    function growFractalBranch(
      origin: THREE.Vector3,
      dir: THREE.Vector3,
      length: number,
      radius: number,
      depth: number,
      maxDepth: number,
    ) {
      const end = origin.clone().addScaledVector(dir, length);
      branchSegs.push({ start: origin.clone(), end, radius });

      if (depth >= maxDepth) {
        for (let c = 0; c < 2; c++) {
          const cardDir = dir.clone().normalize();
          tmpQuat.setFromUnitVectors(upVec, cardDir);
          tmpEuler.setFromQuaternion(tmpQuat);
          tmpEuler.y += c * (Math.PI * 0.5) + (tRand() - 0.5) * 0.7;
          tmpEuler.x += 0.18 + (tRand() - 0.5) * 0.25;
          const q = new THREE.Quaternion().setFromEuler(tmpEuler);
          const s = length * (1.25 + tRand() * 0.45);
          const shade = 0.72 + tRand() * 0.34;
          boughCards.push({
            pos: origin.clone().lerp(end, 0.55 + c * 0.22),
            quat: q,
            scale: new THREE.Vector3(s * 1.15, s * 1.05, s),
            tint: new THREE.Color(0.86 * shade, 1.0 * shade, 0.88 * shade),
          });
        }
        return;
      }

      const subCount = depth === 0 ? 3 : 2;
      for (let i = 0; i < subCount; i++) {
        const yaw = (i / subCount) * Math.PI * 2 + tRand() * 1.2 + depth * 1.7;
        const spread = depth === 0 ? 0.48 + tRand() * 0.24 : 0.56 + tRand() * 0.26;
        const nextDir = dir
          .clone()
          .add(
            new THREE.Vector3(
              Math.cos(yaw) * spread,
              depth === 0 ? 0.22 : -0.06 + tRand() * 0.16,
              Math.sin(yaw) * spread,
            ),
          )
          .normalize();
        const anchor = origin.clone().lerp(end, depth === 0 ? 0.58 + i * 0.13 : 0.72);
        growFractalBranch(
          anchor,
          nextDir,
          length * (0.64 + tRand() * 0.1),
          radius * 0.62,
          depth + 1,
          maxDepth,
        );
      }

      if (depth === 0) {
        // Crown spire continuation
        const spireDir = dir
          .clone()
          .add(new THREE.Vector3((tRand() - 0.5) * 0.08, 0.2, (tRand() - 0.5) * 0.08))
          .normalize();
        growFractalBranch(
          end,
          spireDir,
          length * 0.62,
          radius * 0.58,
          depth + 1,
          maxDepth,
        );
      }
    }

    const treeSpecs: Array<[number, number, number, number]> = [
      // [side, z, dInland, heightScale]
      [-1, -12.5, 9.2, 1.32],
      [-1, -9.2, 6.4, 1.18],
      [-1, -6.5, 11.4, 1.44],
      [-1, -3.4, 8.6, 1.12],
      [-1, 0.6, 10.2, 1.28],
      [-1, 4.2, 12.2, 1.36],
      [-1, 7.8, 9.8, 1.15],
      [-1, 11.6, 11.2, 1.24],
      [1, -13.0, 9.6, 1.35],
      [1, -9.6, 6.8, 1.16],
      [1, -6.2, 11.8, 1.42],
      [1, -2.8, 8.8, 1.14],
      [1, 1.2, 10.5, 1.26],
      [1, 5.0, 12.6, 1.38],
      [1, 8.6, 10.1, 1.18],
      [1, 12.4, 11.6, 1.22],
    ];

    const activeSpecs = isSoftwareGl ? treeSpecs.filter((_, idx) => idx % 2 === 0) : treeSpecs;
    for (const [side, z, dInland, sc] of activeSpecs) {
      const wx = getShorelineX(z, side) + side * dInland;
      const wy = evalSideTerrainY(wx, z, dInland, side) - 0.25;
      const lean = new THREE.Vector3(
        -side * (0.04 + tRand() * 0.06),
        1.0,
        (tRand() - 0.5) * 0.08,
      ).normalize();
      growFractalBranch(
        new THREE.Vector3(wx, wy, z),
        lean,
        2.35 * sc,
        0.16 * sc,
        0,
        2,
      );
    }

    const barkGeo = new THREE.CylinderGeometry(0.62, 1.0, 1.0, 6, 1);
    barkGeo.translate(0, 0.5, 0);
    const barkMat = new THREE.MeshStandardMaterial({
      color: '#2c241e',
      roughness: 0.92,
      metalness: 0.02,
    });
    const barkInst = new THREE.InstancedMesh(barkGeo, barkMat, branchSegs.length);
    barkInst.castShadow = !isSoftwareGl;
    barkInst.receiveShadow = !isSoftwareGl;

    const dummy = new THREE.Object3D();
    branchSegs.forEach((seg, idx) => {
      tmpDir.subVectors(seg.end, seg.start);
      const len = Math.max(0.05, tmpDir.length());
      tmpDir.divideScalar(len);
      dummy.position.copy(seg.start);
      dummy.quaternion.setFromUnitVectors(upVec, tmpDir);
      dummy.scale.set(seg.radius, len, seg.radius);
      dummy.updateMatrix();
      barkInst.setMatrixAt(idx, dummy.matrix);
    });
    barkInst.instanceMatrix.needsUpdate = true;
    parent.add(barkInst);

    const boughGeo = new THREE.PlaneGeometry(1.0, 1.12, 1, 1);
    const boughMat = new THREE.MeshStandardMaterial({
      map: pineFoliageTex,
      alphaTest: 0.42,
      roughness: 0.82,
      metalness: 0.0,
      side: THREE.DoubleSide,
    });
    const boughInst = new THREE.InstancedMesh(boughGeo, boughMat, boughCards.length);
    boughInst.castShadow = !isSoftwareGl;
    boughInst.receiveShadow = !isSoftwareGl;
    boughCards.forEach((card, idx) => {
      dummy.position.copy(card.pos);
      dummy.quaternion.copy(card.quat);
      dummy.scale.copy(card.scale);
      dummy.updateMatrix();
      boughInst.setMatrixAt(idx, dummy.matrix);
      boughInst.setColorAt(idx, card.tint);
    });
    boughInst.instanceMatrix.needsUpdate = true;
    if (boughInst.instanceColor) boughInst.instanceColor.needsUpdate = true;
    parent.add(boughInst);
  }
  buildFractalTrees(gorgeGroup);

  // Space-colonization gnarled blossom trees + instanced translucent blossoms + drifting petals
  function buildSpaceColonizationBlossoms(parent: THREE.Group) {
    interface ColonNode {
      pos: THREE.Vector3;
      parentIdx: number;
      dir: THREE.Vector3;
      count: number;
      radius: number;
      children: number;
    }

    const barkPositions: number[] = [];
    const barkNormals: number[] = [];
    const barkIndices: number[] = [];
    let barkVertOffset = 0;

    const addBranchTube = (
      p0: THREE.Vector3,
      p1: THREE.Vector3,
      r0: number,
      r1: number,
      radialSegs = 6,
    ) => {
      const axis = new THREE.Vector3().subVectors(p1, p0);
      const len = axis.length();
      if (len < 0.02) return;
      const dir = axis.clone().divideScalar(len);
      const upRef =
        Math.abs(dir.y) > 0.9
          ? new THREE.Vector3(1, 0, 0)
          : new THREE.Vector3(0, 1, 0);
      const u = new THREE.Vector3().crossVectors(upRef, dir).normalize();
      const v = new THREE.Vector3().crossVectors(dir, u).normalize();

      for (let i = 0; i <= radialSegs; i++) {
        const theta = (i / radialSegs) * Math.PI * 2;
        const c = Math.cos(theta);
        const s = Math.sin(theta);
        const nx = u.x * c + v.x * s;
        const ny = u.y * c + v.y * s;
        const nz = u.z * c + v.z * s;
        barkPositions.push(p0.x + nx * r0, p0.y + ny * r0, p0.z + nz * r0);
        barkNormals.push(nx, ny, nz);
        barkPositions.push(p1.x + nx * r1, p1.y + ny * r1, p1.z + nz * r1);
        barkNormals.push(nx, ny, nz);
      }
      for (let i = 0; i < radialSegs; i++) {
        const a = barkVertOffset + i * 2;
        const b = a + 1;
        const cIdx = a + 2;
        const d = a + 3;
        barkIndices.push(a, cIdx, b, b, cIdx, d);
      }
      barkVertOffset += (radialSegs + 1) * 2;
    };

    const blossomAnchors: Array<{
      pos: THREE.Vector3;
      scale: number;
      rotY: number;
      rotX: number;
      rotZ: number;
      tint: THREE.Color;
    }> = [];

    const treeConfigs = [
      {
        root: new THREE.Vector3(-7.7, -2.2, 7.2),
        crownCenter: new THREE.Vector3(-6.1, 1.45, 6.7),
        crownRadii: new THREE.Vector3(2.45, 1.45, 2.0),
        seed: 17,
        attractors: 120,
        stepLen: 0.42,
      },
      {
        root: new THREE.Vector3(7.6, -1.9, 7.7),
        crownCenter: new THREE.Vector3(6.0, 1.6, 7.1),
        crownRadii: new THREE.Vector3(2.4, 1.4, 2.0),
        seed: 43,
        attractors: 115,
        stepLen: 0.42,
      },
      {
        root: new THREE.Vector3(-6.6, 5.1, 2.1),
        crownCenter: new THREE.Vector3(-5.2, 6.95, 2.7),
        crownRadii: new THREE.Vector3(2.0, 1.1, 1.65),
        seed: 89,
        attractors: 80,
        stepLen: 0.38,
      },
    ];

    const palette = [
      new THREE.Color(0xf4e8ec),
      new THREE.Color(0xead4dc),
      new THREE.Color(0xe2c4d0),
      new THREE.Color(0xf6f0f2),
    ];

    for (const cfg of treeConfigs) {
      let s = cfg.seed * 9301 + 49297;
      const rand = () => {
        s = (s * 16807) % 2147483647;
        return (s - 1) / 2147483646;
      };

      // Generate organic attractor cloud
      const attractors: THREE.Vector3[] = [];
      for (let i = 0; i < cfg.attractors; i++) {
        const theta = rand() * Math.PI * 2;
        const u = rand() * 2 - 1;
        const r = Math.cbrt(rand());
        const sU = Math.sqrt(Math.max(0, 1 - u * u));
        attractors.push(
          new THREE.Vector3(
            cfg.crownCenter.x + sU * Math.cos(theta) * r * cfg.crownRadii.x,
            cfg.crownCenter.y + u * r * cfg.crownRadii.y,
            cfg.crownCenter.z + sU * Math.sin(theta) * r * cfg.crownRadii.z,
          ),
        );
      }

      // Seed root trunk curving gracefully toward crown center
      const nodes: ColonNode[] = [
        {
          pos: cfg.root.clone(),
          parentIdx: -1,
          dir: new THREE.Vector3(0, 1, 0),
          count: 0,
          radius: 0.04,
          children: 0,
        },
      ];
      const trunkDir = new THREE.Vector3()
        .subVectors(cfg.crownCenter, cfg.root)
        .normalize();
      for (let k = 1; k <= 5; k++) {
        const prev = nodes[nodes.length - 1];
        const nextPos = prev.pos
          .clone()
          .addScaledVector(trunkDir, cfg.stepLen * 1.15);
        nextPos.y += 0.14;
        nextPos.x += Math.sin(k * 1.1 + cfg.seed) * 0.12;
        nodes.push({
          pos: nextPos,
          parentIdx: nodes.length - 1,
          dir: new THREE.Vector3(),
          count: 0,
          radius: 0.04,
          children: 0,
        });
      }

      const influenceDist = 3.2;
      const killDist = 0.65;
      const maxIterations = 24;
      const maxNodes = 165;

      for (let iter = 0; iter < maxIterations; iter++) {
        if (attractors.length === 0 || nodes.length >= maxNodes) break;
        for (const n of nodes) {
          n.dir.set(0, 0, 0);
          n.count = 0;
        }
        for (let a = attractors.length - 1; a >= 0; a--) {
          const att = attractors[a];
          let closestIdx = -1;
          let closestDist = influenceDist;
          for (let ni = 0; ni < nodes.length; ni++) {
            const d = nodes[ni].pos.distanceTo(att);
            if (d < killDist) {
              closestIdx = -2;
              break;
            }
            if (d < closestDist) {
              closestDist = d;
              closestIdx = ni;
            }
          }
          if (closestIdx === -2) {
            attractors.splice(a, 1);
          } else if (closestIdx >= 0) {
            nodes[closestIdx].dir.add(
              new THREE.Vector3().subVectors(att, nodes[closestIdx].pos).normalize(),
            );
            nodes[closestIdx].count += 1;
          }
        }

        let grew = false;
        const currentLen = nodes.length;
        for (let ni = 0; ni < currentLen; ni++) {
          const n = nodes[ni];
          if (n.count > 0 && nodes.length < maxNodes) {
            n.dir.divideScalar(n.count).normalize();
            const newPos = n.pos.clone().addScaledVector(n.dir, cfg.stepLen);
            nodes.push({
              pos: newPos,
              parentIdx: ni,
              dir: new THREE.Vector3(),
              count: 0,
              radius: 0.032,
              children: 0,
            });
            n.children += 1;
            grew = true;
          }
        }
        if (!grew) break;
      }

      // Da Vinci pipe-model radius accumulation from tips back to root
      for (let ni = nodes.length - 1; ni >= 1; ni--) {
        const node = nodes[ni];
        const parentNode = nodes[node.parentIdx];
        parentNode.radius = Math.min(
          0.32,
          Math.pow(
            Math.pow(parentNode.radius, 2.2) + Math.pow(node.radius, 2.2),
            1 / 2.2,
          ),
        );
      }
      nodes[0].radius = Math.max(nodes[0].radius, 0.24);

      for (let ni = 1; ni < nodes.length; ni++) {
        const node = nodes[ni];
        const parentNode = nodes[node.parentIdx];
        addBranchTube(
          parentNode.pos,
          node.pos,
          parentNode.radius,
          node.radius,
          node.radius > 0.1 ? 7 : 5,
        );

        // Anchor translucent blossom clusters near terminal and outer space-colonization shoots
        if (ni > 5 && (node.children <= 1 || rand() > 0.55)) {
          const clustersHere = node.children === 0 ? 2 : 1;
          for (let c = 0; c < clustersHere; c++) {
            blossomAnchors.push({
              pos: new THREE.Vector3(
                node.pos.x + (rand() - 0.5) * 0.56,
                node.pos.y + (rand() - 0.35) * 0.42,
                node.pos.z + (rand() - 0.5) * 0.56,
              ),
              scale: 0.62 + rand() * 0.44,
              rotY: rand() * Math.PI * 2,
              rotX: (rand() - 0.5) * 0.65,
              rotZ: (rand() - 0.5) * 0.65,
              tint: palette[Math.floor(rand() * palette.length)],
            });
          }
        }
      }
    }

    const barkGeo = new THREE.BufferGeometry();
    barkGeo.setAttribute(
      'position',
      new THREE.Float32BufferAttribute(barkPositions, 3),
    );
    barkGeo.setAttribute(
      'normal',
      new THREE.Float32BufferAttribute(barkNormals, 3),
    );
    barkGeo.setIndex(barkIndices);
    const barkMat = new THREE.MeshStandardMaterial({
      color: 0x221a17,
      roughness: 0.88,
      metalness: 0.04,
    });
    const barkMesh = new THREE.Mesh(barkGeo, barkMat);
    barkMesh.castShadow = !isSoftwareGl;
    barkMesh.receiveShadow = !isSoftwareGl;
    parent.add(barkMesh);

    // Delicate crossed card blossom spray geometry
    const cardA = new THREE.PlaneGeometry(0.62, 0.62);
    const cardB = new THREE.PlaneGeometry(0.62, 0.62);
    cardB.rotateY(Math.PI * 0.5);
    const cardC = new THREE.PlaneGeometry(0.56, 0.56);
    cardC.rotateX(Math.PI * 0.42);
    const blossomGeo = new THREE.BufferGeometry();
    const parts = [cardA, cardB, cardC];
    const bPos: number[] = [];
    const bNorm: number[] = [];
    const bUv: number[] = [];
    const bIdx: number[] = [];
    let bOff = 0;
    for (const part of parts) {
      const pAttr = part.attributes.position;
      const nAttr = part.attributes.normal;
      const uAttr = part.attributes.uv;
      for (let i = 0; i < pAttr.count; i++) {
        bPos.push(pAttr.getX(i), pAttr.getY(i), pAttr.getZ(i));
        bNorm.push(nAttr.getX(i), nAttr.getY(i), nAttr.getZ(i));
        bUv.push(uAttr.getX(i), uAttr.getY(i));
      }
      const idx = part.index!;
      for (let i = 0; i < idx.count; i++) {
        bIdx.push(idx.getX(i) + bOff);
      }
      bOff += pAttr.count;
      part.dispose();
    }
    blossomGeo.setAttribute('position', new THREE.Float32BufferAttribute(bPos, 3));
    blossomGeo.setAttribute('normal', new THREE.Float32BufferAttribute(bNorm, 3));
    blossomGeo.setAttribute('uv', new THREE.Float32BufferAttribute(bUv, 2));
    blossomGeo.setIndex(bIdx);

    const blossomMat = new THREE.ShaderMaterial({
      vertexShader: BLOSSOM_VERT,
      fragmentShader: BLOSSOM_FRAG,
      uniforms: {
        uMap: { value: blossomTex },
        uTime: sharedEnv.uTime,
        uFogColor: sharedEnv.uFogColor,
        uFogDensity: sharedEnv.uFogDensity,
      },
      side: THREE.DoubleSide,
      transparent: false,
    });

    const blossomInst = new THREE.InstancedMesh(
      blossomGeo,
      blossomMat,
      blossomAnchors.length,
    );
    blossomInst.frustumCulled = false;
    const dummyObj = new THREE.Object3D();
    blossomAnchors.forEach((b, idx) => {
      dummyObj.position.copy(b.pos);
      dummyObj.rotation.set(b.rotX, b.rotY, b.rotZ);
      dummyObj.scale.setScalar(b.scale);
      dummyObj.updateMatrix();
      blossomInst.setMatrixAt(idx, dummyObj.matrix);
      blossomInst.setColorAt(idx, b.tint);
    });
    blossomInst.instanceMatrix.needsUpdate = true;
    if (blossomInst.instanceColor) blossomInst.instanceColor.needsUpdate = true;
    parent.add(blossomInst);

    // Gently drifting blossom petals floating through the waterfall mist
    const petalCount = isSoftwareGl ? 65 : 180;
    const petalPositions = new Float32Array(petalCount * 3);
    const petalPhases = new Float32Array(petalCount);
    const petalScales = new Float32Array(petalCount);
    for (let i = 0; i < petalCount; i++) {
      const f1 = Math.sin(i * 12.9898) * 43758.5453;
      const r1 = f1 - Math.floor(f1);
      const f2 = Math.sin(i * 78.233 + 1.4) * 24634.6345;
      const r2 = f2 - Math.floor(f2);
      const f3 = Math.sin(i * 45.164 + 3.1) * 19532.1234;
      const r3 = f3 - Math.floor(f3);
      petalPositions[i * 3] = (r1 - 0.5) * 13.5;
      petalPositions[i * 3 + 1] = -2 + r2 * 8.0;
      petalPositions[i * 3 + 2] = 1.5 + r3 * 12.5;
      petalPhases[i] = r2;
      petalScales[i] = 0.7 + r1 * 0.9;
    }
    const petalGeo = new THREE.BufferGeometry();
    petalGeo.setAttribute(
      'position',
      new THREE.BufferAttribute(petalPositions, 3),
    );
    petalGeo.setAttribute('aPhase', new THREE.BufferAttribute(petalPhases, 1));
    petalGeo.setAttribute('aScale', new THREE.BufferAttribute(petalScales, 1));
    const petalMat = new THREE.ShaderMaterial({
      vertexShader: PETAL_DRIFT_VERT,
      fragmentShader: PETAL_DRIFT_FRAG,
      uniforms: { uTime: sharedEnv.uTime },
      transparent: true,
      depthWrite: false,
    });
    const driftingPetals = new THREE.Points(petalGeo, petalMat);
    driftingPetals.renderOrder = 4;
    parent.add(driftingPetals);
  }
  buildSpaceColonizationBlossoms(gorgeGroup);

  // Composite 6-part stone sanctuary lanterns (toro) with warm flickering lights and volumetric halos
  const lanternRigs: Array<{
    light: THREE.PointLight | null;
    halo: THREE.Sprite;
    baseIntensity: number;
    phase: number;
  }> = [];

  function addStoneLantern(
    parent: THREE.Group,
    x: number,
    y: number,
    z: number,
    scale: number,
    withPointLight: boolean,
    phase: number,
  ) {
    const group = new THREE.Group();
    group.position.set(x, y, z);
    group.scale.setScalar(scale);

    const stoneMat = new THREE.MeshStandardMaterial({
      color: 0x3b413d,
      roughness: 0.9,
      metalness: 0.05,
    });
    const darkMossStoneMat = new THREE.MeshStandardMaterial({
      color: 0x2a332b,
      roughness: 0.94,
      metalness: 0.02,
    });
    const glowCoreMat = new THREE.MeshPhysicalMaterial({
      color: 0xffe4b2,
      emissive: 0xffb75e,
      emissiveIntensity: 1.65,
      roughness: 0.34,
      metalness: 0.0,
      clearcoat: 0.45,
      clearcoatRoughness: 0.28,
      transparent: true,
      opacity: 0.92,
    });

    // Grounded contact ambient-occlusion disc beneath the plinth
    const contactAoGeo = new THREE.CircleGeometry(0.76, 18);
    contactAoGeo.rotateX(-Math.PI / 2);
    const contactAoMat = new THREE.MeshBasicMaterial({
      color: 0x05090b,
      transparent: true,
      opacity: 0.44,
      depthWrite: false,
      polygonOffset: true,
      polygonOffsetFactor: -1,
      polygonOffsetUnits: -1,
    });
    const contactAo = new THREE.Mesh(contactAoGeo, contactAoMat);
    contactAo.position.y = 0.015;
    group.add(contactAo);

    // 1. Stepped basalt plinth
    const basePlinth = new THREE.Mesh(
      new THREE.CylinderGeometry(0.42, 0.52, 0.24, 6),
      darkMossStoneMat,
    );
    basePlinth.position.y = 0.12;
    basePlinth.castShadow = !isSoftwareGl;
    basePlinth.receiveShadow = !isSoftwareGl;
    group.add(basePlinth);

    // 2. Carved tapered pillar shaft
    const shaft = new THREE.Mesh(
      new THREE.CylinderGeometry(0.18, 0.24, 0.72, 6),
      stoneMat,
    );
    shaft.position.y = 0.58;
    shaft.castShadow = !isSoftwareGl;
    shaft.receiveShadow = !isSoftwareGl;
    group.add(shaft);

    // 3. Flared mid-platform (chudai)
    const midDeck = new THREE.Mesh(
      new THREE.CylinderGeometry(0.46, 0.24, 0.2, 6),
      stoneMat,
    );
    midDeck.position.y = 1.02;
    midDeck.castShadow = !isSoftwareGl;
    midDeck.receiveShadow = !isSoftwareGl;
    group.add(midDeck);

    // 4. Glowing warm translucent shoji flame firebox core + 4 stone corner posts
    const fireCore = new THREE.Mesh(
      new THREE.CylinderGeometry(0.22, 0.22, 0.36, 6),
      glowCoreMat,
    );
    fireCore.position.y = 1.3;
    group.add(fireCore);

    const postGeo = new THREE.BoxGeometry(0.06, 0.38, 0.06);
    for (let p = 0; p < 4; p++) {
      const ang = (p * Math.PI) / 2 + Math.PI / 4;
      const post = new THREE.Mesh(postGeo, darkMossStoneMat);
      post.position.set(Math.cos(ang) * 0.24, 1.3, Math.sin(ang) * 0.24);
      post.castShadow = !isSoftwareGl;
      group.add(post);
    }

    // 5. Curved pagoda eaves roof (kasa)
    const roof = new THREE.Mesh(
      new THREE.ConeGeometry(0.62, 0.34, 6),
      darkMossStoneMat,
    );
    roof.position.y = 1.65;
    roof.castShadow = !isSoftwareGl;
    roof.receiveShadow = !isSoftwareGl;
    group.add(roof);

    // 6. Carved lotus finial (hoju)
    const finial = new THREE.Mesh(
      new THREE.SphereGeometry(0.11, 8, 6),
      stoneMat,
    );
    finial.position.y = 1.86;
    finial.castShadow = !isSoftwareGl;
    group.add(finial);

    // Additive volumetric lantern halo
    const haloMat = new THREE.SpriteMaterial({
      map: lanternHaloTex,
      color: 0xffc67a,
      transparent: true,
      opacity: 0.78,
      blending: THREE.AdditiveBlending,
      depthWrite: false,
    });
    const halo = new THREE.Sprite(haloMat);
    halo.position.y = 1.32;
    halo.scale.set(2.1, 2.1, 1);
    halo.renderOrder = 4;
    group.add(halo);

    let light: THREE.PointLight | null = null;
    const baseIntensity = 3.2;
    if (withPointLight) {
      light = new THREE.PointLight(0xffb866, baseIntensity, 14, 1.7);
      light.position.set(0, 1.34, 0);
      group.add(light);
    }

    parent.add(group);
    lanternRigs.push({ light, halo, baseIntensity, phase });
  }

  addStoneLantern(gorgeGroup, -5.2, -3.55, 10.6, 0.92, !isSoftwareGl, 0.4);
  addStoneLantern(gorgeGroup, 5.1, -3.50, 9.8, 0.88, !isSoftwareGl, 2.1);

  const upperRiverMat = new THREE.ShaderMaterial({
    vertexShader: WATER_SURFACE_VERT,
    fragmentShader: WATER_SURFACE_FRAG,
    uniforms: {
      uTime: sharedEnv.uTime,
      uFogColor: sharedEnv.uFogColor,
      uFogDensity: sharedEnv.uFogDensity,
      uIsCavern: { value: 0.0 },
      uIsUpperRiver: { value: 1.0 },
      uRiverRocks: { value: riverRockUniforms },
      uFlowMapTex: { value: flowMapTex },
      uReflectionTex: { value: dummyReflTex },
      uHasPlanarRefl: { value: 0.0 },
    },
    transparent: true,
  });
  const upperRiverGeo = new THREE.PlaneGeometry(10.8, 16.0, 32, 36);
  upperRiverGeo.rotateX(-Math.PI / 2);
  const urPos = upperRiverGeo.attributes.position;
  for (let i = 0; i < urPos.count; i++) {
    const lx = urPos.getX(i);
    const lz = urPos.getZ(i);
    const wz = lz - 9.05;
    const crestBend = THREE.MathUtils.smoothstep(wz, -2.6, -1.05) * 0.34;
    urPos.setXYZ(i, lx, 5.24 - crestBend, wz);
  }
  upperRiverGeo.computeVertexNormals();
  const upperRiverMesh = new THREE.Mesh(upperRiverGeo, upperRiverMat);
  upperRiverMesh.renderOrder = 1;
  gorgeGroup.add(upperRiverMesh);

  const waterfallMaterials: THREE.ShaderMaterial[] = [];
  const exteriorWaterfallMats: THREE.ShaderMaterial[] = [];
  const curtainLayers = [
    { w: 8.2, h: 10.42, x: -0.15, y: 0.28, z: -0.92, op: 0.98, arch: 2.38, seed: 0.6, riv: 0 },
    { w: 7.4, h: 10.32, x: -0.05, y: 0.22, z: -0.34, op: 0.80, arch: 2.86, seed: 4.1, riv: 0 },
    { w: 8.8, h: 10.45, x: 0.0, y: 0.3, z: -1.48, op: 0.86, arch: 1.88, seed: 7.8, riv: 0 },
    { w: 3.4, h: 10.28, x: 2.32, y: 0.24, z: -0.60, op: 0.76, arch: 2.58, seed: 11.4, riv: 0 },
    { w: 2.9, h: 10.22, x: -2.45, y: 0.22, z: -0.58, op: 0.72, arch: 2.64, seed: 16.9, riv: 0 },
    { w: 1.35, h: 7.9, x: -6.35, y: -0.55, z: 2.1, op: 0.44, arch: 0.48, seed: 29.4, riv: 1 },
    { w: 1.35, h: 7.9, x: 6.4, y: -0.5, z: 2.15, op: 0.42, arch: 0.48, seed: 33.6, riv: 1 },
  ];

  for (const l of curtainLayers) {
    const mat = new THREE.ShaderMaterial({
      vertexShader: WATERFALL_VERT,
      fragmentShader: WATERFALL_FRAG,
      uniforms: {
        uTime: sharedEnv.uTime,
        uOpacity: { value: l.op },
        uArchDepth: { value: l.arch },
        uBacklit: { value: 0.0 },
        uSeed: { value: l.seed },
        uIsRivulets: { value: l.riv },
        uCrispShutter: { value: 0.0 },
      },
      transparent: true,
      depthWrite: false,
      side: THREE.DoubleSide,
    });
    waterfallMaterials.push(mat);
    exteriorWaterfallMats.push(mat);
    const mesh = new THREE.Mesh(
      new THREE.PlaneGeometry(
        l.w,
        l.h,
        l.riv ? 16 : isSoftwareGl ? 32 : 48,
        l.riv ? 28 : isSoftwareGl ? 48 : 64,
      ),
      mat,
    );
    mesh.position.set(l.x, l.y, l.z);
    mesh.renderOrder = 2;
    scene.add(mesh);
  }

  const mistBankMats: Array<{ mat: THREE.ShaderMaterial; baseStr: number }> = [];
  const mistSpecs = [
    { x: 0.0, y: -3.28, z: 2.15, w: 10.6, h: 3.2, seed: 1.2, str: 0.26 },
    { x: -3.2, y: -3.42, z: 2.5, w: 6.8, h: 2.7, seed: 4.5, str: 0.19 },
    { x: 3.2, y: -3.4, z: 2.48, w: 6.8, h: 2.7, seed: 8.1, str: 0.19 },
    { x: 0.0, y: -2.75, z: 3.25, w: 11.4, h: 3.3, seed: 12.3, str: 0.13 },
  ];
  for (const m of mistSpecs) {
    const mat = new THREE.ShaderMaterial({
      vertexShader: MIST_VERT,
      fragmentShader: MIST_FRAG,
      uniforms: {
        uTime: sharedEnv.uTime,
        uSeed: { value: m.seed },
        uStrength: { value: m.str },
      },
      transparent: true,
      depthWrite: false,
    });
    mistBankMats.push({ mat, baseStr: m.str });
    const mesh = new THREE.Mesh(new THREE.PlaneGeometry(m.w, m.h), mat);
    mesh.position.set(m.x, m.y, m.z);
    mesh.renderOrder = 3;
    scene.add(mesh);
  }

  const exteriorPoolMat = new THREE.ShaderMaterial({
    vertexShader: WATER_SURFACE_VERT,
    fragmentShader: WATER_SURFACE_FRAG,
    uniforms: {
      uTime: sharedEnv.uTime,
      uFogColor: sharedEnv.uFogColor,
      uFogDensity: sharedEnv.uFogDensity,
      uIsCavern: { value: 0.0 },
      uIsUpperRiver: { value: 0.0 },
      uRiverRocks: { value: riverRockUniforms },
      uFlowMapTex: { value: flowMapTex },
      uReflectionTex: { value: reflectionRT ? reflectionRT.texture : dummyReflTex },
      uHasPlanarRefl: { value: reflectionRT ? 1.0 : 0.0 },
    },
    transparent: true,
  });
  const poolMesh = new THREE.Mesh(
    new THREE.PlaneGeometry(68, 56, 1, 1),
    exteriorPoolMat,
  );
  poolMesh.rotation.x = -Math.PI / 2;
  poolMesh.position.set(0, -4.35, 13.5);
  scene.add(poolMesh);

  setLoad(0.82, 'SCULPTING SUBTERRANEAN MOSS RAVINE & SANCTUARY');
  const cavernGroup = new THREE.Group();
  scene.add(cavernGroup);
  addStoneLantern(cavernGroup, -3.6, -3.65, -7.2, 0.84, false, 3.8);

  const ravineGeo = new THREE.CylinderGeometry(8.8, 9.4, 46, 44, 48, true);
  ravineGeo.rotateX(Math.PI / 2);
  const rvPos = ravineGeo.attributes.position;
  for (let i = 0; i < rvPos.count; i++) {
    let x = rvPos.getX(i);
    let y = rvPos.getY(i);
    const z = rvPos.getZ(i);
    const ang = Math.atan2(y, x);
    const crag =
      Math.sin(ang * 4.0 + z * 0.22) * 1.15 +
      Math.cos(ang * 7.0 - z * 0.36) * 0.62 +
      Math.sin(z * 0.58 + ang * 2.0) * 0.45;
    if (y < -3.6) {
      y = -4.5 + Math.sin(x * 0.6 + z * 0.4) * 0.2;
    } else {
      const rad = Math.sqrt(x * x + y * y) || 1;
      const sc = (rad + crag) / rad;
      x *= sc * 0.92;
      y *= sc * 0.96;
    }
    rvPos.setXYZ(i, x, y, z);
  }
  ravineGeo.computeVertexNormals();
  const ravineTunnel = new THREE.Mesh(ravineGeo, ravineWallMat);
  ravineTunnel.position.set(0, 0.8, -24.5);
  cavernGroup.add(ravineTunnel);

  const steppingStones: Array<[number, number, number, number, number, number, number]> = [
    [-5.2, -3.75, -10.5, 2.3, 0.95, 2.0, 1.2],
    [5.4, -3.7, -12.0, 2.4, 1.0, 2.1, 2.4],
    [-5.0, -3.72, -18.5, 2.4, 1.05, 2.2, 3.6],
    [5.2, -3.68, -20.0, 2.5, 1.1, 2.1, 4.8],
    [-1.4, -4.12, -14.2, 1.1, 0.34, 0.95, 5.3],
    [1.3, -4.14, -24.8, 1.2, 0.36, 1.0, 6.1],
    [-5.1, -3.7, -28.0, 2.3, 1.0, 2.1, 6.9],
    [5.3, -3.72, -29.5, 2.4, 1.05, 2.2, 7.7],
    [-5.2, -3.68, -36.0, 2.5, 1.1, 2.2, 8.5],
    [5.1, -3.74, -37.5, 2.3, 1.0, 2.0, 9.3],
  ];
  for (const [x, y, z, sx, sy, sz, seed] of steppingStones) {
    const m = new THREE.Mesh(
      sculptRock(new THREE.SphereGeometry(1, 22, 16), 0.16, 1.5, seed),
      riverBoulderMat,
    );
    m.position.set(x, y, z);
    m.scale.set(sx, sy, sz);
    cavernGroup.add(m);
  }

  buildFernClusters(cavernGroup, [
    [-5.5, -2.9, -10.4, 0.92],
    [5.7, -2.85, -11.8, 0.96],
    [-5.4, -2.85, -18.4, 1.02],
    [5.6, -2.8, -19.8, 0.98],
    [-5.5, -2.85, -27.8, 0.95],
    [5.7, -2.85, -29.3, 1.0],
    [-5.6, -2.8, -35.8, 1.04],
    [5.5, -2.9, -37.3, 0.92],
  ]);

  const cavernStreamMat = new THREE.ShaderMaterial({
    vertexShader: WATER_SURFACE_VERT,
    fragmentShader: WATER_SURFACE_FRAG,
    uniforms: {
      uTime: sharedEnv.uTime,
      uFogColor: sharedEnv.uFogColor,
      uFogDensity: sharedEnv.uFogDensity,
      uIsCavern: { value: 1.0 },
      uIsUpperRiver: { value: 0.0 },
      uRiverRocks: { value: riverRockUniforms },
      uFlowMapTex: { value: flowMapTex },
      uReflectionTex: { value: dummyReflTex },
      uHasPlanarRefl: { value: 0.0 },
    },
    transparent: true,
  });
  const cavernStream = new THREE.Mesh(
    new THREE.PlaneGeometry(34, 72, 1, 1),
    cavernStreamMat,
  );
  cavernStream.rotation.x = -Math.PI / 2;
  cavernStream.position.set(0, -4.05, -36.0);
  cavernGroup.add(cavernStream);

  const caveRivs = [
    { x: -5.8, y: 0.4, z: -13.5, w: 1.5, h: 9.2, ry: 0.45, seed: 31.4 },
    { x: 6.0, y: 0.5, z: -23.5, w: 1.6, h: 9.4, ry: -0.48, seed: 38.2 },
    { x: -5.9, y: 0.5, z: -32.0, w: 1.5, h: 9.0, ry: 0.46, seed: 44.7 },
    { x: 5.8, y: 0.3, z: -40.0, w: 1.5, h: 9.2, ry: -0.44, seed: 51.3 },
  ];
  for (const riv of caveRivs) {
    const mat = new THREE.ShaderMaterial({
      vertexShader: WATERFALL_VERT,
      fragmentShader: WATERFALL_FRAG,
      uniforms: {
        uTime: sharedEnv.uTime,
        uOpacity: { value: 0.58 },
        uArchDepth: { value: 0.42 },
        uBacklit: { value: 0.52 },
        uSeed: { value: riv.seed },
        uIsRivulets: { value: 1.0 },
        uCrispShutter: { value: 0.0 },
      },
      transparent: true,
      depthWrite: false,
      side: THREE.DoubleSide,
    });
    waterfallMaterials.push(mat);
    const mesh = new THREE.Mesh(
      new THREE.PlaneGeometry(riv.w, riv.h, 12, 24),
      mat,
    );
    mesh.position.set(riv.x, riv.y, riv.z);
    mesh.rotation.y = riv.ry;
    mesh.renderOrder = 2;
    cavernGroup.add(mesh);
  }

  function addLightShaft(
    parent: THREE.Object3D,
    x: number,
    y: number,
    z: number,
    rTop: number,
    rBot: number,
    h: number,
    tiltZ: number,
    intensity: number,
    colorHex = '#DFE9EA',
  ) {
    const mat = new THREE.ShaderMaterial({
      vertexShader: GODRAY_VERT,
      fragmentShader: GODRAY_FRAG,
      uniforms: {
        uTime: sharedEnv.uTime,
        uIntensity: { value: intensity },
        uColor: { value: new THREE.Color(colorHex) },
      },
      transparent: true,
      depthWrite: false,
      side: THREE.DoubleSide,
      blending: THREE.AdditiveBlending,
    });
    const mesh = new THREE.Mesh(
      new THREE.CylinderGeometry(rTop, rBot, h, 24, 1, true),
      mat,
    );
    mesh.position.set(x, y, z);
    mesh.rotation.z = tiltZ;
    mesh.renderOrder = 3;
    parent.add(mesh);
    return mesh;
  }

  const extShaft1 = addLightShaft(gorgeGroup, 3.2, 6.4, 2.4, 2.6, 6.2, 20.0, -0.34, 0.14, '#F5EFE2');
  const extShaft2 = addLightShaft(gorgeGroup, -2.6, 5.8, 4.6, 1.9, 5.0, 18.0, -0.28, 0.10, '#E8EFEF');

  addLightShaft(cavernGroup, 0.0, 2.2, -5.0, 2.4, 5.2, 13.0, 0.14, 0.14, '#E8E6DE');
  addLightShaft(cavernGroup, 0.0, 3.0, -19.5, 1.5, 4.0, 14.0, -0.05, 0.12, '#DCE9E5');
  addLightShaft(cavernGroup, 0.0, 3.0, -35.5, 1.5, 4.0, 14.0, 0.06, 0.12, '#DAE8EC');

  const interactiveMonoliths: THREE.Mesh[] = [];
  const obsidianSteleMat = new THREE.MeshPhysicalMaterial({
    color: '#192428',
    roughness: 0.2,
    metalness: 0.25,
    clearcoat: 0.9,
    clearcoatRoughness: 0.14,
    normalMap: geoAtlas.normalTex,
    normalScale: new THREE.Vector2(0.55, 0.55),
    envMapIntensity: 1.55,
  });
  const ochreVeinMat = new THREE.MeshStandardMaterial({
    color: '#C3B39B',
    roughness: 0.45,
    metalness: 0.35,
    emissive: '#594D3B',
    emissiveIntensity: 0.28,
  });

  function createStratumMonolith(zPos: number, specimenIdx: number) {
    const group = new THREE.Group();
    group.position.set(1.55, -0.4, zPos);

    const plinth = new THREE.Mesh(
      sculptRock(
        new THREE.CylinderGeometry(1.55, 2.2, 2.6, 8, 8),
        0.24,
        1.2,
        specimenIdx * 4.1,
      ),
      riverBoulderMat,
    );
    plinth.position.y = -2.9;
    group.add(plinth);

    const slabs: THREE.Mesh[] = [];
    for (let s = 0; s < 6; s++) {
      const w = 1.68 - s * 0.1;
      const d = 1.15 - s * 0.06;
      const slabGeo = sculptRock(
        new THREE.BoxGeometry(w, 0.32, d, 10, 4, 8),
        0.055,
        2.2,
        s * 1.9 + specimenIdx * 7,
      );
      const slab = new THREE.Mesh(slabGeo, obsidianSteleMat);
      const baseY = -1.25 + s * 0.52;
      slab.position.y = baseY;
      slab.rotation.y = (s % 2 === 0 ? 0.06 : -0.06) + specimenIdx * 0.35;
      slab.userData = { specimenIdx, baseY, phase: s * 0.65 };
      group.add(slab);
      slabs.push(slab);
      interactiveMonoliths.push(slab);

      if (s < 5) {
        const seam = new THREE.Mesh(
          new THREE.BoxGeometry(w * 0.72, 0.025, d * 0.72),
          ochreVeinMat,
        );
        seam.position.y = baseY + 0.24;
        group.add(seam);
      }
    }

    group.userData = { slabs };
    cavernGroup.add(group);
    return group;
  }

  const monolith1 = createStratumMonolith(-19.5, 0);
  const monolith2 = createStratumMonolith(-35.5, 1);

  const sanctuaryGroup = new THREE.Group();
  sanctuaryGroup.position.set(0, 0, -56.5);
  scene.add(sanctuaryGroup);

  const wallGeo = new THREE.CylinderGeometry(12.2, 13.4, 24, 44, 24, true);
  const wPos = wallGeo.attributes.position;
  for (let i = 0; i < wPos.count; i++) {
    const x = wPos.getX(i);
    const y = wPos.getY(i);
    const z = wPos.getZ(i);
    const ang = Math.atan2(z, x);
    const isEntrance = z > 6.5 && Math.abs(x) < 6.2 && y < 6.5;
    const crag =
      Math.sin(ang * 6.0 + y * 0.25) * 1.1 +
      Math.cos(ang * 11.0 - y * 0.35) * 0.55;
    const rad = Math.sqrt(x * x + z * z) || 1;
    const sc = isEntrance ? 1.45 : (rad + crag) / rad;
    wPos.setXYZ(i, x * sc, y + 4.5, z * sc);
  }
  wallGeo.computeVertexNormals();
  sanctuaryGroup.add(new THREE.Mesh(wallGeo, ravineWallMat));

  const heroRock = new THREE.Mesh(
    sculptRock(new THREE.SphereGeometry(1, 28, 22), 0.2, 1.5, 91.2),
    riverBoulderMat,
  );
  heroRock.position.set(0, -3.55, 2.4);
  heroRock.scale.set(2.3, 0.95, 1.9);
  sanctuaryGroup.add(heroRock);

  const sancBoulders: Array<[number, number, number, number, number, number, number]> = [
    [-6.8, -3.65, 3.2, 2.8, 1.25, 2.3, 1.3],
    [7.0, -3.6, 2.8, 2.9, 1.3, 2.4, 2.6],
    [-7.8, -3.45, -3.5, 3.1, 1.45, 2.6, 3.9],
    [7.6, -3.5, -3.8, 3.0, 1.4, 2.5, 5.2],
    [-3.5, -3.8, -6.5, 2.5, 1.15, 2.1, 6.5],
    [3.8, -3.75, -6.2, 2.6, 1.2, 2.2, 7.8],
  ];
  for (const [x, y, z, sx, sy, sz, seed] of sancBoulders) {
    const b = new THREE.Mesh(
      sculptRock(new THREE.SphereGeometry(1, 22, 18), 0.18, 1.5, seed),
      riverBoulderMat,
    );
    b.position.set(x, y, z);
    b.scale.set(sx, sy, sz);
    sanctuaryGroup.add(b);
  }
  buildFernClusters(sanctuaryGroup, [
    [-7.4, -2.75, 3.1, 1.12],
    [7.6, -2.7, 2.7, 1.15],
    [-8.2, -2.4, -3.3, 1.2],
    [8.0, -2.45, -3.6, 1.18],
  ]);

  const sanctuaryFallSpecs = [
    { w: 4.8, h: 17.5, x: 0.0, y: 4.0, z: -2.2, op: 0.95, arch: 1.6, seed: 61.1 },
    { w: 3.9, h: 17.2, x: 0.15, y: 3.9, z: -1.7, op: 0.65, arch: 2.0, seed: 65.4 },
  ];
  for (const sf of sanctuaryFallSpecs) {
    const mat = new THREE.ShaderMaterial({
      vertexShader: WATERFALL_VERT,
      fragmentShader: WATERFALL_FRAG,
      uniforms: {
        uTime: sharedEnv.uTime,
        uOpacity: { value: sf.op },
        uArchDepth: { value: sf.arch },
        uBacklit: { value: 0.45 },
        uSeed: { value: sf.seed },
        uIsRivulets: { value: 0.0 },
        uCrispShutter: { value: 0.0 },
      },
      transparent: true,
      depthWrite: false,
      side: THREE.DoubleSide,
    });
    waterfallMaterials.push(mat);
    const m = new THREE.Mesh(
      new THREE.PlaneGeometry(sf.w, sf.h, 24, 44),
      mat,
    );
    m.position.set(sf.x, sf.y, sf.z);
    m.renderOrder = 2;
    sanctuaryGroup.add(m);
  }

  const sancMistMat = new THREE.ShaderMaterial({
    vertexShader: MIST_VERT,
    fragmentShader: MIST_FRAG,
    uniforms: {
      uTime: sharedEnv.uTime,
      uSeed: { value: 77.2 },
      uStrength: { value: 0.55 },
    },
    transparent: true,
    depthWrite: false,
  });
  const sancMist = new THREE.Mesh(
    new THREE.PlaneGeometry(11.5, 4.4),
    sancMistMat,
  );
  sancMist.position.set(0, -2.7, -0.4);
  sancMist.renderOrder = 3;
  sanctuaryGroup.add(sancMist);

  const sanctuaryShaft = addLightShaft(
    sanctuaryGroup,
    0.0,
    5.2,
    -0.8,
    3.2,
    6.2,
    19.0,
    0.0,
    0.18,
    '#F2EFE6',
  );

  let rng = 7331;
  const rand = () => {
    rng = (rng * 16807) % 2147483647;
    return (rng - 1) / 2147483646;
  };

  const P_COUNT = isSoftwareGl ? 1050 : 2800;
  const pPos = new Float32Array(P_COUNT * 3);
  const pSeed = new Float32Array(P_COUNT);
  const pScale = new Float32Array(P_COUNT);
  const pKind = new Float32Array(P_COUNT);

  for (let i = 0; i < P_COUNT; i++) {
    const r = rand();
    if (r < 0.22) {
      pKind[i] = 0.0;
      pPos[i * 3] = (rand() - 0.5) * 13.0;
      pPos[i * 3 + 1] = -4.25 + rand() * 1.1;
      pPos[i * 3 + 2] = 1.6 + (rand() - 0.3) * 4.4;
      pScale[i] = 24.0 + rand() * 34.0;
    } else if (r < 0.52) {
      pKind[i] = 1.0;
      pPos[i * 3] = (rand() - 0.5) * 9.4;
      pPos[i * 3 + 1] = -4.2 + rand() * 10.0;
      pPos[i * 3 + 2] = -0.6 + rand() * 1.2;
      pScale[i] = 1.3 + rand() * 1.9;
    } else if (r < 0.82) {
      pKind[i] = 2.0;
      pPos[i * 3] = (rand() - 0.5) * 16.0;
      pPos[i * 3 + 1] = -3.0 + rand() * 10.5;
      pPos[i * 3 + 2] = -6.0 - rand() * 58.0;
      pScale[i] = 1.2 + rand() * 2.0;
    } else {
      pKind[i] = 3.0;
      pPos[i * 3] = (rand() - 0.5) * 10.5;
      pPos[i * 3 + 1] = 6.0;
      pPos[i * 3 + 2] = -6.0 - rand() * 48.0;
      pScale[i] = 2.5 + rand() * 1.8;
    }
    pSeed[i] = rand();
  }

  const sprayGeo = new THREE.BufferGeometry();
  sprayGeo.setAttribute('position', new THREE.BufferAttribute(pPos, 3));
  sprayGeo.setAttribute('aSeed', new THREE.BufferAttribute(pSeed, 1));
  sprayGeo.setAttribute('aScale', new THREE.BufferAttribute(pScale, 1));
  sprayGeo.setAttribute('aKind', new THREE.BufferAttribute(pKind, 1));

  const sprayMat = new THREE.ShaderMaterial({
    vertexShader: SPRAY_VERT,
    fragmentShader: SPRAY_FRAG,
    uniforms: {
      uTime: sharedEnv.uTime,
      uPixelRatio: { value: renderer.getPixelRatio() },
      uMistTex: { value: mistPuffTex },
    },
    transparent: true,
    depthWrite: false,
  });
  const sprayPoints = new THREE.Points(sprayGeo, sprayMat);
  sprayPoints.renderOrder = 4;
  scene.add(sprayPoints);

  const dropCtx = els.dropletCanvas.getContext('2d');
  const lensDrops = Array.from({ length: 48 }, () => ({
    x: Math.random(),
    y: Math.random(),
    r: 2.0 + Math.random() * 6.4,
    vy: 0.045 + Math.random() * 0.14,
    phase: Math.random() * Math.PI * 2,
  }));

  function resizeDropletCanvas() {
    els.dropletCanvas.width = window.innerWidth;
    els.dropletCanvas.height = window.innerHeight;
  }
  resizeDropletCanvas();

  function renderLensDroplets(intensity: number, dt: number) {
    if (!dropCtx) return;
    if (intensity < 0.015) {
      els.dropletCanvas.style.opacity = '0';
      return;
    }
    els.dropletCanvas.style.opacity = Math.min(0.88, intensity).toFixed(3);
    const w = els.dropletCanvas.width;
    const h = els.dropletCanvas.height;
    dropCtx.clearRect(0, 0, w, h);
    for (const d of lensDrops) {
      d.y += d.vy * dt * (0.45 + intensity * 1.5);
      if (d.y > 1.05) {
        d.y = -0.05;
        d.x = Math.random();
      }
      const px = d.x * w + Math.sin(d.y * 8 + d.phase) * 3;
      const py = d.y * h;
      const grad = dropCtx.createRadialGradient(
        px - d.r * 0.28,
        py - d.r * 0.3,
        d.r * 0.1,
        px,
        py,
        d.r,
      );
      grad.addColorStop(0, `rgba(248, 250, 249, ${0.44 * intensity})`);
      grad.addColorStop(0.65, `rgba(182, 198, 202, ${0.15 * intensity})`);
      grad.addColorStop(0.92, `rgba(12, 19, 22, ${0.3 * intensity})`);
      grad.addColorStop(1, 'rgba(12, 19, 22, 0)');
      dropCtx.fillStyle = grad;
      dropCtx.beginPath();
      dropCtx.ellipse(px, py, d.r * 0.85, d.r * 1.22, 0, 0, Math.PI * 2);
      dropCtx.fill();
    }
  }

  // Single continuous spline: waterfall overlook -> down the cliff -> behind the water -> into the ravine
  const cameraPath = new THREE.CatmullRomCurve3(
    [
      new THREE.Vector3(0.0, 4.05, 24.4),
      new THREE.Vector3(0.42, 2.25, 16.4),
      new THREE.Vector3(0.24, 1.08, 8.6),
      new THREE.Vector3(0.0, 0.85, 0.4),
      new THREE.Vector3(-0.95, 0.7, -11.4),
      new THREE.Vector3(-0.85, 0.72, -27.2),
      new THREE.Vector3(0.0, 0.9, -42.5),
      new THREE.Vector3(0.0, 1.45, -47.2),
    ],
    false,
    'centripetal',
    0.5,
  );

  const lookPath = new THREE.CatmullRomCurve3(
    [
      new THREE.Vector3(0.0, 1.05, -2.0),
      new THREE.Vector3(0.0, 0.95, -2.0),
      new THREE.Vector3(0.0, 0.82, -5.5),
      new THREE.Vector3(0.0, 0.6, -14.0),
      new THREE.Vector3(0.45, 0.15, -19.5),
      new THREE.Vector3(0.45, 0.15, -35.5),
      new THREE.Vector3(0.0, 1.1, -56.5),
      new THREE.Vector3(0.0, 1.5, -58.5),
    ],
    false,
    'centripetal',
    0.5,
  );

  const camRig = { fov: 44, roll: 0 };

  const reducedMotionMQ = window.matchMedia('(prefers-reduced-motion: reduce)');
  let prefersReduced = reducedMotionMQ.matches;
  const onReducedMotionChange = (e: MediaQueryListEvent) => {
    prefersReduced = e.matches;
  };
  reducedMotionMQ.addEventListener?.('change', onReducedMotionChange);

  const masterTL = gsap.timeline({ paused: true });
  masterTL.to(
    [els.heroLine1El, els.heroLine2El],
    { yPercent: -115, opacity: 0, stagger: 0.02, duration: 0.12, ease: 'power3.in' },
    0.02,
  );
  masterTL.to(
    [els.heroDeckEl, els.heroKickerEl],
    { y: -18, opacity: 0, duration: 0.1, ease: 'power2.in' },
    0.02,
  );
  masterTL.to(els.heroRuleEl, { scaleX: 0, duration: 0.09, ease: 'power2.in' }, 0.02);
  masterTL.to(
    els.heroCardEl,
    { opacity: 0, y: -24, z: -36, rotationX: -6, transformPerspective: 960, duration: 0.07, ease: 'power2.in' },
    0.09,
  );

  masterTL.to(camRig, { fov: 53, duration: 0.09, ease: 'power2.inOut' }, 0.19);
  masterTL.to(camRig, { fov: 45, duration: 0.09, ease: 'power2.out' }, 0.28);

  masterTL.fromTo(
    els.curtainCardEl,
    { opacity: 0, y: 36, z: -56, rotationX: 10, scale: 0.96, transformPerspective: 960 },
    { opacity: 1, y: 0, z: 0, rotationX: 0, scale: 1, transformPerspective: 960, duration: 0.055, ease: 'expo.out' },
    0.21,
  );
  masterTL.to(
    els.curtainCardEl,
    { opacity: 0, y: -26, z: 24, rotationX: -8, transformPerspective: 960, duration: 0.05, ease: 'power2.in' },
    0.31,
  );

  masterTL.fromTo(
    els.specimenCardEl,
    { opacity: 0, x: -24, y: 34, z: -48, rotationX: 8, rotationY: 6, scale: 0.965, transformPerspective: 960 },
    { opacity: 1, x: 0, y: 0, z: 0, rotationX: 0, rotationY: 0, scale: 1, transformPerspective: 960, duration: 0.065, ease: 'expo.out' },
    0.37,
  );
  masterTL.to(
    els.specimenCardEl,
    { opacity: 0, x: -18, y: -22, z: 20, rotationX: -6, transformPerspective: 960, duration: 0.06, ease: 'power2.in' },
    0.72,
  );

  masterTL.to(camRig, { fov: 50, duration: 0.16, ease: 'power2.inOut' }, 0.8);
  masterTL.fromTo(
    els.sanctuaryPanelEl,
    { opacity: 0, y: 38, z: -54, rotationX: 9, scale: 0.97, transformPerspective: 960 },
    { opacity: 1, y: 0, z: 0, rotationX: 0, scale: 1, transformPerspective: 960, duration: 0.08, ease: 'expo.out' },
    0.86,
  );

  function playHeroEntrance() {
    if (prefersReduced || isSoftwareGl) return;
    const targets = [els.heroLine1El, els.heroLine2El];
    targets.forEach((el) => {
      el.style.willChange = 'transform, opacity';
    });
    gsap.from(targets, {
      yPercent: 110,
      duration: 1.05,
      stagger: 0.12,
      ease: 'expo.out',
      onComplete: () => {
        targets.forEach((el) => {
          el.style.willChange = 'auto';
        });
      },
    });
    gsap.from(els.heroRuleEl, {
      scaleX: 0,
      duration: 0.85,
      ease: 'expo.out',
      delay: 0.15,
    });
    gsap.from([els.heroKickerEl, els.heroDeckEl], {
      opacity: 0,
      y: 14,
      filter: 'blur(6px)',
      duration: 0.85,
      stagger: 0.1,
      ease: 'expo.out',
      delay: 0.25,
    });
  }

  let activeMagneticEl: HTMLElement | null = null;
  let scrollTarget = 0;
  let scrollCurrent = 0;
  let scrollPrev = 0;
  let scrollVelSmooth = 0;
  let pointerX = 0;
  let pointerY = 0;
  let pointerSmoothX = 0;
  let pointerSmoothY = 0;
  let activeSpecimenInView = -1;
  let lastStation = -1;
  let crispShutterOn = false;
  let disposed = false;
  let rafId = 0;
  let softwareDirty = true;
  let lastRenderTime = 0;

  const getScrollY = () =>
    window.scrollY ||
    document.documentElement.scrollTop ||
    document.body.scrollTop ||
    0;

  const updateScrollTarget = () => {
    const se = document.scrollingElement || document.documentElement;
    const maxScroll = Math.max(1, se.scrollHeight - window.innerHeight);
    const nextTarget = Math.min(1, Math.max(0, getScrollY() / maxScroll));
    if (Math.abs(nextTarget - scrollTarget) > 0.0001) {
      scrollTarget = nextTarget;
      softwareDirty = true;
    }
  };
  window.addEventListener('scroll', updateScrollTarget, { passive: true });
  document.addEventListener('scroll', updateScrollTarget, { passive: true });
  updateScrollTarget();

  const onDocPointerMove = (e: PointerEvent) => {
    pointerX = (e.clientX / window.innerWidth) * 2 - 1;
    pointerY = -(e.clientY / window.innerHeight) * 2 + 1;
    softwareDirty = true;
    if (prefersReduced) return;

    const nx = (e.clientX / window.innerWidth - 0.5) * 2;
    const ny = (e.clientY / window.innerHeight - 0.5) * 2;
    els.rootEl.style.setProperty('--hud-px', `${(-nx * 9).toFixed(2)}px`);
    els.rootEl.style.setProperty('--hud-py', `${(-ny * 6).toFixed(2)}px`);

    const specEl =
      e.target instanceof Element
        ? (e.target.closest('[data-specular]') as HTMLElement | null)
        : null;
    if (specEl) {
      const rect = specEl.getBoundingClientRect();
      specEl.style.setProperty('--mx', `${(e.clientX - rect.left).toFixed(1)}px`);
      specEl.style.setProperty('--my', `${(e.clientY - rect.top).toFixed(1)}px`);
    }

    const magEl =
      e.target instanceof Element
        ? (e.target.closest('[data-magnetic], .side-icon-box') as HTMLElement | null)
        : null;
    if (activeMagneticEl && activeMagneticEl !== magEl) {
      activeMagneticEl.style.setProperty('--mag-x', '0px');
      activeMagneticEl.style.setProperty('--mag-y', '0px');
      activeMagneticEl = null;
    }
    if (magEl) {
      const rect = magEl.getBoundingClientRect();
      const dx =
        ((e.clientX - (rect.left + rect.width * 0.5)) /
          Math.max(1, rect.width * 0.5)) *
        3.2;
      const dy =
        ((e.clientY - (rect.top + rect.height * 0.5)) /
          Math.max(1, rect.height * 0.5)) *
        3.2;
      magEl.style.setProperty('--mag-x', `${dx.toFixed(2)}px`);
      magEl.style.setProperty('--mag-y', `${dy.toFixed(2)}px`);
      activeMagneticEl = magEl;
    }
  };
  document.addEventListener('pointermove', onDocPointerMove, { passive: true });

  const onDocPointerLeave = () => {
    if (activeMagneticEl) {
      activeMagneticEl.style.setProperty('--mag-x', '0px');
      activeMagneticEl.style.setProperty('--mag-y', '0px');
      activeMagneticEl = null;
    }
  };
  document.addEventListener('pointerleave', onDocPointerLeave);

  const raycaster = new THREE.Raycaster();
  const clickPointer = new THREE.Vector2();
  const hoverPointer = new THREE.Vector2();
  const onCanvasClick = (e: MouseEvent) => {
    if (callbacks.isInspectorOpen()) return;
    clickPointer.x = (e.clientX / window.innerWidth) * 2 - 1;
    clickPointer.y = -(e.clientY / window.innerHeight) * 2 + 1;
    raycaster.setFromCamera(clickPointer, camera);
    const hits = raycaster.intersectObjects(interactiveMonoliths, false);
    if (hits.length > 0) {
      const idx = Number(hits[0].object.userData.specimenIdx ?? 0);
      callbacks.onMonolithClick(idx);
    }
  };
  els.webglCanvas.addEventListener('click', onCanvasClick);

  const sceneStartMs = performance.now();
  let lastFrameMs = sceneStartMs;
  let elapsedSec = 0;
  let fpsWindowStart = sceneStartMs + 1500;
  let fpsFrameCount = 0;
  let lowFpsAccumMs = 0;
  const tmpPos = new THREE.Vector3();
  const tmpLook = new THREE.Vector3();

  function applyQualityTier(nextTier: QualityTier) {
    if (!renderer) return;
    qualityTier = nextTier;
    const w = Math.max(1, window.innerWidth);
    const h = Math.max(1, window.innerHeight);
    const pr = getPixelRatioForTier(nextTier);
    renderer.setPixelRatio(pr);
    renderer.setSize(w, h, false);
    renderer.shadowMap.enabled = nextTier >= 2 && !isSoftwareGl;
    if (composer && bloomPass) {
      composer.setPixelRatio(pr);
      composer.setSize(w, h);
      bloomPass.resolution.set(w, h);
      bloomPass.strength = nextTier >= 2 ? 0.34 : 0.2;
    }
    sprayMat.uniforms.uPixelRatio.value = pr;
    const drawFraction = nextTier === 2 ? 1.0 : nextTier === 1 ? 0.65 : 0.4;
    sprayGeo.setDrawRange(0, Math.max(200, Math.floor(P_COUNT * drawFraction)));
    exteriorPoolMat.uniforms.uHasPlanarRefl.value =
      nextTier >= 2 && reflectionRT && !isSoftwareGl ? 1.0 : 0.0;
    if (nextTier === 0) {
      els.dropletCanvas.style.opacity = '0';
    }
    softwareDirty = true;
  }

  // Apply initial quality tier constraints immediately (e.g., mobile starts in Medium tier)
  applyQualityTier(qualityTier);

  const onVisibilityChange = () => {
    if (disposed) return;
    if (document.hidden) {
      cancelAnimationFrame(rafId);
      rafId = 0;
    } else if (rafId === 0 && !contextLost) {
      lastFrameMs = performance.now();
      fpsWindowStart = lastFrameMs;
      fpsFrameCount = 0;
      lowFpsAccumMs = 0;
      rafId = requestAnimationFrame(animate);
    }
  };
  document.addEventListener('visibilitychange', onVisibilityChange);

  const onContextLost = (e: Event) => {
    e.preventDefault();
    contextLost = true;
    cancelAnimationFrame(rafId);
    rafId = 0;
  };
  const onContextRestored = () => {
    contextLost = false;
    if (!disposed && !document.hidden && rafId === 0) {
      lastFrameMs = performance.now();
      syncViewportSize();
      rafId = requestAnimationFrame(animate);
    }
  };
  els.webglCanvas.addEventListener('webglcontextlost', onContextLost);
  els.webglCanvas.addEventListener('webglcontextrestored', onContextRestored);

  function updateHUD(p: number, dt: number) {
    masterTL.progress(p);

    const pctStr = `${Math.round(p * 100)}%`;
    els.scrubberFillEl.style.transform = `scaleX(${p.toFixed(4)})`;
    els.scrubberPlayheadEl.style.left = pctStr;
    els.scrubberPctEl.textContent = `${String(Math.round(p * 100)).padStart(2, '0')}%`;
    els.scrollCueEl.style.opacity = Math.max(0, 1 - p / 0.1).toFixed(2);

    const inTransition =
      !prefersReduced &&
      ((p > 0.21 && p < 0.34) || (p > 0.76 && p < 0.86));
    document.body.classList.toggle('act-transition', inTransition);

    els.heroCardEl.classList.toggle('interactive', p < 0.12);

    const isInside = p > 0.2;
    els.sideRailLeftEl.classList.toggle('visible', isInside);
    els.sideRailRightEl.classList.toggle('visible', isInside);
    els.railTrackFillEl.style.transform = `scaleY(${p.toFixed(4)})`;

    const station =
      p < 0.2 ? 0 : p < 0.36 ? 1 : p < 0.55 ? 2 : p < 0.78 ? 3 : 4;
    if (station !== lastStation) {
      lastStation = station;
      callbacks.onStationChange(station);
    }

    const inSpec = p >= 0.38 && p <= 0.72;
    els.specimenCardEl.classList.toggle('interactive', inSpec);
    if (inSpec) {
      const targetChart = p < 0.55 ? 0 : 1;
      if (activeSpecimenInView !== targetChart) {
        activeSpecimenInView = targetChart;
        callbacks.onActiveSpecimenChange(targetChart);
      }
    }

    els.sanctuaryPanelEl.classList.toggle('interactive', p >= 0.86);

    if (qualityTier > 0) {
      const curtainDrop = prefersReduced
        ? 0
        : Math.exp(-Math.pow((p - 0.28) / 0.095, 2));
      const sancDrop = prefersReduced
        ? 0
        : Math.exp(-Math.pow((p - 0.96) / 0.1, 2)) * 0.28;
      renderLensDroplets(Math.max(curtainDrop, sancDrop), dt);
    }

    audioEngine.updateDepth(p);
  }

  function animate(now = performance.now()) {
    if (disposed || contextLost) return;
    if (document.hidden) {
      rafId = 0;
      lastFrameMs = now;
      fpsWindowStart = now;
      fpsFrameCount = 0;
      return;
    }
    rafId = requestAnimationFrame(animate);

    // Adaptive quality downgrade on slow devices before ever giving up on 3D
    if (now - sceneStartMs > 3000 && !isSoftwareGl && qualityTier > 0) {
      fpsFrameCount += 1;
      const winMs = now - fpsWindowStart;
      if (winMs >= 650) {
        const currentFps = (fpsFrameCount * 1000) / winMs;
        const threshold = qualityTier === 2 ? 42 : 24;
        if (currentFps < threshold) {
          lowFpsAccumMs += winMs;
        } else {
          lowFpsAccumMs = 0;
        }
        fpsWindowStart = now;
        fpsFrameCount = 0;
        if (lowFpsAccumMs >= 2000) {
          lowFpsAccumMs = 0;
          applyQualityTier((qualityTier - 1) as QualityTier);
        }
      }
    }

    if (isSoftwareGl && !softwareDirty && now - lastRenderTime < 650) {
      return;
    }
    softwareDirty = false;

    const dt = Math.min(Math.max((now - lastFrameMs) / 1000, 0.001), 0.05);
    lastFrameMs = now;
    elapsedSec += dt;
    const elapsed = elapsedSec;
    sharedEnv.uTime.value = elapsed;

    updateScrollTarget();
    scrollPrev = scrollCurrent;
    // Frame-rate-independent exponential damping (THREE.MathUtils.damp)
    scrollCurrent = THREE.MathUtils.damp(scrollCurrent, scrollTarget, 7.5, dt);
    if (Math.abs(scrollTarget - scrollCurrent) < 0.00025) {
      scrollCurrent = scrollTarget;
    } else {
      softwareDirty = true;
    }
    const instVel = Math.abs(scrollCurrent - scrollPrev) / Math.max(dt, 0.004);
    scrollVelSmooth = THREE.MathUtils.damp(scrollVelSmooth, instVel, 8.0, dt);

    pointerSmoothX = THREE.MathUtils.damp(pointerSmoothX, pointerX, 5.0, dt);
    pointerSmoothY = THREE.MathUtils.damp(pointerSmoothY, pointerY, 5.0, dt);

    gorgeGroup.visible = scrollCurrent < 0.34;
    waterfallBackWall.visible = scrollCurrent < 0.215;
    poolMesh.visible = scrollCurrent < 0.35;
    cavernGroup.visible = scrollCurrent > 0.2;
    sanctuaryGroup.visible = scrollCurrent > 0.58;

    const cavernBlend = THREE.MathUtils.smoothstep(scrollCurrent, 0.2, 0.36);
    sharedEnv.uCavernMode.value = cavernBlend;
    skyUniforms.uInterior.value = cavernBlend;

    if (scrollCurrent < 0.36) {
      currentFogCol.copy(mistExteriorCol).lerp(ravineInteriorCol, cavernBlend);
      sharedEnv.uFogDensity.value = THREE.MathUtils.lerp(
        0.0142,
        0.031,
        cavernBlend,
      );
    } else {
      const sT = THREE.MathUtils.smoothstep(scrollCurrent, 0.72, 0.96);
      currentFogCol.copy(ravineInteriorCol).lerp(sanctuaryMistCol, sT);
      sharedEnv.uFogDensity.value = THREE.MathUtils.lerp(0.032, 0.022, sT);
    }
    if (scene.background instanceof THREE.Color) {
      scene.background.copy(currentFogCol);
    }
    sceneFog.color.copy(currentFogCol);
    sceneFog.density = sharedEnv.uFogDensity.value;

    const extFade =
      1.0 - THREE.MathUtils.smoothstep(scrollCurrent, 0.23, 0.35);
    for (const m of mistBankMats) {
      m.mat.uniforms.uStrength.value = m.baseStr * extFade;
    }
    (extShaft1.material as THREE.ShaderMaterial).uniforms.uIntensity.value =
      0.21 * extFade;
    (extShaft2.material as THREE.ShaderMaterial).uniforms.uIntensity.value =
      0.16 * extFade;

    const backlit = THREE.MathUtils.smoothstep(scrollCurrent, 0.21, 0.34);
    for (const mat of exteriorWaterfallMats) {
      mat.uniforms.uBacklit.value = backlit;
    }

    cameraPath.getPointAt(scrollCurrent, tmpPos);
    lookPath.getPointAt(scrollCurrent, tmpLook);
    tmpPos.x += pointerSmoothX * 0.48;
    tmpPos.y += pointerSmoothY * 0.24;
    camera.position.copy(tmpPos);
    camera.lookAt(tmpLook);
    if (Math.abs(camera.fov - camRig.fov) > 0.05) {
      camera.fov = camRig.fov;
      camera.updateProjectionMatrix();
    }

    extFerns.rotation.z = Math.sin(elapsed * 1.4) * 0.012;
    extGrass.rotation.z = Math.sin(elapsed * 1.7 + 0.8) * 0.015;

    for (let li = 0; li < lanternRigs.length; li++) {
      const rig = lanternRigs[li];
      const pulse =
        0.88 +
        0.08 * Math.sin(elapsed * 5.4 + rig.phase) +
        0.04 * Math.sin(elapsed * 11.7 + rig.phase * 2.1);
      if (rig.light) {
        rig.light.intensity = rig.baseIntensity * pulse;
      }
      rig.halo.material.opacity = 0.72 * pulse;
      const haloScale = 2.0 + 0.16 * pulse;
      rig.halo.scale.set(haloScale, haloScale, 1);
    }

    [monolith1, monolith2].forEach((mon, mIdx) => {
      const slabs = mon.userData.slabs as THREE.Mesh[];
      slabs.forEach((slab, sIdx) => {
        slab.position.y =
          Number(slab.userData.baseY) +
          Math.sin(elapsed * 1.05 + Number(slab.userData.phase) + mIdx) * 0.045;
        slab.rotation.y =
          (sIdx % 2 === 0 ? 0.06 : -0.06) +
          Math.sin(elapsed * 0.45 + sIdx * 0.5) * 0.08 +
          pointerSmoothX * 0.14;
      });
    });

    if (
      scrollCurrent > 0.36 &&
      scrollCurrent < 0.72 &&
      !callbacks.isInspectorOpen()
    ) {
      hoverPointer.set(pointerX, pointerY);
      raycaster.setFromCamera(hoverPointer, camera);
      els.webglCanvas.style.cursor =
        raycaster.intersectObjects(interactiveMonoliths, false).length > 0
          ? 'pointer'
          : 'default';
    } else {
      els.webglCanvas.style.cursor = 'default';
    }

    if (opticsPass) {
      const curtainWash = Math.exp(
        -Math.pow((scrollCurrent - 0.27) / 0.065, 2),
      );
      opticsPass.uniforms.uTime.value = elapsed;
      opticsPass.uniforms.uVelocity.value = Math.min(
        1.0,
        scrollVelSmooth * 1.6,
      );
      opticsPass.uniforms.uCurtainWash.value = curtainWash;
    }

    updateHUD(scrollCurrent, dt);
    if (
      qualityTier >= 2 &&
      !isSoftwareGl &&
      reflectionRT &&
      poolMesh.visible &&
      renderer &&
      scrollVelSmooth < 0.35
    ) {
      const waterY = -4.35;
      reflectionCam.fov = camera.fov;
      reflectionCam.aspect = camera.aspect;
      reflectionCam.updateProjectionMatrix();
      reflectionCam.position.set(
        camera.position.x,
        2 * waterY - camera.position.y,
        camera.position.z,
      );
      reflectionCam.up.set(0, 1, 0);
      reflectionCam.lookAt(tmpLook.x, 2 * waterY - tmpLook.y, tmpLook.z);
      poolMesh.visible = false;
      renderer.setRenderTarget(reflectionRT);
      renderer.render(scene, reflectionCam);
      renderer.setRenderTarget(null);
      poolMesh.visible = true;
    }
    if (qualityTier === 0 || isSoftwareGl || !composer) {
      renderer?.render(scene, camera);
    } else {
      composer.render();
    }
    lastRenderTime = performance.now();
  }

  function syncViewportSize() {
    if (!renderer || disposed) return;
    const w = Math.max(1, window.innerWidth);
    const h = Math.max(1, window.innerHeight);
    camera.aspect = w / h;
    camera.updateProjectionMatrix();
    const pr = getPixelRatioForTier(qualityTier);
    renderer.setPixelRatio(pr);
    renderer.setSize(w, h, false);
    if (composer && bloomPass) {
      composer.setPixelRatio(pr);
      composer.setSize(w, h);
      bloomPass.resolution.set(w, h);
    }
    sprayMat.uniforms.uPixelRatio.value = pr;
    resizeDropletCanvas();
    softwareDirty = true;
  }

  window.addEventListener('resize', syncViewportSize);
  const resizeObserver =
    typeof ResizeObserver !== 'undefined'
      ? new ResizeObserver(syncViewportSize)
      : null;
  resizeObserver?.observe(document.documentElement);

  setLoad(1.0, 'CALIBRATING OPTICAL COMPOSITOR');
  animate();
  const preloaderTimer = window.setTimeout(() => {
    if (disposed) return;
    els.preloaderEl.classList.add('hidden');
    playHeroEntrance();
  }, 50);

  return {
    toggleSound: () => audioEngine.toggle(),
    toggleShutter: () => {
      crispShutterOn = !crispShutterOn;
      for (const mat of waterfallMaterials) {
        mat.uniforms.uCrispShutter.value = crispShutterOn ? 1.0 : 0.0;
      }
      softwareDirty = true;
      return crispShutterOn;
    },
    setSanctuaryTilt: (tiltRadians: number) => {
      gsap.to(sanctuaryShaft.rotation, {
        z: tiltRadians,
        duration: 0.9,
        ease: 'power3.out',
      });
      softwareDirty = true;
    },
    scrollToProgress,
    dispose: () => {
      disposed = true;
      cancelAnimationFrame(rafId);
      window.clearTimeout(preloaderTimer);
      window.removeEventListener('scroll', updateScrollTarget);
      document.removeEventListener('scroll', updateScrollTarget);
      document.removeEventListener('pointermove', onDocPointerMove);
      document.removeEventListener('pointerleave', onDocPointerLeave);
      els.webglCanvas.removeEventListener('click', onCanvasClick);
      window.removeEventListener('resize', syncViewportSize);
      document.removeEventListener('visibilitychange', onVisibilityChange);
      els.webglCanvas.removeEventListener('webglcontextlost', onContextLost);
      els.webglCanvas.removeEventListener('webglcontextrestored', onContextRestored);
      reducedMotionMQ.removeEventListener?.('change', onReducedMotionChange);
      resizeObserver?.disconnect();
      masterTL.kill();
      gsap.killTweensOf([
        els.heroLine1El,
        els.heroLine2El,
        els.heroRuleEl,
        els.heroKickerEl,
        els.heroDeckEl,
        sanctuaryShaft.rotation,
      ]);
      audioEngine.dispose();
      document.body.classList.remove('act-transition');
      document.documentElement.style.overflow = '';

      scene.traverse((obj) => {
        if (obj instanceof THREE.Mesh || obj instanceof THREE.Points) {
          obj.geometry?.dispose();
          if (Array.isArray(obj.material)) {
            obj.material.forEach((m) => m.dispose());
          } else {
            obj.material?.dispose();
          }
        }
      });
      geoAtlas.dataTex.dispose();
      geoAtlas.normalTex.dispose();
      mistPuffTex.dispose();
      fernTex.dispose();
      grassTex.dispose();
      flowMapTex.dispose();
      pineFoliageTex.dispose();
      blossomTex.dispose();
      lanternHaloTex.dispose();
      dummyReflTex.dispose();
      reflectionRT?.dispose();
      envRenderTarget?.dispose();
      composer?.dispose();
      renderer?.dispose();
    },
  };
}
