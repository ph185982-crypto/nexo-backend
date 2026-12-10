# Avanteza no WhatsApp (extensão do Chrome)

Painel na lateral direita do **WhatsApp Web** que mostra, para o contato da conversa aberta:
etapa do funil, próximo passo, alerta de lead sem resposta, ações da etapa (mover, marcar
consultoria), qualificação coletada pela Júlia, tarefas, notas e modelos de mensagem.
Contato sem cadastro? O painel cria o lead e a oportunidade com um clique.

A API que ela usa está descrita em [`API.md`](API.md).

## Instalar (modo desenvolvedor)

1. Abra `chrome://extensions`.
2. Ligue **Modo do desenvolvedor** (canto superior direito).
3. Clique em **Carregar sem compactação** e escolha a pasta `extensao/`.
4. Abra (ou recarregue) o https://web.whatsapp.com.

Não tem etapa de build: os arquivos da pasta são a extensão. O ID fica sempre
`bkoocmelfjpdpjdhmnhcjgfdmcdpkcjh` (fixado pela `key` do `manifest.json`), que é o ID
liberado no CORS da API.

Mais tarde ela vai para a Chrome Web Store como item **não listado** (só quem tem o link instala).

## Entrar com o token

1. No Comercial: **Configurações → Extensão do WhatsApp → Gerar token**.
   O token (começa com `avz_ext_`) aparece **uma vez só**: copie na hora.
2. No WhatsApp Web, o painel mostra a tela **Entrar**: cole o token e clique em **Entrar**.
3. Em **Avançado** dá para trocar o endereço da API para `nexo-vendedoria.vercel.app` (teste).

Para sair: menu `···` → **Sair** (apaga o token deste navegador). Token perdido ou
vazado? Revogue no Comercial e gere outro; o painel volta para a tela de entrada sozinho.

## Privacidade

- **Nunca envia mensagens.** "Inserir na conversa" só escreve o texto na caixa de
  digitação; quem revisa e aperta enviar é você. A extensão não aperta Enter nem clica
  em enviar (envio automático pode bloquear o número no WhatsApp).
- **Nada dos clientes fica guardado no navegador.** Os dados do lead vêm da API a cada
  conversa e ficam só na memória da aba. O navegador guarda apenas o token, o endereço
  da API e se o painel está recolhido.
- O token fica só no service worker da extensão (a página do WhatsApp não o vê) e pode
  ser revogado a qualquer momento no Comercial.
- Toda alteração feita pelo painel fica no histórico do lead com origem "extensão".

## Quando o WhatsApp mudar o HTML

Tudo o que depende do HTML do WhatsApp está em **`whatsapp-dom.js`** (seletores no topo
do arquivo): achar o telefone da conversa, o nome no cabeçalho, perceber a troca de
conversa, encolher a tela para o painel caber e escrever na caixa de digitação.
Se o painel parar de achar o telefone, o conserto é lá.

Como o telefone é achado hoje (nessa ordem):
1. `data-id` das mensagens dentro de `#main` (`false_5562999998888@c.us_...`);
   `@g.us` = grupo (o painel pede para abrir a conversa individual).
2. Título ou subtítulo do cabeçalho da conversa, se parecer telefone (`+55 62 99999-8888`).

## Arquivos

| Arquivo | O que faz |
| --- | --- |
| `manifest.json` | Manifest V3, permissões e a `key` que fixa o ID |
| `background.js` | Service worker: token, chamadas à API, validação |
| `content.js` | Painel (shadow DOM), telas e ações |
| `whatsapp-dom.js` | Único ponto que conhece o HTML do WhatsApp |
| `icons/` | Ícones (gerados por `scripts/gerar-icones.py`) |
| `tests/` | Testes com WhatsApp e API falsos |

## Testes

```bash
node extensao/tests/run.mjs
```

Usa o Playwright e o Chromium já instalados (não rode `playwright install`). Abre a
extensão de verdade num WhatsApp falso (`tests/fixture/whatsapp.html`) com uma API
falsa (`tests/mock-api.mjs`). As capturas de tela vão para `$CAPTURAS_DIR`
(padrão: pasta temporária `avanteza-ext-capturas`). `MOSTRAR=1` abre a janela.
