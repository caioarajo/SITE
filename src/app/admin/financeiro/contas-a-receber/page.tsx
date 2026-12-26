"use client";

import { useEffect, useMemo, useRef, useState, type FormEvent } from "react";
import { motion } from "framer-motion";
import { createClient } from "@/lib/supabase/client";
import type { ReceivableRow, ReceivableStatus, ClientRow, EventRow } from "@/lib/types";
import { formatDate, formatCurrency } from "@/lib/utils";
import { hojeManaus, venceu } from "@/lib/financeiro";
import CompanyPicker, { useCompany } from "@/components/admin/CompanyPicker";
import Modal from "@/components/admin/Modal";
import { ToastProvider, useToast } from "@/components/admin/Toast";

const emptyForm: Partial<ReceivableRow> = {
  description: "",
  client_id: null,
  event_id: null,
  amount: 0,
  due_date: hojeManaus(),
  received_date: null,
  status: "pendente",
  payment_method: "",
  notes: "",
};

function isOverdue(item: ReceivableRow) {
  return item.status === "pendente" && venceu(item, hojeManaus());
}

function displayStatus(item: ReceivableRow): { key: string; label: string } {
  if (isOverdue(item)) return { key: "atrasado", label: "Atrasado" };
  if (item.status === "recebido") return { key: "recebido", label: "Recebido" };
  if (item.status === "cancelado") return { key: "cancelado", label: "Cancelado" };
  return { key: "pendente", label: "Pendente" };
}

function ContasAReceberPageContent() {
  const [items, setItems] = useState<ReceivableRow[]>([]);
  const [clients, setClients] = useState<ClientRow[]>([]);
  const [events, setEvents] = useState<EventRow[]>([]);
  const [loading, setLoading] = useState(true);
  const [filter, setFilter] = useState<string>("todos");
  const [form, setForm] = useState<Partial<ReceivableRow> | null>(null);
  const [saving, setSaving] = useState(false);
  const supabase = createClient();
  const empresa = useCompany();
  const { companyId } = empresa;
  // Clientes, fornecedores, colaboradores e eventos cadastrados são da LP.
  const ehLp = companyId === "lp";
  const pedido = useRef(0);
  const toast = useToast();

  async function load() {
    if (!companyId) return;
    const atual = ++pedido.current;
    setLoading(true);
    const [receivableRes, clientsRes, eventsRes] = await Promise.all([
      supabase.from("accounts_receivable").select("*").eq("company_id", companyId).order("due_date", { ascending: true }).order("description"),
      supabase.from("clients").select("*").order("name", { ascending: true }),
      supabase.from("events").select("*").order("title", { ascending: true }),
    ]);
    if (atual !== pedido.current) return; // trocou de empresa enquanto carregava
    if (receivableRes.error) toast.error(receivableRes.error.message);
    setItems((receivableRes.data as ReceivableRow[]) ?? []);
    setClients((clientsRes.data as ClientRow[]) ?? []);
    setEvents((eventsRes.data as EventRow[]) ?? []);
    setLoading(false);
  }

  useEffect(() => {
    setItems([]);
    load();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [companyId]);

  const filtered = useMemo(() => {
    if (filter === "todos") return items;
    return items.filter((item) => displayStatus(item).key === filter);
  }, [items, filter]);

  function clientName(id: string | null) {
    return clients.find((c) => c.id === id)?.name ?? "—";
  }
  function eventTitle(id: string | null) {
    return events.find((e) => e.id === id)?.title ?? "—";
  }

  async function save(e: FormEvent) {
    e.preventDefault();
    if (!form || !companyId) return;
    setSaving(true);
    const payload = { ...form };
    if (payload.status === "recebido" && !payload.received_date) payload.received_date = hojeManaus();
    payload.due_date = payload.due_date || null;
    const { id, ...rest } = payload;

    const { error } = id
      ? await supabase.from("accounts_receivable").update(rest).eq("id", id)
      : await supabase
          .from("accounts_receivable")
          .insert({ ...rest, company_id: companyId, description: rest.description!, amount: rest.amount! });

    setSaving(false);
    if (error) {
      toast.error(error.message);
      return;
    }
    toast.success(id ? "Conta atualizada." : "Conta criada.");
    setForm(null);
    load();
  }

  async function markReceived(item: ReceivableRow) {
    const { error } = await supabase
      .from("accounts_receivable")
      .update({ status: "recebido", received_date: hojeManaus() })
      .eq("id", item.id);
    if (error) {
      toast.error(error.message);
      return;
    }
    toast.success("Conta marcada como recebida.");
    load();
  }

  async function remove(id: string) {
    if (!confirm("Apagar esta conta a receber?")) return;
    const { error } = await supabase.from("accounts_receivable").delete().eq("id", id);
    if (error) {
      toast.error(error.message);
      return;
    }
    setItems((prev) => prev.filter((i) => i.id !== id));
    toast.success("Conta removida.");
  }

  return (
    <>
      <div className="admin-topbar">
        <div>
          <h1>Contas a Receber</h1>
          <p>Recebimentos de clientes, inclusive das notas fiscais</p>
        </div>
        <button className="admin-btn admin-btn-gold" disabled={!companyId} onClick={() => setForm(emptyForm)}>
          + Nova conta
        </button>
      </div>

      <CompanyPicker state={empresa} />

      <div className="admin-card">
        <div className="admin-filters-bar">
          <select className="field-select" value={filter} onChange={(e) => setFilter(e.target.value)}>
            <option value="todos">Todos os status</option>
            <option value="pendente">Pendente</option>
            <option value="atrasado">Atrasado</option>
            <option value="recebido">Recebido</option>
            <option value="cancelado">Cancelado</option>
          </select>
        </div>
        <div className="admin-table-wrap">
          <table className="admin-table">
            <thead>
              <tr>
                <th>Descrição</th>
                <th>Cliente</th>
                {ehLp && <th>Evento</th>}
                <th>Vencimento</th>
                <th>Valor</th>
                <th>Status</th>
                <th></th>
              </tr>
            </thead>
            <tbody>
              {filtered.map((item, i) => {
                const status = displayStatus(item);
                return (
                  <motion.tr
                    key={item.id}
                    initial={{ opacity: 0, y: 8 }}
                    animate={{ opacity: 1, y: 0 }}
                    transition={{ duration: 0.25, delay: i * 0.03, ease: [0.16, 0.84, 0.36, 1] }}
                  >
                    <td>{item.description}</td>
                    <td>{item.client_id ? clientName(item.client_id) : item.counterparty || "—"}</td>
                    {ehLp && <td>{eventTitle(item.event_id)}</td>}
                    <td>{formatDate(item.due_date)}</td>
                    <td>{formatCurrency(item.amount)}</td>
                    <td>
                      <span className={`status-badge status-${status.key}`}>{status.label}</span>
                    </td>
                    <td className="row-actions">
                      {item.status === "pendente" && (
                        <button className="admin-btn admin-btn-line admin-btn-sm" onClick={() => markReceived(item)}>
                          Marcar recebido
                        </button>
                      )}
                      <button className="admin-btn admin-btn-line admin-btn-sm" onClick={() => setForm(item)}>
                        Editar
                      </button>
                      {/* Parcela de nota só sai apagando ou cancelando a nota, para os totais baterem. */}
                      {!item.invoice_id && (
                        <button className="admin-btn admin-btn-danger admin-btn-sm" onClick={() => remove(item.id)}>
                          Apagar
                        </button>
                      )}
                    </td>
                  </motion.tr>
                );
              })}
            </tbody>
          </table>
          {!loading && filtered.length === 0 && <div className="empty-state">Nenhuma conta encontrada.</div>}
        </div>
      </div>

      <Modal open={!!form} onClose={() => setForm(null)} title={form?.id ? "Editar conta" : "Nova conta a receber"}>
        {form && (
          <form onSubmit={save}>
            <div className="field-group">
              <label className="field-label">Descrição</label>
              <input
                className="field-input"
                required
                value={form.description ?? ""}
                onChange={(e) => setForm({ ...form, description: e.target.value })}
              />
            </div>
            <div className="field-row">
              <div className="field-group">
                <label className="field-label">Valor (R$)</label>
                <input
                  className="field-input"
                  type="number"
                  min={0}
                  step="0.01"
                  required
                  disabled={!!form.invoice_id}
                  title={form.invoice_id ? "Valor definido pela nota fiscal" : undefined}
                  value={form.amount ?? 0}
                  onChange={(e) => setForm({ ...form, amount: Number(e.target.value) })}
                />
              </div>
              <div className="field-group">
                <label className="field-label">Vencimento</label>
                <input
                  className="field-input"
                  type="date"
                  required={!form.invoice_id}
                  value={form.due_date ?? ""}
                  onChange={(e) => setForm({ ...form, due_date: e.target.value })}
                />
              </div>
            </div>
            {ehLp && (
              <div className="field-row">
                <div className="field-group">
                  <label className="field-label">Cliente</label>
                  <select
                    className="field-select"
                    value={form.client_id ?? ""}
                    onChange={(e) => setForm({ ...form, client_id: e.target.value || null })}
                  >
                    <option value="">—</option>
                    {clients.map((c) => (
                      <option key={c.id} value={c.id}>
                        {c.name}
                      </option>
                    ))}
                  </select>
                </div>
                <div className="field-group">
                  <label className="field-label">Evento</label>
                  <select
                    className="field-select"
                    value={form.event_id ?? ""}
                    onChange={(e) => setForm({ ...form, event_id: e.target.value || null })}
                  >
                    <option value="">—</option>
                    {events.map((ev) => (
                      <option key={ev.id} value={ev.id}>
                        {ev.title}
                      </option>
                    ))}
                  </select>
                </div>
              </div>
            )}
            {!ehLp && (
              <div className="field-group">
                <label className="field-label">Cliente</label>
                <input
                  className="field-input"
                  value={form.counterparty ?? ""}
                  onChange={(e) => setForm({ ...form, counterparty: e.target.value })}
                />
              </div>
            )}
            <div className="field-row">
              <div className="field-group">
                <label className="field-label">Status</label>
                <select
                  className="field-select"
                  value={form.status ?? "pendente"}
                  onChange={(e) => setForm({ ...form, status: e.target.value as ReceivableStatus })}
                >
                  <option value="pendente">Pendente</option>
                  <option value="recebido">Recebido</option>
                  <option value="cancelado">Cancelado</option>
                </select>
              </div>
              <div className="field-group">
                <label className="field-label">Forma de pagamento</label>
                <input
                  className="field-input"
                  value={form.payment_method ?? ""}
                  onChange={(e) => setForm({ ...form, payment_method: e.target.value })}
                />
              </div>
            </div>
            <div className="field-group">
              <label className="field-label">Notas</label>
              <textarea
                className="field-textarea"
                value={form.notes ?? ""}
                onChange={(e) => setForm({ ...form, notes: e.target.value })}
              />
            </div>

            <div className="modal-actions">
              <button type="button" className="admin-btn admin-btn-line" onClick={() => setForm(null)}>
                Cancelar
              </button>
              <button type="submit" className="admin-btn admin-btn-gold" disabled={saving}>
                {saving ? "Salvando..." : "Salvar"}
              </button>
            </div>
          </form>
        )}
      </Modal>
    </>
  );
}

export default function ContasAReceberPage() {
  return (
    <ToastProvider>
      <ContasAReceberPageContent />
    </ToastProvider>
  );
}
