import type { Metadata } from "next";
import IconSprite from "@/components/site/IconSprite";
import Header from "@/components/site/Header";
import Hero from "@/components/site/Hero";
import About from "@/components/site/About";
import Process from "@/components/site/Process";
import Services from "@/components/site/Services";
import Portfolio from "@/components/site/Portfolio";
import Testimonials from "@/components/site/Testimonials";
import Faq from "@/components/site/Faq";
import ContactSection from "@/components/site/ContactSection";
import Footer from "@/components/site/Footer";
import WhatsAppFloat from "@/components/site/WhatsAppFloat";
import {
  getServices,
  getPortfolioItems,
  getPortfolioCategories,
  getTestimonials,
  getFaqs,
  getSiteSettings,
} from "@/lib/data";

// Revalida o conteúdo a cada 60s — assim, quando a Lia edita algo no
// admin, a mudança aparece no site público em no máximo um minuto,
// sem precisar de um novo deploy.
export const revalidate = 60;

// Endereço oficial da página: evita que www.lpcerimonial.com.br e o endereço
// da Vercel contem como cópias da mesma página.
export const metadata: Metadata = {
  alternates: { canonical: "/" },
};

export default async function HomePage() {
  const [services, portfolioItems, portfolioCategories, testimonials, faqs, settings] = await Promise.all([
    getServices(),
    getPortfolioItems(),
    getPortfolioCategories(),
    getTestimonials(),
    getFaqs(),
    getSiteSettings(),
  ]);

  // Dados estruturados para o Google entender quem é a empresa, onde atende
  // e como falar com ela. Sem endereço de rua: a LP atende no local do evento.
  const instagramHandle = settings.instagram.replace("@", "");
  const jsonLd = {
    "@context": "https://schema.org",
    "@type": "LocalBusiness",
    "@id": "https://lpcerimonial.com.br/#empresa",
    name: "LP Assessoria e Cerimonial",
    description:
      "Cerimonialista e assessora de eventos em Manaus. Casamentos, 15 anos, formaturas, eventos empresariais e infantis.",
    url: "https://lpcerimonial.com.br",
    image: "https://lpcerimonial.com.br/og-lp-assessoria.jpg",
    logo: "https://lpcerimonial.com.br/logo-full-navy.png",
    telephone: `+${settings.whatsapp}`,
    email: settings.email,
    address: {
      "@type": "PostalAddress",
      addressLocality: "Manaus",
      addressRegion: "AM",
      addressCountry: "BR",
    },
    areaServed: { "@type": "City", name: "Manaus" },
    founder: { "@type": "Person", name: "Lia Pontes", jobTitle: "Cerimonialista" },
    sameAs: [`https://www.instagram.com/${instagramHandle}`],
    knowsAbout: ["Cerimonial de casamento", "Assessoria de casamento", "Casamento católico", "Festa de 15 anos", "Formatura"],
  };

  return (
    <>
      <script
        type="application/ld+json"
        // Escapa "<" para que nenhum texto vindo do banco feche a tag script.
        dangerouslySetInnerHTML={{ __html: JSON.stringify(jsonLd).replace(/</g, "\\u003c") }}
      />
      <IconSprite />
      <Header logoCreamSrc="/logo-full-cream.svg" logoNavySrc="/logo-full-navy.svg" />

      <main id="top">
        <Hero heroPhotoSrc="/images/hero-couple.jpg" whatsappNumber={settings.whatsapp} />
        <About liaPortraitSrc="/images/lia-portrait.jpg" />
        <Process />
        <Services services={services} whatsappNumber={settings.whatsapp} />
        <Portfolio items={portfolioItems} categories={portfolioCategories} />
        <Testimonials testimonials={testimonials} />
        <Faq faqs={faqs} />
        <ContactSection
          liaPhotoSrc={settings.contact_photo_url}
          liaPhotoFocalX={settings.contact_photo_focal_x ? Number(settings.contact_photo_focal_x) : null}
          liaPhotoFocalY={settings.contact_photo_focal_y ? Number(settings.contact_photo_focal_y) : null}
          settings={{
            phone: settings.phone,
            email: settings.email,
            instagram: settings.instagram,
            whatsapp: settings.whatsapp,
          }}
        />
      </main>

      <Footer
        logoCreamSrc="/logo-full-cream.svg"
        settings={{
          whatsapp: settings.whatsapp,
          email: settings.email,
          instagram: settings.instagram,
        }}
      />

      <WhatsAppFloat number={settings.whatsapp} />
    </>
  );
}
