import { User } from "lucide-react";
import { cn } from "@/lib/utils";
import { iniciaisDe, nomeDaConversa, type Conversa } from "@/lib/conversas/tela";

export function Avatar({ conversa, className }: { conversa: Conversa; className?: string }) {
  const letras = iniciaisDe(nomeDaConversa(conversa));
  return <span aria-hidden className={cn("grid shrink-0 place-items-center rounded-full bg-secondary font-bold text-secondary-foreground", className)}>{letras || <User className="h-[45%] w-[45%]" />}</span>;
}
