"use client";

import { useEffect, useRef, useState } from "react";
import { createPortal } from "react-dom";
import Lacre from "./Lacre";

/** Tela do envio do formulário: a carta é lacrada e, em seguida, o WhatsApp abre. */
export default function SealSending({
  letter,
  whatsappUrl,
  onSealed,
  onClose,
}: {
  letter: { top: string; title: string; bottom: string };
  /** Só existe depois que o pedido foi salvo e a carta, lacrada. */
  whatsappUrl: string | null;
  onSealed: () => void;
  onClose: () => void;
}) {
  const [failed, setFailed] = useState(false);
  const box = useRef<HTMLDivElement>(null);
  const close = useRef(onClose);
  close.current = onClose;
  const ready = Boolean(whatsappUrl);

  useEffect(() => {
    const before = document.activeElement as HTMLElement | null;
    const overflow = document.documentElement.style.overflow;
    document.documentElement.style.overflow = "hidden";
    box.current?.focus();
    return () => {
      document.documentElement.style.overflow = overflow;
      before?.focus?.({ preventScroll: true });
    };
  }, []);

  useEffect(() => {
    if (!ready) return;
    const onKey = (e: KeyboardEvent) => e.key === "Escape" && close.current();
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [ready]);

  return createPortal(
    <div className="seal-screen" role="dialog" aria-modal="true" aria-label="Envio do seu pedido" tabIndex={-1} ref={box}>
      {!failed && (
        <Lacre
          className="seal-canvas"
          mode="envio"
          letter={letter}
          onDone={onSealed}
          onFail={() => {
            setFailed(true);
            onSealed();
          }}
        />
      )}
      <div className="seal-text" aria-live="polite">
        <p className="seal-title">{ready ? "Seu pedido está pronto!" : "Preparando o seu pedido…"}</p>
        <div className={`seal-actions${ready ? " is-on" : ""}`}>
          {whatsappUrl && (
            <>
              <p>Agora é só tocar em enviar no WhatsApp.</p>
              <a className="btn btn-primary" href={whatsappUrl} target="_blank" rel="noopener noreferrer">
                Abrir o WhatsApp
              </a>
              <button type="button" className="seal-back" onClick={onClose}>
                Voltar ao site
              </button>
            </>
          )}
        </div>
      </div>
    </div>,
    document.body,
  );
}
