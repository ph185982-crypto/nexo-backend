// Rótulos do áudio na conversa (sem banco).
export const AUDIO_PENDENTE = "[Áudio recebido — transcrevendo]";
export const AUDIO_FALHOU = "[Áudio recebido — transcrição indisponível]";
export const PREFIXO_AUDIO = "[Áudio transcrito]: ";

/** O que o lead falou, sem o rótulo (as regras do roteiro leem a fala como se fosse texto digitado). */
export const textoDoLead = (conteudo: string) => (conteudo.startsWith(PREFIXO_AUDIO) ? conteudo.slice(PREFIXO_AUDIO.length) : conteudo);
export const audioNaoLido = (conteudo: string) => /^\[Áudio recebido/.test(conteudo);
