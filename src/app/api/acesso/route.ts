import { after, NextResponse, type NextRequest } from "next/server";
import { accessTable, isService } from "@/lib/acesso";
import { notifyAccessRequest } from "@/lib/acessoAviso";
import { publicOrigin } from "@/lib/origin";
import { createClient, createServiceRoleClient } from "@/lib/supabase/server";

export const dynamic = "force-dynamic";

const text = (value: unknown, max: number) => String(value ?? "").trim().slice(0, max);

/** Pedido de acesso à LP Casar ou à LP Memórias. Sempre nasce pendente: quem libera é o admin. */
export async function POST(request: NextRequest) {
  const supabase = await createClient();
  const { data: { user } } = await supabase.auth.getUser();
  if (!user) return NextResponse.json({ error: "Faça login para continuar." }, { status: 401 });

  const body = (await request.json().catch(() => ({}))) as Record<string, unknown>;
  if (!isService(body.service)) return NextResponse.json({ error: "Serviço inválido." }, { status: 400 });
  const name = text(body.name, 120);
  const phone = text(body.phone, 40);
  if (!name) return NextResponse.json({ error: "Informe o nome." }, { status: 400 });
  if (phone.replace(/\D/g, "").length < 10) return NextResponse.json({ error: "Informe o WhatsApp com DDD." }, { status: 400 });

  // Conta da equipe não vira cliente da LP Memórias: lá, redefinir senha e excluir agem sobre a conta.
  if (body.service === "memorias") {
    const { data: profile } = await createServiceRoleClient().from("profiles").select("id").eq("id", user.id).maybeSingle();
    if (profile) return NextResponse.json({ error: "Esta conta é da equipe do site. Cadastre-se com outro e-mail." }, { status: 409 });
  }

  const eventDate = String(body.eventDate ?? "");
  // Pedido repetido não altera o que já existe: assim ninguém desfaz uma recusa sozinho.
  const { data: created, error } = await accessTable().upsert(
    {
      user_id: user.id,
      service: body.service,
      name,
      phone,
      email: user.email ?? "",
      event_date: /^\d{4}-\d{2}-\d{2}$/.test(eventDate) ? eventDate : null,
      note: text(body.note, 1000),
    },
    { onConflict: "user_id,service", ignoreDuplicates: true },
  ).select("service, name, email, phone, event_date, note");
  if (error) {
    console.error("[acesso] pedido:", error.message);
    return NextResponse.json({ error: "Não foi possível enviar o pedido. Confira os dados e tente de novo." }, { status: 500 });
  }
  // Só o pedido novo avisa, e depois da resposta: quem se cadastra não espera o e-mail.
  const novo = created?.[0];
  if (novo) {
    const origin = publicOrigin(request);
    after(() => notifyAccessRequest(novo, origin));
  }
  return NextResponse.json({ ok: true });
}
