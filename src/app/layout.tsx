import type { Metadata } from "next";
import { MotionConfig } from "framer-motion";
import "./globals.css";

export const metadata: Metadata = {
  metadataBase: new URL("https://lpcerimonial.com.br"),
  // Sem imagem própria, o WhatsApp e outros apps ampliam o favicon até ocupar o cartão inteiro.
  openGraph: {
    type: "website",
    locale: "pt_BR",
    siteName: "LP Assessoria e Cerimonial",
    images: [{ url: "/og-lp-assessoria.jpg", width: 1200, height: 630, alt: "LP Assessoria e Cerimonial" }],
  },
  // O termo que as pessoas buscam vem primeiro: é o que o Google mostra em azul no resultado.
  title: "Cerimonialista em Manaus | LP Assessoria e Cerimonial, Lia Pontes",
  description:
    "Cerimonialista e assessora de eventos em Manaus há mais de 15 anos. Casamentos (especialista em casamentos católicos), 15 anos, formaturas e eventos em geral. Fale no WhatsApp.",
  icons: {
    icon: "/favicon.png",
  },
};

export default function RootLayout({
  children,
}: {
  children: React.ReactNode;
}) {
  return (
    <html lang="pt-BR">
      <body>
        <MotionConfig reducedMotion="user">{children}</MotionConfig>
      </body>
    </html>
  );
}
