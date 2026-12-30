"use client";

import { useEffect, useRef, useState } from "react";

/**
 * Convite em 3D da abertura. O Three.js só é baixado depois da página pronta. Sem WebGL, com
 * "reduzir movimento", com internet lenta ou se algo falhar, entra uma imagem do convite aberto.
 */
export default function PaperInvite() {
  const holder = useRef<HTMLDivElement>(null);
  const [still, setStill] = useState(false);

  useEffect(() => {
    const box = holder.current!;
    const art = box.parentElement!;
    let dispose: (() => void) | undefined;
    let cancelled = false;
    let late = 0;
    const stop = () => {
      cancelled = true;
      window.clearTimeout(late);
      dispose?.();
      dispose = undefined;
    };
    const off = () => {
      stop();
      art.classList.add("sem-convite");
      setStill(true);
    };
    const start = () => {
      if (window.matchMedia("(prefers-reduced-motion: reduce)").matches || !("WebGL2RenderingContext" in window)) return off();
      late = window.setTimeout(off, 7000);
      import("./scene")
        .then(({ createInvite }) => (cancelled ? undefined : createInvite(box, art, off)))
        .then((end) => {
          window.clearTimeout(late);
          if (cancelled) end?.();
          else dispose = end;
        })
        .catch((err) => {
          console.warn("[lp-casar] sem 3D:", (err as Error).message);
          if (!cancelled) off();
        });
    };
    if (document.readyState === "complete") start();
    else window.addEventListener("load", start, { once: true });
    return () => {
      window.removeEventListener("load", start);
      stop();
      art.classList.remove("sem-convite");
    };
  }, []);

  return (
    <div className="lc-land-convite" ref={holder}>
      {/* eslint-disable-next-line @next/next/no-img-element */}
      {still && <img src="/images/casar/convite-aberto.webp" alt="" />}
    </div>
  );
}
