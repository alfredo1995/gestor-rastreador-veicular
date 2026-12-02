# O aplicativo não vai para a loja — e isso é uma decisão, não um esquecimento

**Decidido em 08/09/2026 pelo dono do sistema**, depois de eu apresentar as duas
saídas possíveis. Ele fica **em espera declarada**.

O check-list dos quatro eixos registrava o app como *escrito, desarmado*, com a
observação que originou esta página:

> Código pronto que ninguém usa envelhece igual: a API muda e o app só descobre
> no dia em que alguém publicar. Decidir se vai à loja ou entra em espera
> declarada — **as duas são respostas; o silêncio não é.**

Esta página é a resposta.

## Por que não agora

Publicar exige três coisas que não dependem de código:

| | |
|---|---|
| **Conta Apple Developer** | US$ 99/ano, e a revisão da Apple leva dias |
| **Conta Google Play Console** | US$ 25, uma vez |
| **Alguém para atender a loja** | política de privacidade publicada, respostas à revisão, atualização a cada quebra de compatibilidade |

E o custo real não é o dinheiro: é que **um app publicado passa a ser um
compromisso permanente**. Toda mudança de API que quebre o contrato vira um
aplicativo quebrado na mão de um cliente, e a correção depende do ciclo de
revisão da loja — não do próximo deploy.

Hoje o sistema tem uma empresa com dado real e o painel web resolve tudo. O
compromisso não se paga.

## O gatilho — o que faz esta decisão ser revista

Qualquer um destes:

1. **Um técnico de campo pedir.** É o único perfil para quem o app resolve algo
   que o navegador não resolve: ordem de serviço no celular, foto da instalação,
   assinatura do cliente na tela — tudo isso acontece na rua, e o `mobile/` já
   tem essas telas.
2. **Uma segunda empresa entrar em operação com equipe própria de instalação.**
3. **O painel web deixar de servir no celular.** Hoje ele é PWA instalável (sem
   modo offline: `public/sw.js` é um *kill switch*) e serve; se
   alguma tela deixar de funcionar no navegador do telefone, o app deixa de ser
   redundante.

## O que impede o código de apodrecer enquanto espera

Este é o risco real da espera, e ele está coberto:

- **`npx tsc --noEmit` roda no CI** (job `mobile`), a cada push. Mudança de
  contrato que quebre o app aparece ali, e não na loja.
- **O `LoginResponse` é tipado com os campos que a API devolve.** Foi o que
  fez o segundo fator entrar no app no mesmo dia em que entrou no painel: sem o
  tipo, ele cairia em "credenciais inválidas" e mandaria conferir a senha que a
  pessoa acabou de acertar.
- **`backend-node/src/config/portabilidade.test.ts` cobre `mobile/src`** — nenhum
  domínio escrito no código (a exceção declarada é `mobile/src/config.ts`, que lê
  `app.json` → `extra.apiBaseUrl`/`webUrl`). Isso importa mais aqui do que no servidor: o app é **compilado**, e
  um domínio embutido viajaria para a loja apontando para o painel da primeira
  empresa.
- **`npm audit` do app é relatado no CI**, sem barrar. As falhas abertas são do
  Expo CLI/Metro — o empacotador, que não entra no `.apk`.

## Se a decisão mudar

O caminho é `eas build` (ainda não há `eas.json` no projeto; `eas build:configure`
o cria). Antes dele, cinco coisas para conferir — nenhuma está feita, e nenhuma
precisa estar enquanto a decisão for esta (reconferido em 16/09/2026):

1. `app.json`: `version` está em `1.0.0` e nunca foi incrementada; `ios.buildNumber`
   e `android.versionCode` não existem, e a loja os exige.
2. Ícone e *splash* são os de desenvolvimento.
3. Política de privacidade publicada numa URL — as duas lojas exigem, e o app
   trata dado pessoal (posição de veículo, cadastro de cliente).
4. As permissões declaradas precisam bater com o que o app usa de verdade;
   permissão pedida e não usada é motivo de recusa na revisão. Hoje o `app.json`
   declara câmera e fotos pelo plugin `expo-image-picker` (usado na foto da OS) e
   bloqueia `RECORD_AUDIO` no Android.
5. O app está atrás do painel: o mapa de 16/09/2026
   (`docs/arquitetura/arquitetura-rastor.json`) conta 7 telas reais, 26 de
   listagem e 10 *placeholders* que só abrem o painel web.
