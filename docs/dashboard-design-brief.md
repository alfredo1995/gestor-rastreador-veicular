> **Não descreve o RASTOR.** Este briefing é do sistema CentralMax e está nesta pasta por engano (ver `docs/README.md`). Conferido em 16/09/2026: não há rota `/dashboard` no painel RASTOR (o dashboard do tenant é `/` e o do super_admin é `/admin`, em `frontend/src/App.jsx`). Não use como referência do código deste repositório.

# Dashboard CentralMax, Briefing Visual

Documento de referência para replicar a aparência, hierarquia e comportamento da página `/dashboard` em outro sistema. Linguagem de design: Cupertino (iOS-inspired), com efeito frosted glass nas barras laterais, modo escuro automático e tipografia da família SF Pro.

---

## 1. Identidade visual

A interface segue a linguagem Cupertino, com superfícies brancas (claro) ou cinza muito escuro (escuro), tipografia SF Pro Display, raios de canto generosos e sombras quase imperceptíveis. As barras de navegação (sidebar e header) têm efeito frosted glass: fundo translúcido com `backdrop-filter: blur(20px) saturate(180%)`, deixando o conteúdo da página vazar suavemente por trás.

Sensação geral: limpo, espaçado, com pequenos toques de cor pontuais (KPIs) e o restante em tons neutros.

---

## 2. Paleta de cores

Cores principais, todas no padrão iOS:

| Token | Claro | Uso |
|---|---|---|
| Azul (primary) | `#007aff` | Botões primários, links, indicador ativo da sidebar, gráficos principais |
| Verde (success) | `#34c759` | Sucesso, finalizados, indicador de online |
| Laranja (warning) | `#ff9500` | Avisos, prestadores, serviços |
| Vermelho (danger) | `#ff3b30` | Crítico, tickets, beneficiários |
| Roxo (purple) | `#af52de` | Variantes |
| Indigo | `#5856d6` | Variantes |
| Teal (secondary) | `#30b0c7` | Acento secundário |
| Amarelo | `#ffcc00` | Alerta leve |

Cores de superfície e texto:

| Token | Claro | Escuro |
|---|---|---|
| Fundo da página | `#f2f2f7` | `#000000` |
| Card | `#ffffff` | `#1c1c1e` |
| Texto primário | `#1c1c1e` | `#f2f2f7` |
| Texto secundário | `#3c3c43` | `#ebebf5` |
| Texto muted | `#8e8e93` | `#8e8e93` |
| Separador | `rgba(60,60,67,0.12)` | `rgba(84,84,88,0.65)` |

Cada cor base tem uma variante "light" (10% a 12% de opacidade), usada como fundo de badges, ícones internos e barras de progresso. Por exemplo, o azul light é `rgba(0,122,255,0.10)`.

---

## 3. Tipografia

Família principal: `-apple-system, "SF Pro Display", "SF Pro Text", Inter, "Segoe UI", Roboto, sans-serif`. Tamanho base do corpo: 15 px, peso 400, line-height 1.5.

Hierarquia de títulos (títulos têm `letter-spacing: -0.022em` para o look Apple):

- H1: 28 px, peso 700
- H2: 22 px, peso 700
- H3: 18 px, peso 600
- H4: 16 px, peso 600

Família monoespaçada (placas, CNPJ, números): `"SF Mono", "Fira Code", "JetBrains Mono", Menlo, monospace`, com features `tnum` e `zero` para números tabulares.

Iconografia: Material Icons Round (ou equivalente que mantenha o desenho arredondado).

---

## 4. Espaçamento e raios de canto

Espaçamentos típicos entre cards: 12 px (gap interno do carrossel) e 24 px (gap entre cards principais e margem inferior dos blocos). Padding interno dos cards principais: 30 px (tela ≥1200 px), 24 px (tela média) e 16 px (mobile).

Raios de canto:

- 8 px para chips/botões pequenos
- 10 px para inputs e badges quadradas pequenas
- 12 px para botões padrão
- 14 px para cards principais
- 20 px para badges em formato pílula e modais
- 50% para avatares circulares

---

## 5. Sombras

Sombras Cupertino, sempre suaves e em duas camadas:

- Padrão: `0 1px 3px rgba(0,0,0,0.06), 0 2px 8px rgba(0,0,0,0.04)`
- Ao passar o cursor em cards clicáveis: `0 4px 12px rgba(0,0,0,0.08), 0 8px 24px rgba(0,0,0,0.06)` combinada com `transform: translateY(-2px)`

No modo escuro, opacidade da sombra sobe para 0.4 ou 0.5, simulando profundidade em fundo preto.

---

## 6. Estrutura geral da tela

Layout em três zonas fixas:

1. **Sidebar** à esquerda, fixa, 270 px de largura, fundo branco com transparência 85%, blur 20 px, borda direita 1 px no separador. Pode colapsar para 87 px (modo "mini") mostrando só ícones, e ao passar o cursor expande de novo. Em telas abaixo de 1200 px, a sidebar some e vira menu off-canvas (entra deslizando da esquerda quando aberta).
2. **Header** no topo, 64 px de altura, mesmo efeito frosted glass. Contém à esquerda o botão hambúrguer mais o nome da central, e à direita o nome do usuário, badge do perfil em pílula azul claro, ícone de configuração e ícone de logout em forma circular (40 x 40 px).
3. **Conteúdo principal** ocupa o restante. Padding 30 px no topo e 24 px nas laterais (24 px e 20 px em telas médias, 16 px no mobile). Fundo na cor `--bg-secondary`.

A sidebar agrupa os links em seções com cabeçalho em maiúsculas pequenas (12 px, peso 700, cor cinza médio), com 24 px de margem superior entre seções. Cada link tem 10 px de padding, raio 10 px, ícone à esquerda com gap de 15 px e fonte 14 px. Estados:

- Hover: fundo azul a 8% e texto azul.
- Ativo: fundo azul cheio (`#007aff`) e texto branco.

---

## 7. Carrossel superior de KPIs (10 cards)

Logo abaixo do header, antes de qualquer outra coisa, vem uma grade de 10 cards compactos coloridos. Eles funcionam como um painel rápido de números: Atendimentos, Em Aberto, Prestadores, Beneficiários, Veículos, Empresas, Planos, Serviços, Operadores, Tickets.

Características de cada card:

- Largura controlada por grade de 5 colunas em telas grandes (caindo para 4, 3 e 2 colunas conforme estreita)
- Padding 14 px vertical, 12 px horizontal, raio 12 px
- Conteúdo centralizado em coluna: ícone, título, número
- Ícone em quadradinho 36 x 36 px, raio 10 px, fundo na cor "light" da família, ícone na cor cheia
- Título em 11 px, maiúsculas, peso 600, espaçamento 0.3 px
- Número em 22 px, peso 700, espaçamento -0.02 em, line-height 1
- Hover sutil: `translateY(-2px)` mais sombra leve

Cada card carrega uma família de cor. A regra é: o fundo do card é a versão "light" da cor (10% a 12%) e o ícone, título e número assumem a cor cheia. Família atribuída por posição:

| Posição | Cor de família |
|---|---|
| Atendimentos | azul |
| Em Aberto | azul mais claro (info) |
| Prestadores | laranja |
| Beneficiários | vermelho |
| Veículos | verde |
| Empresas | teal |
| Planos | azul |
| Serviços | laranja |
| Operadores | azul mais claro (info) |
| Tickets | vermelho |

Resultado: a faixa parece um mosaico pastel de números importantes, lido em milissegundos.

---

## 8. Linha 1, Visão Geral mais painel lateral

Logo abaixo do carrossel, uma linha em duas colunas:

**Coluna esquerda, 8 de 12 (66,6%)**: card "Visão Geral".

- Título "Visão Geral" em 18 px peso 600, com subtítulo cinza "Atendimentos por mês (últimos 6 meses)" em 14 px logo abaixo
- Corpo do card dividido em duas regiões lado a lado: gráfico à esquerda e lista de KPIs à direita (largura mínima 200 px)
- Gráfico de barras simples: 6 barras, fundo da área com gradiente azul tênue (de `rgba(93,135,255,0.08)` no topo até transparente embaixo), 280 px de altura, gap de 8 px entre barras. Cada barra é azul cheia com 80% de opacidade, raio nos cantos superiores (4 px), largura máxima 20 px. Abaixo de cada barra: o mês em duas letras (cinza, 11 px) e o total em peso 700 (12 px)
- Painel lateral lista em coluna três métricas: "Este mês" com ícone azul em quadradinho 40 x 40 px e número em 24 px peso 600, depois "Finalizados (mês)", "Em aberto agora" e "Hoje", cada um precedido por um pontinho colorido de 8 x 8 px (azul, teal e verde respectivamente)

**Coluna direita, 4 de 12 (33,3%)**: dois mini cards empilhados verticalmente.

- Cada mini card tem padding 30 px, fundo branco, raio 14 px, sombra padrão e disposição em duas colunas: à esquerda label, número e legenda; à direita o ícone em círculo 48 x 48 px com fundo na cor light da família e ícone na cor cheia
- O primeiro card é "Prestadores Online" (família verde, ícone de ferramenta), o segundo é "Beneficiários Ativos" (família teal, ícone de pessoas)
- Label em 14 px, peso normal, cor texto secundário; número em 24 px peso 600; legenda do tipo "de 320 cadastrados" em peso 600 mais "cadastrados" em peso normal mais leve

---

## 9. Linha 2, três cards lado a lado

Três cards em colunas iguais (4 de 12 cada).

**Coluna 1: Resumo da Semana**

Card branco padrão. Título "Resumo da Semana", subtítulo "Últimos 7 dias". Corpo é uma lista vertical de três itens com 20 px de gap. Cada item tem ícone à esquerda em quadradinho colorido 40 x 40 px, em seguida título em 15 px peso 600 e subtítulo em 14 px cinza, e à direita um badge com fundo light da cor e número em peso 600. Os três itens:

1. "Atendimentos" (azul, ícone telefone), badge azul
2. "Finalizados" (verde, ícone check), badge verde
3. "Tempo Médio" (vermelho, ícone relógio), badge vermelho com valor em minutos

**Coluna 2: Serviços Populares (accent card)**

Card especial com duas camadas. A camada externa é azul cheia (`#007aff`), com cabeçalho em texto branco: título "Serviços Populares" mais subtítulo "Top 5 (últimos 90 dias)" em branco a 70% de opacidade. Dentro dele, com margem de 16 px no topo e 8 px nas laterais, surge uma camada interna branca, raio 14 px, padding 24 px, sombra leve. Esta camada interna lista até 5 serviços, cada um com:

- Cabeçalho: nome do serviço (peso 600, 15 px) à esquerda, e à direita um badge claro com a porcentagem e o total (ex.: "32% (140)")
- Barra de progresso fininha (4 px de altura), fundo na cor light, preenchimento na cor cheia, raio 4 px, transição de 0.6s
- Cores rotacionam pela ordem: azul, teal, verde, laranja, vermelho

**Coluna 3: três mini cards centralizados**

Coluna em flex-column. Em cima, dois mini cards lado a lado (50% cada): "Veículos" e "Empresas". Embaixo, um mini card ocupando toda a largura: "Planos". Todos centralizados (texto e número), com label em 14 px cinza, número em 24 px peso 600 e legenda em 12 px muito cinza ("X ativos", "Y serviços").

---

## 10. Linha 3, tabela e card de boas-vindas

Outra linha em duas colunas (8 + 4).

**Coluna esquerda: tabela de Atendimentos Recentes**

Card padrão com cabeçalho de duas linhas: título "Atendimentos Recentes" mais subtítulo "Últimos registros". Logo abaixo, uma tabela com três colunas: ID, Status e Data. Cabeçalho da tabela em 12 px maiúsculas peso 600 cor muted, com borda inferior 1 px no separador. Linhas com 16 px de padding vertical, borda inferior 1 px e hover azul a 4%.

Cada linha de ID combina avatar circular (40 x 40 px, fundo azul light, número do ID centralizado em peso 700 cor azul) com bloco de texto: nome "Atendimento #123" em peso 600 e tipo (subtítulo) em 13 px cinza muted. A coluna Status mostra um badge colorido conforme o estado, em formato pílula com fundo na cor light e texto na cor cheia. A coluna Data mostra a data em peso 500.

Quando vazia, a tabela mostra uma única linha com mensagem cinza centralizada em 40 px de padding vertical.

**Coluna direita: card de boas-vindas**

Card padrão com conteúdo centralizado e padding 40 px na vertical, 30 px na horizontal. No topo, um círculo azul light de 64 x 64 px com ícone de "atividade" no centro em azul. Abaixo, um cumprimento "Bem-vindo, NOME" em estilo de título de card, depois subtítulo "Sistema de Gestão 24 Horas" e por fim uma frase descritiva curta em cinza muted, 14 px.

---

## 11. Comportamentos e animações

- Todos os cards entram com uma animação `slideUp` de 0.3 s (de baixo para cima, com fade) ao montar a página
- Cards clicáveis: hover sobe 2 px e troca a sombra para a versão "lg"
- Botões: ao pressionar, escala para 0.97
- Sidebar mini: hover sobre ela faz reabrir suavemente em 0.2 s
- Inputs: focus desenha um halo azul (`box-shadow: 0 0 0 3px rgba(0,122,255,0.15)`) e troca a borda para azul cheio
- Modais: backdrop com blur 8 px, conteúdo entra com fade mais leve scale-up

Tempo padrão de transição: 0.15 s a 0.2 s. Curva preferida: `cubic-bezier(0.16, 1, 0.3, 1)` (ease-out aplicado na entrada de elementos).

---

## 12. Modo escuro

Acionado automaticamente pela preferência do sistema operacional, e também via toggle manual (atributo `data-theme="dark"` na raiz). Quando ativo:

- Fundo de página vira preto puro `#000000`
- Cards viram cinza escuro `#1c1c1e`
- Texto principal vira branco quase puro `#f2f2f7`
- Separadores ganham mais opacidade
- Sombras ficam mais densas
- Header e sidebar mantêm o efeito frosted, agora sobre fundo preto translúcido

A paleta de cores principais (azul, verde, laranja, vermelho, roxo) não muda, mas os textos dentro de badges trocam para tons mais luminosos para garantir contraste (por exemplo, badge de sucesso usa `#66d77a` no escuro em vez de `#248a3d` do claro).

---

## 13. Responsividade

Pontos de quebra principais e o que muda em cada um:

| Largura | Comportamento |
|---|---|
| ≥1200 px | Sidebar visível e fixa, layout deslocado 270 px à direita. Carrossel em 5 colunas |
| 1100 a 1200 px | Carrossel cai para 4 colunas |
| 992 a 1199 px | Sidebar vira off-canvas (sai da tela), conteúdo ocupa 100%. Mini cards e linhas que eram "8 + 4" passam a ocupar 100% empilhados |
| 880 px | Carrossel vira 3 colunas. Gráfico de barras encolhe altura para 200 px |
| 600 a 880 px | Carrossel vira 2 colunas |
| ≤640 px | Body 14 px, H1 cai para 24 px. Toolbar e page-header empilham. Detail-grids viram coluna única. Padding dos cards cai para 16 px |

---

## 14. Hierarquia e leitura visual

A página foi pensada para ser lida em três batidas verticais:

1. **Primeira batida (carrossel):** o operador bate o olho e capta os 10 números principais em um quadro colorido de leitura instantânea
2. **Segunda batida (linha 1):** o gráfico mensal e os KPIs laterais contam a história do mês corrente, com prestadores e beneficiários ativos como contexto
3. **Terceira batida (linhas 2 e 3):** detalhes táticos da semana, ranking de serviços e os atendimentos mais recentes, no formato de lista para escaneamento rápido

A coloração é deliberadamente parcimoniosa: cor sólida só onde precisa de atenção (badge de status, ícone de KPI, accent card). Tudo que é estrutura, fundo de card e texto é neutro.

---

## 15. Princípios para preservar ao replicar

- Manter os raios de canto generosos (14 px nos cards, 20 px nas pílulas), porque eles definem o "ar" iOS
- Manter o frosted glass nas barras laterais, mesmo com leve degradação em navegadores antigos
- Sombras sempre em duas camadas e sempre sutis, nunca dramáticas
- Tipografia com tracking ligeiramente negativo nos títulos (`letter-spacing: -0.022em` em H1)
- Material Icons Round, nunca os ícones outline padrão, para preservar o desenho arredondado
- Cor cheia só pontual, fundos largos sempre na variante light a 10% a 12%
- Animação de entrada `slideUp` de 0.3 s nos blocos principais ao trocar de página
- Espaçamento vertical entre cards de 24 px é o que dá a sensação de respiração; reduzir abaixo disso "amassa" o layout
