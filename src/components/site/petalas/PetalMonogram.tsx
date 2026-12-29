"use client";

import { useEffect, useRef } from "react";

/**
 * Pétalas 3D da abertura. O Three.js só é baixado no navegador, depois do conteúdo.
 * Sem WebGL, com "reduzir movimento" ligado ou se algo falhar, a abertura fica como
 * sempre foi, com a foto dos noivos (a classe `com-petalas` é o que esconde a foto).
 */
export default function PetalMonogram() {
  const holder = useRef<HTMLDivElement>(null);

  useEffect(() => {
    const box = holder.current!;
    const hero = box.closest<HTMLElement>(".hero")!;
    const off = () => {
      hero.classList.remove("com-petalas");
      hero.classList.add("sem-petalas");
      hero.style.removeProperty("--foto");
    };
    if (window.matchMedia("(prefers-reduced-motion: reduce)").matches || !("WebGL2RenderingContext" in window)) {
      off();
      return;
    }
    hero.classList.remove("sem-petalas");
    hero.classList.add("com-petalas");

    const canvas = document.createElement("canvas");
    let dispose: (() => void) | undefined;
    let cancelled = false;
    // internet lenta: não deixa a abertura vazia esperando
    const late = window.setTimeout(() => {
      cancelled = true;
      off();
    }, 7000);
    import("./scene")
      .then(({ createPetals }) => {
        window.clearTimeout(late);
        if (cancelled) return;
        box.appendChild(canvas);
        dispose = createPetals(canvas, hero);
      })
      .catch(() => {
        window.clearTimeout(late);
        canvas.remove();
        off();
      });

    return () => {
      cancelled = true;
      window.clearTimeout(late);
      dispose?.();
      canvas.remove();
    };
  }, []);

  return <div className="hero-petalas" ref={holder} aria-hidden="true" />;
}
