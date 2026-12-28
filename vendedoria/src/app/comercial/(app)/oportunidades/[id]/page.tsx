import type { Metadata } from "next";
import { TelaOportunidade } from "@/components/comercial/oportunidade/tela";

export const metadata: Metadata = { title: "Oportunidade" };

export default async function Pagina({ params, searchParams }: { params: Promise<{ id: string }>; searchParams: Promise<{ q?: string | string[] }> }) {
  const [{ id }, { q }] = await Promise.all([params, searchParams]);
  return <TelaOportunidade key={id} id={id} q={typeof q === "string" ? q.slice(0, 80) : undefined} />;
}
