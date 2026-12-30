"use client";

import { useEffect, useRef } from "react";

/**
 * Fotos em 3D da abertura. O Three.js só é baixado depois da página pronta, e o telão em HTML
 * só some quando a cena já está desenhada no lugar dele. Sem WebGL, com "reduzir movimento"
 * ou se algo falhar, fica o telão em HTML.
 */
export default function FloatingPhotos() {
  const holder = useRef<HTMLDivElement>(null);

  useEffect(() => {
    const box = holder.current!;
    if (window.matchMedia("(prefers-reduced-motion: reduce)").matches || !("WebGL2RenderingContext" in window)) return;
    let dispose: (() => void) | undefined;
    let cancelled = false;
    const stop = () => {
      cancelled = true;
      dispose?.();
      dispose = undefined;
    };
    const start = () => {
      import("./scene")
        .then(({ createPhotos }) => (cancelled ? undefined : createPhotos(box, box.parentElement!, stop)))
        .then((end) => {
          if (cancelled) end?.();
          else dispose = end;
        })
        .catch((err) => console.warn("[lp-memorias] sem 3D:", (err as Error).message));
    };
    if (document.readyState === "complete") start();
    else window.addEventListener("load", start, { once: true });
    return () => {
      window.removeEventListener("load", start);
      stop();
    };
  }, []);

  return <div className="fv-fotos" ref={holder} />;
}
