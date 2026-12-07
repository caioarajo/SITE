import type { SupabaseClient } from "@supabase/supabase-js";
import type { Database } from "@/lib/database.types";

/** Cliente Supabase da sessão de quem está usando o painel. O assistente lê e
 * grava sempre por ele, nunca pela service role: assim o RLS continua valendo e
 * a IA não consegue fazer nada que a própria pessoa não pudesse fazer. */
export type Db = SupabaseClient<Database>;

// Manaus não tem horário de verão: o fuso é sempre UTC-4.
export const FUSO = "America/Manaus";
export const OFFSET = "-04:00";

/** Data de hoje (AAAA-MM-DD) no horário de Manaus. */
export function hoje(agora = new Date()): string {
  return new Intl.DateTimeFormat("en-CA", { timeZone: FUSO, year: "numeric", month: "2-digit", day: "2-digit" }).format(agora);
}

export function somarDias(data: string, dias: number): string {
  const [a, m, d] = data.split("-").map(Number);
  return new Date(Date.UTC(a, m - 1, d + dias)).toISOString().slice(0, 10);
}

/** Início e fim de um dia de Manaus, como instantes para filtrar timestamptz. */
export function inicioDoDia(data: string): string {
  return `${data}T00:00:00${OFFSET}`;
}
export function fimDoDia(data: string): string {
  return `${data}T23:59:59${OFFSET}`;
}

/** "2026-12-06T18:30:00+00:00" → "2026-12-06 14:30" (Manaus). */
export function horaLocal(iso: string | null | undefined): string | null {
  if (!iso) return null;
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return null;
  const data = hoje(d);
  const hora = new Intl.DateTimeFormat("pt-BR", { timeZone: FUSO, hour: "2-digit", minute: "2-digit", hour12: false }).format(d);
  return `${data} ${hora}`;
}

/** Frase com o momento atual, enviada junto de cada mensagem para a IA saber
 * a que "amanhã" ou "sexta que vem" se referem. */
export function momentoAtual(agora = new Date()): string {
  const texto = new Intl.DateTimeFormat("pt-BR", {
    timeZone: FUSO,
    weekday: "long",
    day: "2-digit",
    month: "2-digit",
    year: "numeric",
    hour: "2-digit",
    minute: "2-digit",
    hour12: false,
  }).format(agora);
  return `Agora: ${texto} (horário de Manaus). Data de hoje: ${hoje(agora)}.`;
}

const DATA_RE = /^\d{4}-\d{2}-\d{2}$/;
const DATA_HORA_RE = /^(\d{4}-\d{2}-\d{2})[T ](\d{2}):(\d{2})(?::\d{2})?$/;

export function dataValida(valor: string): boolean {
  if (!DATA_RE.test(valor)) return false;
  const [a, m, d] = valor.split("-").map(Number);
  const dt = new Date(Date.UTC(a, m - 1, d));
  return dt.getUTCFullYear() === a && dt.getUTCMonth() === m - 1 && dt.getUTCDate() === d;
}

/** Aceita "AAAA-MM-DD" (dia inteiro) ou "AAAA-MM-DDTHH:mm" (horário de Manaus). */
export function lerDataHora(valor: string): { data: string; hora: string | null } | null {
  if (dataValida(valor)) return { data: valor, hora: null };
  const m = DATA_HORA_RE.exec(valor);
  if (!m || !dataValida(m[1])) return null;
  const h = Number(m[2]);
  const min = Number(m[3]);
  if (h > 23 || min > 59) return null;
  return { data: m[1], hora: `${m[2]}:${m[3]}` };
}

/** Converte o que lerDataHora aceita num timestamptz com o fuso de Manaus. */
export function paraTimestamp(valor: string): { iso: string; diaInteiro: boolean } | null {
  const lido = lerDataHora(valor);
  if (!lido) return null;
  if (!lido.hora) return { iso: `${lido.data}T09:00:00${OFFSET}`, diaInteiro: true };
  return { iso: `${lido.data}T${lido.hora}:00${OFFSET}`, diaInteiro: false };
}

export function dataBR(data: string | null | undefined): string {
  if (!data) return "";
  const [a, m, d] = data.slice(0, 10).split("-");
  return `${d}/${m}/${a}`;
}

export function dinheiro(valor: number | null | undefined): string {
  return new Intl.NumberFormat("pt-BR", { style: "currency", currency: "BRL" }).format(Number(valor ?? 0));
}

const UUID_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
export function ehUuid(valor: unknown): valor is string {
  return typeof valor === "string" && UUID_RE.test(valor);
}

/** A migration 0020 ainda não foi aplicada (tabela ou coluna inexistente).
 * Os recursos novos degradam com uma mensagem clara em vez de quebrar. */
export function faltaMigration(erro: { code?: string; message?: string } | null | undefined): boolean {
  if (!erro) return false;
  return ["42P01", "42703", "PGRST204", "PGRST205"].includes(erro.code ?? "");
}

export const AVISO_MIGRATION =
  "Este recurso precisa da migration supabase/migrations/0020_assistente_ia.sql aplicada no Supabase.";

/** Termo de busca seguro para os filtros `or(...)` do PostgREST, onde vírgula
 * e parênteses têm significado. */
export function termoBusca(termo: unknown): string {
  return String(termo ?? "")
    .replace(/[,()%*\\"]/g, " ")
    .replace(/\s+/g, " ")
    .trim()
    .slice(0, 80);
}
