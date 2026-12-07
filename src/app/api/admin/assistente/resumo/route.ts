import { NextResponse } from "next/server";
import { requireStaff } from "@/lib/supabase/admin-guard";
import { createClient } from "@/lib/supabase/server";
import { resumoDoDia } from "@/lib/assistente/consultas";

export const dynamic = "force-dynamic";

/** Resumo do dia mostrado ao abrir o assistente. Sai direto do banco, sem IA
 * (e sem custo de API). */
export async function GET() {
  const guard = await requireStaff();
  if ("error" in guard) return guard.error;
  try {
    return NextResponse.json(await resumoDoDia(await createClient()));
  } catch (e) {
    console.error("[assistente] resumo", e);
    return NextResponse.json({ error: "Não consegui montar o resumo de hoje." }, { status: 500 });
  }
}
