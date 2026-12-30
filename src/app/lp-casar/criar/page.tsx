import type { Metadata } from "next";
import { redirect } from "next/navigation";
import CasarGate from "@/components/casar/CasarGate";
import Wizard from "@/components/casar/Wizard";
import { accessOf } from "@/lib/acesso";
import { currentUser } from "@/lib/casar/auth";
import { siteByOwner } from "@/lib/casar/store";
import { getSiteSettings } from "@/lib/data";
import "../lp-casar.css";

export const dynamic = "force-dynamic";

export const metadata: Metadata = { title: "Criar site | LP Casar", robots: { index: false, follow: false } };

export default async function CriarPage() {
  const user = await currentUser();
  if (!user) redirect("/lp-casar/entrar?modo=criar");
  const status = await accessOf(user.id, "casar");
  if (status !== "liberado") return <CasarGate status={status} email={user.email} whatsapp={(await getSiteSettings()).whatsapp} />;
  if (await siteByOwner(user.id)) redirect("/lp-casar/painel");
  return <Wizard />;
}
