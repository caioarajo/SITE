type AccessRequest = { service: string; name: string; email: string; phone: string; event_date: string | null; note: string };

/** Avisa a equipe que há um cadastro esperando liberação. Sem as variáveis, não envia nada. */
export async function notifyAccessRequest(request: AccessRequest, origin: string) {
  const key = process.env.RESEND_API_KEY;
  const to = process.env.ACCESS_NOTIFY_TO;
  if (!key || !to) return;
  const service = request.service === "casar" ? "LP Casar" : "LP Memórias";
  try {
    const res = await fetch("https://api.resend.com/emails", {
      method: "POST",
      headers: { Authorization: `Bearer ${key}`, "Content-Type": "application/json" },
      body: JSON.stringify({
        from: process.env.ACCESS_NOTIFY_FROM ?? "Site LP <onboarding@resend.dev>",
        to,
        reply_to: request.email || undefined,
        subject: `Novo cadastro na ${service}: ${request.name.replace(/\s+/g, " ")}`,
        text: [
          `${request.name} pediu acesso à ${service}.`,
          "",
          `E-mail: ${request.email}`,
          `WhatsApp: ${request.phone}`,
          `Data do evento: ${request.event_date ? request.event_date.split("-").reverse().join("/") : "não informada"}`,
          ...(request.note ? [`Mensagem: ${request.note}`] : []),
          "",
          `Para liberar ou recusar: ${origin}/admin/acessos`,
        ].join("\n"),
      }),
      signal: AbortSignal.timeout(15_000),
    });
    if (!res.ok) console.error("[acesso] e-mail:", res.status);
  } catch (err) {
    // O pedido já está salvo e aparece no painel: a falha do aviso só vai para o log.
    console.error("[acesso] e-mail:", (err as Error).message);
  }
}
