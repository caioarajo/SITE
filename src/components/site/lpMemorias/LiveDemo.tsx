"use client";

import { AnimatePresence, motion } from "framer-motion";
import { useEffect, useState } from "react";

// Simulação da página de vendas: roda só no navegador, sem enviar nem salvar nada.
// As fotos aprovadas passam sozinhas, como no telão de verdade; "Pausar telão" interrompe.

const SLIDE_SECONDS = 4;

// As primeiras já estão no telão quando a página abre; as outras ficam no celular, para a pessoa enviar.
const SAMPLES = [
  { src: "/images/memorias/demo-pista.webp", name: "Rafael", caption: "Melhor festa do ano" },
  { src: "/images/memorias/demo-turma.webp", name: "Marina", caption: "Que festa linda!" },
  { src: "/images/memorias/demo-petalas.webp", name: "Tio Carlos", caption: "Vivam os noivos!" },
  { src: "/images/memorias/demo-alegria.webp", name: "Prima Clara", caption: "Muito amor nesse dia" },
  { src: "/images/memorias/demo-bolo.webp", name: "Dani", caption: "Emocionada aqui" },
  { src: "/images/memorias/demo-brinde.webp", name: "Lucas", caption: "Um brinde aos noivos!" },
  { src: "/images/memorias/demo-flores.webp", name: "Vó Lourdes", caption: "Que Deus abençoe" },
  { src: "/images/memorias/demo-altar.webp", name: "Bia", caption: "Que momento" },
  { src: "/images/memorias/demo-arco.webp", name: "Sofia", caption: "Lindos demais" },
];
const ON_WALL = [0, 1, 2];
const ON_PHONE = [3, 4, 5, 6, 7, 8];

type Layout = "cinema" | "mosaico" | "polaroid";
const LAYOUTS: { key: Layout; label: string }[] = [
  { key: "cinema", label: "Cinema" },
  { key: "mosaico", label: "Mosaico" },
  { key: "polaroid", label: "Polaroid" },
];

export default function LiveDemo({ qr }: { qr: string }) {
  const [sent, setSent] = useState<number[]>([]);
  const [pending, setPending] = useState<number[]>([]);
  const [approved, setApproved] = useState<number[]>(ON_WALL);
  const [hidden, setHidden] = useState<number[]>([]);
  const [auto, setAuto] = useState(true);
  const [paused, setPaused] = useState(false);
  const [layout, setLayout] = useState<Layout>("cinema");
  const [hearts, setHearts] = useState<number[]>([]);
  const [shownId, setShownId] = useState<number | null>(ON_WALL[0]);

  // Foto recém-aprovada entra na hora; depois o telão segue a sequência.
  const publish = (i: number) => {
    setApproved((a) => [...a, i]);
    setShownId(i);
  };
  const send = (i: number) => {
    if (sent.includes(i)) return;
    setSent((s) => [...s, i]);
    if (auto) publish(i);
    else setPending((p) => [...p, i]);
  };
  // Ao desligar a aprovação, o que estava aguardando também vai para o telão.
  const toggleAuto = (checked: boolean) => {
    setAuto(checked);
    if (!checked || !pending.length) return;
    setApproved((a) => [...a, ...pending]);
    setShownId(pending[0]);
    setPending([]);
  };
  const approve = (i: number) => {
    setPending((p) => p.filter((x) => x !== i));
    publish(i);
  };
  const hide = (i: number) => {
    setPending((p) => p.filter((x) => x !== i));
    setApproved((a) => a.filter((x) => x !== i));
    setHidden((h) => [...h, i]);
  };
  const like = () => {
    const id = Date.now();
    setHearts((h) => [...h, id]);
    setTimeout(() => setHearts((h) => h.filter((x) => x !== id)), 2200);
  };
  const reset = () => {
    setSent([]);
    setPending([]);
    setApproved(ON_WALL);
    setHidden([]);
    setAuto(true);
    setPaused(false);
    setHearts([]);
    setShownId(ON_WALL[0]);
  };

  const current = shownId !== null && approved.includes(shownId) ? shownId : approved[approved.length - 1];
  const position = approved.indexOf(current);
  // O mural de polaroids tem 6 lugares: mostra as 6 fotos que terminam na atual, cada uma no seu lugar.
  const boardStart = Math.min(Math.max(position - 5, 0), Math.max(approved.length - 6, 0));
  const board = approved.map((id, order) => ({ id, slot: order % 6 })).slice(boardStart, boardStart + 6);

  useEffect(() => {
    if (paused || approved.length < 2) return;
    const timer = setTimeout(() => setShownId(approved[(position + 1) % approved.length]), SLIDE_SECONDS * 1000);
    return () => clearTimeout(timer);
  }, [paused, approved, position]);

  return (
    <div className="fv-demo">
      <div className="fv-demo-col">
        <p className="fv-demo-label">Celular do convidado</p>
        <div className="fv-demo-phone">
          <p className="fv-demo-phone-title serif">Ana &amp; Pedro</p>
          <p className="fv-demo-hint">{sent.length === ON_PHONE.length ? "Todas enviadas. Que tal recomeçar?" : auto ? "Toque em uma foto e veja no telão" : "Toque em uma foto e aprove no painel"}</p>
          <ul className="fv-demo-thumbs">
            {ON_PHONE.map((i) => (
              <li key={i}>
                <button type="button" disabled={sent.includes(i)} onClick={() => send(i)} aria-label={`Enviar a foto de ${SAMPLES[i].name}`}>
                  {/* eslint-disable-next-line @next/next/no-img-element */}
                  <img src={SAMPLES[i].src} alt="" loading="lazy" />
                  {sent.includes(i) && <span>Enviada</span>}
                </button>
              </li>
            ))}
          </ul>
          <button type="button" className="fv-demo-like" disabled={!approved.length} onClick={like}>♥ Curtir a foto do telão</button>
        </div>
      </div>

      <div className="fv-demo-col">
        <p className="fv-demo-label">Painel de aprovação</p>
        <div className="fv-demo-panel">
          <label className="fv-demo-toggle">
            <input type="checkbox" checked={!auto} onChange={(e) => toggleAuto(!e.target.checked)} />
            Aprovar antes de exibir
          </label>
          {pending.length === 0 ? (
            <p className="fv-demo-empty" role="status">{auto ? "As fotos vão direto para o telão. Marque a opção acima para aprovar uma a uma." : sent.length ? "Nenhuma foto aguardando." : "As fotos enviadas chegam aqui."}</p>
          ) : (
            <ul className="fv-demo-queue">
              {pending.map((i) => (
                <li key={i}>
                  {/* eslint-disable-next-line @next/next/no-img-element */}
                  <img src={SAMPLES[i].src} alt="" />
                  <div>
                    <p>{SAMPLES[i].name}</p>
                    <div className="fv-demo-queue-actions">
                      <button type="button" className="is-primary" onClick={() => approve(i)}>Aprovar</button>
                      <button type="button" onClick={() => hide(i)}>Ocultar</button>
                    </div>
                  </div>
                </li>
              ))}
            </ul>
          )}
          {approved.length > 0 && (
            <button type="button" className="fv-demo-link" onClick={() => hide(current)}>Tirar a foto atual do telão</button>
          )}
          <p className="fv-demo-count">No telão: {approved.length} · Ocultas: {hidden.length}</p>
        </div>
      </div>

      <div className="fv-demo-col fv-demo-col-wide">
        <p className="fv-demo-label">Telão da festa</p>
        <div className={`fv-demo-wall ${!paused && layout === "mosaico" && approved.length > 0 ? "is-mosaico" : ""}`} data-testid="demo-wall">
          <div className="fv-demo-stage">
          {paused ? (
            <div className="fv-demo-idle">
              <p className="serif">Ana &amp; Pedro</p>
              <small>Já voltamos com as fotos de vocês</small>
            </div>
          ) : approved.length === 0 ? (
            <div className="fv-demo-idle">
              <p className="serif">Ana &amp; Pedro</p>
              <small>Seja o primeiro a aparecer aqui</small>
            </div>
          ) : layout === "cinema" ? (
            <AnimatePresence initial={false}>
              <motion.div key={current} className="fv-demo-cinema" initial={{ opacity: 0 }} animate={{ opacity: 1 }} exit={{ opacity: 0 }} transition={{ duration: 0.6 }}>
                {/* eslint-disable-next-line @next/next/no-img-element */}
                <img className="fv-demo-bg" src={SAMPLES[current].src} alt="" />
                {/* eslint-disable-next-line @next/next/no-img-element */}
                <img className="fv-demo-photo" src={SAMPLES[current].src} alt={`Foto enviada por ${SAMPLES[current].name}`} />
              </motion.div>
            </AnimatePresence>
          ) : layout === "mosaico" ? (
            <div className="fv-demo-mosaic" style={{ gridTemplateColumns: `repeat(${Math.min(3, Math.max(approved.length, 1))}, 1fr)` }}>
              {approved.map((i) => (
                // eslint-disable-next-line @next/next/no-img-element
                <img key={i} className={i === current ? "is-current" : undefined} src={SAMPLES[i].src} alt={`Foto enviada por ${SAMPLES[i].name}`} />
              ))}
            </div>
          ) : (
            <div className="fv-demo-board">
              {board.map(({ id: i, slot }) => (
                <div key={i} className="fv-demo-cell" style={{ left: `${1 + (slot % 3) * 32.5}%`, top: `${slot >= 3 ? 56 : 17}%`, zIndex: i === current ? 2 : 1 }}>
                  <motion.figure initial={{ opacity: 0, scale: 1.4 }} animate={{ opacity: 1, scale: i === current ? 1.06 : 1, rotate: ((i * 7) % 11) - 5 }}>
                  {/* eslint-disable-next-line @next/next/no-img-element */}
                  <img src={SAMPLES[i].src} alt={`Foto enviada por ${SAMPLES[i].name}`} />
                  <figcaption>{SAMPLES[i].name}</figcaption>
                </motion.figure>
                </div>
              ))}
            </div>
          )}
          {hearts.map((id) => (
            <span key={id} className="fv-demo-heart" style={{ left: `${15 + (id % 70)}%` }} aria-hidden="true">♥</span>
          ))}
          </div>
          {/* Como no telão real: informações pequenas, nos cantos, sobre a foto. */}
          <div className="fv-demo-brand">
            {/* eslint-disable-next-line @next/next/no-img-element */}
            <img src="/logo-lp-memorias-cream.png" alt="LP Memórias" />
            <span className="serif">Ana &amp; Pedro</span>
          </div>
          {!paused && layout === "cinema" && approved.length > 0 && (
            <div className="fv-demo-credit">
              <p>{SAMPLES[current].caption}</p>
              <small>{SAMPLES[current].name}</small>
            </div>
          )}
          <div className="fv-demo-qr" data-testid="demo-qr">
            <span dangerouslySetInnerHTML={{ __html: qr }} />
            <small>Envie sua foto</small>
          </div>
        </div>
        <div className="fv-demo-controls">
          <div role="radiogroup" aria-label="Estilo do telão" className="fv-demo-layouts">
            {LAYOUTS.map((l) => (
              <button key={l.key} type="button" role="radio" aria-checked={layout === l.key} className={layout === l.key ? "is-on" : ""} onClick={() => setLayout(l.key)}>
                {l.label}
              </button>
            ))}
          </div>
          <button type="button" aria-pressed={paused} onClick={() => setPaused((p) => !p)}>{paused ? "Retomar telão" : "Pausar telão"}</button>
          <button type="button" onClick={reset}>Recomeçar</button>
        </div>
        <p className="fv-demo-note">Nesta simulação, o QR code abre o WhatsApp da Lia. No evento, ele abre a página de envio de fotos.</p>
        {approved.length > 0 && (
          <p className="fv-demo-slide" data-testid="demo-slide">
            {paused
              ? "Telão pausado"
              : approved.length === 1
                ? "Envie mais fotos para vê-las passando no telão"
                : `Foto ${position + 1} de ${approved.length} · troca a cada ${SLIDE_SECONDS} segundos`}
          </p>
        )}
      </div>
    </div>
  );
}
