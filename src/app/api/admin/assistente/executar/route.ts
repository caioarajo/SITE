import { NextResponse, type NextRequest } from "next/server";
import { requireStaff } from "@/lib/supabase/admin-guard";
import { createClient } from "@/lib/supabase/server";
import { executarAcoes, validarAcoes } from "@/lib/assistente/acoes";
import type { Json } from "@/lib/database.types";

export const dynamic = "force-dynamic";

/** Grava uma proposta do assistente depois que alguém clicou em "Confirmar".
 * A lista é validada de novo aqui (não se confia no que veio do navegador) e
 * gravada com a sessão de quem confirmou, então o RLS vale como em qualquer tela. */
export async function POST(request: NextRequest) {
  const guard = await requireStaff();
  if ("error" in guard) return guard.error;

  const corpo = (await request.json().catch(() => null)) as { resumo?: unknown; acoes?: unknown } | null;
  const brutas = Array.isArray(corpo?.acoes) ? corpo.acoes : null;
  if (!brutas) return NextResponse.json({ error: "Pedido inválido." }, { status: 400 });

  // O cartão manda de volta as ações já validadas ({ tipo, ref, dados }).
  // Para validar de novo, elas voltam ao formato que a IA usa.
  const entrada = brutas.map((a) => {
    const acao = (a ?? {}) as { tipo?: unknown; ref?: unknown; dados?: Record<string, unknown> };
    return { ...(acao.dados ?? {}), tipo: acao.tipo, ref: acao.ref };
  });

  const db = await createClient();
  const validacao = await validarAcoes(db, entrada);
  if (!validacao.ok) return NextResponse.json({ error: validacao.erros.join(" ") }, { status: 400 });

  const resultados = await executarAcoes(db, guard.user.id, validacao.acoes);

  const { error } = await db.from("ai_actions").insert({
    user_id: guard.user.id,
    summary: String(corpo?.resumo ?? "").slice(0, 300) || null,
    actions: validacao.acoes.map(({ tipo, ref, dados }) => ({ tipo, ref, dados })) as unknown as Json,
    results: resultados as unknown as Json,
  });
  // Sem a migration 0020 o log não existe; a gravação em si já aconteceu.
  if (error) console.warn("[assistente] log não gravado:", error.message);

  return NextResponse.json({ resultados });
}
