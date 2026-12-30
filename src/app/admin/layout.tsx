import { pendingCount } from "@/lib/acesso";
import { createClient } from "@/lib/supabase/server";
import AdminSidebar from "@/components/admin/AdminSidebar";
import AssistantPanel from "@/components/admin/AssistantPanel";
import IconSprite from "@/components/site/IconSprite";
import type { UserRole } from "@/lib/types";

export default async function AdminLayout({ children }: { children: React.ReactNode }) {
  const supabase = await createClient();
  const {
    data: { user },
  } = await supabase.auth.getUser();

  // O middleware já bloqueia /admin/* sem sessão, mas página de login
  // não tem sidebar — então ela usa este mesmo layout sem o "shell".
  if (!user) {
    return <>{children}</>;
  }

  const { data: profile } = await supabase.from("profiles").select("role").eq("id", user.id).single();
  const role = (profile?.role as UserRole) ?? "usuario_avancado";
  // O assistente grava em clientes, eventos e financeiro: só para a equipe.
  const isStaff = profile?.role === "admin" || profile?.role === "usuario_avancado";
  // O assistente usa a API paga da Anthropic: só aparece quando alguém liga de propósito
  // (ASSISTENTE_PAINEL=ligado) e a chave existe. Hoje o uso é pela assinatura, via Claude Code.
  const assistenteLigado = isStaff && process.env.ASSISTENTE_PAINEL === "ligado" && Boolean(process.env.ANTHROPIC_API_KEY);

  return (
    <div className="admin-shell">
      <IconSprite />
      <AdminSidebar userEmail={user.email ?? ""} role={role} pendingAccess={profile?.role === "admin" ? await pendingCount() : 0} />
      <main className="admin-main">{children}</main>
      {assistenteLigado && <AssistantPanel />}
    </div>
  );
}
