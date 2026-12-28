/** Tela da oportunidade. Aceita o id da oportunidade ou o do lead; `q` devolve a pessoa à mesma busca no funil. */
export const telaDaOportunidade = (id: string, q?: string, parte: "" | "/editar" = "") => `/comercial/oportunidades/${encodeURIComponent(id)}${parte}${q ? `?${new URLSearchParams({ q })}` : ""}`;
