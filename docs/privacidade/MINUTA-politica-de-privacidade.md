> ## ⚠️ MINUTA — precisa de revisão jurídica antes de publicar
>
> Este texto foi escrito por quem conhece **o sistema**, não a lei. O que ele
> tem de valioso é a parte factual: os dados listados aqui são exatamente os
> que o RASTOR guarda, conferidos contra o schema por
> `dados-pessoais.catalogo.ts` e por uma guarda automática que reprova tabela
> nova sem classificação.
>
> O que **precisa** de advogado antes de ir ao ar:
>
> | O quê | Por quê |
> |---|---|
> | As bases legais indicadas | "Legítimo interesse" exige teste de proporcionalidade documentado, que não está feito |
> | Os prazos de retenção | Envolvem prazo prescricional civil, fiscal e trabalhista |
> | O texto de responsabilidade | Define o que a empresa promete, e promessa vira obrigação |
> | A relação controlador × operador | Precisa casar com o contrato assinado entre RASTOR e a empresa contratante |
>
> **Publicar isto sem revisão é pior do que não ter política**: a política
> publicada é a promessa pela qual se responde.
>
> **Conferência factual contra o código em 16/09/2026:** seções 3, 4, 5 e 8
> ajustadas (bloqueio de rastreamento pela régua, prazo de NPS, trilha de
> auditoria existente, prazo de cadastro que não é parâmetro do sistema).

---

# Política de Privacidade — {{empresa_nome}}

_Última atualização: {{data}}_

## 1. Quem somos, e em que papel

{{empresa_nome}}, inscrita no CNPJ {{empresa_cnpj}}, presta serviço de
rastreamento veicular e usa a plataforma RASTOR para operar esse serviço.

Nesta relação:

- **{{empresa_nome}} é a controladora** dos seus dados: é ela quem decide
  quais dados coleta e para quê.
- **O RASTOR é o operador**: processa os dados por conta e ordem da
  {{empresa_nome}}, e não os usa para finalidade própria.

Isso importa para você: **os pedidos sobre seus dados são feitos à
{{empresa_nome}}**, no canal indicado na seção 7.

## 2. O que coletamos

### 2.1 Cadastro

Nome, CPF ou CNPJ, e-mail, telefone, WhatsApp e endereço.

**Para quê:** identificar de quem é o veículo, emitir cobrança e prestar
suporte. Sem esses dados o serviço não existe.

### 2.2 Localização do veículo

Latitude, longitude e o endereço correspondente, do veículo em que o
rastreador está instalado.

**Para quê:** é o serviço contratado — mostrar onde o veículo está.

> **Dizemos isto com todas as letras:** a localização de um veículo ao longo
> do tempo revela onde a pessoa mora, trabalha, com quem convive, a que horas
> sai e a que horas volta. É o dado mais sensível que guardamos, e por isso
> ele tem prazo de descarte próprio (seção 4) e nunca é usado para finalidade
> diferente da contratada.

### 2.3 Execução do serviço

Endereço do atendimento, fotos da instalação, assinatura de quem recebeu o
serviço, e o registro do que foi verificado no veículo.

**Para quê:** provar como o serviço foi entregue, em caso de disputa.

> As fotos da instalação mostram **onde o rastreador foi escondido no
> veículo**. Por isso elas nunca ficam em endereço público: o acesso passa
> sempre por autenticação e confere a qual empresa a ordem pertence.

### 2.4 Cobrança

CPF e telefone do pagador, valores e vencimentos.

**Para quê:** emitir a cobrança e cumprir obrigação fiscal.

### 2.5 Comunicação

Número de telefone e o **texto** das mensagens enviadas por WhatsApp, SMS e
e-mail, além das respostas de pesquisa de satisfação.

**Para quê:** avisar sobre vencimento, agenda e conclusão de serviço.

## 3. O que NÃO fazemos

- Não vendemos seus dados.
- Não usamos sua localização para finalidade diferente da contratada.
- Não fazemos decisão automatizada que afete você sem revisão humana.

> **Ponto que exige atenção da revisão jurídica:** o sistema tem duas rotinas
> automatizadas sobre inadimplência. (1) `marcar-inadimplentes` só muda a
> classificação do cliente — não bloqueia nada. (2) A **régua de cobrança**,
> quando a empresa a configura com um passo de bloqueio e liga o job diário,
> **suspende o rastreamento** (o cliente deixa de ver o veículo; o veículo não
> é imobilizado) e pode marcar o cliente como cancelado, sem revisão humana
> caso a caso (`backend-node/src/modules/dunning/dunning.worker.ts` e
> `dunning.bloqueio.ts`; o job vem desligado por padrão). As duas são decisões
> automatizadas no sentido do art. 20 da LGPD. A afirmação "Não fazemos decisão
> automatizada que afete você sem revisão humana" acima **só é verdadeira** se a
> empresa não ligar a régua com bloqueio.

## 4. Por quanto tempo guardamos

| Dado | Prazo |
|---|---|
| Cadastro | {{retencao_cadastro}} |
| Histórico de rota | {{retencao_historico_rota_dias}} |
| Mensagens enviadas | {{retencao_mensagens_dias}} |
| Interessados que não contrataram | {{retencao_leads_dias}} |
| Respostas de pesquisa de satisfação | {{retencao_nps_dias}} |
| Faturas e notas fiscais | 5 anos (prazo fiscal) |
| Contratos assinados | Enquanto puderem ser discutidos |

> Quando um prazo aparecer como **"não apaga"**, é porque ele ainda não foi
> definido no sistema — e isso precisa ser resolvido antes de publicar.
>
> Nota técnica (16/09/2026): os prazos de rota, mensagens, interessados e
> pesquisa são parâmetros da empresa e aplicados pelo job diário
> `retencao-de-dados`. **Não existe** parâmetro `retencao_cadastro` no sistema:
> o prazo do cadastro precisa ser preenchido à mão, e nada o aplica
> automaticamente (o descarte do cadastro é pela eliminação a pedido do titular).

## 5. Com quem compartilhamos

Apenas com quem é necessário para o serviço funcionar:

- **Plataforma de rastreamento** — recebe e devolve a posição do veículo.
- **Gateway de pagamento** — recebe nome, CPF e valor para emitir a cobrança.
- **Provedor de mensagens** — recebe o número e o texto da mensagem (WhatsApp, SMS ou servidor de e-mail, conforme a empresa configurar).
- **Emissor de nota fiscal** — recebe os dados exigidos pela legislação.

Nenhum deles recebe mais do que precisa para a própria função.

## 6. Seus direitos

Você pode pedir, a qualquer momento:

- **Confirmação e acesso** — o que temos sobre você.
- **Correção** de dado incompleto ou desatualizado.
- **Portabilidade** — receber seus dados em formato estruturado.
- **Eliminação** dos dados tratados com base no seu consentimento.
- **Informação** sobre com quem compartilhamos.
- **Revisão** de decisão automatizada.

### O que a eliminação alcança, e o que não alcança

Quando você pede eliminação, o sistema:

- **apaga** o histórico de posições, as mensagens enviadas, as fotos da
  instalação e as respostas de pesquisa;
- **anonimiza** seu cadastro — nome, CPF, telefone, e-mail e endereço saem, e
  o registro deixa de identificar você.

**O que permanece, e por quê:** faturas, notas fiscais e contratos assinados
são documentos que a lei obriga a guardar, e não são nossos para apagar. Eles
ficam sem os dados que identificam você, sempre que isso for possível sem
descaracterizar o documento.

Dizemos isso antes porque prometer "apagamos tudo" e manter a nota fiscal
seria uma promessa que não conseguiríamos cumprir.

## 7. Como falar conosco

**Encarregado pelo tratamento de dados (DPO):** {{encarregado_nome}}
**E-mail:** {{encarregado_email}}

Respondemos em até 15 dias, conforme o art. 19 da LGPD.

## 8. Segurança

O que o sistema faz hoje, de fato:

- Senha guardada com bcrypt, nunca em texto legível.
- Credenciais de integração cifradas em AES-256 no banco.
- Conexão sempre por HTTPS.
- Fotos de instalação e assinaturas **não** acessíveis por link público:
  o acesso passa pela API, que confere a empresa dona do registro.
- CPF e segredos removidos dos registros de log.
- Isolamento entre empresas verificado por testes automáticos.
- Backup diário, com restauração testada toda semana.

- Trilha de auditoria: o sistema registra quem alterou o quê, e quando (sem
  gravar os valores alterados), e mantém registro dos atos enviados para fora
  — cobranças, mensagens, bloqueios.

## 9. Mudanças nesta política

Avisaremos por e-mail e pelo painel quando esta política mudar de forma
relevante. A data no topo é sempre a da última versão.
