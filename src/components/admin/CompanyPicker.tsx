"use client";

import { useCallback, useEffect, useState } from "react";
import { createClient } from "@/lib/supabase/client";
import type { CompanyRow } from "@/lib/types";

const CHAVE = "painel-empresa";

/**
 * Empresa escolhida no financeiro. Fica lembrada no navegador e vale para
 * todas as telas do módulo. O banco só devolve as empresas que a pessoa pode ver.
 */
export function useCompany() {
  const [companies, setCompanies] = useState<CompanyRow[]>([]);
  const [companyId, setCompanyId] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    let vivo = true;
    createClient()
      .from("companies")
      .select("*")
      .order("display_order")
      .then(({ data, error: falha }) => {
        if (!vivo) return;
        if (falha || !data?.length) {
          setError(falha?.message ?? "Nenhuma empresa liberada para o seu usuário.");
          return;
        }
        let salva: string | null = null;
        try {
          salva = localStorage.getItem(CHAVE);
        } catch {}
        setCompanies(data);
        setCompanyId(data.some((c) => c.id === salva) ? salva : data[0].id);
      });
    return () => {
      vivo = false;
    };
  }, []);

  const choose = useCallback((id: string) => {
    setCompanyId(id);
    try {
      localStorage.setItem(CHAVE, id);
    } catch {}
  }, []);

  return { companies, companyId, choose, error, name: companies.find((c) => c.id === companyId)?.name ?? "" };
}

export default function CompanyPicker({ state }: { state: ReturnType<typeof useCompany> }) {
  if (state.error) return <div className="login-error" style={{ marginBottom: 20 }}>{state.error}</div>;
  if (state.companies.length < 2) return null;
  return (
    <div className="company-picker" role="group" aria-label="Empresa">
      {state.companies.map((c) => (
        <button key={c.id} type="button" aria-pressed={c.id === state.companyId} onClick={() => state.choose(c.id)}>
          {c.name}
        </button>
      ))}
    </div>
  );
}
