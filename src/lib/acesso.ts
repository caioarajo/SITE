import type { SupabaseClient } from "@supabase/supabase-js";
import { createServiceRoleClient } from "@/lib/supabase/server";

// Liberação da LP Casar e da LP Memórias: a pessoa cria a conta e pede acesso,
// e o serviço só funciona depois que um administrador libera em /admin/acessos.

export type Service = "casar" | "memorias";
export type AccessStatus = "pendente" | "liberado" | "recusado";

export const isService = (value: unknown): value is Service => value === "casar" || value === "memorias";

// Mesmo modo local da LP Casar (só em `next dev`): sem Supabase, não há o que liberar.
const LOCAL_MODE = process.env.LP_CASAR_LOCAL === "1" && process.env.NODE_ENV !== "production";

// service_access ainda não está em database.types.ts: regenerar junto com as tabelas casar_*.
export const accessTable = () => (createServiceRoleClient() as unknown as SupabaseClient).from("service_access");

export async function accessOf(userId: string, service: Service): Promise<AccessStatus | null> {
  if (LOCAL_MODE) return "liberado";
  const { data, error } = await accessTable().select("status").eq("user_id", userId).eq("service", service).maybeSingle();
  if (error) throw new Error(error.message);
  return (data?.status as AccessStatus | undefined) ?? null;
}

export const isApproved = async (userId: string, service: Service) => (await accessOf(userId, service)) === "liberado";

/** Entre estes usuários, quais estão liberados no serviço. */
export async function approvedAmong(userIds: string[], service: Service): Promise<Set<string>> {
  if (LOCAL_MODE || !userIds.length) return new Set(userIds);
  const { data, error } = await accessTable().select("user_id").eq("service", service).eq("status", "liberado").in("user_id", userIds);
  if (error) throw new Error(error.message);
  return new Set((data ?? []).map((row) => row.user_id as string));
}

/** Pedidos aguardando decisão. Um erro aqui não pode derrubar o painel inteiro. */
export async function pendingCount() {
  const { count, error } = await accessTable().select("user_id", { count: "exact", head: true }).eq("status", "pendente");
  if (error) console.error("[acesso] pendentes:", error.message);
  return count ?? 0;
}
