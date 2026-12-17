/* ==========================================================================
   TokCap Interactive 3DGS Scene & World-Space SMPL Studio (v2 Architectural)
   - Two-pass depth-sorted soft 3D Gaussian Splatting (zero coin-edge / Z-fight)
   - Custom GLSL architectural sky dome & anti-aliased radial-fade floor grid
   - Dynamic foot contact shadows + smooth 3D tube trajectories
   - Curated Studio Clean / Full Compare / Pure 3DGS presets
   ========================================================================== */

import * as THREE from 'three';
import { OrbitControls } from 'three/addons/controls/OrbitControls.js';

const MODEL_KEYS = ['gt', 'ours', 'onlinehmr', 'human3r'];
const MODEL_STYLE = {
  gt:        { name: 'Ground Truth', color: 0xdbe5f0, hex: '#cbd5e1', opacity: 0.56, transparent: true,  roughness: 0.50, metalness: 0.05 },
  ours:      { name: 'TokCap (Ours)',color: 0x2ec4ff, hex: '#28b8f0', opacity: 0.99, transparent: false, roughness: 0.26, metalness: 0.14, emissive: 0x0b5f8f, emissiveIntensity: 0.22 },
  onlinehmr: { name: 'OnlineHMR',    color: 0xf59b66, hex: '#ffab76', opacity: 0.80, transparent: true,  roughness: 0.42, metalness: 0.05 },
  human3r:   { name: 'Human3R',      color: 0xbc88ed, hex: '#cba1f5', opacity: 0.80, transparent: true,  roughness: 0.42, metalness: 0.05 }
};

/* ---------- Studio Sky Dome Shader ---------- */
const SKY_VERT = /* glsl */ `
  varying vec3 vWorldDir;
  void main() {
    vec4 wp = modelMatrix * vec4(position, 1.0);
    vWorldDir = normalize(position);
    gl_Position = projectionMatrix * viewMatrix * wp;
  }
`;

const SKY_FRAG = /* glsl */ `
  varying vec3 vWorldDir;
  void main() {
    float h = clamp(vWorldDir.y * 0.5 + 0.5, 0.0, 1.0);
    vec3 nadir   = vec3(0.043, 0.062, 0.086);
    vec3 horizon = vec3(0.086, 0.122, 0.162);
    vec3 zenith  = vec3(0.047, 0.071, 0.102);
    vec3 col = h < 0.5
      ? mix(nadir, horizon, smoothstep(0.0, 0.5, h))
      : mix(horizon, zenith, smoothstep(0.5, 1.0, h));
    // Soft cool architectural glow near upper horizon
    float glow = exp(-pow((h - 0.54) * 5.5, 2.0)) * 0.035;
    col += vec3(0.16, 0.55, 0.82) * glow;
    gl_FragColor = vec4(col, 1.0);
  }
`;

/* ---------- Anti-Aliased Infinite Radial-Fade Architectural Floor Grid ---------- */
const GRID_VERT = /* glsl */ `
  varying vec3 vLocalPos;
  void main() {
    vLocalPos = position;
    gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0);
  }
`;

const GRID_FRAG = /* glsl */ `
  uniform float uGridRadius;
  varying vec3 vLocalPos;

  float gridLine(vec2 coord, float scale) {
    vec2 p = coord / scale;
    vec2 grid = abs(fract(p - 0.5) - 0.5) / max(fwidth(p), vec2(1e-4));
    float line = min(grid.x, grid.y);
    return 1.0 - min(line, 1.0);
  }

  void main() {
    float dist = length(vLocalPos.xz);
    float fade = 1.0 - smoothstep(uGridRadius * 0.25, uGridRadius, dist);
    if (fade <= 0.002) discard;

    float minorG = gridLine(vLocalPos.xz, 1.0);
    float majorG = gridLine(vLocalPos.xz, 4.0);

    vec3 minorCol = vec3(0.22, 0.34, 0.45);
    vec3 majorCol = vec3(0.26, 0.64, 0.86);
    vec3 col = mix(minorCol, majorCol, majorG);
    float alpha = (minorG * 0.20 + majorG * 0.34) * fade;
    if (alpha < 0.005) discard;

    gl_FragColor = vec4(col, alpha);
  }
`;

/* ---------- Two-Pass Soft Depth-Sorted 3D Gaussian Splatting Shaders ---------- */
const GSPLAT_VERT = /* glsl */ `
  attribute vec3 aCenter;
  attribute vec3 aNormal;
  attribute float aScale;
  attribute vec4 aColor;

  uniform float uSplatScale;
  uniform float uRadiusMult;
  uniform float uDepthBias;

  varying vec2 vQuad;
  varying vec4 vColor;
  varying float vFogDepth;

  void main() {
    vQuad = position.xy;

    if (aScale <= 0.0001) {
      gl_Position = vec4(2.0, 2.0, 2.0, 1.0);
      vColor = vec4(0.0);
      vFogDepth = 0.0;
      return;
    }

    vec3 n = normalize(aNormal + vec3(1e-5));
    vec3 toCam = normalize(cameraPosition - aCenter + vec3(1e-5));
    if (dot(n, toCam) < 0.0) n = -n;

    // Gentle view-alignment prevents grazing slivers while preserving crisp architectural planes
    vec3 nEff = normalize(mix(n, toCam, 0.34));
    vec3 upRef = abs(nEff.y) < 0.92 ? vec3(0.0, 1.0, 0.0) : vec3(1.0, 0.0, 0.0);
    vec3 t1 = normalize(cross(upRef, nEff));
    vec3 t2 = normalize(cross(nEff, t1));

    float radius = aScale * uSplatScale * uRadiusMult;
    vec3 worldPos = aCenter + (t1 * position.x + t2 * position.y) * radius;

    // Warm key sunlight + cool sky hemisphere shading for clean architectural relief
    vec3 keyDir = normalize(vec3(0.46, 0.82, 0.34));
    float ndl = max(dot(n, keyDir), 0.0);
    float hemi = 0.5 + 0.5 * n.y;
    vec3 light = mix(vec3(0.80, 0.84, 0.90), vec3(1.03, 1.02, 0.99), hemi) * 0.80
               + vec3(1.04, 1.00, 0.95) * (0.24 * ndl);

    // Gentle shadow-floor lift avoids muddy black speckles on textured stone
    vec3 baseCol = mix(vec3(0.22, 0.24, 0.27), aColor.rgb, 0.90);
    vColor = vec4(aColor.rgb, aColor.a);

    vec4 mvPos = modelViewMatrix * vec4(worldPos, 1.0);
    mvPos.z -= uDepthBias;
    vFogDepth = -mvPos.z;
    gl_Position = projectionMatrix * mvPos;
  }
`;

const GSPLAT_DEPTH_FRAG = /* glsl */ `
  uniform float uOpacity;
  varying vec2 vQuad;
  varying vec4 vColor;

  void main() {
    float r2 = dot(vQuad, vQuad);
    // Core depth pass (runs AFTER Gaussian color blend, BEFORE SMPL meshes!)
    if (r2 > 0.50 || vColor.a * uOpacity < 0.25) discard;
    gl_FragColor = vec4(0.0, 0.0, 0.0, 1.0);
  }
`;

const GSPLAT_COLOR_FRAG = /* glsl */ `
  uniform float uOpacity;
  uniform vec3 uFogColor;
  uniform float uFogDensity;

  varying vec2 vQuad;
  varying vec4 vColor;
  varying float vFogDepth;

  void main() {
    float r2 = dot(vQuad, vQuad);
    if (r2 > 1.0) discard;

    // Smooth true Gaussian falloff (zero self-clipping, velvety continuous stone!)
    float g = exp(-2.35 * r2);
    if (g < 0.018) discard;

    float alpha = clamp(vColor.a * g * uOpacity * 0.90, 0.0, 0.92);

    // Atmospheric blend into dark architectural sky horizon
    float fogFactor = 1.0 - exp(-uFogDensity * uFogDensity * vFogDepth * vFogDepth);
    vec3 col = mix(vColor.rgb, uFogColor, clamp(fogFactor * 0.78, 0.0, 0.88));

    gl_FragColor = vec4(col, alpha);
  }
`;

class TokCap3DStudio {
  constructor() {
    this.canvas = document.getElementById('viewer3d-canvas');
    this.container = document.getElementById('studio-viewport');
    this.loadingEl = document.getElementById('viewer-loading');
    this.loadingText = document.getElementById('viewer-loading-text');
    this.sparkCanvas = document.getElementById('drift-sparkline');
    this.sparkCtx = this.sparkCanvas ? this.sparkCanvas.getContext('2d') : null;

    this.topology = null;
    this.manifest = [];
    this.cache = new Map();
    this.activeSeq = null;
    this.sequenceRequest = 0;
    this.sourceVideo = document.getElementById('studio-source-video');
    this.sourceInset = document.getElementById('studio-source');
    this.sourceFrame = document.getElementById('studio-source-frame');
    this.sourceFps = 30;

    // Playback state
    this.playing = !matchMedia('(prefers-reduced-motion: reduce)').matches;
    this.inView = false;
    const sync = () => {
      this.inView = this.isIntersecting && !document.hidden && !document.querySelector('dialog[open]');
      this.updatePlayback();
    };
    new IntersectionObserver(([entry]) => {
      this.isIntersecting = entry.isIntersecting;
      sync();
    }).observe(this.container.parentElement);
    document.addEventListener('visibilitychange',sync);
    new MutationObserver(sync).observe(document.querySelector('dialog'),{attributes:true,attributeFilter:['open']});
    this.speed = 1.0;
    this.playhead = 0.0;
    this.lastTime = performance.now();
    this.cameraMode = 'overview';

    // 3DGS parameters (calibrated for cleaned 50K micro-surfel scenes)
    this.splatScale = 1.32;
    this.splatOpacity = 0.94;
    this.splatMesh = null;
    this.splatDepthMesh = null;
    this.splatRaw = null; // aligned raw typed arrays for fast depth sorting
    this.sortState = { lastCamDir: new THREE.Vector3(), lastCamPos: new THREE.Vector3(), ready: false };

    this.visible = {
      gsplat: true,
      gt: true,
      ours: true,
      onlinehmr: true,
      human3r: true,
      trails: true,
      cameras: true,
      grid: true
    };
    this.viewPreset = 'compare';

    // Scene objects
    this.meshes = {};
    this.shadows = {};
    this.trails = {};
    this.camGroup = null;
    this.camFrustumActive = null;
    this.camFrustumTrail = null;
    this.gridGroup = null;
    this.startMarker = null;

    this.initRenderer();
    this.initLights();
    this.initSkyDome();
    this.bindUI();
    this.syncToggleButtons();
    this.loadBootstrap();
  }

  initRenderer() {
    const w = this.container.clientWidth || 960;
    const h = this.container.clientHeight || 560;

    this.scene = new THREE.Scene();
    this.bgColor = new THREE.Color(0x0f161f);
    this.scene.background = this.bgColor;
    this.scene.fog = new THREE.FogExp2(0x0f161f, 0.0085);

    this.camera = new THREE.PerspectiveCamera(42, w / h, 0.05, 320);
    this.camera.position.set(8, 6, 10);

    this.renderer = new THREE.WebGLRenderer({
      canvas: this.canvas,
      antialias: true,
      alpha: false,
      powerPreference: 'high-performance'
    });
    this.renderer.setPixelRatio(Math.min(window.devicePixelRatio || 1, 2));
    this.renderer.setSize(w, h, false);
    this.renderer.toneMapping = THREE.ACESFilmicToneMapping;
    this.renderer.toneMappingExposure = 1.06;

    this.controls = new OrbitControls(this.camera, this.canvas);
    this.controls.enableDamping = true;
    this.controls.dampingFactor = 0.07;
    this.controls.maxDistance = 110;
    this.controls.minDistance = 1.1;

    this.controls.addEventListener('start', () => {
      this.cameraMode = 'custom';
      this.setActiveCamBtn(null);
    });

    window.addEventListener('resize', () => this.onResize());
  }

  initSkyDome() {
    const skyGeo = new THREE.SphereGeometry(140, 28, 18);
    const skyMat = new THREE.ShaderMaterial({
      vertexShader: SKY_VERT,
      fragmentShader: SKY_FRAG,
      side: THREE.BackSide,
      depthWrite: false
    });
    const dome = new THREE.Mesh(skyGeo, skyMat);
    dome.renderOrder = -10;
    this.scene.add(dome);
  }

  initLights() {
    const hemi = new THREE.HemisphereLight(0xeef6ff, 0x1b2838, 1.12);
    this.scene.add(hemi);

    const key = new THREE.DirectionalLight(0xfffcf5, 1.55);
    key.position.set(12, 24, 14);
    this.scene.add(key);

    const rim = new THREE.DirectionalLight(0x38bdf8, 0.82);
    rim.position.set(-14, 12, -12);
    this.scene.add(rim);

    const warmFill = new THREE.DirectionalLight(0xffc278, 0.34);
    warmFill.position.set(8, -5, 14);
    this.scene.add(warmFill);
  }

  onResize() {
    if (!this.container) return;
    const w = this.container.clientWidth;
    const h = this.container.clientHeight;
    if (w <= 0 || h <= 0) return;
    this.camera.aspect = w / h;
    this.camera.updateProjectionMatrix();
    this.renderer.setSize(w, h, false);
    this.resizeSparkline();
    this.drawSparkline();
  }

  resizeSparkline() {
    if (!this.sparkCanvas) return;
    const rect = this.sparkCanvas.parentElement.getBoundingClientRect();
    const dpr = Math.min(window.devicePixelRatio || 1, 2);
    this.sparkCanvas.width = Math.max(200, Math.floor((rect.width - 20) * dpr));
    this.sparkCanvas.height = Math.max(40, Math.floor((rect.height - 12) * dpr));
  }

  async loadBootstrap() {
    try {
      this.setLoading(true, 'Preparing the 3D viewer…');
      const [topoRes, manRes] = await Promise.all([
        fetch('assets/3d/smpl_topology.json?v=sig2'),
        fetch('assets/3d/manifest.json?v=skate1')
      ]);
      this.topology = await topoRes.json();
      this.manifest = await manRes.json();
      this.renderSequencePills();
      this.initMeshPrimitives();
      this.resizeSparkline();
      await this.loadSequence(this.manifest[0].id);
      this.animate();
    } catch (err) {
      console.error('3D Studio init error:', err);
      this.setLoading(true, 'Failed to load 3D assets (serve over HTTP/localhost).');
    }
  }

  setLoading(show, msg = '') {
    if (!this.loadingEl) return;
    if (msg && this.loadingText) this.loadingText.textContent = msg;
    this.loadingEl.classList.toggle('hidden', !show);
  }

  renderSequencePills() {
    const wrap = document.getElementById('seq-selector-3d');
    if (!wrap) return;
    wrap.innerHTML = '';
    this.manifest.forEach((item, idx) => {
      const btn = document.createElement('button');
      btn.className = 'seq-pill' + (idx === 0 ? ' active' : '');
      btn.dataset.seqId = item.id;
      btn.innerHTML = `
        <span class="pill-name">${item.title}</span>
      `;
      btn.addEventListener('click', () => {
        wrap.querySelectorAll('.seq-pill').forEach(p => p.classList.remove('active'));
        btn.classList.add('active');
        this.loadSequence(item.id);
      });
      wrap.appendChild(btn);
    });
  }

  createContactShadowTexture() {
    const c = document.createElement('canvas');
    c.width = 128;
    c.height = 128;
    const ctx = c.getContext('2d');
    const g = ctx.createRadialGradient(64, 64, 6, 64, 64, 60);
    g.addColorStop(0.0, 'rgba(4, 8, 14, 0.56)');
    g.addColorStop(0.45, 'rgba(4, 8, 14, 0.24)');
    g.addColorStop(1.0, 'rgba(4, 8, 14, 0.0)');
    ctx.fillStyle = g;
    ctx.fillRect(0, 0, 128, 128);
    const tex = new THREE.CanvasTexture(c);
    tex.needsUpdate = true;
    return tex;
  }

  initMeshPrimitives() {
    this.scene.traverse(object => { if (object.isLight) object.layers.enable(1); });
    const nVerts = this.topology.n_verts;
    const indices = new Uint16Array(this.topology.faces);
    const shadowTex = this.createContactShadowTexture();

    MODEL_KEYS.forEach((key) => {
      const st = MODEL_STYLE[key];
      const geom = new THREE.BufferGeometry();
      const pos = new Float32Array(nVerts * 3);
      geom.setAttribute('position', new THREE.BufferAttribute(pos, 3));
      geom.setIndex(new THREE.BufferAttribute(indices, 1));
      geom.computeVertexNormals();

      const mat = new THREE.MeshStandardMaterial({
        color: st.color,
        roughness: st.roughness,
        metalness: st.metalness,
        transparent: st.transparent,
        opacity: st.opacity,
        emissive: st.emissive || 0x000000,
        emissiveIntensity: st.emissiveIntensity || 0,
        side: THREE.DoubleSide
      });

      const mesh = new THREE.Mesh(geom, mat);
      mesh.frustumCulled = false;
      mesh.layers.set(1);
      mesh.renderOrder = key === 'ours' ? 6 : 5;
      this.scene.add(mesh);
      this.meshes[key] = mesh;

      // Soft ground contact shadow disc beneath each actor
      const shGeo = new THREE.PlaneGeometry(1.05, 1.05);
      shGeo.rotateX(-Math.PI / 2);
      const shMat = new THREE.MeshBasicMaterial({
        map: shadowTex,
        transparent: true,
        depthWrite: false,
        opacity: key === 'ours' ? 0.85 : 0.45
      });
      const sh = new THREE.Mesh(shGeo, shMat);
      sh.renderOrder = 3;
      this.scene.add(sh);
      this.shadows[key] = sh;
    });

    this.camGroup = new THREE.Group();
    this.camFrustumActive = this.createFrustumWireframe(0x7ad63b, 0.40);
    this.camGroup.add(this.camFrustumActive);
    this.scene.add(this.camGroup);
  }

  updateMeshTopology(topology) {
    if (!topology || this.topology === topology) return;
    this.topology = topology;
    const indices = new Uint16Array(topology.faces);
    MODEL_KEYS.forEach(key => {
      const geometry = new THREE.BufferGeometry();
      geometry.setAttribute('position', new THREE.BufferAttribute(new Float32Array(topology.n_verts * 3), 3));
      geometry.setIndex(new THREE.BufferAttribute(indices, 1));
      this.meshes[key].geometry.dispose();
      this.meshes[key].geometry = geometry;
    });
  }

  createFrustumWireframe(colorHex, size = 0.4) {
    const z = size;
    const w = size * 0.68;
    const h = size * 0.46;
    const pts = [
      0,0,0, -w, h, z,   0,0,0,  w, h, z,
      0,0,0,  w,-h, z,   0,0,0, -w,-h, z,
      -w, h, z,  w, h, z,   w, h, z,  w,-h, z,
       w,-h, z, -w,-h, z,  -w,-h, z, -w, h, z,
      -w*0.35, h*1.02, z,  0, h*1.32, z,
       w*0.35, h*1.02, z,  0, h*1.32, z
    ];
    const g = new THREE.BufferGeometry();
    g.setAttribute('position', new THREE.Float32BufferAttribute(pts, 3));
    const m = new THREE.LineBasicMaterial({ color: colorHex, transparent: true, opacity: 0.90 });
    return new THREE.LineSegments(g, m);
  }

  parseGSplatBuffer(buffer) {
    const dv = new DataView(buffer);
    const magic = dv.getUint32(0, true);
    if (magic !== 0x4753504C) {
      throw new Error('Invalid .gsplat magic header');
    }
    const nSplats = dv.getUint32(4, true);
    const baseScale = dv.getFloat32(8, true);

    const centers = new Float32Array(nSplats * 3);
    const normals = new Float32Array(nSplats * 3);
    const scales = new Float32Array(nSplats);
    const colors = new Float32Array(nSplats * 4);

    let offset = 16;
    for (let i = 0; i < nSplats; i++) {
      const i3 = i * 3;
      const i4 = i * 4;
      centers[i3]     = dv.getFloat32(offset, true);
      centers[i3 + 1] = dv.getFloat32(offset + 4, true);
      centers[i3 + 2] = dv.getFloat32(offset + 8, true);

      const nx = dv.getInt8(offset + 12) / 127.0;
      const ny = dv.getInt8(offset + 13) / 127.0;
      const nz = dv.getInt8(offset + 14) / 127.0;
      const nl = Math.hypot(nx, ny, nz) || 1.0;
      normals[i3]     = nx / nl;
      normals[i3 + 1] = ny / nl;
      normals[i3 + 2] = nz / nl;

      const sc = dv.getUint8(offset + 15) / 128.0;
      scales[i] = Math.min(0.11, baseScale * Math.max(0.35, sc));

      colors[i4]     = dv.getUint8(offset + 16) / 255.0;
      colors[i4 + 1] = dv.getUint8(offset + 17) / 255.0;
      colors[i4 + 2] = dv.getUint8(offset + 18) / 255.0;
      colors[i4 + 3] = dv.getUint8(offset + 19) / 255.0;

      offset += 20;
    }

    return { nSplats, baseScale, centers, normals, scales, colors };
  }

  buildGSplatMesh(gsData, meta) {
    if (this.splatMesh) {
      this.scene.remove(this.splatMesh);
      this.splatMesh.geometry.dispose();
      this.splatMesh.material.dispose();
      this.splatMesh = null;
    }
    if (this.splatDepthMesh) {
      this.scene.remove(this.splatDepthMesh);
      this.splatDepthMesh.geometry.dispose();
      this.splatDepthMesh.material.dispose();
      this.splatDepthMesh = null;
    }
    this.splatRaw = null;
    if (!gsData) return;

    const traj = (meta && meta.trajectories && meta.trajectories.gt) ? meta.trajectories.gt : [];
    const stride = Math.max(1, Math.floor(traj.length / 72));
    const samples = [];
    for (let i = 0; i < traj.length; i += stride) samples.push(traj[i]);

    const nSplats = gsData.nSplats;
    const centers = new Float32Array(gsData.centers);
    const normals = new Float32Array(gsData.normals);
    const scales = new Float32Array(gsData.scales);
    const colors = new Float32Array(gsData.colors);

    // Subtle ground alignment + actor-body clearance so feet rest right on top of stairs
    if (samples.length > 0 && !meta.background_metric) {
      const diffs = [];
      for (let i = 0; i < nSplats; i += 2) {
        const sx = centers[i * 3], sy = centers[i * 3 + 1], sz = centers[i * 3 + 2];
        let bestD2 = 999.0, bestGy = 0.0;
        for (let k = 0; k < samples.length; k++) {
          const dx = sx - samples[k][0], dz = sz - samples[k][2];
          const d2 = dx * dx + dz * dz;
          if (d2 < bestD2) { bestD2 = d2; bestGy = samples[k][1]; }
        }
        if (bestD2 < 0.72) {
          const dy = sy - (bestGy - 0.94);
          if (dy > -0.55 && dy < 0.55) diffs.push(dy);
        }
      }
      let yShift = 0.14;
      if (diffs.length > 20) {
        diffs.sort((a, b) => a - b);
        const med = diffs[Math.floor(diffs.length * 0.56)];
        yShift = Math.max(0.06, Math.min(0.32, med + 0.06));
      }

      for (let i = 0; i < nSplats; i++) {
        centers[i * 3 + 1] -= yShift;
        const sx = centers[i * 3], sy = centers[i * 3 + 1], sz = centers[i * 3 + 2];
        for (let k = 0; k < samples.length; k++) {
          const dx = sx - samples[k][0], dz = sz - samples[k][2];
          if (dx * dx + dz * dz < 0.22) {
            const footY = samples[k][1] - 0.88;
            if (sy > footY && sy < samples[k][1] + 0.92) {
              scales[i] = 0.0;
              break;
            }
          }
        }
      }
    }

    // Store raw aligned arrays + pre-allocated sorted scratch arrays for zero-GC 12-bit counting sort
    this.splatRaw = {
      n: nSplats,
      centers,
      normals,
      scales,
      colors,
      sCenters: new Float32Array(centers),
      sNormals: new Float32Array(normals),
      sScales:  new Float32Array(scales),
      sColors:  new Float32Array(colors),
      depths:   new Float32Array(nSplats),
      counts:   new Int32Array(4096),
      order:    new Int32Array(nSplats)
    };
    this.sortState.ready = false;

    const quadPos = new Float32Array([
      -1, -1, 0,   1, -1, 0,   1,  1, 0,
      -1, -1, 0,   1,  1, 0,  -1,  1, 0
    ]);

    const geom = new THREE.InstancedBufferGeometry();
    geom.setAttribute('position', new THREE.BufferAttribute(quadPos, 3));
    geom.setAttribute('aCenter', new THREE.InstancedBufferAttribute(this.splatRaw.sCenters, 3));
    geom.setAttribute('aNormal', new THREE.InstancedBufferAttribute(this.splatRaw.sNormals, 3));
    geom.setAttribute('aScale',  new THREE.InstancedBufferAttribute(this.splatRaw.sScales, 1));
    geom.setAttribute('aColor',  new THREE.InstancedBufferAttribute(this.splatRaw.sColors, 4));
    geom.instanceCount = nSplats;

    // Pass 1 (renderOrder=1): Back-to-front depth-sorted velvety soft Gaussian color pass!
    // Runs BEFORE depth-write pass so overlapping Gaussians NEVER self-clip into fish scales!
    const colorMat = new THREE.ShaderMaterial({
      vertexShader: GSPLAT_VERT,
      fragmentShader: GSPLAT_COLOR_FRAG,
      uniforms: {
        uSplatScale: { value: this.splatScale },
        uRadiusMult: { value: 1.56 },
        uDepthBias:  { value: 0.0 },
        uOpacity:    { value: this.splatOpacity },
        uFogColor:   { value: this.bgColor.clone() },
        uFogDensity: { value: 0.011 }
      },
      transparent: true,
      depthTest: true,
      depthWrite: false,
      side: THREE.DoubleSide
    });
    const colorMesh = new THREE.Mesh(geom, colorMat);
    colorMesh.frustumCulled = false;
    colorMesh.renderOrder = 1;
    colorMesh.visible = this.visible.gsplat;
    this.scene.add(colorMesh);
    this.splatMesh = colorMesh;

    // Pass 2 (renderOrder=2): Depth-only terrain pass AFTER Gaussians, BEFORE SMPL meshes (renderOrder=5/6)
    const depthMat = new THREE.ShaderMaterial({
      vertexShader: GSPLAT_VERT,
      fragmentShader: GSPLAT_DEPTH_FRAG,
      uniforms: {
        uSplatScale: { value: this.splatScale },
        uRadiusMult: { value: 0.95 },
        uDepthBias:  { value: 0.04 },
        uOpacity:    { value: this.splatOpacity }
      },
      colorWrite: false,
      transparent: true,
      depthTest: true,
      depthWrite: true,
      side: THREE.DoubleSide
    });
    const depthMesh = new THREE.Mesh(geom, depthMat);
    depthMesh.frustumCulled = false;
    depthMesh.renderOrder = 2;
    depthMesh.visible = this.visible.gsplat;
    this.scene.add(depthMesh);
    this.splatDepthMesh = depthMesh;

    this.sortSplatsIfNeeded(true);
  }

  sortSplatsIfNeeded(force = false) {
    if (!this.splatRaw || !this.splatMesh || !this.visible.gsplat) return;

    const camDir = new THREE.Vector3();
    this.camera.getWorldDirection(camDir);
    const camPos = this.camera.position;

    if (!force && this.sortState.ready) {
      const angDiff = 1.0 - camDir.dot(this.sortState.lastCamDir);
      const posDiff = camPos.distanceToSquared(this.sortState.lastCamPos);
      if (angDiff < 0.0012 && posDiff < 0.04) return;
    }

    this.sortState.lastCamDir.copy(camDir);
    this.sortState.lastCamPos.copy(camPos);
    this.sortState.ready = true;

    const raw = this.splatRaw;
    const n = raw.n;
    const c = raw.centers;
    const depths = raw.depths;
    const dx = camDir.x, dy = camDir.y, dz = camDir.z;
    const px = camPos.x, py = camPos.y, pz = camPos.z;

    let minD = 1e9, maxD = -1e9;
    for (let i = 0; i < n; i++) {
      const i3 = i * 3;
      const d = (c[i3] - px) * dx + (c[i3 + 1] - py) * dy + (c[i3 + 2] - pz) * dz;
      depths[i] = d;
      if (d < minD) minD = d;
      if (d > maxD) maxD = d;
    }

    const B = 4096;
    const counts = raw.counts;
    counts.fill(0);
    const invSpan = (B - 1) / Math.max(1e-4, maxD - minD);

    // Back-to-front: bucket 0 = farthest (maxD), bucket B-1 = nearest (minD)
    for (let i = 0; i < n; i++) {
      const b = Math.max(0, Math.min(B - 1, ((maxD - depths[i]) * invSpan) | 0));
      counts[b]++;
    }
    let acc = 0;
    for (let b = 0; b < B; b++) {
      const cnt = counts[b];
      counts[b] = acc;
      acc += cnt;
    }
    const order = raw.order;
    for (let i = 0; i < n; i++) {
      const b = Math.max(0, Math.min(B - 1, ((maxD - depths[i]) * invSpan) | 0));
      order[counts[b]++] = i;
    }

    const sc = raw.sCenters, sn = raw.sNormals, ss = raw.sScales, sk = raw.sColors;
    const rc = raw.centers,  rn = raw.normals,  rs = raw.scales,  rk = raw.colors;
    for (let k = 0; k < n; k++) {
      const idx = order[k];
      const k3 = k * 3, i3 = idx * 3;
      const k4 = k * 4, i4 = idx * 4;
      sc[k3]     = rc[i3];     sc[k3 + 1] = rc[i3 + 1]; sc[k3 + 2] = rc[i3 + 2];
      sn[k3]     = rn[i3];     sn[k3 + 1] = rn[i3 + 1]; sn[k3 + 2] = rn[i3 + 2];
      ss[k]      = rs[idx];
      sk[k4]     = rk[i4];     sk[k4 + 1] = rk[i4 + 1]; sk[k4 + 2] = rk[i4 + 2]; sk[k4 + 3] = rk[i4 + 3];
    }

    const g = this.splatMesh.geometry;
    g.attributes.aCenter.needsUpdate = true;
    g.attributes.aNormal.needsUpdate = true;
    g.attributes.aScale.needsUpdate = true;
    g.attributes.aColor.needsUpdate = true;
  }

  async loadSequence(seqId) {
    const request = ++this.sequenceRequest;
    if (this.sourceVideo) this.sourceVideo.pause();
    this.setLoading(true, `Loading scene and motion data…`);
    try {
      const item = this.manifest.find(entry => entry.id === seqId);
      const assetBase = item?.asset_base || `assets/3d/${seqId}`;
      let data = this.cache.get(seqId);
      if (!data) {
        const [metaRes, binRes, gsRes, topoRes] = await Promise.all([
          fetch(`${assetBase}.json?v=replay-full-v2`),
          fetch(`${assetBase}_meshes.bin?v=replay-full-v2`),
          fetch(`${assetBase}.gsplat?v=replay-full-v2`).catch(() => null),
          item?.topology ? fetch(item.topology) : Promise.resolve(null)
        ]);
        if (!metaRes.ok || !binRes.ok) throw new Error('Replay data unavailable');
        const topology = topoRes ? await topoRes.json() : this.topology;
        const meta = await metaRes.json();
        const buf = await binRes.arrayBuffer();
        const int16 = new Int16Array(buf);
        let gsplat = null;
        if (gsRes && gsRes.ok) {
          const gsBuf = await gsRes.arrayBuffer();
          gsplat = this.parseGSplatBuffer(gsBuf);
        }
        if (int16.length !== 4 * meta.n_samples * meta.n_verts * 3) throw new Error('Incomplete replay mesh data');
        data = { meta, int16, gsplat, topology };
        this.cache.set(seqId, data);
      }

      if (request !== this.sequenceRequest) return;
      this.updateMeshTopology(data.topology);
      this.activeSeq = data;
      this.playhead = 0;
      this.setSourceVideo(this.manifest.find(item => item.id === seqId));

      this.buildGSplatMesh(data.gsplat, data.meta);
      this.rebuildSceneEnvironment(data.meta);
      this.updateSequenceCards(data.meta);
      this.updateSliderBounds(data.meta);
      this.applyCameraPreset(item?.initial_view || (seqId === this.manifest[0].id ? 'follow' : 'overview'), true);
      this.sortSplatsIfNeeded(true);
      this.updateFrameGeometry(0);
      this.syncVisibility();
      this.drawSparkline();

      this.setLoading(false);
    } catch (err) {
      if (request !== this.sequenceRequest) return;
      console.error('Sequence load error:', err);
      this.setLoading(true, `Error loading ${seqId}`);
    }
  }

  rebuildSceneEnvironment(meta) {
    Object.values(this.trails).forEach(obj => {
      this.scene.remove(obj);
      obj.geometry.dispose();
      obj.material.dispose();
    });
    this.trails = {};

    if (this.gridGroup) {
      this.scene.remove(this.gridGroup);
      this.gridGroup = null;
    }
    if (this.camFrustumTrail) {
      this.scene.remove(this.camFrustumTrail);
      this.camFrustumTrail = null;
    }
    if (this.startMarker) {
      this.scene.remove(this.startMarker);
      this.startMarker = null;
    }

    // Smooth 3D Tube Trajectories (sleek glowing cyan for TokCap, subtle ribbons for others)
    MODEL_KEYS.forEach((key) => {
      const traj = meta.trajectories[key];
      const step = Math.max(1, Math.floor(traj.length / 90));
      const pts = [];
      for (let i = 0; i < traj.length; i += step) {
        if (key === 'gt' && meta.gt_valid_samples && !meta.gt_valid_samples[i]) continue;
        pts.push(new THREE.Vector3(traj[i][0], traj[i][1] - 0.86, traj[i][2]));
      }
      if (pts.length < 2) return;
      const curve = new THREE.CatmullRomCurve3(pts);
      const radius = key === 'ours' ? 0.022 : (key === 'gt' ? 0.013 : 0.016);
      const g = new THREE.TubeGeometry(curve, Math.min(180, pts.length * 2), radius, 7, false);
      const m = new THREE.MeshStandardMaterial({
        color: MODEL_STYLE[key].color,
        emissive: MODEL_STYLE[key].color,
        emissiveIntensity: key === 'ours' ? 0.55 : 0.25,
        roughness: 0.35,
        transparent: true,
        opacity: key === 'ours' ? 0.96 : (key === 'gt' ? 0.52 : 0.72)
      });
      const tube = new THREE.Mesh(g, m);
      tube.renderOrder = 5;
      tube.visible = this.visible[key] && this.visible.trails;
      this.scene.add(tube);
      this.trails[key] = tube;
    });

    // Subtle Camera Frustum Rail
    const camTrailGroup = new THREE.Group();
    const nC = meta.cameras.ours_pos.length;
    const step = Math.max(1, Math.floor(nC / 10));
    for (let i = 0; i < nC; i += step) {
      const f = this.createFrustumWireframe(0x7ad63b, 0.22);
      f.material.opacity = 0.28;
      this.setPoseFromRotPos(f, meta.cameras.ours_rot[i], meta.cameras.ours_pos[i]);
      camTrailGroup.add(f);
    }
    const cArr = new Float32Array(nC * 3);
    for (let i = 0; i < nC; i++) {
      cArr[i * 3]     = meta.cameras.ours_pos[i][0];
      cArr[i * 3 + 1] = meta.cameras.ours_pos[i][1];
      cArr[i * 3 + 2] = meta.cameras.ours_pos[i][2];
    }
    const cg = new THREE.BufferGeometry();
    cg.setAttribute('position', new THREE.BufferAttribute(cArr, 3));
    const cLine = new THREE.Line(cg, new THREE.LineBasicMaterial({ color: 0x7ad63b, transparent: true, opacity: 0.42 }));
    camTrailGroup.add(cLine);
    camTrailGroup.visible = this.visible.cameras;
    this.scene.add(camTrailGroup);
    this.camFrustumTrail = camTrailGroup;

    // Custom Anti-Aliased Radial-Fade Architectural Floor Grid
    const bmin = meta.bbox.min;
    const bmax = meta.bbox.max;
    const cx = (bmin[0] + bmax[0]) * 0.5;
    const cz = (bmin[2] + bmax[2]) * 0.5;
    const span = Math.max(16, Math.hypot(bmax[0] - bmin[0], bmax[2] - bmin[2]) * 1.8);
    const gridRadius = span * 0.65;

    this.gridGroup = new THREE.Group();
    const planeGeo = new THREE.PlaneGeometry(gridRadius * 2.2, gridRadius * 2.2);
    planeGeo.rotateX(-Math.PI / 2);
    const planeMat = new THREE.ShaderMaterial({
      vertexShader: GRID_VERT,
      fragmentShader: GRID_FRAG,
      uniforms: { uGridRadius: { value: gridRadius } },
      transparent: true,
      depthWrite: false,
      side: THREE.DoubleSide
    });
    const gridPlane = new THREE.Mesh(planeGeo, planeMat);
    gridPlane.position.set(cx, Math.min(-0.05, bmin[1] - (meta.background_metric ? 0.05 : 1.05)), cz);
    gridPlane.renderOrder = 0;
    this.gridGroup.add(gridPlane);

    const ringGeo = new THREE.RingGeometry(0.28, 0.36, 36);
    ringGeo.rotateX(-Math.PI / 2);
    const ringMat = new THREE.MeshBasicMaterial({ color: 0x28b8f0, side: THREE.DoubleSide, transparent: true, opacity: 0.68 });
    this.startMarker = new THREE.Mesh(ringGeo, ringMat);
    const firstGT = meta.gt_valid_samples ? Math.max(0, meta.gt_valid_samples.findIndex(Boolean)) : 0;
    const p0 = meta.trajectories.gt[firstGT];
    this.startMarker.position.set(p0[0], p0[1] - 0.92, p0[2]);
    this.scene.add(this.startMarker);

    this.gridGroup.visible = this.visible.grid;
    this.scene.add(this.gridGroup);
  }

  setPoseFromRotPos(obj, rot9, pos3) {
    const m = new THREE.Matrix4();
    m.set(
      rot9[0], rot9[1], rot9[2], pos3[0],
      rot9[3], rot9[4], rot9[5], pos3[1],
      rot9[6], rot9[7], rot9[8], pos3[2],
      0,       0,       0,       1
    );
    obj.matrixAutoUpdate = false;
    obj.matrix.copy(m);
  }

  getFollowBounds(sampleFloat) {
    const meta = this.activeSeq.meta;
    const i = Math.max(0, Math.min(meta.n_samples - 1, Math.floor(sampleFloat)));
    const points = MODEL_KEYS.filter(key => this.visible[key] &&
      (key !== 'gt' || !meta.gt_valid_samples || meta.gt_valid_samples[i]))
      .map(key => this.getPelvisAt(sampleFloat, key));
    if (!points.length) points.push(this.getPelvisAt(sampleFloat, 'ours'));
    const min = [0, 1, 2].map(k => Math.min(...points.map(p => p[k])));
    const max = [0, 1, 2].map(k => Math.max(...points.map(p => p[k])));
    const target = new THREE.Vector3(...min.map((v, k) => (v + max[k]) * 0.5));
    target.y += 0.06;
    const radius = Math.hypot((max[0] - min[0]) / 2 + 0.4,
      (max[1] - min[1]) / 2 + 1.0, (max[2] - min[2]) / 2 + 0.4);
    const halfFov = Math.min(21 * Math.PI / 180,
      Math.atan(Math.tan(21 * Math.PI / 180) * this.camera.aspect));
    return { target, distance: Math.max(3.6, radius / Math.sin(halfFov) * 1.08) };
  }

  getFollowPosition(sampleFloat) {
    const meta = this.activeSeq.meta;
    const p = this.getPelvisAt(sampleFloat, 'ours');
    const i = Math.max(0, Math.min(meta.n_samples - 1, Math.floor(sampleFloat)));
    const j = Math.min(meta.n_samples - 1, i + 1);
    const a = sampleFloat - i;
    const c = meta.cameras.ours_pos[i].map((v, k) => v * (1 - a) + meta.cameras.ours_pos[j][k] * a);
    const dx = c[0] - p[0], dz = c[2] - p[2];
    const angle = Math.atan2(dx, dz) + 0.12;
    const elevation = Math.max(0.16, Math.min(0.42, Math.atan2(c[1] - p[1] + 0.2, Math.hypot(dx, dz))));
    const { target, distance } = this.getFollowBounds(sampleFloat);
    // Frame all visible methods while staying on the observed side of the scene.
    return target.clone().add(new THREE.Vector3(Math.sin(angle) * Math.cos(elevation),
      Math.sin(elevation), Math.cos(angle) * Math.cos(elevation)).multiplyScalar(distance));
  }

  applyCameraPreset(mode, immediate = false) {
    this.cameraMode = mode;
    this.setActiveCamBtn(mode);
    if (!this.activeSeq) return;

    const meta = this.activeSeq.meta;
    const bmin = meta.bbox.min;
    const bmax = meta.bbox.max;
    const cx = (bmin[0] + bmax[0]) * 0.5;
    const cy = (bmin[1] + bmax[1]) * 0.5;
    const cz = (bmin[2] + bmax[2]) * 0.5;
    const span = Math.max(5.8, Math.hypot(bmax[0] - bmin[0], bmax[1] - bmin[1], bmax[2] - bmin[2]));

    const id = meta.id || '';
    const isLongStreet = id.includes('P8_64');

    if (mode === 'overview') {
      if (isLongStreet) {
        // Wide hero 3/4 view from the open street side (-X) fitting the entire 60 m trajectory
        const d = span * 0.94;
        this.controls.target.set(cx + 0.6, cy + 0.1, cz);
        this.camera.position.set(cx - d * 0.88, cy + d * 0.54, cz - d * 0.24);
      } else {
        const p0 = this.getPelvisAt(0, 'ours');
        const tx = cx * 0.68 + p0[0] * 0.32;
        const ty = cy * 0.68 + p0[1] * 0.32 - 0.15;
        const tz = cz * 0.68 + p0[2] * 0.32;
        const d = Math.min(span * 0.52, 9.6);
        this.controls.target.set(tx, ty, tz);
        // Curated hero overview azimuth per sequence so stairs & actor always face the camera cleanly
        if (id.includes('P3_30')) {
          this.camera.position.set(tx + d * 0.95, ty + d * 0.72, tz + d * 0.45);
        } else if (id.includes('P7_56')) {
          this.camera.position.set(tx + d * 0.62, ty + d * 0.64, tz + d * 0.92);
        } else if (id.includes('P7_58')) {
          this.camera.position.set(tx + d * 0.48, ty + d * 0.52, tz + d * 0.96);
        } else {
          this.camera.position.set(tx + d * 0.84, ty + d * 0.58, tz + d * 0.86);
        }
      }
    } else if (mode === 'top') {
      this.controls.target.set(cx, cy, cz);
      if (isLongStreet) {
        // Orient the 60 m street horizontally across the widescreen canvas with clean margins
        this.camera.position.set(cx - 0.01, cy + span * 1.48, cz);
      } else {
        this.camera.position.set(cx, cy + span * 1.18, cz + 0.01);
      }
    } else if (mode === 'side') {
      this.controls.target.set(cx, cy, cz);
      const dx = Math.abs(bmax[0] - bmin[0]);
      const dz = Math.abs(bmax[2] - bmin[2]);
      if (isLongStreet) {
        this.camera.position.set(cx - span * 0.94, cy + 2.6, cz);
      } else if (dx >= dz) {
        this.camera.position.set(cx, cy + 1.1, cz + span * 0.92);
      } else {
        this.camera.position.set(cx + span * 0.92, cy + 1.1, cz);
      }
    } else if (mode === 'follow') {
      const p = this.getPelvisAt(this.playhead, 'ours');
      this.controls.target.copy(this.getFollowBounds(this.playhead).target);
      this.camera.position.copy(this.getFollowPosition(this.playhead));
    }
    if (immediate) this.controls.update();
    this.sortSplatsIfNeeded(true);
  }

  applyViewPreset(preset) {
    this.viewPreset = preset;
    if (preset === 'clean') {
      this.visible = { gsplat: true, ours: true, gt: true, onlinehmr: false, human3r: false, trails: true, cameras: true, grid: true };
    } else if (preset === 'compare') {
      this.visible = { gsplat: true, ours: true, gt: true, onlinehmr: true, human3r: true, trails: true, cameras: true, grid: true };
    } else if (preset === 'pure') {
      this.visible = { gsplat: true, ours: true, gt: false, onlinehmr: false, human3r: false, trails: true, cameras: false, grid: false };
    }
    document.querySelectorAll('.preset-btn[data-preset]').forEach(b => {
      b.classList.toggle('active', b.dataset.preset === preset);
    });
    this.syncToggleButtons();
    this.syncVisibility();
  }

  syncToggleButtons() {
    document.querySelectorAll('.layer-toggle[data-layer]').forEach(btn => {
      const layer = btn.dataset.layer;
      if (layer in this.visible) {
        btn.classList.toggle('active', !!this.visible[layer]);
      }
    });
  }

  setActiveCamBtn(mode) {
    document.querySelectorAll('.cam-btn[data-cam]').forEach(btn => {
      btn.classList.toggle('active', btn.dataset.cam === mode);
    });
  }

  getPelvisAt(sampleFloat, modelKey) {
    const traj = this.activeSeq.meta.trajectories[modelKey];
    const tNorm = sampleFloat / Math.max(1, this.activeSeq.meta.n_samples - 1);
    const f = tNorm * (traj.length - 1);
    const i0 = Math.floor(f);
    const i1 = Math.min(traj.length - 1, i0 + 1);
    const a = f - i0;
    return [
      traj[i0][0] * (1 - a) + traj[i1][0] * a,
      traj[i0][1] * (1 - a) + traj[i1][1] * a,
      traj[i0][2] * (1 - a) + traj[i1][2] * a
    ];
  }

  updateFrameGeometry(sampleFloat) {
    if (!this.activeSeq) return;
    const { meta, int16 } = this.activeSeq;
    const N = meta.n_samples;
    const V = meta.n_verts;
    const invScale = 1.0 / meta.scale;

    const i0 = Math.max(0, Math.min(N - 1, Math.floor(sampleFloat)));
    const i1 = Math.min(N - 1, i0 + 1);
    const alpha = sampleFloat - i0;
    const oneMinus = 1.0 - alpha;

    const modelStride = N * V * 3;
    const frameStride = V * 3;

    MODEL_KEYS.forEach((key, mIdx) => {
      const mesh = this.meshes[key];
      const sh = this.shadows[key];
      const annotated = meta.gt_valid_samples;
      mesh.visible = this.visible[key] && (key !== 'gt' || !annotated || (annotated[i0] && annotated[i1]));
      if (sh) sh.visible = mesh.visible;
      if (!mesh.visible) return;

      const posAttr = mesh.geometry.attributes.position;
      const dst = posAttr.array;
      const base0 = mIdx * modelStride + i0 * frameStride;
      const base1 = mIdx * modelStride + i1 * frameStride;

      let minY = 1e9, sumX = 0, sumZ = 0;
      if (alpha < 1e-4 || i0 === i1) {
        for (let k = 0; k < frameStride; k += 3) {
          const x = int16[base0 + k] * invScale;
          const y = int16[base0 + k + 1] * invScale;
          const z = int16[base0 + k + 2] * invScale;
          dst[k] = x; dst[k + 1] = y; dst[k + 2] = z;
          sumX += x; sumZ += z;
          if (y < minY) minY = y;
        }
      } else {
        for (let k = 0; k < frameStride; k += 3) {
          const x = (int16[base0 + k] * oneMinus + int16[base1 + k] * alpha) * invScale;
          const y = (int16[base0 + k + 1] * oneMinus + int16[base1 + k + 1] * alpha) * invScale;
          const z = (int16[base0 + k + 2] * oneMinus + int16[base1 + k + 2] * alpha) * invScale;
          dst[k] = x; dst[k + 1] = y; dst[k + 2] = z;
          sumX += x; sumZ += z;
          if (y < minY) minY = y;
        }
      }
      posAttr.needsUpdate = true;
      mesh.geometry.computeVertexNormals();

      if (sh) {
        sh.position.set(sumX / V, minY + 0.015, sumZ / V);
      }
    });

    if (this.camGroup) {
      this.camGroup.visible = this.visible.cameras;
      if (this.visible.cameras) {
        const p0 = meta.cameras.ours_pos[i0];
        const p1 = meta.cameras.ours_pos[i1];
        const pos = [
          p0[0] * oneMinus + p1[0] * alpha,
          p0[1] * oneMinus + p1[1] * alpha,
          p0[2] * oneMinus + p1[2] * alpha
        ];
        this.setPoseFromRotPos(this.camFrustumActive, meta.cameras.ours_rot[i0], pos);
      }
    }

    if (this.cameraMode === 'follow') {
      const p = this.getPelvisAt(sampleFloat, 'ours');
      const targetVec = this.getFollowBounds(sampleFloat).target;
      const blend = this.playing ? 0.14 : 1.0;
      this.controls.target.lerp(targetVec, blend);
      this.camera.position.lerp(this.getFollowPosition(sampleFloat), blend);
    }

    const origFrame = Math.round(meta.orig_frames[i0] * oneMinus + meta.orig_frames[i1] * alpha);
    if (this.sourceFrame) this.sourceFrame.textContent = `Frame ${origFrame}`;
    const slider = document.getElementById('timeline-3d');
    if (slider) slider.value = sampleFloat.toFixed(2);
    const frameReadout = document.getElementById('frame-readout-3d');
    if (frameReadout) frameReadout.textContent = `F ${String(origFrame).padStart(4, '0')} / ${meta.total_frames}`;

    const pf = meta.per_frame;
    const setTxt = (id, val) => { const el = document.getElementById(id); if (el) el.textContent = val; };
    const formatValue = (v, precision, unit = '') => Number.isFinite(v) ? `${v.toFixed(precision)}${unit}` : '—';
    setTxt('hud-ours-drift', formatValue(pf.ours_drift_mm[i0], 0, ' mm'));
    setTxt('hud-oh-drift',   formatValue(pf.oh_drift_mm[i0], 0, ' mm'));
    setTxt('hud-h3-drift',   formatValue(pf.h3_drift_mm[i0], 0, ' mm'));
    setTxt('hud-ours-acc',   formatValue(pf.ours_acc[i0], 1));
    setTxt('hud-oh-acc',     formatValue(pf.oh_acc[i0], 1));
    setTxt('hud-h3-acc',     formatValue(pf.h3_acc[i0], 1));
  }

  drawSparkline() {
    if (!this.sparkCtx || !this.activeSeq) return;
    const ctx = this.sparkCtx;
    const W = this.sparkCanvas.width;
    const H = this.sparkCanvas.height;
    const pf = this.activeSeq.meta.per_frame;
    const N = pf.ours_drift_mm.length;

    ctx.clearRect(0, 0, W, H);

    let maxVal = 250;
    for (let i = 0; i < N; i++) {
      maxVal = Math.max(maxVal, pf.ours_drift_mm[i], pf.oh_drift_mm[i], pf.h3_drift_mm[i]);
    }
    maxVal *= 1.08;

    ctx.strokeStyle = 'rgba(255,255,255,0.09)';
    ctx.lineWidth = 1;
    ctx.beginPath();
    ctx.moveTo(0, H * 0.5); ctx.lineTo(W, H * 0.5);
    ctx.stroke();

    const drawSeries = (arr, color, width) => {
      ctx.strokeStyle = color;
      ctx.lineWidth = width;
      ctx.beginPath();
      let drawing = false;
      for (let i = 0; i < N; i++) {
        if (!Number.isFinite(arr[i])) { drawing = false; continue; }
        const x = (i / Math.max(1, N - 1)) * W;
        const y = H - 6 - (Math.min(arr[i], maxVal) / maxVal) * (H - 18);
        if (!drawing) { ctx.moveTo(x, y); drawing = true; } else ctx.lineTo(x, y);
      }
      ctx.stroke();
    };

    drawSeries(pf.h3_drift_mm,   this.visible.human3r   ? 'rgba(188,136,237,0.85)' : 'rgba(188,136,237,0.28)', 1.6);
    drawSeries(pf.oh_drift_mm,   this.visible.onlinehmr ? 'rgba(245,155,102,0.85)' : 'rgba(245,155,102,0.28)', 1.7);
    if (this.visible.ours) drawSeries(pf.ours_drift_mm, '#28b8f0', 2.5);

    const px = (this.playhead / Math.max(1, N - 1)) * W;
    ctx.strokeStyle = 'rgba(255,255,255,0.88)';
    ctx.lineWidth = 1.6;
    ctx.beginPath();
    ctx.moveTo(px, 0); ctx.lineTo(px, H);
    ctx.stroke();
  }

  updateSliderBounds(meta) {
    const slider = document.getElementById('timeline-3d');
    if (slider) {
      slider.min = 0;
      slider.max = meta.n_samples - 1;
      slider.step = 0.05;
      slider.value = 0;
    }
  }

  updateSequenceCards(meta) {
    const grid = document.getElementById('seq-metrics-3d');
    if (!grid) return;
    const m = meta.metrics;
    const isFullSeq = meta.eval_scope === 'full_sequence';
    const cards = [
      { label: isFullSeq ? 'Full-Seq World (W ↓)' : 'World MPJPE (W ↓)',    unit: 'mm',   ours: m.ours.w,     oh: m.onlinehmr.w,     h3: m.human3r.w },
      { label: isFullSeq ? 'Full-Seq Aligned (WA ↓)' : 'World-Aligned (WA ↓)', unit: 'mm', ours: m.ours.wa,    oh: m.onlinehmr.wa,    h3: m.human3r.wa },
      { label: 'Root Error (RTE ↓)',                                         unit: '%',    ours: m.ours.rte,   oh: m.onlinehmr.rte,   h3: m.human3r.rte },
      { label: 'Accel Error (Smooth ↓)',                                     unit: 'm/s²', ours: m.ours.accel, oh: m.onlinehmr.accel, h3: m.human3r.accel }
    ];

    grid.innerHTML = cards.map(c => {
      const mx = Math.max(c.ours, c.oh, c.h3, 0.01);
      return `
        <div class="seq-metric-card">
          <div class="seq-metric-head">
            <span>${c.label}</span>
          </div>
          ${this.renderBarRow('TokCap',    c.ours, mx, c.unit, '#28b8f0', true)}
          ${this.renderBarRow('OnlineHMR', c.oh,   mx, c.unit, '#ffab76', false)}
          ${this.renderBarRow('Human3R',   c.h3,   mx, c.unit, '#cba1f5', false)}
        </div>
      `;
    }).join('');
  }

  renderBarRow(name, val, maxVal, unit, color, bold) {
    const pct = Math.max(6, Math.min(100, (val / maxVal) * 100));
    const valStr = unit === '%' ? `${val.toFixed(2)}%` : `${val.toFixed(2)} ${unit}`;
    return `
      <div class="metric-bar-row">
        <div class="metric-bar-meta">
          <span style="color:${bold ? '#f4f7fa' : '#94a3b8'};font-weight:${bold ? 600 : 400}">${name}</span>
          <span class="val" style="color:${bold ? color : '#cbd5e1'}">${valStr}</span>
        </div>
        <div class="metric-bar-track">
          <div class="metric-bar-fill" style="width:${pct.toFixed(1)}%;background:${color};"></div>
        </div>
      </div>
    `;
  }

  setSourceVideo(item) {
    if (!this.sourceVideo || !this.sourceInset) return;
    const video = this.sourceVideo;
    this.sourceFps = item?.input_fps || 30;
    this.sourceInset.hidden = true;
    video.pause();
    if (item?.input_video) {
      video.muted = true;
      video.src = item.input_video;
      video.load();
    } else {
      video.removeAttribute('src');
      video.load();
    }
  }

  sampleToVideoTime(sample) {
    const frames = this.activeSeq.meta.orig_frames;
    const i = Math.floor(sample);
    const j = Math.min(frames.length - 1, i + 1);
    return (frames[i] + (sample - i) * (frames[j] - frames[i])) / this.sourceFps;
  }

  videoTimeToSample(time) {
    const frames = this.activeSeq.meta.orig_frames;
    const frame = time * this.sourceFps;
    let lo = 0;
    let hi = frames.length - 1;
    if (frame <= frames[lo]) return lo;
    if (frame >= frames[hi]) return hi;
    while (hi - lo > 1) {
      const mid = (lo + hi) >> 1;
      if (frames[mid] <= frame) lo = mid;
      else hi = mid;
    }
    return lo + (frame - frames[lo]) / (frames[hi] - frames[lo]);
  }

  updatePlayback() {
    const video = this.sourceVideo;
    if (video && video.readyState >= HTMLMediaElement.HAVE_METADATA) {
      video.playbackRate = this.speed;
      if (this.playing && this.inView) video.play().catch(() => {});
      else video.pause();
    }
    const button = document.getElementById('play-btn-3d');
    if (button) {
      button.textContent = this.playing ? '❚❚' : '▶';
      button.setAttribute('aria-label', this.playing ? 'Pause 3D replay and input video' : 'Play 3D replay and input video');
    }
  }

  seekToSample(sample) {
    if (!this.activeSeq) return;
    this.playhead = Math.max(0, Math.min(this.activeSeq.meta.n_samples - 1, sample));
    if (this.sourceVideo?.readyState >= HTMLMediaElement.HAVE_METADATA) {
      this.sourceVideo.currentTime = this.sampleToVideoTime(this.playhead);
    }
    this.updateFrameGeometry(this.playhead);
    this.drawSparkline();
  }

  bindUI() {
    if (this.sourceVideo) {
      this.sourceVideo.addEventListener('loadedmetadata', () => {
        const aspect = this.sourceVideo.videoWidth / this.sourceVideo.videoHeight;
        if (Number.isFinite(aspect) && aspect > 0) {
          this.sourceInset.style.setProperty('--input-aspect', aspect);
          this.sourceInset.classList.toggle('is-portrait', aspect < 1);
        }
        this.sourceInset.hidden = false;
        this.seekToSample(this.playhead);
        this.updatePlayback();
      });
      this.sourceVideo.addEventListener('error', () => {
        this.sourceInset.hidden = true;
      });
    }

    const playBtn = document.getElementById('play-btn-3d');
    if (playBtn) {
      playBtn.addEventListener('click', () => {
        this.playing = !this.playing;
        this.updatePlayback();
      });
    }

    const slider = document.getElementById('timeline-3d');
    if (slider) {
      slider.addEventListener('input', (e) => {
        this.seekToSample(parseFloat(e.target.value));
      });
    }

    if (this.sparkCanvas) {
      let dragging = false;
      const scrub = (ev) => {
        if (!this.activeSeq) return;
        const rect = this.sparkCanvas.getBoundingClientRect();
        const t = Math.max(0, Math.min(1, (ev.clientX - rect.left) / rect.width));
        this.seekToSample(t * (this.activeSeq.meta.n_samples - 1));
      };
      this.sparkCanvas.addEventListener('pointerdown', (e) => { dragging = true; scrub(e); });
      window.addEventListener('pointermove', (e) => { if (dragging) scrub(e); });
      window.addEventListener('pointerup', () => { dragging = false; });
    }

    document.querySelectorAll('.speed-btn[data-speed3d]').forEach(btn => {
      btn.addEventListener('click', () => {
        this.speed = parseFloat(btn.dataset.speed3d);
        this.updatePlayback();
        document.querySelectorAll('.speed-btn[data-speed3d]').forEach(b => b.classList.remove('active'));
        btn.classList.add('active');
      });
    });

    document.querySelectorAll('.cam-btn[data-cam]').forEach(btn => {
      btn.addEventListener('click', () => {
        this.applyCameraPreset(btn.dataset.cam, false);
      });
    });

    document.querySelectorAll('.preset-btn[data-preset]').forEach(btn => {
      btn.addEventListener('click', () => {
        this.applyViewPreset(btn.dataset.preset);
      });
    });

    document.querySelectorAll('.layer-toggle').forEach(btn => {
      btn.addEventListener('click', () => {
        const layer = btn.dataset.layer;
        this.visible[layer] = !this.visible[layer];
        btn.classList.toggle('active', this.visible[layer]);
        document.querySelectorAll('.preset-btn[data-preset]').forEach(b => b.classList.remove('active'));
        this.syncVisibility();
      });
    });

    const scaleSlider = document.getElementById('gsplat-scale-slider');
    const scaleVal = document.getElementById('gsplat-scale-val');
    if (scaleSlider) {
      scaleSlider.value = this.splatScale.toFixed(2);
      if (scaleVal) scaleVal.textContent = `${this.splatScale.toFixed(2)}×`;
      scaleSlider.addEventListener('input', (e) => {
        this.splatScale = parseFloat(e.target.value);
        if (scaleVal) scaleVal.textContent = `${this.splatScale.toFixed(2)}×`;
        if (this.splatMesh) this.splatMesh.material.uniforms.uSplatScale.value = this.splatScale;
        if (this.splatDepthMesh) this.splatDepthMesh.material.uniforms.uSplatScale.value = this.splatScale;
      });
    }

    const opSlider = document.getElementById('gsplat-opacity-slider');
    const opVal = document.getElementById('gsplat-opacity-val');
    if (opSlider) {
      opSlider.value = this.splatOpacity.toFixed(2);
      if (opVal) opVal.textContent = `${Math.round(this.splatOpacity * 100)}%`;
      opSlider.addEventListener('input', (e) => {
        this.splatOpacity = parseFloat(e.target.value);
        if (opVal) opVal.textContent = `${Math.round(this.splatOpacity * 100)}%`;
        if (this.splatMesh) this.splatMesh.material.uniforms.uOpacity.value = this.splatOpacity;
        if (this.splatDepthMesh) this.splatDepthMesh.material.uniforms.uOpacity.value = this.splatOpacity;
      });
    }
  }

  syncVisibility() {
    if (this.splatMesh) this.splatMesh.visible = this.visible.gsplat;
    if (this.splatDepthMesh) this.splatDepthMesh.visible = this.visible.gsplat;
    MODEL_KEYS.forEach((key) => {
      if (this.meshes[key]) this.meshes[key].visible = this.visible[key];
      if (this.shadows[key]) this.shadows[key].visible = this.visible[key];
      if (this.trails[key]) this.trails[key].visible = this.visible[key] && this.visible.trails;
    });
    if (this.camGroup) this.camGroup.visible = this.visible.cameras;
    if (this.camFrustumTrail) this.camFrustumTrail.visible = this.visible.cameras;
    if (this.gridGroup) this.gridGroup.visible = this.visible.grid;
    if (this.activeSeq) this.updateFrameGeometry(this.playhead);
    this.drawSparkline();
  }

  animate() {
    requestAnimationFrame(() => this.animate());
    if (!this.inView) return;
    const now = performance.now();
    const dt = Math.min(0.1, (now - this.lastTime) / 1000);
    this.lastTime = now;

    if (this.activeSeq && this.playing) {
      const meta = this.activeSeq.meta;
      const video = this.sourceVideo;
      if (video && !video.paused && video.readyState >= HTMLMediaElement.HAVE_METADATA) {
        if (!video.seeking) this.playhead = this.videoTimeToSample(video.currentTime);
      } else {
        this.playhead += dt * meta.eff_fps * this.speed;
        if (this.playhead >= meta.n_samples - 1) this.playhead = 0;
      }
      this.updateFrameGeometry(this.playhead);
      this.drawSparkline();
    }

    this.controls.update();
    this.sortSplatsIfNeeded(false);
    // Compare bodies in a separate depth layer. Incomplete scene geometry
    // must not erase predictions or GT; mesh-to-mesh depth remains intact.
    this.renderer.autoClear = false;
    this.renderer.clear();
    this.camera.layers.set(0);
    this.renderer.render(this.scene, this.camera);
    this.renderer.clearDepth();
    const background = this.scene.background;
    this.scene.background = null;
    this.camera.layers.set(1);
    this.renderer.render(this.scene, this.camera);
    this.scene.background = background;
    this.camera.layers.set(0);
  }
}

// Avoid loading the full scene and video until the studio approaches the viewport.
const studio = document.getElementById('studio-3d');
const observer = new IntersectionObserver(([entry]) => {
  if (!entry.isIntersecting) return;
  observer.disconnect();
  try {
    window.tokcap3D = new TokCap3DStudio();
  } catch (error) {
    console.warn('3D replay unavailable.', error);
    document.querySelector('#viewer-loading').textContent = 'Interactive replay requires WebGL. The comparison videos above are still available.';
    studio.querySelector('.studio-controls').hidden = true;
    studio.querySelector('.hud-bottom-left').hidden = true;
  }
}, {rootMargin:'240px 0px'});
observer.observe(studio);
