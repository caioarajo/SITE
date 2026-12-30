import * as THREE from "three";

/**
 * Convite de papel da abertura: duas portas se abrem e o celular sobe de um bolso.
 * O celular é o do HTML (a miniatura de verdade do site), recortado na borda do bolso.
 * Na profundidade zero, 1 unidade = 1 px.
 */
const DEPTH = 1100;
const T = { drop: 0.9, open: 1.3, openEnd: 2.9, rise: 2.4, end: 4.3 };
const TX = 4; // pontos de textura por px

const clamp = (x: number) => Math.min(1, Math.max(0, x));
const ease = (x: number) => {
  const t = clamp(x);
  return t * t * t * (t * (t * 6 - 15) + 10);
};
const settle = (x: number) => 1 - Math.pow(1 - clamp(x), 3);

const loadImage = (src: string) =>
  new Promise<HTMLImageElement>((resolve, reject) => {
    const img = new Image();
    img.onload = () => resolve(img);
    img.onerror = () => reject(new Error(`imagem: ${src}`));
    img.src = src;
  });

function sheet(w: number, h: number, paint: (g: CanvasRenderingContext2D) => void) {
  const canvas = document.createElement("canvas");
  canvas.width = Math.round(w * TX);
  canvas.height = Math.round(h * TX);
  const g = canvas.getContext("2d")!;
  g.scale(TX, TX);
  paint(g);
  return canvas;
}

/** O que é dourado no desenho vira metal: verde = fosco/polido, azul = metal (padrão do three.js). */
function metalOf(source: HTMLCanvasElement) {
  const canvas = document.createElement("canvas");
  canvas.width = source.width;
  canvas.height = source.height;
  const g = canvas.getContext("2d")!;
  g.drawImage(source, 0, 0);
  const image = g.getImageData(0, 0, canvas.width, canvas.height);
  const d = image.data;
  for (let i = 0; i < d.length; i += 4) {
    const gold = clamp((d[i] - d[i + 2] - 28) / 55);
    d[i] = 0;
    d[i + 1] = 235 - gold * 165;
    d[i + 2] = gold * 235;
  }
  g.putImageData(image, 0, 0);
  return canvas;
}

const GOLD = "#c79a4b";

function studio(renderer: THREE.WebGLRenderer) {
  const s = new THREE.Scene();
  s.background = new THREE.Color("#b4b1ad");
  const geo = new THREE.PlaneGeometry(1, 1);
  const panel = (color: string, power: number, w: number, h: number, x: number, y: number, z: number) => {
    const m = new THREE.Mesh(geo, new THREE.MeshBasicMaterial({ color: new THREE.Color(color).multiplyScalar(power), side: THREE.DoubleSide }));
    m.scale.set(w, h, 1);
    m.position.set(x, y, z);
    m.lookAt(0, 0, 0);
    s.add(m);
  };
  panel("#fff4e4", 4, 6, 3, -1, 6, 3);
  panel("#ffffff", 3, 1.6, 6, -5, 1, 5);
  panel("#ffe2c4", 2.5, 1.6, 6, 6, 0, 3);
  const pmrem = new THREE.PMREMGenerator(renderer);
  const target = pmrem.fromScene(s, 0.03);
  pmrem.dispose();
  s.traverse((o) => {
    if (o instanceof THREE.Mesh) (o.material as THREE.Material).dispose();
  });
  geo.dispose();
  return target;
}

export async function createInvite(holder: HTMLElement, art: HTMLElement, onLost: () => void) {
  const phone = art.querySelector<HTMLElement>(".lc-land-phone")!;
  const [coverArt] = await Promise.all([
    loadImage("/images/casar/papelaria/requinte.jpg"),
    document.fonts.load("40px 'Great Vibes'", "Vocês estão convidados"),
    document.fonts.load("500 20px 'Playfair Display'", "M&R"),
  ]);

  const canvas = document.createElement("canvas");
  const renderer = new THREE.WebGLRenderer({ canvas, alpha: true, antialias: true });
  renderer.setClearColor(0, 0);
  renderer.toneMapping = THREE.NeutralToneMapping;
  renderer.shadowMap.enabled = true;
  renderer.shadowMap.type = THREE.PCFShadowMap;

  const CW = 192, CH = 240, POCKET = 82, HALF = CW / 2;
  const trash: { dispose(): void }[] = [];
  const keep = <X extends { dispose(): void }>(x: X) => {
    trash.push(x);
    return x;
  };
  const env = keep(studio(renderer));
  const scene = new THREE.Scene();
  scene.environment = env.texture;
  scene.environmentIntensity = 1.05;
  const sun = new THREE.DirectionalLight("#fff6ea", 2.1);
  sun.position.set(-160, 260, 420);
  sun.castShadow = true;
  sun.shadow.mapSize.set(1024, 1024);
  sun.shadow.radius = 5;
  sun.shadow.bias = -0.001;
  sun.shadow.normalBias = 1.5;
  Object.assign(sun.shadow.camera, { left: -340, right: 340, top: 340, bottom: -340, near: 50, far: 1700 });
  const camera = new THREE.PerspectiveCamera(30, 1, 100, 3000);
  camera.position.z = DEPTH;
  const card = new THREE.Group();
  card.add(sun, sun.target);
  scene.add(card);

  const paper = (source: HTMLCanvasElement, part?: 0 | 1) => {
    const make = (c: HTMLCanvasElement, color: boolean) => {
      const t = keep(new THREE.CanvasTexture(c));
      if (color) t.colorSpace = THREE.SRGBColorSpace;
      t.anisotropy = 8;
      if (part !== undefined) {
        t.repeat.x = 0.5;
        t.offset.x = part * 0.5;
      }
      return t;
    };
    const metal = make(metalOf(source), false);
    return keep(new THREE.MeshStandardMaterial({ map: make(source, true), metalnessMap: metal, roughnessMap: metal, metalness: 1, roughness: 1 }));
  };
  const edge = keep(new THREE.MeshStandardMaterial({ color: "#e9dfcb", roughness: 0.9 }));
  const slab = (w: number, h: number, front: THREE.Material, back: THREE.Material) => {
    const mesh = new THREE.Mesh(keep(new THREE.BoxGeometry(w, h, 1.6)), [edge, edge, edge, edge, front, back]);
    mesh.castShadow = mesh.receiveShadow = true;
    return mesh;
  };

  // capa: a arte "Requinte" da papelaria, cortada ao meio pelas duas portas
  const cover = sheet(CW, CH, (g) => g.drawImage(coverArt, 0, 0, CW, CH));
  const lining = sheet(HALF, CH, (g) => {
    g.fillStyle = "#f3ead9";
    g.fillRect(0, 0, HALF, CH);
    g.strokeStyle = GOLD;
    g.lineWidth = 1;
    g.strokeRect(8, 8, HALF - 16, CH - 16);
    g.lineWidth = 0.5;
    g.strokeRect(11, 11, HALF - 22, CH - 22);
  });
  const inside = sheet(CW, CH, (g) => {
    const shade = g.createLinearGradient(0, 0, 0, CH);
    shade.addColorStop(0, "#20386a");
    shade.addColorStop(1, "#111f3d");
    g.fillStyle = shade;
    g.fillRect(0, 0, CW, CH);
    g.strokeStyle = GOLD;
    g.lineWidth = 1;
    g.strokeRect(7, 7, CW - 14, CH - 14);
  });
  const pocketArt = sheet(CW, POCKET, (g) => {
    g.fillStyle = "#faf5ea";
    g.fillRect(0, 0, CW, POCKET);
    g.fillStyle = GOLD;
    g.fillRect(0, 0, CW, 2.5);
    g.strokeStyle = GOLD;
    g.lineWidth = 0.8;
    g.strokeRect(7, 9, CW - 14, POCKET - 16);
    g.textAlign = "center";
    g.fillStyle = "#182c52";
    g.font = "21px 'Great Vibes', cursive";
    g.fillText("Vocês estão convidados", HALF, 41);
    g.font = "500 8px Jost, sans-serif";
    g.letterSpacing = "1.2px";
    g.fillText("21 DE JULHO DE 2027", HALF, 60);
  });
  const M = 50;
  const medalArt = sheet(M, M, (g) => {
    g.fillStyle = "#182c52";
    g.fillRect(0, 0, M, M);
    g.strokeStyle = GOLD;
    g.lineWidth = 1.2;
    g.beginPath();
    g.arc(M / 2, M / 2, M / 2 - 3.5, 0, 7);
    g.stroke();
    g.fillStyle = "#dcb365";
    g.textAlign = "center";
    g.textBaseline = "middle";
    g.font = "500 15px 'Playfair Display', serif";
    g.fillText("M&R", M / 2, M / 2 + 1);
  });

  const back = slab(CW, CH, paper(inside), edge);
  const pocket = slab(CW, POCKET, paper(pocketArt), edge);
  pocket.position.set(0, -(CH - POCKET) / 2, 9);
  card.add(back, pocket);
  const liningPaper = paper(lining);
  const door = (side: -1 | 1) => {
    const hinge = new THREE.Group();
    hinge.position.set(side * HALF, 0, 13);
    const leaf = slab(HALF, CH, paper(cover, side < 0 ? 0 : 1), liningPaper);
    leaf.position.x = (-side * HALF) / 2;
    hinge.add(leaf);
    card.add(hinge);
    return hinge;
  };
  const left = door(-1);
  const right = door(1);
  const goldEdge = keep(new THREE.MeshStandardMaterial({ color: GOLD, metalness: 1, roughness: 0.3 }));
  const medal = new THREE.Mesh(keep(new THREE.CylinderGeometry(M / 2, M / 2, 2.4, 64).rotateX(Math.PI / 2).rotateZ(Math.PI / 2)), [goldEdge, paper(medalArt), goldEdge]);
  medal.position.set(-HALF, 0, 2.2);
  medal.castShadow = true;
  right.add(medal);

  const ground = new THREE.Mesh(
    keep(new THREE.PlaneGeometry(1, 1)),
    keep(new THREE.ShaderMaterial({
      transparent: true, depthWrite: false,
      vertexShader: "varying vec2 v; void main(){ v = uv; gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.); }",
      fragmentShader: "varying vec2 v; void main(){ vec2 q = abs(v - .5) * 2.; float a = (1. - smoothstep(.45, 1., q.x)) * (1. - smoothstep(.45, 1., q.y)); gl_FragColor = vec4(.05, .06, .12, a * .42); }",
    })),
  );
  ground.scale.set(CW * 1.45, CH * 1.4, 1);
  ground.position.set(6, -16, -20);
  ground.renderOrder = -1;
  card.add(ground);

  let k = 1; // tamanho do convite e do aparelho, conforme a área
  let W = 0, H = 0, homeX = 0, homeY = 0, baseX = 0, baseY = 0;
  const resize = () => {
    const area = holder.getBoundingClientRect();
    if (!area.width) return;
    const box = art.getBoundingClientRect();
    W = area.width;
    H = area.height;
    renderer.setPixelRatio(Math.min(window.devicePixelRatio || 1, 2));
    renderer.setSize(W, H, false);
    camera.aspect = W / H;
    camera.fov = (2 * Math.atan(H / 2 / DEPTH) * 180) / Math.PI;
    camera.updateProjectionMatrix();
    // aberto, o conjunto mede cerca de 1,62 x a largura do convite
    k = Math.min((box.width / 440) * 1.65, (W - 6) / (CW * 1.68));
    const toX = area.left - box.left + W / 2;
    const toY = area.top - box.top + H / 2;
    // centralizado, contando a parte do celular que passa acima do convite
    homeX = box.width / 2 - toX;
    homeY = toY - (box.height / 2 + 27 * k);
    // celular parado, em relação ao centro da cena (offset ignora o transform)
    baseX = phone.offsetLeft - toX;
    baseY = toY - phone.offsetTop;
  };

  const look = { x: 0, y: 0, tx: 0, ty: 0 };
  let clock = 0;
  let way = 1; // -1 enquanto fecha para tocar de novo
  let started = false;
  let last = 0, raf = 0, visible = false;
  const a = new THREE.Vector3();
  const b = new THREE.Vector3();
  const screen = (v: THREE.Vector3) => {
    card.localToWorld(v).project(camera);
    v.x *= W / 2;
    v.y *= H / 2;
    return v;
  };

  const draw = () => {
    const drop = settle(clock / T.drop);
    const l = ease((clock - T.open) / (T.openEnd - T.open - 0.15));
    const r = ease((clock - T.open - 0.15) / (T.openEnd - T.open - 0.15));
    const rise = settle((clock - T.rise) / (T.end - T.rise));
    const back_ = 1 - drop;
    canvas.style.opacity = String(clamp(clock / 0.35));
    card.position.set(homeX, homeY + back_ * 90, back_ * 90);
    // chega inclinado e fica quase de frente
    card.scale.setScalar(k);
    card.rotation.set(back_ * 0.5 + look.y * 0.07, -back_ * 0.7 + look.x * 0.13 + (1 - l) * drop * 0.16, back_ * -0.12);
    left.rotation.y = -l * 2.05;
    right.rotation.y = r * 2.05;
    // some enquanto a porta gira, para não sobrar atrás dela
    medal.scale.setScalar(Math.max(0.001, 1 - ease((r - 0.12) / 0.45)));
    card.updateMatrixWorld(true);

    // celular: sobe por trás do bolso, recortado na borda dele, já com a perspectiva
    screen(a.set(-HALF, -CH / 2 + POCKET, 10));
    screen(b.set(HALF, -CH / 2 + POCKET, 10));
    const pw = phone.offsetWidth * k, ph = phone.offsetHeight * k;
    const middle = (a.x + b.x) / 2;
    const px = middle - pw / 2;
    const lineAt = (x: number) => a.y + ((b.y - a.y) * (x - a.x)) / (b.x - a.x);
    const top = lineAt(middle) + (ph - 24 * k) * rise - 6 * (1 - rise);
    phone.style.transform = `translate(${px - baseX}px, ${baseY - top}px) scale(${k})`;
    phone.style.opacity = rise > 0 ? "1" : "0";
    const cutAt = (x: number) => `${x}px ${(top - lineAt(px + x * k)) / k}px`;
    const far = phone.offsetWidth + 30; // folga para a sombra do aparelho
    phone.style.clipPath = `polygon(-30px -40px, ${far}px -40px, ${cutAt(far)}, ${cutAt(-30)})`;
    renderer.render(scene, camera);
  };

  const frame = (now: number) => {
    raf = 0;
    const dt = Math.min(0.05, last ? (now - last) / 1000 : 0.016);
    last = now;
    if (way < 0) {
      clock -= dt * 2.4;
      if (clock <= T.drop) {
        clock = T.drop;
        way = 1;
      }
    } else clock = Math.min(T.end, clock + dt);
    const f = 1 - Math.exp(-dt * 5);
    look.x += (look.tx - look.x) * f;
    look.y += (look.ty - look.y) * f;
    draw();
    // parado: não gasta bateria até o próximo movimento
    if (clock < T.end || Math.abs(look.tx - look.x) + Math.abs(look.ty - look.y) > 0.002) wake();
    else last = 0;
  };
  const wake = () => {
    if (!raf && started && visible && !document.hidden) raf = requestAnimationFrame(frame);
  };
  const replay = () => {
    if (!started || clock < T.end) return;
    way = -1;
    wake();
  };
  const onPointer = (ev: PointerEvent) => {
    if (ev.pointerType !== "mouse") return;
    look.tx = (ev.clientX / window.innerWidth) * 2 - 1;
    look.ty = (ev.clientY / window.innerHeight) * 2 - 1;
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
    if (started) draw();
  });
  const io = new IntersectionObserver(([entry]) => {
    visible = entry.isIntersecting;
    last = 0;
    // no celular o convite começa fora da tela: espera a área aparecer
    if (visible && !started) {
      started = true;
      art.classList.add("com-convite");
    }
    wake();
  }, { threshold: 0.4 });

  // o celular fica recortado dentro do convite, então não serve para saber se a área está na tela
  const spot = document.createElement("i");
  spot.style.cssText = `position:absolute; left:0; bottom:0; width:1px; height:${CH}px`;
  holder.append(canvas, spot);
  resize();
  renderer.compile(scene, camera);
  ro.observe(holder);
  io.observe(spot);
  art.addEventListener("click", replay);
  window.addEventListener("pointermove", onPointer, { passive: true });
  document.addEventListener("visibilitychange", onHidden);
  canvas.addEventListener("webglcontextlost", lost);

  return () => {
    cancelAnimationFrame(raf);
    started = false;
    ro.disconnect();
    io.disconnect();
    art.classList.remove("com-convite");
    for (const p of ["transform", "opacity", "clip-path"]) phone.style.removeProperty(p);
    art.removeEventListener("click", replay);
    window.removeEventListener("pointermove", onPointer);
    document.removeEventListener("visibilitychange", onHidden);
    canvas.removeEventListener("webglcontextlost", lost);
    trash.forEach((x) => x.dispose());
    renderer.dispose();
    canvas.remove();
    spot.remove();
  };
}
