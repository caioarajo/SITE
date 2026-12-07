// Ciclo de conversa com o Claude.
//
// O ciclo roda aqui no servidor (e não num agente hospedado) porque precisa
// parar antes de gravar e esperar o "Confirmar" da equipe: as consultas rodam
// na hora; a ferramenta propor_acoes só valida e devolve uma proposta.
//
// O histórico volta inteiro para o navegador e é reenviado na mensagem
// seguinte. Ele é tratado como só-acréscimo: o conteúdo de cada resposta é
// guardado como veio (inclusive os blocos de raciocínio), sem editar nada do
// que já foi enviado, como a API exige para o raciocínio continuar valendo.

import Anthropic, { toFile } from "@anthropic-ai/sdk";
import { randomUUID } from "node:crypto";
import { type AcaoValidada, validarAcoes } from "./acoes";
import { type Db, momentoAtual } from "./comum";
import {
  agendaPeriodo,
  buscarRegistros,
  detalhesCliente,
  detalhesEvento,
  financeiro,
  listarContas,
  pendenciasEventos,
  resumoDoDia,
  verificarDisponibilidade,
} from "./consultas";
import { FERRAMENTAS } from "./ferramentas";
import { INSTRUCOES } from "./instrucoes";

export const MODELO = "claude-opus-5-5";
const MAX_PASSOS = 12;

type Mensagem = Anthropic.Beta.Messages.BetaMessageParam;
type Bloco = Anthropic.Beta.Messages.BetaContentBlockParam;
type ResultadoFerramenta = Anthropic.Beta.Messages.BetaToolResultBlockParam;

export type Anexo = { nome: string; tipo: string; base64?: string; texto?: string };
export type Proposta = { id: string; resumo: string; acoes: AcaoValidada[]; avisos: string[] };

export const TIPOS_IMAGEM = ["image/jpeg", "image/png", "image/webp", "image/gif"];

/** Monta a mensagem nova. Imagens e PDFs sobem para a Files API da Anthropic e
 * entram no histórico só como referência (file_id): assim o histórico que vai e
 * volta do navegador fica pequeno, abaixo do limite de corpo da Vercel. */
export async function montarMensagem(
  cliente: Anthropic,
  entrada: { texto: string; anexos: Anexo[]; notas: string[] }
): Promise<{ mensagem: Mensagem; arquivos: string[] }> {
  const blocos: Bloco[] = [];
  const arquivos: string[] = [];

  const contexto = [momentoAtual(), ...entrada.notas].join("\n");
  blocos.push({ type: "text", text: contexto });

  for (const anexo of entrada.anexos) {
    if (anexo.texto !== undefined) {
      blocos.push({ type: "text", text: `Arquivo anexado "${anexo.nome}":\n\n${anexo.texto}` });
      continue;
    }
    if (!anexo.base64) continue;
    const arquivo = await cliente.files.upload({
      file: await toFile(Buffer.from(anexo.base64, "base64"), anexo.nome, { type: anexo.tipo }),
    });
    arquivos.push(arquivo.id);
    if (anexo.tipo === "application/pdf") {
      blocos.push({ type: "document", source: { type: "file", file_id: arquivo.id }, title: anexo.nome.slice(0, 200) });
    } else {
      blocos.push({ type: "image", source: { type: "file", file_id: arquivo.id } });
    }
  }

  if (entrada.texto.trim()) blocos.push({ type: "text", text: entrada.texto.trim() });
  return { mensagem: { role: "user", content: blocos }, arquivos };
}

type Consulta = (db: Db, entrada: Record<string, unknown>) => Promise<unknown>;
const CONSULTAS: Record<string, Consulta> = {
  buscar_registros: buscarRegistros,
  detalhes_evento: detalhesEvento,
  detalhes_cliente: detalhesCliente,
  agenda_periodo: agendaPeriodo,
  verificar_disponibilidade: verificarDisponibilidade,
  financeiro,
  listar_contas: listarContas,
  pendencias_eventos: pendenciasEventos,
  resumo_do_dia: (db) => resumoDoDia(db),
};

export async function conversar(cliente: Anthropic, db: Db, historico: Mensagem[], nova: Mensagem) {
  const mensagens: Mensagem[] = [...historico, nova];
  const textos: string[] = [];
  const propostas: Proposta[] = [];

  for (let passo = 0; passo < MAX_PASSOS; passo++) {
    const resposta = await cliente.beta.messages.create({
      model: MODELO,
      max_tokens: 16000,
      system: INSTRUCOES,
      tools: FERRAMENTAS,
      messages: mensagens,
      output_config: { effort: "medium" },
      // Guarda em cache instruções, ferramentas e histórico: cada mensagem nova
      // só paga inteiro o que é novo.
      cache_control: { type: "ephemeral" },
      // Se o modelo recusar por engano (classificadores de segurança), a API
      // repete o pedido em outro modelo dentro da mesma chamada.
      betas: ["server-side-fallback-2026-07-01"],
      fallbacks: "default",
    });
    console.info("[assistente] uso", resposta.usage);

    mensagens.push({ role: "assistant", content: resposta.content });
    for (const bloco of resposta.content) {
      if (bloco.type === "text" && bloco.text.trim()) textos.push(bloco.text.trim());
    }

    if (resposta.stop_reason === "pause_turn") continue;
    if (resposta.stop_reason === "refusal") {
      textos.push("Não consigo ajudar com esse pedido.");
      break;
    }

    const chamadas = resposta.content.filter((b): b is Anthropic.Beta.Messages.BetaToolUseBlock => b.type === "tool_use");
    if (chamadas.length === 0) break;

    // Uma chamada cortada no meio pelo limite de tamanho não é executada.
    if (resposta.stop_reason === "max_tokens") {
      mensagens.push({
        role: "user",
        content: chamadas.map((c) => ({
          type: "tool_result" as const,
          tool_use_id: c.id,
          is_error: true,
          content: "A chamada foi cortada por tamanho. Refaça em partes menores (por exemplo, menos ações por proposta).",
        })),
      });
      continue;
    }

    const resultados: ResultadoFerramenta[] = await Promise.all(
      chamadas.map(async (c): Promise<ResultadoFerramenta> => {
        const entrada = (c.input ?? {}) as Record<string, unknown>;
        try {
          if (c.name === "propor_acoes") {
            const validacao = await validarAcoes(db, entrada.acoes);
            if (!validacao.ok) {
              return {
                type: "tool_result",
                tool_use_id: c.id,
                is_error: true,
                content: `A proposta não foi mostrada. Corrija e proponha de novo:\n- ${validacao.erros.join("\n- ")}`,
              };
            }
            propostas.push({
              id: randomUUID(),
              resumo: String(entrada.resumo ?? "").slice(0, 300),
              acoes: validacao.acoes,
              avisos: validacao.avisos,
            });
            const avisos = validacao.avisos.length ? ` Avisos mostrados no cartão: ${validacao.avisos.join(" ")}` : "";
            return {
              type: "tool_result",
              tool_use_id: c.id,
              content: `Cartão com ${validacao.acoes.length} ação(ões) mostrado para confirmação. Nada foi gravado ainda; o resultado chegará como nota [Sistema].${avisos}`,
            };
          }
          const consulta = CONSULTAS[c.name];
          if (!consulta) return { type: "tool_result", tool_use_id: c.id, is_error: true, content: `Ferramenta desconhecida: ${c.name}` };
          return { type: "tool_result", tool_use_id: c.id, content: JSON.stringify(await consulta(db, entrada)) };
        } catch (e) {
          return { type: "tool_result", tool_use_id: c.id, is_error: true, content: e instanceof Error ? e.message : "Erro na consulta." };
        }
      })
    );
    // Todos os resultados numa só mensagem, na ordem das chamadas.
    mensagens.push({ role: "user", content: resultados });

    if (passo === MAX_PASSOS - 1) textos.push("Parei aqui porque o pedido exigiu passos demais. Pode me dizer como seguir?");
  }

  return { historico: mensagens, resposta: textos.join("\n\n"), propostas };
}
