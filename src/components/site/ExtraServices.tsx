import Link from "next/link";
import Reveal, { RevealGroup, RevealItem } from "./Reveal";

const EXTRAS = [
  {
    href: "/lp-casar",
    name: "LP Casar",
    logo: "/logo-lp-casar-navy.svg",
    tone: "light",
    when: "Antes da festa",
    text: "O site do casamento de vocês, com confirmação de presença e lista de presentes via Pix.",
  },
  {
    href: "/lp-memorias",
    name: "LP Memórias",
    logo: "/logo-lp-memorias-cream.png",
    tone: "dark",
    when: "Durante a festa",
    text: "Os convidados enviam fotos e vídeos pelo celular, sem aplicativo, e eles aparecem no telão na hora.",
  },
];

/** Serviços adicionais (LP Casar e LP Memórias), abaixo dos pacotes. */
export default function ExtraServices() {
  return (
    <div className="addons" id="servicos-adicionais">
      <Reveal className="addons-head">
        <h3 className="serif">Serviços adicionais</h3>
        <p>Para somar ao seu pacote, antes e durante a festa.</p>
      </Reveal>
      <RevealGroup className="addons-grid">
        {EXTRAS.map((s) => (
          <RevealItem key={s.href} className="addon">
            <Link href={s.href} className="addon-link">
              <span className={`addon-brand ${s.tone}`}>
                <img src={s.logo} alt={s.name} loading="lazy" />
              </span>
              <span className="addon-body">
                <span className="addon-when">{s.when}</span>
                <span className="addon-text">{s.text}</span>
                <span className="addon-cta">
                  Conhecer a {s.name} <span aria-hidden="true">→</span>
                </span>
              </span>
            </Link>
          </RevealItem>
        ))}
      </RevealGroup>
    </div>
  );
}
