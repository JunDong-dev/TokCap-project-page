import * as THREE from 'three';

const canvas = document.querySelector('#motion-canvas');
const transport = document.querySelector('.transport');
const button = document.querySelector('#motion-play');
const timeline = document.querySelector('#motion-time');
const trace = document.querySelector('.motion');
const reduceMotion = matchMedia('(prefers-reduced-motion: reduce)');
const duration = Number(timeline.max);
// Delays are in capture samples. All five poses follow the same loop.
const delays = [0, 1.92, 3.3, 4.6, 5.96];
const colors = [
  [0, 0.2, 0.94, 0.84],
  [0.85, 0.16, 0.8, 0.98],
  [0.62, 0.2, 0.59, 1],
  [0.46, 0.32, 0.46, 1],
  [0.28, 0.43, 0.41, 1],
];

const vertexShader = `
  varying vec3 n;
  varying vec3 edge;
  varying vec3 pos;
  attribute vec3 bary;
  void main() {
    n = normalMatrix * normal;
    edge = bary;
    pos = position;
    gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.);
  }
`;

const fragmentShader = `
  uniform vec3 tint;
  uniform float ghost;
  uniform float weight;
  varying vec3 n;
  varying vec3 edge;
  varying vec3 pos;
  void main() {
    vec3 N = normalize(n);
    vec3 faceNormal = normalize(cross(dFdx(pos), dFdy(pos)));
    float key = clamp(dot(N, normalize(vec3(.6,.82,.42))),0.,1.);
    float back = max(dot(N, normalize(vec3(-.8,.32,-.18))),0.);
    float rim = pow(1. - abs(N.z), 2.3);
    float shine = pow(max(0., dot(N,normalize(vec3(.48,.43,.8)))),12.);
    vec3 width = fwidth(edge);
    vec3 lines = smoothstep(vec3(0.),width*weight,edge);
    float wire = 1. - min(lines.x,min(lines.y,lines.z));
    float light = .16 + .64*key + .42*back + .36*rim + .055*faceNormal.y;
    vec3 color = vec3(.015,.072,.12) + tint * light;
    color += vec3(.95,1.,1.) * (.32*shine + .32*pow(key,6.) + .42*rim);
    color += mix(tint,vec3(1.),.38) * (.23*wire);
    vec3 trail = tint*(.12 + .4*light + .85*rim + .63*wire);
    vec3 ink = vec3(.032,.045,.068);
    gl_FragColor = vec4(mix(color,ink + trail*ghost,step(0.01,ghost)),1.);
  }
`;

// EMDB P7_58_outdoor_parcours, TokCap (model 1), samples 34–68 of
// P7_58_outdoor_parcours_meshes.bin at c783dd0. Sample 69 resumes the gait
// at 34. Keep one uninterrupted take, with no second subject or pose fades.
async function loadMotion() {
  const [topologyResponse, meshResponse] = await Promise.all([
    fetch('assets/3d/smpl_topology.json'),
    fetch('assets/3d/parkour.bin'),
  ]);
  if (!topologyResponse.ok || !meshResponse.ok) throw new Error('Motion assets unavailable');
  const topology = await topologyResponse.json();
  const data = new Int16Array(await meshResponse.arrayBuffer());
  const stride = topology.n_verts * 3;
  const count = data.length / stride;
  if (count !== 35) throw new Error('Incomplete motion sequence');

  // Frame the moving person relative to the ground. During the leap, use
  // the changing ground level instead of attaching the feet to the floor.
  const airborneFloor = [-0.325, -0.51, -0.68];
  const frames = Array.from({ length: count }, (_, i) => {
    const frame = Float32Array.from(data.subarray(i * stride, (i + 1) * stride), (value) => value / 500);
    let x = 0,
      z = 0,
      lowest = Infinity;
    for (let j = 0; j < stride; j += 3) {
      x += frame[j];
      z += frame[j + 2];
      lowest = Math.min(lowest, frame[j + 1]);
    }
    x /= topology.n_verts;
    z /= topology.n_verts;
    const floor = airborneFloor[i - 14] ?? lowest;
    for (let j = 0; j < stride; j += 3) {
      frame[j] -= x;
      frame[j + 1] -= floor;
      frame[j + 2] -= z;
    }
    return frame;
  });

  // Periodic cubic spline. Solve for control points once, using the same
  // wrapped neighbours at the seam as everywhere else. This keeps position,
  // velocity and acceleration continuous as the last sample returns to zero.
  // Each control point satisfies C[i-1] + 4*C[i] + C[i+1] = 6*frame[i].
  const controls = frames.map((frame) => frame.slice());
  for (let pass = 0; pass < 12; pass++) {
    for (let i = 0; i < count; i++) {
      const prev = controls[(i + count - 1) % count],
        next = controls[(i + 1) % count];
      const current = controls[i],
        target = frames[i];
      for (let j = 0; j < stride; j++) current[j] = (6 * target[j] - prev[j] - next[j]) / 4;
    }
  }
  const faces = new Uint16Array(topology.faces);
  const source = new THREE.BufferGeometry();
  const points = new Float32Array(stride);
  source.setAttribute('position', new THREE.BufferAttribute(points, 3));
  source.setIndex(new THREE.BufferAttribute(faces, 1));
  const bary = new Float32Array(faces.length * 3);
  for (let j = 0; j < faces.length; j++) bary[j * 3 + (j % 3)] = 1;

  function sample(geometry, phase) {
    const k = (phase + count) % count;
    const i = Math.floor(k);
    const u = k - i;
    const v = 1 - u;
    const a = controls[(i + count - 1) % count],
      b = controls[i];
    const c = controls[(i + 1) % count],
      d = controls[(i + 2) % count];
    const wa = (v * v * v) / 6,
      wb = (4 - 6 * u * u + 3 * u * u * u) / 6;
    const wc = (4 - 6 * v * v + 3 * v * v * v) / 6,
      wd = (u * u * u) / 6;
    for (let j = 0; j < stride; j++) {
      points[j] = wa * a[j] + wb * b[j] + wc * c[j] + wd * d[j];
    }
    source.computeVertexNormals();
    const normals = source.attributes.normal.array;
    const { position, normal } = geometry.attributes;
    for (let j = 0; j < faces.length; j++) {
      const v = faces[j] * 3;
      for (let c = 0; c < 3; c++) {
        position.array[j * 3 + c] = points[v + c];
        normal.array[j * 3 + c] = normals[v + c];
      }
    }
    position.needsUpdate = normal.needsUpdate = true;
  }
  const bodies = colors.map(([ghost, r, g, b], i) => {
    const geo = new THREE.BufferGeometry();
    geo.setAttribute('bary', new THREE.BufferAttribute(bary, 3));
    for (const key of ['position', 'normal']) {
      geo.setAttribute(
        key,
        new THREE.BufferAttribute(new Float32Array(bary.length), 3).setUsage(THREE.DynamicDrawUsage),
      );
    }
    const mat = new THREE.ShaderMaterial({
      vertexShader,
      fragmentShader,
      uniforms: {
        tint: { value: new THREE.Vector3(r, g, b) },
        ghost: { value: ghost },
        weight: { value: 1 },
      },
    });
    const body = new THREE.Mesh(geo, mat);
    body.frustumCulled = false;
    body.position.set(0.745 - i * 0.395, -0.86 + i * 0.084, -i * 2.8);
    body.rotation.y = -1.15;
    body.scale.setScalar(0.94 * (1 - i * 0.057));

    return body;
  });
  return { bodies, sample, count };
}

async function setup() {
  const { bodies, sample, count } = await loadMotion();
  const renderer = new THREE.WebGLRenderer({ canvas, alpha: true, antialias: true });
  const scene = new THREE.Scene();
  const camera = new THREE.OrthographicCamera(-1.525, 1.525, 1.11, -1.05, 0.01, 24);
  camera.position.z = 8;
  scene.add(...bodies);
  let time = Number(timeline.value);
  let running = !reduceMotion.matches,
    visible = false,
    request = 0,
    last = 0;

  function render() {
    const phase = (time / duration) * count;
    bodies.forEach((body, i) => sample(body.geometry, phase - delays[i]));
    renderer.render(scene, camera);
    timeline.value = time;
    timeline.style.setProperty('--progress', (100 * time) / duration + '%');
    timeline.setAttribute('aria-valuetext', Math.round((100 * time) / duration) + '%');
  }

  function tick(now) {
    if (last) {
      time = (time + now - last) % duration;
      render();
    }
    last = now;
    request = requestAnimationFrame(tick);
  }
  function sync() {
    cancelAnimationFrame(request);
    last = 0;
    if (running && visible && !document.hidden && !document.querySelector('dialog[open]'))
      request = requestAnimationFrame(tick);
    button.title = running ? 'Pause motion' : 'Play motion';
    button.setAttribute('aria-label', button.title);
    button.classList.toggle('playing', running);
  }
  function resize() {
    const ratio = Math.min(2, devicePixelRatio);
    renderer.setPixelRatio(ratio);
    renderer.setSize(canvas.clientWidth, canvas.clientHeight, false);
    bodies.forEach((body) => (body.material.uniforms.weight.value = ratio * 0.77));
    render();
  }
  button.addEventListener('click', () => {
    running = !running;
    sync();
  });
  timeline.addEventListener('input', () => {
    running = false;
    sync();
    time = Number(timeline.value);
    render();
  });
  new ResizeObserver(resize).observe(canvas);
  new IntersectionObserver(([entry]) => {
    visible = entry.isIntersecting;
    sync();
  }).observe(trace);
  document.addEventListener('visibilitychange', sync);
  new MutationObserver(sync).observe(document.querySelector('dialog'), {
    attributes: true,
    attributeFilter: ['open'],
  });
  reduceMotion.addEventListener('change', () => {
    if (reduceMotion.matches) {
      running = false;
      sync();
    }
  });
  resize();
  sync();
  canvas.classList.add('ready');
  transport.hidden = false;
}
setup().catch((error) => {
  console.warn('Using the still pose preview.', error);
  canvas.classList.remove('ready');
});
