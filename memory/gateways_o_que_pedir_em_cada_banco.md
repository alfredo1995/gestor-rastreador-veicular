# O que pedir em cada banco para ligar a cobranca

Levantado em 11/09/2026, a pedido do dono ("deixa tudo configurado"). O que da
para deixar pronto **sem credencial** esta pronto; o resto depende de abrir a
conta e copiar de la. Versao de tela: artefato
`https://claude.ai/code/artifact/fd97e567-7eec-439d-95f7-8a28b2633978`.

## Estado medido em 11/09/2026

    empresa 2 (APOLLOSAT, real) .... asaas, chave de PRODUCAO (colunas antigas)
    empresa 5 (Frota Segura, teste)  mercadopago, credencial TEST-
    efi, inter, cora ............... sem credencial em empresa nenhuma

## Tres regras do desenho, que mudam a pergunta

1. **Cada empresa usa UM gateway por vez** (`tenants.integ_billing_tipo`). As
   credenciais dos outros ficam guardadas em `tenant_integrations`, uma linha
   por tipo — trocar de banco e so o seletor, sem recadastrar.
2. **Salvar credencial TORNA aquele gateway o ativo**: `PUT /cobrancas/gateway`
   faz `escolherGateway` antes de gravar. Colar um por vez, e deixar por ultimo
   o que deve ficar valendo.
3. **Os campos da tela saem de `registro.credenciais`** — o mesmo lugar que o
   adaptador le. Conferido no navegador, medindo a LARGURA de cada campo (a
   licao do ICCID de 08/09): asaas 3, efi 3, mercadopago 2, cora 3, inter 4,
   todos com largura util.

## Asaas — falta a chave de SANDBOX (decisao do dono em 11/09)

Nao copiar a chave de producao da APOLLOSAT para empresa de teste: ali toda
emissao cria cobranca de verdade, contra o CPF que estiver no cadastro.

    sandbox.asaas.com > criar conta de teste
    perfil > Integracoes > API          -> chave `$aact_hmlg_...`
    Integracoes > Webhooks              -> cadastrar o endereco de aviso

    Chave de API ...... $aact_hmlg_...
    URL da API ........ https://api-sandbox.asaas.com/v3
    Token do webhook .. o mesmo texto posto no webhook do Asaas

**URL em branco = PRODUCAO** (`url.includes('sandbox')` e o que decide, em
`carregarConfigAsaas`). A chave sozinha nao separa ambiente.

## Mercado Pago — ligado em teste; falta a de producao

    Suas integracoes > aplicacao > Credenciais de producao
    Access Token: APP_USR-...   (teste: TEST-...)

Webhook no painel deles e OPCIONAL desde 11/09: cada cobranca leva
`notification_url`. Cadastrar so serve para conferir a assinatura
(`x-signature`), e ai o segredo vai no campo "Segredo do webhook".

**Mesma URL nos dois ambientes** — nada na tela muda ao trocar a credencial.

## Efi — FEITA em 16/09/2026, e o caminho fica registrado

    conta Efi > "Efi para negocios" > upgrade para **Efi Pro**   <- o passo que faltava
    API > Aplicacoes > Criar aplicacao > escopo "Emissao de cobrancas"
    copiar o par de HOMOLOGACAO (cada aplicacao nasce com dois)

    URL da API ........ https://cobrancas-h.api.efipay.com.br   (o "-h" e a homologacao)

**A area de API so aparece na modalidade Efi Pro.** Conta "Efi Para voce" (PF
comum) nao tem o menu. O upgrade e gratuito, vale para PESSOA FISICA (nao pede
CNPJ), acontece na mesma conta sem perda de dado, e e **IRREVERSIVEL**. Pede o
tipo de negocio e termina com a **assinatura eletronica** do titular.

**Nao pede certificado.** O `.p12` e da API Pix e da API Pagamentos, que sao
outras — a propria tela avisa isso depois de criar a aplicacao.

**A emissao leva ~16 segundos.** Quem mexer em timeout precisa saber.

**Sem chave Pix cadastrada na conta, o boleto sai sem QR Code.** Medido: a
conta tinha zero chaves, e o campo `pix` simplesmente nao veio na resposta.

## Banco Inter — depende de conta PJ, e isso foi MEDIDO em 16/09/2026

**A conta que existe hoje e PESSOA FISICA, e nela o caminho abaixo nao existe.**
O Internet Banking foi aberto e percorrido nesse dia: o menu e Inicio / Conta
Digital / Transacoes / Cartoes / Investir / Inter Shop, e **nao ha "Solucoes
para sua empresa" nem area de integracao** — a API Banking e produto de PJ.
Nao adianta procurar noutro menu: nao esta escondido, nao esta la.

O login tambem nao tem senha: e QR Code lido pelo Super App. Nao ha "mandar
token para o celular" — o celular E o segundo fator, e so o dono entra.

Duas vezes nesse dia a resposta "tenho a credencial" se referia, sem querer, a
credencial da CORA: os dois `.zip` em Downloads (`cert_key_cora_stage` e
`cert_key_cora_production`) tem emissor `O=CoraBank`. **Conferir o emissor do
certificado antes de gastar o dia** resolve em dez segundos:

    openssl x509 -in certificate.pem -noout -issuer

Quando a conta PJ existir:

    Internet Banking PJ > Solucoes para sua empresa > Nova Integracao (API)
    escopo de cobranca: boleto-cobranca.read E boleto-cobranca.write
    guardar client_id e client_secret (o SECRET aparece UMA vez)
    baixar certificado (.crt) e chave privada (.key), em PEM
    ambiente SANDBOX: https://cdpj-sandbox.partners.uatinter.co

Os quatro campos sao colados como TEXTO (o conteudo inteiro do PEM, do
`-----BEGIN` ao `-----END`); arquivo nao sobe. Sandbox existe
(`cdpj-sandbox.partners.uatinter.co`) e tambem nasce dentro da conta.

**O certificado vale 1 ano e nao renova no lugar** — vencido, exige gerar
integracao nova. O vigia avisa antes.

## Cora — fora do pedido, mesma familia do Inter

Tem adaptador escrito e pede certificado + chave de conta PJ. Stage em
`matls-clients.api.stage.cora.com.br`.

## O que eu faco quando a credencial chegar

1. Colar em Cobrancas > Gateway de cobranca, **na empresa de teste**
   ([[nunca-testar-com-cliente-real]]).
2. `Testar conexao` — autentica e nao escreve nada.
3. Emitir UMA cobranca de teste e conferir a baixa pelo aviso do banco.
4. So entao `exercitado` vira `true` no registro, e a tela para de dizer "nao
   homologado".
