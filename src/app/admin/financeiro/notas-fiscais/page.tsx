"use client";

import { useCallback, useEffect, useMemo, useRef, useState, type FormEvent } from "react";
import { createClient } from "@/lib/supabase/client";
import type { ClientRow, EventRow, InvoiceRow, ReceivableRow } from "@/lib/types";
import { formatCurrency, formatDate } from "@/lib/utils";
import {
  SITUACAO_LABEL,
  dividirParcelas,
  hojeManaus,
  lerValor,
  lerXmlNota,
  resumoNota,
  valorParaCampo,
  venceu,
  type SituacaoNota,
} from "@/lib/financeiro";
import CompanyPicker, { useCompany } from "@/components/admin/CompanyPicker";
import Modal from "@/components/admin/Modal";
import { ToastProvider, useToast } from "@/components/admin/Toast";

type Nota = InvoiceRow & { accounts_receivable: ReceivableRow[] };

const BUCKET = "notas-fiscais";
const FORMAS = ["Pix", "Transferência", "Boleto", "Cartão", "Dinheiro"];
const FILTROS: SituacaoNota[] = ["atrasado", "aberta", "parcial", "pago", "cancelado"];

const novoForm = () => ({
  number: "",
  series: "",
  issue_date: hojeManaus(),
  customer_name: "",
  event_id: "",
  amount: "",
  withheld: "",
  parcelas: "1",
  due_date: "",
  method: "Pix",
  notes: "",
  pdf: null as File | null,
  xml: null as File | null,
});

const soma = (itens: { amount: number }[]) => itens.reduce((s, i) => s + i.amount, 0);

function NotasFiscaisContent() {
  const empresa = useCompany();
  const { companyId } = empresa;
  const [notas, setNotas] = useState<Nota[]>([]);
  const [clients, setClients] = useState<ClientRow[]>([]);
  const [events, setEvents] = useState<EventRow[]>([]);
  const [loading, setLoading] = useState(true);
  const [filtro, setFiltro] = useState<SituacaoNota | "todas">("todas");
  const [busca, setBusca] = useState("");
  const [form, setForm] = useState<ReturnType<typeof novoForm> | null>(null);
  const [erroForm, setErroForm] = useState("");
  const [abertaId, setAbertaId] = useState<string | null>(null);
  const [baixa, setBaixa] = useState<{ id: string; data: string; forma: string } | null>(null);
  const [ocupado, setOcupado] = useState(false);
  const [supabase] = useState(createClient);
  const pedido = useRef(0);
  const toast = useToast();
  const hoje = hojeManaus();
  const ehLp = companyId === "lp";

  const load = useCallback(async () => {
    if (!companyId) return;
    const atual = ++pedido.current;
    const { data, error } = await supabase
      .from("invoices")
      .select("*, accounts_receivable(*)")
      .eq("company_id", companyId)
      .order("issue_date", { ascending: false })
      .order("created_at", { ascending: false })
      .order("due_date", { referencedTable: "accounts_receivable" });
    if (atual !== pedido.current) return; // trocou de empresa enquanto carregava
    if (error) toast.error(error.message);
    setNotas((data as unknown as Nota[] | null) ?? []);
    setLoading(false);
  }, [companyId, supabase, toast]);

  useEffect(() => {
    setNotas([]);
    setLoading(true);
    setAbertaId(null);
    load();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [companyId]);

  // Clientes e eventos cadastrados no painel são da LP.
  useEffect(() => {
    if (!ehLp) return;
    supabase.from("clients").select("*").order("name").then(({ data }) => setClients((data as ClientRow[]) ?? []));
    supabase.from("events").select("*").order("title").then(({ data }) => setEvents((data as EventRow[]) ?? []));
  }, [ehLp, supabase]);

  const lista = useMemo(
    () => notas.map((nota) => ({ nota, ...resumoNota(nota, nota.accounts_receivable, hoje) })),
    [notas, hoje]
  );
  const eventTitle = (id: string | null) => events.find((e) => e.id === id)?.title ?? "";
  const termo = busca.trim().toLowerCase();
  const visiveis = lista.filter(
    ({ nota, situacao }) =>
      (filtro === "todas" || situacao === filtro) &&
      `${nota.number} ${nota.customer_name} ${eventTitle(nota.event_id)}`.toLowerCase().includes(termo)
  );

  const mes = hoje.slice(0, 7);
  const pendentes = lista.flatMap((l) => l.pendentes);
  const vencidas = pendentes.filter((p) => venceu(p, hoje));
  const recebidasMes = notas
    .flatMap((n) => n.accounts_receivable)
    .filter((p) => p.status === "recebido" && p.received_date?.startsWith(mes));
  const emitidasMes = notas.filter((n) => n.status === "emitida" && n.issue_date.startsWith(mes));

  const aberta = lista.find((l) => l.nota.id === abertaId) ?? null;

  // ---------------------------------------------------------------- cadastro

  const total = form ? lerValor(form.amount) : null;
  const retido = form?.withheld ? lerValor(form.withheld) : 0;
  const parcelas =
    form && total && retido !== null && total > retido
      ? dividirParcelas(total - retido, Math.max(1, Number(form.parcelas)), form.due_date)
      : [];

  async function escolherXml(file: File | null) {
    if (!form || !file) return;
    // Notas antigas podem vir em ISO-8859-1, declarado no próprio XML.
    const bytes = await file.arrayBuffer();
    const inicio = new TextDecoder("latin1").decode(bytes.slice(0, 200));
    const charset = /encoding=["']([^"']+)/i.exec(inicio)?.[1] ?? "utf-8";
    let texto: string;
    try {
      texto = new TextDecoder(charset).decode(bytes);
    } catch {
      texto = new TextDecoder().decode(bytes);
    }
    const lido = lerXmlNota(texto);
    if (!lido) {
      setErroForm("Não reconheci este XML. Preencha os campos à mão; o arquivo será guardado junto com a nota.");
      setForm((f) => f && { ...f, xml: file });
      return;
    }
    setErroForm("");
    setForm((f) => f && {
      ...f,
      xml: file,
      number: lido.number,
      series: lido.series,
      issue_date: lido.issue_date || f.issue_date,
      customer_name: lido.customer_name || f.customer_name,
      amount: valorParaCampo(lido.amount),
      withheld: lido.withheld_amount ? valorParaCampo(lido.withheld_amount) : "",
    });
  }

  async function enviarArquivo(notaId: string, tipo: "pdf" | "xml", file: File) {
    const path = `${companyId}/${notaId}/nota.${tipo}`;
    const envio = await supabase.storage
      .from(BUCKET)
      .upload(path, file, { upsert: true, contentType: tipo === "pdf" ? "application/pdf" : "application/xml" });
    if (envio.error) return envio.error.message;
    const { error } = await supabase
      .from("invoices")
      .update(tipo === "pdf" ? { pdf_path: path } : { xml_path: path })
      .eq("id", notaId);
    return error?.message ?? null;
  }

  async function salvar(e: FormEvent) {
    e.preventDefault();
    if (!form || !companyId || ocupado) return;
    if (!total) return setErroForm("Informe um valor válido, como 2.800,00.");
    if (!parcelas.length) return setErroForm("O imposto retido precisa ser um valor menor que o da nota.");

    setOcupado(true);
    const paga = form.parcelas === "0";
    const nome = form.customer_name.trim();
    const { data: id, error } = await supabase.rpc("create_invoice", {
      p_invoice: {
        company_id: companyId,
        number: form.number,
        series: form.series,
        issue_date: form.issue_date,
        customer_name: nome,
        client_id: ehLp ? (clients.find((c) => c.name.toLowerCase() === nome.toLowerCase())?.id ?? null) : null,
        event_id: (ehLp && form.event_id) || null,
        amount: total,
        withheld_amount: retido ?? 0,
        notes: form.notes.trim() || null,
      },
      p_installments: parcelas.map((p) => ({
        ...p,
        received_date: paga ? form.due_date : null,
        payment_method: paga ? form.method : null,
      })),
    });
    if (error || !id) {
      setOcupado(false);
      setErroForm(
        error?.code === "23505"
          ? `A nota ${form.number} já está registrada em ${empresa.name}.`
          : (error?.message ?? "Não foi possível salvar.")
      );
      return;
    }

    const falhas: string[] = [];
    for (const tipo of ["pdf", "xml"] as const) {
      const file = form[tipo];
      const falha = file && (await enviarArquivo(id, tipo, file));
      if (falha) falhas.push(`${tipo.toUpperCase()}: ${falha}`);
    }
    setOcupado(false);
    setForm(null);
    if (falhas.length) toast.error(`Nota salva, mas o arquivo não foi enviado (${falhas.join("; ")}). Anexe pela nota.`);
    else toast.success("Nota registrada.");
    load();
  }

  // ------------------------------------------------------------------ ações

  async function executar(acao: PromiseLike<{ error: { message: string } | null }>, sucesso: string) {
    setOcupado(true);
    const { error } = await acao;
    setOcupado(false);
    if (error) {
      toast.error(error.message);
      return false;
    }
    toast.success(sucesso);
    await load();
    return true;
  }

  async function confirmarBaixa(e: FormEvent) {
    e.preventDefault();
    if (!baixa) return;
    const ok = await executar(
      supabase
        .from("accounts_receivable")
        .update({
          status: "recebido",
          received_date: baixa.data,
          payment_method: baixa.forma,
          updated_at: new Date().toISOString(),
        })
        .eq("id", baixa.id),
      "Pagamento registrado."
    );
    if (ok) setBaixa(null);
  }

  function desfazer(id: string) {
    executar(
      supabase
        .from("accounts_receivable")
        .update({ status: "pendente", received_date: null, updated_at: new Date().toISOString() })
        .eq("id", id),
      "Pagamento desfeito."
    );
  }

  function cancelar(nota: Nota) {
    if (!confirm(`Marcar a nota ${nota.number} como cancelada? As parcelas em aberto deixam de ser cobradas.`)) return;
    executar(supabase.rpc("cancel_invoice", { p_id: nota.id }), "Nota cancelada.");
  }

  async function apagar(nota: Nota) {
    if (!confirm(`Apagar a nota ${nota.number} e todas as suas parcelas, inclusive as recebidas? Não dá para desfazer.`))
      return;
    const arquivos = [nota.pdf_path, nota.xml_path].filter((p): p is string => Boolean(p));
    const ok = await executar(supabase.from("invoices").delete().eq("id", nota.id), "Nota apagada.");
    if (!ok) return;
    setAbertaId(null);
    if (arquivos.length) {
      const { error } = await supabase.storage.from(BUCKET).remove(arquivos);
      if (error) toast.error(`A nota foi apagada, mas o arquivo não: ${error.message}`);
    }
  }

  async function baixarArquivo(path: string, nome: string) {
    const { data, error } = await supabase.storage.from(BUCKET).createSignedUrl(path, 60, { download: nome });
    if (error) toast.error(error.message);
    else window.location.assign(data.signedUrl);
  }

  function abrir(nota: Nota, proxima?: ReceivableRow) {
    setAbertaId(nota.id);
    setBaixa(proxima ? { id: proxima.id, data: hoje, forma: "Pix" } : null);
  }

  return (
    <>
      <div className="admin-topbar">
        <div>
          <h1>Notas Fiscais</h1>
          <p>Notas emitidas e o que já foi pago de cada uma</p>
        </div>
        <button
          className="admin-btn admin-btn-gold"
          disabled={!companyId}
          onClick={() => {
            setErroForm("");
            setForm(novoForm());
          }}
        >
          + Registrar nota
        </button>
      </div>

      <CompanyPicker state={empresa} />

      <div className="admin-stats-grid">
        <div className="admin-stat-card">
          <div className="label">Falta receber</div>
          <div className="value nota-valor">{formatCurrency(soma(pendentes))}</div>
        </div>
        <div className="admin-stat-card">
          <div className="label">Vencido</div>
          <div className="value nota-valor" style={{ color: vencidas.length ? "#b3311c" : undefined }}>
            {formatCurrency(soma(vencidas))}
          </div>
        </div>
        <div className="admin-stat-card">
          <div className="label">Recebido no mês</div>
          <div className="value nota-valor">{formatCurrency(soma(recebidasMes))}</div>
        </div>
        <div className="admin-stat-card">
          <div className="label">Emitido no mês</div>
          <div className="value nota-valor">{formatCurrency(soma(emitidasMes))}</div>
        </div>
      </div>

      <div className="admin-card">
        <div className="admin-filters-bar" style={{ paddingBottom: 12 }}>
          <input
            className="field-input"
            aria-label="Buscar nota"
            placeholder="Buscar número, cliente ou evento"
            value={busca}
            onChange={(e) => setBusca(e.target.value)}
          />
          <select
            className="field-select"
            aria-label="Situação"
            value={filtro}
            onChange={(e) => setFiltro(e.target.value as SituacaoNota | "todas")}
          >
            <option value="todas">Todas ({lista.length})</option>
            {FILTROS.map((f) => (
              <option key={f} value={f}>
                {SITUACAO_LABEL[f]} ({lista.filter((l) => l.situacao === f).length})
              </option>
            ))}
          </select>
        </div>
        <div className="admin-table-wrap">
          <table className="admin-table">
            <thead>
              <tr>
                <th>Nota</th>
                <th>Cliente</th>
                <th>Emissão</th>
                <th>Valor</th>
                <th>Recebido</th>
                <th>Situação</th>
                <th></th>
              </tr>
            </thead>
            <tbody>
              {visiveis.map(({ nota, recebido, situacao, pendentes: abertas }) => (
                <tr key={nota.id}>
                  <td>{nota.number}</td>
                  <td>
                    {nota.customer_name}
                    {nota.event_id && <div className="nota-sub">{eventTitle(nota.event_id)}</div>}
                  </td>
                  <td>{formatDate(nota.issue_date)}</td>
                  <td style={{ whiteSpace: "nowrap" }}>{formatCurrency(nota.amount)}</td>
                  <td style={{ whiteSpace: "nowrap" }}>
                    {formatCurrency(recebido)}
                    {abertas[0]?.due_date && (
                      <div className="nota-sub">
                        {venceu(abertas[0], hoje) ? "venceu" : "vence"} {formatDate(abertas[0].due_date)}
                      </div>
                    )}
                  </td>
                  <td>
                    <span className={`status-badge status-${situacao}`}>{SITUACAO_LABEL[situacao]}</span>
                  </td>
                  <td>
                    <button className="admin-btn admin-btn-line admin-btn-sm" onClick={() => abrir(nota, abertas[0])}>
                      {abertas.length ? "Dar baixa" : "Ver nota"}
                    </button>
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
          {!loading && visiveis.length === 0 && (
            <div className="empty-state">
              {notas.length ? "Nenhuma nota encontrada." : `Nenhuma nota registrada em ${empresa.name}.`}
            </div>
          )}
        </div>
      </div>

      {/* Detalhe e baixa */}
      <Modal open={!!aberta} onClose={() => setAbertaId(null)} title={aberta ? `Nota ${aberta.nota.number}` : ""}>
        {aberta && (
          <>
            <p style={{ marginTop: -12, marginBottom: 16 }}>
              {aberta.nota.customer_name}{" "}
              <span className={`status-badge status-${aberta.situacao}`}>{SITUACAO_LABEL[aberta.situacao]}</span>
            </p>
            <div className="nota-totais">
              <div>
                <span>Valor da nota</span>
                {formatCurrency(aberta.nota.amount)}
              </div>
              {aberta.nota.withheld_amount > 0 && (
                <div>
                  <span>Imposto retido</span>
                  {formatCurrency(aberta.nota.withheld_amount)}
                </div>
              )}
              <div>
                <span>Recebido</span>
                {formatCurrency(aberta.recebido)}
              </div>
              <div>
                <span>Falta receber</span>
                {formatCurrency(soma(aberta.pendentes))}
              </div>
            </div>

            {aberta.nota.accounts_receivable.map((p) => (
              <div key={p.id} className="nota-parcela">
                <div className="nota-parcela-linha">
                  <div>
                    {formatCurrency(p.amount)}
                    <div className="nota-sub">
                      {p.status === "recebido"
                        ? `Paga em ${formatDate(p.received_date)}${p.payment_method ? ` por ${p.payment_method}` : ""}`
                        : p.status === "cancelado"
                          ? "Cobrança cancelada"
                          : p.due_date
                            ? `${venceu(p, hoje) ? "Venceu" : "Vence"} em ${formatDate(p.due_date)}`
                            : "Em aberto, sem vencimento"}
                    </div>
                  </div>
                  {p.status === "pendente" && baixa?.id !== p.id && (
                    <button
                      className="admin-btn admin-btn-line admin-btn-sm"
                      onClick={() => setBaixa({ id: p.id, data: hoje, forma: "Pix" })}
                    >
                      Marcar como paga
                    </button>
                  )}
                  {p.status === "recebido" && aberta.nota.status === "emitida" && (
                    <button
                      className="admin-btn admin-btn-line admin-btn-sm"
                      disabled={ocupado}
                      onClick={() => desfazer(p.id)}
                    >
                      Desfazer
                    </button>
                  )}
                </div>
                {p.status === "pendente" && baixa?.id === p.id && (
                  <form className="nota-baixa" onSubmit={confirmarBaixa}>
                    <label>
                      <span className="field-label">Data do pagamento</span>
                      <input
                        className="field-input"
                        type="date"
                        required
                        value={baixa.data}
                        onChange={(e) => setBaixa({ ...baixa, data: e.target.value })}
                      />
                    </label>
                    <label>
                      <span className="field-label">Forma</span>
                      <select
                        className="field-select"
                        value={baixa.forma}
                        onChange={(e) => setBaixa({ ...baixa, forma: e.target.value })}
                      >
                        {FORMAS.map((f) => (
                          <option key={f}>{f}</option>
                        ))}
                      </select>
                    </label>
                    <button className="admin-btn admin-btn-gold" disabled={ocupado}>
                      Confirmar
                    </button>
                  </form>
                )}
              </div>
            ))}

            {aberta.nota.notes && <p style={{ marginTop: 16, whiteSpace: "pre-line" }}>{aberta.nota.notes}</p>}

            <div className="nota-arquivos">
              {(["pdf", "xml"] as const).map((tipo) => {
                const path = tipo === "pdf" ? aberta.nota.pdf_path : aberta.nota.xml_path;
                return path ? (
                  <button
                    key={tipo}
                    className="admin-btn admin-btn-line admin-btn-sm"
                    onClick={() => baixarArquivo(path, `nota-${aberta.nota.number}.${tipo}`)}
                  >
                    Baixar {tipo.toUpperCase()}
                  </button>
                ) : (
                  <label key={tipo} className="admin-btn admin-btn-line admin-btn-sm">
                    Anexar {tipo.toUpperCase()}
                    <input
                      type="file"
                      hidden
                      accept={tipo === "pdf" ? ".pdf" : ".xml"}
                      disabled={ocupado}
                      onChange={(e) => {
                        const file = e.target.files?.[0];
                        if (file)
                          executar(
                            enviarArquivo(aberta.nota.id, tipo, file).then((m) => ({ error: m ? { message: m } : null })),
                            "Arquivo anexado."
                          );
                      }}
                    />
                  </label>
                );
              })}
            </div>

            <div className="modal-actions" style={{ flexWrap: "wrap" }}>
              <button className="admin-btn admin-btn-danger" disabled={ocupado} onClick={() => apagar(aberta.nota)}>
                Apagar
              </button>
              {aberta.nota.status === "emitida" && (
                <button className="admin-btn admin-btn-line" disabled={ocupado} onClick={() => cancelar(aberta.nota)}>
                  Cancelar nota
                </button>
              )}
              <button className="admin-btn admin-btn-line" onClick={() => setAbertaId(null)}>
                Fechar
              </button>
            </div>
          </>
        )}
      </Modal>

      {/* Cadastro */}
      <Modal open={!!form} onClose={() => setForm(null)} title={`Registrar nota - ${empresa.name}`}>
        {form && (
          <form onSubmit={salvar}>
            <div className="field-row">
              <label className="field-group">
                <span className="field-label">XML (preenche os campos)</span>
                <input
                  className="field-input"
                  type="file"
                  accept=".xml"
                  onChange={(e) => escolherXml(e.target.files?.[0] ?? null)}
                />
              </label>
              <label className="field-group">
                <span className="field-label">PDF da nota (opcional)</span>
                <input
                  className="field-input"
                  type="file"
                  accept=".pdf"
                  onChange={(e) => setForm({ ...form, pdf: e.target.files?.[0] ?? null })}
                />
              </label>
            </div>
            <div className="field-row">
              <label className="field-group">
                <span className="field-label">Número da nota</span>
                <input
                  className="field-input"
                  required
                  value={form.number}
                  onChange={(e) => setForm({ ...form, number: e.target.value })}
                />
              </label>
              <label className="field-group">
                <span className="field-label">Série (se houver)</span>
                <input
                  className="field-input"
                  value={form.series}
                  onChange={(e) => setForm({ ...form, series: e.target.value })}
                />
              </label>
            </div>
            <div className="field-row">
              <label className="field-group">
                <span className="field-label">Cliente</span>
                <input
                  className="field-input"
                  required
                  list={ehLp ? "clientes-lp" : undefined}
                  value={form.customer_name}
                  onChange={(e) => setForm({ ...form, customer_name: e.target.value })}
                />
                {ehLp && (
                  <datalist id="clientes-lp">
                    {clients.map((c) => (
                      <option key={c.id} value={c.name} />
                    ))}
                  </datalist>
                )}
              </label>
              <label className="field-group">
                <span className="field-label">Emissão</span>
                <input
                  className="field-input"
                  type="date"
                  required
                  value={form.issue_date}
                  onChange={(e) => setForm({ ...form, issue_date: e.target.value })}
                />
              </label>
            </div>
            {ehLp && (
              <label className="field-group" style={{ display: "block" }}>
                <span className="field-label">Evento (opcional)</span>
                <select
                  className="field-select"
                  value={form.event_id}
                  onChange={(e) => setForm({ ...form, event_id: e.target.value })}
                >
                  <option value="">—</option>
                  {events.map((ev) => (
                    <option key={ev.id} value={ev.id}>
                      {ev.title}
                    </option>
                  ))}
                </select>
              </label>
            )}
            <div className="field-row">
              <label className="field-group">
                <span className="field-label">Valor da nota (R$)</span>
                <input
                  className="field-input"
                  required
                  inputMode="decimal"
                  placeholder="0,00"
                  value={form.amount}
                  onChange={(e) => setForm({ ...form, amount: e.target.value })}
                />
              </label>
              <label className="field-group">
                <span className="field-label">Imposto retido (se houver)</span>
                <input
                  className="field-input"
                  inputMode="decimal"
                  placeholder="0,00"
                  value={form.withheld}
                  onChange={(e) => setForm({ ...form, withheld: e.target.value })}
                />
              </label>
            </div>
            <div className="field-row">
              <label className="field-group">
                <span className="field-label">Pagamento</span>
                <select
                  className="field-select"
                  value={form.parcelas}
                  onChange={(e) => setForm({ ...form, parcelas: e.target.value })}
                >
                  <option value="0">Já foi paga</option>
                  <option value="1">À vista, a receber</option>
                  {Array.from({ length: 23 }, (_, i) => i + 2).map((n) => (
                    <option key={n} value={n}>
                      {n} parcelas
                    </option>
                  ))}
                </select>
              </label>
              <label className="field-group">
                <span className="field-label">
                  {form.parcelas === "0" ? "Data do pagamento" : form.parcelas === "1" ? "Vencimento (opcional)" : "Primeiro vencimento"}
                </span>
                <input
                  className="field-input"
                  type="date"
                  required={form.parcelas !== "1"}
                  value={form.due_date}
                  onChange={(e) => setForm({ ...form, due_date: e.target.value })}
                />
              </label>
            </div>
            {form.parcelas === "0" && (
              <label className="field-group" style={{ display: "block" }}>
                <span className="field-label">Forma de pagamento</span>
                <select
                  className="field-select"
                  value={form.method}
                  onChange={(e) => setForm({ ...form, method: e.target.value })}
                >
                  {FORMAS.map((f) => (
                    <option key={f}>{f}</option>
                  ))}
                </select>
              </label>
            )}
            <label className="field-group" style={{ display: "block" }}>
              <span className="field-label">Observações</span>
              <textarea
                className="field-textarea"
                value={form.notes}
                onChange={(e) => setForm({ ...form, notes: e.target.value })}
              />
            </label>

            {parcelas.length > 0 && form.parcelas !== "0" && (
              <p className="nota-sub">
                Contas a Receber: {parcelas.map((p) => `${formatCurrency(p.amount)} ${p.due_date ? `em ${formatDate(p.due_date)}` : "sem vencimento"}`).join("; ")}
              </p>
            )}
            {erroForm && (
              <div className="login-error" role="alert">
                {erroForm}
              </div>
            )}

            <div className="modal-actions">
              <button type="button" className="admin-btn admin-btn-line" onClick={() => setForm(null)}>
                Cancelar
              </button>
              <button type="submit" className="admin-btn admin-btn-gold" disabled={ocupado}>
                {ocupado ? "Salvando..." : "Salvar nota"}
              </button>
            </div>
          </form>
        )}
      </Modal>
    </>
  );
}

export default function NotasFiscaisPage() {
  return (
    <ToastProvider>
      <NotasFiscaisContent />
    </ToastProvider>
  );
}
