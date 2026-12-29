/** Dentro da Central, avisa a página de fora que a conversa está aberta: no celular ela esconde as duas barras e a conversa ocupa a tela. */
export function avisarTelaInteira(ligada: boolean) {
  if (typeof window === "undefined" || window.parent === window) return;
  window.parent.postMessage({ tipo: "comercial:tela-inteira", ligada }, window.location.origin);
}
