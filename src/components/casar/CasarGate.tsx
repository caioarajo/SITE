"use client";

import AccessGate from "@/components/site/AccessGate";
import type { AccessStatus } from "@/lib/acesso";
import { api, Logo } from "./ui";

/** Tela de quem tem conta na LP Casar, mas ainda não foi liberado. */
export default function CasarGate(props: { status: AccessStatus | null; email: string; whatsapp: string }) {
  const signOut = async () => {
    await api("/api/casar/auth", "POST", { action: "logout" });
    window.location.href = "/lp-casar";
  };
  return (
    <main className="lc-root lc-gate">
      <div className="lc-auth">
        <Logo />
        <AccessGate service="casar" {...props} />
        <button type="button" className="lc-text-btn" onClick={() => void signOut()}>Sair de {props.email}</button>
      </div>
    </main>
  );
}
