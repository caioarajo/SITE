import * as THREE from "three";
import { contours } from "../petalas/monograma";

/**
 * Lacre de cera da LP, em três momentos:
 *  - "envio":  a carta entra no envelope, que se fecha e recebe o carimbo (formulário de contato);
 *  - "convite": envelope já lacrado, que se rompe ao chamar `open()` (site dos noivos);
 *  - "selo":   só o carimbo, sobre o cartão (convite do fornecedor).
 */
export type SealOptions = {
  mode: "envio" | "convite" | "selo";
  /** Cor da cera. Tons claros são escurecidos, para o dourado aparecer. */
  wax?: string;
  letter?: { top: string; title: string; bottom: string; font?: string };
  onDone?: () => void;
};
export type Seal = { open(): void; dispose(): void };

const clamp = (x: number) => Math.min(1, Math.max(0, x));
const smooth = (a: number, b: number, x: number) => {
  const t = clamp((x - a) / (b - a));
  return t * t * (3 - 2 * t);
};
const mix = (a: number, b: number, t: number) => a + (b - a) * t;

/* ---- Monograma: distância até a borda (positiva dentro), usada no relevo e no dourado ---- */
const K = 1.9 / 293;
const GX = 170, GY = 220, BX = 0.85, BY = 1.1;
let grid: Float32Array | null = null;
function sdfGrid() {
  if (grid) return grid;
  const loops = contours.map((s) => s.split(",").map((q) => { const [x, y] = q.split(" ").map(Number); return [(x - 106.75) * K, (146.5 - y) * K]; }));
  const seg = loops.flatMap((v) => v.map((a, i) => [a, v[(i + 1) % v.length]]));
  grid = new Float32Array(GX * GY);
  for (let j = 0; j < GY; j++) for (let i = 0; i < GX; i++) {
    const x = -BX + ((i + 0.5) / GX) * 2 * BX, y = -BY + ((j + 0.5) / GY) * 2 * BY;
    let best = 9, inside = false;
    for (const [a, b] of seg) {
      const ex = b[0] - a[0], ey = b[1] - a[1], t = clamp(((x - a[0]) * ex + (y - a[1]) * ey) / (ex * ex + ey * ey || 1));
      const dx = x - a[0] - ex * t, dy = y - a[1] - ey * t, d = dx * dx + dy * dy;
      if (d < best) best = d;
      if (a[1] > y !== b[1] > y && x < a[0] + (ex * (y - a[1])) / ey) inside = !inside;
    }
    grid[j * GX + i] = Math.sqrt(best) * (inside ? 1 : -1);
  }
  return grid;
}
function sdf(x: number, y: number) {
  const g = sdfGrid(), u = ((x + BX) / (2 * BX)) * GX - 0.5, v = ((y + BY) / (2 * BY)) * GY - 0.5;
  const i = Math.floor(u), j = Math.floor(v);
  if (i < 0 || j < 0 || i >= GX - 1 || j >= GY - 1) return -0.2;
  const f = u - i, h = v - j, k = j * GX + i;
  return (g[k] * (1 - f) + g[k + 1] * f) * (1 - h) + (g[k + GX] * (1 - f) + g[k + GX + 1] * f) * h;
}

/** Luz de estúdio para os reflexos da cera e do latão. */
function studio(renderer: THREE.WebGLRenderer) {
  const s = new THREE.Scene();
  s.background = new THREE.Color("#6f675d");
  const geo = new THREE.PlaneGeometry(1, 1);
  const panels: [string, number, number, number, number, number, number][] = [
    ["#ffffff", 7, 5, 1.6, -2, 6, 3], ["#fff0da", 4, 1.4, 6, -6, 1, 4], ["#ffffff", 2, 1.2, 6, 6, 1, 3], ["#1a1511", 1, 8, 3, 0, -6, 3],
  ];
  const mats = panels.map(([c, power, w, h, x, y, z]) => {
    const m = new THREE.Mesh(geo, new THREE.MeshBasicMaterial({ color: new THREE.Color(c).multiplyScalar(power), side: THREE.DoubleSide }));
    m.scale.set(w, h, 1);
    m.position.set(x, y, z);
    m.lookAt(0, 0, 0);
    s.add(m);
    return m.material;
  });
  const pmrem = new THREE.PMREMGenerator(renderer);
  const rt = pmrem.fromScene(s, 0.02);
  pmrem.dispose();
  geo.dispose();
  mats.forEach((m) => m.dispose());
  return rt;
}

/* ---- Cera: gota lisa que vira o carimbo (uK 0 → 1), já partida em duas metades ---- */
const SC = 0.6, R0 = 0.76;
function waxGeometry() {
  const M = 150, S = 340;
  const h0: number[] = [], h1: number[] = [], xy: number[] = [], mask: number[] = [], top: number[] = [], low: number[] = [];
  for (let i = 0; i <= M; i++) for (let j = 0; j <= S; j++) {
    const a = (j / S) * Math.PI * 2, rn = i / M;
    const R = 1 + 0.045 * Math.sin(a * 3 + 1) + 0.035 * Math.sin(a * 5 + 2.4) + 0.018 * Math.sin(a * 9);
    const r = rn * R, x = Math.cos(a) * r, y = Math.sin(a) * r;
    const edge = rn > 0.8 ? Math.sqrt(Math.max(0, 1 - ((rn - 0.8) / 0.2) ** 2)) : 1;
    const lump = (Math.sin(a * 7 + r * 9) * 0.008 + Math.sin(a * 4 - 1) * 0.012) * smooth(0.15, 0.75, r);
    const relief = smooth(-0.006, 0.016, sdf(x / SC, y / SC) * SC), line = Math.exp(-(((r - 0.7) / 0.012) ** 2));
    xy.push(x, y);
    mask.push(Math.max(relief, line * 0.9) * (r < R0 ? 1 : 0));
    h0.push(0.17 * edge * (0.92 + 0.1 * (1 - rn * rn)) + lump * edge);
    h1.push(r < R0 - 0.03 ? 0.07 + relief * 0.05 + line * 0.02 : (0.07 + (0.13 + lump) * smooth(R0 - 0.03, R0 + 0.02, r)) * edge);
    if (i < M && j < S) {
      const p = i * (S + 1) + j, q = p + S + 1;
      // a rachadura passa pelo meio, irregular
      const crack = 0.02 + 0.05 * Math.sin(x * 7 + 0.6) + 0.035 * Math.sin(x * 19) + 0.015 * Math.sin(x * 47);
      (y > crack ? top : low).push(p, q, p + 1, p + 1, q, q + 1);
    }
  }
  const make = (h: number[]) => {
    const g = new THREE.BufferGeometry();
    g.setAttribute("position", new THREE.Float32BufferAttribute(h.flatMap((z, i) => [xy[i * 2], xy[i * 2 + 1], z]), 3));
    g.setIndex([...top, ...low]);
    g.computeVertexNormals();
    // o círculo fecha sobre si: iguala as normais da emenda
    const n = g.attributes.normal as THREE.BufferAttribute;
    for (let i = 0; i <= M; i++) n.copyAt(i * (S + 1) + S, n, i * (S + 1));
    return g;
  };
  const a = make(h0), b = make(h1);
  a.setAttribute("aPos", b.attributes.position);
  a.setAttribute("aNor", b.attributes.normal);
  a.setAttribute("aGold", new THREE.Float32BufferAttribute(mask, 1));
  const lower = a.clone();
  a.setIndex(top);
  lower.setIndex(low);
  return [a, lower] as const;
}

const NOISE = `float h21(vec2 p){ p = fract(p * vec2(123.34, 456.21)); p += dot(p, p + 45.32); return fract(p.x * p.y); }
float vn(vec2 p){ vec2 i = floor(p), f = fract(p); f = f * f * (3. - 2. * f); return mix(mix(h21(i), h21(i + vec2(1, 0)), f.x), mix(h21(i + vec2(0, 1)), h21(i + vec2(1, 1)), f.x), f.y); }`;

/* ---- Envelope ---- */
const W = 3.7, H = 2.36, FLAP = 1.5;

function letterTexture({ top, title, bottom, font = "'Playfair Display', serif" }: NonNullable<SealOptions["letter"]>) {
  const c = document.createElement("canvas");
  c.width = 1360;
  c.height = 860;
  const g = c.getContext("2d")!;
  g.fillStyle = "#fffdf8";
  g.fillRect(0, 0, c.width, c.height);
  g.strokeStyle = "#c39a55";
  g.lineWidth = 4;
  g.strokeRect(38, 38, c.width - 76, c.height - 76);
  g.lineWidth = 1.5;
  g.strokeRect(52, 52, c.width - 104, c.height - 104);
  g.textAlign = "center";
  g.textBaseline = "middle";
  // o texto fica na metade de cima, que é a que aparece fora do envelope
  const line = (text: string, y: number, size: number, css: string, color: string, track = 0) => {
    g.fillStyle = color;
    for (let s = size; s > 18; s -= 4) {
      g.font = css.replace("$", `${s}px`);
      g.letterSpacing = `${track * s}px`;
      if (g.measureText(text).width < c.width - 190) break;
    }
    g.fillText(text, c.width / 2, y);
  };
  line(top.toUpperCase(), 160, 40, "500 $ Jost, sans-serif", "#a5782f", 0.2);
  line(title, 290, 120, `italic 500 $ ${font}`, "#182c52");
  line(bottom, 415, 46, "400 $ Jost, sans-serif", "#6d5d4f", 0.03);
  const t = new THREE.CanvasTexture(c);
  t.colorSpace = THREE.SRGBColorSpace;
  t.anisotropy = 8;
  return t;
}

export function createSeal(canvas: HTMLCanvasElement, { mode, wax = "#1d3566", letter, onDone }: SealOptions): Seal {
  const renderer = new THREE.WebGLRenderer({ canvas, alpha: true, antialias: true, powerPreference: "high-performance" });
  renderer.toneMapping = THREE.NeutralToneMapping;
  renderer.shadowMap.enabled = true;
  renderer.shadowMap.type = THREE.PCFShadowMap;
  const TOP = mode === "selo" ? 0 : 0.3;
  let dpr = Math.min(window.devicePixelRatio || 1, 2);
  const scene = new THREE.Scene();
  const camera = new THREE.PerspectiveCamera(26, 1, 0.5, 40);
  const env = studio(renderer);
  scene.environment = env.texture;
  const trash: { dispose(): void }[] = [env];
  const keep = <T extends { dispose(): void }>(x: T) => { trash.push(x); return x; };
  const add = (g: THREE.BufferGeometry, m: THREE.Material, parent: THREE.Object3D, shadow = true) => {
    const o = new THREE.Mesh(keep(g), keep(m));
    o.castShadow = o.receiveShadow = shadow;
    parent.add(o);
    return o;
  };

  const root = new THREE.Group();
  scene.add(root);

  /* cera */
  const color = new THREE.Color(wax), hsl = { h: 0, s: 0, l: 0 };
  color.getHSL(hsl, THREE.SRGBColorSpace);
  color.setHSL(hsl.h, Math.min(1, hsl.s * 1.05), Math.min(hsl.l, 0.27), THREE.SRGBColorSpace);
  const U = { uK: { value: 0 } };
  const waxMat = new THREE.MeshPhysicalMaterial({ color, roughness: 0.34, clearcoat: 0.6, clearcoatRoughness: 0.22, envMapIntensity: 0.95, side: THREE.DoubleSide });
  waxMat.onBeforeCompile = (sh) => {
    Object.assign(sh.uniforms, U);
    sh.vertexShader = sh.vertexShader
      .replace("#include <common>", "#include <common>\nattribute vec3 aPos, aNor; attribute float aGold; uniform float uK; varying float vG;")
      .replace("#include <beginnormal_vertex>", "vec3 objectNormal = normalize(mix(normal, aNor, uK)); vG = aGold * uK;")
      .replace("#include <begin_vertex>", "vec3 transformed = mix(position, aPos, uK);");
    sh.fragmentShader = sh.fragmentShader
      .replace("#include <common>", "#include <common>\nvarying float vG;")
      .replace("#include <color_fragment>", "#include <color_fragment>\nfloat au = smoothstep(.45, .8, vG); diffuseColor.rgb = mix(diffuseColor.rgb, vec3(1., .72, .3), au);")
      .replace("#include <metalnessmap_fragment>", "#include <metalnessmap_fragment>\nmetalnessFactor = mix(metalnessFactor, 1., au);")
      .replace("#include <emissivemap_fragment>", "#include <emissivemap_fragment>\ntotalEmissiveRadiance += vec3(.5, .29, .09) * au;");
  };
  const [upperGeo, lowerGeo] = waxGeometry();
  const upper = add(upperGeo, waxMat, root), lower = add(lowerGeo, waxMat, root);

  /* sinete de latão e madeira */
  const stamp = new THREE.Group();
  const lathe = (p: number[][]) => new THREE.LatheGeometry(p.map(([x, y]) => new THREE.Vector2(x, y)), 64).rotateX(Math.PI / 2);
  add(lathe([[0, 0], [0.73, 0], [0.75, 0.03], [0.75, 0.16], [0.7, 0.22], [0.3, 0.3], [0.22, 0.42], [0.24, 0.5]]),
    new THREE.MeshPhysicalMaterial({ color: "#e0a951", metalness: 1, roughness: 0.25, side: THREE.DoubleSide, envMapIntensity: 1.2 }), stamp);
  add(lathe([[0.24, 0.5], [0.3, 0.56], [0.27, 0.7], [0.2, 0.95], [0.26, 1.25], [0.3, 1.45], [0.22, 1.62], [0, 1.68]]),
    new THREE.MeshPhysicalMaterial({ color: "#4a2413", roughness: 0.35, clearcoat: 0.8 }), stamp);
  root.add(stamp);

  const sun = new THREE.DirectionalLight("#fff1dc", 2.4);
  sun.position.set(-2.6, 3, 5);
  sun.castShadow = true;
  sun.shadow.mapSize.set(1024, 1024);
  sun.shadow.radius = 5;
  sun.shadow.normalBias = 0.02;
  Object.assign(sun.shadow.camera, { left: -3.4, right: 3.4, top: 3.6, bottom: -3.4, near: 0.5, far: 14 });
  scene.add(sun);

  /* envelope */
  const hinge = new THREE.Group();
  let card: THREE.Mesh | undefined;
  const sealSize = mode === "selo" ? 1 : 0.46, sealY = mode === "selo" ? 0 : -0.16;
  if (mode === "selo") {
    const floor = add(new THREE.PlaneGeometry(8, 8), new THREE.ShadowMaterial({ opacity: 0.22 }), root);
    floor.castShadow = false;
    floor.position.z = -0.01;
  } else {
    const paper = (c: string, side: THREE.Side = THREE.FrontSide) => {
      const m = new THREE.MeshStandardMaterial({ color: c, roughness: 0.92, envMapIntensity: 0.7, side });
      m.onBeforeCompile = (sh) => {
        sh.vertexShader = sh.vertexShader.replace("#include <common>", "#include <common>\nvarying vec2 vQ;").replace("#include <begin_vertex>", "#include <begin_vertex>\nvQ = position.xy;");
        sh.fragmentShader = sh.fragmentShader.replace("#include <common>", `#include <common>\nvarying vec2 vQ;\n${NOISE}`)
          .replace("#include <color_fragment>", "#include <color_fragment>\ndiffuseColor.rgb *= .94 + .07 * vn(vQ * vec2(60., 210.)) + .04 * vn(vQ * 5.);");
      };
      m.customProgramCacheKey = () => "papel";
      return m;
    };
    const w = W / 2, h = H / 2;
    // polígono com a ponta arredondada no segundo ponto
    const tip = (a: [number, number], b: [number, number], c: [number, number], rest: [number, number][] = []) => {
      const s = new THREE.Shape(), l = (p: number[], q: number[]) => [mix(p[0], q[0], 0.07), mix(p[1], q[1], 0.07)];
      const p = l(b, a), q = l(b, c);
      s.moveTo(...a);
      s.lineTo(p[0], p[1]);
      s.quadraticCurveTo(...b, q[0], q[1]);
      s.lineTo(...c);
      rest.forEach((r) => s.lineTo(...r));
      s.closePath();
      return s;
    };
    const sheet = (s: THREE.Shape) => new THREE.ExtrudeGeometry(s, { depth: 0.006, bevelEnabled: true, bevelSize: 0.005, bevelThickness: 0.004, bevelSegments: 2, curveSegments: 16 });
    const lining = `#${color.getHexString()}`;
    add(new THREE.PlaneGeometry(W, H), paper(lining), root).position.z = -0.06;
    add(new THREE.PlaneGeometry(W, H), paper("#efe5d6", THREE.BackSide), root).position.z = -0.065;
    add(sheet(tip([-w, h], [0, -0.32], [w, h], [[w, -h], [-w, -h]])), paper("#efe5d6"), root).position.z = -0.01;
    add(sheet(tip([-w, -h], [0, 0.12], [w, -h])), paper("#f3eadd"), root).position.z = 0.006;

    const flapShape = tip([-w, 0], [0, -FLAP], [w, 0]);
    add(sheet(flapShape), paper("#f8f1e6"), hinge);
    const inside = add(new THREE.ShapeGeometry(flapShape, 16), paper(lining, THREE.BackSide), hinge);
    inside.position.z = -0.006;
    inside.scale.set(0.95, 0.95, 1);
    hinge.position.y = h;
    root.add(hinge);
    // a metade de cima da cera fica presa na aba: é ela que sobe quando o lacre se rompe
    hinge.add(upper);

    if (letter) {
      card = add(new THREE.PlaneGeometry(W * 0.92, W * 0.92 * (860 / 1360)), new THREE.MeshStandardMaterial({ map: keep(letterTexture(letter)), roughness: 0.85, envMapIntensity: 0.75 }), root);
      card.position.z = -0.04;
    }
  }
  const sealZ = mode === "selo" ? 0 : 0.04;
  lower.position.set(0, sealY, sealZ);

  /* ---- Linha do tempo ---- */
  const WAX_AT = mode === "envio" ? 1.3 : 0; // começo da cera
  let age = 0, opened = -1, done = false;
  const at = { flap: 0, letter: 0, wax: 1, press: 1, far: 1, lift: 0, crack: 0, zoom: 0, lower: 0 };
  const pose = () => {
    if (mode === "convite") {
      const o = opened < 0 ? 0 : age - opened;
      at.crack = smooth(0, 0.22, o);
      at.flap = smooth(0.18, 0.95, o);
      at.letter = smooth(0.75, 1.65, o);
      at.lower = smooth(0.3, 1.3, o);
      at.zoom = smooth(1.75, 2.7, o);
      at.wax = at.press = 1;
      at.far = 1;
      if (opened >= 0 && o > 2.1) finish();
      return;
    }
    const s = WAX_AT;
    if (mode === "envio") {
      at.letter = 1 - smooth(0.6, 1.05, age);
      at.flap = 1 - smooth(0.9, 1.4, age);
      at.lower = 1 - smooth(0.6, 1.35, age);
    }
    at.wax = smooth(s, s + 0.35, age);
    at.press = smooth(s + 0.72, s + 0.86, age);
    at.far = age < s + 0.8 ? 1 - smooth(s + 0.2, s + 0.72, age) : smooth(s + 1.0, s + 1.6, age);
    at.lift = age < s + 0.8 ? 0 : 1;
    if (age > s + 1.5) finish();
  };
  const finish = () => {
    if (done) return;
    done = true;
    onDone?.();
  };

  const mouse = { x: 0, y: 0, tx: 0, ty: 0 };
  const onMove = (e: PointerEvent) => {
    mouse.tx = (e.clientX / window.innerWidth) * 2 - 1;
    mouse.ty = (e.clientY / window.innerHeight) * 2 - 1;
  };

  const resize = () => {
    const w = canvas.clientWidth || 1, h = canvas.clientHeight || 1;
    // fora do selo, o desenho avança para cima do quadro (TOP, como no CSS): a aba e o sinete não são cortados
    const slot = h / (1 + TOP);
    renderer.setPixelRatio(dpr);
    renderer.setSize(w, h, false);
    camera.aspect = w / slot;
    if (TOP) camera.setViewOffset(w, slot, 0, -slot * TOP, w, h);
    else camera.updateProjectionMatrix();
  };

  const draw = () => {
    pose();
    U.uK.value = at.press;
    const s = WAX_AT;
    const squash = mode === "convite" ? 0 : Math.sin(clamp((age - s - 0.68) / 0.4) * Math.PI) * 0.04;
    const size = sealSize * Math.max(0.001, at.wax);
    for (const half of [upper, lower]) half.scale.set(size * (1 + squash), size * (1 + squash), size * (1 - squash * 2));
    upper.visible = lower.visible = at.wax > 0.01;
    if (mode === "selo") upper.position.set(0, sealY, sealZ);
    else {
      const fz = mix(0.028, -0.05, smooth(0.45, 0.95, at.flap));
      hinge.position.z = fz;
      hinge.rotation.x = -Math.PI * at.flap;
      // ao estalar, as metades se afastam um pouco antes de a aba subir
      upper.position.set(0, sealY - H / 2 + at.crack * 0.018, sealZ - 0.028);
      upper.rotation.z = at.crack * 0.025;
      lower.rotation.z = -at.crack * 0.03;
      lower.position.y = sealY - at.crack * 0.012;
      if (card) {
        card.position.y = at.letter * 1.42 + 0.02;
        card.position.z = -0.04;
      }
    }
    stamp.visible = mode !== "convite" && age > s + 0.2 && at.far < 0.995;
    const f = at.far * at.far;
    stamp.scale.setScalar(sealSize);
    stamp.position.set(f * 2.2 * sealSize, sealY + f * 2.6 * sealSize, sealZ + (0.11 + at.far * 2.4) * sealSize);
    stamp.rotation.set(-at.far * 0.7, at.far * 0.8, at.lift * at.far * 0.6);

    const t = age, sway = mode === "selo" ? 0.35 : 1;
    root.rotation.set(-0.16 * sway - mouse.y * 0.06, Math.sin(t * 0.9) * 0.05 * sway + mouse.x * 0.09, 0);
    root.position.y = -0.72 * at.lower + (mode === "selo" ? 0 : Math.sin(t * 1.3) * 0.02);
    const intro = mode === "envio" ? smooth(0, 0.35, age) : 1;
    root.scale.setScalar(mix(0.92, 1, intro));

    // enquadra o envelope em qualquer formato de tela
    const [fw, fh] = mode === "selo" ? [2.5, 2.5] : [4.15, mix(3.1, 4.75, at.lower)];
    const tan = Math.tan((camera.fov * Math.PI) / 360);
    const dist = Math.max(fh / 2 / tan, fw / 2 / tan / camera.aspect);
    camera.position.set(0, at.zoom * 0.75, dist * (1 - at.zoom * 0.45 - (mode === "envio" ? smooth(WAX_AT + 0.3, WAX_AT + 1.9, age) * 0.12 : 0)));
    renderer.render(scene, camera);
  };

  let raf = 0, last = 0, slow = 0, idle = 0;
  const frame = (now: number) => {
    raf = requestAnimationFrame(frame);
    const raw = last ? (now - last) / 1000 : 0.016, dt = Math.min(0.05, raw);
    last = now;
    age += dt;
    slow = raw > 0.03 && raw < 0.3 ? slow + 1 : Math.max(0, slow - 1);
    if (slow > 25 && dpr > 0.9) {
      dpr = Math.max(0.9, dpr * 0.75);
      slow = 0;
      resize();
    }
    mouse.x += (mouse.tx - mouse.x) * (1 - Math.exp(-dt * 4));
    mouse.y += (mouse.ty - mouse.y) * (1 - Math.exp(-dt * 4));
    draw();
    // o selo do fornecedor fica parado na página: depois de pronto, não gasta bateria
    if (mode === "selo" && done && (idle += dt) > 0.3) cancelAnimationFrame(raf);
  };
  const toggle = () => {
    cancelAnimationFrame(raf);
    last = 0;
    if (!document.hidden) raf = requestAnimationFrame(frame);
  };
  const ro = new ResizeObserver(() => {
    resize();
    draw();
  });
  resize();
  ro.observe(canvas);
  document.addEventListener("visibilitychange", toggle);
  if (mode !== "selo") window.addEventListener("pointermove", onMove, { passive: true });
  draw(); // compila tudo antes de o relógio andar
  toggle();

  return {
    open() {
      if (mode === "convite" && opened < 0) opened = age;
    },
    dispose() {
      cancelAnimationFrame(raf);
      ro.disconnect();
      document.removeEventListener("visibilitychange", toggle);
      window.removeEventListener("pointermove", onMove);
      trash.forEach((x) => x.dispose());
      sun.dispose();
      renderer.dispose();
    },
  };
}
