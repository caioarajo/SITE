import { NextResponse, type NextRequest } from "next/server";
import { accessTable, isService } from "@/lib/acesso";
import { requireAdmin } from "@/lib/supabase/admin-guard";

export const dynamic = "force-dynamic";

export async function GET() {
  const guard = await requireAdmin();
  if ("error" in guard) return guard.error;
  const { data, error } = await accessTable()
    .select("user_id, service, status, name, email, phone, event_date, note, created_at")
    .order("created_at", { ascending: false })
    .limit(500);
  if (error) return NextResponse.json({ error: "Não foi possível carregar os pedidos." }, { status: 500 });
  return NextResponse.json({ requests: data });
}

export async function POST(request: NextRequest) {
  const guard = await requireAdmin();
  if ("error" in guard) return guard.error;
  const { serviceClient, user } = guard;

  const body = (await request.json().catch(() => ({}))) as { userId?: string; service?: string; approve?: boolean };
  if (!isService(body.service) || typeof body.approve !== "boolean") return NextResponse.json({ error: "Pedido inválido." }, { status: 400 });
  const { data: access } = await accessTable().select("*").eq("user_id", String(body.userId ?? "")).eq("service", body.service).maybeSingle();
  if (!access) return NextResponse.json({ error: "Pedido não encontrado." }, { status: 404 });

  // Na LP Memórias, quem está liberado é cliente: aparece em Clientes, para vincular ao evento.
  if (body.service === "memorias") {
    const id = access.user_id as string;
    const { data: client } = await serviceClient.from("memorias_clients").select("id").eq("id", id).maybeSingle();
    if (body.approve) {
      const { data: profile } = await serviceClient.from("profiles").select("id").eq("id", id).maybeSingle();
      if (profile) return NextResponse.json({ error: "Esta conta é da equipe do site e não pode ser cliente." }, { status: 409 });
      // "Desativar", em Clientes, também bloqueia o login: liberar desfaz os dois.
      await serviceClient.auth.admin.updateUserById(id, { ban_duration: "none" });
    }
    const { error } = client
      ? await serviceClient.from("memorias_clients").update({ is_active: body.approve }).eq("id", id)
      : body.approve
        ? await serviceClient.from("memorias_clients").insert({
            id,
            name: access.name,
            email: access.email,
            phone: access.phone,
            notes: access.note,
            must_change_password: false,
            created_by: user.id,
          })
        : { error: null };
    if (error) return NextResponse.json({ error: "Não foi possível alterar o acesso." }, { status: 500 });
  }

  const { error } = await accessTable()
    .update({ status: body.approve ? "liberado" : "recusado", decided_at: new Date().toISOString(), decided_by: user.id })
    .eq("user_id", access.user_id)
    .eq("service", body.service);
  if (error) return NextResponse.json({ error: "Não foi possível alterar o acesso." }, { status: 500 });
  return NextResponse.json({ ok: true });
}
