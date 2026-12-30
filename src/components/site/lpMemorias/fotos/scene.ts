import * as THREE from "three";

/**
 * O telão da abertura se desfaz em fotos dos convidados, que flutuam e voltam a formar a foto grande.
 * Cada peça tem uma foto na frente e um pedaço da foto do telão no verso.
 * Na profundidade zero, 1 unidade = 1 px: a cena assume exatamente o lugar do telão em HTML.
 */
const DEPTH = 1100;
const BEZEL = 10;
const ATLAS = { url: "/images/memorias/convidados.webp", cols: 4, rows: 3 };
const TIME = { wait: 0.9, out: 1.3, outSpread: 0.5, back: 4.4, in: 1.7, inSpread: 0.9 };
const END = TIME.back + TIME.in + TIME.inSpread;

const clamp = (x: number) => Math.min(1, Math.max(0, x));
const ease = (x: number) => {
  const t = clamp(x);
  return t * t * t * (t * (t * 6 - 15) + 10);
};
// aleatório fixo: a coreografia é a mesma em toda visita
const rand = (i: number, k: number) => {
  const x = Math.sin(i * 127.1 + k * 311.7) * 43758.5453;
  return x - Math.floor(x);
};

const loadImage = (src: string) =>
  new Promise<HTMLImageElement>((resolve, reject) => {
    const img = new Image();
    img.onload = () => resolve(img);
    img.onerror = () => reject(new Error(`imagem: ${src.slice(0, 60)}`));
    img.src = src;
  });

/** Foto do telão com o recado e o QR code, iguais aos do HTML. */
async function screenPicture(screen: HTMLElement, width: number, height: number) {
  const k = 1200 / width;
  const canvas = document.createElement("canvas");
  canvas.width = 1200;
  canvas.height = Math.round(height * k);
  const g = canvas.getContext("2d")!;
  // preenche o telão sem distorcer, como o object-fit: cover do HTML
  const photo = await loadImage(screen.querySelector("img")!.src);
  const fit = Math.max(canvas.width / photo.width, canvas.height / photo.height);
  const pw = photo.width * fit, ph = photo.height * fit;
  g.drawImage(photo, (canvas.width - pw) / 2, (canvas.height - ph) / 2, pw, ph);
  g.scale(k, k);
  const base = screen.getBoundingClientRect();
  const at = (el: Element) => {
    const r = el.getBoundingClientRect();
    return { x: r.left - base.left - BEZEL, y: r.top - base.top - BEZEL, w: r.width, h: r.height };
  };
  const credit = at(screen.querySelector(".fv-screen-credit")!);
  g.fillStyle = "rgba(0,0,0,.58)";
  g.beginPath();
  g.roundRect(credit.x, credit.y, credit.w, credit.h, 4);
  g.fill();
  g.fillStyle = "#d4ad6d";
  g.fillRect(credit.x, credit.y + 2, 2, credit.h - 4);
  g.textBaseline = "middle";
  for (const el of screen.querySelectorAll<HTMLElement>(".fv-screen-credit p, .fv-screen-credit small")) {
    const css = getComputedStyle(el);
    const box = at(el);
    g.font = `${css.fontStyle} ${css.fontWeight} ${css.fontSize} ${css.fontFamily}`;
    g.letterSpacing = css.letterSpacing === "normal" ? "0px" : css.letterSpacing;
    g.fillStyle = css.color;
    const text = el.textContent ?? "";
    g.fillText(css.textTransform === "uppercase" ? text.toUpperCase() : text, box.x, box.y + box.h / 2);
  }
  const holder = screen.querySelector(".fv-screen-qr")!;
  const qr = at(holder);
  g.fillStyle = "#fff";
  g.beginPath();
  g.roundRect(qr.x, qr.y, qr.w, qr.h, 3);
  g.fill();
  const svg = new XMLSerializer().serializeToString(holder.querySelector("svg")!);
  const code = await loadImage(`data:image/svg+xml;charset=utf-8,${encodeURIComponent(svg)}`);
  g.drawImage(code, qr.x + 2, qr.y + 2, qr.w - 4, qr.h - 4);
  return canvas;
}

const VERT = /* glsl */ `
  attribute vec2 aCell; attribute vec2 aSlot; attribute float aSpread;
  varying vec2 vUv, vCell, vSlot; varying float vSpread; varying vec3 vN;
  void main() {
    vUv = uv; vCell = aCell; vSlot = aSlot; vSpread = aSpread;
    vN = normalize(mat3(modelMatrix) * mat3(instanceMatrix) * vec3(0., 0., 1.));
    gl_Position = projectionMatrix * modelViewMatrix * instanceMatrix * vec4(position, 1.);
  }`;
const FRAG = /* glsl */ `
  uniform sampler2D uAtlas, uScreen; uniform vec2 uGrid, uCells;
  varying vec2 vUv, vCell, vSlot; varying float vSpread; varying vec3 vN;
  void main() {
    // cantos arredondados só enquanto a peça está solta
    float r = .07 * vSpread;
    vec2 q = abs(vUv - .5) - .5 + r;
    float edge = length(max(q, 0.)) + min(max(q.x, q.y), 0.) - r;
    float a = vSpread < .001 ? 1. : 1. - smoothstep(-fwidth(edge), 0., edge);
    if (a < .02) discard;
    vec3 c;
    if (gl_FrontFacing) {
      vec2 p = (vUv - .5) / .88 + .5;
      vec2 inside = step(0., p) * step(p, vec2(1.));
      vec3 photo = texture2D(uAtlas, (vCell + clamp(p, .01, .99)) / uCells).rgb;
      c = mix(vec3(1., .992, .976), photo, inside.x * inside.y);
    } else {
      c = texture2D(uScreen, (vSlot + vec2(1. - vUv.x, vUv.y)) / uGrid).rgb;
    }
    vec3 n = gl_FrontFacing ? vN : -vN;
    float light = .8 + .24 * max(dot(n, normalize(vec3(-.35, .5, 1.))), 0.);
    c *= mix(1., light, vSpread);
    gl_FragColor = vec4(c, a);
  }`;
const SHADOW_FRAG = /* glsl */ `
  varying vec2 vUv; varying float vSpread;
  void main() {
    vec2 q = abs(vUv - .5) * 2.;
    float a = (1. - smoothstep(.35, 1., q.x)) * (1. - smoothstep(.35, 1., q.y));
    gl_FragColor = vec4(.1, .07, .04, a * .26 * vSpread);
  }`;

export async function createPhotos(holder: HTMLElement, visual: HTMLElement, onLost: () => void) {
  const screen = visual.querySelector<HTMLElement>(".fv-screen")!;
  await document.fonts.ready;
  const box = screen.getBoundingClientRect();
  const [picture, atlasImage] = await Promise.all([
    screenPicture(screen, box.width - BEZEL * 2, box.height - BEZEL * 2),
    loadImage(ATLAS.url),
  ]);

  const canvas = document.createElement("canvas");
  const renderer = new THREE.WebGLRenderer({ canvas, alpha: true, antialias: true });
  renderer.setClearColor(0, 0);
  // as cores passam direto, sem conversão, para ficarem iguais às do HTML
  const texture = (source: HTMLImageElement | HTMLCanvasElement) => {
    const t = new THREE.Texture(source);
    t.anisotropy = 4;
    t.needsUpdate = true;
    return t;
  };
  const atlas = texture(atlasImage);
  const big = texture(picture);

  const small = box.width < 330;
  const cols = small ? 5 : 6;
  const rows = small ? 3 : 4;
  const count = cols * rows;
  const scene = new THREE.Scene();
  const group = new THREE.Group();
  scene.add(group);
  const camera = new THREE.PerspectiveCamera(30, 1, 100, 3000);
  camera.position.z = DEPTH;

  const plane = new THREE.PlaneGeometry(1, 1);
  const cell = new Float32Array(count * 2);
  const slot = new Float32Array(count * 2);
  const spread = new THREE.InstancedBufferAttribute(new Float32Array(count), 1);
  spread.setUsage(THREE.DynamicDrawUsage);
  const cells = ATLAS.cols * ATLAS.rows;
  // ordem embaralhada dos lugares, para as peças se cruzarem no ar
  const places = Array.from({ length: count }, (_, i) => i).sort((a, b) => rand(a, 1) - rand(b, 1));
  const tiles = places.map((place, i) => {
    const c = i % cols;
    const r = Math.floor(i / cols);
    slot.set([c, r], i * 2);
    // o lugar no ar decide a foto: as repetidas ficam longe uma da outra
    const photo = ((place < cells ? place : place + 3) * 5) % cells;
    cell.set([photo % ATLAS.cols, Math.floor(photo / ATLAS.cols)], i * 2);
    return {
      c, r,
      px: ((place % cols) + 0.5 + (rand(i, 2) - 0.5) * 0.5) / cols,
      py: (Math.floor(place / cols) + 0.5 + (rand(i, 3) - 0.5) * 0.5) / rows,
      z: 40 + rand(i, 4) * 230, // sempre à frente do telão
      yaw: (rand(i, 5) - 0.5) * 1.3,
      pitch: (rand(i, 6) - 0.5) * 0.7,
      roll: (rand(i, 7) - 0.5) * 0.6,
      turn: rand(i, 8) > 0.5 ? 1 : -1,
      phase: rand(i, 9) * 6.28,
      out: rand(i, 10) * TIME.outSpread,
      in: rand(i, 11) * TIME.inSpread,
    };
  });
  plane.setAttribute("aCell", new THREE.InstancedBufferAttribute(cell, 2));
  plane.setAttribute("aSlot", new THREE.InstancedBufferAttribute(slot, 2));
  plane.setAttribute("aSpread", spread);

  const material = new THREE.ShaderMaterial({
    vertexShader: VERT, fragmentShader: FRAG, side: THREE.DoubleSide, alphaToCoverage: true,
    uniforms: {
      uAtlas: { value: atlas }, uScreen: { value: big },
      uGrid: { value: new THREE.Vector2(cols, rows) },
      uCells: { value: new THREE.Vector2(ATLAS.cols, ATLAS.rows) },
    },
  });
  const shadowMaterial = new THREE.ShaderMaterial({
    vertexShader: VERT, fragmentShader: SHADOW_FRAG, side: THREE.DoubleSide, transparent: true, depthWrite: false, depthTest: false,
  });
  const photos = new THREE.InstancedMesh(plane, material, count);
  const shadows = new THREE.InstancedMesh(plane, shadowMaterial, count);
  photos.frustumCulled = shadows.frustumCulled = false;
  // transparentes vêm depois por padrão; a moldura e as fotos entram na mesma fila para a sombra ficar atrás
  material.transparent = true;
  shadows.renderOrder = 1;
  photos.renderOrder = 2;
  group.add(shadows, photos);

  const face = new THREE.MeshBasicMaterial({ color: 0x000000, toneMapped: false });
  const side = new THREE.MeshBasicMaterial({ color: 0x15161a, toneMapped: false });
  const frame = new THREE.Mesh<THREE.BufferGeometry, THREE.Material[]>(new THREE.BufferGeometry(), [face, side]);
  group.add(frame);
  // tela vazia, vista enquanto as fotos estão no ar
  const empty = new THREE.Mesh(new THREE.PlaneGeometry(1, 1), new THREE.MeshBasicMaterial({ toneMapped: false }));
  empty.geometry.setAttribute("color", new THREE.Float32BufferAttribute([0.016, 0.042, 0.13, 0.009, 0.025, 0.084, 0.003, 0.008, 0.028, 0.004, 0.012, 0.042], 3));
  empty.material.vertexColors = true;
  empty.position.z = -1;
  group.add(empty);

  let W = 0, H = 0, cx = 0, cy = 0, sw = 0, sh = 0;
  const resize = () => {
    const area = holder.getBoundingClientRect();
    const s = screen.getBoundingClientRect();
    if (!area.width || !s.width) return;
    W = area.width;
    H = area.height;
    renderer.setPixelRatio(Math.min(window.devicePixelRatio || 1, 2));
    renderer.setSize(W, H, false);
    camera.aspect = W / H;
    camera.fov = (2 * Math.atan(H / 2 / DEPTH) * 180) / Math.PI;
    camera.updateProjectionMatrix();
    cx = s.left + s.width / 2 - area.left - W / 2;
    cy = H / 2 - (s.top + s.height / 2 - area.top);
    sw = s.width - BEZEL * 2;
    sh = s.height - BEZEL * 2;
    group.position.set(cx, cy, 0);
    empty.scale.set(sw, sh, 1);
    const w = s.width / 2, h = s.height / 2, r = 10;
    const shape = new THREE.Shape();
    shape.moveTo(-w + r, -h).lineTo(w - r, -h).absarc(w - r, -h + r, r, -Math.PI / 2, 0, false);
    shape.lineTo(w, h - r).absarc(w - r, h - r, r, 0, Math.PI / 2, false);
    shape.lineTo(-w + r, h).absarc(-w + r, h - r, r, Math.PI / 2, Math.PI, false);
    shape.lineTo(-w, -h + r).absarc(-w + r, -h + r, r, Math.PI, Math.PI * 1.5, false);
    frame.geometry.dispose();
    frame.geometry = new THREE.ExtrudeGeometry(shape, { depth: 16, bevelEnabled: false }).translate(0, 0, -18);
  };

  const look = { x: 0, y: 0, tx: 0, ty: 0 };
  let clock = END; // tempo da coreografia; END = telão formado
  let last = 0, raf = 0, visible = false;
  const m = new THREE.Matrix4();
  const q = new THREE.Quaternion();
  const e = new THREE.Euler(0, 0, 0, "ZYX");
  const pos = new THREE.Vector3();
  const size = new THREE.Vector3();

  const draw = () => {
    const tw = sw / cols, th = sh / rows;
    const margin = Math.max(tw, th) * 1.2;
    const grow = small ? 1.3 : 1.4;
    tiles.forEach((t, i) => {
      const s = ease((clock - TIME.wait - t.out) / TIME.out) * (1 - ease((clock - TIME.back - t.in) / TIME.in));
      const wave = clock * 0.9 + t.phase;
      // lugar no ar, corrigido pela perspectiva para não sair da área
      const k = (DEPTH - t.z) / DEPTH;
      const x = (margin + t.px * (W - margin * 2) - W / 2) * k - cx + Math.sin(wave) * 9;
      const y = (H / 2 - margin - t.py * (H - margin * 2)) * k - cy + Math.cos(wave * 0.8) * 11;
      const gx = (t.c + 0.5) * tw - sw / 2;
      const gy = (t.r + 0.5) * th - sh / 2;
      pos.set(gx + (x - gx) * s, gy + (y - gy) * s, t.z * s + Math.sin(s * Math.PI) * 130);
      const yaw = t.yaw + Math.sin(wave * 0.7) * 0.28;
      e.set((t.pitch + Math.cos(wave * 0.6) * 0.14) * s, Math.PI * t.turn * (1 - s) + yaw * s, t.roll * s);
      q.setFromEuler(e);
      const g = 1 + (grow - 1) * s;
      // solta, a peça é quadrada, como a foto da frente
      const sq = Math.min(tw, th);
      size.set((tw + (sq - tw) * s) * g, (th + (sq - th) * s) * g, 1);
      photos.setMatrixAt(i, m.compose(pos, q, size));
      pos.x += 5 * s;
      pos.y -= 14 * s;
      size.multiplyScalar(1.28);
      shadows.setMatrixAt(i, m.compose(pos, q, size));
      spread.setX(i, s);
    });
    photos.instanceMatrix.needsUpdate = shadows.instanceMatrix.needsUpdate = spread.needsUpdate = true;
    group.rotation.set(look.y * 0.16, look.x * 0.3, 0);
    renderer.render(scene, camera);
  };

  const frameLoop = (now: number) => {
    raf = 0;
    const dt = Math.min(0.05, last ? (now - last) / 1000 : 0.016);
    last = now;
    clock = Math.min(END, clock + dt);
    const f = 1 - Math.exp(-dt * 5);
    look.x += (look.tx - look.x) * f;
    look.y += (look.ty - look.y) * f;
    draw();
    // parado: não gasta bateria até o próximo movimento
    const moving = clock < END || Math.abs(look.tx - look.x) + Math.abs(look.ty - look.y) > 0.002;
    if (moving) wake();
    else last = 0;
  };
  const wake = () => {
    if (!raf && visible && !document.hidden) raf = requestAnimationFrame(frameLoop);
  };
  const play = () => {
    if (clock < END) return;
    clock = 0;
    wake();
  };

  const onPointer = (ev: PointerEvent) => {
    if (ev.pointerType !== "mouse") return;
    look.tx = (ev.clientX / window.innerWidth) * 2 - 1;
    look.ty = (ev.clientY / window.innerHeight) * 2 - 1;
    wake();
  };
  const onTilt = (ev: DeviceOrientationEvent) => {
    if (ev.gamma === null || ev.beta === null) return;
    look.tx = Math.max(-1, Math.min(1, ev.gamma / 30));
    look.ty = Math.max(-1, Math.min(1, (ev.beta - 45) / 40));
    wake();
  };
  const onHidden = () => {
    last = 0;
    wake();
  };
  const lost = (ev: Event) => {
    ev.preventDefault();
    onLost();
  };

  const ro = new ResizeObserver(() => {
    resize();
    draw();
  });
  let armed = true;
  const io = new IntersectionObserver(([entry]) => {
    visible = entry.isIntersecting;
    if (!visible) {
      armed = true;
      last = 0;
      return;
    }
    if (armed && entry.intersectionRatio >= 0.6) {
      armed = false;
      play();
    }
    wake();
  }, { threshold: [0, 0.6] });

  holder.appendChild(canvas);
  resize();
  draw();
  visual.classList.add("com-fotos");
  ro.observe(holder);
  io.observe(screen);
  visual.addEventListener("click", play);
  window.addEventListener("pointermove", onPointer, { passive: true });
  window.addEventListener("deviceorientation", onTilt);
  document.addEventListener("visibilitychange", onHidden);
  canvas.addEventListener("webglcontextlost", lost);

  return () => {
    cancelAnimationFrame(raf);
    visible = false;
    ro.disconnect();
    io.disconnect();
    visual.classList.remove("com-fotos");
    visual.removeEventListener("click", play);
    window.removeEventListener("pointermove", onPointer);
    window.removeEventListener("deviceorientation", onTilt);
    document.removeEventListener("visibilitychange", onHidden);
    canvas.removeEventListener("webglcontextlost", lost);
    [plane, frame.geometry, material, shadowMaterial, face, side, empty.geometry, empty.material, atlas, big, photos, shadows].forEach((x) => x.dispose());
    renderer.dispose();
    canvas.remove();
  };
}
