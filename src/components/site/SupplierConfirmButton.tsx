"use client";

import { useEffect, useState } from "react";
import Lacre, { canSeal, loadSeal } from "./lacre/Lacre";

export default function SupplierConfirmButton({ token, alreadyConfirmed }: { token: string; alreadyConfirmed: boolean }) {
  const [confirmed, setConfirmed] = useState(alreadyConfirmed);
  // o lacre só carimba quando a confirmação acabou de acontecer
  const [seal, setSeal] = useState(false);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    if (!alreadyConfirmed && canSeal()) void loadSeal().catch(() => {});
  }, [alreadyConfirmed]);

  async function confirm() {
    setLoading(true);
    setError(null);
    try {
      const res = await fetch(`/api/convite-fornecedor/${token}/confirmar`, { method: "POST" });
      if (!res.ok) throw new Error("Não foi possível confirmar agora.");
      setSeal(canSeal());
      setConfirmed(true);
    } catch (err) {
      setError(err instanceof Error ? err.message : "Erro ao confirmar.");
    } finally {
      setLoading(false);
    }
  }

  if (confirmed) {
    return (
      <div className={seal ? "supplier-sealed" : undefined} role="status">
        {seal && <Lacre className="seal-canvas" mode="selo" onFail={() => setSeal(false)} />}
        <div className="status-badge status-confirmado" style={{ fontSize: 14, padding: "10px 18px" }}>
          Presença confirmada
        </div>
      </div>
    );
  }

  return (
    <div>
      <button className="admin-btn admin-btn-gold" onClick={confirm} disabled={loading}>
        {loading ? "Confirmando..." : "Confirmar Presença"}
      </button>
      {error && <p style={{ color: "#b3311c", fontSize: 13, marginTop: 10 }}>{error}</p>}
    </div>
  );
}
