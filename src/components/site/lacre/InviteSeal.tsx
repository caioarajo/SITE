"use client";

import { useEffect, useRef, useState, type CSSProperties } from "react";
import Lacre, { canSeal } from "./Lacre";
import type { Seal } from "./scene";

/** Convite lacrado que abre o site dos noivos. Ao tocar, o lacre se rompe e a carta sobe. */
export default function InviteSeal({
  names,
  date,
  wax,
  font,
  style,
  storageKey,
  onOpen,
}: {
  names: string;
  date: string;
  wax: string;
  font: string;
  style?: CSSProperties;
  /** Guarda que o convite já foi aberto nesta visita. */
  storageKey?: string;
  onOpen: () => void;
}) {
  const [stage, setStage] = useState<"loading" | "closed" | "opening" | "leaving">("loading");
  const seal = useRef<Seal | null>(null);
  const finish = useRef(onOpen);
  finish.current = onOpen;

  const leave = () => {
    try {
      if (storageKey) sessionStorage.setItem(storageKey, "1");
    } catch {}
    setStage("leaving");
    window.setTimeout(() => finish.current(), 700);
  };

  useEffect(() => {
    let seen = false;
    try {
      seen = Boolean(storageKey && sessionStorage.getItem(storageKey));
    } catch {}
    if (seen || !canSeal()) {
      finish.current();
      return;
    }
    const overflow = document.documentElement.style.overflow;
    document.documentElement.style.overflow = "hidden";
    return () => {
      document.documentElement.style.overflow = overflow;
    };
  }, [storageKey]);

  const open = () => {
    if (stage !== "closed") return;
    setStage("opening");
    seal.current?.open();
  };

  return (
    <div className={`invite-seal is-${stage}`} style={style} role="dialog" aria-modal="true" aria-label={`Convite de ${names}`}>
      <noscript>
        <style>{".invite-seal{display:none !important}"}</style>
      </noscript>
      <p className="invite-names" style={{ fontFamily: font }}>{names}</p>
      <button type="button" className="invite-open" onClick={open} disabled={stage !== "closed"} aria-label="Abrir o convite">
        <Lacre
          className="seal-canvas"
          mode="convite"
          wax={wax}
          letter={{ top: "Convite", title: names, bottom: date, font }}
          control={seal}
          onReady={() => setStage("closed")}
          onDone={leave}
          onFail={() => finish.current()}
        />
      </button>
      <p className="invite-hint" aria-hidden="true">Toque no lacre para abrir</p>
      <button type="button" className="invite-skip" onClick={leave}>Ir direto para o site</button>
    </div>
  );
}
