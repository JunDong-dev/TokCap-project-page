/* ==========================================================================
   TokCap Interactive 3D World-Space Trajectory & SMPL Mesh Replay Studio
   Renders real 920-vertex manifold SMPL meshes, camera frustums, world
   trajectories, and live synchronized per-frame error telemetry at 60 FPS.
   ========================================================================== */

import * as THREE from 'three';
import { OrbitControls } from 'three/addons/controls/OrbitControls.js';

const MODEL_KEYS = ['gt', 'ours', 'onlinehmr', 'human3r'];
const MODEL_STYLE = {
  gt:        { name: 'Ground Truth', color: 0x94a3b8, hex: '#64748b', opacity: 0.45, transparent: true,  roughness: 0.58, metalness: 0.04 },
  ours:      { name: 'TokCap (Ours)',color: 0x0284c7, hex: '#0284c7', opacity: 0.96, transparent: false, roughness: 0.34, metalness: 0.14, emissive: 0x0369a1, emissiveIntensity: 0.16 },
  onlinehmr: { name: 'OnlineHMR',    color: 0xe11d48, hex: '#e11d48', opacity: 0.88, transparent: true,  roughness: 0.44, metalness: 0.06 },
  human3r:   { name: 'Human3R',      color: 0xd97706, hex: '#d97706', opacity: 0.88, transparent: true,  roughness: 0.44, metalness: 0.06 }
};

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

    // Playback state
    this.playing = true;
    this.speed = 1.0;
    this.playhead = 0.0; // float sample index in [0, n_samples - 1]
    this.lastTime = performance.now();
    this.cameraMode = 'overview'; // follow | overview | top | side

    // Layer visibility
    this.visible = {
      gt: true,
      ours: true,
      onlinehmr: true,
      human3r: true,
      trails: true,
      cameras: true,
      grid: true
    };

    // Scene objects
    this.meshes = {};
    this.trails = {};
    this.camGroup = null;
    this.camFrustumActive = null;
    this.camFrustumTrail = null;
    this.gridGroup = null;
    this.startMarker = null;

    this.initRenderer();
    this.initLights();
    this.bindUI();
    this.loadBootstrap();
  }

  initRenderer() {
    const w = this.container.clientWidth || 960;
    const h = this.container.clientHeight || 540;

    this.scene = new THREE.Scene();
    this.scene.fog = new THREE.FogExp2(0xeef3f9, 0.008);

    this.camera = new THREE.PerspectiveCamera(44, w / h, 0.05, 250);
    this.camera.position.set(8, 6, 10);

    this.renderer = new THREE.WebGLRenderer({
      canvas: this.canvas,
      antialias: true,
      alpha: true,
      powerPreference: 'high-performance'
    });
    this.renderer.setPixelRatio(Math.min(window.devicePixelRatio || 1, 2));
    this.renderer.setSize(w, h, false);
    this.renderer.toneMapping = THREE.ACESFilmicToneMapping;
    this.renderer.toneMappingExposure = 1.12;

    this.controls = new OrbitControls(this.camera, this.canvas);
    this.controls.enableDamping = true;
    this.controls.dampingFactor = 0.07;
    this.controls.maxDistance = 80;
    this.controls.minDistance = 1.2;

    // If user manually drags camera while in follow mode, keep smooth feel
    this.controls.addEventListener('start', () => {
      if (this.cameraMode !== 'follow') {
        this.setActiveCamBtn(null);
      }
    });

    window.addEventListener('resize', () => this.onResize());
  }

  initLights() {
    const hemi = new THREE.HemisphereLight(0xffffff, 0xcbd5e1, 1.15);
    this.scene.add(hemi);

    const key = new THREE.DirectionalLight(0xffffff, 1.25);
    key.position.set(12, 22, 14);
    this.scene.add(key);

    const rim = new THREE.DirectionalLight(0x38bdf8, 0.45);
    rim.position.set(-14, 10, -12);
    this.scene.add(rim);

    const fill = new THREE.DirectionalLight(0xf1f5f9, 0.35);
    fill.position.set(0, -8, 12);
    this.scene.add(fill);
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
      this.setLoading(true, 'Loading watertight SMPL topology & manifest...');
      const [topoRes, manRes] = await Promise.all([
        fetch('assets/3d/smpl_topology.json?v=clean5'),
        fetch('assets/3d/manifest.json?v=clean5')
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
        <span class="pill-badge">${item.tag}</span>
      `;
      btn.addEventListener('click', () => {
        wrap.querySelectorAll('.seq-pill').forEach(p => p.classList.remove('active'));
        btn.classList.add('active');
        this.loadSequence(item.id);
      });
      wrap.appendChild(btn);
    });
  }

  initMeshPrimitives() {
    const nVerts = this.topology.n_verts;
    const indices = new Uint16Array(this.topology.faces);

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
      this.scene.add(mesh);
      this.meshes[key] = mesh;
    });

    // Camera frustum wireframe (TokCap causal metric VO camera)
    this.camGroup = new THREE.Group();
    this.camFrustumActive = this.createFrustumWireframe(0x14b8a6, 0.42);
    this.camGroup.add(this.camFrustumActive);
    this.scene.add(this.camGroup);
  }

  createFrustumWireframe(colorHex, size = 0.4) {
    const z = size;
    const w = size * 0.68;
    const h = size * 0.46;
    const pts = [
      // Apex to 4 corners
      0,0,0, -w, h, z,   0,0,0,  w, h, z,
      0,0,0,  w,-h, z,   0,0,0, -w,-h, z,
      // Image plane rectangle
      -w, h, z,  w, h, z,   w, h, z,  w,-h, z,
       w,-h, z, -w,-h, z,  -w,-h, z, -w, h, z,
      // Up-direction indicator triangle
      -w*0.35, h*1.02, z,  0, h*1.32, z,
       w*0.35, h*1.02, z,  0, h*1.32, z
    ];
    const g = new THREE.BufferGeometry();
    g.setAttribute('position', new THREE.Float32BufferAttribute(pts, 3));
    const m = new THREE.LineBasicMaterial({ color: colorHex, transparent: true, opacity: 0.95 });
    return new THREE.LineSegments(g, m);
  }

  async loadSequence(seqId) {
    this.setLoading(true, `Streaming 3D meshes & trajectories (${seqId})...`);
    try {
      let data = this.cache.get(seqId);
      if (!data) {
        const [metaRes, binRes] = await Promise.all([
          fetch(`assets/3d/${seqId}.json?v=clean4`),
          fetch(`assets/3d/${seqId}_meshes.bin?v=clean4`)
        ]);
        const meta = await metaRes.json();
        const buf = await binRes.arrayBuffer();
        const int16 = new Int16Array(buf);
        data = { meta, int16 };
        this.cache.set(seqId, data);
      }

      this.activeSeq = data;
      this.playhead = 0;

      this.rebuildSceneEnvironment(data.meta);
      this.updateSequenceCards(data.meta);
      this.updateSliderBounds(data.meta);
      this.applyCameraPreset('overview', true);
      this.updateFrameGeometry(0);
      this.drawSparkline();

      const chip = document.getElementById('hud-seq-title');
      if (chip) chip.textContent = `${data.meta.title} (${data.meta.total_frames.toLocaleString()} frames)`;

      this.setLoading(false);
    } catch (err) {
      console.error('Sequence load error:', err);
      this.setLoading(true, `Error loading ${seqId}`);
    }
  }

  rebuildSceneEnvironment(meta) {
    // Clear old trails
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

    // Build trajectory lines for all 4 models
    MODEL_KEYS.forEach((key) => {
      const traj = meta.trajectories[key];
      const arr = new Float32Array(traj.length * 3);
      for (let i = 0; i < traj.length; i++) {
        arr[i * 3]     = traj[i][0];
        arr[i * 3 + 1] = traj[i][1];
        arr[i * 3 + 2] = traj[i][2];
      }
      const g = new THREE.BufferGeometry();
      g.setAttribute('position', new THREE.BufferAttribute(arr, 3));
      const m = new THREE.LineBasicMaterial({
        color: MODEL_STYLE[key].color,
        transparent: true,
        opacity: key === 'ours' ? 1.0 : (key === 'gt' ? 0.72 : 0.78)
      });
      const line = new THREE.Line(g, m);
      line.visible = this.visible[key] && this.visible.trails;
      this.scene.add(line);
      this.trails[key] = line;
    });

    // Sparse teal camera frustum breadcrumbs along TokCap camera path
    const camTrailGroup = new THREE.Group();
    const nC = meta.cameras.ours_pos.length;
    const step = Math.max(1, Math.floor(nC / 14));
    for (let i = 0; i < nC; i += step) {
      const f = this.createFrustumWireframe(0x14b8a6, 0.25);
      f.material.opacity = 0.28;
      this.setPoseFromRotPos(f, meta.cameras.ours_rot[i], meta.cameras.ours_pos[i]);
      camTrailGroup.add(f);
    }
    // Also draw camera path line
    const cArr = new Float32Array(nC * 3);
    for (let i = 0; i < nC; i++) {
      cArr[i * 3] = meta.cameras.ours_pos[i][0];
      cArr[i * 3 + 1] = meta.cameras.ours_pos[i][1];
      cArr[i * 3 + 2] = meta.cameras.ours_pos[i][2];
    }
    const cg = new THREE.BufferGeometry();
    cg.setAttribute('position', new THREE.BufferAttribute(cArr, 3));
    const cLine = new THREE.Line(cg, new THREE.LineBasicMaterial({ color: 0x14b8a6, transparent: true, opacity: 0.42 }));
    camTrailGroup.add(cLine);
    camTrailGroup.visible = this.visible.cameras;
    this.scene.add(camTrailGroup);
    this.camFrustumTrail = camTrailGroup;

    // Dynamic ground grid centered on sequence bounding box
    const bmin = meta.bbox.min;
    const bmax = meta.bbox.max;
    const cx = (bmin[0] + bmax[0]) * 0.5;
    const cz = (bmin[2] + bmax[2]) * 0.5;
    const span = Math.max(14, Math.hypot(bmax[0] - bmin[0], bmax[2] - bmin[2]) * 1.55);
    const gridSize = Math.ceil(span / 2) * 2;
    const divs = Math.min(48, Math.max(16, Math.round(gridSize)));

    this.gridGroup = new THREE.Group();
    const grid = new THREE.GridHelper(gridSize, divs, 0x94a3b8, 0xcbd5e1);
    grid.position.set(cx, Math.min(0, bmin[1] - 0.92), cz);
    this.gridGroup.add(grid);

    // Subtle start ring on ground at origin
    const ringGeo = new THREE.RingGeometry(0.32, 0.42, 32);
    ringGeo.rotateX(-Math.PI / 2);
    const ringMat = new THREE.MeshBasicMaterial({ color: 0x0284c7, side: THREE.DoubleSide, transparent: true, opacity: 0.65 });
    this.startMarker = new THREE.Mesh(ringGeo, ringMat);
    this.startMarker.position.set(0, 0.01, 0);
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
    const span = Math.max(6.5, Math.hypot(bmax[0] - bmin[0], bmax[1] - bmin[1], bmax[2] - bmin[2]));

    if (mode === 'overview') {
      this.controls.target.set(cx, cy, cz);
      this.camera.position.set(cx + span * 0.72, cy + span * 0.52, cz + span * 0.78);
    } else if (mode === 'top') {
      this.controls.target.set(cx, cy, cz);
      this.camera.position.set(cx, cy + span * 1.28, cz + 0.01);
    } else if (mode === 'side') {
      this.controls.target.set(cx, cy, cz);
      const dx = Math.abs(bmax[0] - bmin[0]);
      const dz = Math.abs(bmax[2] - bmin[2]);
      if (dx >= dz) {
        this.camera.position.set(cx, cy + 1.2, cz + span * 1.05);
      } else {
        this.camera.position.set(cx + span * 1.05, cy + 1.2, cz);
      }
    } else if (mode === 'follow') {
      const p = this.getPelvisAt(this.playhead, 'ours');
      this.controls.target.set(p[0], p[1] + 0.2, p[2]);
      this.camera.position.set(p[0] + 4.2, p[1] + 2.4, p[2] + 4.6);
    }
    if (immediate) this.controls.update();
  }

  setActiveCamBtn(mode) {
    document.querySelectorAll('.cam-btn').forEach(btn => {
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
      mesh.visible = this.visible[key];
      if (!mesh.visible) return;

      const posAttr = mesh.geometry.attributes.position;
      const dst = posAttr.array;
      const base0 = mIdx * modelStride + i0 * frameStride;
      const base1 = mIdx * modelStride + i1 * frameStride;

      if (alpha < 1e-4 || i0 === i1) {
        for (let k = 0; k < frameStride; k++) {
          dst[k] = int16[base0 + k] * invScale;
        }
      } else {
        for (let k = 0; k < frameStride; k++) {
          dst[k] = (int16[base0 + k] * oneMinus + int16[base1 + k] * alpha) * invScale;
        }
      }
      posAttr.needsUpdate = true;
      mesh.geometry.computeVertexNormals();
    });

    // Update active camera frustum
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

    // Smooth camera follow
    if (this.cameraMode === 'follow') {
      const p = this.getPelvisAt(sampleFloat, 'ours');
      const targetVec = new THREE.Vector3(p[0], p[1] + 0.15, p[2]);
      const delta = targetVec.clone().sub(this.controls.target);
      this.controls.target.lerp(targetVec, 0.14);
      this.camera.position.addScaledVector(delta, 0.14);
    }

    // Update HUD readouts
    const origFrame = meta.orig_frames[i0];
    const slider = document.getElementById('timeline-3d');
    if (slider) slider.value = sampleFloat.toFixed(2);
    const frameReadout = document.getElementById('frame-readout-3d');
    if (frameReadout) frameReadout.textContent = `F ${String(origFrame).padStart(4, '0')} / ${meta.total_frames}`;

    const pf = meta.per_frame;
    const setTxt = (id, val) => { const el = document.getElementById(id); if (el) el.textContent = val; };
    setTxt('hud-ours-drift', `${pf.ours_drift_mm[i0].toFixed(0)} mm`);
    setTxt('hud-oh-drift',   `${pf.oh_drift_mm[i0].toFixed(0)} mm`);
    setTxt('hud-h3-drift',   `${pf.h3_drift_mm[i0].toFixed(0)} mm`);
    setTxt('hud-ours-acc',   `${pf.ours_acc[i0].toFixed(1)}`);
    setTxt('hud-oh-acc',     `${pf.oh_acc[i0].toFixed(1)}`);
    setTxt('hud-h3-acc',     `${pf.h3_acc[i0].toFixed(1)}`);
  }

  drawSparkline() {
    if (!this.sparkCtx || !this.activeSeq) return;
    const ctx = this.sparkCtx;
    const W = this.sparkCanvas.width;
    const H = this.sparkCanvas.height;
    const pf = this.activeSeq.meta.per_frame;
    const N = pf.ours_drift_mm.length;

    ctx.clearRect(0, 0, W, H);

    // Determine Y max cleanly (95th percentile clamped)
    let maxVal = 250;
    for (let i = 0; i < N; i++) {
      maxVal = Math.max(maxVal, pf.ours_drift_mm[i], pf.oh_drift_mm[i], pf.h3_drift_mm[i]);
    }
    maxVal = Math.min(maxVal * 1.08, 2200);

    // Subtle horizontal grid
    ctx.strokeStyle = 'rgba(15,23,42,0.08)';
    ctx.lineWidth = 1;
    ctx.beginPath();
    ctx.moveTo(0, H * 0.5); ctx.lineTo(W, H * 0.5);
    ctx.stroke();

    const drawSeries = (arr, color, width) => {
      ctx.strokeStyle = color;
      ctx.lineWidth = width;
      ctx.beginPath();
      for (let i = 0; i < N; i++) {
        const x = (i / Math.max(1, N - 1)) * W;
        const y = H - 6 - (Math.min(arr[i], maxVal) / maxVal) * (H - 18);
        if (i === 0) ctx.moveTo(x, y); else ctx.lineTo(x, y);
      }
      ctx.stroke();
    };

    if (this.visible.human3r)   drawSeries(pf.h3_drift_mm,   'rgba(217,119,6,0.82)', 1.6);
    if (this.visible.onlinehmr) drawSeries(pf.oh_drift_mm,   'rgba(225,29,72,0.85)', 1.8);
    if (this.visible.ours)      drawSeries(pf.ours_drift_mm, '#0284c7', 2.4);

    // Playhead cursor
    const px = (this.playhead / Math.max(1, N - 1)) * W;
    ctx.strokeStyle = '#0f172a';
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
    const cards = [
      { label: 'World MPJPE (W ↓)', unit: 'mm',   k: 'w',     ours: m.ours.w,     oh: m.onlinehmr.w,     h3: m.human3r.w },
      { label: 'World-Aligned (WA ↓)', unit: 'mm',k: 'wa',    ours: m.ours.wa,    oh: m.onlinehmr.wa,    h3: m.human3r.wa },
      { label: 'Root Trans. Err (RTE ↓)', unit: '%', k: 'rte',ours: m.ours.rte,   oh: m.onlinehmr.rte,   h3: m.human3r.rte },
      { label: 'Accel Error (Smooth ↓)', unit: 'm/s²', k: 'accel', ours: m.ours.accel, oh: m.onlinehmr.accel, h3: m.human3r.accel }
    ];

    grid.innerHTML = cards.map(c => {
      const mx = Math.max(c.ours, c.oh, c.h3, 0.01);
      const bestBase = Math.min(c.oh, c.h3);
      const isBest = c.ours <= bestBase;
      const pct = ((bestBase - c.ours) / bestBase * 100);
      const chipText = isBest ? `#1 (${pct >= 0.5 ? '-' + pct.toFixed(0) + '%' : 'Best'})` : `vs ${bestBase.toFixed(1)}`;
      return `
        <div class="seq-metric-card">
          <div class="seq-metric-head">
            <span>${c.label}</span>
            <span class="win-chip" style="${isBest ? '' : 'background:#eff6ff;border-color:#bfdbfe;color:#0284c7;'}">${chipText}</span>
          </div>
          ${this.renderBarRow('TokCap',    c.ours, mx, c.unit, '#0284c7', true)}
          ${this.renderBarRow('OnlineHMR', c.oh,   mx, c.unit, '#e11d48', false)}
          ${this.renderBarRow('Human3R',   c.h3,   mx, c.unit, '#d97706', false)}
        </div>
      `;
    }).join('');
  }

  renderBarRow(name, val, maxVal, unit, color, bold) {
    const pct = Math.max(6, Math.min(100, (val / maxVal) * 100));
    return `
      <div class="metric-bar-row">
        <div class="metric-bar-meta">
          <span style="color:${bold ? '#0f172a' : '#475569'};font-weight:${bold ? 600 : 400}">${name}</span>
          <span class="val" style="color:${bold ? color : '#334155'}">${val.toFixed(2)} ${unit}</span>
        </div>
        <div class="metric-bar-track">
          <div class="metric-bar-fill" style="width:${pct.toFixed(1)}%;background:${color};"></div>
        </div>
      </div>
    `;
  }

  bindUI() {
    const playBtn = document.getElementById('play-btn-3d');
    if (playBtn) {
      playBtn.addEventListener('click', () => {
        this.playing = !this.playing;
        playBtn.textContent = this.playing ? '❚❚' : '▶';
      });
    }

    const slider = document.getElementById('timeline-3d');
    if (slider) {
      slider.addEventListener('input', (e) => {
        this.playhead = parseFloat(e.target.value);
        this.updateFrameGeometry(this.playhead);
        this.drawSparkline();
      });
    }

    // Click/drag on sparkline scrubs 3D timeline directly
    if (this.sparkCanvas) {
      let dragging = false;
      const scrub = (ev) => {
        if (!this.activeSeq) return;
        const rect = this.sparkCanvas.getBoundingClientRect();
        const t = Math.max(0, Math.min(1, (ev.clientX - rect.left) / rect.width));
        this.playhead = t * (this.activeSeq.meta.n_samples - 1);
        this.updateFrameGeometry(this.playhead);
        this.drawSparkline();
      };
      this.sparkCanvas.addEventListener('pointerdown', (e) => { dragging = true; scrub(e); });
      window.addEventListener('pointermove', (e) => { if (dragging) scrub(e); });
      window.addEventListener('pointerup', () => { dragging = false; });
    }

    document.querySelectorAll('.speed-btn[data-speed3d]').forEach(btn => {
      btn.addEventListener('click', () => {
        this.speed = parseFloat(btn.dataset.speed3d);
        document.querySelectorAll('.speed-btn[data-speed3d]').forEach(b => b.classList.remove('active'));
        btn.classList.add('active');
      });
    });

    document.querySelectorAll('.cam-btn').forEach(btn => {
      btn.addEventListener('click', () => {
        this.applyCameraPreset(btn.dataset.cam, false);
      });
    });

    document.querySelectorAll('.layer-toggle').forEach(btn => {
      btn.addEventListener('click', () => {
        const layer = btn.dataset.layer;
        this.visible[layer] = !this.visible[layer];
        btn.classList.toggle('active', this.visible[layer]);
        this.syncVisibility();
      });
    });
  }

  syncVisibility() {
    MODEL_KEYS.forEach((key) => {
      if (this.meshes[key]) this.meshes[key].visible = this.visible[key];
      if (this.trails[key]) this.trails[key].visible = this.visible[key] && this.visible.trails;
    });
    if (this.camGroup) this.camGroup.visible = this.visible.cameras;
    if (this.camFrustumTrail) this.camFrustumTrail.visible = this.visible.cameras;
    if (this.gridGroup) this.gridGroup.visible = this.visible.grid;
    this.drawSparkline();
  }

  animate() {
    requestAnimationFrame(() => this.animate());
    const now = performance.now();
    const dt = Math.min(0.1, (now - this.lastTime) / 1000);
    this.lastTime = now;

    if (this.activeSeq && this.playing) {
      const meta = this.activeSeq.meta;
      this.playhead += dt * meta.eff_fps * this.speed;
      if (this.playhead >= meta.n_samples - 1) {
        this.playhead = 0;
      }
      this.updateFrameGeometry(this.playhead);
      this.drawSparkline();
    }

    this.controls.update();
    this.renderer.render(this.scene, this.camera);
  }
}

document.addEventListener('DOMContentLoaded', () => {
  if (document.getElementById('viewer3d-canvas')) {
    window.tokcap3D = new TokCap3DStudio();
  }
});
