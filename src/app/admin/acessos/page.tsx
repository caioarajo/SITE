"use client";

import { useRouter } from "next/navigation";
import { useCallback, useEffect, useState } from "react";
import type { AccessStatus, Service } from "@/lib/acesso";

type Row = {
  user_id: string;
  service: Service;
  status: AccessStatus;
  name: string;
  email: string;
  phone: string;
  event_date: string | null;
  note: string;
  created_at: string;
};

const SERVICE = { casar: "LP Casar", memorias: "LP Memórias" };
const STATUS = {
  pendente: { label: "Pendente", badge: "status-pendente" },
  liberado: { label: "Liberado", badge: "status-pago" },
  recusado: { label: "Não liberado", badge: "status-recusado" },
};
const EFFECT = {
  casar: "O site do casal sai do ar para os convidados até você liberar de novo. Nada é apagado.",
  memorias: "O cliente deixa de entrar no painel dos eventos. As fotos continuam guardadas.",
};
const whats = (phone: string) => {
  const digits = phone.replace(/\D/g, "");
  return digits.length <= 11 ? `55${digits}` : digits;
};

/** Quem se cadastrou na LP Casar e na LP Memórias, e quem pode usar. Só para administradores. */
export default function AcessosPage() {
  const router = useRouter();
  const [rows, setRows] = useState<Row[] | null>(null);
  const [error, setError] = useState("");
  const [busy, setBusy] = useState(false);

  const load = useCallback(async () => {
    const res = await fetch("/api/admin/acessos", { cache: "no-store" });
    const data = (await res.json().catch(() => ({}))) as { requests?: Row[]; error?: string };
    if (!res.ok) setError(data.error ?? "Não foi possível carregar os pedidos.");
    setRows(data.requests ?? []);
  }, []);

  useEffect(() => {
    void load();
  }, [load]);

  const decide = async (row: Row, approve: boolean) => {
    if (row.status === "liberado" && !window.confirm(`Bloquear o acesso de ${row.name} à ${SERVICE[row.service]}? ${EFFECT[row.service]}`)) return;
    setBusy(true);
    setError("");
    const res = await fetch("/api/admin/acessos", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ userId: row.user_id, service: row.service, approve }),
    });
    if (!res.ok) setError(((await res.json().catch(() => ({}))) as { error?: string }).error ?? "Não foi possível alterar o acesso.");
    await load();
    setBusy(false);
    router.refresh(); // atualiza o número de pendentes no menu
  };

  const sorted = rows && [...rows].sort((a, b) => Number(b.status === "pendente") - Number(a.status === "pendente"));

  return (
    <>
      <div className="admin-topbar">
        <div>
          <h1>Liberação de acessos</h1>
          <p>Cadastros feitos na LP Casar e na LP Memórias. O serviço só funciona para quem estiver liberado.</p>
        </div>
      </div>
      {error && <p role="alert" style={{ color: "#a13a2a", marginBottom: 16 }}>{error}</p>}
      <div className="admin-card">
        {!sorted ? (
          <p className="empty-state">Carregando…</p>
        ) : sorted.length === 0 ? (
          <p className="empty-state">Nenhum cadastro ainda. Os pedidos feitos pelo site aparecem aqui.</p>
        ) : (
          <div className="admin-table-wrap">
            <table className="admin-table">
              <thead>
                <tr><th>Cadastro</th><th>Serviço</th><th>Evento</th><th>Situação</th><th>Ações</th></tr>
              </thead>
              <tbody>
                {sorted.map((row) => (
                  <tr key={`${row.user_id}-${row.service}`}>
                    <td style={{ minWidth: 220 }}>
                      <strong>{row.name}</strong>
                      <br />{row.email}
                      {row.phone && <><br /><a href={`https://wa.me/${whats(row.phone)}`} target="_blank" rel="noopener noreferrer" style={{ textDecoration: "underline" }}>{row.phone}</a></>}
                      {row.note && <p style={{ marginTop: 6, maxWidth: 360 }}>{row.note}</p>}
                    </td>
                    <td>{SERVICE[row.service]}</td>
                    <td>{row.event_date ? row.event_date.split("-").reverse().join("/") : "Sem data"}</td>
                    <td><span className={`status-badge ${STATUS[row.status].badge}`}>{STATUS[row.status].label}</span></td>
                    <td>
                      <div className="row-actions">
                        {row.status !== "liberado" && <button type="button" className="admin-btn admin-btn-gold admin-btn-sm" disabled={busy} onClick={() => void decide(row, true)}>Liberar</button>}
                        {row.status !== "recusado" && <button type="button" className="admin-btn admin-btn-line admin-btn-sm" disabled={busy} onClick={() => void decide(row, false)}>{row.status === "liberado" ? "Bloquear" : "Recusar"}</button>}
                      </div>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </div>
    </>
  );
}
