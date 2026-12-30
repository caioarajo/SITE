import type { Metadata } from "next";
import Link from "next/link";
import { redirect } from "next/navigation";
import AccessGate from "@/components/site/AccessGate";
import { accessOf } from "@/lib/acesso";
import { getSiteSettings } from "@/lib/data";
import { currentAccount } from "@/lib/memorias/access";
import { eventSummaries } from "@/lib/memorias/server";
import { createClient } from "@/lib/supabase/server";
import { AccountShell, ChangePasswordForm } from "./AccountShell";
import "../memorias-app.css";

export const dynamic = "force-dynamic";

export const metadata: Metadata = { title: "Meus eventos | LP Memórias", robots: { index: false, follow: false } };

const formatDate = (iso: string | null) => (iso ? iso.split("-").reverse().join("/") : "Data a definir");

export default async function ContaPage() {
  const account = await currentAccount();
  if (!account) {
    const { data: { user } } = await (await createClient()).auth.getUser();
    if (!user) redirect("/lp-memorias/entrar");
    const [status, settings] = await Promise.all([accessOf(user.id, "memorias"), getSiteSettings()]);
    return (
      <AccountShell name={user.email ?? ""}>
        <main className="tl-auth tl-auth-inner">
          <div className="tl-auth-card">
            {/* Liberado sem cliente ativo: foi desativado em Clientes. */}
            <AccessGate service="memorias" status={status === "liberado" ? "recusado" : status} email={user.email ?? ""} whatsapp={settings.whatsapp} />
          </div>
        </main>
      </AccountShell>
    );
  }
  if (account.kind === "staff") redirect("/admin/memorias");

  if (account.client.must_change_password) {
    return (
      <AccountShell name={account.client.name}>
        <ChangePasswordForm />
      </AccountShell>
    );
  }

  const events = await eventSummaries(account.client.id);
  return (
    <AccountShell name={account.client.name}>
      <main className="tl-panel">
        <p className="tl-eyebrow">LP Memórias</p>
        <h1 className="tl-serif tl-list-title">Meus eventos</h1>
        <div className="tl-card">
          {events.length === 0 ? (
            <p className="tl-empty">Seu acesso está liberado, mas ainda não há evento vinculado. Fale com a equipe da LP pelo WhatsApp.</p>
          ) : (
            <ul className="tl-event-list" data-testid="client-events">
              {events.map((event) => (
                <li key={event.id}>
                  <Link href={`/lp-memorias/conta/${event.id}`}>
                    <strong>{event.title}</strong>
                    <span>
                      {formatDate(event.eventDate)} · {event.total} {event.total === 1 ? "publicação" : "publicações"}
                      {event.pending > 0 && ` · ${event.pending} ${event.pending === 1 ? "pendente" : "pendentes"}`}
                    </span>
                  </Link>
                </li>
              ))}
            </ul>
          )}
        </div>
      </main>
    </AccountShell>
  );
}
