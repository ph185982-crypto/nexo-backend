// Rótulos do áudio na conversa (sem banco).
export const AUDIO_PENDENTE = "[Áudio recebido — transcrevendo]";
export const AUDIO_FALHOU = "[Áudio recebido — transcrição indisponível]";
export const PREFIXO_AUDIO = "[Áudio transcrito]: ";

/** Textos em inglês que o transcritor gravou em áudios curtos em 28/12/2026, antes da correção: são lidos de novo. */
export const TEXTOS_ERRADOS = ["What", "Open the one special.", "I'll do it.", "Okay."].map((t) => PREFIXO_AUDIO + t);
/** O que o lead falou, sem o rótulo (as regras do roteiro leem a fala como se fosse texto digitado). */
export const textoDoLead = (conteudo: string) => (conteudo.startsWith(PREFIXO_AUDIO) ? conteudo.slice(PREFIXO_AUDIO.length) : conteudo);
export const audioNaoLido = (conteudo: string) => /^\[Áudio recebido/.test(conteudo);
