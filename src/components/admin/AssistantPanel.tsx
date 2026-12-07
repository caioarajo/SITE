"use client";

import { Fragment, useCallback, useEffect, useRef, useState, type ReactNode } from "react";
import Link from "next/link";
import { createPortal } from "react-dom";
import type { AcaoValidada, ResultadoAcao } from "@/lib/assistente/acoes";
import type { ResumoDoDia } from "@/lib/assistente/consultas";

// ---------------------------------------------------------------------------
// Tipos

type Proposta = { id: string; resumo: string; acoes: AcaoValidada[]; avisos: string[] };

type Item =
  | { tipo: "usuario"; texto: string; anexos: string[] }
  | { tipo: "assistente"; texto: string }
  | { tipo: "erro"; texto: string }
  | { tipo: "proposta"; proposta: Proposta; estado: "pendente" | "gravando" | "feita" | "recusada"; resultados?: ResultadoAcao[] };

type AnexoPronto = { nome: string; tipo: string; base64?: string; texto?: string; tamanho: number };

type Estado = { historico: unknown[]; itens: Item[]; notas: string[]; arquivos: string[] };

const CHAVE = "lp-assistente-v1";
const VAZIO: Estado = { historico: [], itens: [], notas: [], arquivos: [] };
// A Vercel recusa corpos acima de ~4,5 MB; o histórico também viaja junto.
const LIMITE_ENVIO = 4_000_000;
const MAX_PDF = 3_000_000;
const MAX_TEXTO = 300_000;

const SUGESTOES = [
  { rotulo: "O que tenho hoje?", texto: "O que tenho hoje e nesta semana?" },
  { rotulo: "A receber este mês", texto: "Quanto tenho a receber este mês e o que está vencido?" },
  { rotulo: "Pendências dos eventos", texto: "O que está faltando nos eventos dos próximos 90 dias?" },
  { rotulo: "Importar conversa", texto: "Segue a conversa de um possível cliente (WhatsApp/Instagram). Cadastre a oportunidade e sugira uma resposta:\n\n" },
];

// ---------------------------------------------------------------------------
// Utilitários

function lerEstado(): Estado {
  try {
    const bruto = sessionStorage.getItem(CHAVE);
    return bruto ? { ...VAZIO, ...(JSON.parse(bruto) as Estado) } : VAZIO;
  } catch {
    return VAZIO;
  }
}

function paraBase64(buffer: ArrayBuffer): string {
  const bytes = new Uint8Array(buffer);
  let binario = "";
  for (let i = 0; i < bytes.length; i += 0x8000) binario += String.fromCharCode(...bytes.subarray(i, i + 0x8000));
  return btoa(binario);
}

/** Reduz fotos e prints para no máximo 1600 px e JPEG: a IA lê bem e o envio fica leve. */
async function prepararImagem(arquivo: File): Promise<AnexoPronto> {
  const bitmap = await createImageBitmap(arquivo);
  const escala = Math.min(1, 1600 / Math.max(bitmap.width, bitmap.height));
  const canvas = document.createElement("canvas");
  canvas.width = Math.round(bitmap.width * escala);
  canvas.height = Math.round(bitmap.height * escala);
  const ctx = canvas.getContext("2d")!;
  ctx.fillStyle = "#fff";
  ctx.fillRect(0, 0, canvas.width, canvas.height);
  ctx.drawImage(bitmap, 0, 0, canvas.width, canvas.height);
  bitmap.close();
  const blob = await new Promise<Blob>((ok, falha) => canvas.toBlob((b) => (b ? ok(b) : falha(new Error("imagem"))), "image/jpeg", 0.85));
  const base64 = paraBase64(await blob.arrayBuffer());
  const nome = arquivo.name.replace(/\.[^.]+$/, "") + ".jpg";
  return { nome: nome || "imagem.jpg", tipo: "image/jpeg", base64, tamanho: base64.length };
}

async function prepararAnexo(arquivo: File): Promise<AnexoPronto> {
  const nome = arquivo.name || "arquivo";
  if (arquivo.type.startsWith("image/")) {
    try {
      return await prepararImagem(arquivo);
    } catch {
      throw new Error(`Não consegui abrir a imagem "${nome}". Se for HEIC, salve como JPG e tente de novo.`);
    }
  }
  if (arquivo.type === "application/pdf" || /\.pdf$/i.test(nome)) {
    if (arquivo.size > MAX_PDF) throw new Error(`"${nome}" tem mais de 3 MB. Envie só as páginas que interessam.`);
    const base64 = paraBase64(await arquivo.arrayBuffer());
    return { nome, tipo: "application/pdf", base64, tamanho: base64.length };
  }
  if (arquivo.type.startsWith("text/") || /\.(txt|csv)$/i.test(nome)) {
    const texto = await arquivo.text();
    if (texto.length > MAX_TEXTO) throw new Error(`"${nome}" é grande demais. Exporte a conversa sem mídia ou envie só o trecho que interessa.`);
    return { nome, tipo: "text/plain", texto, tamanho: texto.length };
  }
  if (/\.zip$/i.test(nome)) throw new Error("Exporte a conversa do WhatsApp \"sem mídia\" e envie o arquivo .txt.");
  throw new Error(`Tipo de arquivo não aceito: "${nome}". Use foto, print, PDF ou .txt.`);
}

/** Markdown mínimo da resposta: parágrafos, listas com "- " e **negrito**. */
function TextoFormatado({ texto }: { texto: string }) {
  const negrito = (linha: string): ReactNode[] =>
    linha.split(/(\*\*[^*]+\*\*)/g).map((parte, i) =>
      parte.startsWith("**") && parte.endsWith("**") ? <strong key={i}>{parte.slice(2, -2)}</strong> : <Fragment key={i}>{parte}</Fragment>
    );
  const blocos = texto.split(/\n{2,}/);
  return (
    <>
      {blocos.map((bloco, i) => {
        const linhas = bloco.split("\n");
        if (linhas.every((l) => /^\s*[-•*]\s+/.test(l))) {
          return (
            <ul key={i}>
              {linhas.map((l, j) => (
                <li key={j}>{negrito(l.replace(/^\s*[-•*]\s+/, ""))}</li>
              ))}
            </ul>
          );
        }
        return (
          <p key={i}>
            {linhas.map((l, j) => (
              <Fragment key={j}>
                {j > 0 && <br />}
                {negrito(l)}
              </Fragment>
            ))}
          </p>
        );
      })}
    </>
  );
}

const real = (v: number) => new Intl.NumberFormat("pt-BR", { style: "currency", currency: "BRL" }).format(v);
const dataBR = (d: string | null) => (d ? `${d.slice(8, 10)}/${d.slice(5, 7)}` : "");

// ---------------------------------------------------------------------------
// Reconhecimento de voz do navegador (Chrome, Edge, Safari). Sem custo e sem
// enviar áudio para fora: o texto ditado cai na caixa para revisar antes.

type Reconhecedor = {
  lang: string;
  continuous: boolean;
  interimResults: boolean;
  start(): void;
  stop(): void;
  onresult: ((e: { resultIndex: number; results: ArrayLike<ArrayLike<{ transcript: string }> & { isFinal: boolean }> }) => void) | null;
  onend: (() => void) | null;
  onerror: ((e: { error?: string }) => void) | null;
};

function criarReconhecedor(): Reconhecedor | null {
  if (typeof window === "undefined") return null;
  const w = window as unknown as { SpeechRecognition?: new () => Reconhecedor; webkitSpeechRecognition?: new () => Reconhecedor };
  const Classe = w.SpeechRecognition ?? w.webkitSpeechRecognition;
  return Classe ? new Classe() : null;
}

// ---------------------------------------------------------------------------
// Voz do assistente: a síntese de fala do próprio aparelho (Android, iPhone,
// Chrome/Edge no computador). Grátis e sem enviar o texto a outro serviço.

const CHAVE_VOZ = "lp-assistente-voz";

/** Tira a formatação que a voz leria em voz alta ("asterisco", "traço"). */
function textoParaFala(texto: string): string {
  return (
    texto
      .replace(/\*\*/g, "")
      .replace(/^\s*[-•*]\s+/gm, "")
      .replace(/https?:\/\/\S+/g, "")
      .replace(/\s*[·|]\s*/g, ", ")
      .replace(/[\u{1F300}-\u{1FAFF}\u{2600}-\u{27BF}]/gu, "")
      // Cada linha (item de lista, título) termina com ponto, para a voz fazer a pausa.
      .split("\n")
      .map((linha) => linha.trim())
      .filter(Boolean)
      .map((linha) => (/[.!?:;,]$/.test(linha) ? linha : `${linha}.`))
      .join("\n")
  );
}

/** Frases curtas: o Chrome interrompe falas longas no meio. */
function dividirEmFrases(texto: string): string[] {
  const frases = texto.split(/(?<=[.!?;:])\s+|\n+/).map((f) => f.trim()).filter(Boolean);
  const partes: string[] = [];
  for (const frase of frases) {
    const ultima = partes[partes.length - 1];
    if (ultima && ultima.length + frase.length < 180) partes[partes.length - 1] = `${ultima} ${frase}`;
    else partes.push(frase);
  }
  return partes;
}

/** Prefere as vozes mais naturais em português do Brasil, quando o aparelho tem. */
function escolherVoz(): SpeechSynthesisVoice | null {
  const todas = window.speechSynthesis.getVoices();
  const br = todas.filter((v) => v.lang.replace("_", "-").toLowerCase().startsWith("pt-br"));
  for (const preferida of [/natural|online/i, /google/i, /francisca|luciana|thalita|camila|vitoria/i]) {
    const voz = br.find((v) => preferida.test(v.name));
    if (voz) return voz;
  }
  return br[0] ?? todas.find((v) => v.lang.toLowerCase().startsWith("pt")) ?? null;
}

// ---------------------------------------------------------------------------

export default function AssistantPanel() {
  const [aberto, setAberto] = useState(false);
  const [estado, setEstado] = useState<Estado>(VAZIO);
  const [carregado, setCarregado] = useState(false);
  const [texto, setTexto] = useState("");
  const [anexos, setAnexos] = useState<AnexoPronto[]>([]);
  const [enviando, setEnviando] = useState(false);
  const [aviso, setAviso] = useState<string | null>(null);
  const [resumo, setResumo] = useState<ResumoDoDia | null>(null);
  const [resumoErro, setResumoErro] = useState(false);
  const [ouvindo, setOuvindo] = useState(false);
  const [temVoz, setTemVoz] = useState(false);

  const fimRef = useRef<HTMLDivElement>(null);
  const caixaRef = useRef<HTMLTextAreaElement>(null);
  const arquivoRef = useRef<HTMLInputElement>(null);
  const vozRef = useRef<Reconhecedor | null>(null);

  // Voz (leitura em voz alta) e modo conversa.
  const [temFala, setTemFala] = useState(false);
  const [vozLigada, setVozLigada] = useState(false);
  const [conversa, setConversa] = useState(false);
  const [falando, setFalando] = useState(false);
  // Refs: a fala e o microfone terminam em callbacks que não enxergam o estado novo.
  const vozLigadaRef = useRef(false);
  const conversaRef = useRef(false);
  const falaIdRef = useRef(0);
  const enviarRef = useRef<(texto: string) => void>(() => {});

  // Restaura a conversa da aba (some ao fechar o navegador).
  useEffect(() => {
    setEstado(lerEstado());
    setCarregado(true);
    setTemVoz(Boolean(criarReconhecedor()));
    const fala = typeof window !== "undefined" && "speechSynthesis" in window;
    setTemFala(fala);
    if (fala) {
      // As vozes carregam depois da página em alguns navegadores.
      window.speechSynthesis.getVoices();
      const ligada = localStorage.getItem(CHAVE_VOZ) === "1";
      setVozLigada(ligada);
      vozLigadaRef.current = ligada;
    }
  }, []);
  useEffect(() => {
    if (!carregado) return;
    try {
      sessionStorage.setItem(CHAVE, JSON.stringify(estado));
    } catch {
      // Sem espaço: a conversa só não sobrevive a um recarregamento.
    }
  }, [estado, carregado]);

  useEffect(() => {
    if (aberto) fimRef.current?.scrollIntoView({ block: "end" });
  }, [aberto, estado.itens.length, enviando]);

  const carregarResumo = useCallback(async () => {
    setResumoErro(false);
    try {
      const r = await fetch("/api/admin/assistente/resumo");
      if (!r.ok) throw new Error();
      setResumo((await r.json()) as ResumoDoDia);
    } catch {
      setResumoErro(true);
    }
  }, []);

  useEffect(() => {
    if (aberto && !resumo && !resumoErro) carregarResumo();
  }, [aberto, resumo, resumoErro, carregarResumo]);

  useEffect(() => {
    if (!aberto) return;
    const fechar = (e: KeyboardEvent) => e.key === "Escape" && setAberto(false);
    window.addEventListener("keydown", fechar);
    setTimeout(() => caixaRef.current?.focus(), 50);
    return () => window.removeEventListener("keydown", fechar);
  }, [aberto]);

  // Fechou o painel: para de falar, de ouvir e sai do modo conversa.
  useEffect(() => {
    if (aberto) return;
    conversaRef.current = false;
    setConversa(false);
    vozRef.current?.stop();
    if (typeof window !== "undefined" && "speechSynthesis" in window) {
      falaIdRef.current++;
      window.speechSynthesis.cancel();
      setFalando(false);
    }
  }, [aberto]);

  // O modo conversa envia o que foi dito a partir de um callback do microfone.
  useEffect(() => {
    enviarRef.current = (t: string) => {
      enviar(t);
    };
  });

  // -------------------------------------------------------------------------

  async function adicionarArquivos(lista: FileList | File[]) {
    setAviso(null);
    const novos: AnexoPronto[] = [];
    for (const arquivo of Array.from(lista)) {
      if (anexos.length + novos.length >= 5) {
        setAviso("No máximo 5 arquivos por mensagem.");
        break;
      }
      try {
        novos.push(await prepararAnexo(arquivo));
      } catch (e) {
        setAviso(e instanceof Error ? e.message : "Não consegui ler o arquivo.");
      }
    }
    if (novos.length) setAnexos((a) => [...a, ...novos]);
  }

  async function enviar(textoEnviado = texto) {
    const conteudo = textoEnviado.trim();
    if ((!conteudo && anexos.length === 0) || enviando) return;
    const tamanho = JSON.stringify(estado.historico).length + anexos.reduce((t, a) => t + a.tamanho, 0);
    if (tamanho > LIMITE_ENVIO) {
      setAviso("Ficou pesado demais para enviar. Tire algum anexo ou comece uma nova conversa.");
      return;
    }

    setAviso(null);
    pararFala();
    setEnviando(true);
    const anexosEnviados = anexos;
    const notas = estado.notas;
    setEstado((s) => ({ ...s, itens: [...s.itens, { tipo: "usuario", texto: conteudo, anexos: anexosEnviados.map((a) => a.nome) }] }));
    setTexto("");
    setAnexos([]);

    try {
      const r = await fetch("/api/admin/assistente", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          historico: estado.historico,
          texto: conteudo,
          notas,
          anexos: anexosEnviados.map(({ nome, tipo, base64, texto: t }) => ({ nome, tipo, base64, texto: t })),
        }),
      });
      const dados = (await r.json().catch(() => ({}))) as {
        error?: string;
        historico?: unknown[];
        resposta?: string;
        propostas?: Proposta[];
        arquivos?: string[];
      };
      if (!r.ok || !dados.historico) throw new Error(dados.error ?? "Não consegui falar com o assistente agora.");

      const novos: Item[] = [];
      if (dados.resposta) novos.push({ tipo: "assistente", texto: dados.resposta });
      for (const p of dados.propostas ?? []) novos.push({ tipo: "proposta", proposta: p, estado: "pendente" });
      setEstado((s) => ({
        historico: dados.historico!,
        itens: [...s.itens, ...novos],
        notas: s.notas.filter((n) => !notas.includes(n)),
        arquivos: [...s.arquivos, ...(dados.arquivos ?? [])],
      }));
      if (vozLigadaRef.current) {
        const temCartao = (dados.propostas ?? []).length > 0;
        falar(`${dados.resposta ?? ""}${temCartao ? "\nConfira o cartão e toque em Confirmar para gravar." : ""}`);
      }
    } catch (e) {
      // A mensagem não entrou no histórico: devolve o texto e os anexos para tentar de novo.
      const mensagem = e instanceof Error ? e.message : "Erro inesperado.";
      setTexto(conteudo);
      setAnexos(anexosEnviados);
      setEstado((s) => ({ ...s, itens: [...s.itens, { tipo: "erro", texto: mensagem }] }));
      if (vozLigadaRef.current) falar(mensagem, { voltarAOuvir: false });
    } finally {
      setEnviando(false);
    }
  }

  function atualizarProposta(id: string, mudar: (item: Extract<Item, { tipo: "proposta" }>) => Item) {
    setEstado((s) => ({
      ...s,
      itens: s.itens.map((it) => (it.tipo === "proposta" && it.proposta.id === id ? mudar(it) : it)),
    }));
  }

  async function confirmar(proposta: Proposta) {
    atualizarProposta(proposta.id, (it) => ({ ...it, estado: "gravando" }));
    try {
      const r = await fetch("/api/admin/assistente/executar", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ resumo: proposta.resumo, acoes: proposta.acoes }),
      });
      const dados = (await r.json().catch(() => ({}))) as { error?: string; resultados?: ResultadoAcao[] };
      if (!r.ok || !dados.resultados) throw new Error(dados.error ?? "Não consegui gravar.");
      const resultados = dados.resultados;
      const linhas = resultados.map((x) => `${x.ok ? "OK" : "FALHOU"} - ${x.titulo}: ${x.mensagem}${x.id ? ` (id ${x.id})` : ""}`);
      const nota = `[Sistema] A equipe confirmou a proposta "${proposta.resumo}". Resultado:\n${linhas.join("\n")}`;
      setEstado((s) => ({
        ...s,
        notas: [...s.notas, nota],
        itens: s.itens.map((it) => (it.tipo === "proposta" && it.proposta.id === proposta.id ? { ...it, estado: "feita", resultados } : it)),
      }));
      window.dispatchEvent(new CustomEvent("lp-assistente:gravou"));
      if (resumo) carregarResumo();
    } catch (e) {
      atualizarProposta(proposta.id, (it) => ({ ...it, estado: "pendente" }));
      setEstado((s) => ({ ...s, itens: [...s.itens, { tipo: "erro", texto: e instanceof Error ? e.message : "Não consegui gravar." }] }));
    }
  }

  function recusar(proposta: Proposta) {
    setEstado((s) => ({
      ...s,
      notas: [...s.notas, `[Sistema] A equipe recusou a proposta "${proposta.resumo}". Nada foi gravado.`],
      itens: s.itens.map((it) => (it.tipo === "proposta" && it.proposta.id === proposta.id ? { ...it, estado: "recusada" } : it)),
    }));
  }

  function novaConversa() {
    if (estado.arquivos.length) {
      fetch("/api/admin/assistente", {
        method: "DELETE",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ arquivos: estado.arquivos }),
      }).catch(() => {});
    }
    setEstado(VAZIO);
    setTexto("");
    setAnexos([]);
    setAviso(null);
    carregarResumo();
  }

  // --- Voz ------------------------------------------------------------------

  function pararFala() {
    if (typeof window === "undefined" || !("speechSynthesis" in window)) return;
    falaIdRef.current++; // invalida o "terminou de falar" da fala interrompida
    window.speechSynthesis.cancel();
    setFalando(false);
  }

  /** Lê o texto em voz alta. No modo conversa, volta a ouvir quando termina. */
  function falar(texto: string, { voltarAOuvir = true } = {}) {
    if (typeof window === "undefined" || !("speechSynthesis" in window)) return;
    pararFala();
    const partes = dividirEmFrases(textoParaFala(texto));
    if (!partes.length) return;
    const id = falaIdRef.current;
    const voz = escolherVoz();
    setFalando(true);
    partes.forEach((parte, i) => {
      const fala = new SpeechSynthesisUtterance(parte);
      fala.lang = "pt-BR";
      if (voz) fala.voice = voz;
      fala.rate = 1.05;
      if (i === partes.length - 1) {
        fala.onend = () => {
          if (id !== falaIdRef.current) return;
          setFalando(false);
          if (voltarAOuvir && conversaRef.current) ouvir(true);
        };
        fala.onerror = () => {
          if (id === falaIdRef.current) setFalando(false);
        };
      }
      window.speechSynthesis.speak(fala);
    });
  }

  /** Liga o microfone. Com `autoEnviar` (modo conversa), envia sozinho quando a pessoa para de falar. */
  function ouvir(autoEnviar = false) {
    const rec = criarReconhecedor();
    if (!rec) return;
    pararFala();
    rec.lang = "pt-BR";
    rec.continuous = !autoEnviar;
    rec.interimResults = false;
    const base = !autoEnviar && texto ? `${texto.trimEnd()} ` : "";
    let ditado = "";
    rec.onresult = (e) => {
      for (let i = e.resultIndex; i < e.results.length; i++) {
        if (e.results[i].isFinal) ditado += e.results[i][0].transcript;
      }
      setTexto(base + ditado.trim());
    };
    rec.onend = () => {
      setOuvindo(false);
      if (autoEnviar && conversaRef.current && ditado.trim()) enviarRef.current(ditado.trim());
    };
    rec.onerror = (e) => {
      setOuvindo(false);
      // Silêncio no modo conversa não é erro: só para de ouvir.
      if (e?.error === "no-speech" || e?.error === "aborted") return;
      setAviso("Não consegui usar o microfone. Confira a permissão do navegador.");
    };
    vozRef.current = rec;
    setOuvindo(true);
    try {
      rec.start();
    } catch {
      setOuvindo(false);
    }
  }

  function alternarVoz() {
    if (ouvindo) {
      vozRef.current?.stop();
      return;
    }
    ouvir(conversaRef.current);
  }

  function alternarLeitura() {
    const nova = !vozLigada;
    setVozLigada(nova);
    vozLigadaRef.current = nova;
    localStorage.setItem(CHAVE_VOZ, nova ? "1" : "0");
    if (nova) {
      // Falar algo no próprio toque libera a voz no iPhone para as respostas seguintes.
      falar("Leitura em voz alta ligada.", { voltarAOuvir: false });
    } else {
      pararFala();
      conversaRef.current = false;
      setConversa(false);
    }
  }

  function alternarConversa() {
    if (conversa) {
      conversaRef.current = false;
      setConversa(false);
      vozRef.current?.stop();
      pararFala();
      return;
    }
    conversaRef.current = true;
    setConversa(true);
    if (!vozLigada) {
      setVozLigada(true);
      vozLigadaRef.current = true;
      localStorage.setItem(CHAVE_VOZ, "1");
    }
    // Ao terminar a frase, o microfone liga sozinho.
    falar("Modo conversa ligado. Pode falar.");
  }

  // -------------------------------------------------------------------------

  const pendentes = estado.itens.filter((i) => i.tipo === "proposta" && i.estado === "pendente").length;

  // Fica direto no <body>: assim nenhum layout de página (largura, overflow,
  // transform) consegue deslocar o botão ou o painel, principalmente no celular.
  if (!carregado) return null;
  return createPortal(
    <>
      <button
        type="button"
        className={`assistente-fab${aberto ? " oculto" : ""}`}
        onClick={() => setAberto(true)}
        aria-label="Abrir assistente"
      >
        <svg aria-hidden="true">
          <use href="#ic-spark" />
        </svg>
        <span>Assistente</span>
        {pendentes > 0 && <span className="assistente-fab-badge">{pendentes}</span>}
      </button>

      {aberto && <div className="assistente-veu" onClick={() => setAberto(false)} />}

      <aside className={`assistente-painel${aberto ? " aberto" : ""}`} aria-hidden={!aberto} aria-label="Assistente">
        <div className="assistente-topo">
          <div>
            <strong>Assistente LP</strong>
            <span>Escreva, dite ou anexe. Nada é gravado sem a sua confirmação.</span>
          </div>
          <div className="assistente-topo-acoes">
            {temFala &&
              (falando ? (
                <button type="button" className="assistente-som ativo" onClick={pararFala} title="Parar a voz" aria-label="Parar a voz">
                  ⏹
                </button>
              ) : (
                <button
                  type="button"
                  className={`assistente-som${vozLigada ? " ativo" : ""}`}
                  onClick={alternarLeitura}
                  aria-pressed={vozLigada}
                  title={vozLigada ? "Desligar a leitura em voz alta" : "Ler as respostas em voz alta"}
                  aria-label={vozLigada ? "Desligar a leitura em voz alta" : "Ler as respostas em voz alta"}
                >
                  {vozLigada ? "🔊" : "🔇"}
                </button>
              ))}
            <button type="button" className="admin-btn admin-btn-line admin-btn-sm" onClick={novaConversa} disabled={enviando}>
              Nova conversa
            </button>
            <button type="button" className="assistente-fechar" onClick={() => setAberto(false)} aria-label="Fechar">
              ×
            </button>
          </div>
        </div>

        <div className="assistente-conversa">
          {estado.itens.length === 0 && (
            <>
              <CartaoResumo resumo={resumo} erro={resumoErro} />
              <div className="assistente-sugestoes">
                {SUGESTOES.map((s) => (
                  <button
                    key={s.rotulo}
                    type="button"
                    onClick={() => {
                      if (s.texto.endsWith("\n\n")) {
                        setTexto(s.texto);
                        caixaRef.current?.focus();
                      } else enviar(s.texto);
                    }}
                  >
                    {s.rotulo}
                  </button>
                ))}
              </div>
              <p className="assistente-dica">
                Exemplos: “Fechei com a Mariana e o Pedro, casamento 14/11/2027 na Igreja São Sebastião, 180 convidados, pacote Completo R$ 18 mil
                em 10x a partir de janeiro” · anexe um contrato, boleto, comprovante Pix ou print de conversa · “marca degustação com o buffet dia 12
                às 15h”.
              </p>
            </>
          )}

          {estado.itens.map((item, i) => {
            if (item.tipo === "usuario") {
              return (
                <div key={i} className="assistente-msg usuario">
                  {item.texto && <p>{item.texto}</p>}
                  {item.anexos.length > 0 && <div className="assistente-msg-anexos">📎 {item.anexos.join(", ")}</div>}
                </div>
              );
            }
            if (item.tipo === "assistente") {
              return (
                <div key={i} className="assistente-msg ia">
                  <TextoFormatado texto={item.texto} />
                  {temFala && (
                    <button type="button" className="assistente-ouvir" onClick={() => falar(item.texto, { voltarAOuvir: false })}>
                      🔊 Ouvir
                    </button>
                  )}
                </div>
              );
            }
            if (item.tipo === "erro") {
              return (
                <div key={i} className="assistente-msg erro">
                  {item.texto}
                </div>
              );
            }
            return <CartaoProposta key={item.proposta.id} item={item} onConfirmar={confirmar} onRecusar={recusar} />;
          })}

          {enviando && (
            <div className="assistente-msg ia pensando">
              <span />
              <span />
              <span />
            </div>
          )}
          <div ref={fimRef} />
        </div>

        <div
          className="assistente-rodape"
          onDragOver={(e) => e.preventDefault()}
          onDrop={(e) => {
            e.preventDefault();
            if (e.dataTransfer.files.length) adicionarArquivos(e.dataTransfer.files);
          }}
        >
          {aviso && <div className="assistente-aviso">{aviso}</div>}
          {conversa && (
            <div className="assistente-conversa-aviso">
              {ouvindo ? "🎤 Ouvindo… fale e faça uma pausa para enviar." : falando ? "🔊 Respondendo…" : enviando ? "Pensando…" : "Toque no 🎤 para falar."}
              <span> Para gravar, toque em Confirmar no cartão.</span>
            </div>
          )}
          {anexos.length > 0 && (
            <div className="assistente-anexos">
              {anexos.map((a, i) => (
                <span key={i} className="assistente-anexo">
                  {a.nome}
                  <button type="button" onClick={() => setAnexos((l) => l.filter((_, j) => j !== i))} aria-label={`Remover ${a.nome}`}>
                    ×
                  </button>
                </span>
              ))}
            </div>
          )}
          <textarea
            ref={caixaRef}
            className="assistente-caixa"
            rows={3}
            placeholder={ouvindo ? "Ouvindo… fale e clique no microfone para parar." : "Escreva, cole um print (Ctrl+V) ou arraste um arquivo…"}
            value={texto}
            onChange={(e) => setTexto(e.target.value)}
            onKeyDown={(e) => {
              if (e.key === "Enter" && !e.shiftKey && !e.nativeEvent.isComposing) {
                e.preventDefault();
                enviar();
              }
            }}
            onPaste={(e) => {
              const arquivos = Array.from(e.clipboardData.files);
              if (arquivos.length) {
                e.preventDefault();
                adicionarArquivos(arquivos);
              }
            }}
            disabled={enviando}
          />
          <div className="assistente-botoes">
            <input
              ref={arquivoRef}
              type="file"
              hidden
              multiple
              accept="image/*,application/pdf,.pdf,.txt,text/plain,.csv"
              onChange={(e) => {
                if (e.target.files) adicionarArquivos(e.target.files);
                e.target.value = "";
              }}
            />
            <button type="button" className="assistente-icone" onClick={() => arquivoRef.current?.click()} disabled={enviando} title="Anexar foto, print, PDF ou conversa (.txt)">
              📎
            </button>
            {temVoz && (
              <button
                type="button"
                className={`assistente-icone${ouvindo ? " ativo" : ""}`}
                onClick={alternarVoz}
                disabled={enviando}
                title={ouvindo ? "Parar de ouvir" : "Ditar"}
              >
                🎤
              </button>
            )}
            {temVoz && temFala && (
              <button
                type="button"
                className={`assistente-conversa-btn${conversa ? " ativo" : ""}`}
                onClick={alternarConversa}
                aria-pressed={conversa}
                title={conversa ? "Sair do modo conversa" : "Conversar por voz: ele responde falando e volta a ouvir"}
              >
                {conversa ? "Sair da conversa" : "Conversar por voz"}
              </button>
            )}
            <button type="button" className="admin-btn admin-btn-gold admin-btn-sm" onClick={() => enviar()} disabled={enviando || (!texto.trim() && !anexos.length)}>
              {enviando ? "Pensando…" : "Enviar"}
            </button>
          </div>
        </div>
      </aside>
    </>,
    document.body
  );
}

// ---------------------------------------------------------------------------

function CartaoProposta({
  item,
  onConfirmar,
  onRecusar,
}: {
  item: Extract<Item, { tipo: "proposta" }>;
  onConfirmar: (p: Proposta) => void;
  onRecusar: (p: Proposta) => void;
}) {
  const { proposta, estado, resultados } = item;
  return (
    <div className={`assistente-proposta estado-${estado}`}>
      <div className="assistente-proposta-titulo">
        {estado === "feita" ? "Gravado" : estado === "recusada" ? "Cancelado" : "Confirmar antes de gravar"}
      </div>
      {proposta.resumo && <p className="assistente-proposta-resumo">{proposta.resumo}</p>}
      <ol>
        {proposta.acoes.map((acao, i) => {
          const r = resultados?.[i];
          return (
            <li key={i} className={r ? (r.ok ? "ok" : "falha") : ""}>
              <strong>{acao.titulo}</strong>
              {acao.detalhes.length > 0 && <span className="assistente-proposta-detalhes">{acao.detalhes.join(" · ")}</span>}
              {r && (
                <span className="assistente-proposta-resultado">
                  {r.ok ? "✓" : "✗"} {r.mensagem}
                  {r.ok && r.link && (
                    <>
                      {" "}
                      <Link href={r.link}>abrir</Link>
                    </>
                  )}
                </span>
              )}
            </li>
          );
        })}
      </ol>
      {proposta.avisos.length > 0 && (
        <ul className="assistente-proposta-avisos">
          {proposta.avisos.map((a, i) => (
            <li key={i}>⚠ {a}</li>
          ))}
        </ul>
      )}
      {(estado === "pendente" || estado === "gravando") && (
        <div className="assistente-proposta-botoes">
          <button type="button" className="admin-btn admin-btn-line admin-btn-sm" onClick={() => onRecusar(proposta)} disabled={estado === "gravando"}>
            Cancelar
          </button>
          <button type="button" className="admin-btn admin-btn-gold admin-btn-sm" onClick={() => onConfirmar(proposta)} disabled={estado === "gravando"}>
            {estado === "gravando" ? "Gravando…" : `Confirmar ${proposta.acoes.length > 1 ? `(${proposta.acoes.length})` : ""}`}
          </button>
        </div>
      )}
    </div>
  );
}

function CartaoResumo({ resumo, erro }: { resumo: ResumoDoDia | null; erro: boolean }) {
  if (erro) return <div className="assistente-resumo">Não consegui carregar o resumo de hoje.</div>;
  if (!resumo) return <div className="assistente-resumo carregando">Carregando o resumo de hoje…</div>;

  const blocos: { titulo: string; linhas: string[]; alerta?: boolean }[] = [];
  blocos.push({
    titulo: `Hoje (${resumo.agenda_hoje.length})`,
    linhas: resumo.agenda_hoje.length
      ? resumo.agenda_hoje.map((a) => `${a.dia_inteiro ? "" : `${(a.quando ?? "").slice(11)} `}${a.titulo}${a.evento ? ` · ${a.evento}` : ""}`)
      : ["Nada na agenda."],
  });
  if (resumo.tarefas_atrasadas.total) {
    blocos.push({
      titulo: `Tarefas atrasadas (${resumo.tarefas_atrasadas.total})`,
      alerta: true,
      linhas: resumo.tarefas_atrasadas.mais_recentes.slice(0, 4).map((a) => `${dataBR(a.quando)} ${a.titulo}${a.evento ? ` · ${a.evento}` : ""}`),
    });
  }
  if (resumo.receber_vencido.quantidade) {
    blocos.push({
      titulo: `A receber vencido: ${real(resumo.receber_vencido.total)}`,
      alerta: true,
      linhas: resumo.receber_vencido.itens.slice(0, 4).map((c) => `${dataBR(c.vencimento)} ${c.quem ?? c.descricao} · ${real(c.valor)}`),
    });
  }
  if (resumo.pagar_vencido.quantidade) {
    blocos.push({
      titulo: `A pagar vencido: ${real(resumo.pagar_vencido.total)}`,
      alerta: true,
      linhas: resumo.pagar_vencido.itens.slice(0, 4).map((c) => `${dataBR(c.vencimento)} ${c.quem ?? c.descricao} · ${real(c.valor)}`),
    });
  }
  blocos.push({
    titulo: "Próximos 7 dias",
    linhas: [
      `${resumo.agenda_proximos_7_dias.length} compromisso(s)`,
      `Receber ${real(resumo.receber_7_dias.total)} · Pagar ${real(resumo.pagar_7_dias.total)}`,
    ],
  });
  if (resumo.eventos_30_dias.length) {
    blocos.push({
      titulo: `Eventos em 30 dias (${resumo.eventos_30_dias.length})`,
      linhas: resumo.eventos_30_dias.slice(0, 5).map((e) => `${dataBR(e.data)} ${e.titulo}`),
    });
  }
  if (resumo.oportunidades_novas) {
    blocos.push({ titulo: "CRM", linhas: [`${resumo.oportunidades_novas} oportunidade(s) nova(s) aguardando contato`] });
  }

  return (
    <div className="assistente-resumo">
      {blocos.map((b) => (
        <div key={b.titulo} className={b.alerta ? "alerta" : ""}>
          <strong>{b.titulo}</strong>
          {b.linhas.map((l, i) => (
            <span key={i}>{l}</span>
          ))}
        </div>
      ))}
    </div>
  );
}
