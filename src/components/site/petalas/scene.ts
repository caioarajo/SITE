import * as THREE from "three";
import { contours } from "./monograma";

/**
 * Pétalas 3D da abertura: voam, formam o monograma da LP e se soltam quando a
 * página rola (ou com um toque). Todo o movimento é calculado na placa de vídeo.
 *
 * `hero` recebe a variável CSS `--foto` (0 = monograma, 1 = foto dos noivos à vista).
 */
const FOV = 28;
const CAM_Z = 10;
const HEIGHT = 1.9; // altura do monograma, em unidades da cena
const K = HEIGHT / 293;
const RATIO = 1.384 / HEIGHT; // largura / altura
const TONES = ["#faf6ef", "#fff1e6", "#f3cfc6", "#e6aaa2", "#c98f8a", "#f0d3a4"];

const clamp = (x: number, a = 0, b = 1) => Math.min(b, Math.max(a, x));
const smooth = (a: number, b: number, x: number) => {
  const t = clamp((x - a) / (b - a));
  return t * t * (3 - 2 * t);
};
const rnd = (i: number, k: number) => {
  const v = Math.sin(i * 127.1 + k * 311.7) * 43758.5453;
  return v - Math.floor(v);
};

const loops = contours.map((s) =>
  s.split(",").map((q) => {
    const [x, y] = q.split(" ").map(Number);
    return [(x - 106.75) * K, (146.5 - y) * K] as const;
  })
);

/** Distância até a borda do monograma: positiva dentro, negativa fora. */
function distance(x: number, y: number) {
  let best = 9;
  let inside = false;
  for (const loop of loops) {
    for (let i = 0, j = loop.length - 1; i < loop.length; j = i++) {
      const [ax, ay] = loop[j];
      const [bx, by] = loop[i];
      const ex = bx - ax;
      const ey = by - ay;
      const t = clamp(((x - ax) * ex + (y - ay) * ey) / (ex * ex + ey * ey || 1));
      const dx = x - ax - ex * t;
      const dy = y - ay - ey * t;
      best = Math.min(best, dx * dx + dy * dy);
      if (ay > y !== by > y && x < ax + (ex * (y - ay)) / ey) inside = !inside;
    }
  }
  return Math.sqrt(best) * (inside ? 1 : -1);
}

function petalGeometry() {
  const pos: number[] = [];
  const col: number[] = [];
  const idx: number[] = [];
  const nu = 4;
  const nv = 5;
  for (let j = 0; j <= nv; j++) {
    for (let i = 0; i <= nu; i++) {
      const u = (i / nu) * 2 - 1;
      const v = j / nv;
      const w = 0.62 * Math.pow(Math.sin(Math.PI * Math.pow(0.06 + v * 0.9, 0.62)), 0.7);
      const bend = 0.35 - v * v * 0.5;
      pos.push(u * w, v * Math.cos(bend) - 0.5, v * Math.sin(bend) + 0.35 * u * u * w);
      const s = 0.62 + 0.38 * v;
      col.push(s, s, s);
      if (i < nu && j < nv) {
        const a = j * (nu + 1) + i;
        const b = a + nu + 1;
        idx.push(a, a + 1, b, b, a + 1, b + 1);
      }
    }
  }
  const g = new THREE.BufferGeometry();
  g.setAttribute("position", new THREE.Float32BufferAttribute(pos, 3));
  g.setAttribute("color", new THREE.Float32BufferAttribute(col, 3));
  g.setIndex(idx);
  g.computeVertexNormals();
  return g;
}

/** Luz de estúdio suave, para o brilho das pétalas. */
function softLight(renderer: THREE.WebGLRenderer) {
  const s = new THREE.Scene();
  s.background = new THREE.Color("#5a6484");
  const geo = new THREE.PlaneGeometry(1, 1);
  const panel = (c: string, power: number, w: number, h: number, x: number, y: number, z: number) => {
    const m = new THREE.Mesh(geo, new THREE.MeshBasicMaterial({ color: new THREE.Color(c).multiplyScalar(power), side: THREE.DoubleSide }));
    m.scale.set(w, h, 1);
    m.position.set(x, y, z);
    m.lookAt(0, 0, 0);
    s.add(m);
  };
  panel("#fff3e2", 5, 6, 3, -1, 6, 3);
  panel("#ffffff", 2.5, 2, 6, -6, 1, 4);
  panel("#ffc9b8", 2.5, 2, 6, 6, 0, 2);
  const pmrem = new THREE.PMREMGenerator(renderer);
  const target = pmrem.fromScene(s, 0.02);
  pmrem.dispose();
  geo.dispose();
  return target;
}

export function createPetals(canvas: HTMLCanvasElement, hero: HTMLElement): () => void {
  const renderer = new THREE.WebGLRenderer({ canvas, alpha: true, antialias: true, powerPreference: "high-performance" });
  renderer.toneMapping = THREE.NeutralToneMapping;
  renderer.setClearColor(0, 0);
  const scene = new THREE.Scene();
  const camera = new THREE.PerspectiveCamera(FOV, 1, 0.1, 40);
  camera.position.z = CAM_Z;
  const env = softLight(renderer);

  const small = window.innerWidth <= 940;
  const N = small ? 2400 : 3000;
  const EXTRA = small ? 26 : 60; // pétalas que caem o tempo todo
  const total = N + EXTRA;
  const home = new Float32Array(total * 4);
  const look = new Float32Array(total * 4);
  const tint = new Float32Array(total * 3);
  const tones = TONES.map((c) => new THREE.Color(c));
  for (let n = 0, i = 0; n < total; i++) {
    const x = (rnd(i, 1) - 0.5) * 1.5;
    const y = (rnd(i, 2) - 0.5) * 2;
    const free = n >= N;
    const d = free ? 0 : distance(x, y);
    if (!free && d < 0.008) continue;
    home.set([x, y, (rnd(i, 3) - 0.3) * 0.08, free ? 0.055 : Math.min(0.062, 0.022 + d * 0.62) * (0.85 + rnd(i, 4) * 0.3)], n * 4);
    look.set([rnd(i, 5) * 6.283, 0.35 + rnd(i, 6) * 1.7, rnd(i, 7), free ? 0 : 1], n * 4);
    tones[Math.floor(Math.pow(rnd(i, 8), 1.3) * tones.length)].toArray(tint, n * 3);
    n++;
  }
  const base = petalGeometry();
  const geo = new THREE.InstancedBufferGeometry();
  geo.index = base.index;
  geo.attributes = { ...base.attributes };
  geo.instanceCount = total;
  geo.setAttribute("aHome", new THREE.InstancedBufferAttribute(home, 4));
  geo.setAttribute("aLook", new THREE.InstancedBufferAttribute(look, 4));
  geo.setAttribute("aTint", new THREE.InstancedBufferAttribute(tint, 3));

  // Com a foto atrás (telas largas), as pétalas soltas rareiam e demoram mais a voltar.
  const HOLD = small ? 1.7 : 5.5;
  const DONE = HOLD + 3.1;
  const U = {
    uT: { value: 0 },
    uAge: { value: HOLD - 0.2 },
    uOut: { value: 0 },
    uGone: { value: 0 },
    uThin: { value: 0 },
    uOn: { value: 0 },
    uHit: { value: new THREE.Vector2(0, -1) },
    uP: { value: new THREE.Vector2(9, 9) },
  };
  const mat = new THREE.MeshPhysicalMaterial({
    side: THREE.DoubleSide, vertexColors: true, roughness: 0.55, sheen: 0.7, sheenRoughness: 0.4,
    sheenColor: new THREE.Color("#ffe9df"), envMap: env.texture, envMapIntensity: 0.75,
  });
  mat.onBeforeCompile = (sh) => {
    Object.assign(sh.uniforms, U);
    sh.vertexShader = sh.vertexShader
      .replace("#include <common>", `#include <common>
        attribute vec4 aHome, aLook; attribute vec3 aTint; varying vec3 vTint;
        uniform float uT, uAge, uOut, uGone, uThin, uOn; uniform vec2 uHit, uP;
        mat3 rot(vec3 r){ vec3 s = sin(r), c = cos(r);
          return mat3(c.z, s.z, 0., -s.z, c.z, 0., 0., 0., 1.) * mat3(c.y, 0., -s.y, 0., 1., 0., s.y, 0., c.y) * mat3(1., 0., 0., 0., c.x, s.x, 0., -s.x, c.x); }`)
      .replace("#include <beginnormal_vertex>", `
        float wait = distance(aHome.xy, uHit) * .45, keep = fract(aLook.z * 17.);
        float e = 1. - smoothstep(0., .7, uAge - wait * .5) + smoothstep(0., 1.7, uAge - ${HOLD.toFixed(1)} - wait - aLook.z * .7);
        // ao rolar, elas se soltam de baixo para cima, em rajadas
        e *= (1. - smoothstep(0., .4, uOut * 1.5 - keep * .55 - (aHome.y + 1.) * .28)) * aLook.w;
        float near = smoothstep(.34, 0., distance(aHome.xy, uP)) * uOn * e;
        float fall = fract(aLook.z + uT * (.07 + .05 * fract(aLook.x))), a = aLook.x + uT * (.55 + .5 * fract(aLook.x * 3.)) + fall * 3.;
        vec3 air = vec3(cos(a) * aLook.y, mix(1.9, -1.9, fall) + sin(a * 2.) * .1, sin(a) * aLook.y * .75);
        vec3 tum = vec3(a * 1.7, a * 1.1 + aLook.x, a * .6);
        vec3 rest = vec3((fract(aLook.x * 7.) - .5) * .7 + sin(uT * 1.3 + aLook.x * 4.) * .07, (fract(aLook.x * 11.) - .5) * .7, aLook.x);
        mat3 R = rot(mix(tum, rest, e) + near * vec3(1.1, .8, 0.));
        float loose = .063 * sin(fall * 3.14159) * (1. - uGone) * (1. - uThin * aLook.w * smoothstep(.12, .2, keep));
        float size = mix(loose, aHome.w, e);
        vTint = aTint;
        vec3 objectNormal = R * normal;`)
      .replace("#include <begin_vertex>", `
        vec3 transformed = R * position * size + mix(air, aHome.xyz, e);
        transformed.z += near * .22 + sin(e * 3.14159) * .35 * aLook.w;
        transformed.xy += (aHome.xy - uP) * near * .25;`);
    sh.fragmentShader = sh.fragmentShader
      .replace("#include <common>", "#include <common>\nvarying vec3 vTint;")
      .replace("#include <color_fragment>", "#include <color_fragment>\ndiffuseColor.rgb *= vTint;");
  };
  const mesh = new THREE.Mesh(geo, mat);
  mesh.frustumCulled = false;
  const actor = new THREE.Group();
  actor.add(mesh);
  const sun = new THREE.DirectionalLight("#fff0dc", 2.2);
  sun.position.set(-2, 2.5, 3.5);
  scene.add(actor, sun);

  /* ---- Medidas ---- */
  const wideSlot = hero.querySelector<HTMLElement>(".hero-photo-frame")!;
  const smallSlot = hero.querySelector<HTMLElement>(".hero-mono")!;
  const viewH = 2 * Math.tan(THREE.MathUtils.degToRad(FOV / 2)) * CAM_Z;
  let W = 1;
  let H = 1;
  let unit = 1;
  let dpr = Math.min(window.devicePixelRatio, 1.75);
  const resize = () => {
    W = canvas.clientWidth;
    H = canvas.clientHeight;
    if (!W || !H) return;
    unit = viewH / H;
    camera.aspect = W / H;
    camera.updateProjectionMatrix();
    renderer.setPixelRatio(dpr);
    renderer.setSize(W, H, false);
  };
  const stacked = () => smallSlot.offsetHeight > 0;
  const slot = () => (stacked() ? smallSlot : wideSlot);

  /* ---- Interação ---- */
  const mouse = { x: 0, y: 0, tx: 0, ty: 0 };
  let on = 0;
  let onTo = 0;
  let yaw = 0;
  let spin = 0;
  let touchX = 0;
  const aim = (x: number, y: number) => {
    mouse.tx = (x / W) * 2 - 1;
    mouse.ty = 1 - (y / H) * 2;
  };
  const ray = new THREE.Raycaster();
  const front = new THREE.Plane(new THREE.Vector3(0, 0, 1), 0);
  const inv = new THREE.Matrix4();
  const local = new THREE.Vector3(9, 9, 0);
  const ndc = new THREE.Vector2();
  const toLocal = () => {
    actor.updateMatrixWorld();
    ray.setFromCamera(ndc.set(mouse.x, mouse.y), camera);
    ray.ray.applyMatrix4(inv.copy(actor.matrixWorld).invert()).intersectPlane(front, local);
  };
  const onMove = (e: PointerEvent) => {
    if (e.pointerType !== "mouse") return;
    aim(e.clientX, e.clientY);
    onTo = 1;
  };
  const onClick = (e: MouseEvent) => {
    if ((e.target as Element).closest("a, button")) return;
    const r = slot().getBoundingClientRect();
    const inside = e.clientX > r.left && e.clientX < r.right && e.clientY > r.top && e.clientY < r.bottom;
    if (!inside || U.uOut.value > 0.05) return;
    aim(e.clientX, e.clientY);
    mouse.x = mouse.tx;
    mouse.y = mouse.ty;
    toLocal();
    if (U.uAge.value > DONE) {
      U.uHit.value.set(local.x, local.y);
      U.uAge.value = 0;
      intro = false;
    } else if (!intro && U.uAge.value > 1.4 && U.uAge.value < HOLD) {
      U.uAge.value = HOLD; // tocar na foto chama as pétalas de volta
    }
  };
  const onTouchStart = (e: TouchEvent) => { touchX = e.touches[0].clientX; };
  const onTouchMove = (e: TouchEvent) => {
    spin = clamp((e.touches[0].clientX - touchX) * 0.35, -6, 6);
    touchX = e.touches[0].clientX;
  };

  /* ---- Ciclo ---- */
  let raf = 0;
  let last = 0;
  let intro = true;
  let slow = 0;
  let scroll = window.scrollY / window.innerHeight;
  const frame = (now: number) => {
    raf = requestAnimationFrame(frame);
    const raw = last ? (now - last) / 1000 : 0.016;
    const dt = Math.min(0.05, raw);
    last = now;
    const target = window.scrollY / window.innerHeight;
    scroll += (target - scroll) * (1 - Math.exp(-dt * 7));
    if (scroll > 0.9 && target > 0.9) {
      if (canvas.style.visibility !== "hidden") canvas.style.visibility = "hidden";
      hero.style.setProperty("--foto", "1");
      return;
    }
    canvas.style.visibility = "";
    // em aparelhos fracos, baixa a resolução em vez de engasgar
    slow = raw > 0.03 && raw < 0.3 ? slow + 1 : Math.max(0, slow - 1);
    if (slow > 40 && dpr > 0.8) {
      dpr = Math.max(0.8, dpr * 0.75);
      slow = 0;
      resize();
    }

    U.uT.value += dt;
    U.uAge.value = Math.min(99, U.uAge.value + dt);
    const age = U.uAge.value;
    const out = smooth(0.03, stacked() ? 0.42 : 0.5, scroll);
    U.uOut.value = out;
    U.uGone.value = smooth(0.42, small ? 0.72 : 0.8, scroll);
    const away = small ? 0 : smooth(0.8, 2.2, age) * (1 - smooth(HOLD - 0.6, HOLD + 0.3, age));
    U.uThin.value = Math.max(intro ? 0 : away, smooth(0.3, 0.6, scroll) * 0.85);

    // a foto aparece quando as pétalas se soltam
    if (intro && age > DONE) intro = false;
    const apart = intro ? 0 : smooth(0.1, 1.1, age) * (1 - smooth(HOLD, HOLD + 1, age));
    hero.style.setProperty("--foto", Math.max(apart, smooth(0.1, 0.42, scroll)).toFixed(3));

    mouse.x += (mouse.tx - mouse.x) * (1 - Math.exp(-dt * 4));
    mouse.y += (mouse.ty - mouse.y) * (1 - Math.exp(-dt * 4));
    on += (onTo - on) * (1 - Math.exp(-dt * 5));
    yaw = (yaw + spin * dt) * Math.exp(-dt * 1.3);
    spin *= Math.exp(-dt * 3.2);

    const r = slot().getBoundingClientRect();
    const h = Math.min(r.height * (stacked() ? 0.98 : 0.8), (r.width * 0.8) / RATIO);
    actor.scale.setScalar((h * unit) / HEIGHT);
    // as pétalas soltas ficam para trás, caindo sobre a página
    const drift = out * window.scrollY * 0.7;
    actor.position.set((r.left + r.width / 2 - W / 2) * unit, -(r.top + r.height / 2 + drift - H / 2) * unit, 0);
    const t = U.uT.value;
    actor.rotation.set(Math.sin(t * 0.5) * 0.05 - mouse.y * 0.08 * on, Math.sin(t * 0.42) * 0.22 + mouse.x * 0.14 * on + yaw, 0);
    toLocal();
    U.uP.value.set(local.x, local.y);
    U.uOn.value = on;
    renderer.render(scene, camera);
  };
  const toggle = () => {
    cancelAnimationFrame(raf);
    last = 0;
    if (!document.hidden) raf = requestAnimationFrame(frame);
  };

  const ro = new ResizeObserver(resize);
  resize();
  ro.observe(canvas);
  document.addEventListener("visibilitychange", toggle);
  window.addEventListener("pointermove", onMove, { passive: true });
  hero.addEventListener("click", onClick);
  hero.addEventListener("touchstart", onTouchStart, { passive: true });
  hero.addEventListener("touchmove", onTouchMove, { passive: true });
  toggle();

  return () => {
    cancelAnimationFrame(raf);
    ro.disconnect();
    document.removeEventListener("visibilitychange", toggle);
    window.removeEventListener("pointermove", onMove);
    hero.removeEventListener("click", onClick);
    hero.removeEventListener("touchstart", onTouchStart);
    hero.removeEventListener("touchmove", onTouchMove);
    [geo, base, mat, env].forEach((x) => x.dispose());
    renderer.dispose();
  };
}
