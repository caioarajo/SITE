// Consultas de leitura do assistente. Cada uma devolve um objeto pequeno e já
// resumido (datas no horário de Manaus, nomes em vez de só ids), que vira o
// tool_result da IA. São consultas fixas: a IA escolhe qual chamar e com que
// filtros, mas nunca escreve SQL.

import { type Db, AVISO_MIGRATION, ehUuid, faltaMigration, fimDoDia, hoje, horaLocal, inicioDoDia, somarDias, termoBusca } from "./comum";

type Linha = Record<string, unknown>;
const linhas = (data: unknown) => (data ?? []) as Linha[];
const nomeDe = (rel: unknown, campo = "name"): string | null => {
  const obj = Array.isArray(rel) ? rel[0] : rel;
  return obj && typeof obj === "object" ? ((obj as Linha)[campo] as string) ?? null : null;
};
const soma = (itens: Linha[], campo = "amount") => Math.round(itens.reduce((t, i) => t + Number(i[campo] ?? 0), 0) * 100) / 100;

function erro(e: { message: string; code?: string } | null): never | void {
  if (e) throw new Error(faltaMigration(e) ? AVISO_MIGRATION : e.message);
}

// ---------------------------------------------------------------------------

export async function buscarRegistros(db: Db, entrada: Linha) {
  const entidade = String(entrada.entidade ?? "");
  const termo = termoBusca(entrada.termo);
  const limite = Math.min(Math.max(Number(entrada.limite) || 15, 1), 50);
  const like = `%${termo}%`;

  switch (entidade) {
    case "clientes": {
      let q = db.from("clients").select("id, name, phone, email, client_type, is_active").order("name").limit(limite);
      if (termo) q = q.or(`name.ilike.${like},email.ilike.${like},phone.ilike.${like}`);
      const { data, error } = await q;
      erro(error);
      return { clientes: linhas(data) };
    }
    case "eventos": {
      // Procura pelo título e também pelo nome do cliente ("o casamento da Ana").
      let idsClientes: string[] = [];
      if (termo) {
        const { data } = await db.from("clients").select("id").ilike("name", like).limit(30);
        idsClientes = linhas(data).map((c) => String(c.id));
      }
      let q = db
        .from("events")
        .select("id, title, event_type, event_date, status, location, guest_count, budget_total, client_id, clients(name)")
        .order("event_date", { ascending: false, nullsFirst: false })
        .limit(limite);
      if (termo) q = idsClientes.length ? q.or(`title.ilike.${like},client_id.in.(${idsClientes.join(",")})`) : q.ilike("title", like);
      const { data, error } = await q;
      erro(error);
      return {
        eventos: linhas(data).map(({ clients, ...e }) => ({ ...e, cliente: nomeDe(clients) })),
      };
    }
    case "fornecedores": {
      let q = db.from("suppliers").select("id, name, category, contact_name, phone, email, is_active").order("name").limit(limite);
      if (termo) q = q.or(`name.ilike.${like},category.ilike.${like},contact_name.ilike.${like}`);
      const { data, error } = await q;
      erro(error);
      return { fornecedores: linhas(data) };
    }
    case "colaboradores": {
      let q = db.from("staff").select("id, name, role_title, phone, email, is_active").order("name").limit(limite);
      if (termo) q = q.or(`name.ilike.${like},role_title.ilike.${like}`);
      const { data, error } = await q;
      erro(error);
      return { colaboradores: linhas(data) };
    }
    case "oportunidades": {
      let q = db
        .from("opportunities")
        .select("id, name, phone, email, event_type, source, stage, estimated_value, expected_close_date, created_at, notes")
        .order("created_at", { ascending: false })
        .limit(limite);
      if (termo) q = q.or(`name.ilike.${like},email.ilike.${like},phone.ilike.${like}`);
      const { data, error } = await q;
      erro(error);
      return { oportunidades: linhas(data).map((o) => ({ ...o, notes: o.notes ? String(o.notes).slice(0, 300) : null })) };
    }
    case "listas_convidados": {
      let q = db.from("guest_lists").select("id, name, description, event_guest_lists(event_id)").order("name").limit(limite);
      if (termo) q = q.ilike("name", like);
      const { data, error } = await q;
      erro(error);
      return {
        listas: linhas(data).map(({ event_guest_lists, ...l }) => ({
          ...l,
          eventos: linhas(event_guest_lists).map((x) => x.event_id),
        })),
      };
    }
    default:
      throw new Error("entidade deve ser: clientes, eventos, fornecedores, colaboradores, oportunidades ou listas_convidados.");
  }
}

// ---------------------------------------------------------------------------

async function fornecedoresDoEvento(db: Db, eventIds: string[]) {
  if (!eventIds.length) return { porEvento: new Map<string, Linha[]>(), aviso: null as string | null };
  const { data, error } = await db
    .from("event_suppliers")
    .select("event_id, service, amount, status, suppliers(name, category)")
    .in("event_id", eventIds);
  if (error) {
    if (faltaMigration(error)) return { porEvento: new Map<string, Linha[]>(), aviso: AVISO_MIGRATION };
    throw new Error(error.message);
  }
  const porEvento = new Map<string, Linha[]>();
  for (const f of linhas(data)) {
    const lista = porEvento.get(String(f.event_id)) ?? [];
    lista.push({ fornecedor: nomeDe(f.suppliers), categoria: nomeDe(f.suppliers, "category"), servico: f.service, valor: f.amount, status: f.status });
    porEvento.set(String(f.event_id), lista);
  }
  return { porEvento, aviso: null };
}

export async function detalhesEvento(db: Db, entrada: Linha) {
  const id = entrada.evento_id;
  if (!ehUuid(id)) throw new Error("evento_id inválido. Busque o evento com buscar_registros.");
  const hojeStr = hoje();

  const [ev, agenda, receber, pagar, listas] = await Promise.all([
    db.from("events").select("*, clients(name, phone, email)").eq("id", id).maybeSingle(),
    db
      .from("agenda_items")
      .select("id, title, category, start_at, all_day, status, priority, meeting_minutes, suppliers(name)")
      .eq("event_id", id)
      .order("start_at"),
    db.from("accounts_receivable").select("id, description, amount, due_date, status, received_date").eq("event_id", id).order("due_date"),
    db.from("accounts_payable").select("id, description, amount, due_date, status, paid_date, suppliers(name)").eq("event_id", id).order("due_date"),
    db.from("event_guest_lists").select("guest_lists(id, name, guests(count))").eq("event_id", id),
  ]);
  erro(ev.error);
  if (!ev.data) throw new Error("Evento não encontrado.");
  const forn = await fornecedoresDoEvento(db, [id]);

  const { clients, ...evento } = ev.data as Linha;
  const rec = linhas(receber.data);
  const pag = linhas(pagar.data);
  const ag = linhas(agenda.data);

  return {
    evento: { ...evento, cliente: clients },
    agenda: ag.map(({ suppliers, meeting_minutes, ...a }) => ({
      ...a,
      start_at: horaLocal(a.start_at as string),
      fornecedor: nomeDe(suppliers),
      atrasado: a.status !== "concluido" && String(horaLocal(a.start_at as string)).slice(0, 10) < hojeStr,
      tem_ata: Boolean(meeting_minutes),
    })),
    fornecedores: forn.porEvento.get(id) ?? [],
    aviso_fornecedores: forn.aviso,
    contas_a_receber: rec,
    contas_a_pagar: pag.map(({ suppliers, ...p }) => ({ ...p, fornecedor: nomeDe(suppliers) })),
    listas_de_convidados: linhas(listas.data).map((l) => {
      const lista = (Array.isArray(l.guest_lists) ? l.guest_lists[0] : l.guest_lists) as Linha | null;
      return { id: lista?.id, nome: lista?.name, convidados: nomeDe(lista?.guests, "count") };
    }),
    totais: {
      receita_prevista: soma(rec.filter((r) => r.status !== "cancelado")),
      recebido: soma(rec.filter((r) => r.status === "recebido")),
      a_receber_vencido: soma(rec.filter((r) => r.status === "pendente" && String(r.due_date) < hojeStr)),
      despesa_prevista: soma(pag.filter((p) => p.status !== "cancelado")),
      pago: soma(pag.filter((p) => p.status === "pago")),
    },
  };
}

export async function detalhesCliente(db: Db, entrada: Linha) {
  const id = entrada.cliente_id;
  if (!ehUuid(id)) throw new Error("cliente_id inválido. Busque o cliente com buscar_registros.");
  const hojeStr = hoje();
  const [cli, eventos, receber, agenda, oport] = await Promise.all([
    db.from("clients").select("*").eq("id", id).maybeSingle(),
    db.from("events").select("id, title, event_type, event_date, status, location, guest_count, budget_total").eq("client_id", id).order("event_date"),
    db.from("accounts_receivable").select("id, description, amount, due_date, status, received_date, event_id").eq("client_id", id).order("due_date"),
    db
      .from("agenda_items")
      .select("id, title, category, start_at, status, event_id")
      .eq("client_id", id)
      .neq("status", "concluido")
      .gte("start_at", inicioDoDia(hojeStr))
      .order("start_at")
      .limit(15),
    db.from("opportunities").select("id, name, stage, source, estimated_value, created_at").eq("client_id", id),
  ]);
  erro(cli.error);
  if (!cli.data) throw new Error("Cliente não encontrado.");
  const rec = linhas(receber.data);
  return {
    cliente: cli.data,
    eventos: linhas(eventos.data),
    contas_a_receber: rec,
    totais: {
      total: soma(rec.filter((r) => r.status !== "cancelado")),
      recebido: soma(rec.filter((r) => r.status === "recebido")),
      pendente: soma(rec.filter((r) => r.status === "pendente")),
      vencido: soma(rec.filter((r) => r.status === "pendente" && String(r.due_date) < hojeStr)),
    },
    proximos_compromissos: linhas(agenda.data).map((a) => ({ ...a, start_at: horaLocal(a.start_at as string) })),
    oportunidades: linhas(oport.data),
  };
}

// ---------------------------------------------------------------------------

export async function agendaPeriodo(db: Db, entrada: Linha) {
  const de = String(entrada.de ?? hoje());
  const ate = String(entrada.ate ?? somarDias(de, 7));
  let q = db
    .from("agenda_items")
    .select("id, title, category, start_at, end_at, all_day, status, priority, location, events(title), clients(name), suppliers(name), staff(name)")
    .gte("start_at", inicioDoDia(de))
    .lte("start_at", fimDoDia(ate))
    .order("start_at")
    .limit(200);
  if (ehUuid(entrada.evento_id)) q = q.eq("event_id", entrada.evento_id);
  if (entrada.incluir_concluidos !== true) q = q.neq("status", "concluido");
  const [itens, eventos] = await Promise.all([
    q,
    db.from("events").select("id, title, event_date, status, location, clients(name)").gte("event_date", de).lte("event_date", ate).order("event_date"),
  ]);
  erro(itens.error);
  return {
    periodo: { de, ate },
    eventos_no_periodo: linhas(eventos.data).map(({ clients, ...e }) => ({ ...e, cliente: nomeDe(clients) })),
    compromissos: linhas(itens.data).map(({ events, clients, suppliers, staff, ...a }) => ({
      ...a,
      start_at: horaLocal(a.start_at as string),
      end_at: horaLocal(a.end_at as string),
      evento: nomeDe(events, "title"),
      cliente: nomeDe(clients),
      fornecedor: nomeDe(suppliers),
      responsavel: nomeDe(staff),
    })),
  };
}

export async function verificarDisponibilidade(db: Db, entrada: Linha) {
  const data = String(entrada.data ?? "");
  if (!/^\d{4}-\d{2}-\d{2}$/.test(data)) throw new Error("data deve ser AAAA-MM-DD.");
  const [eventos, agenda] = await Promise.all([
    db
      .from("events")
      .select("id, title, event_date, status, location, clients(name)")
      .gte("event_date", somarDias(data, -1))
      .lte("event_date", somarDias(data, 1))
      .neq("status", "cancelado"),
    db
      .from("agenda_items")
      .select("title, category, start_at, all_day")
      .gte("start_at", inicioDoDia(data))
      .lte("start_at", fimDoDia(data))
      .neq("status", "concluido"),
  ]);
  erro(eventos.error);
  const evs: Linha[] = linhas(eventos.data).map(({ clients, ...e }) => ({ ...e, cliente: nomeDe(clients) }));
  return {
    data,
    eventos_no_dia: evs.filter((e) => e.event_date === data),
    eventos_na_vespera_ou_dia_seguinte: evs.filter((e) => e.event_date !== data),
    compromissos_no_dia: linhas(agenda.data).map((a) => ({ ...a, start_at: horaLocal(a.start_at as string) })),
  };
}

// ---------------------------------------------------------------------------

export async function financeiro(db: Db, entrada: Linha) {
  const hojeStr = hoje();
  const de = String(entrada.de ?? `${hojeStr.slice(0, 7)}-01`);
  const ate = String(entrada.ate ?? somarDias(de, 30));

  const [rec, pag, recVencidas, pagVencidas] = await Promise.all([
    db
      .from("accounts_receivable")
      .select("description, amount, due_date, status, received_date, clients(name), events(title)").eq("company_id", "lp")
      .gte("due_date", de)
      .lte("due_date", ate)
      .order("due_date")
      .limit(500),
    db
      .from("accounts_payable")
      .select("description, amount, due_date, status, paid_date, category, suppliers(name), events(title)").eq("company_id", "lp")
      .gte("due_date", de)
      .lte("due_date", ate)
      .order("due_date")
      .limit(500),
    db.from("accounts_receivable").select("description, amount, due_date, clients(name), events(title)").eq("company_id", "lp").eq("status", "pendente").lt("due_date", hojeStr).order("due_date").limit(100),
    db.from("accounts_payable").select("description, amount, due_date, suppliers(name), events(title)").eq("company_id", "lp").eq("status", "pendente").lt("due_date", hojeStr).order("due_date").limit(100),
  ]);
  erro(rec.error);
  erro(pag.error);

  const r = linhas(rec.data).filter((x) => x.status !== "cancelado");
  const p = linhas(pag.data).filter((x) => x.status !== "cancelado");

  const porMes = new Map<string, { receber: number; recebido: number; pagar: number; pago: number }>();
  const mes = (d: unknown) => String(d).slice(0, 7);
  const acc = (k: string) => porMes.get(k) ?? porMes.set(k, { receber: 0, recebido: 0, pagar: 0, pago: 0 }).get(k)!;
  for (const x of r) {
    const m = acc(mes(x.due_date));
    m.receber += Number(x.amount);
    if (x.status === "recebido") m.recebido += Number(x.amount);
  }
  for (const x of p) {
    const m = acc(mes(x.due_date));
    m.pagar += Number(x.amount);
    if (x.status === "pago") m.pago += Number(x.amount);
  }

  const porEvento = new Map<string, { receita: number; despesa: number }>();
  for (const x of r) {
    const k = nomeDe(x.events, "title") ?? "(sem evento)";
    const e = porEvento.get(k) ?? { receita: 0, despesa: 0 };
    e.receita += Number(x.amount);
    porEvento.set(k, e);
  }
  for (const x of p) {
    const k = nomeDe(x.events, "title") ?? "(sem evento)";
    const e = porEvento.get(k) ?? { receita: 0, despesa: 0 };
    e.despesa += Number(x.amount);
    porEvento.set(k, e);
  }

  const vr = linhas(recVencidas.data);
  const vp = linhas(pagVencidas.data);
  const arred = (v: number) => Math.round(v * 100) / 100;

  return {
    periodo: { de, ate, criterio: "contas com vencimento no período" },
    receber: {
      total: soma(r),
      recebido: soma(r.filter((x) => x.status === "recebido")),
      pendente: soma(r.filter((x) => x.status === "pendente")),
      vencido_no_periodo: soma(r.filter((x) => x.status === "pendente" && String(x.due_date) < hojeStr)),
    },
    pagar: {
      total: soma(p),
      pago: soma(p.filter((x) => x.status === "pago")),
      pendente: soma(p.filter((x) => x.status === "pendente")),
      vencido_no_periodo: soma(p.filter((x) => x.status === "pendente" && String(x.due_date) < hojeStr)),
    },
    saldo_previsto: arred(soma(r) - soma(p)),
    por_mes: [...porMes.entries()].sort().map(([m, v]) => ({ mes: m, receber: arred(v.receber), recebido: arred(v.recebido), pagar: arred(v.pagar), pago: arred(v.pago) })),
    por_evento: [...porEvento.entries()].map(([evento, v]) => ({ evento, receita: arred(v.receita), despesa: arred(v.despesa), resultado: arred(v.receita - v.despesa) })),
    todas_vencidas_a_receber: {
      total: soma(vr),
      itens: vr.slice(0, 30).map(({ clients, events, ...x }) => ({ ...x, cliente: nomeDe(clients), evento: nomeDe(events, "title") })),
    },
    todas_vencidas_a_pagar: {
      total: soma(vp),
      itens: vp.slice(0, 30).map(({ suppliers, events, ...x }) => ({ ...x, fornecedor: nomeDe(suppliers), evento: nomeDe(events, "title") })),
    },
  };
}

export async function listarContas(db: Db, entrada: Linha) {
  const tipo = entrada.tipo === "pagar" ? "pagar" : entrada.tipo === "receber" ? "receber" : null;
  if (!tipo) throw new Error('tipo deve ser "receber" ou "pagar".');
  const termo = termoBusca(entrada.termo);
  const limite = Math.min(Math.max(Number(entrada.limite) || 30, 1), 100);

  if (tipo === "receber") {
    let q = db
      .from("accounts_receivable")
      .select("id, description, amount, due_date, status, received_date, payment_method, clients(name), events(title)").eq("company_id", "lp")
      .order("due_date")
      .limit(limite);
    if (entrada.status) q = q.eq("status", String(entrada.status));
    if (entrada.de) q = q.gte("due_date", String(entrada.de));
    if (entrada.ate) q = q.lte("due_date", String(entrada.ate));
    if (ehUuid(entrada.evento_id)) q = q.eq("event_id", entrada.evento_id);
    if (ehUuid(entrada.cliente_id)) q = q.eq("client_id", entrada.cliente_id);
    if (termo) q = q.ilike("description", `%${termo}%`);
    if (entrada.valor !== undefined && Number.isFinite(Number(entrada.valor))) q = q.eq("amount", Number(entrada.valor));
    const { data, error } = await q;
    erro(error);
    return { contas_a_receber: linhas(data).map(({ clients, events, ...x }) => ({ ...x, cliente: nomeDe(clients), evento: nomeDe(events, "title") })) };
  }

  let q = db
    .from("accounts_payable")
    .select("id, description, amount, due_date, status, paid_date, payment_method, category, suppliers(name), events(title)").eq("company_id", "lp")
    .order("due_date")
    .limit(limite);
  if (entrada.status) q = q.eq("status", String(entrada.status));
  if (entrada.de) q = q.gte("due_date", String(entrada.de));
  if (entrada.ate) q = q.lte("due_date", String(entrada.ate));
  if (ehUuid(entrada.evento_id)) q = q.eq("event_id", entrada.evento_id);
  if (ehUuid(entrada.fornecedor_id)) q = q.eq("supplier_id", entrada.fornecedor_id);
  if (termo) q = q.ilike("description", `%${termo}%`);
  if (entrada.valor !== undefined && Number.isFinite(Number(entrada.valor))) q = q.eq("amount", Number(entrada.valor));
  const { data, error } = await q;
  erro(error);
  return { contas_a_pagar: linhas(data).map(({ suppliers, events, ...x }) => ({ ...x, fornecedor: nomeDe(suppliers), evento: nomeDe(events, "title") })) };
}

// ---------------------------------------------------------------------------

/** Eventos dos próximos dias com o que ainda falta em cada um. */
export async function pendenciasEventos(db: Db, entrada: Linha) {
  const hojeStr = hoje();
  const dias = Math.min(Math.max(Number(entrada.dias) || 90, 1), 730);
  const { data, error } = await db
    .from("events")
    .select("id, title, event_type, event_date, status, guest_count, budget_total, clients(name)")
    .gte("event_date", hojeStr)
    .lte("event_date", somarDias(hojeStr, dias))
    .not("status", "in", "(cancelado,concluido)")
    .order("event_date");
  erro(error);
  const eventos = linhas(data);
  const ids = eventos.map((e) => String(e.id));
  if (!ids.length) return { dias, eventos: [] };

  const [agenda, receber, forn] = await Promise.all([
    db.from("agenda_items").select("event_id, title, start_at, status").in("event_id", ids).neq("status", "concluido"),
    db.from("accounts_receivable").select("event_id, amount, due_date, status").in("event_id", ids).eq("status", "pendente"),
    fornecedoresDoEvento(db, ids),
  ]);
  const ag = linhas(agenda.data);
  const rc = linhas(receber.data);

  return {
    dias,
    aviso_fornecedores: forn.aviso,
    eventos: eventos.map(({ clients, ...e }) => {
      const meus = ag.filter((a) => a.event_id === e.id);
      const atrasados = meus.filter((a) => String(horaLocal(a.start_at as string)).slice(0, 10) < hojeStr);
      const contas = rc.filter((c) => c.event_id === e.id);
      const [a, m, d] = String(e.event_date).split("-").map(Number);
      const [ha, hm, hd] = hojeStr.split("-").map(Number);
      return {
        ...e,
        cliente: nomeDe(clients),
        dias_ate_o_evento: Math.round((Date.UTC(a, m - 1, d) - Date.UTC(ha, hm - 1, hd)) / 86_400_000),
        tarefas_pendentes: meus.length,
        tarefas_atrasadas: atrasados.map((t) => ({ titulo: t.title, data: String(horaLocal(t.start_at as string)).slice(0, 10) })),
        fornecedores: forn.porEvento.get(String(e.id)) ?? [],
        a_receber_pendente: soma(contas),
        a_receber_vencido: soma(contas.filter((c) => String(c.due_date) < hojeStr)),
      };
    }),
  };
}

// ---------------------------------------------------------------------------

/** Resumo do dia: o que o painel mostra ao abrir o assistente e o que a IA
 * usa quando perguntam "o que tenho hoje?". Calculado direto do banco, sem IA. */
export async function resumoDoDia(db: Db) {
  const h = hoje();
  const semana = somarDias(h, 7);

  const [agHoje, agSemana, agAtrasada, recVenc, recSemana, pagVenc, pagSemana, eventos, oport] = await Promise.all([
    db
      .from("agenda_items")
      .select("id, title, category, start_at, all_day, events(title), clients(name)")
      .gte("start_at", inicioDoDia(h))
      .lte("start_at", fimDoDia(h))
      .neq("status", "concluido")
      .order("start_at"),
    db
      .from("agenda_items")
      .select("id, title, category, start_at, all_day, events(title)")
      .gt("start_at", fimDoDia(h))
      .lte("start_at", fimDoDia(semana))
      .neq("status", "concluido")
      .order("start_at")
      .limit(20),
    db
      .from("agenda_items")
      .select("id, title, start_at, events(title)", { count: "exact" })
      .lt("start_at", inicioDoDia(h))
      .neq("status", "concluido")
      .order("start_at", { ascending: false })
      .limit(8),
    db.from("accounts_receivable").select("description, amount, due_date, clients(name)").eq("company_id", "lp").eq("status", "pendente").lt("due_date", h).order("due_date"),
    db.from("accounts_receivable").select("description, amount, due_date, clients(name)").eq("company_id", "lp").eq("status", "pendente").gte("due_date", h).lte("due_date", semana).order("due_date"),
    db.from("accounts_payable").select("description, amount, due_date, suppliers(name)").eq("company_id", "lp").eq("status", "pendente").lt("due_date", h).order("due_date"),
    db.from("accounts_payable").select("description, amount, due_date, suppliers(name)").eq("company_id", "lp").eq("status", "pendente").gte("due_date", h).lte("due_date", semana).order("due_date"),
    db
      .from("events")
      .select("id, title, event_date, status, clients(name)")
      .gte("event_date", h)
      .lte("event_date", somarDias(h, 30))
      .not("status", "in", "(cancelado,concluido)")
      .order("event_date"),
    db.from("opportunities").select("id", { count: "exact", head: true }).eq("stage", "novo"),
  ]);
  erro(agHoje.error);

  const fmtAgenda = (a: Linha) => ({
    id: a.id as string,
    titulo: a.title as string,
    quando: a.all_day ? String(horaLocal(a.start_at as string)).slice(0, 10) : horaLocal(a.start_at as string),
    dia_inteiro: Boolean(a.all_day),
    evento: nomeDe(a.events, "title"),
  });
  const fmtConta = (pessoa: "clients" | "suppliers") => (c: Linha) => ({
    descricao: c.description as string,
    valor: Number(c.amount),
    vencimento: c.due_date as string,
    quem: nomeDe(c[pessoa]),
  });

  const rv = linhas(recVenc.data);
  const rs = linhas(recSemana.data);
  const pv = linhas(pagVenc.data);
  const ps = linhas(pagSemana.data);

  return {
    hoje: h,
    agenda_hoje: linhas(agHoje.data).map(fmtAgenda),
    agenda_proximos_7_dias: linhas(agSemana.data).map(fmtAgenda),
    tarefas_atrasadas: { total: agAtrasada.count ?? 0, mais_recentes: linhas(agAtrasada.data).map(fmtAgenda) },
    receber_vencido: { total: soma(rv), quantidade: rv.length, itens: rv.slice(0, 8).map(fmtConta("clients")) },
    receber_7_dias: { total: soma(rs), quantidade: rs.length, itens: rs.slice(0, 8).map(fmtConta("clients")) },
    pagar_vencido: { total: soma(pv), quantidade: pv.length, itens: pv.slice(0, 8).map(fmtConta("suppliers")) },
    pagar_7_dias: { total: soma(ps), quantidade: ps.length, itens: ps.slice(0, 8).map(fmtConta("suppliers")) },
    eventos_30_dias: linhas(eventos.data).map(({ clients, ...e }) => ({ id: e.id as string, titulo: e.title as string, data: e.event_date as string, cliente: nomeDe(clients) })),
    oportunidades_novas: oport.count ?? 0,
  };
}

export type ResumoDoDia = Awaited<ReturnType<typeof resumoDoDia>>;
