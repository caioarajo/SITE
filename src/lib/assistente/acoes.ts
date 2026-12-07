// Ações de escrita do assistente.
//
// A IA nunca grava direto: ela chama a ferramenta `propor_acoes`, a lista é
// validada aqui (campos, datas, valores e se os ids citados existem de verdade)
// e vira um cartão de confirmação no painel. Só quando alguém da equipe clica
// em "Confirmar" a rota /api/admin/assistente/executar valida de novo e chama
// `executarAcoes`, com o cliente Supabase da sessão (RLS valendo).

import { EVENT_STATUS_LABELS, EVENT_TYPE_LABELS } from "@/lib/eventLabels";
import { AGENDA_CATEGORY_LABELS } from "@/lib/agendaCategories";
import {
  AVISO_MIGRATION,
  type Db,
  dataBR,
  dataValida,
  dinheiro,
  ehUuid,
  faltaMigration,
  lerDataHora,
  paraTimestamp,
} from "./comum";

// ---------------------------------------------------------------------------
// Vocabulário

const TIPOS_EVENTO = ["casamento", "debutante", "formatura", "corporativo", "infantil", "aniversario", "outro"] as const;
const STATUS_EVENTO = ["planejamento", "confirmado", "em_andamento", "concluido", "cancelado"] as const;
const CATEGORIAS_AGENDA = ["reuniao", "visita_tecnica", "degustacao", "prazo_fornecedor", "dia_evento", "interno"] as const;
const STATUS_AGENDA = ["pendente", "em_andamento", "concluido"] as const;
const PRIORIDADES = ["baixa", "normal", "alta", "critica"] as const;
const ORIGENS = ["whatsapp", "instagram", "indicacao", "site_form", "manual", "outro"] as const;
const ETAPAS = ["novo", "qualificando", "proposta", "negociacao", "ganho", "perdido"] as const;
const STATUS_FORNECEDOR_EVENTO = ["orcamento", "contratado", "confirmado", "cancelado"] as const;

type Entidade = "cliente" | "evento" | "fornecedor";

type Tabela =
  | "clients"
  | "events"
  | "suppliers"
  | "staff"
  | "agenda_items"
  | "accounts_receivable"
  | "accounts_payable"
  | "guest_lists";

const TABELA_DA_ENTIDADE: Record<Entidade, Tabela> = { cliente: "clients", evento: "events", fornecedor: "suppliers" };
const COLUNA_NOME: Record<Tabela, string> = {
  clients: "name",
  events: "title",
  suppliers: "name",
  staff: "name",
  agenda_items: "title",
  accounts_receivable: "description",
  accounts_payable: "description",
  guest_lists: "name",
};

type Campo =
  | { k: "texto"; max: number; obrig?: boolean }
  | { k: "enum"; valores: readonly string[]; obrig?: boolean }
  | { k: "data"; obrig?: boolean }
  | { k: "datahora"; obrig?: boolean }
  | { k: "valor"; obrig?: boolean }
  | { k: "inteiro"; obrig?: boolean }
  | { k: "bool" }
  | { k: "id"; tabela: Tabela; obrig?: boolean }
  /** Registro existente (`<campo>_id`) ou criado antes na mesma proposta (`<campo>_ref`). */
  | { k: "vinculo"; entidade: Entidade; obrig?: boolean }
  | { k: "convidados"; obrig?: boolean };

const T = (max: number, obrig = false): Campo => ({ k: "texto", max, obrig });

const CAMPOS_CLIENTE: Record<string, Campo> = {
  telefone: T(40),
  email: T(160),
  documento: T(30),
  endereco: T(300),
  tipo_pessoa: { k: "enum", valores: ["pessoa_fisica", "pessoa_juridica"] },
  observacoes: T(4000),
};
const CAMPOS_EVENTO: Record<string, Campo> = {
  data: { k: "data" },
  local: T(300),
  convidados: { k: "inteiro" },
  orcamento_total: { k: "valor" },
  status: { k: "enum", valores: STATUS_EVENTO },
  observacoes: T(4000),
};
const CAMPOS_FORNECEDOR: Record<string, Campo> = {
  categoria: T(80),
  contato: T(160),
  telefone: T(40),
  email: T(160),
  documento: T(30),
  observacoes: T(4000),
};

const ESPEC = {
  criar_cliente: { titulo: "Novo cliente", produz: "cliente", campos: { nome: T(160, true), ...CAMPOS_CLIENTE } },
  atualizar_cliente: {
    titulo: "Atualizar cliente",
    campos: { id: { k: "id", tabela: "clients", obrig: true }, nome: T(160), ...CAMPOS_CLIENTE },
  },
  criar_evento: {
    titulo: "Novo evento",
    produz: "evento",
    campos: {
      cliente: { k: "vinculo", entidade: "cliente", obrig: true },
      titulo: T(160, true),
      tipo_evento: { k: "enum", valores: TIPOS_EVENTO, obrig: true },
      ...CAMPOS_EVENTO,
      aplicar_modelo_agenda: { k: "bool" },
    },
  },
  atualizar_evento: {
    titulo: "Atualizar evento",
    campos: {
      id: { k: "id", tabela: "events", obrig: true },
      titulo: T(160),
      tipo_evento: { k: "enum", valores: TIPOS_EVENTO },
      ...CAMPOS_EVENTO,
    },
  },
  criar_compromisso: {
    titulo: "Novo compromisso na agenda",
    campos: {
      titulo: T(160, true),
      categoria: { k: "enum", valores: CATEGORIAS_AGENDA, obrig: true },
      inicio: { k: "datahora", obrig: true },
      fim: { k: "datahora" },
      evento: { k: "vinculo", entidade: "evento" },
      cliente: { k: "vinculo", entidade: "cliente" },
      fornecedor: { k: "vinculo", entidade: "fornecedor" },
      responsavel_id: { k: "id", tabela: "staff" },
      local: T(300),
      descricao: T(4000),
      prioridade: { k: "enum", valores: PRIORIDADES },
    },
  },
  atualizar_compromisso: {
    titulo: "Atualizar compromisso",
    campos: {
      id: { k: "id", tabela: "agenda_items", obrig: true },
      titulo: T(160),
      descricao: T(4000),
      inicio: { k: "datahora" },
      fim: { k: "datahora" },
      status: { k: "enum", valores: STATUS_AGENDA },
      prioridade: { k: "enum", valores: PRIORIDADES },
      ata: T(20000),
    },
  },
  criar_fornecedor: { titulo: "Novo fornecedor", produz: "fornecedor", campos: { nome: T(160, true), ...CAMPOS_FORNECEDOR } },
  vincular_fornecedor_evento: {
    titulo: "Fornecedor no evento",
    campos: {
      evento: { k: "vinculo", entidade: "evento", obrig: true },
      fornecedor: { k: "vinculo", entidade: "fornecedor", obrig: true },
      servico: T(120),
      valor: { k: "valor" },
      status: { k: "enum", valores: STATUS_FORNECEDOR_EVENTO },
      observacoes: T(2000),
    },
  },
  criar_conta_receber: {
    titulo: "Conta a receber",
    campos: {
      descricao: T(200, true),
      valor: { k: "valor", obrig: true },
      vencimento: { k: "data", obrig: true },
      cliente: { k: "vinculo", entidade: "cliente" },
      evento: { k: "vinculo", entidade: "evento" },
      forma_pagamento: T(60),
      observacoes: T(2000),
    },
  },
  criar_conta_pagar: {
    titulo: "Conta a pagar",
    campos: {
      descricao: T(200, true),
      valor: { k: "valor", obrig: true },
      vencimento: { k: "data", obrig: true },
      fornecedor: { k: "vinculo", entidade: "fornecedor" },
      colaborador_id: { k: "id", tabela: "staff" },
      evento: { k: "vinculo", entidade: "evento" },
      categoria: T(80),
      forma_pagamento: T(60),
      observacoes: T(2000),
    },
  },
  registrar_pagamento: {
    titulo: "Dar baixa em conta",
    campos: {
      conta_receber_id: { k: "id", tabela: "accounts_receivable" },
      conta_pagar_id: { k: "id", tabela: "accounts_payable" },
      data: { k: "data", obrig: true },
      forma_pagamento: T(60),
    },
  },
  criar_oportunidade: {
    titulo: "Nova oportunidade no CRM",
    campos: {
      nome: T(160, true),
      telefone: T(40),
      email: T(160),
      instagram: T(80),
      tipo_evento: { k: "enum", valores: TIPOS_EVENTO },
      origem: { k: "enum", valores: ORIGENS },
      etapa: { k: "enum", valores: ETAPAS },
      valor_estimado: { k: "valor" },
      data_evento_desejada: { k: "data" },
      local: T(300),
      convidados: { k: "inteiro" },
      observacoes: T(6000),
    },
  },
  adicionar_convidados: {
    titulo: "Adicionar convidados",
    campos: {
      lista_id: { k: "id", tabela: "guest_lists" },
      nova_lista: T(120),
      evento: { k: "vinculo", entidade: "evento" },
      convidados: { k: "convidados", obrig: true },
    },
  },
} satisfies Record<string, { titulo: string; produz?: Entidade; campos: Record<string, Campo> }>;

export type TipoAcao = keyof typeof ESPEC;
export const TIPOS_ACAO = Object.keys(ESPEC) as TipoAcao[];

type Dados = Record<string, unknown>;
type Convidado = { nome: string; telefone?: string; email?: string; categoria?: string; acompanhantes?: number };

/** Ação depois de validada: dados limpos + o texto do cartão de confirmação. */
export type AcaoValidada = {
  tipo: TipoAcao;
  ref?: string;
  dados: Dados;
  titulo: string;
  detalhes: string[];
};

export type Validacao = { ok: true; acoes: AcaoValidada[]; avisos: string[] } | { ok: false; erros: string[] };

// ---------------------------------------------------------------------------
// Rótulos do cartão

const ROTULO: Record<string, string> = {
  nome: "Nome",
  telefone: "Telefone",
  email: "E-mail",
  documento: "CPF/CNPJ",
  endereco: "Endereço",
  tipo_pessoa: "Tipo",
  observacoes: "Observações",
  cliente: "Cliente",
  titulo: "Título",
  tipo_evento: "Tipo de evento",
  data: "Data",
  local: "Local",
  convidados: "Convidados",
  orcamento_total: "Orçamento",
  status: "Status",
  aplicar_modelo_agenda: "Cronograma padrão",
  categoria: "Categoria",
  inicio: "Início",
  fim: "Fim",
  evento: "Evento",
  fornecedor: "Fornecedor",
  responsavel_id: "Responsável",
  descricao: "Descrição",
  prioridade: "Prioridade",
  ata: "Ata",
  contato: "Contato",
  servico: "Serviço",
  valor: "Valor",
  vencimento: "Vencimento",
  forma_pagamento: "Forma de pagamento",
  colaborador_id: "Colaborador",
  conta_receber_id: "Conta a receber",
  conta_pagar_id: "Conta a pagar",
  instagram: "Instagram",
  origem: "Origem",
  etapa: "Etapa",
  valor_estimado: "Valor estimado",
  data_evento_desejada: "Data desejada",
  lista_id: "Lista",
  nova_lista: "Nova lista",
};

const ROTULO_VALOR: Record<string, string> = {
  ...EVENT_TYPE_LABELS,
  ...EVENT_STATUS_LABELS,
  ...AGENDA_CATEGORY_LABELS,
  pessoa_fisica: "Pessoa física",
  pessoa_juridica: "Pessoa jurídica",
  pendente: "Pendente",
  baixa: "Baixa",
  normal: "Normal",
  alta: "Alta",
  critica: "Crítica",
  whatsapp: "WhatsApp",
  instagram: "Instagram",
  indicacao: "Indicação",
  site_form: "Formulário do site",
  manual: "Manual",
  novo: "Novo",
  qualificando: "Qualificando",
  proposta: "Proposta",
  negociacao: "Negociação",
  ganho: "Ganho",
  perdido: "Perdido",
  orcamento: "Orçamento",
  contratado: "Contratado",
};

// ---------------------------------------------------------------------------
// Validação

/** Valida a lista que a IA propôs. Devolve erros legíveis (que voltam para a
 * IA corrigir) ou as ações limpas com o texto do cartão. */
export async function validarAcoes(db: Db, entrada: unknown): Promise<Validacao> {
  if (!Array.isArray(entrada) || entrada.length === 0) return { ok: false, erros: ["`acoes` precisa ser uma lista com pelo menos uma ação."] };
  if (entrada.length > 80) return { ok: false, erros: ["No máximo 80 ações por proposta. Divida em partes."] };

  const erros: string[] = [];
  const avisos: string[] = [];
  const refs = new Map<string, { entidade: Entidade; nome: string }>();
  const parciais: { tipo: TipoAcao; ref?: string; dados: Dados }[] = [];
  const idsPorTabela = new Map<Tabela, Set<string>>();
  const pedirId = (tabela: Tabela, id: string) => {
    if (!idsPorTabela.has(tabela)) idsPorTabela.set(tabela, new Set());
    idsPorTabela.get(tabela)!.add(id);
  };

  entrada.forEach((bruta, i) => {
    const n = `Ação ${i + 1}`;
    if (!bruta || typeof bruta !== "object") {
      erros.push(`${n}: formato inválido.`);
      return;
    }
    const acao = bruta as Dados;
    const tipo = acao.tipo as TipoAcao;
    const espec = (ESPEC as Record<string, { titulo: string; produz?: Entidade; campos: Record<string, Campo> }>)[String(tipo)];
    if (!espec) {
      erros.push(`${n}: tipo "${String(acao.tipo)}" não existe. Use um de: ${TIPOS_ACAO.join(", ")}.`);
      return;
    }

    const dados: Dados = {};
    for (const [campo, regra] of Object.entries(espec.campos)) {
      const erro = lerCampo(campo, regra, acao, dados, refs, pedirId);
      if (erro) erros.push(`${n} (${tipo}): ${erro}`);
    }

    // Regras que envolvem mais de um campo.
    if (tipo === "registrar_pagamento" && !dados.conta_receber_id === !dados.conta_pagar_id) {
      erros.push(`${n}: informe exatamente um entre conta_receber_id e conta_pagar_id.`);
    }
    if (tipo === "adicionar_convidados" && !dados.lista_id === !dados.nova_lista) {
      erros.push(`${n}: informe lista_id (lista existente) ou nova_lista (nome da lista a criar), não os dois.`);
    }
    if (tipo.startsWith("atualizar_") && Object.keys(dados).length <= 1) {
      erros.push(`${n}: nenhum campo para atualizar.`);
    }
    if (tipo === "criar_compromisso" || tipo === "atualizar_compromisso") {
      const ini = dados.inicio ? paraTimestamp(String(dados.inicio)) : null;
      const fim = dados.fim ? paraTimestamp(String(dados.fim)) : null;
      if (ini && fim && fim.iso < ini.iso) erros.push(`${n}: o fim é antes do início.`);
    }
    if (tipo === "criar_evento" && dados.aplicar_modelo_agenda !== false && !dados.data) {
      avisos.push(`"${dados.titulo}" está sem data: o cronograma padrão só pode ser aplicado depois que a data for definida.`);
    }

    let ref: string | undefined;
    if (acao.ref !== undefined && acao.ref !== null && acao.ref !== "") {
      ref = String(acao.ref).slice(0, 40);
      if (!espec.produz) erros.push(`${n}: "${tipo}" não cria registro que possa ser referenciado; tire o ref.`);
      else if (refs.has(ref)) erros.push(`${n}: ref "${ref}" repetido.`);
      else refs.set(ref, { entidade: espec.produz, nome: String(dados.nome ?? dados.titulo ?? ref) });
    }
    parciais.push({ tipo, ref, dados });
  });

  if (erros.length) return { ok: false, erros };

  // Confere se os ids citados existem e pega os nomes para o cartão.
  const nomes = new Map<string, string>();
  for (const [tabela, ids] of idsPorTabela) {
    const coluna = COLUNA_NOME[tabela];
    const { data, error } = await db
      .from(tabela)
      .select(`id, ${coluna}`)
      .in("id", [...ids]);
    if (error) return { ok: false, erros: [`Não consegui conferir os registros em ${tabela}: ${error.message}`] };
    const achados = new Set<string>();
    for (const linha of (data ?? []) as unknown as Record<string, string>[]) {
      achados.add(linha.id);
      nomes.set(linha.id, linha[coluna] ?? "");
    }
    for (const id of ids) {
      if (!achados.has(id)) erros.push(`O id ${id} não existe em ${tabela}. Busque o registro com buscar_registros em vez de supor o id.`);
    }
  }
  if (erros.length) return { ok: false, erros };

  const acoes = parciais.map((p) => montarCartao(p, nomes, refs));
  return { ok: true, acoes, avisos };
}

function lerCampo(
  campo: string,
  regra: Campo,
  acao: Dados,
  dados: Dados,
  refs: Map<string, { entidade: Entidade; nome: string }>,
  pedirId: (t: Tabela, id: string) => void
): string | null {
  if (regra.k === "vinculo") {
    const id = acao[`${campo}_id`];
    const ref = acao[`${campo}_ref`];
    const temId = id !== undefined && id !== null && id !== "";
    const temRef = ref !== undefined && ref !== null && ref !== "";
    if (temId && temRef) return `use ${campo}_id ou ${campo}_ref, não os dois.`;
    if (temId) {
      if (!ehUuid(id)) return `${campo}_id inválido.`;
      pedirId(TABELA_DA_ENTIDADE[regra.entidade], id);
      dados[`${campo}_id`] = id;
      return null;
    }
    if (temRef) {
      const alvo = refs.get(String(ref));
      if (!alvo) return `${campo}_ref "${String(ref)}" não aponta para nenhuma ação anterior desta proposta.`;
      if (alvo.entidade !== regra.entidade) return `${campo}_ref "${String(ref)}" é de um(a) ${alvo.entidade}, não de um(a) ${regra.entidade}.`;
      dados[`${campo}_ref`] = String(ref);
      return null;
    }
    return regra.obrig ? `falta ${campo}_id (registro existente) ou ${campo}_ref (criado nesta proposta).` : null;
  }

  const valor = acao[campo];
  const vazio = valor === undefined || valor === null || valor === "";
  if (vazio) return "obrig" in regra && regra.obrig ? `o campo "${campo}" é obrigatório.` : null;

  switch (regra.k) {
    case "texto": {
      const texto = String(valor).trim();
      if (!texto) return regra.obrig ? `o campo "${campo}" é obrigatório.` : null;
      if (texto.length > regra.max) return `"${campo}" passa de ${regra.max} caracteres.`;
      dados[campo] = texto;
      return null;
    }
    case "enum":
      if (!regra.valores.includes(String(valor))) return `"${campo}" deve ser um de: ${regra.valores.join(", ")}.`;
      dados[campo] = String(valor);
      return null;
    case "data":
      if (!dataValida(String(valor))) return `"${campo}" deve ser uma data AAAA-MM-DD válida.`;
      dados[campo] = String(valor);
      return null;
    case "datahora":
      if (!lerDataHora(String(valor))) return `"${campo}" deve ser AAAA-MM-DD ou AAAA-MM-DDTHH:mm.`;
      dados[campo] = String(valor).replace(" ", "T").slice(0, 16);
      return null;
    case "valor": {
      const num = typeof valor === "number" ? valor : Number(String(valor).replace(",", "."));
      if (!Number.isFinite(num) || num < 0 || num > 100_000_000) return `"${campo}" deve ser um número em reais (ex.: 1800.50).`;
      dados[campo] = Math.round(num * 100) / 100;
      return null;
    }
    case "inteiro": {
      const num = Number(valor);
      if (!Number.isInteger(num) || num < 0 || num > 100_000) return `"${campo}" deve ser um número inteiro.`;
      dados[campo] = num;
      return null;
    }
    case "bool":
      if (typeof valor !== "boolean") return `"${campo}" deve ser true ou false.`;
      dados[campo] = valor;
      return null;
    case "id":
      if (!ehUuid(valor)) return `"${campo}" não é um id válido.`;
      pedirId(regra.tabela, valor);
      dados[campo] = valor;
      return null;
    case "convidados": {
      if (!Array.isArray(valor) || valor.length === 0) return `"${campo}" deve ser uma lista com pelo menos um convidado.`;
      if (valor.length > 1000) return "no máximo 1000 convidados por ação.";
      const lista: Convidado[] = [];
      for (const [i, c] of valor.entries()) {
        const item = (c ?? {}) as Dados;
        const nome = String(item.nome ?? "").trim().slice(0, 160);
        if (!nome) return `convidado ${i + 1} sem nome.`;
        const acomp = Number(item.acompanhantes ?? 0);
        lista.push({
          nome,
          telefone: item.telefone ? String(item.telefone).slice(0, 40) : undefined,
          email: item.email ? String(item.email).slice(0, 160) : undefined,
          categoria: item.categoria ? String(item.categoria).slice(0, 60) : undefined,
          acompanhantes: Number.isInteger(acomp) && acomp >= 0 && acomp <= 50 ? acomp : 0,
        });
      }
      dados[campo] = lista;
      return null;
    }
  }
}

function montarCartao(
  p: { tipo: TipoAcao; ref?: string; dados: Dados },
  nomes: Map<string, string>,
  refs: Map<string, { entidade: Entidade; nome: string }>
): AcaoValidada {
  const espec = ESPEC[p.tipo] as { titulo: string; campos: Record<string, Campo> };
  const detalhes: string[] = [];
  let principal = "";

  for (const [campo, regra] of Object.entries(espec.campos)) {
    let texto: string | null = null;
    if (regra.k === "vinculo") {
      const id = p.dados[`${campo}_id`];
      const ref = p.dados[`${campo}_ref`];
      if (id) texto = nomes.get(String(id)) || "(registro existente)";
      else if (ref) texto = `${refs.get(String(ref))?.nome ?? ref} (criado agora)`;
    } else {
      const v = p.dados[campo];
      if (v === undefined) continue;
      if (regra.k === "id") texto = nomes.get(String(v)) || "(registro existente)";
      else if (regra.k === "valor") texto = dinheiro(Number(v));
      else if (regra.k === "data") texto = dataBR(String(v));
      else if (regra.k === "datahora") {
        const lido = lerDataHora(String(v));
        texto = lido ? `${dataBR(lido.data)}${lido.hora ? ` às ${lido.hora}` : " (dia inteiro)"}` : String(v);
      } else if (regra.k === "enum") texto = ROTULO_VALOR[String(v)] ?? String(v);
      else if (regra.k === "bool") texto = v ? "sim" : "não";
      else if (regra.k === "convidados") {
        const lista = v as Convidado[];
        const amostra = lista.slice(0, 6).map((c) => c.nome).join(", ");
        texto = `${lista.length} pessoa(s): ${amostra}${lista.length > 6 ? "…" : ""}`;
      } else texto = String(v);
    }
    if (texto === null || texto === "") continue;
    if (campo === "id") {
      principal = texto;
      continue;
    }
    if (!principal && (campo === "nome" || campo === "titulo" || campo === "descricao")) {
      principal = texto;
      continue;
    }
    detalhes.push(`${ROTULO[campo] ?? campo}: ${texto.length > 300 ? `${texto.slice(0, 300)}…` : texto}`);
  }

  if (p.tipo === "criar_evento" && p.dados.data && p.dados.aplicar_modelo_agenda !== false && !detalhes.some((d) => d.startsWith("Cronograma"))) {
    detalhes.push("Cronograma padrão: sim");
  }

  return {
    tipo: p.tipo,
    ref: p.ref,
    dados: p.dados,
    titulo: principal ? `${espec.titulo}: ${principal}` : espec.titulo,
    detalhes,
  };
}

// ---------------------------------------------------------------------------
// Execução

export type ResultadoAcao = { titulo: string; ok: boolean; mensagem: string; link?: string; id?: string };

type Contexto = { db: Db; userId: string; refs: Map<string, string> };

/** Grava as ações em ordem. Cada uma é independente: se uma falha, as que
 * dependem dela (pelo ref) também falham, e as demais seguem. */
export async function executarAcoes(db: Db, userId: string, acoes: AcaoValidada[]): Promise<ResultadoAcao[]> {
  const ctx: Contexto = { db, userId, refs: new Map() };
  const resultados: ResultadoAcao[] = [];
  for (const acao of acoes) {
    try {
      const r = await EXECUTORES[acao.tipo](acao.dados, ctx);
      if (acao.ref && r.id) ctx.refs.set(acao.ref, r.id);
      resultados.push({ titulo: acao.titulo, ok: true, ...r });
    } catch (e) {
      resultados.push({ titulo: acao.titulo, ok: false, mensagem: e instanceof Error ? e.message : "Erro desconhecido." });
    }
  }
  return resultados;
}

type Executor = (d: Dados, ctx: Contexto) => Promise<{ id?: string; mensagem: string; link?: string }>;

const s = (v: unknown) => (v === undefined ? undefined : (v as string));
const n = (v: unknown) => (v === undefined ? undefined : (v as number));

/** Resolve `<campo>_id` ou `<campo>_ref` para o id real. */
function vinculo(d: Dados, campo: string, ctx: Contexto): string | null {
  const id = d[`${campo}_id`];
  if (id) return String(id);
  const ref = d[`${campo}_ref`];
  if (!ref) return null;
  const real = ctx.refs.get(String(ref));
  if (!real) throw new Error(`Não foi gravado porque depende de "${String(ref)}", que falhou.`);
  return real;
}

function falhou(erro: { message: string; code?: string } | null, acao: string): never | void {
  if (!erro) return;
  if (faltaMigration(erro)) throw new Error(AVISO_MIGRATION);
  throw new Error(`${acao}: ${erro.message}`);
}

/** Copia só os campos que vieram (undefined fica de fora do update). */
function somenteDefinidos<T extends Record<string, unknown>>(obj: T): Partial<T> {
  return Object.fromEntries(Object.entries(obj).filter(([, v]) => v !== undefined)) as Partial<T>;
}

async function clienteDoEvento(db: Db, eventoId: string | null): Promise<string | null> {
  if (!eventoId) return null;
  const { data } = await db.from("events").select("client_id").eq("id", eventoId).single();
  return data?.client_id ?? null;
}

/** Aplica o modelo de cronograma do tipo de evento, como a tela de agenda do
 * evento faz, mas com o horário de Manaus explícito. */
async function aplicarModelo(db: Db, evento: { id: string; client_id: string; event_type: string; event_date: string }): Promise<number> {
  const { data: modelos } = await db
    .from("agenda_templates")
    .select("id, is_default")
    .eq("event_type", evento.event_type)
    .order("is_default", { ascending: false })
    .limit(1);
  const modelo = modelos?.[0];
  if (!modelo) return 0;
  const { data: itens, error } = await db
    .from("agenda_template_items")
    .select("id, title, category, offset_days, visible_to_client")
    .eq("template_id", modelo.id)
    .order("order_index");
  if (error || !itens?.length) return 0;
  const [a, m, d] = evento.event_date.split("-").map(Number);
  const linhas = itens.map((ti) => {
    const dia = new Date(Date.UTC(a, m - 1, d + ti.offset_days)).toISOString().slice(0, 10);
    return {
      event_id: evento.id,
      client_id: evento.client_id,
      title: ti.title,
      category: ti.category,
      start_at: paraTimestamp(dia)!.iso,
      all_day: true,
      priority: ti.category === "dia_evento" ? "critica" : "normal",
      status: "pendente",
      visible_to_client: ti.visible_to_client,
      template_id: modelo.id,
      template_item_id: ti.id,
    };
  });
  const { error: erroInsert } = await db.from("agenda_items").insert(linhas);
  if (erroInsert) throw new Error(`Evento criado, mas o cronograma não: ${erroInsert.message}`);
  return linhas.length;
}

const EXECUTORES: Record<TipoAcao, Executor> = {
  async criar_cliente(d, { db }) {
    const { data, error } = await db
      .from("clients")
      .insert({
        name: s(d.nome)!,
        phone: s(d.telefone),
        email: s(d.email),
        document: s(d.documento),
        address: s(d.endereco),
        client_type: s(d.tipo_pessoa),
        notes: s(d.observacoes),
      })
      .select("id")
      .single();
    falhou(error, "Cliente");
    return { id: data!.id, mensagem: "Cliente cadastrado.", link: "/admin/clientes" };
  },

  async atualizar_cliente(d, { db }) {
    const { error } = await db
      .from("clients")
      .update({
        ...somenteDefinidos({
          name: s(d.nome),
          phone: s(d.telefone),
          email: s(d.email),
          document: s(d.documento),
          address: s(d.endereco),
          client_type: s(d.tipo_pessoa),
          notes: s(d.observacoes),
        }),
        updated_at: new Date().toISOString(),
      })
      .eq("id", String(d.id));
    falhou(error, "Cliente");
    return { id: String(d.id), mensagem: "Cliente atualizado.", link: "/admin/clientes" };
  },

  async criar_evento(d, ctx) {
    const clientId = vinculo(d, "cliente", ctx)!;
    const { data, error } = await ctx.db
      .from("events")
      .insert({
        client_id: clientId,
        title: s(d.titulo)!,
        event_type: s(d.tipo_evento)!,
        event_date: s(d.data),
        location: s(d.local),
        guest_count: n(d.convidados),
        budget_total: n(d.orcamento_total),
        status: s(d.status),
        notes: s(d.observacoes),
      })
      .select("id, client_id, event_type, event_date")
      .single();
    falhou(error, "Evento");
    const evento = data!;
    let mensagem = "Evento criado.";
    if (evento.event_date && d.aplicar_modelo_agenda !== false) {
      const qtd = await aplicarModelo(ctx.db, { ...evento, event_date: evento.event_date });
      mensagem = qtd ? `Evento criado com ${qtd} itens de cronograma.` : "Evento criado (não há modelo de cronograma para este tipo).";
    }
    return { id: evento.id, mensagem, link: `/admin/eventos/${evento.id}/agenda` };
  },

  async atualizar_evento(d, { db }) {
    const { error } = await db
      .from("events")
      .update({
        ...somenteDefinidos({
          title: s(d.titulo),
          event_type: s(d.tipo_evento),
          event_date: s(d.data),
          location: s(d.local),
          guest_count: n(d.convidados),
          budget_total: n(d.orcamento_total),
          status: s(d.status),
          notes: s(d.observacoes),
        }),
        updated_at: new Date().toISOString(),
      })
      .eq("id", String(d.id));
    falhou(error, "Evento");
    const aviso = d.data ? " Se o evento tem cronograma, use \"Recalcular datas\" na agenda dele." : "";
    return { id: String(d.id), mensagem: `Evento atualizado.${aviso}`, link: `/admin/eventos/${String(d.id)}/agenda` };
  },

  async criar_compromisso(d, ctx) {
    const inicio = paraTimestamp(String(d.inicio))!;
    const fim = d.fim ? paraTimestamp(String(d.fim)) : null;
    const eventId = vinculo(d, "evento", ctx);
    const clientId = vinculo(d, "cliente", ctx) ?? (await clienteDoEvento(ctx.db, eventId));
    const { data, error } = await ctx.db
      .from("agenda_items")
      .insert({
        title: s(d.titulo)!,
        category: s(d.categoria)!,
        start_at: inicio.iso,
        end_at: fim?.iso ?? null,
        all_day: inicio.diaInteiro,
        event_id: eventId,
        client_id: clientId,
        supplier_id: vinculo(d, "fornecedor", ctx),
        responsible_id: s(d.responsavel_id),
        location: s(d.local),
        description: s(d.descricao),
        priority: s(d.prioridade) ?? "normal",
        status: "pendente",
        created_by: ctx.userId,
      })
      .select("id")
      .single();
    falhou(error, "Compromisso");
    return { id: data!.id, mensagem: "Compromisso agendado.", link: eventId ? `/admin/eventos/${eventId}/agenda` : "/admin/agenda" };
  },

  async atualizar_compromisso(d, { db }) {
    const inicio = d.inicio ? paraTimestamp(String(d.inicio)) : null;
    const fim = d.fim ? paraTimestamp(String(d.fim)) : null;
    const { error } = await db
      .from("agenda_items")
      .update({
        ...somenteDefinidos({
          title: s(d.titulo),
          description: s(d.descricao),
          start_at: inicio?.iso,
          all_day: inicio ? inicio.diaInteiro : undefined,
          end_at: fim?.iso,
          status: s(d.status),
          priority: s(d.prioridade),
          meeting_minutes: s(d.ata),
        }),
        updated_at: new Date().toISOString(),
      })
      .eq("id", String(d.id));
    falhou(error, "Compromisso");
    return { id: String(d.id), mensagem: "Compromisso atualizado.", link: "/admin/agenda" };
  },

  async criar_fornecedor(d, { db }) {
    const { data, error } = await db
      .from("suppliers")
      .insert({
        name: s(d.nome)!,
        category: s(d.categoria),
        contact_name: s(d.contato),
        phone: s(d.telefone),
        email: s(d.email),
        document: s(d.documento),
        notes: s(d.observacoes),
      })
      .select("id")
      .single();
    falhou(error, "Fornecedor");
    return { id: data!.id, mensagem: "Fornecedor cadastrado.", link: "/admin/fornecedores" };
  },

  async vincular_fornecedor_evento(d, ctx) {
    const eventId = vinculo(d, "evento", ctx)!;
    const { data, error } = await ctx.db
      .from("event_suppliers")
      .insert({
        event_id: eventId,
        supplier_id: vinculo(d, "fornecedor", ctx)!,
        service: s(d.servico),
        amount: n(d.valor),
        status: s(d.status),
        notes: s(d.observacoes),
      })
      .select("id")
      .single();
    falhou(error, "Fornecedor no evento");
    return { id: data!.id, mensagem: "Fornecedor ligado ao evento.", link: `/admin/eventos/${eventId}/agenda` };
  },

  async criar_conta_receber(d, ctx) {
    const eventId = vinculo(d, "evento", ctx);
    const { data, error } = await ctx.db
      .from("accounts_receivable")
      .insert({
        description: s(d.descricao)!,
        amount: n(d.valor)!,
        due_date: s(d.vencimento)!,
        client_id: vinculo(d, "cliente", ctx) ?? (await clienteDoEvento(ctx.db, eventId)),
        event_id: eventId,
        payment_method: s(d.forma_pagamento),
        notes: s(d.observacoes),
      })
      .select("id")
      .single();
    falhou(error, "Conta a receber");
    return { id: data!.id, mensagem: "Lançada em contas a receber.", link: "/admin/financeiro/contas-a-receber" };
  },

  async criar_conta_pagar(d, ctx) {
    const { data, error } = await ctx.db
      .from("accounts_payable")
      .insert({
        description: s(d.descricao)!,
        amount: n(d.valor)!,
        due_date: s(d.vencimento)!,
        supplier_id: vinculo(d, "fornecedor", ctx),
        staff_id: s(d.colaborador_id),
        event_id: vinculo(d, "evento", ctx),
        category: s(d.categoria),
        payment_method: s(d.forma_pagamento),
        notes: s(d.observacoes),
      })
      .select("id")
      .single();
    falhou(error, "Conta a pagar");
    return { id: data!.id, mensagem: "Lançada em contas a pagar.", link: "/admin/financeiro/contas-a-pagar" };
  },

  async registrar_pagamento(d, { db }) {
    const agora = new Date().toISOString();
    if (d.conta_receber_id) {
      const { error } = await db
        .from("accounts_receivable")
        .update({ status: "recebido", received_date: s(d.data), ...somenteDefinidos({ payment_method: s(d.forma_pagamento) }), updated_at: agora })
        .eq("id", String(d.conta_receber_id));
      falhou(error, "Baixa");
      return { id: String(d.conta_receber_id), mensagem: "Marcada como recebida.", link: "/admin/financeiro/contas-a-receber" };
    }
    const { error } = await db
      .from("accounts_payable")
      .update({ status: "pago", paid_date: s(d.data), ...somenteDefinidos({ payment_method: s(d.forma_pagamento) }), updated_at: agora })
      .eq("id", String(d.conta_pagar_id));
    falhou(error, "Baixa");
    return { id: String(d.conta_pagar_id), mensagem: "Marcada como paga.", link: "/admin/financeiro/contas-a-pagar" };
  },

  async criar_oportunidade(d, { db }) {
    const base = {
      name: s(d.nome)!,
      phone: s(d.telefone),
      email: s(d.email),
      event_type: s(d.tipo_evento),
      source: s(d.origem) ?? "manual",
      stage: s(d.etapa) ?? "novo",
      estimated_value: n(d.valor_estimado),
      notes: s(d.observacoes),
    };
    const novos = {
      instagram_handle: s(d.instagram),
      desired_event_date: s(d.data_evento_desejada),
      location: s(d.local),
      guest_count: n(d.convidados),
    };
    let { data, error } = await db
      .from("opportunities")
      .insert({ ...base, ...novos })
      .select("id")
      .single();
    if (error && faltaMigration(error)) {
      // Sem a migration 0020, os dados do pedido vão para as observações.
      const extras = [
        d.data_evento_desejada ? `Data desejada: ${dataBR(String(d.data_evento_desejada))}` : "",
        d.local ? `Local: ${String(d.local)}` : "",
        d.convidados !== undefined ? `Convidados: ${String(d.convidados)}` : "",
        d.instagram ? `Instagram: ${String(d.instagram)}` : "",
      ].filter(Boolean);
      ({ data, error } = await db
        .from("opportunities")
        .insert({ ...base, notes: [base.notes, ...extras].filter(Boolean).join("\n") || undefined })
        .select("id")
        .single());
    }
    falhou(error, "Oportunidade");
    return { id: data!.id, mensagem: "Oportunidade criada no CRM.", link: "/admin/crm" };
  },

  async adicionar_convidados(d, ctx) {
    let listaId = s(d.lista_id);
    const eventId = vinculo(d, "evento", ctx);
    if (!listaId) {
      const { data, error } = await ctx.db
        .from("guest_lists")
        .insert({ name: s(d.nova_lista)! })
        .select("id")
        .single();
      falhou(error, "Lista de convidados");
      listaId = data!.id;
    }
    if (eventId) {
      // Liga a lista ao evento (ignora se já estiver ligada).
      await ctx.db.from("event_guest_lists").upsert({ event_id: eventId, guest_list_id: listaId }, { ignoreDuplicates: true });
    }
    const convidados = d.convidados as Convidado[];
    const { error } = await ctx.db.from("guests").insert(
      convidados.map((c) => ({
        guest_list_id: listaId!,
        name: c.nome,
        phone: c.telefone,
        email: c.email,
        category: c.categoria,
        companions: c.acompanhantes ?? 0,
      }))
    );
    falhou(error, "Convidados");
    return { id: listaId, mensagem: `${convidados.length} convidado(s) adicionados.`, link: "/admin/convidados" };
  },
};
