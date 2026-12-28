import type { Metadata } from "next";
import { EditarOportunidade } from "@/components/comercial/oportunidade/editar";

export const metadata: Metadata = { title: "Editar oportunidade" };

export default async function Pagina({ params, searchParams }: { params: Promise<{ id: string }>; searchParams: Promise<{ q?: string | string[] }> }) {
  const [{ id }, { q }] = await Promise.all([params, searchParams]);
  return <EditarOportunidade key={id} id={id} q={typeof q === "string" ? q.slice(0, 80) : undefined} />;
}
