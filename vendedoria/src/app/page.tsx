import { redirect } from "next/navigation";
import { auth } from "@/lib/auth";

export default async function Home() {
  // redirect() lança um erro interno do Next: fica fora do try, senão o catch o engole e quem já entrou cai no login.
  let logado = false;
  try {
    logado = Boolean(await auth());
  } catch {
    // se auth() falhar (secret ausente ou inválido), vai para login normalmente
  }
  redirect(logado ? "/crm" : "/login");
}
