"use client";

import { useEffect, useRef } from "react";

/**
 * Convite em 3D da abertura. O Three.js só é baixado depois da página pronta. Sem WebGL, com
 * "reduzir movimento" ou se algo falhar, fica a foto com o celular ao lado, como sempre foi.
 */
export default function PaperInvite() {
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
        .then(({ createInvite }) => (cancelled ? undefined : createInvite(box, box.parentElement!, stop)))
        .then((end) => {
          if (cancelled) end?.();
          else dispose = end;
        })
        .catch((err) => console.warn("[lp-casar] sem 3D:", (err as Error).message));
    };
    if (document.readyState === "complete") start();
    else window.addEventListener("load", start, { once: true });
    return () => {
      window.removeEventListener("load", start);
      stop();
    };
  }, []);

  return <div className="lc-land-convite" ref={holder} />;
}
