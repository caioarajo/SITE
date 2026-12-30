"use client";

import { useRouter } from "next/navigation";
import { useState, type FormEvent } from "react";
import type { AccessStatus, Service } from "@/lib/acesso";

const UI = {
  casar: { name: "LP Casar", who: "Nome do casal", placeholder: "Ana e Pedro", field: "lc-field", btn: "lc-btn lc-btn-wide", line: "lc-btn lc-btn-ghost lc-btn-wide", error: "lc-error", title: "" },
  memorias: { name: "LP Memórias", who: "Nome de quem contrata", placeholder: "Ana e Pedro", field: "tl-field", btn: "tl-btn tl-btn-primary tl-btn-wide tl-auth-submit", line: "tl-btn tl-btn-wide tl-auth-submit", error: "tl-error tl-auth-error", title: "tl-serif" },
};

type Props = { service: Service; status: AccessStatus | null; email: string; whatsapp: string };

/** Conta criada, serviço ainda não liberado: pede os dados ou mostra em que pé está o pedido. */
export default function AccessGate({ service, status, email, whatsapp }: Props) {
  const router = useRouter();
  const ui = UI[service];
  const [form, setForm] = useState({ name: "", phone: "", eventDate: "", note: "" });
  const [error, setError] = useState("");
  const [busy, setBusy] = useState(false);

  const submit = async (e: FormEvent) => {
    e.preventDefault();
    setBusy(true);
    setError("");
    const res = await fetch("/api/acesso", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ service, ...form }),
    }).catch(() => null);
    if (res?.ok) {
      router.refresh();
      return;
    }
    const data = (await res?.json().catch(() => null)) as { error?: string } | null;
    setError(data?.error ?? "Não foi possível enviar. Verifique a internet e tente de novo.");
    setBusy(false);
  };

  if (status) {
    const message = `Olá, Lia! Fiz o cadastro na ${ui.name} com o e-mail ${email} e gostaria de falar sobre a liberação.`;
    return (
      <div role="status">
        <h1 className={ui.title}>{status === "pendente" ? "Cadastro em análise" : "Acesso não liberado"}</h1>
        <p>
          {status === "pendente"
            ? `Recebemos o seu pedido. Quando a equipe da LP liberar, entre de novo com ${email} para usar a ${ui.name}.`
            : `Esta conta não está liberada para usar a ${ui.name}. Fale com a equipe da LP para saber mais.`}
        </p>
        <a className={ui.line} href={`https://wa.me/${whatsapp}?text=${encodeURIComponent(message)}`} target="_blank" rel="noopener noreferrer">
          Falar com a LP no WhatsApp
        </a>
      </div>
    );
  }

  return (
    <form onSubmit={(e) => void submit(e)}>
      <h1 className={ui.title}>Peça a liberação</h1>
      <p>Sua conta está criada. Preencha os dados abaixo, e a equipe da LP libera o seu acesso à {ui.name}.</p>
      <label className={ui.field}>
        <span>{ui.who}</span>
        <input required maxLength={120} autoComplete="name" placeholder={ui.placeholder} value={form.name} onChange={(e) => setForm({ ...form, name: e.target.value })} />
      </label>
      <label className={ui.field}>
        <span>WhatsApp com DDD</span>
        <input required type="tel" maxLength={40} autoComplete="tel" placeholder="(92) 99999-9999" value={form.phone} onChange={(e) => setForm({ ...form, phone: e.target.value })} />
      </label>
      <label className={ui.field}>
        <span>Data do evento (opcional)</span>
        <input type="date" value={form.eventDate} onChange={(e) => setForm({ ...form, eventDate: e.target.value })} />
      </label>
      <label className={ui.field}>
        <span>Mensagem (opcional)</span>
        <textarea rows={3} maxLength={1000} value={form.note} onChange={(e) => setForm({ ...form, note: e.target.value })} />
      </label>
      {error && <p className={ui.error} role="alert">{error}</p>}
      <button className={ui.btn} disabled={busy}>{busy ? "Enviando…" : "Pedir liberação"}</button>
    </form>
  );
}
