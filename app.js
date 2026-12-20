import * as THREE from './assets/vendor/three.module.min.js';
import { OrbitControls } from './assets/vendor/OrbitControls.js';

const canvas = document.getElementById('stage');
const loadingEl = document.getElementById('loading');
const compassNeedle = document.getElementById('compassNeedle');

const renderer = new THREE.WebGLRenderer({ canvas, antialias: true, powerPreference: 'high-performance' });
renderer.setPixelRatio(Math.min(window.devicePixelRatio || 1, 2));
renderer.setSize(window.innerWidth, window.innerHeight);
renderer.shadowMap.enabled = true;
renderer.shadowMap.type = THREE.PCFSoftShadowMap;
renderer.toneMapping = THREE.ACESFilmicToneMapping;
renderer.toneMappingExposure = 1.12;
renderer.outputColorSpace = THREE.SRGBColorSpace;

const scene = new THREE.Scene();
const DAY_BG = new THREE.Color(0xeae6dc);
const DUSK_BG = new THREE.Color(0x1d1c2b);
scene.background = DAY_BG.clone();
scene.fog = new THREE.FogExp2(0xeae6dc, 0.0005);

const camera = new THREE.PerspectiveCamera(34, window.innerWidth / window.innerHeight, 1, 1800);
const controls = new OrbitControls(camera, renderer.domElement);
controls.enableDamping = true;
controls.dampingFactor = 0.08;
controls.maxPolarAngle = Math.PI * 0.465;
controls.minPolarAngle = 0.08;
controls.minDistance = 26;
controls.maxDistance = 560;
controls.screenSpacePanning = false;

// Lighting
const hemiLight = new THREE.HemisphereLight(0xdfecff, 0x6f7763, 0.88);
scene.add(hemiLight);

const sunLight = new THREE.DirectionalLight(0xfff7e6, 2.2);
sunLight.position.set(165, 215, 130);
sunLight.castShadow = true;
sunLight.shadow.mapSize.set(2048, 2048);
sunLight.shadow.camera.left = -210;
sunLight.shadow.camera.right = 210;
sunLight.shadow.camera.top = 210;
sunLight.shadow.camera.bottom = -210;
sunLight.shadow.camera.near = 20;
sunLight.shadow.camera.far = 700;
sunLight.shadow.bias = -0.00045;
sunLight.shadow.normalBias = 0.04;
scene.add(sunLight);

const fillLight = new THREE.DirectionalLight(0xc0d6f5, 0.48);
fillLight.position.set(-140, 95, -130);
scene.add(fillLight);

const duskLightsGroup = new THREE.Group();
duskLightsGroup.visible = false;
scene.add(duskLightsGroup);

const worldGroup = new THREE.Group();
scene.add(worldGroup);
const objects3DGroup = new THREE.Group();
worldGroup.add(objects3DGroup);

let parkData = null;
let waterMat = null;
let skirtMat = null;
let koiMesh = null;
let koiData = [];
let fountainMeshes = [];
let windowMats = [];
let currentLight = 'day';
let currentMode = '3d';
let flyAnim = null;

const VIEWS = {
  geral:   { target: [-8, 3, 18],     pos: [-185, 165, 225] },
  lago:    { target: [16, 2, 82],     pos: [-52, 52, 168] },
  portal:  { target: [-116, 5, -35],  pos: [-182, 46, 24] },
  ginasio: { target: [42, 8, -72],    pos: [-65, 115, 65] },
  topo:    { target: [0, 4, 0],       pos: [0, 430, 32] },
};

function setView(name, instant = false) {
  const v = VIEWS[name] || VIEWS.geral;
  document.querySelectorAll('.views .btn').forEach(b => b.classList.toggle('active', b.dataset.view === name));
  if (instant) {
    camera.position.set(...v.pos);
    controls.target.set(...v.target);
    controls.update();
    flyAnim = null;
    return;
  }
  flyAnim = {
    t: 0, dur: 0.75,
    p0: camera.position.clone(), p1: new THREE.Vector3(...v.pos),
    t0: controls.target.clone(), t1: new THREE.Vector3(...v.target),
  };
}
controls.addEventListener('start', () => { flyAnim = null; });

function pointInRing(x, y, ring) {
  let inside = false;
  for (let i = 0, j = ring.length - 1; i < ring.length; j = i++) {
    const xi = ring[i][0], yi = ring[i][1];
    const xj = ring[j][0], yj = ring[j][1];
    if (((yi > y) !== (yj > y)) && (x < (xj - xi) * (y - yi) / (yj - yi + 1e-12) + xi)) {
      inside = !inside;
    }
  }
  return inside;
}

function findWaterPolyIndex(x, y, waterPolys) {
  for (let p = 0; p < waterPolys.length; p++) {
    const poly = waterPolys[p];
    if (pointInRing(x, y, poly[0])) {
      let inHole = false;
      for (let h = 1; h < poly.length; h++) {
        if (pointInRing(x, y, poly[h])) { inHole = true; break; }
      }
      if (!inHole) return p;
    }
  }
  return -1;
}

function makeGetZ(data) {
  const N = data.dem_n;
  const hw = data.half_w;
  const hh = data.half_h;
  const grid = data.dem_cm;
  return function getZ(x, y) {
    const u = THREE.MathUtils.clamp((x + hw) / (2 * hw), 0, 1) * (N - 1);
    const v = THREE.MathUtils.clamp((hh - y) / (2 * hh), 0, 1) * (N - 1);
    const c0 = Math.floor(u), c1 = Math.min(N - 1, c0 + 1);
    const r0 = Math.floor(v), r1 = Math.min(N - 1, r0 + 1);
    const fu = u - c0, fv = v - r0;
    const z00 = grid[r0][c0], z10 = grid[r0][c1];
    const z01 = grid[r1][c0], z11 = grid[r1][c1];
    const z0 = z00 + (z10 - z00) * fu;
    const z1 = z01 + (z11 - z01) * fu;
    return (z0 + (z1 - z0) * fv) * 0.01;
  };
}

function loadTex(url, srgb = true, repeat = 1) {
  return new Promise((resolve, reject) => {
    new THREE.TextureLoader().load(url, (tex) => {
      if (srgb) tex.colorSpace = THREE.SRGBColorSpace;
      tex.anisotropy = Math.min(8, renderer.capabilities.getMaxAnisotropy());
      if (repeat !== 1) {
        tex.wrapS = tex.wrapT = THREE.RepeatWrapping;
        tex.repeat.set(repeat, repeat);
      }
      resolve(tex);
    }, undefined, reject);
  });
}

// Compute each lake's own natural elevation from its shoreline perimeter DEM
function computeLakeLevels(data, getZ) {
  return data.water.map((poly) => {
    const zs = poly[0].map(pt => getZ(pt[0], pt[1])).sort((a, b) => a - b);
    const p25 = zs[Math.floor(zs.length * 0.25)] || 0;
    return p25 - 0.08;
  });
}

function buildTerrain(data, lakeLevels, orthoTex, bumpTex) {
  const N = data.dem_n;
  const W = data.half_w * 2;
  const H = data.half_h * 2;
  const geo = new THREE.PlaneGeometry(W, H, N - 1, N - 1);
  geo.rotateX(-Math.PI / 2);
  const pos = geo.attributes.position;

  for (let r = 0; r < N; r++) {
    for (let c = 0; c < N; c++) {
      const idx = r * N + c;
      const x = pos.getX(idx);
      const z3 = pos.getZ(idx);
      const yPark = -z3;
      let elev = data.dem_cm[r][c] * 0.01;
      const wIdx = findWaterPolyIndex(x, yPark, data.water);
      if (wIdx >= 0) {
        // Gently depress lakebed 0.35m below THAT lake's own water surface (no artificial cliffs!)
        elev = Math.min(elev, lakeLevels[wIdx] - 0.35);
      }
      pos.setY(idx, elev);
    }
  }
  geo.computeVertexNormals();

  const mat = new THREE.MeshStandardMaterial({
    map: orthoTex,
    bumpMap: bumpTex,
    bumpScale: 0.22,
    roughness: 0.90,
    metalness: 0.0,
  });
  const mesh = new THREE.Mesh(geo, mat);
  mesh.receiveShadow = true;
  worldGroup.add(mesh);

  // Clean architectural limestone/earth cutaway skirt
  const baseY = -17;
  const skirtVerts = [];
  const addWall = (indices) => {
    for (let i = 0; i < indices.length - 1; i++) {
      const a = indices[i], b = indices[i + 1];
      const ax = pos.getX(a), ay = pos.getY(a), az = pos.getZ(a);
      const bx = pos.getX(b), by = pos.getY(b), bz = pos.getZ(b);
      skirtVerts.push(ax, ay, az, bx, by, bz, bx, baseY, bz);
      skirtVerts.push(ax, ay, az, bx, baseY, bz, ax, baseY, az);
    }
  };
  const topEdge = [], botEdge = [], leftEdge = [], rightEdge = [];
  for (let c = 0; c < N; c++) { topEdge.push(c); botEdge.push((N - 1) * N + (N - 1 - c)); }
  for (let r = 0; r < N; r++) { rightEdge.push(r * N + (N - 1)); leftEdge.push((N - 1 - r) * N); }
  addWall(topEdge); addWall(rightEdge); addWall(botEdge); addWall(leftEdge);

  const skirtGeo = new THREE.BufferGeometry();
  skirtGeo.setAttribute('position', new THREE.Float32BufferAttribute(skirtVerts, 3));
  skirtGeo.computeVertexNormals();
  skirtMat = new THREE.MeshStandardMaterial({
    color: 0x8f887b, roughness: 0.92, metalness: 0.0, side: THREE.DoubleSide
  });
  worldGroup.add(new THREE.Mesh(skirtGeo, skirtMat));
}

function buildWater(data, lakeLevels) {
  waterMat = new THREE.ShaderMaterial({
    transparent: true,
    depthWrite: false,
    uniforms: {
      uTime: { value: 0 },
      uSunDir: { value: new THREE.Vector3(0.55, 0.72, 0.42).normalize() },
      uDeepCol: { value: new THREE.Color(0x1565a8) },
      uShallowCol: { value: new THREE.Color(0x4fc3f7) },
      uSkyCol: { value: new THREE.Color(0xcfe8ff) },
      uSunCol: { value: new THREE.Color(0xfff4d6) },
    },
    vertexShader: `
      varying vec3 vWorldPos;
      void main() {
        vec4 wp = modelMatrix * vec4(position, 1.0);
        vWorldPos = wp.xyz;
        gl_Position = projectionMatrix * viewMatrix * wp;
      }
    `,
    fragmentShader: `
      uniform float uTime;
      uniform vec3 uSunDir;
      uniform vec3 uDeepCol;
      uniform vec3 uShallowCol;
      uniform vec3 uSkyCol;
      uniform vec3 uSunCol;
      varying vec3 vWorldPos;

      void main() {
        vec2 p = vWorldPos.xz * 0.44;
        float t = uTime * 0.85;
        float w1 = sin(p.x * 1.3 + t) * cos(p.y * 1.1 - t * 0.8);
        float w2 = sin((p.x + p.y) * 2.1 - t * 1.25) * 0.5;
        float w3 = cos((p.x * 1.7 - p.y * 2.3) + t * 1.5) * 0.35;
        float ripple = (w1 + w2 + w3) * 0.035;

        vec3 N = normalize(vec3(
          cos(p.x * 1.3 + t) * 0.08 + cos((p.x + p.y) * 2.1 - t * 1.25) * 0.05,
          1.0,
          -sin(p.y * 1.1 - t * 0.8) * 0.08 + sin((p.x * 1.7 - p.y * 2.3) + t * 1.5) * 0.05
        ));
        vec3 V = normalize(cameraPosition - vWorldPos);
        float fresnel = pow(1.0 - max(dot(N, V), 0.0), 3.0);
        vec3 H = normalize(uSunDir + V);
        float spec = pow(max(dot(N, H), 0.0), 88.0) * 0.88;

        vec3 base = mix(uDeepCol, uShallowCol, 0.5 + ripple * 5.0);
        vec3 col = mix(base, uSkyCol, clamp(fresnel * 0.65, 0.0, 0.62)) + uSunCol * spec;
        gl_FragColor = vec4(col, 0.93);
      }
    `,
  });

  data.water.forEach((poly, wIdx) => {
    const shape = new THREE.Shape();
    poly[0].forEach((pt, i) => i === 0 ? shape.moveTo(pt[0], pt[1]) : shape.lineTo(pt[0], pt[1]));
    shape.closePath();
    for (let h = 1; h < poly.length; h++) {
      const hole = new THREE.Path();
      poly[h].forEach((pt, i) => i === 0 ? hole.moveTo(pt[0], pt[1]) : hole.lineTo(pt[0], pt[1]));
      hole.closePath();
      shape.holes.push(hole);
    }
    const geo = new THREE.ShapeGeometry(shape, 12);
    geo.rotateX(-Math.PI / 2);
    const mesh = new THREE.Mesh(geo, waterMat);
    mesh.position.y = lakeLevels[wIdx];
    objects3DGroup.add(mesh);
  });

  // Animated fountain spray rings at exact EX.fountains (placed at their own lake's height!)
  const ringGeo = new THREE.RingGeometry(0.35, 2.0, 24);
  ringGeo.rotateX(-Math.PI / 2);
  for (const f of data.ex.fountains || []) {
    const wIdx = findWaterPolyIndex(f[0], f[1], data.water);
    const fy = wIdx >= 0 ? lakeLevels[wIdx] : 0.08;
    const fMat = new THREE.MeshBasicMaterial({ color: 0xf4fbff, transparent: true, opacity: 0.65, side: THREE.DoubleSide });
    const ring = new THREE.Mesh(ringGeo, fMat);
    ring.position.set(f[0], fy + 0.06, -f[1]);
    objects3DGroup.add(ring);
    const jet = new THREE.Mesh(
      new THREE.ConeGeometry(0.55, 2.1, 12, 1, true),
      new THREE.MeshBasicMaterial({ color: 0xeef8ff, transparent: true, opacity: 0.52, side: THREE.DoubleSide })
    );
    jet.position.set(f[0], fy + 1.05, -f[1]);
    objects3DGroup.add(jet);
    fountainMeshes.push({ ring, jet, phase: Math.random() * 6.28 });
  }

  // 95 animated swimming koi fish near main lake surface
  const kois = data.ex.koi || [];
  if (kois.length) {
    const koiGeo = new THREE.ConeGeometry(0.18, 0.95, 6);
    koiGeo.rotateX(Math.PI / 2);
    koiGeo.scale(1.0, 0.45, 1.0);
    const koiMat = new THREE.MeshStandardMaterial({ roughness: 0.3, metalness: 0.05 });
    koiMesh = new THREE.InstancedMesh(koiGeo, koiMat, kois.length);
    const colMap = { o: 0xf26422, w: 0xf8f6f0, r: 0xd93829, y: 0xf2b929 };
    const mainLakeY = lakeLevels[0] || 0.04;
    kois.forEach((k, i) => {
      const wIdx = findWaterPolyIndex(k.x, k.y, data.water);
      koiData.push({
        x0: k.x, y0: k.y,
        ly: (wIdx >= 0 ? lakeLevels[wIdx] : mainLakeY) - 0.03,
        rad: 0.8 + (i % 5) * 0.35,
        spd: 0.35 + (i % 7) * 0.06,
        phase: i * 1.13,
      });
      koiMesh.setColorAt(i, new THREE.Color(colMap[k.col] || 0xf26422));
    });
    koiMesh.instanceColor.needsUpdate = true;
    objects3DGroup.add(koiMesh);
  }
}

// Build all 20 verified buildings with PROPER outward-facing pitched hipped/gabled roofs!
function buildBuildings(data, getZ, textures) {
  const matWallWhite = new THREE.MeshStandardMaterial({ color: 0xf8f4ea, roughness: 0.82, metalness: 0.02 });
  const matWallConc  = new THREE.MeshStandardMaterial({ map: textures.concrete, color: 0xdad8d1, roughness: 0.86 });
  const matWallWood  = new THREE.MeshStandardMaterial({ map: textures.wood, color: 0x9b7752, roughness: 0.85 });
  const matRoofDark  = new THREE.MeshStandardMaterial({ map: textures.roof, color: 0x8a94a3, roughness: 0.64, metalness: 0.12 });
  const matRoofTile  = new THREE.MeshStandardMaterial({ map: textures.roof, color: 0x97a3b4, roughness: 0.60, metalness: 0.10 });
  const matRoofMetal = new THREE.MeshStandardMaterial({ color: 0xe6edf6, roughness: 0.36, metalness: 0.25 });
  const matFilm      = new THREE.MeshStandardMaterial({ color: 0xf2f7f9, roughness: 0.25, transparent: true, opacity: 0.78 });
  const matWin       = new THREE.MeshStandardMaterial({ color: 0x263442, roughness: 0.18, metalness: 0.45, emissive: 0xffb85c, emissiveIntensity: 0.0 });
  windowMats.push(matWin);

  for (const b of data.buildings) {
    const ring = b.ring;
    if (!ring || ring.length < 3) continue;

    let zSum = 0, zMin = 1e9;
    for (const p of ring) {
      const z = getZ(p[0], p[1]);
      zSum += z;
      if (z < zMin) zMin = z;
    }
    const zBase = zSum / ring.length;
    const wallBottom = Math.min(zMin - 2.4, zBase - 2.4);
    const wallTop = zBase + b.wall_h;

    const shape = new THREE.Shape();
    ring.forEach((p, i) => i === 0 ? shape.moveTo(p[0], p[1]) : shape.lineTo(p[0], p[1]));
    shape.closePath();
    const wallGeo = new THREE.ExtrudeGeometry(shape, { depth: wallTop - wallBottom, bevelEnabled: false });
    wallGeo.rotateX(-Math.PI / 2);
    wallGeo.translate(0, wallBottom, 0);

    let wallMat = matWallWhite;
    if (b.wall_mat === 'concrete') wallMat = matWallConc;
    else if (b.wall_mat === 'wood') wallMat = matWallWood;
    else if (b.wall_mat === 'film') wallMat = matFilm;

    const wallMesh = new THREE.Mesh(wallGeo, wallMat);
    wallMesh.castShadow = true;
    wallMesh.receiveShadow = true;
    objects3DGroup.add(wallMesh);

    if (b.obb && b.wall_h >= 3.2 && b.wall_mat !== 'film') {
      const { c, ax, L, W } = b.obb;
      const ang = Math.atan2(ax[1], ax[0]);
      const winH = b.id === 'ginasio' ? 1.4 : 1.1;
      const winGeo = new THREE.BoxGeometry(Math.max(1, L - 1.6), winH, Math.max(1, W + 0.14));
      const winMesh = new THREE.Mesh(winGeo, matWin);
      winMesh.position.set(c[0], zBase + b.wall_h * 0.58, -c[1]);
      winMesh.rotation.y = ang;
      objects3DGroup.add(winMesh);
    }

    // Properly wound outward-facing hipped/gabled pitched roof!
    if (b.obb && b.roof_h > 0.2) {
      const { c, ax, L, W } = b.obb;
      const ang = Math.atan2(ax[1], ax[0]);
      const eave = b.wall_mat === 'film' ? 0.1 : 0.72;
      const hL = L * 0.5 + eave;
      const hW = W * 0.5 + eave;
      const rh = b.roof_h;
      const isHipped = b.roof === 'hipped';
      const ridgeHalf = isHipped ? Math.max(0.25, hL - hW * 0.78) : hL;

      const P = [
        [-hL, 0, -hW],      // 0: NW eave
        [ hL, 0, -hW],      // 1: NE eave
        [ hL, 0,  hW],      // 2: SE eave
        [-hL, 0,  hW],      // 3: SW eave
        [-ridgeHalf, rh, 0],// 4: W ridge
        [ ridgeHalf, rh, 0],// 5: E ridge
      ];
      // Outward-facing CCW triangles (viewed from outside/above)
      const tris = [
        // North slope (-Z): normal points (0, +, -) -> CCW from north: 1, 0, 4 and 1, 4, 5
        [1, 0, 4], [1, 4, 5],
        // South slope (+Z): normal points (0, +, +) -> CCW from south: 3, 2, 5 and 3, 5, 4
        [3, 2, 5], [3, 5, 4],
        // West hip/gable (-X): normal points (-, +, 0) -> CCW from west: 0, 3, 4
        [0, 3, 4],
        // East hip/gable (+X): normal points (+, +, 0) -> CCW from east: 2, 1, 5
        [2, 1, 5],
        // Underside (-Y): normal points (0, -1, 0) -> 0, 1, 2 and 0, 2, 3
        [0, 1, 2], [0, 2, 3],
      ];
      const posArr = [];
      const uvArr = [];
      for (const [ia, ib, ic] of tris) {
        for (const k of [ia, ib, ic]) {
          const v = P[k];
          posArr.push(v[0], v[1], v[2]);
          uvArr.push((v[0] + hL) / 6.0, (v[2] + hW) / 6.0);
        }
      }
      const rGeo = new THREE.BufferGeometry();
      rGeo.setAttribute('position', new THREE.Float32BufferAttribute(posArr, 3));
      rGeo.setAttribute('uv', new THREE.Float32BufferAttribute(uvArr, 2));
      rGeo.computeVertexNormals(); // Crisp per-face architectural normals!

      let rMat = matRoofDark;
      if (b.roofc === 'tile') rMat = matRoofTile;
      else if (b.roofc === 'metal') rMat = matRoofMetal;
      else if (b.roofc === 'film') rMat = matFilm;

      const rMesh = new THREE.Mesh(rGeo, rMat);
      rMesh.position.set(c[0], wallTop - 0.1, -c[1]);
      rMesh.rotation.y = ang;
      rMesh.castShadow = true;
      rMesh.receiveShadow = true;
      objects3DGroup.add(rMesh);

      // Subtle ridge beam cap
      if (b.roofc === 'dark' || b.roofc === 'tile') {
        const cap = new THREE.Mesh(
          new THREE.BoxGeometry(ridgeHalf * 2 + 0.35, 0.24, 0.30),
          new THREE.MeshStandardMaterial({ color: 0x242830, roughness: 0.72 })
        );
        cap.position.set(c[0], wallTop + rh - 0.04, -c[1]);
        cap.rotation.y = ang;
        objects3DGroup.add(cap);
      }
    }
  }
}

function buildLandmarks(data, getZ, lakeLevels, textures) {
  const ex = data.ex;
  const matWood = new THREE.MeshStandardMaterial({ map: textures.wood, color: 0xa47950, roughness: 0.80 });
  const matDarkWood = new THREE.MeshStandardMaterial({ color: 0x4b3625, roughness: 0.85 });
  const matStone = new THREE.MeshStandardMaterial({ map: textures.stone, color: 0xc2beb4, roughness: 0.86 });
  const matBeigeTorii = new THREE.MeshStandardMaterial({ color: 0xdac8a6, roughness: 0.62, metalness: 0.04 });
  const matBeigeCap = new THREE.MeshStandardMaterial({ color: 0xbba684, roughness: 0.66 });
  const matTileRoof = new THREE.MeshStandardMaterial({ map: textures.roof, color: 0x3b424d, roughness: 0.64 });

  // 1. Beige Torii (EX.torii)
  if (ex.torii) {
    const { c, span, h, ang } = ex.torii;
    const z0 = getZ(c[0], c[1]);
    const g = new THREE.Group();
    g.position.set(c[0], z0, -c[1]);
    g.rotation.y = (ang || 0) * Math.PI / 180;
    const halfS = span * 0.5;
    for (const side of [-1, 1]) {
      const base = new THREE.Mesh(new THREE.CylinderGeometry(0.46, 0.56, 1.1, 12), matDarkWood);
      base.position.set(side * halfS, 0.45, 0);
      base.castShadow = true;
      g.add(base);
      const pillar = new THREE.Mesh(new THREE.CylinderGeometry(0.30, 0.40, h, 14), matBeigeTorii);
      pillar.position.set(side * halfS, h * 0.5, 0);
      pillar.rotation.z = side * 0.035;
      pillar.castShadow = true;
      g.add(pillar);
    }
    const nuki = new THREE.Mesh(new THREE.BoxGeometry(span + 2.4, 0.48, 0.42), matBeigeTorii);
    nuki.position.set(0, h * 0.78, 0);
    nuki.castShadow = true;
    g.add(nuki);
    const tablet = new THREE.Mesh(new THREE.BoxGeometry(0.65, h * 0.19, 0.36), matBeigeCap);
    tablet.position.set(0, h * 0.88, 0);
    g.add(tablet);
    const kasagi = new THREE.Mesh(new THREE.BoxGeometry(span + 3.4, 0.58, 0.76), matBeigeCap);
    kasagi.position.set(0, h + 0.12, 0);
    kasagi.castShadow = true;
    g.add(kasagi);
    for (const side of [-1, 1]) {
      const tip = new THREE.Mesh(new THREE.BoxGeometry(1.1, 0.48, 0.76), matBeigeCap);
      tip.position.set(side * (span * 0.5 + 1.95), h + 0.28, 0);
      tip.rotation.z = side * 0.24;
      g.add(tip);
    }
    objects3DGroup.add(g);
    const tl = new THREE.PointLight(0xffb566, 18, 28, 1.6);
    tl.position.set(c[0], z0 + 4.5, -c[1]);
    duskLightsGroup.add(tl);
  }

  // 2. Monument (EX.monument)
  if (ex.monument) {
    const [mx, my] = ex.monument.c;
    const mz = getZ(mx, my);
    const plinth = new THREE.Mesh(new THREE.CylinderGeometry(1.5, 1.9, 0.8, 16), matStone);
    plinth.position.set(mx, mz + 0.3, -my);
    plinth.castShadow = true;
    objects3DGroup.add(plinth);
    const obelisk = new THREE.Mesh(new THREE.CylinderGeometry(0.32, 0.62, 4.2, 8), matBeigeTorii);
    obelisk.position.set(mx, mz + 2.7, -my);
    obelisk.castShadow = true;
    objects3DGroup.add(obelisk);
  }

  // 3. Lakeside Wooden Deck + 18 Tables
  const deckY = (lakeLevels[0] || 0) + 0.65;
  for (const key of ['deck', 'deck2']) {
    const poly = ex[key];
    if (!poly || poly.length < 3) continue;
    const shape = new THREE.Shape();
    poly.forEach((p, i) => i === 0 ? shape.moveTo(p[0], p[1]) : shape.lineTo(p[0], p[1]));
    shape.closePath();
    const dGeo = new THREE.ExtrudeGeometry(shape, { depth: 0.26, bevelEnabled: false });
    dGeo.rotateX(-Math.PI / 2);
    dGeo.translate(0, deckY, 0);
    const dMesh = new THREE.Mesh(dGeo, matWood);
    dMesh.castShadow = true;
    dMesh.receiveShadow = true;
    objects3DGroup.add(dMesh);

    const xs = poly.map(p => p[0]), ys = poly.map(p => p[1]);
    for (let x = Math.min(...xs) + 1.5; x <= Math.max(...xs) - 1; x += 4.5) {
      const pile = new THREE.Mesh(new THREE.CylinderGeometry(0.14, 0.16, 1.6, 8), matDarkWood);
      pile.position.set(x, deckY - 0.7, -(Math.max(...ys) - 0.3));
      objects3DGroup.add(pile);
    }
  }

  if (ex.deck_rail && ex.deck_rail.length >= 2) {
    for (let i = 0; i < ex.deck_rail.length - 1; i++) {
      const a = ex.deck_rail[i], b = ex.deck_rail[i + 1];
      const dx = b[0] - a[0], dy = b[1] - a[1];
      const len = Math.hypot(dx, dy);
      const ang = Math.atan2(dy, dx);
      const rail = new THREE.Mesh(new THREE.BoxGeometry(len, 0.1, 0.1), matDarkWood);
      rail.position.set((a[0] + b[0]) * 0.5, deckY + 1.05, -(a[1] + b[1]) * 0.5);
      rail.rotation.y = ang;
      objects3DGroup.add(rail);
      const steps = Math.max(2, Math.round(len / 2.8));
      for (let s = 0; s <= steps; s++) {
        const f = s / steps;
        const post = new THREE.Mesh(new THREE.BoxGeometry(0.1, 0.95, 0.1), matDarkWood);
        post.position.set(a[0] + dx * f, deckY + 0.6, -(a[1] + dy * f));
        objects3DGroup.add(post);
      }
    }
  }

  const tblMat = new THREE.MeshStandardMaterial({ color: 0x735136, roughness: 0.76 });
  for (const t of ex.tables || []) {
    const top = new THREE.Mesh(new THREE.CylinderGeometry(0.58, 0.58, 0.08, 10), tblMat);
    top.position.set(t[0], deckY + 0.92, -t[1]);
    top.castShadow = true;
    objects3DGroup.add(top);
    const leg = new THREE.Mesh(new THREE.CylinderGeometry(0.08, 0.12, 0.72, 6), matDarkWood);
    leg.position.set(t[0], deckY + 0.54, -t[1]);
    objects3DGroup.add(leg);
  }

  for (const lx of [14, 34, 54]) {
    const dl = new THREE.PointLight(0xffb866, 24, 38, 1.5);
    dl.position.set(lx, deckY + 3.2, 94.5);
    duskLightsGroup.add(dl);
  }

  // 4. Octagonal Lakeside Gazebo (EX.gazebo)
  if (ex.gazebo) {
    const [gx, gy] = ex.gazebo.c;
    const r = ex.gazebo.r || 4.6;
    const gz = getZ(gx, gy);
    const gg = new THREE.Group();
    gg.position.set(gx, gz, -gy);
    const floor = new THREE.Mesh(new THREE.CylinderGeometry(r * 0.92, r, 0.55, 8), matStone);
    floor.position.y = 0.2;
    gg.add(floor);
    for (let i = 0; i < 8; i++) {
      const a = (i / 8) * Math.PI * 2;
      const col = new THREE.Mesh(new THREE.CylinderGeometry(0.13, 0.15, 3.1, 8), matDarkWood);
      col.position.set(Math.cos(a) * r * 0.78, 1.9, Math.sin(a) * r * 0.78);
      col.castShadow = true;
      gg.add(col);
    }
    const roof = new THREE.Mesh(new THREE.ConeGeometry(r * 1.18, 2.5, 8), matTileRoof);
    roof.position.y = 4.6;
    roof.castShadow = true;
    gg.add(roof);
    objects3DGroup.add(gg);
  }

  // 5. Arched Wooden Bridge + 5 Footbridges
  if (ex.bridge) {
    const { a, b, w } = ex.bridge;
    const dx = b[0] - a[0], dy = b[1] - a[1];
    const len = Math.hypot(dx, dy);
    const ang = Math.atan2(dy, dx);
    const by = (lakeLevels[0] || 0) + 0.32;
    const bg = new THREE.Group();
    bg.position.set((a[0] + b[0]) * 0.5, by, -(a[1] + b[1]) * 0.5);
    bg.rotation.y = ang;
    const segs = 7;
    for (let i = 0; i < segs; i++) {
      const um = ((i + 0.5) / segs) - 0.5;
      const archY = Math.cos(um * Math.PI) * 0.85;
      const plank = new THREE.Mesh(new THREE.BoxGeometry(len / segs + 0.08, 0.18, w), matWood);
      plank.position.set(um * len, archY, 0);
      plank.rotation.z = -Math.sin(um * Math.PI) * 0.35;
      plank.castShadow = true;
      bg.add(plank);
      for (const s of [-1, 1]) {
        const post = new THREE.Mesh(new THREE.BoxGeometry(0.11, 0.9, 0.11), matDarkWood);
        post.position.set(um * len, archY + 0.48, s * (w * 0.48));
        bg.add(post);
      }
    }
    objects3DGroup.add(bg);
  }

  for (const fb of ex.foot || []) {
    const zf = Math.max((lakeLevels[0] || 0) + 0.25, getZ(fb.c[0], fb.c[1]) + 0.25);
    const fm = new THREE.Mesh(new THREE.BoxGeometry(fb.len, 0.22, fb.w), matWood);
    fm.position.set(fb.c[0], zf, -fb.c[1]);
    fm.rotation.y = (fb.ang || 0) * Math.PI / 180;
    fm.castShadow = true;
    objects3DGroup.add(fm);
  }

  // 6. Pergola
  if (ex.pergola) {
    const { c, len, w, ang } = ex.pergola;
    const zp = getZ(c[0], c[1]);
    const pg = new THREE.Group();
    pg.position.set(c[0], zp, -c[1]);
    pg.rotation.y = (ang || 0) * Math.PI / 180;
    for (const sx of [-0.45, 0, 0.45]) {
      for (const sz of [-0.45, 0.45]) {
        const post = new THREE.Mesh(new THREE.BoxGeometry(0.18, 2.9, 0.18), matDarkWood);
        post.position.set(sx * len, 1.45, sz * w);
        post.castShadow = true;
        pg.add(post);
      }
    }
    for (let i = -4; i <= 4; i++) {
      const slat = new THREE.Mesh(new THREE.BoxGeometry(0.14, 0.16, w + 0.5), matWood);
      slat.position.set((i / 4) * (len * 0.48), 2.95, 0);
      slat.castShadow = true;
      pg.add(slat);
    }
    objects3DGroup.add(pg);
  }

  // 7. Stepping stones
  for (const s of ex.stepping || []) {
    const st = new THREE.Mesh(new THREE.CylinderGeometry(0.45, 0.52, 0.22, 7), matStone);
    st.position.set(s[0], (lakeLevels[0] || 0) + 0.10, -s[1]);
    objects3DGroup.add(st);
  }
}

// Passo 6c: canopies re-sampled from the LAB-recoloured orthophoto; gentle tuning to match the lush summer lawns
const _folHSL = { h: 0, s: 0, l: 0 };
function enrichFoliage(col, i) {
  col.getHSL(_folHSL);
  let h = _folHSL.h * 360;
  if (h < 112) h = h + (108 - h) * 0.55;
  const variant = (i * 0.618034) % 1;           // deterministic per-tree variation
  h += (variant - 0.5) * 16;                     // warm yellow-green .. cooler green
  const s = Math.min(0.66, _folHSL.s * 1.06 + 0.02);
  let l = _folHSL.l * 1.10 + 0.04;
  l *= 0.90 + variant * 0.18;                    // depth variation between neighbouring crowns
  col.setHSL(((h % 360) + 360) % 360 / 360, s, Math.min(0.56, Math.max(0.20, l)));
}

// Smooth organic 3D trees colored directly from the 2021 orthophoto!
function buildTrees(data, getZ) {
  const trees = data.trees || [];
  if (!trees.length) return;

  // Smooth subdivided organic canopy (detail=2) with natural foliage lumpiness
  const crownGeo = new THREE.IcosahedronGeometry(1.0, 2);
  const cp = crownGeo.attributes.position;
  for (let i = 0; i < cp.count; i++) {
    const vx = cp.getX(i), vy = cp.getY(i), vz = cp.getZ(i);
    const n = 1.0
      + 0.11 * Math.sin(vx * 3.8 + vy * 2.9) * Math.cos(vz * 4.1)
      + 0.06 * Math.cos(vx * 6.5 - vz * 5.2);
    cp.setXYZ(i, vx * n, vy * n * 0.80, vz * n);
  }
  crownGeo.computeVertexNormals();

  const trunkGeo = new THREE.CylinderGeometry(0.14, 0.24, 1.0, 6);
  trunkGeo.translate(0, 0.5, 0);

  const crownMat = new THREE.MeshStandardMaterial({ roughness: 0.90, metalness: 0.0 });
  const trunkMat = new THREE.MeshStandardMaterial({ color: 0x4e3c2c, roughness: 0.92 });

  const crownInst = new THREE.InstancedMesh(crownGeo, crownMat, trees.length);
  const trunkInst = new THREE.InstancedMesh(trunkGeo, trunkMat, trees.length);
  crownInst.castShadow = true;
  crownInst.receiveShadow = true;
  trunkInst.castShadow = true;

  const dummy = new THREE.Object3D();
  const col = new THREE.Color();

  for (let i = 0; i < trees.length; i++) {
    const [tx, ty, tr, hexCol] = trees[i];
    const tz = getZ(tx, ty);
    const r = Math.max(0.85, Math.min(7.5, tr * 0.68));
    const trunkH = r < 1.5 ? 0.5 : Math.min(4.0, r * 0.70);
    const rotY = (i * 2.39996) % (Math.PI * 2);

    dummy.position.set(tx, tz - 0.2, -ty);
    dummy.rotation.set(0, rotY, 0);
    dummy.scale.set(Math.min(1.5, r * 0.26), trunkH, Math.min(1.5, r * 0.26));
    dummy.updateMatrix();
    trunkInst.setMatrixAt(i, dummy.matrix);

    dummy.position.set(tx, tz + trunkH + r * 0.40, -ty);
    dummy.rotation.set((i % 3 - 1) * 0.1, rotY, ((i + 1) % 3 - 1) * 0.1);
    dummy.scale.set(r, r * (0.80 + (i % 4) * 0.06), r * (0.94 + (i % 3) * 0.04));
    dummy.updateMatrix();
    crownInst.setMatrixAt(i, dummy.matrix);

    col.setHex(hexCol);
    enrichFoliage(col, i);
    crownInst.setColorAt(i, col);
  }
  crownInst.instanceMatrix.needsUpdate = true;
  crownInst.instanceColor.needsUpdate = true;
  trunkInst.instanceMatrix.needsUpdate = true;

  objects3DGroup.add(trunkInst);
  objects3DGroup.add(crownInst);
}

function buildCars(data, getZ) {
  const cars = data.ex.cars || [];
  if (!cars.length) return;

  const bodyGeo = new THREE.BoxGeometry(4.1, 0.85, 1.85);
  bodyGeo.translate(0, 0.62, 0);
  const cabinGeo = new THREE.BoxGeometry(2.15, 0.62, 1.55);
  cabinGeo.translate(-0.15, 1.28, 0);

  const bodyMat = new THREE.MeshStandardMaterial({ roughness: 0.35, metalness: 0.42 });
  const cabinMat = new THREE.MeshStandardMaterial({ color: 0x26323e, roughness: 0.18, metalness: 0.6 });

  const bodyInst = new THREE.InstancedMesh(bodyGeo, bodyMat, cars.length);
  const cabinInst = new THREE.InstancedMesh(cabinGeo, cabinMat, cars.length);
  bodyInst.castShadow = true;
  bodyInst.receiveShadow = true;

  const dummy = new THREE.Object3D();
  const col = new THREE.Color();

  cars.forEach((c, i) => {
    const [cx, cy] = c.p;
    const cz = getZ(cx, cy);
    dummy.position.set(cx, cz, -cy);
    dummy.rotation.set(0, (c.ang || 0) * Math.PI / 180, 0);
    dummy.scale.set(1, 1, 1);
    dummy.updateMatrix();
    bodyInst.setMatrixAt(i, dummy.matrix);
    cabinInst.setMatrixAt(i, dummy.matrix);
    col.set('#' + (c.col || 'd8dce0'));
    bodyInst.setColorAt(i, col);
  });
  bodyInst.instanceMatrix.needsUpdate = true;
  bodyInst.instanceColor.needsUpdate = true;
  cabinInst.instanceMatrix.needsUpdate = true;
  objects3DGroup.add(bodyInst);
  objects3DGroup.add(cabinInst);
}

function setLighting(mode) {
  currentLight = mode;
  const isDusk = mode === 'dusk';
  document.body.classList.toggle('dusk', isDusk);
  document.getElementById('lightDay').classList.toggle('active', !isDusk);
  document.getElementById('lightDusk').classList.toggle('active', isDusk);

  if (!isDusk) {
    scene.background.copy(DAY_BG);
    scene.fog.color.copy(DAY_BG);
    scene.fog.density = 0.0005;
    sunLight.color.setHex(0xfff7e6);
    sunLight.intensity = 2.35;
    sunLight.position.set(165, 215, 130);
    hemiLight.color.setHex(0xdfecff);
    hemiLight.groundColor.setHex(0x8a9a6e);
    hemiLight.intensity = 0.98;
    fillLight.color.setHex(0xc0d6f5);
    fillLight.intensity = 0.48;
    renderer.toneMappingExposure = 1.12;
    if (skirtMat) skirtMat.color.setHex(0x8f887b);
    duskLightsGroup.visible = false;
    windowMats.forEach(m => m.emissiveIntensity = 0.0);
    if (waterMat) {
      waterMat.uniforms.uSunDir.value.set(165, 215, 130).normalize();
      waterMat.uniforms.uSkyCol.value.setHex(0xcfe8ff);
      waterMat.uniforms.uSunCol.value.setHex(0xfff8e6);
      waterMat.uniforms.uDeepCol.value.setHex(0x1565a8);
      waterMat.uniforms.uShallowCol.value.setHex(0x4fc3f7);
    }
  } else {
    scene.background.copy(DUSK_BG);
    scene.fog.color.copy(DUSK_BG);
    scene.fog.density = 0.0008;
    sunLight.color.setHex(0xff8e47);
    sunLight.intensity = 2.45;
    sunLight.position.set(-220, 62, 110);
    hemiLight.color.setHex(0x6a5b8c);
    hemiLight.groundColor.setHex(0x2d2430);
    hemiLight.intensity = 0.76;
    fillLight.color.setHex(0x5a6fa8);
    fillLight.intensity = 0.36;
    renderer.toneMappingExposure = 1.08;
    if (skirtMat) skirtMat.color.setHex(0x302c38);
    duskLightsGroup.visible = true;
    windowMats.forEach(m => m.emissiveIntensity = 1.65);
    if (waterMat) {
      waterMat.uniforms.uSunDir.value.set(-220, 62, 110).normalize();
      waterMat.uniforms.uSkyCol.value.setHex(0x6f8fc4);
      waterMat.uniforms.uSunCol.value.setHex(0xffc070);
      waterMat.uniforms.uDeepCol.value.setHex(0x1a4d80);
      waterMat.uniforms.uShallowCol.value.setHex(0x2f6fae);
    }
  }
}

function setMode(mode) {
  currentMode = mode;
  objects3DGroup.visible = (mode === '3d');
  document.getElementById('mode3D').classList.toggle('active', mode === '3d');
  document.getElementById('modeOrtho').classList.toggle('active', mode === 'ortho');
}

function zoomBy(factor) {
  flyAnim = null;
  const dir = camera.position.clone().sub(controls.target);
  const dist = THREE.MathUtils.clamp(dir.length() * factor, controls.minDistance, controls.maxDistance);
  dir.setLength(dist);
  camera.position.copy(controls.target).add(dir);
  controls.update();
}

document.querySelectorAll('.views .btn').forEach(btn => {
  btn.addEventListener('click', () => setView(btn.dataset.view));
});
document.getElementById('zIn').addEventListener('click', () => zoomBy(0.76));
document.getElementById('zOut').addEventListener('click', () => zoomBy(1.32));
document.getElementById('lightDay').addEventListener('click', () => setLighting('day'));
document.getElementById('lightDusk').addEventListener('click', () => setLighting('dusk'));
document.getElementById('mode3D').addEventListener('click', () => setMode('3d'));
document.getElementById('modeOrtho').addEventListener('click', () => setMode('ortho'));
document.getElementById('compass').addEventListener('click', () => {
  const dist = camera.position.distanceTo(controls.target);
  const polar = controls.getPolarAngle();
  camera.position.set(
    controls.target.x,
    controls.target.y + dist * Math.cos(polar),
    controls.target.z + dist * Math.sin(polar)
  );
  controls.update();
});

window.addEventListener('resize', () => {
  camera.aspect = window.innerWidth / window.innerHeight;
  camera.updateProjectionMatrix();
  renderer.setSize(window.innerWidth, window.innerHeight);
});

const clock = new THREE.Clock();
const koiDummy = new THREE.Object3D();

function animate() {
  requestAnimationFrame(animate);
  const dt = Math.min(0.05, clock.getDelta());
  const t = clock.elapsedTime;

  if (flyAnim) {
    flyAnim.t = Math.min(1, flyAnim.t + dt / flyAnim.dur);
    const k = 1 - Math.pow(1 - flyAnim.t, 3);
    camera.position.lerpVectors(flyAnim.p0, flyAnim.p1, k);
    controls.target.lerpVectors(flyAnim.t0, flyAnim.t1, k);
    if (flyAnim.t >= 1) flyAnim = null;
  }

  controls.update();
  const az = controls.getAzimuthalAngle();
  compassNeedle.style.transform = `rotate(${(az * 180 / Math.PI).toFixed(1)}deg)`;

  if (waterMat) waterMat.uniforms.uTime.value = t;

  for (const fm of fountainMeshes) {
    const s = 0.88 + 0.22 * Math.sin(t * 3.2 + fm.phase);
    fm.ring.scale.set(s, 1, s);
    fm.jet.scale.set(1, 0.85 + 0.25 * Math.sin(t * 5.0 + fm.phase), 1);
  }

  if (koiMesh && objects3DGroup.visible) {
    for (let i = 0; i < koiData.length; i++) {
      const k = koiData[i];
      const a = t * k.spd + k.phase;
      const x = k.x0 + Math.cos(a) * k.rad;
      const y = k.y0 + Math.sin(a * 1.3) * k.rad * 0.65;
      const dx = -Math.sin(a) * k.rad * k.spd;
      const dy = Math.cos(a * 1.3) * k.rad * 0.65 * 1.3 * k.spd;
      koiDummy.position.set(x, k.ly, -y);
      koiDummy.rotation.set(0, Math.atan2(dx, -dy), 0);
      koiDummy.updateMatrix();
      koiMesh.setMatrixAt(i, koiDummy.matrix);
    }
    koiMesh.instanceMatrix.needsUpdate = true;
  }

  renderer.render(scene, camera);
}

async function init() {
  const [data, orthoTex, bumpTex, roofTex, woodTex, concreteTex, stoneTex] = await Promise.all([
    fetch('./assets/park_data.json?v=20261219v3').then(r => r.json()),
    loadTex('./assets/ortofoto_2021.webp?v=20261219v3', true, 1),
    loadTex('./assets/ortofoto_bump.webp?v=20261219v3', false, 1),
    loadTex('./assets/textures/roof_slate.webp?v=20261219v3', true, 2),
    loadTex('./assets/textures/wood.webp?v=20261219v3', true, 3),
    loadTex('./assets/textures/concrete.webp?v=20261219v3', true, 3),
    loadTex('./assets/textures/stone.webp?v=20261219v3', true, 2),
  ]);
  parkData = data;
  const getZ = makeGetZ(data);
  const lakeLevels = computeLakeLevels(data, getZ);
  const textures = { roof: roofTex, wood: woodTex, concrete: concreteTex, stone: stoneTex };

  buildTerrain(data, lakeLevels, orthoTex, bumpTex);
  buildWater(data, lakeLevels);
  buildBuildings(data, getZ, textures);
  buildLandmarks(data, getZ, lakeLevels, textures);
  buildTrees(data, getZ);
  buildCars(data, getZ);

  setView('geral', true);
  setLighting('day');

  window.PARQUE_APP = {
    ready: true,
    setView: (v) => setView(v, true),
    setLighting,
    setMode,
    zoomBy,
    getState: () => ({
      lighting: currentLight,
      mode: currentMode,
      dist: Math.round(camera.position.distanceTo(controls.target)),
      buildings: data.buildings.length,
      trees: data.trees.length,
      lakeLevels: lakeLevels.map(z => +z.toFixed(2)),
    }),
  };

  animate();
  loadingEl.classList.add('done');
  setTimeout(() => { loadingEl.hidden = true; }, 400);
}

init().catch(err => {
  console.error('Erro ao iniciar Maquete 3D:', err);
  loadingEl.querySelector('.msg').textContent = 'Erro ao carregar o mapa: ' + err.message;
});
