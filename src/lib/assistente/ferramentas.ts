import type Anthropic from "@anthropic-ai/sdk";
import { TIPOS_ACAO } from "./acoes";

type Ferramenta = Anthropic.Beta.Messages.BetaTool;

const data = { type: "string", description: "AAAA-MM-DD" } as const;

/** Ferramentas oferecidas à IA. A ordem e o texto são fixos (sem datas nem
 * nada variável) para o prefixo da requisição continuar no cache. */
export const FERRAMENTAS: Ferramenta[] = [
  {
    name: "buscar_registros",
    description:
      "Procura clientes, eventos, fornecedores, colaboradores, oportunidades do CRM ou listas de convidados pelo nome (ou parte dele), e-mail ou telefone. Eventos também são encontrados pelo nome do cliente. Use sempre antes de citar um registro existente numa proposta: é daqui que saem os ids. Sem termo, traz os mais recentes.",
    input_schema: {
      type: "object",
      properties: {
        entidade: { type: "string", enum: ["clientes", "eventos", "fornecedores", "colaboradores", "oportunidades", "listas_convidados"] },
        termo: { type: "string", description: "Parte do nome, e-mail ou telefone." },
        limite: { type: "integer", description: "Padrão 15, máximo 50." },
      },
      required: ["entidade"],
    },
  },
  {
    name: "detalhes_evento",
    description:
      "Tudo sobre um evento: dados e cliente, cronograma/agenda (com atrasos), fornecedores ligados, contas a receber e a pagar com totais, listas de convidados.",
    input_schema: { type: "object", properties: { evento_id: { type: "string" } }, required: ["evento_id"] },
  },
  {
    name: "detalhes_cliente",
    description: "Ficha de um cliente: dados, eventos, parcelas (recebidas, pendentes, vencidas), próximos compromissos e oportunidades.",
    input_schema: { type: "object", properties: { cliente_id: { type: "string" } }, required: ["cliente_id"] },
  },
  {
    name: "agenda_periodo",
    description: "Compromissos da agenda e eventos entre duas datas (padrão: hoje até daqui a 7 dias). Pode filtrar por evento.",
    input_schema: {
      type: "object",
      properties: {
        de: data,
        ate: data,
        evento_id: { type: "string" },
        incluir_concluidos: { type: "boolean", description: "Padrão false." },
      },
    },
  },
  {
    name: "verificar_disponibilidade",
    description: "Mostra eventos já marcados na data, na véspera e no dia seguinte, e compromissos daquele dia. Use quando um cliente pede uma data.",
    input_schema: { type: "object", properties: { data }, required: ["data"] },
  },
  {
    name: "financeiro",
    description:
      "Resumo financeiro das contas com vencimento no período (padrão: do dia 1º do mês atual até 30 dias depois): totais a receber e a pagar, recebido, pago, vencido, saldo previsto, por mês e por evento, mais todas as contas vencidas (de qualquer data).",
    input_schema: { type: "object", properties: { de: data, ate: data } },
  },
  {
    name: "listar_contas",
    description:
      "Lista contas a receber ou a pagar com filtros, trazendo os ids. Use para achar a conta certa antes de registrar_pagamento (por exemplo, a partir de um comprovante: filtre por valor e status pendente).",
    input_schema: {
      type: "object",
      properties: {
        tipo: { type: "string", enum: ["receber", "pagar"] },
        status: { type: "string", enum: ["pendente", "recebido", "pago", "cancelado"] },
        de: { ...data, description: "Vencimento a partir de (AAAA-MM-DD)." },
        ate: { ...data, description: "Vencimento até (AAAA-MM-DD)." },
        evento_id: { type: "string" },
        cliente_id: { type: "string" },
        fornecedor_id: { type: "string" },
        termo: { type: "string", description: "Parte da descrição." },
        valor: { type: "number", description: "Valor exato em reais." },
        limite: { type: "integer" },
      },
      required: ["tipo"],
    },
  },
  {
    name: "pendencias_eventos",
    description:
      "Eventos dos próximos N dias (padrão 90) com o que falta em cada um: tarefas pendentes e atrasadas, fornecedores ligados e parcelas em aberto. Use para checklists e para dizer o que precisa de atenção.",
    input_schema: { type: "object", properties: { dias: { type: "integer" } } },
  },
  {
    name: "resumo_do_dia",
    description: "Agenda de hoje e dos próximos 7 dias, tarefas atrasadas, contas vencidas e a vencer na semana, eventos dos próximos 30 dias e oportunidades novas.",
    input_schema: { type: "object", properties: {} },
  },
  {
    name: "propor_acoes",
    description: `Única forma de gravar algo. Mostra à equipe um cartão com as ações para confirmar; nada é gravado antes do clique em "Confirmar". Junte numa só proposta tudo o que pertence ao mesmo pedido.

Cada ação é um objeto com "tipo" e os campos abaixo (* = obrigatório). Datas: AAAA-MM-DD. Data e hora: AAAA-MM-DDTHH:mm (horário de Manaus); só a data = dia inteiro. Valores: número em reais (1800.5).
Para ligar a um registro existente use <campo>_id (id vindo de uma consulta). Para ligar a um registro criado nesta mesma proposta, dê um "ref" curto à ação que cria (ex.: "c1") e use <campo>_ref nas seguintes.

- criar_cliente (ref): nome*, telefone, email, documento, endereco, tipo_pessoa (pessoa_fisica|pessoa_juridica), observacoes
- atualizar_cliente: id*, e os campos a mudar (os mesmos de criar_cliente)
- criar_evento (ref): cliente_id|cliente_ref*, titulo*, tipo_evento* (casamento|debutante|formatura|corporativo|infantil|aniversario|outro), data, local, convidados, orcamento_total, status (planejamento|confirmado|em_andamento|concluido|cancelado), observacoes, aplicar_modelo_agenda (padrão true: cria o cronograma padrão do tipo de evento quando há data)
- atualizar_evento: id*, e os campos a mudar (titulo, tipo_evento, data, local, convidados, orcamento_total, status, observacoes)
- criar_compromisso: titulo*, categoria* (reuniao|visita_tecnica|degustacao|prazo_fornecedor|dia_evento|interno), inicio*, fim, evento_id|evento_ref, cliente_id|cliente_ref, fornecedor_id|fornecedor_ref, responsavel_id (colaborador), local, descricao, prioridade (baixa|normal|alta|critica)
- atualizar_compromisso: id*, titulo, descricao, inicio, fim, status (pendente|em_andamento|concluido), prioridade, ata (texto completo da ata; substitui a anterior)
- criar_fornecedor (ref): nome*, categoria (buffet, decoração, som, foto...), contato, telefone, email, documento, observacoes
- vincular_fornecedor_evento: evento_id|evento_ref*, fornecedor_id|fornecedor_ref*, servico, valor, status (orcamento|contratado|confirmado|cancelado), observacoes
- criar_conta_receber: descricao*, valor*, vencimento*, cliente_id|cliente_ref, evento_id|evento_ref, forma_pagamento, observacoes  (uma ação por parcela)
- criar_conta_pagar: descricao*, valor*, vencimento*, fornecedor_id|fornecedor_ref, colaborador_id, evento_id|evento_ref, categoria, forma_pagamento, observacoes
- registrar_pagamento: conta_receber_id OU conta_pagar_id*, data*, forma_pagamento
- criar_oportunidade: nome*, telefone, email, instagram, tipo_evento, origem (whatsapp|instagram|indicacao|site_form|manual|outro), etapa (novo|qualificando|proposta|negociacao|ganho|perdido), valor_estimado, data_evento_desejada, local, convidados, observacoes
- adicionar_convidados: lista_id OU nova_lista (nome)*, evento_id|evento_ref (liga a lista ao evento), convidados*: [{nome*, telefone, email, categoria, acompanhantes}]

Excluir registros não é possível por aqui: oriente a pessoa a usar a tela correspondente.`,
    input_schema: {
      type: "object",
      properties: {
        resumo: { type: "string", description: "Uma frase dizendo o que a proposta faz." },
        acoes: {
          type: "array",
          items: {
            type: "object",
            properties: {
              tipo: { type: "string", enum: TIPOS_ACAO },
              ref: { type: "string" },
            },
            required: ["tipo"],
            additionalProperties: true,
          },
        },
      },
      required: ["resumo", "acoes"],
    },
  },
];
