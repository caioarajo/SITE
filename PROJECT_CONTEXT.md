# Contexto do Projeto — LP Assessoria e Cerimonial

> Este arquivo existe para que qualquer pessoa (ou qualquer sessão futura do Claude)
> consiga continuar este projeto sem precisar reconstruir o histórico de decisões do
> zero. Sempre que fizer uma mudança relevante, atualize este arquivo.

## O que é este projeto

Site institucional da LP Assessoria e Cerimonial (cerimonialista/assessora de eventos em
Manaus, AM — Lia Pontes), que evoluiu de um site estático em HTML para uma aplicação
completa em Next.js com painel administrativo e banco de dados no Supabase.

**Histórico**: o site nasceu como uma landing page estática (HTML/CSS/JS puro), construída
a partir do portfólio em PDF/PPTX da cliente. Depois de várias rodadas de ajuste visual
(logo, cores, animações, carrossel testado e revertido para grade de fotos), a cliente
pediu a transformação em uma aplicação de verdade — daí o stack atual.

## Stack técnico (decisões e por quê)

| Peça | Escolha | Por quê |
|---|---|---|
| Framework | Next.js 14, App Router | Pedido explícito da cliente; App Router é o padrão atual |
| Linguagem | TypeScript | Pedido explícito |
| Banco/Auth/Storage | Supabase | Pedido explícito; Postgres + RLS + Auth + Storage tudo junto |
| Animações | Framer Motion | Pedido explícito — só faz sentido com React (daí a migração do HTML puro) |
| Gráficos (admin) | ECharts (direto, sem wrapper) | Pedido explícito |
| Datas | date-fns | Pedido explícito |
| CSS | CSS puro (`globals.css`), sem Tailwind/Bootstrap | Já existia um design system customizado aprovado pela cliente em várias rodadas de feedback; Bootstrap foi pedido em algum momento mas **recusado conscientemente** (conflitaria com o design já aprovado) — ver seção "Decisões recusadas" abaixo |
| Deploy alvo | Vercel | Pedido explícito |

## Decisões recusadas (e por quê — importante não reverter sem avisar a cliente)

- **Bootstrap**: pedido em algum momento junto com Framer Motion. Foi recusado
  explicitamente porque o site já tinha (e tem) um sistema de design customizado
  totalmente aprovado pela cliente ao longo de várias iterações — sobrepor Bootstrap
  significaria ou conflito visual ou reescrever tudo por cima, sem ganho real.
- **Carrossel de imagens no portfólio**: foi implementado a pedido da cliente, depois
  explicitamente revertido de volta para a grade de fotos (mosaico) porque a rolagem
  automática atrapalhava a leitura do resto do site. **Não reintroduzir carrossel sem
  confirmação explícita.**

## Estrutura de dados (Supabase)

Ver `supabase/migrations/0001_init.sql` para o schema completo e comentado. Resumo:

- `services` — os 3 pacotes (Intermediário, Completo, Cerimonial do Dia). `is_featured`
  controla qual aparece com o selo "Mais completo". `features` é um array de texto.
- `portfolio_items` — fotos/vídeos da galeria. `media_type` é `'image'` ou `'video'`.
  Os 7 itens iniciais apontam para `/public/images/portfolio-0X.jpg` (arquivos estáticos);
  itens novos, cadastrados pelo admin, vão para o Supabase Storage (bucket `portfolio`).
- `testimonials` — depoimentos. Só um deve ter `is_featured = true` por vez (o card
  grande com duas fotos circulares — hoje é "Endria & Davidson").
- `faqs` — perguntas frequentes, ordenadas por `display_order`.
- `leads` — envios do formulário de contato do site. Status: `novo` → `em_contato` →
  `fechado`.
- `site_settings` — chave/valor simples (`phone`, `whatsapp`, `email`, `instagram`).

**Row Level Security**: público (anon) só lê linhas com `is_published = true` (exceto
`leads`, que o público só consegue INSERIR, nunca ler). Escrita nas tabelas de conteúdo
exige o papel `admin` ou `usuario_avancado` (ver `profiles` abaixo); `site_settings` é
exclusivo de `admin`.

- `profiles` — um usuário do painel (nome, `role`: `admin` | `usuario_avancado` |
  `cliente`, `is_active`, `must_change_password`). Ver `supabase/migrations/0002_user_management.sql`.
  Gerenciado inteiramente por `/admin/usuarios` (só visível para `admin`) e pelas rotas
  `src/app/api/admin/users/*`, que usam a Service Role Key — o navegador nunca cria,
  edita ou desativa usuário diretamente. O papel `cliente` está reservado no schema/
  formulário mas ainda não tem área própria (cai em `/admin/sem-acesso`): este app não
  tem hoje nenhum dado "por cliente" (leads são só formulário de contato, não contas).

## Abertura com pétalas 3D

Escolhida pelo cliente em 12/2026: pétalas formam o monograma da LP na abertura e se soltam ao rolar ou tocar.

- **Código:** `components/site/petalas/` (`scene.ts` em Three.js, `monograma.ts` com o desenho suavizado de `logo-icon-navy.svg`).
- **Foto dos noivos:** continua no arco. Em telas acima de 940px fica escondida enquanto o monograma está formado; a variável `--foto` (0 a 1), escrita pela cena, revela a foto.
  No celular o monograma fica acima do título (`.hero-mono`) e a foto não muda.
- **Sem 3D:** com "reduzir movimento", sem WebGL, erro ou demora acima de 7s, a classe `sem-petalas` devolve a abertura antiga.
- **Para remover:** apagar a pasta, `<PetalMonogram />` e `.hero-mono` em `Hero.tsx`, as regras `petalas` em `globals.css` e o pacote `three`.

## Lacre de cera 3D

Usado só em momentos de confirmação (não repetir em cartões nem na abertura). Código em `components/site/lacre/`; o monograma vem de `petalas/monograma.ts`.

- **Formulário de contato** (`SealSending`, modo `envio`): o pedido é salvo enquanto a carta é lacrada, e o WhatsApp abre em seguida. Se salvar falhar, a tela fecha e o erro aparece.
  Se o navegador bloquear a nova aba, o WhatsApp abre na própria aba.
- **Site dos noivos** (`InviteSeal`, modo `convite`): opção `intro.seal`, desligada por padrão, em Aparência › Editar introdução. A cera usa a cor do tema. Aparece uma vez por visita.
- **Convite do fornecedor** (modo `selo`): carimba só quando a confirmação acaba de ser gravada.
- **Sem 3D** (reduzir movimento, sem WebGL, erro ou demora acima de 5s): tudo segue direto, sem animação.

## Cores da página inicial da LP Casar

Pedido do cliente (12/2026): menos branco. Cada seção tem um tom (`is-champagne`, `is-sage`, `is-navy`, `is-rose` em `lp-casar.css`), com ramos de eucalipto nos cantos (`images/casar/ramo.svg`, usado como máscara e colorido por `--leaf`).

## Convite em 3D na abertura da LP Casar

Um convite de papel se abre em duas portas e o celular com o site do casal sobe de um bolso. Código em `components/casar/convite/`.

- **Celular:** continua sendo a miniatura em HTML (`.lc-land-phone`); a cena só o move e o recorta na borda do bolso.
- **Foto dos noivos:** retirada da abertura a pedido do cliente (12/2026); o convite ocupa o lugar dela.
- **Capa:** usa `papelaria/requinte.jpg`. O que é dourado no desenho vira metal automaticamente.
- **Quando toca:** uma vez, quando a área do convite aparece; clique ou toque fecha e abre de novo. Parada, não gasta bateria.
- **Sem 3D** (reduzir movimento, sem WebGL, erro ou demora acima de 7s): entra `images/casar/convite-aberto.webp`, uma captura da cena aberta. Se o convite mudar, gere outra.

## Visual da página da LP Memórias

Pedido do cliente (12/2026): menos texto e creme, mais clima de festa. Cores em `lp-memorias.css`: `fv-night` (azul-noite), `fv-navy` (azul-marinho da marca), com luzes desfocadas em CSS, e `fv-mist`. Partes claras em pérola e azul-névoa. Vinho e champanhe (amarelado) foram testados e recusados pelo cliente.

- **Funcionalidades:** 6 destaques (`HIGHLIGHTS`); a lista completa (`FEATURE_GROUPS`) abre em "Ver todas".
- **Demonstração:** o telão já abre com 3 fotos, e um toque envia direto. "Aprovar antes de exibir" mostra a moderação.
- **Fotos:** `demo-*.webp` são recortes sem as bordas brancas dos `portfolio-*.jpg`. Trocar por fotos reais de convidados, com autorização, quando houver.

## Fotos em 3D na abertura da LP Memórias

O telão da abertura se desfaz em fotos dos convidados, que flutuam e voltam a formar a foto grande. Código em `components/site/lpMemorias/fotos/`.

- **Quando toca:** uma vez a cada vez que o telão entra na tela, e de novo com clique ou toque. Parada, a cena não gasta bateria.
- **Troca invisível:** a cena copia a posição do telão em HTML, que só some (`com-fotos`) quando o 3D já está desenhado no lugar.
- **Sem 3D** (reduzir movimento, sem WebGL ou erro): fica o telão em HTML.
- **Fotos:** `public/images/memorias/telao.jpg` (foto grande) e `convidados.webp` (12 fotos, 4 x 3, 256 px cada).

## LP Memórias (fotos dos convidados no telão)

Serviço vendido em `/lp-memorias` (com `noindex` e sem link no menu público, por decisão
do cliente). Operação em `/admin/memorias`; convidados em `/lp-memorias/enviar?t=`; telão em
`/lp-memorias/telao?t=`. Schema em `supabase/migrations/0017_lp_memorias.sql`.

- **Acesso:** as tabelas `memorias_*` têm RLS ligado e nenhuma policy, de propósito. Tudo passa
  pelas rotas `api/memorias` (token do link) e `api/admin/memorias` (`requireStaff`), com service role.
- **Upload:** direto do navegador para o bucket privado `memorias` com URL assinada, porque a
  Vercel recusa corpos acima de cerca de 4,5 MB. Depois, `upload/finish` valida pelos bytes e gera as versões.
- **Mídia:** sempre pela rota de redirecionamento: a URL assinada muda a cada chamada, e usá-la
  direto no estado faria as fotos recarregarem no telão.
- **Tempo real:** Realtime Broadcast só para telão e painel, com a mensagem "mudou", sem dados.
  Convidados consultam a cada 15s para não consumir o limite de conexões do plano.
- **Clientes (quem contrata):** contas em `memorias_clients`, criadas em `/admin/memorias/clientes`. Usam o Supabase Auth,
  mas sem linha em `profiles`: é isso que os mantém fora de `/admin` e de `/admin/usuarios`. Entram por `/lp-memorias/entrar`
  (que também aceita a equipe) e veem só os próprios eventos em `/lp-memorias/conta`. A regra fica em `lib/memorias/access.ts`.
  Só a equipe cria eventos, vincula cliente, muda o prazo e exclui.
- **Pendências:** a exclusão ao vencer o prazo de guarda é manual (o painel só avisa). O prazo de
  1 ano é um padrão provisório, editável por evento, até a Lia definir. Vídeos limitados a 50 MB.

## LP Casar (site de casamento feito pelos noivos)

Inspirado no fluxo do Casar.com, com textos, temas e artes próprios e as cores da LP. Fica em `/lp-casar`, com `noindex` e
link só na home (Serviços adicionais e rodapé). Noivos entram em `/lp-casar/entrar`, criam o site em `/lp-casar/criar`, editam em `/lp-casar/painel`;
convidados abrem `/lp-casar/[slug]`. Schema em `supabase/migrations/0019_lp_casar.sql`.

- **Acesso:** `casar_*` com RLS ligado e sem policy, como na LP Memórias. Tudo passa por `api/casar`, que confere o dono
  (`requireOwnSite`) ou a senha do site. Contas de noivos usam o Supabase Auth, sem linha em `profiles`, e por isso não alcançam `/admin`.
- **Modo local:** com `LP_CASAR_LOCAL=1` em `next dev`, dados e contas ficam em `.data/lp-casar` (fora do git) e o Supabase não é usado.
  Em produção a variável é ignorada. Sem ela, o módulo só funciona depois de aplicar a migration 0019.
- **Presentes:** Pix direto na chave dos noivos (`lib/casar/pix.ts` gera o BR Code). O LP Casar não recebe nem repassa dinheiro, então
  não confirma pagamento: o aviso do convidado fica "a conferir" até os noivos marcarem como recebido. A "Carteira" é um controle, não um saldo.
- **Chave Pix:** nunca vai para o navegador do convidado como dado do site (`toPublicData`); só aparece dentro do QR, no momento do presente.
- **Logos:** `public/logo-*.svg` são vetores: o símbolo foi vetorizado do PNG original e o nome da assessoria recriado em Inter Light, parecido com o original.
- **Papelaria:** fundos em `public/images/casar/papelaria`, com fontes SVG editáveis em `design/papelaria`. O texto entra por cima, no canvas (`panels/other.tsx`).
- **Temas:** a identidade de cada um fica nas classes `.t-<id>` de `lp-casar.css`.
- **Fontes:** `@import` com vírgula na URL é descartado pelo compilador sem aviso; usar `%2C`. Vale para `globals.css` (site e painel) e `lp-casar.css`.
- **Redefinir senha (Supabase):** o e-mail aponta para `/api/casar/auth/callback`, que precisa estar nas Redirect URLs do projeto Supabase.
- **E-mails:** só saem com `RESEND_API_KEY` e `LP_CASAR_EMAIL_FROM` configurados. Sem isso, os avisos ficam só no painel (números nos menus).
- **Fora de propósito:** cartão, boleto, saldo real, taxas, shopping/cashback, cartão postal físico e venda de domínio pelo site dependem de contrato com intermediador, gráfica ou registrador. Não simular esses recursos.
- **Pendências:** sem limite de envios por IP nos formulários públicos (só campo invisível e teto por site). Texto dos termos precisa de revisão jurídica. Backend Supabase ainda não testado de ponta a ponta. Definir preço do serviço antes de divulgar.

## Liberação de acessos (LP Casar e LP Memórias)

Pedido da cliente: os dois serviços exigem cadastro e só funcionam depois da liberação de um administrador, em `/admin/acessos`.
Tabela `service_access` (migration 0023), regras em `lib/acesso.ts`, tela do pedido em `components/site/AccessGate.tsx`.

- **LP Casar:** sem liberação, não cria nem edita o site, e o site do casal fica fora do ar para os convidados (`publicSiteBySlug`).
- **LP Memórias:** liberar cria a linha em `memorias_clients`; depois falta vincular o cliente ao evento. Conta da equipe não pode ser cliente.
- **Mesma conta nos dois:** desativar ou excluir em Clientes não bloqueia o login nem apaga o site da LP Casar.
- **Aviso por e-mail:** cada pedido novo avisa `ACCESS_NOTIFY_TO` pelo Resend (`lib/acessoAviso.ts`). Sem essa variável ou sem `RESEND_API_KEY`, fica só o número no menu.
- **Google:** as duas páginas seguem com `noindex`. Só tirar com pedido explícito.

## Assistente de IA do painel (fases 1 e 2)

Botão "Assistente" fixo em todo o `/admin` (só `admin` e `usuario_avancado`), que abre um painel lateral. A equipe escreve,
dita (reconhecimento de voz do próprio navegador, sem custo) ou anexa foto, print, PDF ou conversa `.txt` do WhatsApp, e a IA
transforma isso em clientes, eventos, agenda, contas, fornecedores, oportunidades e convidados, além de responder perguntas
sobre agenda e finanças. Ao abrir, mostra um resumo do dia calculado direto do banco (sem IA).

- **Código:** `src/lib/assistente/` (ciclo em `agente.ts`, ações de escrita em `acoes.ts`, consultas em `consultas.ts`,
  ferramentas e instruções em `ferramentas.ts`/`instrucoes.ts`), rotas em `src/app/api/admin/assistente/`, tela em
  `src/components/admin/AssistantPanel.tsx`.
- **Nada é gravado sem confirmação:** a IA só lê na hora; para gravar ela chama `propor_acoes`, que valida tudo (inclusive se os
  ids citados existem) e vira um cartão. O clique em "Confirmar" chama `api/admin/assistente/executar`, que valida de novo e grava.
- **Permissões:** leitura e gravação usam o cliente Supabase da sessão de quem está logado, nunca a service role: o RLS vale como
  em qualquer tela. Cada confirmação fica registrada em `ai_actions`.
- **Modelo:** Claude Opus 5.5 (`claude-opus-5-5`) pela API da Anthropic, com esforço `medium`, cache de prompt e o fallback de
  recusa do servidor (`server-side-fallback-2026-07-01`). Precisa de `ANTHROPIC_API_KEY` (local e na Vercel). Cada chamada registra o uso de tokens no log do servidor (`[assistente] uso`).
- **Histórico:** fica no `sessionStorage` da aba e é reenviado inteiro a cada mensagem, sem edições (exigência da API para o
  raciocínio do modelo). Anexos sobem para a Files API da Anthropic e entram no histórico só como `file_id`, para o corpo do pedido
  ficar abaixo do limite de ~4,5 MB da Vercel. "Nova conversa" apaga esses arquivos.
- **Migration 0020** (`ai_actions`, `event_suppliers`, campos de pedido em `opportunities`): sem ela, o resto funciona; o log não é
  gravado, os dados do pedido da oportunidade vão para as observações e "fornecedor no evento" avisa que falta a migration.
- **Desligado por padrão:** o botão só aparece com `ASSISTENTE_PAINEL=ligado` e `ANTHROPIC_API_KEY` no ambiente. Em 12/2026 a decisão foi usar só pela assinatura (skill `lp-gestao`), então ele fica desligado até haver créditos na API.
- **Uso pessoal pela assinatura:** a assinatura do Claude não pode alimentar o painel (só a API, paga por uso). Para uso pessoal,
  a skill `.claude/skills/lp-gestao/SKILL.md` ensina o Claude Code (ou um Projeto no app Claude, colando o texto nas instruções) a
  operar o banco pelo conector do Supabase, com as mesmas regras do painel: confirmação antes de gravar, nada de apagar, busca antes
  de criar, horário de Manaus. Nesse modo não há a trava do sistema nem RLS (o conector tem acesso total): a confirmação depende do Claude.
- **Pendências:** `event_suppliers` ainda não aparece nas telas de evento (só pelo assistente). Integração oficial com WhatsApp e
  Instagram (webhook da Meta) é a fase 3; por enquanto as conversas entram coladas ou exportadas.

## Financeiro por empresa e notas fiscais

O financeiro do painel controla três empresas (LP, W2 e Tacacaria), sempre separadas. Schema em `supabase/migrations/0021_empresas_notas_fiscais.sql`.

- **Seletor:** `components/admin/CompanyPicker.tsx`, em Contas a Pagar, Contas a Receber, Notas Fiscais e na aba Financeiro do dashboard. A aba Geral e o assistente usam só a LP.
- **Acesso:** `can_access_company()` no RLS. `admin` vê todas; `usuario_avancado` só as empresas com `companies.staff_access = true` (hoje, a LP).
- **Notas:** `/admin/financeiro/notas-fiscais` registra notas já emitidas fora do painel (não emite). A nota cria as parcelas em `accounts_receivable` (`invoice_id`) pela função `create_invoice`; a situação é calculada em `lib/financeiro.ts`, nunca gravada.
- **Vencimento:** opcional na nota à vista (`0022_vencimento_opcional.sql`). Sem data, a parcela fica em aberto e nunca aparece como vencida; compare datas com `venceu()`.
- **Cadastros:** clientes, fornecedores e eventos são da LP. Nas outras empresas o nome é livre (`counterparty`).
- **Arquivos:** bucket privado `notas-fiscais`, em `<empresa>/<nota>/`.
- **Pendência:** o leitor de XML foi testado só com exemplos montados, não com uma nota real.

## Identidade visual (não mexer sem pedido explícito)

Paleta de cores (definida em `:root` no `globals.css`):
- `--navy: #182c52` / `--navy-deep: #0c1830` — azul-marinho, cor principal da marca
- `--cream: #faf6ef` — fundo padrão
- `--taupe: #b6a48d` — seção de Serviços
- `--gold: #ab7f3f` — acentos, botões primários, "brilho" decorativo
- `--espresso: #352b22` — texto padrão

Tipografia: Playfair Display (itálico, títulos), Cormorant Garamond (citações), Jost (corpo/UI).

Elemento de assinatura: um "brilho"/estrela de 4 pontas (SVG `#ic-spark`) usado como
motivo decorativo recorrente (divisores, selos, partículas flutuantes no Hero) — isso
veio do logo original da marca e foi identificado como elemento a reforçar no design.

Diferencial de negócio destacado no site: **"Especialista em casamentos católicos"** —
aparece como selo no Hero e na seção Sobre, e como item de destaque no pacote Completo.
Não é um "nicho" genérico como os outros (15 anos, formaturas etc.) — é tratado
visualmente como uma credencial à parte.

## O que falta / próximos passos possíveis

- [x] Migration `0001_init.sql` aplicada no projeto Supabase real (via MCP) — as 6
      tabelas, RLS e dados de seed já existem no banco remoto.
- [x] Tipos TypeScript reais gerados a partir do schema (`mcp__supabase__generate_typescript_types`)
      em `src/lib/database.types.ts`. `src/lib/types.ts` deriva os aliases nomeados
      (`ServiceRow`, `LeadRow` etc.) desse arquivo — para regenerar após uma mudança de
      schema, rode a mesma ferramenta de novo e substitua o conteúdo de `database.types.ts`.
      `EventStatus`/`MediaType` continuam como unions manuais (o Postgres não expõe
      `check constraints` em colunas `text` como enum, então o codegen tipa essas colunas
      como `string` genérico); por isso alguns pontos de leitura fazem um cast explícito
      para o tipo estreito (`as LeadRow[]`, `as PortfolioItemRow[]`) — o runtime já garante
      os valores via constraint no banco.
- [x] Build testado (`npm install && npm run build`) — compila e tipa limpo.
- [x] Múltiplos usuários administrativos com níveis de acesso (`admin` /
      `usuario_avancado` / `cliente` reservado) — `/admin/usuarios`, ver seção RLS acima.
- [ ] E-mail de notificação quando um lead novo chega (ex: via Resend)
- [ ] Área própria para o papel "Cliente" (hoje só existe o enum/gating, sem tela real)
- [ ] Página de álbum individual por casamento (hoje o portfólio é uma galeria única,
      sem agrupamento por evento)

## Convenções do código

- Componentes do site público ficam em `src/components/site/`, os do admin em
  `src/components/admin/`.
- Toda tela do admin que precisa de interatividade (formulários, upload, gráficos) é
  Client Component (`"use client"`) e busca/grava dados direto com o cliente Supabase do
  navegador (`src/lib/supabase/client.ts`) — a segurança fica por conta do RLS, não da UI.
- A home (`src/app/page.tsx`) é Server Component e busca os dados via
  `src/lib/data.ts` (cliente Supabase de servidor) — isso mantém a home rápida e
  indexável, sem esperar JavaScript no navegador para mostrar conteúdo.
- `revalidate = 60` na home: mudanças feitas no admin aparecem no site público em até
  1 minuto, sem precisar de novo deploy.
- **`middleware.ts` tem que ficar em `src/middleware.ts`**, nunca na raiz do projeto —
  como o app usa a pasta `src/`, o Next.js só reconhece o middleware lá. Na raiz, ele é
  silenciosamente ignorado (sem erro, sem aviso) e `/admin/*` fica sem proteção nenhuma;
  isso já aconteceu uma vez neste projeto.
- Ações que precisam de privilégio total sobre usuários (criar, redefinir senha,
  ativar/desativar) só existem como rotas server-side em `src/app/api/admin/users/*`,
  usando `createServiceRoleClient()` (`src/lib/supabase/server.ts`) — nunca no cliente,
  e cada rota confere com `requireAdmin()`/`requireActiveUser()`
  (`src/lib/supabase/admin-guard.ts`) que quem está chamando tem permissão antes de
  fazer qualquer coisa.
