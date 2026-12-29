"use client";

import { useState, type CSSProperties } from "react";
import InviteSeal from "@/components/site/lacre/InviteSeal";
import Lacre from "@/components/site/lacre/Lacre";
import SealSending from "@/components/site/lacre/SealSending";

const theme = { "--s-primary": "#b3122b", "--s-bg": "#ffffff", "--s-text": "#2c2024", "--s-accent": "#efe9e2" } as CSSProperties;

/** Só demonstração: nada é salvo nem enviado. */
export default function Demo() {
  const [name, setName] = useState("Mariana");
  const [open, setOpen] = useState<"" | "form" | "invite">("");
  const [ready, setReady] = useState(false);
  const [stamp, setStamp] = useState(0);
  const card: CSSProperties = { marginTop: 22 };
  return (
    <main style={{ minHeight: "100vh", background: "var(--cream-alt)", padding: "48px 20px" }}>
      <div style={{ maxWidth: 560, margin: "0 auto" }}>
        <h1 className="serif" style={{ fontSize: 34, fontStyle: "italic" }}>Lacre de cera</h1>
        <p>Demonstração: nada é salvo nem enviado.</p>

        <div className="inquiry-form" style={card}>
          <h2 style={{ fontSize: 20, marginBottom: 14 }}>1. Formulário de contato</h2>
          <div className="field">
            <label htmlFor="d-name">Seu nome</label>
            <input id="d-name" value={name} maxLength={60} onChange={(e) => setName(e.target.value)} />
          </div>
          <button type="button" className="btn btn-primary" onClick={() => { setReady(false); setOpen("form"); }}>Enviar pelo WhatsApp</button>
        </div>

        <div className="inquiry-form" style={card}>
          <h2 style={{ fontSize: 20, marginBottom: 14 }}>2. Site dos noivos</h2>
          <button type="button" className="btn btn-primary" onClick={() => setOpen("invite")}>Abrir o convite</button>
        </div>

        <div className="inquiry-form" style={card}>
          <h2 style={{ fontSize: 20, marginBottom: 14 }}>3. Convite do fornecedor</h2>
          <button type="button" className="btn btn-primary" onClick={() => setStamp(stamp + 1)}>Confirmar presença</button>
          {stamp > 0 && (
            <div className="supplier-sealed" style={{ marginTop: 16 }}>
              <Lacre key={stamp} className="seal-canvas" mode="selo" onFail={() => {}} />
              <div className="status-badge status-confirmado" style={{ fontSize: 14, padding: "10px 18px" }}>Presença confirmada</div>
            </div>
          )}
        </div>
      </div>

      {open === "form" && (
        <SealSending
          letter={{ top: "Para Lia Pontes", title: name.trim() || "Seu evento", bottom: "Casamento  •  12/06/2027" }}
          whatsappUrl={ready ? "https://web.whatsapp.com" : null}
          onSealed={() => setReady(true)}
          onClose={() => setOpen("")}
        />
      )}
      {open === "invite" && (
        <InviteSeal names="Ana & Pedro" date="12 de junho de 2027  •  Manaus" wax="#b3122b" font="'Playfair Display', serif" style={theme} onOpen={() => setOpen("")} />
      )}
    </main>
  );
}
