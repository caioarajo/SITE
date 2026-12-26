import type { InvoiceRow, ReceivableRow } from "@/lib/types";

/** Data de hoje em Manaus (yyyy-mm-dd). `toISOString()` vira o dia às 20h de lá. */
export function hojeManaus(): string {
  return new Intl.DateTimeFormat("en-CA", { timeZone: "America/Manaus" }).format(new Date());
}

const centavos = (v: number) => Math.round(v * 100);

/** Aceita "2.800,00", "2800", "2.800" e "2800.50". Devolve null se não for um valor. */
export function lerValor(texto: string): number | null {
  const t = texto.replace(/R\$|\s/g, "");
  if (!/^[\d.,]+$/.test(t)) return null;
  const n = Number(t.includes(",") ? t.replace(/\./g, "").replace(",", ".") : t.replace(/\.(?=\d{3}(\.|$))/g, ""));
  return Number.isFinite(n) ? centavos(n) / 100 : null;
}

export function valorParaCampo(v: number): string {
  return v.toLocaleString("pt-BR", { minimumFractionDigits: 2, maximumFractionDigits: 2 });
}

/** Soma meses sem pular o fim do mês: 31/01 + 1 = 28/02. */
function somarMeses(data: string, meses: number): string {
  const [ano, mes, dia] = data.split("-").map(Number);
  const ultimo = new Date(Date.UTC(ano, mes + meses, 0)).getUTCDate();
  return new Date(Date.UTC(ano, mes - 1 + meses, Math.min(dia, ultimo))).toISOString().slice(0, 10);
}

/** Divide em parcelas mensais; a diferença de centavos fica na última. Sem data, não há vencimento. */
export function dividirParcelas(total: number, quantidade: number, primeiroVencimento: string) {
  const c = centavos(total);
  const base = Math.floor(c / quantidade);
  return Array.from({ length: quantidade }, (_, i) => ({
    amount: (i === quantidade - 1 ? c - base * (quantidade - 1) : base) / 100,
    due_date: primeiroVencimento ? somarMeses(primeiroVencimento, i) : null,
  }));
}

/** Conta sem vencimento nunca vence. */
export const venceu = (conta: { due_date: string | null }, hoje: string) => !!conta.due_date && conta.due_date < hoje;

export type SituacaoNota = "aberta" | "parcial" | "atrasado" | "pago" | "cancelado";

export const SITUACAO_LABEL: Record<SituacaoNota, string> = {
  aberta: "Em aberto",
  parcial: "Parcial",
  atrasado: "Vencida",
  pago: "Paga",
  cancelado: "Cancelada",
};

export function resumoNota(nota: InvoiceRow, parcelas: ReceivableRow[], hoje: string) {
  const aReceber = (centavos(nota.amount) - centavos(nota.withheld_amount)) / 100;
  const recebido =
    parcelas.filter((p) => p.status === "recebido").reduce((s, p) => s + centavos(p.amount), 0) / 100;
  const pendentes = parcelas.filter((p) => p.status === "pendente");
  let situacao: SituacaoNota = "aberta";
  if (nota.status === "cancelada") situacao = "cancelado";
  else if (recebido >= aReceber) situacao = "pago";
  else if (pendentes.some((p) => venceu(p, hoje))) situacao = "atrasado";
  else if (recebido > 0) situacao = "parcial";
  return { aReceber, recebido, pendentes, situacao };
}

/**
 * Lê os dados principais do XML de uma nota: NFS-e nacional, NFS-e municipal
 * (padrão ABRASF) ou NF-e/NFC-e. Devolve null se não reconhecer o arquivo.
 */
export function lerXmlNota(xml: string) {
  const doc = new DOMParser().parseFromString(xml, "application/xml");
  if (doc.getElementsByTagName("parsererror").length) return null;

  const achar = (caminho: string): string => {
    let nos: Element[] = [doc.documentElement];
    for (const [i, nome] of caminho.split("/").entries()) {
      nos = nos.flatMap((n) => [
        ...(i === 0 && n.localName === nome ? [n] : []),
        ...Array.from(n.getElementsByTagNameNS("*", nome)),
      ]);
    }
    return nos[0]?.textContent?.trim() ?? "";
  };
  const primeiro = (...caminhos: string[]) => caminhos.map(achar).find(Boolean) ?? "";

  const number = primeiro("infNFSe/nNFSe", "InfNfse/Numero", "infNFe/ide/nNF");
  const amount = Number(
    primeiro("infDPS/vServPrest/vServ", "InfNfse/Servico/ValorServicos", "InfNfse/ValorServicos", "infNFe/ICMSTot/vNF")
  );
  if (!number || !(amount > 0)) return null;

  const liquido = Number(primeiro("infNFSe/valores/vLiq", "InfNfse/ValorLiquidoNfse"));
  return {
    number,
    series: primeiro("infNFe/ide/serie"),
    issue_date: primeiro("infDPS/dhEmi", "infNFSe/dhProc", "InfNfse/DataEmissao", "infNFe/ide/dhEmi").slice(0, 10),
    customer_name: primeiro(
      "infDPS/toma/xNome",
      "InfNfse/TomadorServico/RazaoSocial",
      "InfNfse/Tomador/RazaoSocial",
      "infNFe/dest/xNome"
    ),
    amount,
    withheld_amount: liquido > 0 && liquido < amount ? (centavos(amount) - centavos(liquido)) / 100 : 0,
  };
}
