"use client";

import { useRouter } from "next/navigation";
import { useEffect, useState, type FormEvent } from "react";
import { createClient } from "@/lib/supabase/client";
import "../memorias-app.css";

type Mode = "login" | "signup" | "forgot";

const destination = (kind: string | null) => (kind === "staff" ? "/admin/memorias" : "/lp-memorias/conta");

async function accountKind() {
  const res = await fetch("/api/memorias/conta", { cache: "no-store" });
  return ((await res.json()) as { kind: string | null }).kind;
}

const BUTTON: Record<Mode, string> = { login: "Entrar", signup: "Criar conta", forgot: "Enviar link" };

/** Entrada única da LP Memórias: clientes, equipe do site e quem ainda vai pedir a liberação. */
export default function EntrarPage() {
  const router = useRouter();
  const [mode, setMode] = useState<Mode>("login");
  const [email, setEmail] = useState("");
  const [password, setPassword] = useState("");
  const [error, setError] = useState("");
  const [notice, setNotice] = useState("");
  const [loading, setLoading] = useState(false);

  useEffect(() => {
    document.title = "Entrar | LP Memórias";
    void accountKind().then((kind) => {
      if (kind) router.replace(destination(kind));
    });
  }, [router]);

  const switchMode = (next: Mode) => {
    setMode(next);
    setError("");
    setNotice("");
  };

  const submit = async (e: FormEvent) => {
    e.preventDefault();
    setLoading(true);
    setError("");
    if (mode === "login") {
      const { error: signInError } = await createClient().auth.signInWithPassword({ email: email.trim(), password });
      if (signInError) {
        setError("E-mail ou senha incorretos, e-mail ainda não confirmado ou acesso desativado.");
        setLoading(false);
        return;
      }
      router.replace(destination(await accountKind()));
      return;
    }
    // Cadastro e nova senha usam as mesmas rotas de conta da LP Casar.
    const res = await fetch("/api/casar/auth", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ action: mode, email, password, service: "memorias", terms: true }),
    }).catch(() => null);
    const data = (await res?.json().catch(() => null)) as { error?: string; needsConfirmation?: boolean } | null;
    setLoading(false);
    if (!res?.ok) {
      setError(data?.error ?? "Não foi possível continuar. Verifique a internet e tente de novo.");
    } else if (mode === "forgot") {
      setNotice("Se este e-mail tiver cadastro, enviamos um link para criar uma nova senha. Confira também a caixa de spam.");
    } else if (data?.needsConfirmation) {
      setNotice(`Se ${email} ainda não tiver cadastro, enviamos um link de confirmação. Confira também a caixa de spam. Se já tiver conta, é só entrar.`);
    } else {
      router.replace("/lp-memorias/conta");
    }
  };

  return (
    <main className="tl-root tl-auth">
      <form className="tl-auth-card" onSubmit={(e) => void submit(e)}>
        {/* eslint-disable-next-line @next/next/no-img-element */}
        <img className="tl-auth-logo" src="/logo-lp-memorias-navy.png" alt="LP Memórias" />
        {notice ? (
          <p role="status">{notice}</p>
        ) : (
          <>
            {mode === "signup" && <p className="tl-hint">Crie sua conta para pedir o acesso. A equipe da LP confere os dados e libera o uso.</p>}
            {mode === "forgot" && <p className="tl-hint">Informe o e-mail da conta para receber o link de uma nova senha.</p>}
            <label className="tl-field">
              <span>E-mail</span>
              <input type="email" required autoComplete="email" value={email} onChange={(e) => setEmail(e.target.value)} />
            </label>
            {mode !== "forgot" && (
              <label className="tl-field">
                <span>{mode === "signup" ? "Senha (pelo menos 8 caracteres)" : "Senha"}</span>
                <input type="password" required minLength={mode === "signup" ? 8 : undefined} autoComplete={mode === "signup" ? "new-password" : "current-password"} value={password} onChange={(e) => setPassword(e.target.value)} />
              </label>
            )}
            {error && <p className="tl-error tl-auth-error" role="alert">{error}</p>}
            <button type="submit" className="tl-btn tl-btn-primary tl-btn-wide tl-auth-submit" disabled={loading}>
              {loading ? "Aguarde…" : BUTTON[mode]}
            </button>
          </>
        )}
        {mode === "login" ? (
          <>
            <button type="button" className="tl-btn tl-btn-wide tl-auth-submit" onClick={() => switchMode("signup")}>Criar cadastro</button>
            <button type="button" className="tl-back tl-auth-back tl-auth-link" onClick={() => switchMode("forgot")}>Esqueci minha senha</button>
          </>
        ) : (
          <button type="button" className="tl-back tl-auth-back tl-auth-link" onClick={() => switchMode("login")}>Já tenho conta: entrar</button>
        )}
        <a className="tl-back tl-auth-back" href="/lp-memorias">← Voltar para a LP Memórias</a>
      </form>
    </main>
  );
}
