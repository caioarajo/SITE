"use client";

import { useState } from "react";
import AdminTabs from "@/components/admin/AdminTabs";
import GeneralDashboard from "@/components/admin/dashboards/GeneralDashboard";
import CrmDashboard from "@/components/admin/dashboards/CrmDashboard";
import CadastrosDashboard from "@/components/admin/dashboards/CadastrosDashboard";
import FinanceiroDashboard from "@/components/admin/dashboards/FinanceiroDashboard";
import CompanyPicker, { useCompany } from "@/components/admin/CompanyPicker";
import type {
  LeadRow,
  ClientRow,
  EventRow,
  StaffRow,
  SupplierRow,
  ProductRow,
  OpportunityRow,
  PayableRow,
  ReceivableRow,
  GuestRow,
} from "@/lib/types";

/** Só as contas da empresa escolhida: os valores das empresas nunca se somam. */
function FinanceiroPorEmpresa({ payable, receivable }: { payable: PayableRow[]; receivable: ReceivableRow[] }) {
  const empresa = useCompany();
  return (
    <>
      <CompanyPicker state={empresa} />
      {empresa.companyId && (
        <FinanceiroDashboard
          key={empresa.companyId}
          payable={payable.filter((p) => p.company_id === empresa.companyId)}
          receivable={receivable.filter((r) => r.company_id === empresa.companyId)}
        />
      )}
    </>
  );
}

const TABS = [
  { id: "geral", label: "Geral" },
  { id: "crm", label: "CRM" },
  { id: "cadastros", label: "Cadastros" },
  { id: "financeiro", label: "Financeiro" },
];

export default function AdminDashboardTabs({
  leads,
  clients,
  events,
  staff,
  suppliers,
  products,
  opportunities,
  payable,
  receivable,
  guests,
}: {
  leads: LeadRow[];
  clients: ClientRow[];
  events: EventRow[];
  staff: StaffRow[];
  suppliers: SupplierRow[];
  products: ProductRow[];
  opportunities: OpportunityRow[];
  payable: PayableRow[];
  receivable: ReceivableRow[];
  guests: GuestRow[];
}) {
  const [active, setActive] = useState("geral");

  return (
    <AdminTabs tabs={TABS} active={active} onChange={setActive}>
      {active === "geral" && (
        <GeneralDashboard
          leads={leads}
          clients={clients}
          events={events}
          opportunities={opportunities}
          payable={payable.filter((p) => p.company_id === "lp")}
          receivable={receivable.filter((r) => r.company_id === "lp")}
        />
      )}
      {active === "crm" && <CrmDashboard opportunities={opportunities} />}
      {active === "cadastros" && (
        <CadastrosDashboard events={events} staff={staff} suppliers={suppliers} products={products} guests={guests} />
      )}
      {active === "financeiro" && <FinanceiroPorEmpresa payable={payable} receivable={receivable} />}
    </AdminTabs>
  );
}
