import Anthropic from "@anthropic-ai/sdk";
import { NextResponse, type NextRequest } from "next/server";
import { requireStaff } from "@/lib/supabase/admin-guard";
import { createClient } from "@/lib/supabase/server";
import { type Anexo, TIPOS_IMAGEM, conversar, montarMensagem } from "@/lib/assistente/agente";

export const dynamic = "force-dynamic";
// Uma resposta pode encadear várias consultas antes de responder.
export const maxDuration = 300;

const MAX_ANEXOS = 5;
const MAX_TEXTO_ANEXO = 300_000;
const MAX_HISTORICO = 400;

type Corpo = { historico?: unknown; texto?: unknown; anexos?: unknown; notas?: unknown };

export async function POST(request: NextRequest) {
  const guard = await requireStaff();
  if ("error" in guard) return guard.error;

  const corpo = (await request.json().catch(() => null)) as Corpo | null;
  if (!corpo) return NextResponse.json({ error: "Pedido inválido." }, { status: 400 });

  const historico = Array.isArray(corpo.historico) ? corpo.historico : [];
  if (historico.length > MAX_HISTORICO) {
    return NextResponse.json({ error: "A conversa ficou longa demais. Comece uma nova conversa." }, { status: 400 });
  }
  if (!historico.every((m) => m && typeof m === "object" && ["user", "assistant"].includes((m as { role?: string }).role ?? ""))) {
    return NextResponse.json({ error: "Histórico inválido. Comece uma nova conversa." }, { status: 400 });
  }

  const texto = String(corpo.texto ?? "").slice(0, 20_000);
  const notas = (Array.isArray(corpo.notas) ? corpo.notas : [])
    .slice(0, 10)
    .map((n) => String(n).slice(0, 6000))
    .filter((n) => n.startsWith("[Sistema]"));

  const anexos: Anexo[] = [];
  for (const bruto of (Array.isArray(corpo.anexos) ? corpo.anexos : []).slice(0, MAX_ANEXOS)) {
    const a = (bruto ?? {}) as Record<string, unknown>;
    const nome = String(a.nome ?? "arquivo").slice(0, 200);
    const tipo = String(a.tipo ?? "");
    if (typeof a.texto === "string") {
      if (a.texto.length > MAX_TEXTO_ANEXO) {
        return NextResponse.json({ error: `"${nome}" é grande demais. Envie um trecho menor da conversa.` }, { status: 400 });
      }
      anexos.push({ nome, tipo: "text/plain", texto: a.texto });
    } else if (typeof a.base64 === "string" && (TIPOS_IMAGEM.includes(tipo) || tipo === "application/pdf")) {
      anexos.push({ nome, tipo, base64: a.base64 });
    } else {
      return NextResponse.json({ error: `Tipo de arquivo não aceito: ${nome}.` }, { status: 400 });
    }
  }

  if (!texto.trim() && anexos.length === 0) return NextResponse.json({ error: "Escreva algo ou anexe um arquivo." }, { status: 400 });

  const db = await createClient();
  const cliente = new Anthropic();

  try {
    const { mensagem, arquivos } = await montarMensagem(cliente, { texto, anexos, notas });
    const resultado = await conversar(cliente, db, historico as Anthropic.Beta.Messages.BetaMessageParam[], mensagem);
    return NextResponse.json({ ...resultado, arquivos });
  } catch (e) {
    return NextResponse.json({ error: mensagemDeErro(e) }, { status: 502 });
  }
}

/** Apaga da Files API os anexos de uma conversa encerrada. */
export async function DELETE(request: NextRequest) {
  const guard = await requireStaff();
  if ("error" in guard) return guard.error;
  const corpo = (await request.json().catch(() => ({}))) as { arquivos?: unknown };
  const ids = (Array.isArray(corpo.arquivos) ? corpo.arquivos : [])
    .map(String)
    .filter((id) => /^file_[A-Za-z0-9]+$/.test(id))
    .slice(0, 100);
  const cliente = new Anthropic();
  await Promise.allSettled(ids.map((id) => cliente.files.delete(id)));
  return NextResponse.json({ ok: true });
}

function mensagemDeErro(e: unknown): string {
  console.error("[assistente]", e);
  if (e instanceof Anthropic.AuthenticationError) {
    return "A chave da API da Anthropic não está configurada ou é inválida (ANTHROPIC_API_KEY).";
  }
  if (e instanceof Anthropic.RateLimitError) return "Muitos pedidos seguidos. Espere um minuto e tente de novo.";
  if (e instanceof Anthropic.BadRequestError) {
    // Pode ser saldo da conta, arquivo ilegível ou conversa longa demais: mostra
    // o motivo que a API deu, que só a equipe vê.
    const detalhe = e.error && typeof e.error === "object" ? (e.error as { error?: { message?: string } }).error?.message : undefined;
    // A API não tem um tipo de erro próprio para falta de saldo; só a mensagem diz.
    if (detalhe && /credit balance/i.test(detalhe)) {
      return "A conta da Anthropic está sem créditos. Adicione em platform.claude.com → Settings → Billing e tente de novo.";
    }
    return detalhe
      ? `A API da Anthropic recusou o pedido: ${detalhe.slice(0, 300)}`
      : "A API da Anthropic recusou o pedido. Se a conversa estiver longa ou com arquivos grandes, comece uma nova conversa.";
  }
  if (e instanceof Anthropic.APIError) return "A IA está indisponível agora. Tente de novo em instantes.";
  if (e instanceof Error && /api key|apiKey|authToken/i.test(e.message)) {
    return "A chave da API da Anthropic não está configurada (ANTHROPIC_API_KEY).";
  }
  return "Não consegui falar com a IA agora. Tente de novo em instantes.";
}
