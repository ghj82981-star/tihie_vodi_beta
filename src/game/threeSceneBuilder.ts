import * as THREE from 'three';
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js';
import { TILE, TopDownWorld, WorldProp, isWaterTile } from './topDownWorld';
import { BoatSpec, Country, GraphicsQuality, GroundTile, HouseState, TreeStyle, WaterBody } from './types';

export const WORLD_UNIT = 1 / TILE; // 1 tile (16 px) = 1.0 3D meter

interface QualityBudget {
  terrainStep: number;
  terrainBump: boolean;
  terrainShadows: boolean;
  waterSegX: number;
  waterSegZ: number;
  waterMode: 'lite' | 'medium' | 'high';
  skyMode: 'lite' | 'medium' | 'high';
  trees: number;
  rocks: number;
  reeds: number;
  lilies: number;
  tufts: number;
  motes: number;
  clouds: number;
  birds: number;
  lanternLights: number;
  shadows: boolean;
  mountainCount: number;
  decorCount: number;
}

const QUALITY_BUDGETS: Record<GraphicsQuality, QualityBudget> = {
  low: {
    terrainStep: 3,
    terrainBump: false,
    terrainShadows: false,
    waterSegX: 28,
    waterSegZ: 20,
    waterMode: 'lite',
    skyMode: 'lite',
    trees: 175,
    rocks: 65,
    reeds: 70,
    lilies: 45,
    tufts: 100,
    motes: 0,
    clouds: 6,
    birds: 3,
    lanternLights: 0,
    shadows: false,
    mountainCount: 20,
    decorCount: 14,
  },
  medium: {
    terrainStep: 2,
    terrainBump: false,
    terrainShadows: true,
    waterSegX: 46,
    waterSegZ: 34,
    waterMode: 'medium',
    skyMode: 'medium',
    trees: 330,
    rocks: 120,
    reeds: 135,
    lilies: 85,
    tufts: 220,
    motes: 42,
    clouds: 10,
    birds: 4,
    lanternLights: 2,
    shadows: true,
    mountainCount: 26,
    decorCount: 22,
  },
  high: {
    terrainStep: 2,
    terrainBump: true,
    terrainShadows: true,
    waterSegX: 68,
    waterSegZ: 52,
    waterMode: 'high',
    skyMode: 'high',
    trees: 600,
    rocks: 200,
    reeds: 230,
    lilies: 140,
    tufts: 400,
    motes: 105,
    clouds: 14,
    birds: 5,
    lanternLights: 4,
    shadows: true,
    mountainCount: 34,
    decorCount: 32,
  },
};

export function detectSoftwareGl(): boolean {
  try {
    const gl = document.createElement('canvas').getContext('webgl2');
    if (!gl) return true;
    const ext = gl.getExtension('WEBGL_debug_renderer_info');
    const param = ext ? ext.UNMASKED_RENDERER_WEBGL : gl.RENDERER;
    const gpu = String(gl.getParameter(param));
    gl.getExtension('WEBGL_lose_context')?.loseContext();
    return /SwiftShader|llvmpipe|softpipe|Software|Basic Render/i.test(gpu);
  } catch {
    return false;
  }
}

export function getTerrainHeightAtTile(world: TopDownWorld, tx: number, ty: number): number {
  const cx = Math.max(0, Math.min(world.cols - 1, Math.floor(tx)));
  const cy = Math.max(0, Math.min(world.rows - 1, Math.floor(ty)));
  const idx = cy * world.cols + cx;
  const t = world.tiles[idx] as GroundTile;
  const sd = world.shoreDist ? world.shoreDist[idx] : 0;
  const maxSd = Math.max(1, world.maxShoreDist || 1);
  const depthNorm = Math.min(1, sd / maxSd);

  // Clear sunken pond/river basin: always strictly below waterLevel (0.0m), ranging roughly -1.0m to -4.0m
  if (t === GroundTile.WATER_DEEP) return -2.8 - depthNorm * 1.2;
  if (t === GroundTile.WATER_MID) return -1.8 - depthNorm * 1.0;
  if (t === GroundTile.WATER_SHALLOW) return -1.05 - Math.min(0.45, depthNorm * 0.6);
  // Keep bed submerged underneath the pier so ground triangles never poke through planks or water
  if (t === GroundTile.PIER_PLANK || t === GroundTile.PIER_EDGE || t === GroundTile.BRIDGE_POST) {
    return -1.35;
  }
  if (t === GroundTile.SAND) return 0.16;
  if (t === GroundTile.PATH) return 0.28;
  // Flat, gentle meadow with minimal hills so ground never blocks view of the pond
  const ripple =
    Math.sin(tx * 0.11 + ty * 0.08) * 0.045 +
    Math.cos(tx * 0.06 - ty * 0.1) * 0.035;
  return 0.3 + Math.max(0, ripple);
}

export function getWalkSurfaceY(world: TopDownWorld, wx: number, wy: number): number {
  const tx = wx / TILE;
  const ty = wy / TILE;
  const t =
    world.tiles[
      Math.max(0, Math.min(world.rows - 1, Math.floor(ty))) * world.cols +
        Math.max(0, Math.min(world.cols - 1, Math.floor(tx)))
    ] as GroundTile;
  if (t === GroundTile.PIER_PLANK || t === GroundTile.PIER_EDGE) return 0.58;
  if (isWaterTile(t)) return 0.06;
  return getTerrainHeightAtTile(world, tx, ty);
}

function makeWoodTexture(baseHex: string, darkHex: string, plankGap = 32): THREE.CanvasTexture {
  const c = document.createElement('canvas');
  c.width = 128;
  c.height = 128;
  const ctx = c.getContext('2d')!;
  ctx.fillStyle = baseHex;
  ctx.fillRect(0, 0, 128, 128);
  ctx.strokeStyle = darkHex;
  for (let i = 0; i < 20; i++) {
    ctx.globalAlpha = 0.12 + (i % 3) * 0.07;
    ctx.lineWidth = 1.4;
    ctx.beginPath();
    const y = (i * 6.5) % 128;
    ctx.moveTo(0, y);
    ctx.bezierCurveTo(40, y + ((i % 2) * 3 - 1.5), 85, y - ((i % 2) * 3 - 1.5), 128, y);
    ctx.stroke();
  }
  ctx.globalAlpha = 0.28;
  ctx.fillStyle = darkHex;
  for (let y = 0; y < 128; y += plankGap) {
    ctx.fillRect(0, y, 128, 2);
  }
  const tex = new THREE.CanvasTexture(c);
  tex.wrapS = THREE.RepeatWrapping;
  tex.wrapT = THREE.RepeatWrapping;
  tex.colorSpace = THREE.SRGBColorSpace;
  return tex;
}

function makeShingleTexture(baseHex: string, darkHex: string): THREE.CanvasTexture {
  const c = document.createElement('canvas');
  c.width = 128;
  c.height = 128;
  const ctx = c.getContext('2d')!;
  ctx.fillStyle = baseHex;
  ctx.fillRect(0, 0, 128, 128);
  ctx.strokeStyle = darkHex;
  ctx.lineWidth = 2;
  ctx.globalAlpha = 0.35;
  for (let row = 0; row < 8; row++) {
    const y = row * 16;
    ctx.beginPath();
    ctx.moveTo(0, y);
    ctx.lineTo(128, y);
    ctx.stroke();
    const off = (row % 2) * 16;
    for (let x = off; x < 128; x += 32) {
      ctx.beginPath();
      ctx.moveTo(x, y);
      ctx.lineTo(x, y + 16);
      ctx.stroke();
    }
  }
  const tex = new THREE.CanvasTexture(c);
  tex.wrapS = THREE.RepeatWrapping;
  tex.wrapT = THREE.RepeatWrapping;
  tex.repeat.set(2, 2);
  tex.colorSpace = THREE.SRGBColorSpace;
  return tex;
}

function makeGroundTexture(): THREE.CanvasTexture {
  const c = document.createElement('canvas');
  c.width = 256;
  c.height = 256;
  const ctx = c.getContext('2d')!;
  ctx.fillStyle = '#f2f2f0';
  ctx.fillRect(0, 0, 256, 256);
  // Soft painterly patches for natural meadow variation
  for (let i = 0; i < 90; i++) {
    const x = (i * 97) % 256;
    const y = (i * 53) % 256;
    const r = 10 + (i % 18);
    const v = 224 + (i % 24);
    ctx.fillStyle = `rgba(${v},${v},${v - 4},0.22)`;
    ctx.beginPath();
    ctx.arc(x, y, r, 0, Math.PI * 2);
    ctx.fill();
  }
  // Crisp grass-blade micro detail
  for (let i = 0; i < 1600; i++) {
    const x = (i * 73 + (i >> 3) * 19) % 256;
    const y = (i * 41 + (i >> 2) * 31) % 256;
    const v = 198 + (i % 48);
    ctx.fillStyle = `rgb(${v},${v},${v})`;
    ctx.fillRect(x, y, 2, 3 + (i % 3));
  }
  const tex = new THREE.CanvasTexture(c);
  tex.wrapS = THREE.RepeatWrapping;
  tex.wrapT = THREE.RepeatWrapping;
  tex.repeat.set(34, 34);
  tex.colorSpace = THREE.SRGBColorSpace;
  return tex;
}

function makeBarkTexture(): THREE.CanvasTexture {
  const c = document.createElement('canvas');
  c.width = 128;
  c.height = 128;
  const ctx = c.getContext('2d')!;
  ctx.fillStyle = '#e8e8e8';
  ctx.fillRect(0, 0, 128, 128);
  for (let x = 0; x < 128; x += 6) {
    const v = 155 + ((x * 23) % 70);
    ctx.fillStyle = `rgb(${v},${v},${v})`;
    ctx.fillRect(x, 0, 3 + (x % 2), 128);
    ctx.fillStyle = `rgba(40,32,26,0.32)`;
    ctx.fillRect(x + 4, (x * 17) % 64, 1.5, 42 + (x % 28));
  }
  const tex = new THREE.CanvasTexture(c);
  tex.wrapS = THREE.RepeatWrapping;
  tex.wrapT = THREE.RepeatWrapping;
  tex.repeat.set(1, 2);
  tex.colorSpace = THREE.SRGBColorSpace;
  return tex;
}

function makeStoneTexture(): THREE.CanvasTexture {
  const c = document.createElement('canvas');
  c.width = 128;
  c.height = 128;
  const ctx = c.getContext('2d')!;
  ctx.fillStyle = '#dadada';
  ctx.fillRect(0, 0, 128, 128);
  for (let i = 0; i < 420; i++) {
    const x = (i * 59) % 128;
    const y = (i * 83) % 128;
    const w = 3 + (i % 7);
    const v = 150 + (i % 85);
    ctx.fillStyle = `rgba(${v},${v},${v},0.42)`;
    ctx.fillRect(x, y, w, w);
  }
  const tex = new THREE.CanvasTexture(c);
  tex.wrapS = THREE.RepeatWrapping;
  tex.wrapT = THREE.RepeatWrapping;
  tex.colorSpace = THREE.SRGBColorSpace;
  return tex;
}

function makeGlowSpriteTexture(innerHex: string, midHex: string): THREE.CanvasTexture {
  const c = document.createElement('canvas');
  c.width = 128;
  c.height = 128;
  const ctx = c.getContext('2d')!;
  const g = ctx.createRadialGradient(64, 64, 2, 64, 64, 62);
  g.addColorStop(0, innerHex);
  g.addColorStop(0.28, midHex);
  g.addColorStop(1, 'rgba(255,220,150,0)');
  ctx.fillStyle = g;
  ctx.fillRect(0, 0, 128, 128);
  const tex = new THREE.CanvasTexture(c);
  tex.colorSpace = THREE.SRGBColorSpace;
  return tex;
}

function makeContactShadowTexture(): THREE.CanvasTexture {
  const c = document.createElement('canvas');
  c.width = 64;
  c.height = 64;
  const ctx = c.getContext('2d')!;
  const g = ctx.createRadialGradient(32, 32, 2, 32, 32, 30);
  g.addColorStop(0, 'rgba(0,0,0,0.45)');
  g.addColorStop(0.55, 'rgba(0,0,0,0.18)');
  g.addColorStop(1, 'rgba(0,0,0,0)');
  ctx.fillStyle = g;
  ctx.fillRect(0, 0, 64, 64);
  const tex = new THREE.CanvasTexture(c);
  tex.colorSpace = THREE.SRGBColorSpace;
  return tex;
}

export function createWorldLabelSprite(text: string, accentHex: string): THREE.Sprite {
  const c = document.createElement('canvas');
  c.width = 256;
  c.height = 64;
  const ctx = c.getContext('2d')!;
  ctx.clearRect(0, 0, 256, 64);

  // Crisp wood-framed sign badge
  ctx.fillStyle = 'rgba(24, 18, 14, 0.88)';
  ctx.beginPath();
  ctx.roundRect(12, 8, 232, 46, 10);
  ctx.fill();
  ctx.lineWidth = 4;
  ctx.strokeStyle = accentHex;
  ctx.stroke();

  ctx.fillStyle = '#faf3e3';
  ctx.font = 'bold 26px "Rubik", system-ui, sans-serif';
  ctx.textAlign = 'center';
  ctx.textBaseline = 'middle';
  ctx.fillText(text, 128, 32);

  const tex = new THREE.CanvasTexture(c);
  tex.colorSpace = THREE.SRGBColorSpace;
  const mat = new THREE.SpriteMaterial({
    map: tex,
    transparent: true,
    depthTest: true,
    depthWrite: false,
  });
  const sprite = new THREE.Sprite(mat);
  sprite.scale.set(3.2, 0.8, 1);
  return sprite;
}

function createGabledRoofGeometry(width: number, depth: number, height: number, overhang = 0.45): THREE.BufferGeometry {
  const hw = width / 2 + overhang;
  const shape = new THREE.Shape();
  shape.moveTo(-hw, 0);
  shape.lineTo(0, height);
  shape.lineTo(hw, 0);
  shape.lineTo(hw - 0.14, -0.12);
  shape.lineTo(0, height - 0.16);
  shape.lineTo(-hw + 0.14, -0.12);
  shape.closePath();

  const geo = new THREE.ExtrudeGeometry(shape, {
    depth: depth + overhang * 2,
    bevelEnabled: false,
  });
  geo.translate(0, 0, -(depth + overhang * 2) / 2);
  return geo;
}

function normalizeForMerge(g: THREE.BufferGeometry): THREE.BufferGeometry {
  const out = g.index ? g.toNonIndexed() : g.clone();
  if (!out.getAttribute('normal')) out.computeVertexNormals();
  return out;
}

function buildTreeCanopyGeometry(style: TreeStyle): THREE.BufferGeometry {
  const parts: THREE.BufferGeometry[] = [];
  if (style === 'pine') {
    // Realistic 3-tier Russian/Nordic spruce (ель)!
    const t1 = new THREE.ConeGeometry(1.75, 2.2, 7);
    t1.translate(0, -0.55, 0);
    const t2 = new THREE.ConeGeometry(1.32, 2.0, 7);
    t2.translate(0, 0.72, 0);
    const t3 = new THREE.ConeGeometry(0.84, 1.75, 7);
    t3.translate(0, 1.88, 0);
    parts.push(t1, t2, t3);
  } else if (style === 'cypress') {
    const t1 = new THREE.ConeGeometry(0.95, 2.6, 7);
    t1.translate(0, -0.2, 0);
    const t2 = new THREE.ConeGeometry(0.75, 2.4, 7);
    t2.translate(0, 1.3, 0);
    const t3 = new THREE.ConeGeometry(0.45, 1.7, 7);
    t3.translate(0, 2.6, 0);
    parts.push(t1, t2, t3);
  } else if (style === 'palm') {
    for (let i = 0; i < 5; i++) {
      const a = (i / 5) * Math.PI * 2;
      const frond = new THREE.BoxGeometry(0.46, 0.12, 2.35);
      frond.translate(0, 0, 1.1);
      frond.rotateX(0.38);
      frond.rotateY(a);
      parts.push(frond);
    }
    const top = new THREE.DodecahedronGeometry(0.42, 0);
    parts.push(top);
  } else if (style === 'bamboo') {
    const p1 = new THREE.DodecahedronGeometry(0.72, 0);
    p1.translate(0.28, 0.3, 0);
    const p2 = new THREE.DodecahedronGeometry(0.65, 0);
    p2.translate(-0.25, -0.1, 0.25);
    const p3 = new THREE.DodecahedronGeometry(0.58, 0);
    p3.translate(0, 0.85, -0.18);
    parts.push(p1, p2, p3);
  } else if (style === 'cactus') {
    const arm1 = new THREE.CylinderGeometry(0.18, 0.2, 1.0, 6);
    arm1.rotateZ(Math.PI / 2);
    arm1.translate(0.48, -0.35, 0);
    const arm1Up = new THREE.CylinderGeometry(0.17, 0.19, 0.9, 6);
    arm1Up.translate(0.92, 0.08, 0);
    const arm2 = new THREE.CylinderGeometry(0.17, 0.19, 0.78, 6);
    arm2.rotateZ(-Math.PI / 2);
    arm2.translate(-0.42, -0.05, 0);
    const arm2Up = new THREE.CylinderGeometry(0.16, 0.18, 0.72, 6);
    arm2Up.translate(-0.78, 0.3, 0);
    parts.push(arm1, arm1Up, arm2, arm2Up);
  } else {
    // Rich clustered foliage canopy (birch, sakura, willow, baobab, autumn)
    const c1 = new THREE.DodecahedronGeometry(1.18, 0);
    c1.translate(0, 0.25, 0);
    const c2 = new THREE.DodecahedronGeometry(0.92, 0);
    c2.translate(0.72, -0.12, 0.32);
    const c3 = new THREE.DodecahedronGeometry(0.88, 0);
    c3.translate(-0.68, -0.15, -0.35);
    const c4 = new THREE.DodecahedronGeometry(0.74, 0);
    c4.translate(0.05, 0.92, 0.15);
    parts.push(c1, c2, c3, c4);
  }

  const normalized = parts.map(normalizeForMerge);
  const merged = mergeGeometries(normalized, false);
  for (const p of parts) p.dispose();
  for (const n of normalized) n.dispose();
  if (!merged) return new THREE.ConeGeometry(1.4, 3.2, 7);
  merged.computeVertexNormals();
  return merged;
}

export interface TreeInstanceRecord {
  prop: WorldProp;
  trunkIndex: number;
  canopyIndex: number;
  stumpIndex: number;
  baseScale: number;
  x: number;
  y: number;
  z: number;
  rotY: number;
  chopped: boolean;
  isBig: boolean;
  maxHp: number;
  hp: number;
}

export interface SolidCollider {
  x: number; // world px
  y: number;
  r: number; // world px
}

export interface BuiltWorld {
  root: THREE.Group;
  waterMesh: THREE.Mesh;
  waterUniforms: {
    uTime: { value: number };
    uSunDir: { value: THREE.Vector3 };
    uSunColor: { value: THREE.Color };
    uHorizonColor: { value: THREE.Color };
    uSkyTopColor: { value: THREE.Color };
    uFogColor: { value: THREE.Color };
    uFogDensity: { value: number };
  };
  skyUniforms: {
    uTime: { value: number };
    uTopColor: { value: THREE.Color };
    uHorizonColor: { value: THREE.Color };
    uNightFactor: { value: number };
    uAurora: { value: number };
    uSunDir: { value: THREE.Vector3 };
    uSunColor: { value: THREE.Color };
  };
  skyDome: THREE.Mesh;
  skyDisc: THREE.Mesh;
  sunGlow: THREE.Sprite;
  cloudsGroup: THREE.Group;
  cloudMat: THREE.MeshBasicMaterial;
  birdsGroup: THREE.Group;
  ambientMotes: THREE.Points;
  ambientMoteBase: Float32Array;
  campfireLight: THREE.PointLight | null;
  campfireFlames: THREE.Mesh[];
  smokePuffs: THREE.Mesh[];
  chimneyPos: THREE.Vector3;
  lanternLights: THREE.PointLight[];
  lanternGlows: THREE.Sprite[];
  houseGroup: THREE.Group;
  houseStage0: THREE.Group;
  houseStage1: THREE.Group;
  houseStage2: THREE.Group;
  houseExtraFloors: THREE.Group[];
  houseRoofGroup: THREE.Group;
  houseBalcony: THREE.Group;
  houseDoorPivot: THREE.Group;
  houseLabel: THREE.Sprite;
  treeRecords: TreeInstanceRecord[];
  treeTrunkMesh: THREE.InstancedMesh | null;
  treeCanopyMesh: THREE.InstancedMesh | null;
  treeStumpMesh: THREE.InstancedMesh | null;
  colliders: SolidCollider[];
  houseCollider: SolidCollider;
  promptRing: THREE.Mesh;
  dispose: () => void;
}

export function buildWorld3D(
  world: TopDownWorld,
  country: Country,
  water: WaterBody,
  maxAnisotropy: number,
  isSoftwareGl: boolean,
  initialHouse: HouseState,
  quality: GraphicsQuality = 'medium',
): BuiltWorld {
  const qb = QUALITY_BUDGETS[quality] || QUALITY_BUDGETS.medium;
  const allowShadows = qb.shadows && !isSoftwareGl;
  const root = new THREE.Group();
  const colliders: SolidCollider[] = [];
  const disposables: { dispose: () => void }[] = [];
  const track = <T extends { dispose: () => void }>(obj: T): T => {
    disposables.push(obj);
    return obj;
  };

  const pal = country.palette;
  const colGrass = new THREE.Color(pal.grass);
  const colGrassDark = new THREE.Color(pal.grassDark);
  const colSand = new THREE.Color(pal.sand);
  const colSoil = new THREE.Color(pal.soil);
  const colWaterBedDeep = new THREE.Color(pal.waterDeep).multiplyScalar(0.5);
  const colWaterBedShallow = new THREE.Color(pal.sand).lerp(new THREE.Color(pal.waterTop), 0.35);
  const colStone = new THREE.Color(pal.stone);
  const colStoneDark = new THREE.Color(pal.stoneDark);
  const colMountainFar = new THREE.Color(pal.mountainFar);
  const colMountainNear = new THREE.Color(pal.mountainNear);

  const groundTex = track(makeGroundTexture());
  groundTex.anisotropy = maxAnisotropy;
  const barkTex = track(makeBarkTexture());
  barkTex.anisotropy = maxAnisotropy;
  const stoneTex = track(makeStoneTexture());
  stoneTex.anisotropy = maxAnisotropy;
  const woodTex = track(makeWoodTexture('#8f633b', '#4d321c', 26));
  woodTex.anisotropy = maxAnisotropy;
  const logTex = track(makeWoodTexture('#78502e', '#3c2514', 20));
  logTex.anisotropy = maxAnisotropy;
  const roofShingle = track(makeShingleTexture('#633a27', '#2f1a10'));
  roofShingle.anisotropy = maxAnisotropy;
  const greenShingle = track(makeShingleTexture('#2c5944', '#163024'));
  greenShingle.anisotropy = maxAnisotropy;
  const sunGlowTex = track(makeGlowSpriteTexture('rgba(255,250,220,0.95)', 'rgba(255,204,112,0.42)'));
  const lanternGlowTex = track(makeGlowSpriteTexture('rgba(255,235,175,0.85)', 'rgba(255,168,68,0.34)'));

  // --- 1. Heightmapped Terrain Mesh (adaptive step keeps vertex count mobile-friendly even on 5x seas!) ---
  const mapArea = world.cols * world.rows;
  const targetVerts = quality === 'low' ? 3000 : quality === 'medium' ? 5200 : 6400;
  const effTerrainStep = Math.max(qb.terrainStep, Math.ceil(Math.sqrt(mapArea / targetVerts)));
  const segX = Math.max(20, Math.floor((world.cols - 1) / effTerrainStep));
  const segZ = Math.max(16, Math.floor((world.rows - 1) / effTerrainStep));
  const tGeo = track(new THREE.PlaneGeometry(world.cols, world.rows, segX, segZ));
  tGeo.rotateX(-Math.PI / 2);
  tGeo.translate(world.cols / 2, 0, world.rows / 2);

  const posAttr = tGeo.attributes.position as THREE.BufferAttribute;
  const colors = new Float32Array(posAttr.count * 3);
  const tmpColor = new THREE.Color();

  // Season-driven ground palette shifts (snowy winter banks vs golden autumn vs lush summer!)
  const isSnowySeason = water.weatherBias === 'snow' || water.tempC <= 4;
  const isAutumnSeason = country.id === 'ca' && !isSnowySeason;
  const isSakuraSeason = country.id === 'jp' && water.weatherBias === 'petals';
  const colSnowGround = new THREE.Color(0xe6eef5);
  const colAutumnGround = new THREE.Color(0x8e723d);
  const colPetalTint = new THREE.Color(0xf7c9da);

  const sampleTileSafe = (px: number, pz: number): GroundTile => {
    const sx = Math.max(0, Math.min(world.cols - 1, Math.floor(px)));
    const sz = Math.max(0, Math.min(world.rows - 1, Math.floor(pz)));
    return world.tiles[sz * world.cols + sx] as GroundTile;
  };
  const isSubmergedTile = (t: GroundTile) =>
    isWaterTile(t) || t === GroundTile.PIER_PLANK || t === GroundTile.PIER_EDGE || t === GroundTile.BRIDGE_POST;

  const probe = Math.max(1, Math.round(effTerrainStep * 0.55));
  for (let i = 0; i < posAttr.count; i++) {
    const x = posAttr.getX(i);
    const z = posAttr.getZ(i);
    const tile = sampleTileSafe(x, z);
    let h = getTerrainHeightAtTile(world, x, z);

    // Prevent coarse-grid triangles from stretching land height over adjacent water tiles
    if (!isSubmergedTile(tile)) {
      let waterHits = 0;
      for (let dz = -1; dz <= 1; dz++) {
        for (let dx = -1; dx <= 1; dx++) {
          if (dx === 0 && dz === 0) continue;
          if (isSubmergedTile(sampleTileSafe(x + dx * probe, z + dz * probe))) {
            waterHits++;
          }
        }
      }
      if (waterHits >= 5) {
        h = -1.05;
      } else if (waterHits >= 1) {
        // Smooth gentle shoreline slope meeting water cleanly
        h = Math.min(h, 0.12);
      }
    }

    const edgeDist = Math.min(x, world.cols - x, z, world.rows - z);
    if (!isSubmergedTile(tile) && edgeDist < 10) {
      const lift = (1 - edgeDist / 10) * 0.45;
      h += lift * (0.7 + 0.3 * Math.sin(x * 0.2 + z * 0.18));
    }
    posAttr.setY(i, h);

    if (tile === GroundTile.WATER_DEEP) tmpColor.copy(colWaterBedDeep);
    else if (tile === GroundTile.WATER_MID) tmpColor.copy(colWaterBedShallow).lerp(colWaterBedDeep, 0.55);
    else if (tile === GroundTile.WATER_SHALLOW || tile === GroundTile.PIER_PLANK || tile === GroundTile.PIER_EDGE || tile === GroundTile.BRIDGE_POST) {
      tmpColor.copy(colWaterBedShallow);
    } else if (tile === GroundTile.SAND) {
      tmpColor.copy(colSand);
      if (isSnowySeason) tmpColor.lerp(colSnowGround, 0.42);
    } else if (tile === GroundTile.PATH) {
      tmpColor.copy(colSoil);
    } else if (tile === GroundTile.GRASS_ALT) {
      tmpColor.copy(colGrassDark);
    } else {
      const mix = (Math.sin(x * 0.35) * Math.cos(z * 0.31) + 1) * 0.5;
      tmpColor.copy(colGrass).lerp(colGrassDark, mix * 0.45);
      if (isSnowySeason) tmpColor.lerp(colSnowGround, 0.45 + mix * 0.25);
      else if (isAutumnSeason && mix > 0.58) tmpColor.lerp(colAutumnGround, 0.32);
      else if (isSakuraSeason && mix > 0.72) tmpColor.lerp(colPetalTint, 0.22);
    }
    if (edgeDist < 5 && !isSubmergedTile(tile)) {
      tmpColor.lerp(isSnowySeason ? colSnowGround : colStoneDark, (1 - edgeDist / 5) * 0.3);
    }
    colors[i * 3] = tmpColor.r;
    colors[i * 3 + 1] = tmpColor.g;
    colors[i * 3 + 2] = tmpColor.b;
  }
  tGeo.setAttribute('color', new THREE.BufferAttribute(colors, 3));
  tGeo.computeVertexNormals();

  const tMat = track(
    new THREE.MeshStandardMaterial({
      vertexColors: true,
      map: groundTex,
      bumpMap: qb.terrainBump ? groundTex : null,
      bumpScale: 0.08,
      roughness: 0.92,
      metalness: 0.0,
      envMapIntensity: 0.0,
      flatShading: false,
    }),
  );
  const terrainMesh = new THREE.Mesh(tGeo, tMat);
  terrainMesh.receiveShadow = allowShadows && qb.terrainShadows;
  root.add(terrainMesh);

  // Outer perimeter ground — 4 flat skirt strips placed strictly OUTSIDE [0..cols] x [0..rows]
  // so outer meadow NEVER overlaps or cuts across the playable pond, river, or open sea!
  const isSeaMap = water.type === 'sea';
  const skirtPad = isSeaMap ? Math.max(world.cols, world.rows) * 1.45 : Math.max(world.cols, world.rows) * 1.1;
  const isIslandOcean = world.layout === 'island_cove' || isSeaMap;
  const outerCol = isIslandOcean
    ? colWaterBedDeep
    : isSnowySeason
      ? colSnowGround.clone().lerp(colGrassDark, 0.25)
      : colGrassDark;
  const outerY = isIslandOcean ? -3.4 : 0.26;
  const outerMat = track(new THREE.MeshStandardMaterial({ color: outerCol, roughness: 0.98, envMapIntensity: 0.0 }));
  const addSkirt = (w: number, d: number, cx: number, cz: number, mat: THREE.Material = outerMat, y = outerY) => {
    const g = track(new THREE.PlaneGeometry(w, d));
    g.rotateX(-Math.PI / 2);
    const m = new THREE.Mesh(g, mat);
    m.position.set(cx, y, cz);
    root.add(m);
  };
  addSkirt(world.cols + skirtPad * 2, skirtPad, world.cols * 0.5, -skirtPad * 0.5);
  addSkirt(world.cols + skirtPad * 2, skirtPad, world.cols * 0.5, world.rows + skirtPad * 0.5);
  addSkirt(skirtPad, world.rows, -skirtPad * 0.5, world.rows * 0.5);
  addSkirt(skirtPad, world.rows, world.cols + skirtPad * 0.5, world.rows * 0.5);
  if (isIslandOcean) {
    // Seamless endless ocean water surface outside the playable sea rect so there is zero edge cliff!
    const farWaterMat = track(
      new THREE.MeshStandardMaterial({
        color: new THREE.Color(pal.waterDeep).lerp(new THREE.Color(pal.waterTop), 0.32),
        roughness: 0.22,
        metalness: 0.12,
        envMapIntensity: 0.15,
      }),
    );
    addSkirt(world.cols + skirtPad * 2, skirtPad, world.cols * 0.5, -skirtPad * 0.5, farWaterMat, -0.02);
    addSkirt(world.cols + skirtPad * 2, skirtPad, world.cols * 0.5, world.rows + skirtPad * 0.5, farWaterMat, -0.02);
    addSkirt(skirtPad, world.rows, -skirtPad * 0.5, world.rows * 0.5, farWaterMat, -0.02);
    addSkirt(skirtPad, world.rows, world.cols + skirtPad * 0.5, world.rows * 0.5, farWaterMat, -0.02);
  }

  // --- Biome & Season-Specific Horizon Backdrop (strictly outside map bounds, gentle rural hills!) ---
  const dummy = new THREE.Object3D();
  // On vast open seas show fewer distant silhouette islands for wide ocean feel + lower GPU load!
  const mtnCount = isSeaMap ? Math.max(6, Math.floor(qb.mountainCount * 0.42)) : qb.mountainCount;

  const isDesert = country.id === 'eg' || country.id === 'mx';
  const isTropical = country.id === 'br' || country.id === 'th';
  const isRuralPlain = country.id === 'ru' && !isSnowySeason;
  const isAlpinePeaks = (country.id === 'no' || country.id === 'nz' || country.id === 'is') || isSnowySeason;

  const makeHorizonGeo = () => {
    let g: THREE.BufferGeometry;
    if (isRuralPlain || (country.id === 'jp' && !isSnowySeason)) {
      // Low, gentle green countryside hills on the distant horizon (never blocking the pond!)
      g = track(new THREE.SphereGeometry(22, 10, 5, 0, Math.PI * 2, 0, Math.PI * 0.52));
      g.scale(1.25, 0.34, 0.95);
    } else if (isDesert) {
      // Flat-topped sandstone mesas / desert dunes
      g = track(new THREE.CylinderGeometry(16, 30, 20, 7, 2));
    } else if (isTropical) {
      // Tall karst limestone jungle towers (Thailand) / lush rainforest hills (Brazil)
      g = track(country.id === 'th' ? new THREE.CylinderGeometry(8, 15, 36, 7, 2) : new THREE.ConeGeometry(26, 28, 7, 2));
    } else {
      // Alpine / Nordic fjord peaks (only where peaks actually belong!)
      g = track(new THREE.ConeGeometry(26, 42, 7, 3));
    }
    const p = g.attributes.position as THREE.BufferAttribute;
    const cols = new Float32Array(p.count * 3);
    const tc = new THREE.Color();
    const baseCol = isRuralPlain
      ? colGrass.clone().lerp(colMountainFar, 0.35)
      : country.id === 'ca' && !isSnowySeason
        ? colGrassDark.clone().lerp(new THREE.Color(0xc46b32), 0.45)
        : isDesert
          ? colSand.clone().lerp(colMountainNear, 0.45)
          : isTropical
            ? colMountainNear.clone().lerp(new THREE.Color(0x2d6b45), 0.48)
            : country.id === 'is'
              ? new THREE.Color(0x3a434c)
              : colMountainNear;
    const peakCol = isAlpinePeaks
      ? new THREE.Color(country.id === 'is' ? 0xcfdce6 : 0xeef5fc)
      : isRuralPlain
        ? colGrassDark.clone().lerp(colMountainFar, 0.42)
        : isDesert
          ? colSand.clone().multiplyScalar(1.06)
          : isTropical
            ? new THREE.Color(0x3b8c4e)
            : country.id === 'ca'
              ? new THREE.Color(0xd9843b)
              : colMountainFar;
    const maxY = isRuralPlain ? 7.5 : isDesert ? 10 : isTropical ? 18 : 21;
    const minY = -maxY;
    const capStart = isAlpinePeaks ? (country.id === 'no' || isSnowySeason ? 0.56 : 0.68) : 0.55;
    for (let i = 0; i < p.count; i++) {
      const vx = p.getX(i);
      const vy = p.getY(i);
      const vz = p.getZ(i);
      const nh = Math.max(0, Math.min(1, (vy - minY) / (maxY - minY)));
      if (isAlpinePeaks && nh > 0.08 && nh < 0.94) {
        const crag = 1 + Math.sin(vx * 0.22 + vz * 0.19) * 0.14;
        p.setX(i, vx * crag);
        p.setZ(i, vz * crag);
      }
      if (nh > capStart) {
        tc.copy(baseCol).lerp(peakCol, Math.min(1, (nh - capStart) / 0.28));
      } else {
        tc.copy(baseCol).multiplyScalar(0.84 + nh * 0.2);
      }
      cols[i * 3] = tc.r;
      cols[i * 3 + 1] = tc.g;
      cols[i * 3 + 2] = tc.b;
    }
    g.setAttribute('color', new THREE.BufferAttribute(cols, 3));
    g.computeVertexNormals();
    return g;
  };

  // Guarantee every horizon hill/mountain sits strictly outside the playable map rectangle!
  const hillBaseRadius = isRuralPlain ? 28 : isDesert ? 30 : 27;
  const maxHillScale = 1.65;
  const safeMargin = hillBaseRadius * maxHillScale + 24;
  const radiusX = world.cols * 0.5 + safeMargin;
  const radiusZ = world.rows * 0.5 + safeMargin;

  const mtnGeo = makeHorizonGeo();
  const mtnMat = track(
    new THREE.MeshStandardMaterial({
      color: 0xffffff,
      vertexColors: true,
      roughness: 0.94,
      envMapIntensity: 0.0,
      flatShading: !isRuralPlain,
    }),
  );
  const mtnMesh = new THREE.InstancedMesh(mtnGeo, mtnMat, mtnCount);
  for (let i = 0; i < mtnCount; i++) {
    const a = (i / mtnCount) * Math.PI * 2 + (water.seed % 7) * 0.1;
    const isFar = i % 2 === 0;
    const distScale = isFar ? 1.18 + (i % 3) * 0.08 : 1.0 + (i % 3) * 0.05;
    const cxDir = Math.cos(a);
    const czDir = Math.sin(a);
    const sq = Math.max(Math.abs(cxDir), Math.abs(czDir)) || 1;
    const mx = world.cols / 2 + (cxDir / sq) * radiusX * distScale;
    const mz = world.rows / 2 + (czDir / sq) * radiusZ * distScale;
    const sy = isRuralPlain
      ? 0.55 + ((i * 19 + water.seed) % 10) * 0.05
      : (isFar ? 1.05 : 0.78) + ((i * 19 + water.seed) % 10) * 0.09;
    const sx = (isFar ? 1.2 : 0.95) + ((i * 11) % 7) * 0.1;
    const halfH = isRuralPlain ? 0.2 : isDesert ? 10 : isTropical ? (country.id === 'th' ? 18 : 14) : 21;
    const baseY = isRuralPlain ? -0.1 : halfH * sy - 1.2;
    dummy.position.set(mx, baseY, mz);
    dummy.rotation.set(0, a * 1.7, 0);
    dummy.scale.set(sx, sy, sx * 0.85);
    dummy.updateMatrix();
    mtnMesh.setMatrixAt(i, dummy.matrix);
    mtnMesh.setColorAt(i, isFar ? new THREE.Color(0xffffff).lerp(colMountainFar, 0.25) : new THREE.Color(0xffffff));
  }
  mtnMesh.instanceMatrix.needsUpdate = true;
  if (mtnMesh.instanceColor) mtnMesh.instanceColor.needsUpdate = true;
  mtnMesh.computeBoundingSphere();
  root.add(mtnMesh);

  // Iconic Country Landmark Silhouettes on the Far Horizon (1–2 draw calls!)
  if (country.id === 'jp') {
    const fujiGeo = track(new THREE.ConeGeometry(44, 58, 12, 3));
    const fp = fujiGeo.attributes.position as THREE.BufferAttribute;
    const fc = new Float32Array(fp.count * 3);
    const tc = new THREE.Color();
    for (let i = 0; i < fp.count; i++) {
      const nh = (fp.getY(i) + 29) / 58;
      tc.copy(nh > 0.62 ? new THREE.Color(0xf2f6fc) : new THREE.Color(0x525d7d));
      fc[i * 3] = tc.r;
      fc[i * 3 + 1] = tc.g;
      fc[i * 3 + 2] = tc.b;
    }
    fujiGeo.setAttribute('color', new THREE.BufferAttribute(fc, 3));
    const fuji = new THREE.Mesh(
      fujiGeo,
      track(new THREE.MeshBasicMaterial({ vertexColors: true, fog: true })),
    );
    fuji.position.set(world.cols / 2 + 12, 24, -radiusZ * 1.05);
    root.add(fuji);
  } else if (country.id === 'eg') {
    const pyrMat = track(new THREE.MeshStandardMaterial({ color: 0xd4b27c, roughness: 0.94, envMapIntensity: 0.0, flatShading: true }));
    const pyrGeo = track(new THREE.ConeGeometry(24, 30, 4));
    for (const [ox, oz, sc] of [[-48, -radiusZ * 1.0, 1.15], [0, -radiusZ * 1.08, 1.35], [46, -radiusZ * 0.98, 0.78]]) {
      const pyr = new THREE.Mesh(pyrGeo, pyrMat);
      pyr.position.set(world.cols / 2 + ox, 13 * sc - 1, oz);
      pyr.rotation.y = Math.PI * 0.25;
      pyr.scale.setScalar(sc);
      root.add(pyr);
    }
  } else if (isRuralPlain) {
    // Classic distant wooden Russian village windmill sitting on the far meadow beyond the pond
    const wm = new THREE.Group();
    wm.position.set(world.cols / 2 - 42, 0.25, -42);
    const wmMat = track(new THREE.MeshStandardMaterial({ color: 0x705136, roughness: 0.9, envMapIntensity: 0.0 }));
    const tower = new THREE.Mesh(track(new THREE.CylinderGeometry(2.6, 4.8, 14, 6)), wmMat);
    tower.position.y = 7;
    const cap = new THREE.Mesh(track(new THREE.ConeGeometry(3.2, 4.2, 6)), track(new THREE.MeshStandardMaterial({ color: 0x523924, roughness: 0.9, envMapIntensity: 0.0 })));
    cap.position.y = 16;
    const blade1 = new THREE.Mesh(track(new THREE.BoxGeometry(1.1, 15, 0.35)), wmMat);
    blade1.position.set(0, 12.2, 3.3);
    blade1.rotation.z = 0.55;
    const blade2 = new THREE.Mesh(track(new THREE.BoxGeometry(15, 1.1, 0.35)), wmMat);
    blade2.position.set(0, 12.2, 3.3);
    blade2.rotation.z = 0.55;
    wm.add(tower, cap, blade1, blade2);
    root.add(wm);
  }

  // --- Quality-Scaled Atmospheric Sky Dome (ZERO heavy FBM on Low/Medium for massive mobile FPS gain!) ---
  const skyUniforms = {
    uTime: { value: 0 },
    uTopColor: { value: new THREE.Color(pal.skyDayTop) },
    uHorizonColor: { value: new THREE.Color(pal.skyDayBot) },
    uNightFactor: { value: 0.0 },
    uAurora: { value: pal.aurora ? 1.0 : 0.0 },
    uSunDir: { value: new THREE.Vector3(0.4, 0.5, -0.7).normalize() },
    uSunColor: { value: new THREE.Color(0xfff0c2) },
  };
  const skySegs = qb.skyMode === 'lite' ? 24 : qb.skyMode === 'medium' ? 28 : 32;
  const skyDomeGeo = track(new THREE.SphereGeometry(220, skySegs, Math.floor(skySegs * 0.68)));
  const skyDomeMat = track(
    new THREE.ShaderMaterial({
      side: THREE.BackSide,
      depthWrite: false,
      fog: false,
      uniforms: skyUniforms,
      vertexShader: `
        varying vec3 vWorldDir;
        void main() {
          vec4 wp = modelMatrix * vec4(position, 1.0);
          vWorldDir = normalize(position);
          gl_Position = projectionMatrix * viewMatrix * wp;
        }
      `,
      fragmentShader: `
        uniform float uTime;
        uniform vec3 uTopColor;
        uniform vec3 uHorizonColor;
        uniform float uNightFactor;
        uniform float uAurora;
        uniform vec3 uSunDir;
        uniform vec3 uSunColor;
        varying vec3 vWorldDir;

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

        float fbm(vec2 p) {
          float s = 0.0;
          float a = 0.54;
          for (int i = 0; i < ${qb.skyMode === 'high' ? 3 : 2}; i++) {
            s += a * vnoise(p);
            p = p * 2.08 + vec2(1.7, 9.2);
            a *= 0.5;
          }
          return s;
        }

        void main() {
          vec3 dir = normalize(vWorldDir);
          float h = clamp(dir.y, 0.0, 1.0);
          vec3 col = mix(uHorizonColor, uTopColor, pow(h, 0.54));

          vec3 sDir = normalize(uSunDir);
          float sunDot = max(0.0, dot(dir, sDir));
          float horizonBand = pow(1.0 - h, 4.0);
          col += mix(uHorizonColor, uSunColor, 0.65) * horizonBand * (0.28 + sunDot * 0.25);
          col += uSunColor * pow(sunDot, 10.0) * 0.3;
          col += uSunColor * pow(sunDot, 80.0) * 0.72;

          ${
            qb.skyMode === 'lite'
              ? `// Ultra-fast analytical soft cloud band (no FBM loops for smooth 60 FPS on budget Mali GPUs!)
          if (dir.y > 0.06) {
            vec2 cuv = dir.xz / (dir.y + 0.28) * 1.15 + vec2(uTime * 0.01, uTime * 0.004);
            float cl = sin(cuv.x * 2.1 + sin(cuv.y * 1.7)) * cos(cuv.y * 1.9 - cuv.x * 0.8) * 0.5 + 0.5;
            float density = smoothstep(0.56, 0.9, cl) * smoothstep(0.06, 0.24, dir.y);
            vec3 cloudCol = mix(vec3(0.92, 0.95, 0.99), vec3(0.16, 0.22, 0.36), uNightFactor * 0.86);
            col = mix(col, cloudCol, density * (0.55 - uNightFactor * 0.24));
          }`
              : `if (dir.y > 0.04) {
            vec2 cloudUv = dir.xz / (dir.y + 0.2) * 1.4 + vec2(uTime * 0.012, uTime * 0.005);
            float cl = fbm(cloudUv);
            float density = smoothstep(0.46, 0.78, cl) * smoothstep(0.04, 0.19, dir.y);
            vec3 cloudDay = mix(vec3(0.76, 0.84, 0.94), vec3(1.0, 0.98, 0.94), smoothstep(0.45, 0.85, cl + sunDot * 0.25));
            vec3 cloudNight = vec3(0.16, 0.22, 0.36);
            vec3 cloudCol = mix(cloudDay, cloudNight, uNightFactor * 0.88);
            cloudCol += uSunColor * pow(sunDot, 4.0) * 0.34 * (1.0 - uNightFactor * 0.8);
            col = mix(col, cloudCol, density * (0.72 - uNightFactor * 0.3));
          }`
          }

          // Twinkling night stars (fade in smoothly only once sunset deepens into night)
          if (uNightFactor > 0.45 && dir.y > 0.08) {
            float starFade = smoothstep(0.45, 0.92, uNightFactor);
            float mw = exp(-pow(dir.x * 1.6 - dir.z * 0.8 + 0.15, 2.0) * 6.0) * smoothstep(0.08, 0.55, dir.y);
            col += vec3(0.14, 0.22, 0.42) * mw * starFade * 0.34;
            vec2 starUv = floor(dir.xz / max(0.16, dir.y) * 135.0);
            float n = hash21(starUv);
            if (n > 0.996) {
              float tw = 0.55 + 0.45 * sin(uTime * 2.8 + n * 420.0);
              vec3 stCol = n > 0.9985 ? vec3(1.0, 0.92, 0.8) : vec3(0.84, 0.93, 1.0);
              col += stCol * tw * starFade * smoothstep(0.08, 0.45, dir.y) * 0.9;
            }
          }

          // Shimmering dual-curtain Northern Lights in Norway at dusk/night!
          if (uAurora > 0.5 && uNightFactor > 0.2 && dir.y > 0.1 && dir.y < 0.78) {
            float wave = sin(dir.x * 4.8 + uTime * 0.36) * 0.08 + sin(dir.z * 6.8 - uTime * 0.22) * 0.05;
            float band = smoothstep(0.2, 0.37, dir.y + wave) * (1.0 - smoothstep(0.46, 0.74, dir.y + wave));
            float curtain = 0.45 + 0.55 * sin(dir.x * 14.0 + dir.z * 6.0 + uTime * 0.82);
            vec3 aCol = mix(vec3(0.12, 0.98, 0.62), vec3(0.48, 0.48, 1.0), smoothstep(0.26, 0.64, dir.y));
            col += aCol * band * curtain * uNightFactor * 0.58;
          }

          gl_FragColor = vec4(col, 1.0);
        }
      `,
    }),
  );
  const skyDome = new THREE.Mesh(skyDomeGeo, skyDomeMat);
  skyDome.position.set(world.cols / 2, 0, world.rows / 2);
  skyDome.renderOrder = -100;
  skyDome.frustumCulled = false;
  root.add(skyDome);

  // Sun / Moon Disc + Additive Golden Bloom Halo Sprite
  const skyDisc = new THREE.Mesh(
    track(new THREE.SphereGeometry(5.2, 16, 16)),
    track(new THREE.MeshBasicMaterial({ color: 0xfff5d4, fog: false })),
  );
  const sunGlow = new THREE.Sprite(
    track(
      new THREE.SpriteMaterial({
        map: sunGlowTex,
        transparent: true,
        opacity: 0.78,
        blending: THREE.AdditiveBlending,
        depthWrite: false,
        fog: false,
      }),
    ),
  );
  sunGlow.scale.set(34, 34, 1);
  skyDisc.add(sunGlow);
  root.add(skyDisc);

  const cloudsGroup = new THREE.Group();
  const cloudMat = track(
    new THREE.MeshBasicMaterial({
      color: 0xf4f9ff,
      transparent: true,
      opacity: 0.72,
      depthWrite: false,
      fog: true,
    }),
  );
  const cloudGeo = track(new THREE.DodecahedronGeometry(3.2, 1));
  for (let i = 0; i < qb.clouds; i++) {
    const cg = new THREE.Group();
    const a = (i / Math.max(1, qb.clouds)) * Math.PI * 2;
    const dist = 42 + (i % 4) * 24;
    cg.position.set(world.cols / 2 + Math.cos(a) * dist, 28 + (i % 3) * 6, world.rows / 2 + Math.sin(a) * dist);
    const p1 = new THREE.Mesh(cloudGeo, cloudMat);
    p1.scale.set(1.6, 0.45, 1.0);
    const p2 = new THREE.Mesh(cloudGeo, cloudMat);
    p2.position.set(2.8, 0.5, 0.4);
    p2.scale.set(1.1, 0.5, 0.9);
    if (qb.clouds >= 10) {
      const p3 = new THREE.Mesh(cloudGeo, cloudMat);
      p3.position.set(-2.6, 0.3, -0.3);
      p3.scale.set(1.0, 0.42, 0.85);
      cg.add(p1, p2, p3);
    } else {
      cg.add(p1, p2);
    }
    cloudsGroup.add(cg);
  }
  root.add(cloudsGroup);

  // Lightweight circling shore birds (quality-scaled)
  const birdsGroup = new THREE.Group();
  const birdMat = track(new THREE.MeshBasicMaterial({ color: 0xf5f5f2, side: THREE.DoubleSide }));
  const wingGeo = track(new THREE.BoxGeometry(0.95, 0.04, 0.28));
  wingGeo.translate(0.47, 0, 0);
  for (let i = 0; i < qb.birds; i++) {
    const bg = new THREE.Group();
    const body = new THREE.Mesh(track(new THREE.BoxGeometry(0.22, 0.14, 0.52)), birdMat);
    const wL = new THREE.Mesh(wingGeo, birdMat);
    const wR = new THREE.Mesh(wingGeo, birdMat);
    wR.rotation.y = Math.PI;
    bg.add(body, wL, wR);
    bg.userData = {
      angle: (i / Math.max(1, qb.birds)) * Math.PI * 2,
      radius: 22 + (i % 3) * 14,
      height: 15 + (i % 3) * 4.5,
      speed: 0.16 + (i % 3) * 0.04,
      flapOffset: i * 1.3,
      wL,
      wR,
    };
    birdsGroup.add(bg);
  }
  root.add(birdsGroup);

  // --- 2. Quality-Scaled Water Surface (Ultra-fast custom ShaderMaterial on Low/Medium!) ---
  const wSegX = qb.waterSegX;
  const wSegZ = qb.waterSegZ;
  const wExtra = isIslandOcean ? skirtPad * 2 : 0;
  const wGeo = track(new THREE.PlaneGeometry(world.cols + wExtra, world.rows + wExtra, wSegX, wSegZ));
  wGeo.rotateX(-Math.PI / 2);
  wGeo.translate(world.cols / 2, 0.0, world.rows / 2);

  const waterUniforms = {
    uTime: { value: 0 },
    uSunDir: { value: new THREE.Vector3(0.4, 0.5, -0.7).normalize() },
    uSunColor: { value: new THREE.Color(0xfff0c2) },
    uHorizonColor: { value: new THREE.Color(pal.skyDayBot) },
    uSkyTopColor: { value: new THREE.Color(pal.skyDayTop) },
    uFogColor: { value: new THREE.Color(pal.skyDayBot) },
    uFogDensity: { value: 0.0085 },
  };
  const wColor = new THREE.Color(pal.waterTop).lerp(new THREE.Color(pal.waterDeep), 0.28);
  const wOpacity = water.clarity === 'crystal' ? 0.72 : water.clarity === 'clear' ? 0.8 : 0.88;
  let wMat: THREE.Material;

  if (qb.waterMode === 'high') {
    const stdW = new THREE.MeshStandardMaterial({
      color: wColor,
      roughness: water.clarity === 'crystal' ? 0.05 : water.clarity === 'clear' ? 0.09 : 0.2,
      metalness: 0.42,
      transparent: true,
      opacity: wOpacity,
      depthWrite: false,
    });
    stdW.onBeforeCompile = (shader) => {
      shader.uniforms.uTime = waterUniforms.uTime;
      shader.uniforms.uSunDir = waterUniforms.uSunDir;
      shader.uniforms.uSunColor = waterUniforms.uSunColor;
      shader.uniforms.uHorizonColor = waterUniforms.uHorizonColor;
      shader.uniforms.uSkyTopColor = waterUniforms.uSkyTopColor;
      shader.vertexShader = shader.vertexShader
        .replace('#include <common>', '#include <common>\nuniform float uTime;\nvarying float vWaveH;\nvarying vec2 vWaterUv;\nvarying vec3 vWorldPosW;')
        .replace(
          '#include <begin_vertex>',
          `#include <begin_vertex>
          float wave = sin(position.x * 0.62 + uTime * 1.55) * 0.072
                     + cos(position.z * 0.54 - uTime * 1.25) * 0.058
                     + sin((position.x + position.z) * 0.34 + uTime * 0.95) * 0.042
                     + cos((position.x - position.z) * 0.75 + uTime * 2.05) * 0.02;
          vWaveH = wave;
          vWaterUv = position.xz;
          transformed.y += wave;
          vWorldPosW = (modelMatrix * vec4(transformed, 1.0)).xyz;`,
        );
      shader.fragmentShader = shader.fragmentShader
        .replace('#include <common>', '#include <common>\nuniform float uTime;\nuniform vec3 uSunDir;\nuniform vec3 uSunColor;\nuniform vec3 uHorizonColor;\nuniform vec3 uSkyTopColor;\nvarying float vWaveH;\nvarying vec2 vWaterUv;\nvarying vec3 vWorldPosW;')
        .replace(
          '#include <color_fragment>',
          `#include <color_fragment>
          float ca1 = sin(vWaterUv.x * 1.7 + uTime * 1.3 + sin(vWaterUv.y * 1.3 - uTime * 0.9));
          float ca2 = cos(vWaterUv.y * 1.9 - uTime * 1.1 + cos(vWaterUv.x * 1.5 + uTime * 0.8));
          float caustics = smoothstep(0.65, 1.85, ca1 * ca2 + 0.95);
          diffuseColor.rgb += vec3(0.22, 0.45, 0.48) * caustics * 0.16;
          float glint = sin(vWaterUv.x * 2.3 + uTime * 2.35) * cos(vWaterUv.y * 2.5 - uTime * 1.85);
          float crest = smoothstep(0.062, 0.155, vWaveH + glint * 0.042);
          diffuseColor.rgb = mix(diffuseColor.rgb, vec3(0.92, 0.98, 1.0), crest * 0.3);
          vec3 viewW = normalize(cameraPosition - vWorldPosW);
          float fresnel = pow(1.0 - max(0.0, viewW.y), 3.2);
          vec3 skyRefl = mix(uSkyTopColor * 0.85, uHorizonColor * 0.92, fresnel);
          diffuseColor.rgb = mix(diffuseColor.rgb, skyRefl, fresnel * 0.34);
          vec3 rippleN = normalize(vec3(
            cos(vWaterUv.x * 1.2 + uTime * 1.75) * 0.16 + sin(vWaterUv.y * 2.6 - uTime * 2.15) * 0.06,
            1.0,
            sin(vWaterUv.y * 1.05 - uTime * 1.45) * 0.16 + cos(vWaterUv.x * 2.4 + uTime * 1.95) * 0.06
          ));
          vec3 halfV = normalize(normalize(uSunDir) + viewW);
          float ndh = max(0.0, dot(rippleN, halfV));
          diffuseColor.rgb += uSunColor * (pow(ndh, 44.0) * 0.38 + pow(ndh, 210.0) * 1.35);`,
        );
    };
    wMat = track(stdW);
  } else {
    // Fast custom shader water: skips PBR lighting loop, PMREM envMap & shadow sampling!
    const isMed = qb.waterMode === 'medium';
    wMat = track(
      new THREE.ShaderMaterial({
        transparent: true,
        depthWrite: false,
        uniforms: {
          uTime: waterUniforms.uTime,
          uSunDir: waterUniforms.uSunDir,
          uSunColor: waterUniforms.uSunColor,
          uHorizonColor: waterUniforms.uHorizonColor,
          uSkyTopColor: waterUniforms.uSkyTopColor,
          uFogColor: waterUniforms.uFogColor,
          uFogDensity: waterUniforms.uFogDensity,
          uBaseColor: { value: wColor },
          uOpacity: { value: wOpacity },
        },
        vertexShader: `
          uniform float uTime;
          varying float vWaveH;
          varying vec2 vWaterUv;
          varying vec3 vWorldPosW;
          void main() {
            vec3 pos = position;
            float wave = sin(pos.x * 0.62 + uTime * 1.55) * 0.07
                       + cos(pos.z * 0.54 - uTime * 1.25) * 0.055;
            vWaveH = wave;
            vWaterUv = pos.xz;
            pos.y += wave;
            vec4 wp = modelMatrix * vec4(pos, 1.0);
            vWorldPosW = wp.xyz;
            gl_Position = projectionMatrix * viewMatrix * wp;
          }
        `,
        fragmentShader: `
          uniform float uTime;
          uniform vec3 uSunDir;
          uniform vec3 uSunColor;
          uniform vec3 uHorizonColor;
          uniform vec3 uSkyTopColor;
          uniform vec3 uFogColor;
          uniform float uFogDensity;
          uniform vec3 uBaseColor;
          uniform float uOpacity;
          varying float vWaveH;
          varying vec2 vWaterUv;
          varying vec3 vWorldPosW;
          void main() {
            vec3 col = uBaseColor;
            ${
              isMed
                ? `float ca = sin(vWaterUv.x * 1.65 + uTime * 1.2) * cos(vWaterUv.y * 1.75 - uTime * 1.0);
            col += vec3(0.16, 0.34, 0.38) * smoothstep(0.25, 0.92, ca) * 0.16;`
                : ''
            }
            float crest = smoothstep(0.055, 0.12, vWaveH);
            col = mix(col, vec3(0.9, 0.97, 1.0), crest * 0.24);
            vec3 viewVec = cameraPosition - vWorldPosW;
            float dist = length(viewVec);
            vec3 viewW = viewVec / max(0.001, dist);
            float fresnel = pow(1.0 - max(0.0, viewW.y), 3.0);
            vec3 skyRefl = mix(uSkyTopColor * 0.85, uHorizonColor * 0.94, fresnel);
            col = mix(col, skyRefl, fresnel * 0.32);
            vec3 rippleN = normalize(vec3(
              cos(vWaterUv.x * 1.2 + uTime * 1.6) * 0.14,
              1.0,
              sin(vWaterUv.y * 1.05 - uTime * 1.35) * 0.14
            ));
            vec3 halfV = normalize(normalize(uSunDir) + viewW);
            float ndh = max(0.0, dot(rippleN, halfV));
            col += uSunColor * pow(ndh, ${isMed ? '72.0' : '48.0'}) * ${isMed ? '0.9' : '0.68'};
            float fogFactor = 1.0 - exp(-uFogDensity * uFogDensity * dist * dist);
            col = mix(col, uFogColor, clamp(fogFactor, 0.0, 1.0));
            gl_FragColor = vec4(col, uOpacity);
          }
        `,
      }),
    );
  }
  const waterMesh = new THREE.Mesh(wGeo, wMat);
  waterMesh.receiveShadow = qb.waterMode === 'high' && allowShadows;
  waterMesh.renderOrder = 2;
  root.add(waterMesh);

  // --- 3. Detailed Pier Planks & Support Pilings ---
  const pierMat = track(new THREE.MeshStandardMaterial({ map: woodTex, roughness: 0.84, metalness: 0.02, envMapIntensity: 0.0 }));
  const logMat = track(new THREE.MeshStandardMaterial({ map: logTex, roughness: 0.9, metalness: 0.02, envMapIntensity: 0.0 }));
  const plankGeo = track(new THREE.BoxGeometry(1.02, 0.16, 1.02));
  const pilingGeo = track(new THREE.CylinderGeometry(0.11, 0.13, 4.6, 6));

  if (world.pierTiles.length > 0) {
    const pierInst = new THREE.InstancedMesh(plankGeo, pierMat, world.pierTiles.length);
    pierInst.castShadow = !isSoftwareGl;
    pierInst.receiveShadow = true;
    const pilingPositions: { x: number; z: number }[] = [];
    for (let i = 0; i < world.pierTiles.length; i++) {
      const pt = world.pierTiles[i];
      dummy.position.set(pt.x + 0.5, 0.5, pt.y + 0.5);
      dummy.rotation.set(0, 0, 0);
      dummy.scale.set(1, 1, 1);
      dummy.updateMatrix();
      pierInst.setMatrixAt(i, dummy.matrix);
      if ((pt.x + pt.y) % 2 === 0) pilingPositions.push({ x: pt.x + 0.5, z: pt.y + 0.5 });
    }
    pierInst.instanceMatrix.needsUpdate = true;
    pierInst.computeBoundingSphere();
    root.add(pierInst);

    if (pilingPositions.length > 0) {
      const pilings = new THREE.InstancedMesh(pilingGeo, logMat, pilingPositions.length);
      for (let i = 0; i < pilingPositions.length; i++) {
        // Piling height is 4.6m; center at -1.96m puts top at +0.34m, strictly under plank bottom (+0.42m)!
        dummy.position.set(pilingPositions[i].x, -1.96, pilingPositions[i].z);
        dummy.rotation.set(0, 0, 0);
        dummy.scale.set(1, 1, 1);
        dummy.updateMatrix();
        pilings.setMatrixAt(i, dummy.matrix);
      }
      pilings.instanceMatrix.needsUpdate = true;
      pilings.computeBoundingSphere();
      root.add(pilings);
    }

    // Pier mooring bollards strictly along outer water-facing edges (NEVER down the center walkway!)
    const pierSet = new Set(world.pierTiles.map((pt) => `${pt.x},${pt.y}`));
    const edgeBollards: { x: number; z: number }[] = [];
    for (const pt of world.pierTiles) {
      const hasL = pierSet.has(`${pt.x - 1},${pt.y}`);
      const hasR = pierSet.has(`${pt.x + 1},${pt.y}`);
      const hasU = pierSet.has(`${pt.x},${pt.y - 1}`);
      const hasD = pierSet.has(`${pt.x},${pt.y + 1}`);
      const txL = pt.x > 0 && isWaterTile(world.tiles[pt.y * world.cols + (pt.x - 1)] as GroundTile);
      const txR = pt.x < world.cols - 1 && isWaterTile(world.tiles[pt.y * world.cols + (pt.x + 1)] as GroundTile);
      const tyU = pt.y > 0 && isWaterTile(world.tiles[(pt.y - 1) * world.cols + pt.x] as GroundTile);
      const tyD = pt.y < world.rows - 1 && isWaterTile(world.tiles[(pt.y + 1) * world.cols + pt.x] as GroundTile);
      if ((pt.x + pt.y) % 2 !== 0) continue;
      if (!hasL && txL) edgeBollards.push({ x: pt.x + 0.08, z: pt.y + 0.5 });
      else if (!hasR && txR) edgeBollards.push({ x: pt.x + 0.92, z: pt.y + 0.5 });
      else if (!hasU && tyU) edgeBollards.push({ x: pt.x + 0.5, z: pt.y + 0.08 });
      else if (!hasD && tyD) edgeBollards.push({ x: pt.x + 0.5, z: pt.y + 0.92 });
    }
    const chosenBollards = edgeBollards.slice(0, 12);
    if (chosenBollards.length > 0) {
      const bollardGeo = track(new THREE.CylinderGeometry(0.11, 0.13, 0.56, 6));
      const bMesh = new THREE.InstancedMesh(bollardGeo, logMat, chosenBollards.length);
      for (let i = 0; i < chosenBollards.length; i++) {
        dummy.position.set(chosenBollards[i].x, 0.8, chosenBollards[i].z);
        dummy.rotation.set(0, 0, 0);
        dummy.scale.set(1, 1, 1);
        dummy.updateMatrix();
        bMesh.setMatrixAt(i, dummy.matrix);
      }
      bMesh.instanceMatrix.needsUpdate = true;
      bMesh.computeBoundingSphere();
      root.add(bMesh);
    }
  }

  // Shared materials
  const ironMat = track(new THREE.MeshStandardMaterial({ color: 0x353b42, roughness: 0.34, metalness: 0.85 }));
  const brassMat = track(new THREE.MeshStandardMaterial({ color: 0xd9a84e, roughness: 0.28, metalness: 0.88 }));
  const stoneMat = track(
    new THREE.MeshStandardMaterial({
      color: colStone,
      map: stoneTex,
      bumpMap: qb.terrainBump ? stoneTex : null,
      bumpScale: 0.12,
      roughness: 0.9,
      envMapIntensity: 0.0,
      flatShading: true,
    }),
  );
  const clothRedMat = track(new THREE.MeshStandardMaterial({ color: 0xb84637, roughness: 0.84, envMapIntensity: 0.0 }));
  const clothCreamMat = track(new THREE.MeshStandardMaterial({ color: 0xf2e7ce, roughness: 0.86, envMapIntensity: 0.0 }));
  const roofMat = track(new THREE.MeshStandardMaterial({ map: roofShingle, bumpMap: qb.terrainBump ? roofShingle : null, bumpScale: 0.1, roughness: 0.8, envMapIntensity: 0.0, side: THREE.DoubleSide }));
  const roofGreenMat = track(new THREE.MeshStandardMaterial({ map: greenShingle, bumpMap: qb.terrainBump ? greenShingle : null, bumpScale: 0.1, roughness: 0.78, envMapIntensity: 0.0, side: THREE.DoubleSide }));
  const glowWindowMat = track(
    new THREE.MeshStandardMaterial({
      color: 0xffe29c,
      emissive: 0xffa438,
      emissiveIntensity: 1.5,
      roughness: 0.2,
    }),
  );

  const attachWindSway = (mat: THREE.MeshStandardMaterial, freq: number, amp: number, yBias = 0.0) => {
    mat.onBeforeCompile = (shader) => {
      shader.uniforms.uTime = waterUniforms.uTime;
      shader.vertexShader = shader.vertexShader
        .replace('#include <common>', '#include <common>\nuniform float uTime;')
        .replace(
          '#include <begin_vertex>',
          `#include <begin_vertex>
          #ifdef USE_INSTANCING
            float wPhase = instanceMatrix[3].x * 0.31 + instanceMatrix[3].z * 0.27;
          #else
            float wPhase = 0.0;
          #endif
          float wFactor = max(0.0, transformed.y + ${yBias.toFixed(2)});
          transformed.x += sin(uTime * ${freq.toFixed(2)} + wPhase) * ${amp.toFixed(3)} * wFactor;
          transformed.z += cos(uTime * ${(freq * 0.82).toFixed(2)} + wPhase * 1.13) * ${(amp * 0.72).toFixed(3)} * wFactor;`,
        );
    };
  };

  const lanternLights: THREE.PointLight[] = [];
  const lanternGlows: THREE.Sprite[] = [];
  const makeLanternPost = (x: number, z: number, yBase: number) => {
    const g = new THREE.Group();
    g.position.set(x, yBase, z);
    const pole = new THREE.Mesh(track(new THREE.CylinderGeometry(0.06, 0.085, 2.0, 6)), logMat);
    pole.position.y = 1.0;
    pole.castShadow = !isSoftwareGl;
    g.add(pole);
    const arm = new THREE.Mesh(track(new THREE.BoxGeometry(0.46, 0.08, 0.08)), ironMat);
    arm.position.set(0.2, 1.92, 0);
    g.add(arm);
    const cap = new THREE.Mesh(track(new THREE.ConeGeometry(0.17, 0.14, 4)), ironMat);
    cap.position.set(0.36, 1.78, 0);
    g.add(cap);
    const bulb = new THREE.Mesh(track(new THREE.BoxGeometry(0.17, 0.22, 0.17)), glowWindowMat);
    bulb.position.set(0.36, 1.62, 0);
    g.add(bulb);
    const glow = new THREE.Sprite(
      track(
        new THREE.SpriteMaterial({
          map: lanternGlowTex,
          transparent: true,
          opacity: 0.45,
          blending: THREE.AdditiveBlending,
          depthWrite: false,
        }),
      ),
    );
    glow.position.set(0.36, 1.62, 0);
    glow.scale.set(2.4, 2.4, 1);
    g.add(glow);
    lanternGlows.push(glow);
    root.add(g);
    if (allowShadows && lanternLights.length < qb.lanternLights) {
      const l = new THREE.PointLight(0xffb454, 7.0, 14, 2);
      l.position.set(x + 0.36, yBase + 1.6, z);
      root.add(l);
      lanternLights.push(l);
    }
  };

  // Helper to add a framed glowing window with mullions
  const makeWindow = (parent: THREE.Group, wx: number, wy: number, wz: number, rotY = 0) => {
    const wg = new THREE.Group();
    wg.position.set(wx, wy, wz);
    wg.rotation.y = rotY;
    const frame = new THREE.Mesh(track(new THREE.BoxGeometry(1.06, 0.88, 0.14)), logMat);
    const pane = new THREE.Mesh(track(new THREE.BoxGeometry(0.86, 0.68, 0.16)), glowWindowMat);
    const barV = new THREE.Mesh(track(new THREE.BoxGeometry(0.06, 0.72, 0.18)), logMat);
    const barH = new THREE.Mesh(track(new THREE.BoxGeometry(0.9, 0.06, 0.18)), logMat);
    wg.add(frame, pane, barV, barH);
    parent.add(wg);
  };

  // Helper to add soft ambient ground contact shadow disc beneath buildings & props
  const contactShadowTex = track(makeContactShadowTexture());
  const addContactShadow = (parent: THREE.Group, rx: number, rz: number, opacity = 0.42) => {
    const sm = new THREE.Mesh(
      track(new THREE.PlaneGeometry(rx, rz)),
      track(
        new THREE.MeshBasicMaterial({
          map: contactShadowTex,
          transparent: true,
          opacity,
          depthWrite: false,
        }),
      ),
    );
    sm.rotation.x = -Math.PI / 2;
    sm.position.y = 0.03;
    parent.add(sm);
  };

  // --- 4. Upgraded Composite Buildings & Crisp 3D Floating Labels ---
  // Market Stall
  {
    const x = world.marketZone.x * WORLD_UNIT;
    const z = world.marketZone.y * WORLD_UNIT;
    const y = getWalkSurfaceY(world, world.marketZone.x, world.marketZone.y);
    const g = new THREE.Group();
    g.position.set(x, y, z);

    const floor = new THREE.Mesh(track(new THREE.BoxGeometry(3.8, 0.18, 2.5)), logMat);
    floor.position.y = 0.09;
    floor.receiveShadow = true;
    g.add(floor);
    for (const [px, pz] of [[-1.65, -1.05], [1.65, -1.05], [-1.65, 1.05], [1.65, 1.05]]) {
      const p = new THREE.Mesh(track(new THREE.BoxGeometry(0.18, 2.3, 0.18)), logMat);
      p.position.set(px, 1.15, pz);
      p.castShadow = !isSoftwareGl;
      g.add(p);
    }
    const counter = new THREE.Mesh(track(new THREE.BoxGeometry(3.3, 0.9, 0.82)), pierMat);
    counter.position.set(0, 0.54, 0.52);
    counter.castShadow = !isSoftwareGl;
    g.add(counter);

    // Striped canopy awning
    for (let s = -2; s <= 2; s++) {
      const seg = new THREE.Mesh(
        track(new THREE.BoxGeometry(0.82, 0.14, 2.9)),
        Math.abs(s) % 2 === 0 ? clothRedMat : clothCreamMat,
      );
      seg.position.set(s * 0.82, 2.42, 0.05);
      seg.rotation.x = 0.18;
      seg.castShadow = !isSoftwareGl;
      g.add(seg);
    }
    // Crates & fish display
    const crate1 = new THREE.Mesh(track(new THREE.BoxGeometry(0.82, 0.45, 0.62)), pierMat);
    crate1.position.set(-0.9, 1.2, 0.5);
    const crate2 = new THREE.Mesh(track(new THREE.BoxGeometry(0.76, 0.45, 0.62)), pierMat);
    crate2.position.set(0.85, 1.2, 0.5);
    const fish1 = new THREE.Mesh(
      track(new THREE.BoxGeometry(0.42, 0.12, 0.18)),
      track(new THREE.MeshStandardMaterial({ color: 0x6ea8d6, roughness: 0.3, metalness: 0.4 })),
    );
    fish1.position.set(-0.9, 1.46, 0.5);
    const fish2 = new THREE.Mesh(
      track(new THREE.BoxGeometry(0.42, 0.12, 0.18)),
      track(new THREE.MeshStandardMaterial({ color: 0xd99b43, roughness: 0.3, metalness: 0.4 })),
    );
    fish2.position.set(0.85, 1.46, 0.5);
    g.add(crate1, crate2, fish1, fish2);

    const lbl = createWorldLabelSprite('РЫНОК', '#e08b63');
    lbl.position.set(0, 3.65, 0);
    g.add(lbl);
    addContactShadow(g, 5.4, 4.2, 0.45);
    root.add(g);
    colliders.push({ x: world.marketZone.x, y: world.marketZone.y, r: 48 });
  }

  // Tackle Shop (GRAND Expanded Two-Bay Timber Store with Porch, Rod Racks, Barrels & Lantern!)
  {
    const x = world.tackleZone.x * WORLD_UNIT;
    const z = world.tackleZone.y * WORLD_UNIT;
    const y = getWalkSurfaceY(world, world.tackleZone.x, world.tackleZone.y);
    const g = new THREE.Group();
    g.position.set(x, y, z);

    addContactShadow(g, 8.8, 6.8, 0.5);

    const base = new THREE.Mesh(track(new THREE.BoxGeometry(6.8, 0.42, 4.8)), stoneMat);
    base.position.y = 0.21;
    base.receiveShadow = true;
    g.add(base);
    const walls = new THREE.Mesh(track(new THREE.BoxGeometry(6.2, 2.85, 4.1)), pierMat);
    walls.position.y = 1.82;
    walls.castShadow = !isSoftwareGl;
    walls.receiveShadow = true;
    g.add(walls);

    // Horizontal log ribs for handcrafted cabin texture
    for (const cy of [0.95, 1.75, 2.55, 3.15]) {
      const rib = new THREE.Mesh(track(new THREE.BoxGeometry(6.42, 0.14, 4.32)), logMat);
      rib.position.y = cy;
      g.add(rib);
    }

    // Overhanging gabled green-shingle roof + ridge beam
    const roof = new THREE.Mesh(track(createGabledRoofGeometry(6.6, 4.4, 2.15, 0.65)), roofGreenMat);
    roof.position.y = 3.25;
    roof.castShadow = !isSoftwareGl;
    g.add(roof);
    const shopRidge = new THREE.Mesh(track(new THREE.BoxGeometry(0.24, 0.24, 5.75)), logMat);
    shopRidge.position.y = 5.38;
    g.add(shopRidge);

    // Covered front porch with wooden steps, posts, railings & striped awning
    const porchDeck = new THREE.Mesh(track(new THREE.BoxGeometry(6.4, 0.24, 1.7)), logMat);
    porchDeck.position.set(0, 0.42, 2.85);
    porchDeck.receiveShadow = true;
    const porchSteps = new THREE.Mesh(track(new THREE.BoxGeometry(2.1, 0.22, 0.65)), logMat);
    porchSteps.position.set(0, 0.22, 3.92);
    g.add(porchDeck, porchSteps);
    for (const px of [-2.9, -1.15, 1.15, 2.9]) {
      const post = new THREE.Mesh(track(new THREE.BoxGeometry(0.18, 2.55, 0.18)), logMat);
      post.position.set(px, 1.72, 3.55);
      post.castShadow = !isSoftwareGl;
      g.add(post);
    }
    const railL = new THREE.Mesh(track(new THREE.BoxGeometry(1.75, 0.12, 0.12)), logMat);
    railL.position.set(-2.02, 1.25, 3.55);
    const railR = new THREE.Mesh(track(new THREE.BoxGeometry(1.75, 0.12, 0.12)), logMat);
    railR.position.set(2.02, 1.25, 3.55);
    g.add(railL, railR);

    for (let s = -4; s <= 4; s++) {
      const seg = new THREE.Mesh(
        track(new THREE.BoxGeometry(0.76, 0.14, 2.15)),
        Math.abs(s) % 2 === 0 ? clothCreamMat : roofGreenMat,
      );
      seg.position.set(s * 0.76, 2.95, 2.9);
      seg.rotation.x = 0.24;
      seg.castShadow = !isSoftwareGl;
      g.add(seg);
    }

    // Wide double entrance doors
    const doorFrame = new THREE.Mesh(track(new THREE.BoxGeometry(1.56, 2.02, 0.18)), logMat);
    doorFrame.position.set(0, 1.42, 2.08);
    const doorL = new THREE.Mesh(track(new THREE.BoxGeometry(0.64, 1.86, 0.2)), pierMat);
    doorL.position.set(-0.34, 1.38, 2.1);
    const doorR = new THREE.Mesh(track(new THREE.BoxGeometry(0.64, 1.86, 0.2)), pierMat);
    doorR.position.set(0.34, 1.38, 2.1);
    const knobL = new THREE.Mesh(track(new THREE.SphereGeometry(0.06, 6, 6)), brassMat);
    knobL.position.set(-0.1, 1.26, 2.22);
    const knobR = new THREE.Mesh(track(new THREE.SphereGeometry(0.06, 6, 6)), brassMat);
    knobR.position.set(0.1, 1.26, 2.22);
    g.add(doorFrame, doorL, doorR, knobL, knobR);

    // Rich glowing display windows all around
    makeWindow(g, -1.9, 1.72, 2.08);
    makeWindow(g, 1.9, 1.72, 2.08);
    makeWindow(g, -1.8, 1.72, -2.08);
    makeWindow(g, 1.8, 1.72, -2.08);
    makeWindow(g, 3.12, 1.72, 0, Math.PI / 2);
    makeWindow(g, -3.12, 1.72, 0, Math.PI / 2);

    // Double rod racks outside displaying rods & colorful lures
    const rodColors = [0xd4a448, 0x4ca66f, 0x4f88c2, 0xd45a4a, 0xe8d5b0];
    for (let i = 0; i < 5; i++) {
      const rod = new THREE.Mesh(
        track(new THREE.CylinderGeometry(0.02, 0.038, 2.5, 5)),
        track(new THREE.MeshStandardMaterial({ color: rodColors[i], roughness: 0.35 })),
      );
      rod.position.set(-2.55 + i * 0.22, 1.55, 2.45);
      rod.rotation.x = -0.18;
      g.add(rod);
    }

    // Wooden tackle crates & barrel on the porch
    const barrel = new THREE.Mesh(track(new THREE.CylinderGeometry(0.38, 0.34, 0.86, 8)), logMat);
    barrel.position.set(2.35, 0.96, 2.75);
    const crate1 = new THREE.Mesh(track(new THREE.BoxGeometry(0.75, 0.56, 0.65)), pierMat);
    crate1.position.set(1.55, 0.82, 2.85);
    const porchBulb = new THREE.Mesh(track(new THREE.BoxGeometry(0.24, 0.3, 0.24)), glowWindowMat);
    porchBulb.position.set(0, 2.48, 3.55);
    g.add(barrel, crate1, porchBulb);

    const chimney = new THREE.Mesh(track(new THREE.BoxGeometry(0.68, 2.0, 0.68)), stoneMat);
    chimney.position.set(1.9, 4.15, -0.95);
    g.add(chimney);

    const lbl = createWorldLabelSprite('МАГАЗИН СНАСТЕЙ', '#78bd86');
    lbl.position.set(0, 6.2, 0);
    lbl.scale.set(4.1, 1.0, 1);
    g.add(lbl);
    root.add(g);
    colliders.push({ x: world.tackleZone.x, y: world.tackleZone.y, r: 64 });
  }

  // Atlas Signpost
  {
    const x = world.atlasZone.x * WORLD_UNIT;
    const z = world.atlasZone.y * WORLD_UNIT;
    const y = getWalkSurfaceY(world, world.atlasZone.x, world.atlasZone.y);
    const g = new THREE.Group();
    g.position.set(x, y, z);

    const plinth = new THREE.Mesh(track(new THREE.CylinderGeometry(0.62, 0.78, 0.36, 6)), stoneMat);
    plinth.position.y = 0.18;
    g.add(plinth);
    const p1 = new THREE.Mesh(track(new THREE.BoxGeometry(0.16, 1.8, 0.16)), logMat);
    p1.position.set(-0.78, 1.05, 0);
    const p2 = new THREE.Mesh(track(new THREE.BoxGeometry(0.16, 1.8, 0.16)), logMat);
    p2.position.set(0.78, 1.05, 0);
    const board = new THREE.Mesh(track(new THREE.BoxGeometry(1.9, 1.25, 0.16)), clothCreamMat);
    board.position.set(0, 1.55, 0);
    board.castShadow = !isSoftwareGl;
    const mapBlue = new THREE.Mesh(
      track(new THREE.BoxGeometry(1.56, 0.9, 0.18)),
      track(new THREE.MeshStandardMaterial({ color: 0x3b7fa8, roughness: 0.65 })),
    );
    mapBlue.position.set(0, 1.55, 0);
    const mapLand = new THREE.Mesh(
      track(new THREE.BoxGeometry(0.65, 0.42, 0.2)),
      track(new THREE.MeshStandardMaterial({ color: 0x5c9c56, roughness: 0.8 })),
    );
    mapLand.position.set(-0.22, 1.62, 0);
    const roofCap = new THREE.Mesh(track(createGabledRoofGeometry(2.1, 0.55, 0.42, 0.18)), roofMat);
    roofCap.position.set(0, 2.22, 0);
    g.add(p1, p2, board, mapBlue, mapLand, roofCap);

    const lbl = createWorldLabelSprite('КАРТА МИРА', '#75b6f0');
    lbl.position.set(0, 3.35, 0);
    g.add(lbl);
    root.add(g);
    colliders.push({ x: world.atlasZone.x, y: world.atlasZone.y, r: 24 });
  }

  // Worm Patch
  {
    const x = world.wormZone.x * WORLD_UNIT;
    const z = world.wormZone.y * WORLD_UNIT;
    const y = getWalkSurfaceY(world, world.wormZone.x, world.wormZone.y);
    const g = new THREE.Group();
    g.position.set(x, y, z);
    const dirt = new THREE.Mesh(
      track(new THREE.CylinderGeometry(1.35, 1.55, 0.26, 9)),
      track(new THREE.MeshStandardMaterial({ color: 0x4b3322, roughness: 0.98 })),
    );
    dirt.position.y = 0.08;
    dirt.receiveShadow = true;
    g.add(dirt);
    const shovelHandle = new THREE.Mesh(track(new THREE.CylinderGeometry(0.045, 0.045, 1.2, 5)), pierMat);
    shovelHandle.position.set(0.35, 0.58, 0.1);
    shovelHandle.rotation.z = 0.25;
    const shovelBlade = new THREE.Mesh(track(new THREE.BoxGeometry(0.26, 0.3, 0.05)), ironMat);
    shovelBlade.position.set(0.5, 0.2, 0.1);
    shovelBlade.rotation.z = 0.25;
    g.add(shovelHandle, shovelBlade);

    const lbl = createWorldLabelSprite('ЧЕРВИ', '#d6a46f');
    lbl.position.set(0, 2.05, 0);
    g.add(lbl);
    root.add(g);
  }

  // --- Player Log Cabin / House (Detailed 3 Stages + Chimney Smoke!) ---
  const houseGroup = new THREE.Group();
  const hx3 = world.houseZone.x * WORLD_UNIT;
  const hz3 = world.houseZone.y * WORLD_UNIT;
  const hy3 = getWalkSurfaceY(world, world.houseZone.x, world.houseZone.y);
  houseGroup.position.set(hx3, hy3, hz3);

  const houseStage0 = new THREE.Group();
  const houseStage1 = new THREE.Group();
  const houseStage2 = new THREE.Group();

  // Stage 0: foundation stakes + timber log pile
  for (const [sx, sz] of [[-2.0, -1.6], [2.0, -1.6], [-2.0, 1.6], [2.0, 1.6]]) {
    const stake = new THREE.Mesh(track(new THREE.BoxGeometry(0.24, 0.72, 0.24)), logMat);
    stake.position.set(sx, 0.36, sz);
    houseStage0.add(stake);
  }
  const pile1 = new THREE.Mesh(track(new THREE.CylinderGeometry(0.28, 0.28, 2.1, 7)), pierMat);
  pile1.rotation.z = Math.PI / 2;
  pile1.position.set(-0.2, 0.26, -0.2);
  const pile2 = new THREE.Mesh(track(new THREE.CylinderGeometry(0.26, 0.26, 2.1, 7)), logMat);
  pile2.rotation.z = Math.PI / 2;
  pile2.position.set(0.1, 0.58, -0.1);
  houseStage0.add(pile1, pile2);

  // Stage 1: stone plinth + timber walls & corner beams
  const h1Base = new THREE.Mesh(track(new THREE.BoxGeometry(4.5, 0.38, 3.7)), stoneMat);
  h1Base.position.y = 0.19;
  houseStage1.add(h1Base);
  const h1Walls = new THREE.Mesh(track(new THREE.BoxGeometry(4.1, 1.45, 3.3)), pierMat);
  h1Walls.position.y = 1.05;
  h1Walls.castShadow = !isSoftwareGl;
  houseStage1.add(h1Walls);
  for (const [px, pz] of [[-2.0, -1.6], [2.0, -1.6], [-2.0, 1.6], [2.0, 1.6]]) {
    const post = new THREE.Mesh(track(new THREE.BoxGeometry(0.24, 2.75, 0.24)), logMat);
    post.position.set(px, 1.55, pz);
    houseStage1.add(post);
  }

  // Stage 2: Cozy Log Cabin with Gabled Roof, Porch, Mullion Windows & Chimney
  const h2Base = new THREE.Mesh(track(new THREE.BoxGeometry(4.9, 0.42, 4.1)), stoneMat);
  h2Base.position.y = 0.21;
  h2Base.receiveShadow = true;
  houseStage2.add(h2Base);
  const h2Walls = new THREE.Mesh(track(new THREE.BoxGeometry(4.4, 2.55, 3.6)), pierMat);
  h2Walls.position.y = 1.65;
  h2Walls.castShadow = !isSoftwareGl;
  h2Walls.receiveShadow = true;
  houseStage2.add(h2Walls);
  for (const ly of [0.85, 1.45, 2.05, 2.65]) {
    const logRib = new THREE.Mesh(track(new THREE.BoxGeometry(4.62, 0.15, 3.82)), logMat);
    logRib.position.y = ly;
    houseStage2.add(logRib);
  }
  // Dynamic upper floors (2..5) + movable roof group + panoramic Floor 5 balcony
  const houseExtraFloors: THREE.Group[] = [];
  const floorHeight = 2.45;
  const builtFloors = Math.max(1, Math.min(5, initialHouse.floors ?? 1));
  for (let f = 2; f <= 5; f++) {
    const fg = new THREE.Group();
    const baseY = 2.9 + (f - 2) * floorHeight;
    fg.position.y = baseY;
    const fWallColor = f === 2 ? 0xa37850 : f === 3 ? 0x7a6552 : f === 4 ? 0x996d46 : 0x4e5c70;
    const fwMat = track(new THREE.MeshStandardMaterial({ color: fWallColor, roughness: 0.85, envMapIntensity: 0.0 }));
    const fWalls = new THREE.Mesh(track(new THREE.BoxGeometry(4.4, floorHeight, 3.6)), f === 5 ? fwMat : pierMat);
    fWalls.position.y = floorHeight * 0.5;
    fWalls.castShadow = allowShadows;
    fg.add(fWalls);
    const trim = new THREE.Mesh(track(new THREE.BoxGeometry(4.68, 0.18, 3.88)), logMat);
    trim.position.y = 0.06;
    fg.add(trim);
    if (f === 5) {
      // Wide panoramic glass band around the penthouse observatory
      const glassBand = new THREE.Mesh(
        track(new THREE.BoxGeometry(4.48, 1.35, 3.68)),
        track(new THREE.MeshStandardMaterial({ color: 0x9fd8ff, emissive: 0x4a82b5, emissiveIntensity: 0.45, roughness: 0.12, metalness: 0.4 })),
      );
      glassBand.position.y = floorHeight * 0.58;
      fg.add(glassBand);
    } else {
      makeWindow(fg, -1.05, floorHeight * 0.52, 1.82);
      makeWindow(fg, 1.05, floorHeight * 0.52, 1.82);
      makeWindow(fg, 0, floorHeight * 0.52, -1.82);
      makeWindow(fg, 2.22, floorHeight * 0.52, 0, Math.PI / 2);
    }
    fg.visible = initialHouse.stage === 2 && builtFloors >= f;
    houseStage2.add(fg);
    houseExtraFloors.push(fg);
  }

  const houseBalcony = new THREE.Group();
  const balFloor = new THREE.Mesh(track(new THREE.BoxGeometry(5.6, 0.16, 4.8)), logMat);
  houseBalcony.add(balFloor);
  for (const [bx, bz, bw, bd] of [
    [0, 2.35, 5.6, 0.12],
    [0, -2.35, 5.6, 0.12],
    [-2.75, 0, 0.12, 4.8],
    [2.75, 0, 0.12, 4.8],
  ]) {
    const rail = new THREE.Mesh(track(new THREE.BoxGeometry(bw, 0.72, bd)), brassMat);
    rail.position.set(bx, 0.42, bz);
    houseBalcony.add(rail);
  }
  houseBalcony.position.y = 2.9 + 3 * floorHeight;
  houseBalcony.visible = initialHouse.stage === 2 && builtFloors >= 5;
  houseStage2.add(houseBalcony);

  const houseRoofGroup = new THREE.Group();
  const h2Roof = new THREE.Mesh(track(createGabledRoofGeometry(4.6, 3.8, 1.85, 0.58)), roofMat);
  h2Roof.castShadow = !isSoftwareGl;
  houseRoofGroup.add(h2Roof);

  const ridgeBeam = new THREE.Mesh(track(new THREE.BoxGeometry(0.22, 0.22, 4.98)), logMat);
  ridgeBeam.position.y = 1.82;
  houseRoofGroup.add(ridgeBeam);

  const h2Chimney = new THREE.Mesh(track(new THREE.BoxGeometry(0.62, 1.75, 0.62)), stoneMat);
  h2Chimney.position.set(-1.35, 1.0, -0.75);
  houseRoofGroup.add(h2Chimney);

  houseRoofGroup.position.y = 2.9 + (builtFloors - 1) * floorHeight;
  houseStage2.add(houseRoofGroup);

  const h2DoorFrame = new THREE.Mesh(track(new THREE.BoxGeometry(1.12, 1.8, 0.16)), logMat);
  h2DoorFrame.position.set(-0.68, 1.25, 1.82);
  const houseDoorPivot = new THREE.Group();
  houseDoorPivot.position.set(-1.14, 1.19, 1.83);
  const h2Door = new THREE.Mesh(track(new THREE.BoxGeometry(0.92, 1.64, 0.16)), logMat);
  h2Door.position.set(0.46, 0, 0);
  const h2Knob = new THREE.Mesh(track(new THREE.SphereGeometry(0.06, 6, 6)), brassMat);
  h2Knob.position.set(0.78, -0.07, 0.12);
  houseDoorPivot.add(h2Door, h2Knob);
  // Dark doorway backdrop visible when door swings open
  const h2DoorBacking = new THREE.Mesh(
    track(new THREE.BoxGeometry(0.94, 1.66, 0.08)),
    track(new THREE.MeshBasicMaterial({ color: 0x160e08 })),
  );
  h2DoorBacking.position.set(-0.68, 1.19, 1.79);
  houseStage2.add(h2DoorFrame, h2DoorBacking, houseDoorPivot);

  makeWindow(houseStage2, 1.05, 1.65, 1.82);
  makeWindow(houseStage2, -1.05, 1.65, -1.82);
  makeWindow(houseStage2, 2.22, 1.65, 0, Math.PI / 2);

  const h2Porch = new THREE.Mesh(track(new THREE.BoxGeometry(2.6, 0.2, 1.25)), logMat);
  h2Porch.position.set(-0.4, 0.42, 2.42);
  const h2Step = new THREE.Mesh(track(new THREE.BoxGeometry(1.4, 0.2, 0.55)), logMat);
  h2Step.position.set(-0.68, 0.22, 3.2);
  const pLeft = new THREE.Mesh(track(new THREE.BoxGeometry(0.16, 2.2, 0.16)), logMat);
  pLeft.position.set(-1.55, 1.5, 2.9);
  const pRight = new THREE.Mesh(track(new THREE.BoxGeometry(0.16, 2.2, 0.16)), logMat);
  pRight.position.set(0.75, 1.5, 2.9);
  const pAwning = new THREE.Mesh(track(new THREE.BoxGeometry(2.75, 0.14, 1.4)), roofMat);
  pAwning.position.set(-0.4, 2.6, 2.45);
  pAwning.rotation.x = 0.22;
  houseStage2.add(h2Porch, h2Step, pLeft, pRight, pAwning);

  const houseLabelText = initialHouse.stage === 0 ? 'СТРОЙКА ДОМА' : initialHouse.stage === 1 ? 'ДОСТРОИТЬ ДОМ' : builtFloors > 1 ? `МОЙ ДОМ (${builtFloors} эт.)` : 'МОЙ ДОМ';
  const houseLabel = createWorldLabelSprite(houseLabelText, '#f5d27a');
  houseLabel.position.set(0, 5.55 + (builtFloors - 1) * floorHeight, 0);

  houseStage0.visible = initialHouse.stage === 0;
  houseStage1.visible = initialHouse.stage === 1;
  houseStage2.visible = initialHouse.stage === 2;
  addContactShadow(houseGroup, 6.2, 5.2, 0.45);
  houseGroup.add(houseStage0, houseStage1, houseStage2, houseLabel);
  root.add(houseGroup);
  const houseCollider: SolidCollider = {
    x: world.houseZone.x,
    y: world.houseZone.y,
    r: initialHouse.stage === 0 ? 24 : 52,
  };
  colliders.push(houseCollider);

  // Chimney smoke puffs
  const smokePuffs: THREE.Mesh[] = [];
  const smokeMat = track(new THREE.MeshBasicMaterial({ color: 0xe6e6ea, transparent: true, opacity: 0.42, depthWrite: false }));
  const smokeGeo = track(new THREE.DodecahedronGeometry(0.32, 0));
  for (let i = 0; i < 4; i++) {
    const puff = new THREE.Mesh(smokeGeo, smokeMat);
    puff.visible = initialHouse.stage === 2;
    root.add(puff);
    smokePuffs.push(puff);
  }
  const chimneyPos = new THREE.Vector3(hx3 - 1.35, hy3 + 4.9, hz3 - 0.75);

  // Special props
  let campfireLight: THREE.PointLight | null = null;
  const campfireFlames: THREE.Mesh[] = [];
  for (const sp of world.specialProps) {
    const x = sp.x * WORLD_UNIT;
    const z = sp.y * WORLD_UNIT;
    const y = getWalkSurfaceY(world, sp.x, sp.y);
    if (sp.kind === 'campfire') {
      const g = new THREE.Group();
      g.position.set(x, y, z);
      for (let i = 0; i < 6; i++) {
        const a = (i / 6) * Math.PI * 2;
        const st = new THREE.Mesh(track(new THREE.DodecahedronGeometry(0.18, 0)), stoneMat);
        st.position.set(Math.cos(a) * 0.55, 0.1, Math.sin(a) * 0.55);
        g.add(st);
      }
      const fl1 = new THREE.Mesh(
        track(new THREE.ConeGeometry(0.28, 0.78, 5)),
        track(new THREE.MeshStandardMaterial({ color: 0xff9a2e, emissive: 0xff6200, emissiveIntensity: 2.2, roughness: 0.4 })),
      );
      fl1.position.y = 0.44;
      const fl2 = new THREE.Mesh(
        track(new THREE.ConeGeometry(0.16, 0.52, 5)),
        track(new THREE.MeshStandardMaterial({ color: 0xffe46b, emissive: 0xffbb24, emissiveIntensity: 2.5, roughness: 0.3 })),
      );
      fl2.position.y = 0.34;
      g.add(fl1, fl2);
      campfireFlames.push(fl1, fl2);
      root.add(g);
      colliders.push({ x: sp.x, y: sp.y, r: 16 });
      if (allowShadows && qb.lanternLights > 0) {
        campfireLight = new THREE.PointLight(0xff8a30, 8, 16, 2);
        campfireLight.position.set(x, y + 1.0, z);
        root.add(campfireLight);
      }
    } else if (sp.kind === 'lantern' || sp.kind === 'stone_lantern') {
      makeLanternPost(x, z, y);
    } else if (sp.kind === 'torii') {
      const g = new THREE.Group();
      g.position.set(x, y, z);
      const tMatRed = track(new THREE.MeshStandardMaterial({ color: 0xc22b26, roughness: 0.58 }));
      for (const px of [-1.25, 1.25]) {
        const col = new THREE.Mesh(track(new THREE.CylinderGeometry(0.18, 0.22, 3.6, 8)), tMatRed);
        col.position.set(px, 1.8, 0);
        g.add(col);
      }
      const topBar = new THREE.Mesh(track(new THREE.BoxGeometry(4.0, 0.28, 0.4)), tMatRed);
      topBar.position.set(0, 3.65, 0);
      const subBar = new THREE.Mesh(track(new THREE.BoxGeometry(3.2, 0.18, 0.24)), tMatRed);
      subBar.position.set(0, 2.85, 0);
      g.add(topBar, subBar);
      root.add(g);
      colliders.push({ x: sp.x - 1.25 * TILE, y: sp.y, r: 10 });
      colliders.push({ x: sp.x + 1.25 * TILE, y: sp.y, r: 10 });
    } else if (sp.kind === 'lighthouse') {
      const g = new THREE.Group();
      g.position.set(x, y, z);
      const tower = new THREE.Mesh(track(new THREE.CylinderGeometry(0.85, 1.4, 6.4, 10)), clothCreamMat);
      tower.position.y = 3.2;
      tower.castShadow = !isSoftwareGl;
      const band = new THREE.Mesh(track(new THREE.CylinderGeometry(1.05, 1.2, 1.2, 10)), clothRedMat);
      band.position.y = 3.2;
      const lightBox = new THREE.Mesh(track(new THREE.CylinderGeometry(0.78, 0.78, 0.85, 8)), glowWindowMat);
      lightBox.position.y = 6.7;
      const dome = new THREE.Mesh(track(new THREE.ConeGeometry(1.0, 1.0, 8)), roofMat);
      dome.position.y = 7.6;
      g.add(tower, band, lightBox, dome);
      root.add(g);
      colliders.push({ x: sp.x, y: sp.y, r: 28 });
    }
  }

  // Note: pier end already has a grounded lantern prop; skip floating water-side dock lantern.

  // --- 5. High-Craft Instanced Biome Trees (3-Tier Spruce / Multi-Cluster Canopies!) ---
  const rawTrees: WorldProp[] = [];
  const rawRocks: WorldProp[] = [];
  const rawReeds: WorldProp[] = [];
  const rawLilies: WorldProp[] = [];
  for (const pr of world.props) {
    if (pr.kind === 'tree') rawTrees.push(pr);
    else if (pr.kind === 'rock' || pr.kind === 'water_rock') rawRocks.push(pr);
    else if (pr.kind === 'reed') rawReeds.push(pr);
    else if (pr.kind === 'lily' || pr.kind === 'lily_flower') rawLilies.push(pr);
  }

  const sampleEvenly = <T,>(arr: T[], maxCount: number): T[] => {
    if (arr.length <= maxCount) return arr;
    const out: T[] = [];
    const stride = arr.length / maxCount;
    for (let i = 0; i < maxCount; i++) out.push(arr[Math.floor(i * stride)]);
    return out;
  };

  const trees = sampleEvenly(rawTrees, qb.trees);
  const rocks = sampleEvenly(rawRocks, qb.rocks);
  const reeds = sampleEvenly(rawReeds, qb.reeds);
  const lilies = sampleEvenly(rawLilies, qb.lilies);

  const treeRecords: TreeInstanceRecord[] = [];
  let treeTrunkMesh: THREE.InstancedMesh | null = null;
  let treeCanopyMesh: THREE.InstancedMesh | null = null;
  let treeStumpMesh: THREE.InstancedMesh | null = null;

  if (trees.length > 0) {
    const style = country.treeStyle;
    const trunkGeo = track(
      style === 'bamboo'
        ? new THREE.CylinderGeometry(0.11, 0.14, 3.8, 6)
        : style === 'cactus'
          ? new THREE.CylinderGeometry(0.28, 0.34, 2.8, 7)
          : style === 'baobab'
            ? new THREE.CylinderGeometry(0.58, 0.9, 3.1, 7)
            : new THREE.CylinderGeometry(0.22, 0.36, 2.4, 6),
    );
    const canopyGeo = track(buildTreeCanopyGeometry(style));
    const stumpGeo = track(new THREE.CylinderGeometry(0.24, 0.36, 0.5, 6));

    const trunkColor = style === 'birch' ? 0xe8e2d5 : style === 'cactus' ? 0x3b6e3c : pal.treeTrunk;
    const trunkMat = track(
      new THREE.MeshStandardMaterial({
        color: trunkColor,
        map: barkTex,
        bumpMap: qb.terrainBump ? barkTex : null,
        bumpScale: 0.08,
        roughness: 0.92,
        envMapIntensity: 0.0,
        flatShading: true,
      }),
    );
    const canopyMat = track(new THREE.MeshStandardMaterial({ color: 0xffffff, roughness: 0.84, envMapIntensity: 0.0, flatShading: true }));
    if (style !== 'cactus' && qb.waterMode !== 'lite') attachWindSway(canopyMat, 1.05, 0.036, 1.0);
    const stumpMat = track(new THREE.MeshStandardMaterial({ color: pal.treeTrunk, map: barkTex, roughness: 0.94, envMapIntensity: 0.0, flatShading: true }));

    treeTrunkMesh = new THREE.InstancedMesh(trunkGeo, trunkMat, trees.length);
    treeCanopyMesh = new THREE.InstancedMesh(canopyGeo, canopyMat, trees.length);
    treeStumpMesh = new THREE.InstancedMesh(stumpGeo, stumpMat, trees.length);
    treeTrunkMesh.castShadow = allowShadows;
    treeCanopyMesh.castShadow = allowShadows;
    treeCanopyMesh.receiveShadow = allowShadows;

    const leafA = new THREE.Color(pal.treeLeaf);
    const leafB = new THREE.Color(pal.treeLeafAlt);
    const tmpTint = new THREE.Color();

    for (let i = 0; i < trees.length; i++) {
      const pr = trees[i];
      const x = pr.x * WORLD_UNIT;
      const z = pr.y * WORLD_UNIT;
      const y = getWalkSurfaceY(world, pr.x, pr.y);
      const isBig = ((i * 17 + water.seed * 7) % 9) < 2;
      const scale = isBig
        ? 1.48 + ((i * 13 + water.seed) % 10) * 0.03
        : 0.86 + ((i * 29 + water.seed) % 34) * 0.011;
      const maxHp = isBig ? 120 : 50;
      const rotY = ((i * 47 + water.seed) % 628) * 0.01;
      const chopped = Boolean(pr.stump);

      treeRecords.push({
        prop: pr,
        trunkIndex: i,
        canopyIndex: i,
        stumpIndex: i,
        baseScale: scale,
        x,
        y,
        z,
        rotY,
        chopped,
        isBig,
        maxHp,
        hp: maxHp,
      });

      if (chopped) {
        dummy.position.set(x, -100, z);
        dummy.scale.set(0.001, 0.001, 0.001);
        dummy.updateMatrix();
        treeTrunkMesh.setMatrixAt(i, dummy.matrix);
        treeCanopyMesh.setMatrixAt(i, dummy.matrix);

        dummy.position.set(x, y + 0.22, z);
        dummy.rotation.set(0, rotY, 0);
        dummy.scale.setScalar(scale);
        dummy.updateMatrix();
        treeStumpMesh.setMatrixAt(i, dummy.matrix);
      } else {
        const tHalfH = style === 'bamboo' ? 1.9 : style === 'cactus' ? 1.4 : style === 'baobab' ? 1.55 : 1.15;
        dummy.position.set(x, y + tHalfH * scale - 0.12, z);
        dummy.rotation.set(0, rotY, 0);
        dummy.scale.setScalar(scale);
        dummy.updateMatrix();
        treeTrunkMesh.setMatrixAt(i, dummy.matrix);

        const cY =
          style === 'pine'
            ? 3.15
            : style === 'cypress'
              ? 2.8
              : style === 'palm'
                ? 2.45
                : style === 'bamboo'
                  ? 3.5
                  : style === 'cactus'
                    ? 1.75
                    : 2.95;
        dummy.position.set(x, y + cY * scale, z);
        dummy.rotation.set(0, rotY, 0);
        dummy.scale.setScalar(scale);
        dummy.updateMatrix();
        treeCanopyMesh.setMatrixAt(i, dummy.matrix);

        dummy.position.set(x, -100, z);
        dummy.scale.set(0.001, 0.001, 0.001);
        dummy.updateMatrix();
        treeStumpMesh.setMatrixAt(i, dummy.matrix);
      }

      tmpTint.copy(leafA).lerp(leafB, ((i * 17) % 100) / 100);
      if (style === 'cactus') tmpTint.setHex(0x478042);
      else if (isSnowySeason && i % 3 !== 0) tmpTint.lerp(colSnowGround, 0.48);
      if (isBig) tmpTint.multiplyScalar(0.84);
      treeCanopyMesh.setColorAt(i, tmpTint);
    }

    treeTrunkMesh.instanceMatrix.needsUpdate = true;
    treeCanopyMesh.instanceMatrix.needsUpdate = true;
    if (treeCanopyMesh.instanceColor) treeCanopyMesh.instanceColor.needsUpdate = true;
    treeStumpMesh.instanceMatrix.needsUpdate = true;
    treeTrunkMesh.computeBoundingSphere();
    treeCanopyMesh.computeBoundingSphere();
    treeStumpMesh.computeBoundingSphere();
    root.add(treeTrunkMesh, treeCanopyMesh, treeStumpMesh);
  }

  if (rocks.length > 0) {
    const rGeo = track(new THREE.DodecahedronGeometry(0.68, 0));
    const rMat = track(new THREE.MeshStandardMaterial({ color: 0xffffff, roughness: 0.92, envMapIntensity: 0.0, flatShading: true }));
    const rMesh = new THREE.InstancedMesh(rGeo, rMat, rocks.length);
    rMesh.castShadow = allowShadows;
    rMesh.receiveShadow = allowShadows;
    for (let i = 0; i < rocks.length; i++) {
      const pr = rocks[i];
      const x = pr.x * WORLD_UNIT;
      const z = pr.y * WORLD_UNIT;
      const isWater = pr.kind === 'water_rock';
      const y = isWater ? 0.08 : getWalkSurfaceY(world, pr.x, pr.y);
      const s = 0.72 + ((i * 23 + water.seed) % 35) * 0.02;
      dummy.position.set(x, y + 0.16 * s, z);
      dummy.rotation.set(i * 0.4, i * 1.1, i * 0.25);
      dummy.scale.set(s * 1.18, s * 0.68, s * 0.95);
      dummy.updateMatrix();
      rMesh.setMatrixAt(i, dummy.matrix);
      rMesh.setColorAt(i, i % 2 === 0 ? colStone : colStoneDark);
      if (!isWater) colliders.push({ x: pr.x, y: pr.y, r: Math.max(11, 13 * s) });
    }
    rMesh.instanceMatrix.needsUpdate = true;
    if (rMesh.instanceColor) rMesh.instanceColor.needsUpdate = true;
    rMesh.computeBoundingSphere();
    root.add(rMesh);
  }

  if (reeds.length > 0) {
    const reedGeo = track(new THREE.CylinderGeometry(0.03, 0.06, 2.0, 4));
    const reedMat = track(new THREE.MeshStandardMaterial({ color: 0x5c7d3c, roughness: 0.86 }));
    attachWindSway(reedMat, 1.75, 0.095, 0.95);
    const reedMesh = new THREE.InstancedMesh(reedGeo, reedMat, reeds.length);
    const catGeo = track(new THREE.CylinderGeometry(0.065, 0.065, 0.28, 5));
    const catMat = track(new THREE.MeshStandardMaterial({ color: 0x4d311d, roughness: 0.92 }));
    attachWindSway(catMat, 1.75, 0.095, 1.35);
    const catCount = Math.floor(reeds.length / 2);
    const catMesh = catCount > 0 ? new THREE.InstancedMesh(catGeo, catMat, catCount) : null;
    let ci = 0;
    for (let i = 0; i < reeds.length; i++) {
      const pr = reeds[i];
      const sc = 0.8 + (i % 4) * 0.15;
      const rx = ((i % 5) - 2) * 0.08;
      const rz = ((i % 7) - 3) * 0.06;
      dummy.position.set(pr.x * WORLD_UNIT, 0.14, pr.y * WORLD_UNIT);
      dummy.rotation.set(rx, i * 1.3, rz);
      dummy.scale.set(1, sc, 1);
      dummy.updateMatrix();
      reedMesh.setMatrixAt(i, dummy.matrix);
      if (catMesh && i % 2 === 0 && ci < catCount) {
        dummy.position.set(pr.x * WORLD_UNIT, 0.14 + 0.88 * sc, pr.y * WORLD_UNIT);
        dummy.rotation.set(rx, i * 1.3, rz);
        dummy.scale.set(1, 1, 1);
        dummy.updateMatrix();
        catMesh.setMatrixAt(ci++, dummy.matrix);
      }
    }
    reedMesh.instanceMatrix.needsUpdate = true;
    reedMesh.computeBoundingSphere();
    root.add(reedMesh);
    if (catMesh) {
      catMesh.instanceMatrix.needsUpdate = true;
      catMesh.computeBoundingSphere();
      root.add(catMesh);
    }
  }

  if (lilies.length > 0) {
    const lGeo = track(new THREE.CylinderGeometry(0.42, 0.42, 0.04, 8));
    const lMat = track(new THREE.MeshStandardMaterial({ color: 0x3b7d45, roughness: 0.72 }));
    const lMesh = new THREE.InstancedMesh(lGeo, lMat, lilies.length);
    const lotusGeo = track(new THREE.ConeGeometry(0.14, 0.2, 6));
    const lotusMat = track(new THREE.MeshStandardMaterial({ color: 0xffd1e0, roughness: 0.55 }));
    const lotusCount = Math.floor(lilies.length / 2);
    const lotusMesh = lotusCount > 0 ? new THREE.InstancedMesh(lotusGeo, lotusMat, lotusCount) : null;
    let lIdx = 0;
    for (let i = 0; i < lilies.length; i++) {
      const pr = lilies[i];
      dummy.position.set(pr.x * WORLD_UNIT, 0.06, pr.y * WORLD_UNIT);
      dummy.rotation.set(0, i * 0.9, 0);
      dummy.scale.setScalar(0.75 + (i % 5) * 0.12);
      dummy.updateMatrix();
      lMesh.setMatrixAt(i, dummy.matrix);
      if (lotusMesh && i % 2 === 0 && lIdx < lotusCount) {
        dummy.position.set(pr.x * WORLD_UNIT, 0.16, pr.y * WORLD_UNIT);
        dummy.rotation.set(Math.PI, i * 1.1, 0);
        dummy.scale.setScalar(0.9 + (i % 3) * 0.18);
        dummy.updateMatrix();
        lotusMesh.setMatrixAt(lIdx++, dummy.matrix);
      }
    }
    lMesh.instanceMatrix.needsUpdate = true;
    lMesh.computeBoundingSphere();
    root.add(lMesh);
    if (lotusMesh) {
      lotusMesh.instanceMatrix.needsUpdate = true;
      lotusMesh.computeBoundingSphere();
      root.add(lotusMesh);
    }
  }

  // Lush Instanced Grass Tufts & Wildflowers across meadow tiles (1 draw call each!)
  {
    const maxTufts = qb.tufts;
    const tuftPositions: { x: number; z: number; y: number }[] = [];
    const step = 4;
    for (let ty = 3; ty < world.rows - 3; ty += step) {
      for (let tx = 3; tx < world.cols - 3; tx += step) {
        const hash = (tx * 73856093) ^ (ty * 19349663) ^ (water.seed * 83492791);
        if ((Math.abs(hash) % 100) > 28) continue;
        const tile = world.tiles[ty * world.cols + tx] as GroundTile;
        if (tile !== GroundTile.GRASS && tile !== GroundTile.GRASS_ALT) continue;
        const wx = (tx + 0.5) * TILE;
        const wy = (ty + 0.5) * TILE;
        if (Math.hypot(wx - world.houseZone.x, wy - world.houseZone.y) < 76) continue;
        if (Math.hypot(wx - world.marketZone.x, wy - world.marketZone.y) < 62) continue;
        if (Math.hypot(wx - world.tackleZone.x, wy - world.tackleZone.y) < 92) continue;
        if (Math.hypot(wx - world.atlasZone.x, wy - world.atlasZone.y) < 38) continue;
        if (Math.hypot(wx - world.wormZone.x, wy - world.wormZone.y) < 36) continue;
        tuftPositions.push({
          x: tx + 0.2 + ((Math.abs(hash) % 60) / 100),
          z: ty + 0.2 + ((Math.abs(hash >> 4) % 60) / 100),
          y: getWalkSurfaceY(world, wx, wy),
        });
      }
    }
    const chosen = sampleEvenly(tuftPositions, maxTufts);
    if (chosen.length > 0) {
      const tuftGeo = track(new THREE.ConeGeometry(0.18, 0.56, 4));
      const tuftMat = track(new THREE.MeshStandardMaterial({ color: 0xffffff, roughness: 0.9, envMapIntensity: 0.0, flatShading: true }));
      if (qb.waterMode !== 'lite') attachWindSway(tuftMat, 2.0, 0.09, 0.28);
      const tuftMesh = new THREE.InstancedMesh(tuftGeo, tuftMat, chosen.length);
      const flowerGeo = track(new THREE.DodecahedronGeometry(0.12, 0));
      const flowerMat = track(new THREE.MeshStandardMaterial({ color: 0xffffff, roughness: 0.72, envMapIntensity: 0.0 }));
      const flowerCount = isSnowySeason ? 0 : Math.floor(chosen.length / 4);
      const flowerMesh = flowerCount > 0 ? new THREE.InstancedMesh(flowerGeo, flowerMat, flowerCount) : null;
      const flowerColors = isSakuraSeason
        ? [new THREE.Color(0xffb5cc), new THREE.Color(0xffd9e6), new THREE.Color(0xfff5f8)]
        : isAutumnSeason
          ? [new THREE.Color(0xd96b27), new THREE.Color(0xe69f35), new THREE.Color(0xb8432a)]
          : [new THREE.Color(0xffe166), new THREE.Color(0xfff5e6), new THREE.Color(0xff9ebd), new THREE.Color(0x9bd8ff)];
      let fi = 0;
      for (let i = 0; i < chosen.length; i++) {
        const p = chosen[i];
        dummy.position.set(p.x, p.y + 0.22, p.z);
        dummy.rotation.set(0, i * 1.15, (i % 3 - 1) * 0.14);
        const s = 0.72 + (i % 5) * 0.14;
        dummy.scale.set(s, s * 1.05, s);
        dummy.updateMatrix();
        tuftMesh.setMatrixAt(i, dummy.matrix);
        tuftMesh.setColorAt(i, i % 2 === 0 ? colGrass : colGrassDark);

        if (flowerMesh && i % 4 === 0 && fi < flowerCount) {
          dummy.position.set(p.x + 0.14, p.y + 0.42, p.z + 0.08);
          dummy.scale.setScalar(0.8 + (i % 3) * 0.18);
          dummy.updateMatrix();
          flowerMesh.setMatrixAt(fi, dummy.matrix);
          flowerMesh.setColorAt(fi, flowerColors[(i >> 2) % flowerColors.length]);
          fi++;
        }
      }
      tuftMesh.instanceMatrix.needsUpdate = true;
      if (tuftMesh.instanceColor) tuftMesh.instanceColor.needsUpdate = true;
      tuftMesh.computeBoundingSphere();
      root.add(tuftMesh);
      if (flowerMesh) {
        flowerMesh.instanceMatrix.needsUpdate = true;
        if (flowerMesh.instanceColor) flowerMesh.instanceColor.needsUpdate = true;
        flowerMesh.computeBoundingSphere();
        root.add(flowerMesh);
      }
    }
  }

  // --- Biome & Season Ground Decorations (InstancedMesh = 1–2 draw calls!) ---
  {
    const decorSpots: { x: number; z: number; y: number }[] = [];
    for (let ty = 4; ty < world.rows - 4; ty += 6) {
      for (let tx = 4; tx < world.cols - 4; tx += 6) {
        if (decorSpots.length >= qb.decorCount) break;
        const hash = Math.abs((tx * 92837111) ^ (ty * 689287499) ^ (water.seed * 283923481));
        if (hash % 100 > 38) continue;
        const tile = world.tiles[ty * world.cols + tx] as GroundTile;
        if (tile !== GroundTile.GRASS && tile !== GroundTile.GRASS_ALT && tile !== GroundTile.SAND) continue;
        const wx = (tx + 0.5) * TILE;
        const wy = (ty + 0.5) * TILE;
        if (Math.hypot(wx - world.houseZone.x, wy - world.houseZone.y) < 92) continue;
        if (Math.hypot(wx - world.marketZone.x, wy - world.marketZone.y) < 82) continue;
        if (Math.hypot(wx - world.tackleZone.x, wy - world.tackleZone.y) < 105) continue;
        if (Math.hypot(wx - world.atlasZone.x, wy - world.atlasZone.y) < 58) continue;
        if (Math.hypot(wx - world.wormZone.x, wy - world.wormZone.y) < 56) continue;
        if (Math.hypot(wx - world.spawnX, wy - world.spawnY) < 70) continue;
        decorSpots.push({ x: tx + 0.5, z: ty + 0.5, y: getWalkSurfaceY(world, wx, wy) });
      }
    }
    if (decorSpots.length > 0) {
      if (isRuralPlain) {
        // Golden hay bales (стога сена) & rustic timber fence posts around Russian village ponds!
        const hayGeo = track(new THREE.CylinderGeometry(0.68, 0.72, 1.05, 8));
        hayGeo.rotateZ(Math.PI / 2);
        const hayMat = track(new THREE.MeshStandardMaterial({ color: 0xd9b14c, roughness: 0.94, envMapIntensity: 0.0, flatShading: true }));
        const hayCount = Math.max(1, Math.min(8, Math.floor(decorSpots.length / 2)));
        const hayMesh = new THREE.InstancedMesh(hayGeo, hayMat, hayCount);
        for (let i = 0; i < hayCount; i++) {
          const p = decorSpots[i];
          dummy.position.set(p.x, p.y + 0.56, p.z);
          dummy.rotation.set(0, i * 0.9, 0);
          dummy.scale.setScalar(0.88 + (i % 3) * 0.14);
          dummy.updateMatrix();
          hayMesh.setMatrixAt(i, dummy.matrix);
        }
        hayMesh.instanceMatrix.needsUpdate = true;
        hayMesh.computeBoundingSphere();
        root.add(hayMesh);
      } else if (isSnowySeason) {
        // Crisp frosted snowdrifts on banks + icy floes on freezing lakes!
        const driftGeo = track(new THREE.SphereGeometry(1.1, 7, 5, 0, Math.PI * 2, 0, Math.PI * 0.5));
        const driftMat = track(new THREE.MeshStandardMaterial({ color: 0xeef5fc, roughness: 0.9, envMapIntensity: 0.0, flatShading: true }));
        const driftMesh = new THREE.InstancedMesh(driftGeo, driftMat, decorSpots.length);
        for (let i = 0; i < decorSpots.length; i++) {
          const p = decorSpots[i];
          dummy.position.set(p.x, p.y - 0.06, p.z);
          dummy.rotation.set(0, i * 1.1, 0);
          dummy.scale.set(1.0 + (i % 3) * 0.4, 0.34 + (i % 2) * 0.12, 0.9 + (i % 4) * 0.25);
          dummy.updateMatrix();
          driftMesh.setMatrixAt(i, dummy.matrix);
        }
        driftMesh.instanceMatrix.needsUpdate = true;
        driftMesh.computeBoundingSphere();
        root.add(driftMesh);
      } else if (isDesert) {
        // Dry desert scrub bushes & sunlit sandstone boulders
        const scrubGeo = track(new THREE.DodecahedronGeometry(0.48, 0));
        const scrubMat = track(new THREE.MeshStandardMaterial({ color: 0x8f8a48, roughness: 0.96, envMapIntensity: 0.0, flatShading: true }));
        const scrubMesh = new THREE.InstancedMesh(scrubGeo, scrubMat, decorSpots.length);
        for (let i = 0; i < decorSpots.length; i++) {
          const p = decorSpots[i];
          dummy.position.set(p.x, p.y + 0.2, p.z);
          dummy.rotation.set(0, i * 0.8, 0);
          dummy.scale.set(1.1, 0.55 + (i % 3) * 0.16, 1.0);
          dummy.updateMatrix();
          scrubMesh.setMatrixAt(i, dummy.matrix);
        }
        scrubMesh.instanceMatrix.needsUpdate = true;
        scrubMesh.computeBoundingSphere();
        root.add(scrubMesh);
      } else if (isTropical) {
        // Giant emerald tropical fern bushes along jungle shores
        const fernGeo = track(new THREE.ConeGeometry(0.95, 0.85, 6));
        const fernMat = track(new THREE.MeshStandardMaterial({ color: 0x2d7d3f, roughness: 0.88, envMapIntensity: 0.0, flatShading: true }));
        const fernMesh = new THREE.InstancedMesh(fernGeo, fernMat, decorSpots.length);
        for (let i = 0; i < decorSpots.length; i++) {
          const p = decorSpots[i];
          dummy.position.set(p.x, p.y + 0.3, p.z);
          dummy.rotation.set(Math.PI, i * 1.2, 0);
          dummy.scale.setScalar(0.8 + (i % 3) * 0.26);
          dummy.updateMatrix();
          fernMesh.setMatrixAt(i, dummy.matrix);
        }
        fernMesh.instanceMatrix.needsUpdate = true;
        fernMesh.computeBoundingSphere();
        root.add(fernMesh);
      } else if (country.id === 'is') {
        // Steaming geothermal geyser mounds in Iceland!
        const ventGeo = track(new THREE.ConeGeometry(0.9, 1.1, 6));
        const ventMat = track(new THREE.MeshStandardMaterial({ color: 0x45494f, roughness: 0.96, envMapIntensity: 0.0, flatShading: true }));
        const steamGeo = track(new THREE.SphereGeometry(0.75, 6, 5));
        const steamMat = track(new THREE.MeshBasicMaterial({ color: 0xdbe8f0, transparent: true, opacity: 0.32, depthWrite: false }));
        const vCount = Math.min(8, decorSpots.length);
        const ventMesh = new THREE.InstancedMesh(ventGeo, ventMat, vCount);
        const steamMesh = new THREE.InstancedMesh(steamGeo, steamMat, vCount);
        for (let i = 0; i < vCount; i++) {
          const p = decorSpots[i];
          dummy.position.set(p.x, p.y + 0.38, p.z);
          dummy.rotation.set(0, i, 0);
          dummy.scale.setScalar(0.9 + (i % 2) * 0.3);
          dummy.updateMatrix();
          ventMesh.setMatrixAt(i, dummy.matrix);
          dummy.position.set(p.x, p.y + 1.9 + (i % 3) * 0.5, p.z);
          dummy.scale.set(1.2, 1.8, 1.2);
          dummy.updateMatrix();
          steamMesh.setMatrixAt(i, dummy.matrix);
        }
        ventMesh.instanceMatrix.needsUpdate = true;
        steamMesh.instanceMatrix.needsUpdate = true;
        ventMesh.computeBoundingSphere();
        steamMesh.computeBoundingSphere();
        root.add(ventMesh, steamMesh);
      } else if (isAutumnSeason || isSakuraSeason) {
        // Fallen autumn leaf carpets / pink sakura petal drifts
        const patchGeo = track(new THREE.CircleGeometry(1.05, 7));
        patchGeo.rotateX(-Math.PI / 2);
        const patchMat = track(new THREE.MeshBasicMaterial({
          color: isSakuraSeason ? 0xffc7db : 0xc96b2b,
          transparent: true,
          opacity: isSakuraSeason ? 0.65 : 0.72,
          depthWrite: false,
        }));
        const patchMesh = new THREE.InstancedMesh(patchGeo, patchMat, decorSpots.length);
        for (let i = 0; i < decorSpots.length; i++) {
          const p = decorSpots[i];
          dummy.position.set(p.x, p.y + 0.05, p.z);
          dummy.rotation.set(0, i * 0.7, 0);
          dummy.scale.setScalar(0.85 + (i % 4) * 0.25);
          dummy.updateMatrix();
          patchMesh.setMatrixAt(i, dummy.matrix);
        }
        patchMesh.instanceMatrix.needsUpdate = true;
        patchMesh.computeBoundingSphere();
        root.add(patchMesh);
      }
    }
  }

  const promptRing = new THREE.Mesh(
    track(new THREE.RingGeometry(1.15, 1.42, 24)),
    track(
      new THREE.MeshBasicMaterial({
        color: 0xf5d27a,
        transparent: true,
        opacity: 0.82,
        side: THREE.DoubleSide,
        depthWrite: false,
      }),
    ),
  );
  promptRing.rotation.x = -Math.PI / 2;
  promptRing.visible = false;
  root.add(promptRing);

  // Ambient living particles: disabled on Low preset for zero CPU buffer upload overhead!
  const moteCount = Math.max(1, qb.motes);
  const motePos = new Float32Array(moteCount * 3);
  const ambientMoteBase = new Float32Array(moteCount * 3);
  for (let i = 0; i < moteCount; i++) {
    const a = ((i * 137.5 + water.seed * 17) % 360) * (Math.PI / 180);
    const rad = 8 + ((i * 29 + water.seed * 7) % 52);
    const mx = world.waterCenterX * WORLD_UNIT + Math.cos(a) * rad;
    const mz = world.waterCenterY * WORLD_UNIT + Math.sin(a) * rad;
    const my = 0.8 + ((i * 19) % 45) * 0.1;
    motePos[i * 3] = mx;
    motePos[i * 3 + 1] = my;
    motePos[i * 3 + 2] = mz;
    ambientMoteBase[i * 3] = mx;
    ambientMoteBase[i * 3 + 1] = my;
    ambientMoteBase[i * 3 + 2] = mz;
  }
  const moteGeo = track(new THREE.BufferGeometry());
  moteGeo.setAttribute('position', new THREE.BufferAttribute(motePos, 3));
  const moteMat = track(
    new THREE.PointsMaterial({
      color: 0xffe484,
      map: lanternGlowTex,
      size: 0.82,
      transparent: true,
      opacity: 0.55,
      blending: THREE.AdditiveBlending,
      depthWrite: false,
      sizeAttenuation: true,
    }),
  );
  const ambientMotes = new THREE.Points(moteGeo, moteMat);
  ambientMotes.visible = qb.motes > 0;
  root.add(ambientMotes);

  return {
    root,
    waterMesh,
    waterUniforms,
    skyUniforms,
    skyDome,
    skyDisc,
    sunGlow,
    cloudsGroup,
    cloudMat,
    birdsGroup,
    ambientMotes,
    ambientMoteBase,
    campfireLight,
    campfireFlames,
    smokePuffs,
    chimneyPos,
    lanternLights,
    lanternGlows,
    houseGroup,
    houseStage0,
    houseStage1,
    houseStage2,
    houseExtraFloors,
    houseRoofGroup,
    houseBalcony,
    houseDoorPivot,
    houseLabel,
    treeRecords,
    treeTrunkMesh,
    treeCanopyMesh,
    treeStumpMesh,
    colliders,
    houseCollider,
    promptRing,
    dispose: () => {
      for (const d of disposables) d.dispose();
    },
  };
}

export interface FirstPersonRig {
  group: THREE.Group;
  rodGroup: THREE.Group;
  rodMat: THREE.MeshStandardMaterial;
  rodTipLocal: THREE.Vector3;
  rodTipAnchor: THREE.Object3D;
  reelCrankPivot: THREE.Group;
  reelRotorPivot: THREE.Group;
  axeGroup: THREE.Group;
  updateRodColor: (hex: string) => void;
  updateAxeAppearance: (bladeHex: string, handleHex: string) => void;
  updateRodBend: (bendAmount: number, whipX?: number) => void;
}

export function buildFirstPersonRig(): FirstPersonRig {
  const group = new THREE.Group();

  // Anatomically accurate 3-segment flexible spinning/float rod aligned purely along local -Z!
  const rodGroup = new THREE.Group();
  rodGroup.position.set(0.36, -0.34, -0.5);
  rodGroup.rotation.set(0.18, -0.14, 0.05);

  const corkMat = new THREE.MeshStandardMaterial({ color: 0xb88954, roughness: 0.92 });
  const evaMat = new THREE.MeshStandardMaterial({ color: 0x26292e, roughness: 0.85 });
  const metalMat = new THREE.MeshStandardMaterial({ color: 0xc9d2da, roughness: 0.22, metalness: 0.9 });
  const darkMetalMat = new THREE.MeshStandardMaterial({ color: 0x2b313a, roughness: 0.34, metalness: 0.82 });
  const goldMat = new THREE.MeshStandardMaterial({ color: 0xe3b149, roughness: 0.26, metalness: 0.9 });
  const ceramicMat = new THREE.MeshStandardMaterial({ color: 0x1e2228, roughness: 0.16, metalness: 0.4 });
  const rodMat = new THREE.MeshStandardMaterial({ color: 0x3b7285, roughness: 0.32, metalness: 0.28 });
  const lineSpoolMat = new THREE.MeshStandardMaterial({ color: 0xdcebf2, roughness: 0.35, metalness: 0.15 });

  // Helper to build a tapered cylinder along -Z from z=0 to z=-len
  const makeZTube = (rNear: number, rFar: number, len: number, radialSegs = 8) => {
    const geo = new THREE.CylinderGeometry(rFar, rNear, len, radialSegs);
    geo.rotateX(-Math.PI / 2);
    geo.translate(0, 0, -len / 2);
    return geo;
  };

  // Helper to mount a realistic ceramic guide ring WITH metallic leg directly onto a blank segment!
  const makeGuideRing = (zPos: number, outerR: number, legH: number, blankR: number) => {
    const rg = new THREE.Group();
    rg.position.set(0, 0, zPos);
    // Metallic mounting foot wrapping onto the blank underside
    const wrap = new THREE.Mesh(makeZTube(blankR + 0.002, blankR + 0.002, 0.028, 7), goldMat);
    wrap.position.z = 0.014;
    const leg = new THREE.Mesh(new THREE.BoxGeometry(0.0045, legH, 0.008), darkMetalMat);
    leg.position.set(0, -(blankR + legH * 0.5), 0);
    // Slight diagonal strut forward like a real Fuji K-guide
    const strut = new THREE.Mesh(new THREE.BoxGeometry(0.0038, legH * 1.18, 0.005), darkMetalMat);
    strut.position.set(0, -(blankR + legH * 0.48), -0.01);
    strut.rotation.x = 0.42;
    const frame = new THREE.Mesh(new THREE.TorusGeometry(outerR, 0.0036, 6, 14), darkMetalMat);
    frame.position.set(0, -(blankR + legH + outerR * 0.72), -0.014);
    const insert = new THREE.Mesh(new THREE.TorusGeometry(outerR * 0.76, 0.0022, 6, 12), ceramicMat);
    insert.position.copy(frame.position);
    rg.add(wrap, leg, strut, frame, insert);
    return rg;
  };

  // Rear cork butt + cap + ergonomic handle + hooded reel seat (straight along -Z)
  const buttCap = new THREE.Mesh(makeZTube(0.026, 0.024, 0.03, 10), darkMetalMat);
  buttCap.position.z = 0.24;
  const buttTrim = new THREE.Mesh(makeZTube(0.025, 0.025, 0.014, 10), goldMat);
  buttTrim.position.z = 0.21;
  const rearGrip = new THREE.Mesh(makeZTube(0.023, 0.021, 0.26, 10), corkMat);
  rearGrip.position.z = 0.21;
  const reelSeat = new THREE.Mesh(makeZTube(0.022, 0.022, 0.14, 10), darkMetalMat);
  reelSeat.position.z = -0.05;
  const foreGrip = new THREE.Mesh(makeZTube(0.022, 0.017, 0.08, 10), evaMat);
  foreGrip.position.z = -0.19;
  const windingCheck = new THREE.Mesh(makeZTube(0.018, 0.016, 0.018, 10), goldMat);
  windingCheck.position.z = -0.27;
  rodGroup.add(buttCap, buttTrim, rearGrip, reelSeat, foreGrip, windingCheck);

  // Detailed Spinning Reel mounted cleanly UNDERNEATH the reel seat
  const reelGroup = new THREE.Group();
  reelGroup.position.set(0, -0.022, -0.11);
  const reelStem = new THREE.Mesh(new THREE.BoxGeometry(0.014, 0.075, 0.028), darkMetalMat);
  reelStem.position.set(0, -0.035, 0);
  const reelBody = new THREE.Mesh(new THREE.BoxGeometry(0.044, 0.056, 0.072), darkMetalMat);
  reelBody.position.set(0, -0.08, 0.012);
  // Rotor + bail wire + spool aligned along -Z
  const reelRotorPivot = new THREE.Group();
  reelRotorPivot.position.set(0, -0.076, -0.04);
  const rotorArmL = new THREE.Mesh(new THREE.BoxGeometry(0.008, 0.014, 0.058), metalMat);
  rotorArmL.position.set(-0.038, 0, -0.018);
  const rotorArmR = new THREE.Mesh(new THREE.BoxGeometry(0.008, 0.014, 0.058), metalMat);
  rotorArmR.position.set(0.038, 0, -0.018);
  const bailArc = new THREE.Mesh(new THREE.TorusGeometry(0.04, 0.0028, 5, 14, Math.PI), metalMat);
  bailArc.position.set(0, 0.006, -0.045);
  bailArc.rotation.y = Math.PI / 2;
  bailArc.rotation.z = Math.PI / 2;
  reelRotorPivot.add(rotorArmL, rotorArmR, bailArc);

  const spool = new THREE.Mesh(makeZTube(0.03, 0.03, 0.046, 12), lineSpoolMat);
  spool.position.set(0, -0.076, -0.038);
  const spoolLip = new THREE.Mesh(makeZTube(0.033, 0.033, 0.009, 12), goldMat);
  spoolLip.position.set(0, -0.076, -0.078);
  const dragKnob = new THREE.Mesh(makeZTube(0.017, 0.012, 0.012, 10), darkMetalMat);
  dragKnob.position.set(0, -0.076, -0.088);

  // Rotating Crank Handle Pivot (on left side of reel)
  const reelCrankPivot = new THREE.Group();
  reelCrankPivot.position.set(-0.03, -0.082, 0.012);
  const crankAxle = new THREE.Mesh(new THREE.CylinderGeometry(0.006, 0.006, 0.036, 8), metalMat);
  crankAxle.rotation.z = Math.PI / 2;
  crankAxle.position.x = -0.014;
  const crankArm = new THREE.Mesh(new THREE.BoxGeometry(0.007, 0.058, 0.012), metalMat);
  crankArm.position.set(-0.032, 0.024, 0);
  const crankKnob = new THREE.Mesh(new THREE.CylinderGeometry(0.009, 0.009, 0.032, 8), evaMat);
  crankKnob.rotation.z = Math.PI / 2;
  crankKnob.position.set(-0.048, 0.05, 0);
  reelCrankPivot.add(crankAxle, crankArm, crankKnob);

  reelGroup.add(reelStem, reelBody, reelRotorPivot, spool, spoolLip, dragKnob, reelCrankPivot);
  rodGroup.add(reelGroup);

  // 3-Segment Flexible Blank Hierarchy (each guide ring is parented to its exact segment!)
  const baseSeg = new THREE.Group();
  baseSeg.position.set(0, 0, -0.28);
  const baseLen = 0.78;
  baseSeg.add(new THREE.Mesh(makeZTube(0.0145, 0.0112, baseLen, 8), rodMat));
  baseSeg.add(makeGuideRing(-0.42, 0.022, 0.026, 0.013));
  baseSeg.add(makeGuideRing(-0.74, 0.017, 0.02, 0.0115));

  const midSeg = new THREE.Group();
  midSeg.position.set(0, 0, -baseLen);
  const midLen = 0.72;
  midSeg.add(new THREE.Mesh(makeZTube(0.0112, 0.0078, midLen, 8), rodMat));
  midSeg.add(makeGuideRing(-0.34, 0.013, 0.016, 0.0096));
  midSeg.add(makeGuideRing(-0.68, 0.0105, 0.012, 0.008));

  const tipSeg = new THREE.Group();
  tipSeg.position.set(0, 0, -midLen);
  const tipLen = 0.62;
  tipSeg.add(new THREE.Mesh(makeZTube(0.0078, 0.0042, tipLen, 7), rodMat));
  tipSeg.add(makeGuideRing(-0.3, 0.0088, 0.009, 0.006));
  // Bright high-vis tip wrap + tip-top guide ring!
  const tipWrap = new THREE.Mesh(makeZTube(0.0052, 0.0046, 0.06, 7), new THREE.MeshStandardMaterial({ color: 0xff6f3d, emissive: 0xd9381e, emissiveIntensity: 0.35, roughness: 0.35 }));
  tipWrap.position.z = -(tipLen - 0.06);
  const tipRing = new THREE.Mesh(new THREE.TorusGeometry(0.0076, 0.0022, 6, 12), goldMat);
  tipRing.position.set(0, -0.008, -tipLen);
  const rodTipAnchor = new THREE.Object3D();
  rodTipAnchor.position.set(0, -0.008, -tipLen);
  tipSeg.add(tipWrap, tipRing, rodTipAnchor);

  midSeg.add(tipSeg);
  baseSeg.add(midSeg);
  rodGroup.add(baseSeg);
  group.add(rodGroup);

  // Upgraded First-Person Woodcutting Axe
  const axeGroup = new THREE.Group();
  axeGroup.position.set(0.42, -0.34, -0.52);
  axeGroup.rotation.set(0.24, 0.22, -0.08);
  const aHandle = new THREE.Mesh(
    new THREE.CylinderGeometry(0.022, 0.032, 0.88, 8),
    new THREE.MeshStandardMaterial({ color: 0x8f623a, roughness: 0.84 }),
  );
  aHandle.position.set(0, 0.16, -0.18);
  aHandle.rotation.x = -0.36;
  const aGripWrap = new THREE.Mesh(
    new THREE.CylinderGeometry(0.033, 0.034, 0.2, 8),
    new THREE.MeshStandardMaterial({ color: 0x3b2a1d, roughness: 0.92 }),
  );
  aGripWrap.position.set(0, -0.12, -0.08);
  aGripWrap.rotation.x = -0.36;
  const aBlade = new THREE.Mesh(
    new THREE.BoxGeometry(0.044, 0.25, 0.3),
    new THREE.MeshStandardMaterial({ color: 0xbcc7d1, roughness: 0.26, metalness: 0.88 }),
  );
  aBlade.position.set(0, 0.48, -0.34);
  aBlade.rotation.x = -0.36;
  const aEdge = new THREE.Mesh(
    new THREE.BoxGeometry(0.014, 0.26, 0.045),
    new THREE.MeshStandardMaterial({ color: 0xecf3f8, roughness: 0.16, metalness: 0.95 }),
  );
  aEdge.position.set(0, 0.43, -0.49);
  aEdge.rotation.x = -0.36;
  axeGroup.add(aHandle, aGripWrap, aBlade, aEdge);
  axeGroup.visible = false;
  group.add(axeGroup);

  const rodTipLocal = new THREE.Vector3(0.36, 0.02, -2.85);
  const updateRodColor = (hex: string) => rodMat.color.set(hex);
  const updateRodBend = (bendAmount: number, whipX = 0) => {
    const b = Math.max(-0.45, Math.min(1.15, bendAmount));
    // True progressive parabolic bend: tip bends MUCH more than mid, mid more than base!
    rodGroup.rotation.x = 0.18 - b * 0.14;
    baseSeg.rotation.x = -b * 0.12;
    midSeg.rotation.x = -b * 0.26;
    tipSeg.rotation.x = -b * 0.42;
    baseSeg.rotation.y = whipX * 0.08;
    midSeg.rotation.y = whipX * 0.16;
    tipSeg.rotation.y = whipX * 0.26;
    rodTipLocal.set(0.36, 0.02 - b * 0.52, -2.85 + Math.abs(b) * 0.28);
  };

  const updateAxeAppearance = (bladeHex: string, handleHex: string) => {
    (aBlade.material as THREE.MeshStandardMaterial).color.set(bladeHex);
    (aEdge.material as THREE.MeshStandardMaterial).color.set(bladeHex).offsetHSL(0, 0, 0.14);
    (aHandle.material as THREE.MeshStandardMaterial).color.set(handleHex);
  };

  return { group, rodGroup, rodMat, rodTipLocal, rodTipAnchor, reelCrankPivot, reelRotorPivot, axeGroup, updateRodColor, updateAxeAppearance, updateRodBend };
}

export interface PlayerRig {
  group: THREE.Group;
  leftLeg: THREE.Mesh;
  rightLeg: THREE.Mesh;
  rightArm: THREE.Group;
  rodGroup: THREE.Group;
  rodTipLocal: THREE.Vector3;
  axeGroup: THREE.Group;
  shadowPlane: THREE.Mesh;
  updateRodColor: (hex: string) => void;
  updateAxeAppearance: (bladeHex: string, handleHex: string) => void;
  updateRodBend: (bendAmount: number) => void;
}

export function buildPlayerRig(isSoftwareGl: boolean): PlayerRig {
  const group = new THREE.Group();
  const shadowMat = new THREE.MeshBasicMaterial({
    map: makeContactShadowTexture(),
    transparent: true,
    depthWrite: false,
    opacity: 0.52,
  });
  const shadowPlane = new THREE.Mesh(new THREE.PlaneGeometry(1.3, 1.3), shadowMat);
  shadowPlane.rotation.x = -Math.PI / 2;
  shadowPlane.position.y = 0.04;
  group.add(shadowPlane);

  const bootMat = new THREE.MeshStandardMaterial({ color: 0x3b2a1e, roughness: 0.88 });
  const pantsMat = new THREE.MeshStandardMaterial({ color: 0x364759, roughness: 0.85 });
  const jacketMat = new THREE.MeshStandardMaterial({ color: 0x4d7346, roughness: 0.72 });
  const vestMat = new THREE.MeshStandardMaterial({ color: 0xc29557, roughness: 0.78 });
  const skinMat = new THREE.MeshStandardMaterial({ color: 0xeac096, roughness: 0.65 });
  const hatMat = new THREE.MeshStandardMaterial({ color: 0x6b4f32, roughness: 0.84 });

  const legGeo = new THREE.BoxGeometry(0.22, 0.58, 0.24);
  const leftLeg = new THREE.Mesh(legGeo, pantsMat);
  leftLeg.position.set(-0.15, 0.34, 0);
  leftLeg.castShadow = !isSoftwareGl;
  const lBoot = new THREE.Mesh(new THREE.BoxGeometry(0.24, 0.14, 0.32), bootMat);
  lBoot.position.set(0, -0.25, 0.05);
  leftLeg.add(lBoot);
  group.add(leftLeg);

  const rightLeg = new THREE.Mesh(legGeo, pantsMat);
  rightLeg.position.set(0.15, 0.34, 0);
  rightLeg.castShadow = !isSoftwareGl;
  const rBoot = new THREE.Mesh(new THREE.BoxGeometry(0.24, 0.14, 0.32), bootMat);
  rBoot.position.set(0, -0.25, 0.05);
  rightLeg.add(rBoot);
  group.add(rightLeg);

  const torso = new THREE.Mesh(new THREE.BoxGeometry(0.56, 0.66, 0.36), jacketMat);
  torso.position.y = 0.96;
  torso.castShadow = !isSoftwareGl;
  const vest = new THREE.Mesh(new THREE.BoxGeometry(0.6, 0.48, 0.4), vestMat);
  vest.position.y = 0.94;
  const leftArm = new THREE.Mesh(new THREE.BoxGeometry(0.18, 0.52, 0.2), jacketMat);
  leftArm.position.set(-0.39, 0.98, 0);
  const head = new THREE.Mesh(new THREE.BoxGeometry(0.42, 0.42, 0.42), skinMat);
  head.position.y = 1.52;
  const hatBrim = new THREE.Mesh(new THREE.CylinderGeometry(0.4, 0.42, 0.08, 10), hatMat);
  hatBrim.position.y = 1.72;
  const hatTop = new THREE.Mesh(new THREE.CylinderGeometry(0.24, 0.28, 0.22, 10), hatMat);
  hatTop.position.y = 1.84;
  group.add(torso, vest, leftArm, head, hatBrim, hatTop);

  const rightArm = new THREE.Group();
  rightArm.position.set(0.39, 1.16, 0);
  const armMesh = new THREE.Mesh(new THREE.BoxGeometry(0.18, 0.52, 0.2), jacketMat);
  armMesh.position.y = -0.18;
  rightArm.add(armMesh);

  const rodGroup = new THREE.Group();
  rodGroup.position.set(0, -0.32, 0.16);
  const rodMat = new THREE.MeshStandardMaterial({ color: 0xb07e46, roughness: 0.42, metalness: 0.15 });
  const rodGeo = new THREE.CylinderGeometry(0.018, 0.045, 2.8, 6);
  rodGeo.translate(0, 1.4, 0);
  rodGeo.rotateX(Math.PI * 0.34);
  rodGroup.add(new THREE.Mesh(rodGeo, rodMat));
  rightArm.add(rodGroup);

  const axeGroup = new THREE.Group();
  axeGroup.position.set(0, -0.32, 0.16);
  const axeHandle = new THREE.Mesh(new THREE.CylinderGeometry(0.04, 0.045, 1.05, 6), new THREE.MeshStandardMaterial({ color: 0x8a5f39, roughness: 0.82 }));
  axeHandle.position.set(0, 0.28, 0.22);
  axeHandle.rotation.x = Math.PI * 0.25;
  const axeBlade = new THREE.Mesh(new THREE.BoxGeometry(0.08, 0.32, 0.34), new THREE.MeshStandardMaterial({ color: 0xbfc7cf, roughness: 0.28, metalness: 0.86 }));
  axeBlade.position.set(0, 0.62, 0.62);
  axeGroup.add(axeHandle, axeBlade);
  axeGroup.visible = false;
  rightArm.add(axeGroup);
  group.add(rightArm);

  const rodTipLocal = new THREE.Vector3(0, 1.32, 2.45);
  return {
    group,
    leftLeg,
    rightLeg,
    rightArm,
    rodGroup,
    rodTipLocal,
    axeGroup,
    shadowPlane,
    updateRodColor: (hex: string) => rodMat.color.set(hex),
    updateAxeAppearance: (bladeHex: string, handleHex: string) => {
      (axeBlade.material as THREE.MeshStandardMaterial).color.set(bladeHex);
      (axeHandle.material as THREE.MeshStandardMaterial).color.set(handleHex);
    },
    updateRodBend: (b: number) => {
      const c = Math.max(-0.15, Math.min(1.0, b));
      rodGroup.rotation.x = c * 0.42;
      rodTipLocal.set(0, 1.32 - c * 0.72, 2.45 + c * 0.22);
    },
  };
}

export interface BoatRig {
  group: THREE.Group;
  hullMat: THREE.MeshStandardMaterial;
  trimMat: THREE.MeshStandardMaterial;
  motorGroup: THREE.Group;
  cabinMesh: THREE.Mesh;
  oarLeft: THREE.Mesh;
  oarRight: THREE.Mesh;
  applySpec: (spec: BoatSpec) => void;
}

export function buildBoatRig(isSoftwareGl: boolean): BoatRig {
  const group = new THREE.Group();
  const boatWoodTex = makeWoodTexture('#ffffff', '#756655', 22);
  const hullMat = new THREE.MeshStandardMaterial({ color: 0x7c4e2c, map: boatWoodTex, bumpMap: boatWoodTex, bumpScale: 0.06, roughness: 0.72, metalness: 0.06 });
  const trimMat = new THREE.MeshStandardMaterial({ color: 0xd9c29c, map: boatWoodTex, roughness: 0.78, metalness: 0.04 });
  const metalMat = new THREE.MeshStandardMaterial({ color: 0x3b434f, roughness: 0.3, metalness: 0.86 });

  // Outer hollow-looking hull bottom + raised side gunwales so 1st-person boat view looks realistic!
  const bottom = new THREE.Mesh(new THREE.BoxGeometry(1.78, 0.22, 3.25), hullMat);
  bottom.position.y = 0.12;
  bottom.castShadow = !isSoftwareGl;
  bottom.receiveShadow = true;
  group.add(bottom);

  const sideGeo = new THREE.BoxGeometry(0.14, 0.42, 3.22);
  const sideL = new THREE.Mesh(sideGeo, hullMat);
  sideL.position.set(-0.84, 0.38, 0);
  const sideR = new THREE.Mesh(sideGeo, hullMat);
  sideR.position.set(0.84, 0.38, 0);
  const transom = new THREE.Mesh(new THREE.BoxGeometry(1.82, 0.46, 0.16), hullMat);
  transom.position.set(0, 0.38, -1.56);
  const railGeo = new THREE.BoxGeometry(0.18, 0.09, 3.28);
  const railL = new THREE.Mesh(railGeo, trimMat);
  railL.position.set(-0.84, 0.61, 0);
  const railR = new THREE.Mesh(railGeo, trimMat);
  railR.position.set(0.84, 0.61, 0);
  group.add(sideL, sideR, transom, railL, railR);

  // Tapered wooden bow deck with brass cleat
  const bow = new THREE.Mesh(new THREE.ConeGeometry(1.22, 1.18, 4), hullMat);
  bow.rotation.x = Math.PI / 2;
  bow.rotation.y = Math.PI / 4;
  bow.scale.set(1.02, 1.0, 0.38);
  bow.position.set(0, 0.36, 2.15);
  const bowDeck = new THREE.Mesh(new THREE.BoxGeometry(1.52, 0.1, 0.85), trimMat);
  bowDeck.position.set(0, 0.56, 1.32);
  const cleat = new THREE.Mesh(new THREE.BoxGeometry(0.24, 0.06, 0.08), metalMat);
  cleat.position.set(0, 0.63, 1.56);
  group.add(bow, bowDeck, cleat);

  // Slatted deck floor & benches
  const floor = new THREE.Mesh(new THREE.BoxGeometry(1.54, 0.08, 2.95), trimMat);
  floor.position.y = 0.26;
  const benchFront = new THREE.Mesh(new THREE.BoxGeometry(1.62, 0.09, 0.42), trimMat);
  benchFront.position.set(0, 0.46, 0.58);
  const benchBack = new THREE.Mesh(new THREE.BoxGeometry(1.62, 0.09, 0.42), trimMat);
  benchBack.position.set(0, 0.46, -0.82);
  group.add(floor, benchFront, benchBack);

  const motorGroup = new THREE.Group();
  const motorBox = new THREE.Mesh(new THREE.BoxGeometry(0.42, 0.48, 0.52), metalMat);
  motorBox.position.set(0, 0.72, -1.68);
  const motorShaft = new THREE.Mesh(new THREE.BoxGeometry(0.12, 0.78, 0.14), metalMat);
  motorShaft.position.set(0, 0.22, -1.72);
  motorGroup.add(motorBox, motorShaft);
  group.add(motorGroup);

  const cabinMesh = new THREE.Mesh(new THREE.BoxGeometry(1.32, 0.92, 1.2), trimMat);
  cabinMesh.position.set(0, 0.92, 0.78);
  cabinMesh.castShadow = !isSoftwareGl;
  group.add(cabinMesh);

  // Oarlocks + oars
  const lockGeo = new THREE.CylinderGeometry(0.035, 0.035, 0.14, 6);
  const lockL = new THREE.Mesh(lockGeo, metalMat);
  lockL.position.set(-0.84, 0.7, 0);
  const lockR = new THREE.Mesh(lockGeo, metalMat);
  lockR.position.set(0.84, 0.7, 0);
  const oarGeo = new THREE.BoxGeometry(1.35, 0.06, 0.14);
  const oarLeft = new THREE.Mesh(oarGeo, trimMat);
  oarLeft.position.set(-1.18, 0.64, 0);
  const oarRight = new THREE.Mesh(oarGeo, trimMat);
  oarRight.position.set(1.18, 0.64, 0);
  group.add(lockL, lockR, oarLeft, oarRight);

  const lbl = createWorldLabelSprite('ЛОДКА', '#75d5f0');
  lbl.position.set(0, 2.35, 0);
  lbl.scale.set(2.3, 0.58, 1);
  group.add(lbl);

  return {
    group,
    hullMat,
    trimMat,
    motorGroup,
    cabinMesh,
    oarLeft,
    oarRight,
    applySpec: (spec: BoatSpec) => {
      hullMat.color.set(spec.hullColor);
      trimMat.color.set(spec.trimColor);
      motorGroup.visible = spec.engineKind === 'motor' || spec.engineKind === 'cruiser';
      cabinMesh.visible = spec.engineKind === 'cruiser';
      oarLeft.visible = spec.engineKind === 'oars' || spec.engineKind === 'paddle';
      oarRight.visible = spec.engineKind === 'oars' || spec.engineKind === 'paddle';
    },
  };
}

export function buildBeastRig(): THREE.Group {
  const g = new THREE.Group();
  const furMat = new THREE.MeshStandardMaterial({ color: 0x1e1918, roughness: 0.92 });
  const eyeMat = new THREE.MeshBasicMaterial({ color: 0xff3b2f });
  const body = new THREE.Mesh(new THREE.BoxGeometry(0.9, 0.72, 1.5), furMat);
  body.position.y = 0.65;
  const head = new THREE.Mesh(new THREE.BoxGeometry(0.65, 0.55, 0.62), furMat);
  head.position.set(0, 0.85, 0.85);
  g.add(body, head);
  for (const ex of [-0.18, 0.18]) {
    const eye = new THREE.Mesh(new THREE.SphereGeometry(0.08, 6, 6), eyeMat);
    eye.position.set(ex, 0.92, 1.15);
    g.add(eye);
  }
  return g;
}

export function buildSeaDevilRig(): THREE.Group {
  const g = new THREE.Group();
  const bodyMat = new THREE.MeshStandardMaterial({ color: 0x121c29, roughness: 0.35, metalness: 0.25 });
  const lureMat = new THREE.MeshBasicMaterial({ color: 0x62f5ff });
  const toothMat = new THREE.MeshBasicMaterial({ color: 0xe8f4f8 });
  const body = new THREE.Mesh(new THREE.SphereGeometry(1.15, 10, 8), bodyMat);
  body.position.y = 0.15;
  const stalk = new THREE.Mesh(new THREE.CylinderGeometry(0.05, 0.05, 1.35, 5), bodyMat);
  stalk.position.set(0, 1.25, 0.75);
  stalk.rotation.x = 0.65;
  const bulb = new THREE.Mesh(new THREE.SphereGeometry(0.22, 8, 8), lureMat);
  bulb.position.set(0, 1.65, 1.28);
  g.add(body, stalk, bulb);
  for (const tx of [-0.45, -0.15, 0.15, 0.45]) {
    const tooth = new THREE.Mesh(new THREE.ConeGeometry(0.09, 0.35, 4), toothMat);
    tooth.position.set(tx, 0.3, 1.08);
    tooth.rotation.x = Math.PI * 0.4;
    g.add(tooth);
  }
  return g;
}

export interface LureRig {
  group: THREE.Group;
  floatGroup: THREE.Group;
  floatTopMat: THREE.MeshStandardMaterial;
  wobblerGroup: THREE.Group;
  wobblerBodyMat: THREE.MeshStandardMaterial;
  spinnerGroup: THREE.Group;
  spinnerBlade: THREE.Mesh;
  spinnerBladeMat: THREE.MeshStandardMaterial;
  spoonGroup: THREE.Group;
  spoonMesh: THREE.Mesh;
  spoonMat: THREE.MeshStandardMaterial;
  updateKind: (kind: 'bait' | 'wobbler' | 'spinner' | 'spoon', colorHex: string) => void;
}

export function buildLureRig(): LureRig {
  const group = new THREE.Group();
  const metalMat = new THREE.MeshStandardMaterial({ color: 0xc8d2dc, roughness: 0.2, metalness: 0.92 });

  // 1. Float / Bobber (ONLY for float rods!)
  const floatGroup = new THREE.Group();
  const bobBot = new THREE.Mesh(
    new THREE.SphereGeometry(0.16, 10, 10),
    new THREE.MeshStandardMaterial({ color: 0xf4efe6, roughness: 0.28 }),
  );
  const floatTopMat = new THREE.MeshStandardMaterial({
    color: 0xe6453a,
    emissive: 0x3b0806,
    roughness: 0.24,
  });
  const bobTop = new THREE.Mesh(new THREE.ConeGeometry(0.13, 0.28, 10), floatTopMat);
  bobTop.position.y = 0.15;
  const bobAntenna = new THREE.Mesh(
    new THREE.CylinderGeometry(0.024, 0.024, 0.42, 6),
    new THREE.MeshBasicMaterial({ color: 0xffd24c }),
  );
  bobAntenna.position.y = 0.36;
  floatGroup.add(bobBot, bobTop, bobAntenna);

  // 2. Wobbler / Minnow Plug (angled diving lip + fish body + tail hook)
  const wobblerGroup = new THREE.Group();
  const wobblerBodyMat = new THREE.MeshStandardMaterial({
    color: 0x73b37a,
    emissive: 0x1a281d,
    roughness: 0.22,
    metalness: 0.45,
  });
  const wBody = new THREE.Mesh(new THREE.BoxGeometry(0.18, 0.22, 0.72), wobblerBodyMat);
  wBody.position.y = 0.04;
  const wBack = new THREE.Mesh(
    new THREE.BoxGeometry(0.14, 0.08, 0.62),
    new THREE.MeshStandardMaterial({ color: 0x22332a, roughness: 0.3 }),
  );
  wBack.position.set(0, 0.16, 0);
  const wLip = new THREE.Mesh(
    new THREE.BoxGeometry(0.18, 0.03, 0.28),
    new THREE.MeshStandardMaterial({ color: 0xd9f2ff, transparent: true, opacity: 0.72, roughness: 0.1 }),
  );
  wLip.position.set(0, -0.04, 0.42);
  wLip.rotation.x = 0.58;
  const wEyeL = new THREE.Mesh(new THREE.SphereGeometry(0.035, 6, 6), new THREE.MeshBasicMaterial({ color: 0xffe45c }));
  wEyeL.position.set(-0.09, 0.08, 0.24);
  const wEyeR = wEyeL.clone();
  wEyeR.position.x = 0.09;
  const wHook = new THREE.Mesh(new THREE.TorusGeometry(0.06, 0.015, 5, 8, Math.PI * 1.4), metalMat);
  wHook.position.set(0, -0.06, -0.4);
  wobblerGroup.add(wBody, wBack, wLip, wEyeL, wEyeR, wHook);
  wobblerGroup.visible = false;

  // 3. Spinner (wire shaft + spinning oval blade + red feathered treble)
  const spinnerGroup = new THREE.Group();
  const sShaft = new THREE.Mesh(new THREE.CylinderGeometry(0.015, 0.015, 0.85, 5), metalMat);
  sShaft.rotation.x = Math.PI / 2;
  const sBead = new THREE.Mesh(
    new THREE.SphereGeometry(0.08, 8, 8),
    new THREE.MeshStandardMaterial({ color: 0xe6b84c, roughness: 0.22, metalness: 0.88 }),
  );
  sBead.position.set(0, 0, -0.06);
  const spinnerBladeMat = new THREE.MeshStandardMaterial({
    color: 0xe8edf2,
    emissive: 0x1a2026,
    roughness: 0.14,
    metalness: 0.94,
    side: THREE.DoubleSide,
  });
  const spinnerBlade = new THREE.Mesh(new THREE.BoxGeometry(0.22, 0.02, 0.44), spinnerBladeMat);
  spinnerBlade.position.set(0, 0.11, 0.16);
  spinnerBlade.rotation.x = 0.35;
  const sTuft = new THREE.Mesh(
    new THREE.ConeGeometry(0.09, 0.24, 6),
    new THREE.MeshStandardMaterial({ color: 0xe03d31, roughness: 0.78 }),
  );
  sTuft.rotation.x = -Math.PI / 2;
  sTuft.position.set(0, 0, -0.46);
  spinnerGroup.add(sShaft, sBead, spinnerBlade, sTuft);
  spinnerGroup.visible = false;

  // 4. Spoon / Блесна (curved oscillating shiny metal spoon + red bead + hook)
  const spoonGroup = new THREE.Group();
  const spoonMat = new THREE.MeshStandardMaterial({
    color: 0xd4b257,
    emissive: 0x241d08,
    roughness: 0.16,
    metalness: 0.92,
    side: THREE.DoubleSide,
  });
  const spoonMesh = new THREE.Mesh(new THREE.BoxGeometry(0.28, 0.035, 0.76), spoonMat);
  spoonMesh.rotation.x = 0.12;
  const spTail = new THREE.Mesh(
    new THREE.BoxGeometry(0.14, 0.05, 0.18),
    new THREE.MeshStandardMaterial({ color: 0xd9382e, roughness: 0.4 }),
  );
  spTail.position.set(0, 0, -0.42);
  const spHook = new THREE.Mesh(new THREE.TorusGeometry(0.065, 0.015, 5, 8, Math.PI * 1.4), metalMat);
  spHook.position.set(0, -0.05, -0.5);
  spoonMesh.add(spTail, spHook);
  spoonGroup.add(spoonMesh);
  spoonGroup.visible = false;

  group.add(floatGroup, wobblerGroup, spinnerGroup, spoonGroup);

  const updateKind = (kind: 'bait' | 'wobbler' | 'spinner' | 'spoon', colorHex: string) => {
    floatGroup.visible = kind === 'bait';
    wobblerGroup.visible = kind === 'wobbler';
    spinnerGroup.visible = kind === 'spinner';
    spoonGroup.visible = kind === 'spoon';
    if (kind === 'wobbler') wobblerBodyMat.color.set(colorHex);
    else if (kind === 'spinner') spinnerBladeMat.color.set(colorHex);
    else if (kind === 'spoon') spoonMat.color.set(colorHex);
  };

  return {
    group,
    floatGroup,
    floatTopMat,
    wobblerGroup,
    wobblerBodyMat,
    spinnerGroup,
    spinnerBlade,
    spinnerBladeMat,
    spoonGroup,
    spoonMesh,
    spoonMat,
    updateKind,
  };
}

export interface HouseInteriorRig {
  group: THREE.Group;
  origin: THREE.Vector3;
  bedGroup: THREE.Group;
  tableGroup: THREE.Group;
  chestGroup: THREE.Group;
  stoveGroup: THREE.Group;
  lampGroup: THREE.Group;
  ceilingGroup: THREE.Group;
  doorPivot: THREE.Group;
  windowMat: THREE.MeshStandardMaterial;
  fireLight: THREE.PointLight | null;
  lampLight: THREE.PointLight | null;
  stoveFlames: THREE.Mesh[];
  trophyMeshes: THREE.Mesh[];
  bedPos: THREE.Vector3;
  doorPos: THREE.Vector3;
  workbenchPos: THREE.Vector3;
  elevatorPos: THREE.Vector3;
  sofaPos: THREE.Vector3;
  elevatorGroup: THREE.Group;
  elevatorDoorL: THREE.Mesh;
  elevatorDoorR: THREE.Mesh;
  elevatorCallMat: THREE.MeshStandardMaterial;
  elevatorDisplayCtx: CanvasRenderingContext2D | null;
  elevatorDisplayTex: THREE.CanvasTexture;
  elevatorCabinLight: THREE.PointLight | null;
  setElevatorDoors: (openAmount: number) => void;
  setElevatorDisplay: (floor: number, arrow?: 'up' | 'down' | 'none') => void;
  floorGroups: THREE.Group[];
  aquariumFish: THREE.Mesh[];
  setActiveFloor: (floor: number) => void;
  syncStairs: (floors: number) => void;
  syncHouseState: (house: HouseState, trophyColors: string[], isNight: boolean) => void;
}

export const HOUSE_INTERIOR_OFFSET = new THREE.Vector3(600, 0, 600);

export function buildHouseInterior3D(isSoftwareGl: boolean): HouseInteriorRig {
  const group = new THREE.Group();
  group.position.copy(HOUSE_INTERIOR_OFFSET);
  group.visible = false;

  const floorTex = makeWoodTexture('#7c5636', '#4a2f1a', 20);
  floorTex.repeat.set(4, 4);
  const wallTex = makeWoodTexture('#8f633d', '#54351d', 24);
  wallTex.repeat.set(3, 2);

  const floorMat = new THREE.MeshStandardMaterial({ map: floorTex, roughness: 0.78, metalness: 0.04 });
  const wallMat = new THREE.MeshStandardMaterial({ map: wallTex, roughness: 0.86 });
  const beamMat = new THREE.MeshStandardMaterial({ color: 0x452b17, roughness: 0.9 });
  const stoneMat = new THREE.MeshStandardMaterial({ color: 0x6b6a67, roughness: 0.92, flatShading: true });
  const ironMat = new THREE.MeshStandardMaterial({ color: 0x2f3338, roughness: 0.36, metalness: 0.85 });
  const brassMat = new THREE.MeshStandardMaterial({ color: 0xd9a84e, roughness: 0.28, metalness: 0.88 });
  const windowMat = new THREE.MeshStandardMaterial({
    color: 0xcbe8ff,
    emissive: 0x8fc4f0,
    emissiveIntensity: 0.75,
    roughness: 0.15,
  });

  // Cabin room dimensions: 8.6m wide (X: -4.3..4.3) x 7.2m deep (Z: -3.6..3.6) x 3.2m tall
  const floor = new THREE.Mesh(new THREE.BoxGeometry(9.0, 0.2, 7.6), floorMat);
  floor.position.y = -0.1;
  floor.receiveShadow = true;
  group.add(floor);

  const makeWall = (w: number, h: number, d: number, x: number, y: number, z: number) => {
    const m = new THREE.Mesh(new THREE.BoxGeometry(w, h, d), wallMat);
    m.position.set(x, y, z);
    m.receiveShadow = true;
    group.add(m);
  };
  makeWall(9.0, 3.2, 0.28, 0, 1.6, -3.6); // North back wall
  makeWall(9.0, 3.2, 0.28, 0, 1.6, 3.6); // South front wall (door side)
  // West wall split cleanly around the elevator doorway (z: -0.06 .. 1.50, height: 2.38)
  makeWall(0.28, 3.2, 3.74, -4.3, 1.6, -1.93); // West wall (north of elevator)
  makeWall(0.28, 3.2, 2.30, -4.3, 1.6, 2.65); // West wall (south of elevator)
  makeWall(0.28, 0.82, 1.56, -4.3, 2.79, 0.72); // West wall header lintel above elevator
  makeWall(0.28, 3.2, 7.6, 4.3, 1.6, 0); // East wall

  // Corner timber posts & ceiling rafters
  for (const [px, pz] of [[-4.15, -3.45], [4.15, -3.45], [-4.15, 3.45], [4.15, 3.45]]) {
    const post = new THREE.Mesh(new THREE.BoxGeometry(0.32, 3.3, 0.32), beamMat);
    post.position.set(px, 1.65, pz);
    group.add(post);
  }
  const ceilingGroup = new THREE.Group();
  const ceiling = new THREE.Mesh(new THREE.BoxGeometry(9.2, 0.18, 7.8), beamMat);
  ceiling.position.y = 3.28;
  ceilingGroup.add(ceiling);
  for (const bz of [-2.0, 0, 2.0]) {
    const beam = new THREE.Mesh(new THREE.BoxGeometry(8.8, 0.22, 0.22), beamMat);
    beam.position.set(0, 3.08, bz);
    ceilingGroup.add(beam);
  }
  group.add(ceilingGroup);

  // Back wall sunlit window with mullions
  const winPane = new THREE.Mesh(new THREE.BoxGeometry(1.8, 1.25, 0.08), windowMat);
  winPane.position.set(0.2, 1.9, -3.44);
  const winFrame = new THREE.Mesh(new THREE.BoxGeometry(1.98, 1.42, 0.14), beamMat);
  winFrame.position.set(0.2, 1.9, -3.47);
  const mullV = new THREE.Mesh(new THREE.BoxGeometry(0.08, 1.28, 0.14), beamMat);
  mullV.position.set(0.2, 1.9, -3.42);
  const mullH = new THREE.Mesh(new THREE.BoxGeometry(1.84, 0.08, 0.14), beamMat);
  mullH.position.set(0.2, 1.9, -3.42);
  group.add(winFrame, winPane, mullV, mullH);

  // Front Door (South wall at z=3.44)
  const doorPivot = new THREE.Group();
  doorPivot.position.set(-0.55, 1.15, 3.42);
  const doorPanel = new THREE.Mesh(new THREE.BoxGeometry(1.1, 2.2, 0.14), beamMat);
  doorPanel.position.set(0.55, 0, 0);
  const doorKnob = new THREE.Mesh(new THREE.SphereGeometry(0.06, 8, 8), brassMat);
  doorKnob.position.set(0.95, -0.05, -0.1);
  doorPivot.add(doorPanel, doorKnob);
  group.add(doorPivot);

  const doorLabel = createWorldLabelSprite('E · ВЫЙТИ НА УЛИЦУ', '#f5d27a');
  doorLabel.position.set(0, 2.55, 3.1);
  doorLabel.scale.set(2.4, 0.6, 1);
  group.add(doorLabel);

  // Ambient interior warm light
  const interiorAmbient = new THREE.AmbientLight(0xffe6c2, 0.42);
  group.add(interiorAmbient);

  // Always-present Workbench to craft/upgrade cabin items from inside
  const workbench = new THREE.Group();
  workbench.position.set(3.25, 0, 1.35);
  const wbTop = new THREE.Mesh(new THREE.BoxGeometry(1.1, 0.12, 1.9), new THREE.MeshStandardMaterial({ color: 0x996d43, roughness: 0.8 }));
  wbTop.position.y = 0.86;
  workbench.add(wbTop);
  for (const [lx, lz] of [[-0.44, -0.82], [0.44, -0.82], [-0.44, 0.82], [0.44, 0.82]]) {
    const leg = new THREE.Mesh(new THREE.BoxGeometry(0.12, 0.84, 0.12), beamMat);
    leg.position.set(lx, 0.42, lz);
    workbench.add(leg);
  }
  const wbLabel = createWorldLabelSprite('E · УЛУЧШИТЬ ДОМ', '#9be8b0');
  wbLabel.position.set(0, 1.75, 0);
  wbLabel.scale.set(2.1, 0.52, 1);
  workbench.add(wbLabel);
  group.add(workbench);

  // --- Conditional Furniture: BED (North-West Corner) ---
  const bedGroup = new THREE.Group();
  bedGroup.position.set(-2.65, 0, -2.05);
  const bedFrame = new THREE.Mesh(new THREE.BoxGeometry(2.15, 0.36, 1.38), beamMat);
  bedFrame.position.y = 0.28;
  const headboard = new THREE.Mesh(new THREE.BoxGeometry(0.16, 0.95, 1.42), beamMat);
  headboard.position.set(-1.02, 0.58, 0);
  const mattress = new THREE.Mesh(
    new THREE.BoxGeometry(1.98, 0.24, 1.24),
    new THREE.MeshStandardMaterial({ color: 0xf2e9dc, roughness: 0.9 }),
  );
  mattress.position.set(0.04, 0.52, 0);
  const quilt = new THREE.Mesh(
    new THREE.BoxGeometry(1.42, 0.26, 1.28),
    new THREE.MeshStandardMaterial({ color: 0xb83c32, roughness: 0.88 }),
  );
  quilt.position.set(0.32, 0.54, 0);
  const pillow = new THREE.Mesh(
    new THREE.BoxGeometry(0.46, 0.16, 0.86),
    new THREE.MeshStandardMaterial({ color: 0xfaf6f0, roughness: 0.86 }),
  );
  pillow.position.set(-0.68, 0.68, 0);
  const bedLabel = createWorldLabelSprite('E · ЛЕЧЬ СПАТЬ', '#a8d1ff');
  bedLabel.position.set(0, 1.55, 0);
  bedLabel.scale.set(2.1, 0.52, 1);
  bedGroup.add(bedFrame, headboard, mattress, quilt, pillow, bedLabel);
  group.add(bedGroup);

  // --- Conditional Furniture: TABLE & CHAIRS (Center-South-East) ---
  const tableGroup = new THREE.Group();
  tableGroup.position.set(1.15, 0, -0.35);
  const tTop = new THREE.Mesh(new THREE.BoxGeometry(1.75, 0.1, 1.15), new THREE.MeshStandardMaterial({ color: 0xa17247, roughness: 0.72 }));
  tTop.position.y = 0.78;
  tableGroup.add(tTop);
  for (const [lx, lz] of [[-0.75, -0.45], [0.75, -0.45], [-0.75, 0.45], [0.75, 0.45]]) {
    const leg = new THREE.Mesh(new THREE.BoxGeometry(0.1, 0.76, 0.1), beamMat);
    leg.position.set(lx, 0.38, lz);
    tableGroup.add(leg);
  }
  const mug = new THREE.Mesh(new THREE.CylinderGeometry(0.08, 0.07, 0.16, 8), new THREE.MeshStandardMaterial({ color: 0xded6c5, roughness: 0.4 }));
  mug.position.set(0.35, 0.91, -0.15);
  tableGroup.add(mug);
  for (const cz of [-0.82, 0.82]) {
    const chair = new THREE.Mesh(new THREE.BoxGeometry(0.46, 0.44, 0.46), beamMat);
    chair.position.set(0, 0.22, cz);
    const back = new THREE.Mesh(new THREE.BoxGeometry(0.46, 0.48, 0.08), beamMat);
    back.position.set(0, 0.64, cz + (cz > 0 ? 0.19 : -0.19));
    tableGroup.add(chair, back);
  }
  group.add(tableGroup);

  // --- Conditional Furniture: CHEST (South-East Corner — keeps West elevator doorway wide open!) ---
  const chestGroup = new THREE.Group();
  chestGroup.position.set(2.95, 0, 2.55);
  const cBody = new THREE.Mesh(new THREE.BoxGeometry(0.85, 0.62, 1.35), new THREE.MeshStandardMaterial({ color: 0x734b2b, roughness: 0.82 }));
  cBody.position.y = 0.31;
  const cLid = new THREE.Mesh(new THREE.BoxGeometry(0.88, 0.16, 1.38), beamMat);
  cLid.position.y = 0.68;
  const cStrap1 = new THREE.Mesh(new THREE.BoxGeometry(0.9, 0.68, 0.1), ironMat);
  cStrap1.position.set(0, 0.38, -0.38);
  const cStrap2 = cStrap1.clone();
  cStrap2.position.z = 0.38;
  const cLock = new THREE.Mesh(new THREE.BoxGeometry(0.08, 0.14, 0.12), brassMat);
  cLock.position.set(0.46, 0.56, 0);
  chestGroup.add(cBody, cLid, cStrap1, cStrap2, cLock);
  group.add(chestGroup);

  // --- Conditional Furniture: BRICK STOVE (North-East Corner) ---
  const stoveGroup = new THREE.Group();
  stoveGroup.position.set(2.95, 0, -2.5);
  const sBase = new THREE.Mesh(new THREE.BoxGeometry(1.5, 1.3, 1.35), stoneMat);
  sBase.position.y = 0.65;
  const sFlue = new THREE.Mesh(new THREE.BoxGeometry(0.65, 2.0, 0.65), stoneMat);
  sFlue.position.set(0.25, 2.25, -0.15);
  const sFireBox = new THREE.Mesh(
    new THREE.BoxGeometry(0.62, 0.45, 0.12),
    new THREE.MeshStandardMaterial({ color: 0xff8c26, emissive: 0xff5a00, emissiveIntensity: 2.0, roughness: 0.3 }),
  );
  sFireBox.position.set(-0.08, 0.45, 0.68);
  const sf1 = new THREE.Mesh(
    new THREE.ConeGeometry(0.14, 0.32, 5),
    new THREE.MeshBasicMaterial({ color: 0xffe46b }),
  );
  sf1.position.set(-0.08, 0.42, 0.72);
  stoveGroup.add(sBase, sFlue, sFireBox, sf1);
  const stoveFlames = [sf1];
  const fireLight = !isSoftwareGl ? new THREE.PointLight(0xff8c38, 12, 12, 2) : null;
  if (fireLight) {
    fireLight.position.set(2.85, 0.85, -1.65);
    group.add(fireLight);
  }
  group.add(stoveGroup);

  // --- Conditional Furniture: BRAIDED RUG & HANGING OIL LAMP ---
  const lampGroup = new THREE.Group();
  const rug = new THREE.Mesh(
    new THREE.BoxGeometry(3.2, 0.04, 2.2),
    new THREE.MeshStandardMaterial({ color: 0x8f342d, roughness: 0.96 }),
  );
  rug.position.set(-0.2, 0.025, 0.1);
  const rugTrim = new THREE.Mesh(
    new THREE.BoxGeometry(2.6, 0.045, 1.6),
    new THREE.MeshStandardMaterial({ color: 0xd9a84e, roughness: 0.95 }),
  );
  rugTrim.position.set(-0.2, 0.027, 0.1);
  const lampCord = new THREE.Mesh(new THREE.CylinderGeometry(0.02, 0.02, 0.95, 5), ironMat);
  lampCord.position.set(-0.2, 2.75, 0.1);
  const lampBulb = new THREE.Mesh(
    new THREE.SphereGeometry(0.2, 10, 10),
    new THREE.MeshStandardMaterial({ color: 0xfff0b3, emissive: 0xffc857, emissiveIntensity: 2.2, roughness: 0.2 }),
  );
  lampBulb.position.set(-0.2, 2.2, 0.1);
  lampGroup.add(rug, rugTrim, lampCord, lampBulb);
  const lampLight = !isSoftwareGl ? new THREE.PointLight(0xffd27a, 14, 15, 2) : null;
  if (lampLight) {
    lampLight.position.set(-0.2, 2.1, 0.1);
    group.add(lampLight);
  }
  group.add(lampGroup);

  // --- 4 Real 3D Trophy Plaques on the Log Walls (shows top caught fish!) ---
  const trophyMeshes: THREE.Mesh[] = [];
  const plaquePositions: [number, number, number, number][] = [
    [-2.2, 2.05, -3.44, 0],
    [1.75, 2.05, -3.44, 0],
    [-4.14, 1.95, -1.45, Math.PI / 2],
    [4.14, 1.95, -0.5, -Math.PI / 2],
  ];
  for (const [px, py, pz, ry] of plaquePositions) {
    const pg = new THREE.Group();
    pg.position.set(px, py, pz);
    pg.rotation.y = ry;
    const plaque = new THREE.Mesh(new THREE.BoxGeometry(0.92, 0.44, 0.08), beamMat);
    const fishMesh = new THREE.Mesh(
      new THREE.BoxGeometry(0.68, 0.2, 0.12),
      new THREE.MeshStandardMaterial({ color: 0x6ea8d6, roughness: 0.35, metalness: 0.28 }),
    );
    fishMesh.position.z = 0.06;
    fishMesh.visible = false;
    pg.add(plaque, fishMesh);
    group.add(pg);
    trophyMeshes.push(fishMesh);
  }

  // --- COZY BRASS & MAHOGANY 3D ELEVATOR (West wall — replaces staircases on all 5 floors!) ---
  const elevatorPos = new THREE.Vector3(-3.55, 0, 0.72);
  const elevatorGroup = new THREE.Group();
  elevatorGroup.position.set(-4.18, 0, 0.72);

  const elevWoodMat = new THREE.MeshStandardMaterial({ color: 0x5c3820, roughness: 0.55, metalness: 0.08 });
  const elevDoorMat = new THREE.MeshStandardMaterial({ color: 0xb8914a, roughness: 0.28, metalness: 0.78 });
  const elevPanelMat = new THREE.MeshStandardMaterial({ color: 0x262930, roughness: 0.36, metalness: 0.6 });

  // Outer brass archway frame mounted flush against the West wall
  const frameL = new THREE.Mesh(new THREE.BoxGeometry(0.24, 2.45, 0.16), brassMat);
  frameL.position.set(0.06, 1.22, -0.82);
  const frameR = frameL.clone();
  frameR.position.z = 0.82;
  const frameTop = new THREE.Mesh(new THREE.BoxGeometry(0.28, 0.22, 1.82), brassMat);
  frameTop.position.set(0.08, 2.46, 0);
  elevatorGroup.add(frameL, frameR, frameTop);

  // Cozy interior elevator cabin behind the doors (West side: x = -0.05 .. -1.65)
  const cabFloor = new THREE.Mesh(new THREE.BoxGeometry(1.75, 0.16, 1.65), new THREE.MeshStandardMaterial({ color: 0x3b2618, roughness: 0.6 }));
  cabFloor.position.set(-0.82, -0.06, 0);
  const cabCeil = new THREE.Mesh(new THREE.BoxGeometry(1.75, 0.16, 1.65), elevWoodMat);
  cabCeil.position.set(-0.82, 2.44, 0);
  const cabLightPanel = new THREE.Mesh(
    new THREE.BoxGeometry(0.95, 0.06, 0.95),
    new THREE.MeshBasicMaterial({ color: 0xfff0c7 }),
  );
  cabLightPanel.position.set(-0.82, 2.34, 0);
  const cabBack = new THREE.Mesh(new THREE.BoxGeometry(0.14, 2.48, 1.65), elevWoodMat);
  cabBack.position.set(-1.66, 1.22, 0);
  const cabMirror = new THREE.Mesh(
    new THREE.BoxGeometry(0.04, 1.05, 0.96),
    new THREE.MeshStandardMaterial({ color: 0xd9e8f5, roughness: 0.08, metalness: 0.88 }),
  );
  cabMirror.position.set(-1.56, 1.48, 0);
  const cabWallN = new THREE.Mesh(new THREE.BoxGeometry(1.68, 2.48, 0.14), elevWoodMat);
  cabWallN.position.set(-0.82, 1.22, -0.82);
  const cabWallS = cabWallN.clone();
  cabWallS.position.z = 0.82;
  const cabRail = new THREE.Mesh(new THREE.BoxGeometry(0.06, 0.06, 1.25), brassMat);
  cabRail.position.set(-1.46, 0.95, 0);
  elevatorGroup.add(cabFloor, cabCeil, cabLightPanel, cabBack, cabMirror, cabWallN, cabWallS, cabRail);

  // Inner cabin button strip
  const innerBtnPlate = new THREE.Mesh(new THREE.BoxGeometry(0.06, 0.56, 0.24), elevPanelMat);
  innerBtnPlate.position.set(-0.55, 1.25, -0.74);
  elevatorGroup.add(innerBtnPlate);

  // Sliding brushed-brass double doors (animate smoothly apart along Z, proud of wall to avoid z-fighting!)
  const elevatorDoorL = new THREE.Mesh(new THREE.BoxGeometry(0.09, 2.34, 0.78), elevDoorMat);
  elevatorDoorL.position.set(0.04, 1.17, -0.39);
  const elevatorDoorR = new THREE.Mesh(new THREE.BoxGeometry(0.09, 2.34, 0.78), elevDoorMat);
  elevatorDoorR.position.set(0.04, 1.17, 0.39);
  elevatorGroup.add(elevatorDoorL, elevatorDoorR);

  // Outside call button panel with glowing indicator
  const callBox = new THREE.Mesh(new THREE.BoxGeometry(0.1, 0.32, 0.2), elevPanelMat);
  callBox.position.set(0.12, 1.22, 1.04);
  const elevatorCallMat = new THREE.MeshStandardMaterial({
    color: 0xffe48f,
    emissive: 0xffc642,
    emissiveIntensity: 1.4,
    roughness: 0.2,
  });
  const callBtn = new THREE.Mesh(new THREE.SphereGeometry(0.048, 8, 8), elevatorCallMat);
  callBtn.position.set(0.18, 1.22, 1.04);
  elevatorGroup.add(callBox, callBtn);

  // Overhead digital floor display canvas (updates live: 1..5 + ▲/▼!)
  const dispCanvas = document.createElement('canvas');
  dispCanvas.width = 160;
  dispCanvas.height = 64;
  const elevatorDisplayCtx = dispCanvas.getContext('2d');
  const elevatorDisplayTex = new THREE.CanvasTexture(dispCanvas);
  const dispMesh = new THREE.Mesh(
    new THREE.BoxGeometry(0.1, 0.28, 0.68),
    new THREE.MeshBasicMaterial({ map: elevatorDisplayTex }),
  );
  dispMesh.rotation.y = Math.PI / 2;
  dispMesh.position.set(0.2, 2.74, 0);
  // Flip back to thin plate along X facing +X
  dispMesh.geometry.dispose();
  dispMesh.geometry = new THREE.BoxGeometry(0.68, 0.28, 0.08);
  dispMesh.position.set(0.18, 2.74, 0);
  elevatorGroup.add(dispMesh);

  const elevLabel = createWorldLabelSprite('E · ЛИФТ', '#fae3a0');
  elevLabel.position.set(0.22, 3.08, 0);
  elevLabel.scale.set(1.65, 0.42, 1);
  elevatorGroup.add(elevLabel);

  const elevatorCabinLight = !isSoftwareGl ? new THREE.PointLight(0xffebc2, 6, 6, 2) : null;
  if (elevatorCabinLight) {
    elevatorCabinLight.position.set(-0.78, 2.05, 0);
    elevatorGroup.add(elevatorCabinLight);
  }
  group.add(elevatorGroup);

  const setElevatorDoors = (openAmount: number) => {
    const t = Math.max(0, Math.min(1, openAmount));
    const slide = t * 0.72;
    elevatorDoorL.position.z = -0.39 - slide;
    elevatorDoorR.position.z = 0.39 + slide;
  };

  let lastDispKey = '';
  const setElevatorDisplay = (floorNum: number, arrow: 'up' | 'down' | 'none' = 'none') => {
    const key = `${floorNum}_${arrow}`;
    if (key === lastDispKey || !elevatorDisplayCtx) return;
    lastDispKey = key;
    const ctx = elevatorDisplayCtx;
    ctx.fillStyle = '#151210';
    ctx.fillRect(0, 0, 160, 64);
    ctx.strokeStyle = '#d9a84e';
    ctx.lineWidth = 4;
    ctx.strokeRect(2, 2, 156, 60);
    ctx.fillStyle = '#ffd66b';
    ctx.font = 'bold 38px monospace';
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    const glyph = arrow === 'up' ? '▲ ' : arrow === 'down' ? '▼ ' : '';
    ctx.fillText(`${glyph}${floorNum}`, 80, 34);
    elevatorDisplayTex.needsUpdate = true;
  };
  setElevatorDisplay(1, 'none');

  // Separate interior container for Floor 1 furniture (so switching floors hides Floor 1 cleanly)
  const floor1Group = new THREE.Group();
  floor1Group.add(floor, winFrame, winPane, mullV, mullH, doorPivot, doorLabel, workbench, bedGroup, tableGroup, chestGroup, stoveGroup, lampGroup);
  // Move trophy plaques & walls into floor1Group too? Keep outer walls shared for speed, swap floor contents!

  // Helper to build a rich themed upper floor (2..5)
  const makeRoomShell = (floorColor: number, wallColor: number, accentHex: number, title: string, panoramic = false) => {
    const fg = new THREE.Group();
    fg.visible = false;
    const fMesh = new THREE.Mesh(
      new THREE.BoxGeometry(9.0, 0.2, 7.6),
      new THREE.MeshStandardMaterial({ color: floorColor, roughness: 0.72 }),
    );
    fMesh.position.y = -0.1;
    fg.add(fMesh);

    const wTint = new THREE.MeshStandardMaterial({ color: wallColor, roughness: 0.85 });
    const rugM = new THREE.Mesh(
      new THREE.BoxGeometry(3.4, 0.04, 2.3),
      new THREE.MeshStandardMaterial({ color: accentHex, roughness: 0.94 }),
    );
    rugM.position.set(0, 0.025, 0);
    fg.add(rugM);

    // Subtle colored baseboard trim (West side split cleanly around elevator doorway z: -0.06..1.50!)
    for (const [wx, wz, ww, wd] of [
      [0, -3.45, 8.6, 0.14],
      [0, 3.45, 8.6, 0.14],
      [-4.16, -1.78, 0.14, 3.44],
      [-4.16, 2.50, 0.14, 2.00],
      [4.16, 0, 0.14, 7.0],
    ]) {
      const strip = new THREE.Mesh(new THREE.BoxGeometry(ww, 0.26, wd), wTint);
      strip.position.set(wx, 0.13, wz);
      fg.add(strip);
    }

    if (panoramic) {
      const glassMat = new THREE.MeshStandardMaterial({
        color: 0xbce6ff,
        emissive: 0x5ca6e6,
        emissiveIntensity: 0.42,
        transparent: true,
        opacity: 0.35,
        roughness: 0.08,
      });
      const gBack = new THREE.Mesh(new THREE.BoxGeometry(7.8, 2.0, 0.08), glassMat);
      gBack.position.set(0, 1.8, -3.44);
      // Split West panoramic glass cleanly around elevator opening so there is zero glass across the doors
      const gLeftN = new THREE.Mesh(new THREE.BoxGeometry(0.08, 2.0, 2.96), glassMat);
      gLeftN.position.set(-4.14, 1.8, -1.62);
      const gLeftS = new THREE.Mesh(new THREE.BoxGeometry(0.08, 2.0, 1.52), glassMat);
      gLeftS.position.set(-4.14, 1.8, 2.34);
      const gRight = new THREE.Mesh(new THREE.BoxGeometry(0.08, 2.0, 6.2), glassMat);
      gRight.position.set(4.14, 1.8, 0);
      fg.add(gBack, gLeftN, gLeftS, gRight);
    }

    const banner = createWorldLabelSprite(title, '#f7e7c0');
    banner.position.set(0, 2.68, -3.15);
    banner.scale.set(3.2, 0.62, 1);
    fg.add(banner);
    group.add(fg);
    return fg;
  };

  // --- FLOOR 2: KITCHEN & DINING ---
  const floor2Group = makeRoomShell(0x9e6346, 0xc9a37b, 0x733226, '2 ЭТАЖ · КУХНЯ И СТОЛОВАЯ');
  const kStove = new THREE.Group();
  kStove.position.set(-2.9, 0, -2.55);
  const ksBody = new THREE.Mesh(new THREE.BoxGeometry(1.7, 1.0, 1.0), ironMat);
  ksBody.position.y = 0.5;
  const ksPot = new THREE.Mesh(new THREE.CylinderGeometry(0.32, 0.28, 0.36, 10), brassMat);
  ksPot.position.set(-0.32, 1.18, 0);
  const ksSoup = new THREE.Mesh(new THREE.CircleGeometry(0.27, 10), new THREE.MeshBasicMaterial({ color: 0xf5b849 }));
  ksSoup.rotation.x = -Math.PI / 2;
  ksSoup.position.set(-0.32, 1.37, 0);
  const ksGlow = new THREE.Mesh(new THREE.BoxGeometry(0.55, 0.32, 0.08), new THREE.MeshBasicMaterial({ color: 0xff8c2b }));
  ksGlow.position.set(0.35, 0.52, 0.52);
  kStove.add(ksBody, ksPot, ksSoup, ksGlow);
  floor2Group.add(kStove);

  const kFridge = new THREE.Mesh(new THREE.BoxGeometry(1.0, 2.25, 0.9), new THREE.MeshStandardMaterial({ color: 0xdce8eb, roughness: 0.3 }));
  kFridge.position.set(-1.1, 1.12, -2.7);
  floor2Group.add(kFridge);

  const kSink = new THREE.Group();
  kSink.position.set(0.7, 0, -2.65);
  const sinkBase = new THREE.Mesh(new THREE.BoxGeometry(1.6, 0.92, 0.92), new THREE.MeshStandardMaterial({ color: 0xa68968, roughness: 0.7 }));
  sinkBase.position.y = 0.46;
  const sinkWater = new THREE.Mesh(new THREE.BoxGeometry(0.85, 0.05, 0.55), new THREE.MeshStandardMaterial({ color: 0x5cc4f5, roughness: 0.1 }));
  sinkWater.position.y = 0.94;
  kSink.add(sinkBase, sinkWater);
  floor2Group.add(kSink);

  const kSamovar = new THREE.Mesh(new THREE.CylinderGeometry(0.24, 0.28, 0.65, 10), brassMat);
  kSamovar.position.set(2.35, 1.24, -2.55);
  const kSamBase = new THREE.Mesh(new THREE.BoxGeometry(0.9, 0.9, 0.9), beamMat);
  kSamBase.position.set(2.35, 0.45, -2.55);
  floor2Group.add(kSamBase, kSamovar);

  const kDining = new THREE.Group();
  kDining.position.set(0.2, 0, 0.4);
  const kdTop = new THREE.Mesh(new THREE.BoxGeometry(2.6, 0.12, 1.4), new THREE.MeshStandardMaterial({ color: 0xb57c4a, roughness: 0.65 }));
  kdTop.position.y = 0.82;
  kDining.add(kdTop);
  for (const [lx, lz] of [[-1.1, -0.55], [1.1, -0.55], [-1.1, 0.55], [1.1, 0.55]]) {
    const leg = new THREE.Mesh(new THREE.BoxGeometry(0.12, 0.8, 0.12), beamMat);
    leg.position.set(lx, 0.4, lz);
    kDining.add(leg);
  }
  floor2Group.add(kDining);

  const kCupboard = new THREE.Mesh(new THREE.BoxGeometry(1.0, 2.2, 2.2), new THREE.MeshStandardMaterial({ color: 0x734a2c, roughness: 0.8 }));
  kCupboard.position.set(3.55, 1.1, 0.2);
  floor2Group.add(kCupboard);

  // --- FLOOR 3: WORKSHOP & TROPHY MUSEUM ---
  const floor3Group = makeRoomShell(0x454d59, 0x62738a, 0x26415c, '3 ЭТАЖ · МАСТЕРСКАЯ И МУЗЕЙ');
  const mBench = new THREE.Mesh(new THREE.BoxGeometry(2.2, 0.92, 1.05), new THREE.MeshStandardMaterial({ color: 0x875f39, roughness: 0.78 }));
  mBench.position.set(-2.6, 0.46, -2.4);
  floor3Group.add(mBench);

  const mRodRack = new THREE.Group();
  mRodRack.position.set(3.45, 0, -1.8);
  const rackBase = new THREE.Mesh(new THREE.BoxGeometry(0.65, 1.75, 2.0), beamMat);
  rackBase.position.y = 0.88;
  mRodRack.add(rackBase);
  for (let i = 0; i < 4; i++) {
    const rodC = new THREE.Mesh(
      new THREE.CylinderGeometry(0.03, 0.05, 2.4, 6),
      new THREE.MeshStandardMaterial({ color: [0xe6a145, 0x5cc4f5, 0x68d483, 0xe86e5f][i] }),
    );
    rodC.position.set(-0.34, 1.25, -0.65 + i * 0.42);
    mRodRack.add(rodC);
  }
  floor3Group.add(mRodRack);

  const mAnvil = new THREE.Mesh(new THREE.BoxGeometry(0.75, 0.68, 0.48), ironMat);
  mAnvil.position.set(-1.35, 0.34, 1.55);
  floor3Group.add(mAnvil);

  // Glowing Turquoise Aquarium with swimming fish!
  const mAquarium = new THREE.Group();
  mAquarium.position.set(0.25, 0, -2.55);
  const aqStand = new THREE.Mesh(new THREE.BoxGeometry(3.2, 0.95, 1.0), beamMat);
  aqStand.position.y = 0.47;
  const aqGlass = new THREE.Mesh(
    new THREE.BoxGeometry(3.0, 1.35, 0.88),
    new THREE.MeshStandardMaterial({
      color: 0x38b6f5,
      emissive: 0x1e88c9,
      emissiveIntensity: 0.65,
      transparent: true,
      opacity: 0.72,
      roughness: 0.1,
    }),
  );
  aqGlass.position.y = 1.62;
  mAquarium.add(aqStand, aqGlass);
  const aquariumFish: THREE.Mesh[] = [];
  for (let i = 0; i < 4; i++) {
    const af = new THREE.Mesh(
      new THREE.BoxGeometry(0.32, 0.16, 0.1),
      new THREE.MeshBasicMaterial({ color: [0xffa94d, 0xffe066, 0xff7070, 0xa8f5d2][i] }),
    );
    af.position.set(-0.9 + i * 0.6, 1.35 + (i % 2) * 0.4, 0);
    mAquarium.add(af);
    aquariumFish.push(af);
  }
  floor3Group.add(mAquarium);

  const mTrophyCase = new THREE.Mesh(new THREE.BoxGeometry(2.0, 1.85, 0.8), new THREE.MeshStandardMaterial({ color: 0x5c4632, roughness: 0.5 }));
  mTrophyCase.position.set(2.4, 0.92, 1.35);
  floor3Group.add(mTrophyCase);

  const mBlueprints = new THREE.Mesh(new THREE.BoxGeometry(2.0, 1.25, 0.08), new THREE.MeshStandardMaterial({ color: 0x2a5c99, emissive: 0x163863, emissiveIntensity: 0.4 }));
  mBlueprints.position.set(-4.12, 1.65, -1.45);
  mBlueprints.rotation.y = Math.PI / 2;
  floor3Group.add(mBlueprints);

  // --- FLOOR 4: SPA, SAUNA & GYM ---
  const floor4Group = makeRoomShell(0x9e7147, 0xcca174, 0x2f6b58, '4 ЭТАЖ · БАНЯ, СПА И СПОРТЗАЛ');
  const sSauna = new THREE.Group();
  sSauna.position.set(-2.7, 0, -2.1);
  const saunaBench = new THREE.Mesh(new THREE.BoxGeometry(2.4, 0.55, 1.3), new THREE.MeshStandardMaterial({ color: 0xc9965d, roughness: 0.85 }));
  saunaBench.position.y = 0.27;
  const saunaStones = new THREE.Mesh(new THREE.CylinderGeometry(0.42, 0.46, 0.72, 8), new THREE.MeshStandardMaterial({ color: 0x52504d, emissive: 0xff5a1a, emissiveIntensity: 0.45 }));
  saunaStones.position.set(1.5, 0.36, -0.35);
  sSauna.add(saunaBench, saunaStones);
  floor4Group.add(sSauna);

  const sHotTub = new THREE.Group();
  sHotTub.position.set(1.9, 0, -1.9);
  const tubRim = new THREE.Mesh(new THREE.CylinderGeometry(1.35, 1.45, 0.85, 16), beamMat);
  tubRim.position.y = 0.42;
  const tubWater = new THREE.Mesh(
    new THREE.CircleGeometry(1.2, 16),
    new THREE.MeshStandardMaterial({ color: 0x45d6d9, emissive: 0x1a8f94, emissiveIntensity: 0.55, roughness: 0.08 }),
  );
  tubWater.rotation.x = -Math.PI / 2;
  tubWater.position.y = 0.86;
  sHotTub.add(tubRim, tubWater);
  floor4Group.add(sHotTub);

  const sTreadmill = new THREE.Group();
  sTreadmill.position.set(-0.75, 0, 1.55);
  const tmDeck = new THREE.Mesh(new THREE.BoxGeometry(1.0, 0.18, 2.0), ironMat);
  tmDeck.position.y = 0.12;
  const tmBar = new THREE.Mesh(new THREE.BoxGeometry(0.95, 1.25, 0.16), ironMat);
  tmBar.position.set(0, 0.75, -0.86);
  sTreadmill.add(tmDeck, tmBar);
  floor4Group.add(sTreadmill);

  const sLounge = new THREE.Mesh(new THREE.BoxGeometry(1.2, 0.62, 1.85), new THREE.MeshStandardMaterial({ color: 0xd9ccb8, roughness: 0.9 }));
  sLounge.position.set(1.2, 0.31, 1.25);
  floor4Group.add(sLounge);

  const sAroma = new THREE.Mesh(new THREE.SphereGeometry(0.24, 10, 10), new THREE.MeshStandardMaterial({ color: 0xffe49e, emissive: 0xffa838, emissiveIntensity: 1.8 }));
  sAroma.position.set(0, 1.35, 0);
  floor4Group.add(sAroma);

  const sBookshelf = new THREE.Mesh(new THREE.BoxGeometry(0.65, 2.35, 2.1), new THREE.MeshStandardMaterial({ color: 0x694226, roughness: 0.85 }));
  sBookshelf.position.set(3.6, 1.18, 1.15);
  floor4Group.add(sBookshelf);

  // --- FLOOR 5: PANORAMIC CHILL LOUNGE & OBSERVATORY (ALWAYS cozy & inviting!) ---
  const floor5Group = makeRoomShell(0x3a4252, 0x7392b8, 0x5c3659, '5 ЭТАЖ · ЧИЛЛ-ЗОНА И ОБСЕРВАТОРИЯ', true);
  const sofaPos = new THREE.Vector3(0.15, 0, 0.75);

  const pTelescope = new THREE.Group();
  pTelescope.position.set(-1.5, 0, -2.15);
  const telStand = new THREE.Mesh(new THREE.CylinderGeometry(0.08, 0.45, 1.35, 6), ironMat);
  telStand.position.y = 0.68;
  const telTube = new THREE.Mesh(new THREE.CylinderGeometry(0.16, 0.24, 1.85, 10), brassMat);
  telTube.position.set(0, 1.55, -0.35);
  telTube.rotation.x = 1.05;
  pTelescope.add(telStand, telTube);
  floor5Group.add(pTelescope);

  const pBarometer = new THREE.Mesh(new THREE.CylinderGeometry(0.42, 0.42, 0.14, 14), brassMat);
  pBarometer.rotation.x = Math.PI / 2;
  pBarometer.position.set(2.1, 1.7, -3.35);
  floor5Group.add(pBarometer);

  // Plush always-present L-shaped Chill Sofa facing panoramic window!
  const chillLounge = new THREE.Group();
  chillLounge.position.copy(sofaPos);
  const sofaBaseMat = new THREE.MeshStandardMaterial({ color: 0x614478, roughness: 0.88 });
  const cushionMat = new THREE.MeshStandardMaterial({ color: 0xf0dfcc, roughness: 0.9 });
  const pillowWarmMat = new THREE.MeshStandardMaterial({ color: 0xe89b5a, roughness: 0.85 });
  const pillowTealMat = new THREE.MeshStandardMaterial({ color: 0x5ca8ad, roughness: 0.85 });
  const sofaSeat = new THREE.Mesh(new THREE.BoxGeometry(3.2, 0.42, 1.05), sofaBaseMat);
  sofaSeat.position.set(0, 0.34, 0);
  const sofaBack = new THREE.Mesh(new THREE.BoxGeometry(3.2, 0.72, 0.26), sofaBaseMat);
  sofaBack.position.set(0, 0.78, 0.44);
  const sofaArmL = new THREE.Mesh(new THREE.BoxGeometry(0.28, 0.56, 1.08), sofaBaseMat);
  sofaArmL.position.set(-1.52, 0.62, 0);
  const sofaArmR = sofaArmL.clone();
  sofaArmR.position.x = 1.52;
  // L-wing extending toward panoramic window
  const sofaWing = new THREE.Mesh(new THREE.BoxGeometry(0.95, 0.42, 1.45), sofaBaseMat);
  sofaWing.position.set(1.12, 0.34, -0.95);
  for (const [lx, lz] of [[-1.4, -0.4], [1.4, -0.4], [-1.4, 0.4], [1.4, 0.4], [1.4, -1.55]]) {
    const leg = new THREE.Mesh(new THREE.CylinderGeometry(0.05, 0.04, 0.18, 6), beamMat);
    leg.position.set(lx, 0.09, lz);
    chillLounge.add(leg);
  }
  const c1 = new THREE.Mesh(new THREE.BoxGeometry(0.88, 0.14, 0.82), cushionMat);
  c1.position.set(-0.92, 0.56, -0.05);
  const c2 = c1.clone();
  c2.position.x = 0;
  const c3 = c1.clone();
  c3.position.x = 0.92;
  const p1 = new THREE.Mesh(new THREE.BoxGeometry(0.42, 0.38, 0.16), pillowWarmMat);
  p1.position.set(-1.05, 0.8, 0.22);
  p1.rotation.z = 0.18;
  const p2 = new THREE.Mesh(new THREE.BoxGeometry(0.42, 0.38, 0.16), pillowTealMat);
  p2.position.set(1.0, 0.8, 0.22);
  p2.rotation.z = -0.15;
  const p3 = new THREE.Mesh(new THREE.BoxGeometry(0.36, 0.32, 0.16), pillowWarmMat);
  p3.position.set(0.0, 0.78, 0.24);
  const chillLabel = createWorldLabelSprite('E · СЕСТЬ ОТДОХНУТЬ (+РАДОСТЬ)', '#ffe3a8');
  chillLabel.position.set(0, 1.55, 0.1);
  chillLabel.scale.set(2.8, 0.58, 1);
  chillLounge.add(sofaSeat, sofaBack, sofaArmL, sofaArmR, sofaWing, c1, c2, c3, p1, p2, p3, chillLabel);
  floor5Group.add(chillLounge);

  // Oak coffee table with two warm mugs & glowing candle directly in front of the sofa
  const coffeeTable = new THREE.Group();
  coffeeTable.position.set(-0.15, 0, -0.82);
  const ctTop = new THREE.Mesh(new THREE.BoxGeometry(1.55, 0.1, 0.82), new THREE.MeshStandardMaterial({ color: 0xa67446, roughness: 0.55 }));
  ctTop.position.y = 0.48;
  for (const [lx, lz] of [[-0.65, -0.32], [0.65, -0.32], [-0.65, 0.32], [0.65, 0.32]]) {
    const leg = new THREE.Mesh(new THREE.CylinderGeometry(0.04, 0.035, 0.46, 6), beamMat);
    leg.position.set(lx, 0.23, lz);
    coffeeTable.add(leg);
  }
  const mugA = new THREE.Mesh(new THREE.CylinderGeometry(0.07, 0.06, 0.14, 8), new THREE.MeshStandardMaterial({ color: 0xf7efe4, roughness: 0.35 }));
  mugA.position.set(-0.35, 0.6, 0.08);
  const mugB = new THREE.Mesh(new THREE.CylinderGeometry(0.07, 0.06, 0.14, 8), new THREE.MeshStandardMaterial({ color: 0xe38b59, roughness: 0.35 }));
  mugB.position.set(0.32, 0.6, -0.05);
  const candle = new THREE.Mesh(new THREE.CylinderGeometry(0.06, 0.065, 0.16, 8), new THREE.MeshStandardMaterial({ color: 0xfff5d6, emissive: 0xffd27a, emissiveIntensity: 0.5 }));
  candle.position.set(0, 0.61, 0.02);
  const candleFlame = new THREE.Mesh(new THREE.ConeGeometry(0.035, 0.1, 5), new THREE.MeshBasicMaterial({ color: 0xffd966 }));
  candleFlame.position.set(0, 0.74, 0.02);
  coffeeTable.add(ctTop, mugA, mugB, candle, candleFlame);
  floor5Group.add(coffeeTable);

  // Standing warm floor lamp next to sofa (east side so elevator entrance stays clear!)
  const floorLamp = new THREE.Group();
  floorLamp.position.set(2.1, 0, 0.75);
  const flBase = new THREE.Mesh(new THREE.CylinderGeometry(0.28, 0.32, 0.08, 10), ironMat);
  flBase.position.y = 0.04;
  const flPole = new THREE.Mesh(new THREE.CylinderGeometry(0.035, 0.035, 1.85, 6), brassMat);
  flPole.position.y = 0.96;
  const flShade = new THREE.Mesh(
    new THREE.CylinderGeometry(0.22, 0.38, 0.42, 10, 1, true),
    new THREE.MeshStandardMaterial({ color: 0xffe6b8, emissive: 0xffc66b, emissiveIntensity: 1.5, side: THREE.DoubleSide }),
  );
  flShade.position.y = 1.92;
  floorLamp.add(flBase, flPole, flShade);
  floor5Group.add(floorLamp);

  // Two cozy potted palms in corners
  const makePalm = (px: number, pz: number) => {
    const pg = new THREE.Group();
    pg.position.set(px, 0, pz);
    const pot = new THREE.Mesh(new THREE.CylinderGeometry(0.26, 0.2, 0.48, 8), new THREE.MeshStandardMaterial({ color: 0xb56643, roughness: 0.85 }));
    pot.position.y = 0.24;
    const stem = new THREE.Mesh(new THREE.CylinderGeometry(0.045, 0.06, 0.95, 6), beamMat);
    stem.position.y = 0.78;
    pg.add(pot, stem);
    const leafMat = new THREE.MeshStandardMaterial({ color: 0x4ca364, roughness: 0.75 });
    for (let i = 0; i < 5; i++) {
      const a = (i / 5) * Math.PI * 2;
      const frond = new THREE.Mesh(new THREE.ConeGeometry(0.18, 0.85, 4), leafMat);
      frond.position.set(Math.cos(a) * 0.26, 1.32, Math.sin(a) * 0.26);
      frond.rotation.z = -Math.cos(a) * 0.85;
      frond.rotation.x = Math.sin(a) * 0.85;
      pg.add(frond);
    }
    return pg;
  };
  floor5Group.add(makePalm(-3.45, -2.75), makePalm(3.45, -2.75));

  // Cozy vinyl player & warm bookshelf on Floor 5
  const vinylStand = new THREE.Group();
  vinylStand.position.set(3.25, 0, 1.55);
  const vsCab = new THREE.Mesh(new THREE.BoxGeometry(0.95, 0.75, 1.35), new THREE.MeshStandardMaterial({ color: 0x6b4528, roughness: 0.78 }));
  vsCab.position.y = 0.38;
  const vsDisk = new THREE.Mesh(new THREE.CylinderGeometry(0.28, 0.28, 0.04, 14), ironMat);
  vsDisk.position.set(0, 0.8, 0);
  const vsLabel = new THREE.Mesh(new THREE.CylinderGeometry(0.09, 0.09, 0.05, 10), new THREE.MeshBasicMaterial({ color: 0xe87354 }));
  vsLabel.position.set(0, 0.81, 0);
  vinylStand.add(vsCab, vsDisk, vsLabel);
  floor5Group.add(vinylStand);

  // Optional upgraded sofa extra pillows / footstool (bound to hasPanoramaSofa)
  const pSofa = new THREE.Group();
  const pouf = new THREE.Mesh(new THREE.CylinderGeometry(0.38, 0.35, 0.32, 12), pillowWarmMat);
  pouf.position.set(-1.35, 0.16, -0.75);
  pSofa.add(pouf);
  floor5Group.add(pSofa);

  const pJuiceBar = new THREE.Group();
  pJuiceBar.position.set(2.65, 0, -0.95);
  const jbBase = new THREE.Mesh(new THREE.BoxGeometry(1.4, 1.05, 2.2), new THREE.MeshStandardMaterial({ color: 0x262133, roughness: 0.4 }));
  jbBase.position.y = 0.52;
  const jbNeon = new THREE.Mesh(new THREE.BoxGeometry(1.44, 0.12, 2.24), new THREE.MeshBasicMaterial({ color: 0xff78a5 }));
  jbNeon.position.y = 1.02;
  pJuiceBar.add(jbBase, jbNeon);
  floor5Group.add(pJuiceBar);

  const pRadio = new THREE.Mesh(new THREE.BoxGeometry(0.75, 0.48, 0.42), new THREE.MeshStandardMaterial({ color: 0xb87639, roughness: 0.6 }));
  pRadio.position.set(-3.15, 0.9, -1.55);
  const pRadioStand = new THREE.Mesh(new THREE.BoxGeometry(0.85, 0.65, 0.52), beamMat);
  pRadioStand.position.set(-3.15, 0.32, -1.55);
  floor5Group.add(pRadioStand, pRadio);

  const pChandelier = new THREE.Mesh(
    new THREE.OctahedronGeometry(0.45, 0),
    new THREE.MeshStandardMaterial({ color: 0xfff0b0, emissive: 0xffc94d, emissiveIntensity: 2.2, metalness: 0.7, roughness: 0.15 }),
  );
  pChandelier.position.set(0, 2.45, 0);
  floor5Group.add(pChandelier);

  group.add(floor1Group);
  const floorGroups = [floor1Group, floor2Group, floor3Group, floor4Group, floor5Group];

  const syncStairs = (floors: number) => {
    // Show elevator frame on all finished houses (ready for floors 2–5!)
    elevatorGroup.visible = floors >= 1;
  };

  const setActiveFloor = (floorNum: number) => {
    const idx = Math.max(0, Math.min(4, floorNum - 1));
    for (let i = 0; i < floorGroups.length; i++) {
      floorGroups[i].visible = i === idx;
    }
    for (const pm of trophyMeshes) {
      if (pm.parent) pm.parent.visible = idx === 0;
    }
    if (fireLight) fireLight.visible = idx === 0 && stoveGroup.visible;
    if (lampLight) lampLight.visible = idx === 0 ? lampGroup.visible : true;
  };

  const syncHouseState = (house: HouseState, trophyColors: string[], isNight: boolean) => {
    syncStairs(house.floors ?? 1);
    bedGroup.visible = house.hasBed;
    tableGroup.visible = house.hasTable;
    chestGroup.visible = house.hasChest;
    stoveGroup.visible = house.hasStove;
    lampGroup.visible = house.hasLamp;
    ceilingGroup.visible = house.stage === 2;
    if (fireLight) fireLight.visible = house.hasStove && floor1Group.visible;
    if (lampLight) lampLight.visible = floor1Group.visible ? house.hasLamp : true;

    // Floor 2
    kStove.visible = Boolean(house.hasKitchenStove);
    kFridge.visible = Boolean(house.hasFridge);
    kSink.visible = Boolean(house.hasSink);
    kSamovar.visible = Boolean(house.hasSamovar);
    kSamBase.visible = Boolean(house.hasSamovar);
    kDining.visible = Boolean(house.hasDiningSet);
    kCupboard.visible = Boolean(house.hasCupboard);

    // Floor 3
    mBench.visible = Boolean(house.hasMasterBench);
    mRodRack.visible = Boolean(house.hasRodRack);
    mAnvil.visible = Boolean(house.hasAnvil);
    mAquarium.visible = Boolean(house.hasAquarium);
    mTrophyCase.visible = Boolean(house.hasTrophyCase);
    mBlueprints.visible = Boolean(house.hasBlueprints);

    // Floor 4
    sSauna.visible = Boolean(house.hasSauna);
    sHotTub.visible = Boolean(house.hasHotTub);
    sTreadmill.visible = Boolean(house.hasTreadmill);
    sLounge.visible = Boolean(house.hasLoungeChair);
    sAroma.visible = Boolean(house.hasAromaLamp);
    sBookshelf.visible = Boolean(house.hasBookshelf);

    // Floor 5
    pTelescope.visible = Boolean(house.hasTelescope);
    pBarometer.visible = Boolean(house.hasBarometer);
    pSofa.visible = Boolean(house.hasPanoramaSofa);
    pJuiceBar.visible = Boolean(house.hasJuiceBar);
    pRadio.visible = Boolean(house.hasRadio);
    pRadioStand.visible = Boolean(house.hasRadio);
    pChandelier.visible = Boolean(house.hasChandelier);

    windowMat.color.setHex(isNight ? 0x1b2b4a : 0xcbe8ff);
    windowMat.emissive.setHex(isNight ? 0x0f1a33 : 0x8fc4f0);
    windowMat.emissiveIntensity = isNight ? 0.35 : 0.75;

    for (let i = 0; i < trophyMeshes.length; i++) {
      const m = trophyMeshes[i];
      if (i < trophyColors.length) {
        m.visible = true;
        (m.material as THREE.MeshStandardMaterial).color.set(trophyColors[i]);
      } else {
        m.visible = false;
      }
    }
  };

  return {
    group,
    origin: HOUSE_INTERIOR_OFFSET.clone(),
    bedGroup,
    tableGroup,
    chestGroup,
    stoveGroup,
    lampGroup,
    ceilingGroup,
    doorPivot,
    windowMat,
    fireLight,
    lampLight,
    stoveFlames,
    trophyMeshes,
    bedPos: new THREE.Vector3(-2.65, 0, -2.05),
    doorPos: new THREE.Vector3(0, 0, 3.15),
    workbenchPos: new THREE.Vector3(3.25, 0, 1.35),
    elevatorPos,
    sofaPos,
    elevatorGroup,
    elevatorDoorL,
    elevatorDoorR,
    elevatorCallMat,
    elevatorDisplayCtx,
    elevatorDisplayTex,
    elevatorCabinLight,
    setElevatorDoors,
    setElevatorDisplay,
    floorGroups,
    aquariumFish,
    setActiveFloor,
    syncStairs,
    syncHouseState,
  };
}
