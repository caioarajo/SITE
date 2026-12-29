import type { Metadata } from "next";
import Demo from "./Demo";

export const metadata: Metadata = { title: "Demonstração do lacre", robots: { index: false, follow: false } };

export default function Page() {
  return <Demo />;
}
