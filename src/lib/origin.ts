import type { NextRequest } from "next/server";

/**
 * Endereço público do site (ex.: https://lpcerimonial.com.br). Fora da Vercel, atrás do
 * nginx, `nextUrl.origin` devolve http://localhost; os cabeçalhos do proxy trazem o real.
 */
export function publicOrigin(request: NextRequest) {
  const host = request.headers.get("x-forwarded-host");
  if (!host) return request.nextUrl.origin;
  return `${request.headers.get("x-forwarded-proto") ?? "https"}://${host}`;
}
