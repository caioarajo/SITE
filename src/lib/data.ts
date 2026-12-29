import { createClient } from "@/lib/supabase/server";
import type { ServiceRow, PortfolioItemRow, PortfolioCategoryRow, TestimonialRow, FaqRow } from "@/lib/types";

/**
 * Funções usadas pela home (Server Component) para buscar o conteúdo do
 * Supabase. Cada uma devolve um array vazio (em vez de quebrar a página)
 * se o Supabase ainda não estiver configurado — assim o site continua no
 * ar mesmo antes do banco estar pronto.
 */

/**
 * O Supabase às vezes recusa uma consulta por um instante ("JWT issued at future").
 * Quem abrisse o site nessa hora ficaria sem serviços, fotos e perguntas: por isso
 * tenta de novo antes de desistir. O sinal próprio de cada tentativa é
 * necessário: sem ele, o Next repete a resposta com erro em vez de consultar outra vez.
 */
async function withRetry<T extends { error: unknown }>(query: (signal: AbortSignal) => PromiseLike<T>): Promise<T> {
  let result = await query(new AbortController().signal);
  for (const wait of [400, 1200]) {
    if (!result.error) break;
    await new Promise((resolve) => setTimeout(resolve, wait));
    result = await query(new AbortController().signal);
  }
  return result;
}

export async function getServices(): Promise<ServiceRow[]> {
  const supabase = await createClient();
  const { data, error } = await withRetry((signal) =>
    supabase
      .from("services")
      .select("*")
      .eq("is_published", true)
      .order("display_order", { ascending: true })
      .abortSignal(signal)
  );

  if (error) {
    console.error("[getServices]", error.message);
    return [];
  }
  return data ?? [];
}

export async function getPortfolioItems(): Promise<PortfolioItemRow[]> {
  const supabase = await createClient();
  const { data, error } = await withRetry((signal) =>
    supabase
      .from("portfolio_items")
      .select("*")
      .eq("is_published", true)
      .order("display_order", { ascending: true })
      .abortSignal(signal)
  );

  if (error) {
    console.error("[getPortfolioItems]", error.message);
    return [];
  }
  return (data as PortfolioItemRow[] | null) ?? [];
}

export async function getPortfolioCategories(): Promise<PortfolioCategoryRow[]> {
  const supabase = await createClient();
  const { data, error } = await withRetry((signal) =>
    supabase
      .from("portfolio_categories")
      .select("*")
      .order("display_order", { ascending: true })
      .abortSignal(signal)
  );

  if (error) {
    console.error("[getPortfolioCategories]", error.message);
    return [];
  }
  return (data as PortfolioCategoryRow[] | null) ?? [];
}

export async function getTestimonials(): Promise<TestimonialRow[]> {
  const supabase = await createClient();
  const { data, error } = await withRetry((signal) =>
    supabase
      .from("testimonials")
      .select("*")
      .eq("is_published", true)
      .order("display_order", { ascending: true })
      .abortSignal(signal)
  );

  if (error) {
    console.error("[getTestimonials]", error.message);
    return [];
  }
  return data ?? [];
}

export async function getFaqs(): Promise<FaqRow[]> {
  const supabase = await createClient();
  const { data, error } = await withRetry((signal) =>
    supabase
      .from("faqs")
      .select("*")
      .eq("is_published", true)
      .order("display_order", { ascending: true })
      .abortSignal(signal)
  );

  if (error) {
    console.error("[getFaqs]", error.message);
    return [];
  }
  return data ?? [];
}

/** Um caractere invisível no número (BOM, espaço colado) faz o wa.me responder 404. */
const onlyDigits = (value: string) => value.replace(/\D/g, "") || "5592992662890";

export async function getSiteSettings(): Promise<Record<string, string>> {
  const supabase = await createClient();
  const { data, error } = await withRetry((signal) => supabase.from("site_settings").select("*").abortSignal(signal));

  const fallback = {
    phone: "92 99266-2890",
    whatsapp: process.env.NEXT_PUBLIC_WHATSAPP_NUMBER ?? "5592992662890",
    email: "liapontesa@gmail.com",
    instagram: "@lpcerimonial_",
    contact_photo_url: "/images/lia-contact.jpg",
    contact_photo_focal_x: "",
    contact_photo_focal_y: "",
  };

  if (error || !data) {
    if (error) console.error("[getSiteSettings]", error.message);
    return { ...fallback, whatsapp: onlyDigits(fallback.whatsapp) };
  }

  const settings = { ...fallback };
  for (const row of data) {
    if (row.value) settings[row.key as keyof typeof settings] = row.value;
  }
  settings.whatsapp = onlyDigits(settings.whatsapp);
  return settings;
}
