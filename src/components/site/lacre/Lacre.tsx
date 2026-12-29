"use client";

import { useEffect, useRef, type RefObject } from "react";
import type { Seal, SealOptions } from "./scene";

/** O 3D só é usado quando o aparelho aguenta e a pessoa não pediu menos movimento. */
export const canSeal = () =>
  typeof window !== "undefined" && "WebGL2RenderingContext" in window && !window.matchMedia("(prefers-reduced-motion: reduce)").matches;

export const loadSeal = () => import("./scene");

type Props = SealOptions & {
  className?: string;
  control?: RefObject<Seal | null>;
  onReady?: () => void;
  /** Sem 3D ou com internet lenta: quem usa segue o caminho sem animação. */
  onFail: () => void;
};

export default function Lacre({ className, control, onReady, onFail, ...options }: Props) {
  const holder = useRef<HTMLDivElement>(null);
  const latest = useRef({ options, onReady, onFail });
  latest.current = { options, onReady, onFail };

  useEffect(() => {
    const box = holder.current!;
    const canvas = document.createElement("canvas");
    let seal: Seal | undefined;
    let over = false;
    const fail = () => {
      if (over) return;
      over = true;
      canvas.remove();
      latest.current.onFail();
    };
    if (!canSeal()) {
      fail();
      return;
    }
    const late = window.setTimeout(fail, 5000);
    // espera as fontes da carta, sem travar se elas demorarem
    const fonts = Promise.race([document.fonts?.ready, new Promise((r) => setTimeout(r, 800))]);
    Promise.all([loadSeal(), fonts])
      .then(([{ createSeal }]) => {
        window.clearTimeout(late);
        if (over) return;
        box.appendChild(canvas);
        seal = createSeal(canvas, { ...latest.current.options, onDone: () => latest.current.options.onDone?.() });
        if (control) control.current = seal;
        latest.current.onReady?.();
      })
      .catch(() => {
        window.clearTimeout(late);
        fail();
      });
    return () => {
      over = true;
      window.clearTimeout(late);
      seal?.dispose();
      if (control) control.current = null;
      canvas.remove();
    };
  }, [control]);

  return <div ref={holder} className={className} aria-hidden="true" />;
}
