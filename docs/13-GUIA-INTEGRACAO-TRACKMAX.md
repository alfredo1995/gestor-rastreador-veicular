# Guia de Integração Rastor → TrackMax

> Contrato de consumo da API TrackMax pelo sistema de gestão **Rastor** (Node 22 + Express 5 +
> Prisma). Escrito em 2026-08-14.
>
> **Fonte da verdade:** jar de produção decompilado em `_backups/decomp/org/traccar/`. As referências
> `arquivo:linha` deste documento apontam para lá. Onde a afirmação vem de observação e não de código,
> está marcado como tal.
>
> Base da plataforma: fork **Prorrac** sobre **Traccar 4.x tardia** (~4.10/4.11, Java 11). A
> documentação oficial do Traccar 4.11 serve de referência, mas **as customizações do fork têm
> precedência** e são o motivo deste documento existir.
>
> ---
>
> **Cópia de segurança.** O original vive em `API VERIFICAR/GUIA_INTEGRACAO_RASTOR.md`, fora deste
> repositório. Guardado aqui em 2026-08-14 a pedido, para ficar versionado junto do código que ele
> governa. Ver a nota de conformidade ao final: o que o RASTOR já cumpre e o que ainda não.

---

## 1. O princípio que governa tudo

**`PUT` é substituição total do objeto. Não existe `PATCH`, não existe merge no servidor.**

`BaseObjectResource.update` chama `manager.updateItem(entity)` com a entidade que veio no corpo, sem
mesclar com o estado anterior (`BaseObjectResource.java:222-224`). Todo campo ausente do payload é
gravado como nulo ou zero, em silêncio, com resposta 200.

Consequência prática, e única regra da qual todo o resto decorre:

> **O payload de escrita nunca nasce do formulário. Nasce sempre de um `GET` fresco do próprio
> registro.**

### 1.1 O incidente que originou este guia

O app Flutter, ao abrir a tela de dispositivos, editava **cada** dispositivo da lista para injetar o
atributo de âncora (estacionamento seguro). O payload montado não carregava `groupId`, e a
substituição total zerou o vínculo com o cliente em toda a frota do usuário.

Três características desse incidente que valem como aviso permanente:

- **Não é aleatório.** Cada dispositivo que passa pelo laço perde o vínculo de forma determinística.
  O que varia é quantos o laço alcança. Quem tem 300 veículos perde 300.
- **Parece travamento.** N requisições disparadas na abertura da tela saturam a fila de rede e o
  backend. O congelamento da interface e a perda de vínculo são o mesmo evento.
- **A API respondeu 200 em todas as chamadas.** Não há erro para monitorar. A detecção é por diff.

**Regra derivada, válida para todo o Rastor:** abrir não escreve, listar não escreve, sincronizar não
escreve. Nenhuma tela ou rotina grava um registro que o usuário não pediu para alterar.

---

## 2. Autenticação e cabeçalhos

```http
POST /api/session
Content-Type: application/x-www-form-urlencoded

email=integracao_rastor@empresa.com&password=SENHA
```

A resposta traz o objeto `User` e o cookie `JSESSIONID`, que deve ser reusado. A alternativa é
`Authorization: Basic base64(email:senha)` em cada requisição.

Cabeçalhos obrigatórios no Rastor:

| Cabeçalho | Quando | Por quê |
|---|---|---|
| `Accept: application/json` | **toda** requisição | Ver §7. Sem ele, relatórios podem voltar HTML ou PDF |
| `Content-Type: application/json` | `POST` e `PUT` | O corpo é rejeitado antes de ser lido sem isso |

### 2.1 Contas de serviço

Crie **duas** contas dedicadas e nominais, nunca reaproveite credencial de pessoa:

| Conta | Perfil | Uso |
|---|---|---|
| `rastor_leitura` | gestor, `deviceReadonly: true` | Sincronia, carga inicial, leitura contínua |
| `rastor_escrita` | gestor (**não admin**) | Edições e bloqueios, sob ação humana ou evento de cobrança |

Três motivos para o perfil ser **gestor e não admin global**:

1. A cascata de `disabled` (§6.2) só dispara quando o chamador é admin.
2. Uma credencial admin enxerga 18.270 usuários e 16.075 devices de dados pessoais. Vazamento com
   perfil de gestor fica contido ao tenant.
3. O log de auditoria (`GET /api/loginfo`) atribui as alterações ao nome da conta, o que mantém
   separado o que o Rastor fez do que humanos fizeram.

A conta de leitura com `deviceReadonly: true` é uma trava de hardware: o backend **recusa** qualquer
edição de dispositivo vinda dela, com `SecurityException` (`BaseObjectResource.java:242-247`). Um bug
no código de sincronia não consegue causar dano.

> `GET /api/loginfo` exige perfil admin. Se o Rastor for usar o log como feed de mudanças (§8.2),
> será necessária uma terceira credencial admin, restrita a essa finalidade e somente leitura.

---

## 3. Verbos de escrita

Todas as entidades de cadastro herdam o mesmo `BaseObjectResource`: `devices`, `groups`, `users`,
`drivers`, `geofences`, `calendars`, `maintenance`, `notifications`, `attributes/computed`.

| Ação | Requisição | Corpo | Resposta |
|---|---|---|---|
| Obter um | `GET /api/{entidade}/{id}` | — | 200 com o objeto, 404 se não achar |
| Criar | `POST /api/{entidade}` | objeto **sem** `id` | 200 com o objeto criado |
| Editar | `PUT /api/{entidade}/{id}` | objeto **completo, com `id`** | 200 com o objeto |
| Excluir | `DELETE /api/{entidade}/{id}` | — | 204 |
| Vincular | `POST /api/permissions` | `{userId, deviceId}` e pares afins | 204 |
| Desvincular | `DELETE /api/permissions` | mesmo corpo | 204 |

### 3.1 No `PUT`, o `id` que vale é o do CORPO

A assinatura é `@Path("{id}") @PUT public Response update(T entity)`, **sem `@PathParam`**
(`BaseObjectResource.java:222-224`). O caminho é decorativo; o registro alterado é o que estiver em
`entity.getId()`.

`PUT /api/devices/100` com corpo cujo `id` é `250` **altera o 250** e responde 200. O cliente do
Rastor valida a igualdade dos dois antes de enviar e recusa a chamada se divergirem.

### 3.2 `DELETE` é verbo proibido em rotina automática

A exclusão é imediata, sem confirmação e sem lixeira. No caso de dispositivo ela leva junto o
histórico de posições daquele equipamento, e `tc_positions` é a maior tabela da base, com cerca de
602 GB. Não há desfazer pela API.

**Política do Rastor:** "sumiu do Rastor" nunca significa "apagar da TrackMax". Para inativar, use
`disabled: true`, que é reversível e preserva histórico. Exclusão real é ação manual, um registro por
vez, com confirmação explícita na interface.

> O efeito em cascata sobre `tc_positions` está afirmado pelo padrão de schema do Traccar e pelo
> tamanho da tabela, **não** por leitura das constraints deste fork. Confirmar antes de expor a rota.

Exclusão de usuário passa por uma guarda custom do fork, `checkRemoveRevendaUser`
(`BaseObjectResource.java:410-411`). Recusa nesse caminho é regra de negócio, não erro.

### 3.3 Odômetro e horímetro têm rota própria

```http
PUT /api/devices/{id}/accumulators
{ "deviceId": 14617, "totalDistance": 125000, "hours": 3600000 }
```

`DeviceResource.java:75-77`. Use esta rota em vez de editar o objeto do dispositivo. Ela não toca em
`groupId` nem em nenhum outro campo.

---

## 4. Contrato por entidade

### 4.1 Device (`/api/devices`)

Obrigatórios na criação: `name`, `uniqueId` (único).

O fork **promoveu 16 campos a colunas nativas** em vez de usar o mapa `attributes`. Gravar esses
dados dentro de `attributes` responde 200 e não quebra nada, mas cria registro fantasma: a plataforma
continua lendo a coluna nativa, que segue vazia.

| Nome comum | Coluna nativa correta |
|---|---|
| operadora | `operator` |
| ICCID | `icc` |
| fornecedor do chip | `vendor` |
| IMEI do rastreador | `imeiequipamento` |
| modelo do rastreador | `hardware` |
| técnico | `tech` |
| local da instalação | `localInstall` |
| data da instalação | `dateInstall` |
| informações da instalação | `infoinstalacao` |
| chassi | `chassi` |
| consumo Km/L | `fuelconsumption` (string) |
| central, contato, pronta-resposta | `central`, `contatocentral`, `acionarpr` |
| info complementar | `infocomplementar` |
| foto | `photo` |

Campos padrão que também existem: `id`, `name`, `uniqueId`, `groupId`, `phone`, `model`, `contact`,
`category`, `disabled`, `attributes`.

Somente leitura: `status`, `lastUpdate`, `positionId`, `geofenceIds`, `dataCadastro`.

> **`calendarId` e `expirationTime` NÃO existem no Device deste fork.** Enviá-los produz
> `400 Unrecognized field`. Quem copia o schema da documentação oficial 4.11 quebra toda edição.

#### 4.1.1 O que o Device **não** tem

Levantado sobre os 402 dispositivos de uma base real (18/08/2026). Vale
registrar porque cada um destes já custou uma busca:

| Procurado | Situação | Consequência |
|---|---|---|
| `protocol` | **não existe** no Device deste fork | o protocolo do modelo (gt06, suntech) não vem da plataforma; é preenchimento manual no RASTOR |
| pacote de dados do chip | **nenhum campo** com MB/GB, nem em `attributes` | os 376 chips ficam sem pacote até alguém informar |
| tipo do rastreador | não existe | `category` é do **veículo** (car, truck, tractor…), não do aparelho: o mesmo TRACKMAX 4G aparece em carro, caminhão e trator |

E uma armadilha de leitura: nos dispositivos **sem** `hardware` (22 na base
real), o campo `model` costuma trazer a descrição do VEÍCULO — "JD 6125J 02
2024 SANTA MARIA", "1987 PRATA". Cair para `model` quando falta `hardware`
cadastraria isso como modelo de rastreador; foi o erro que o mapeamento do sync
já teve de desfazer uma vez.

Campos que a integração usa e existem: `hardware` (modelo do rastreador),
`vendor` (fabricante), `icc` (chip dentro do aparelho), `operator` (operadora),
`imeiequipamento`, `geofenceIds`.

### 4.2 Group / Cliente (`/api/groups`)

Obrigatório: `name`. As colunas são **minúsculas**, sem camelCase:

`id, attributes, groupId, name, document, address, city, state, country, postalcode, email, phone,
cep, tipoplano, contatourgencia, cpfcnpj, valorplano, tipocobranca, datavencimento, obsfinanceiro`

Não existem `rg`, `neighborhood` nem `valorPlano`. O campo `rg`, se necessário, vai em `attributes`.

### 4.3 User (`/api/users`)

Obrigatórios na criação: `name`, `email` (único), `password`.

`id, attributes, name, login, email, phone, readonly, administrator, map, latitude, longitude, zoom,
twelveHourFormat, coordinateFormat, disabled, expirationTime, deviceLimit, userLimit, deviceReadonly,
token, limitCommands, poiLayer, photo, whatsapp, telegram, sms, totpKey, password`

`password` volta `null` no `GET` e o backend **preserva o hash** quando o campo vem nulo. Verificado
hash a hash em 63 usuários numa edição em massa de 2026-07-28.

Ao contrário do Device, aqui `expirationTime` **existe** e é válido.

### 4.4 Driver (`/api/drivers`)

Obrigatórios: `name`, `uniqueId` (RFID/iButton). Opcionais: `document`, `documentValidAt`, `photo`.

### 4.5 Campos restritos por perfil

Onze campos do Device são blindados para usuário comum: `phone`, `contact`, `icc`, `vendor`,
`operator`, `imeiequipamento`, `infoinstalacao`, `tech`, `localInstall`, `dateInstall`,
`dataCadastro`. Na leitura a chave continua no JSON com valor `null`; na escrita o valor enviado é
ignorado.

**Falha composta a evitar:** se o Rastor **ler** com credencial comum e **escrever** com credencial
de gestor, o read-modify-write reenvia esses campos como nulos e apaga dado real. Use o mesmo perfil
nas duas pontas.

---

## 5. Armadilhas confirmadas no jar

| # | Armadilha | Evidência | Contorno |
|---|---|---|---|
| 1 | `PUT` substitui o objeto inteiro | `BaseObjectResource.java:222` | Read-modify-write sempre |
| 2 | `id` do `PUT` vem do corpo, não da URL | `BaseObjectResource.java:222-224` | Validar igualdade antes de enviar |
| 3 | `photo` nulo em User causa NPE → 400 | `BaseObjectResource.java:344` (update) e `:165` (add) | Normalizar `photo` para `""` |
| 4 | `disabled` cascateia quando o chamador é admin | `BaseObjectResource.java:360-367` | Usar conta gestor, não admin |
| 5 | `calendarId`/`expirationTime` inexistentes no Device | modelo do fork | Remover do payload |
| 6 | Campos de frota gravados em `attributes` viram fantasma | §4.1 | Usar colunas nativas |
| 7 | `attributes` também é substituição total | `updateItem` sem merge | Reenviar o mapa inteiro |
| 8 | Conta `deviceReadonly` só consegue enviar foto | `BaseObjectResource.java:242-247` | Usar como trava de segurança |

### 5.1 Detalhe da armadilha 3

```java
// BaseObjectResource.java:344, ramo de User não readonly
if (u.getPhoto().contains("base64")) {   // sem checagem de nulo
```

Usuário sem foto, que é a maioria, gera `NullPointerException` e o backend devolve 400. Como
`"".contains(...)` é falso, mandar `photo: ""` atravessa o ramo sem efeito colateral. O mesmo defeito
existe no caminho de criação (`:165`).

### 5.2 Detalhe da armadilha 4

```java
// BaseObjectResource.java:360-367
if (Context.getPermissionsManager().getUserAdmin(this.getUserId())) {
    for (User user : Context.getDataManager().getManagedUsers(entity.getId())) {
        user.setDisabled(u.getDisabled());
        Context.getManager(User.class).updateItem(user);
    }
}
```

Quando **um admin** edita um usuário, o valor de `disabled` do payload é propagado para todos os
usuários gerenciados por ele. Uma edição inócua numa conta de revenda, como trocar o telefone, empurra
o `disabled` dela para toda a carteira abaixo, o que pode **desbloquear** silenciosamente quem o
Rastor havia bloqueado individualmente.

A guarda é o perfil do chamador. Com conta de gestor, a cascata não dispara.

### 5.3 Erros e o que significam

| Retorno | Causa real |
|---|---|
| `400 Unrecognized field X` | Campo inexistente no modelo do fork |
| `400 NullPointerException` | Armadilha 3 (`photo` nulo) |
| `400 SecurityException` | Registro de outro tenant, ou conta somente leitura |
| `400` com texto de limite | `deviceLimit` atingido, ou registro desativado |
| `401` | Sessão expirada; refazer `POST /api/session` |

---

## 6. Vínculos e bloqueio

### 6.1 Dois tipos de vínculo, com mecanismos diferentes

**Device → Cliente** é o campo `groupId` dentro do próprio Device. É a vítima da substituição total.
`groupId: 0` significa "sem cliente", e é isso que um payload incompleto grava.

**User → Device**, **User → Group** e **Device → Driver** vivem em tabelas próprias e só mudam por
`POST`/`DELETE /api/permissions`. Não correm risco no `PUT`, e por isso mesmo nunca devem ser
gerenciados pelo objeto da entidade.

### 6.2 Bloqueio por inadimplência

O mecanismo correto é `disabled: true` no **usuário**, via `PUT /api/users/{id}`. Impede o login, é
nativo, é reversível e não interfere na coleta de posições.

Não use `disabled` no **device** para cobrança: isso interrompe o rastreamento e deixa buraco no
histórico do cliente quando ele regularizar.

Considere `expirationTime` como rede complementar. Ele expira o acesso numa data, de forma
declarativa: grave a data limite ao emitir a cobrança e estenda quando houver pagamento. A vantagem é
que o bloqueio ocorre mesmo se o Rastor estiver fora do ar na hora, o que não vale para um job que
precisa rodar no momento exato.

Requisitos do bloqueio no Rastor: fila própria, separada da sincronia; idempotência, não reenviar se
o estado já é o desejado; modo de simulação nos primeiros ciclos; e credencial de gestor, pela §5.2.

---

## 7. Relatórios e negociação de conteúdo

`ReportResource` declara `@Produces("application/json")` na classe (`ReportResource.java:57`), e cada
relatório tem sobrecargas **no mesmo caminho** com tipos diferentes. Para `/api/reports/route`:

| Variante | `@Produces` | Linha |
|---|---|---|
| `getRoute` (JSON) | `application/json` | `:123` |
| `getRouteExcel` | `...spreadsheetml.sheet` | `:132` |
| `getRouteHTML` | `text/html` | `:142` |
| `getRoutePDF` | `application/pdf` | `:152` |

O mesmo padrão em `events`, `summary`, `trips` e `stops`. Quem escolhe é a negociação de conteúdo do
JAX-RS, lendo o `Accept`. **Não depende de configuração do servidor, depende do que o cliente pede.**

Corrigindo um mal-entendido comum: **não existe variante CSV nos relatórios**. O risco real é receber
**HTML ou PDF**, e é mais provável do que parece, porque qualquer biblioteca que mande
`Accept: text/html,application/xhtml+xml,...` casa com a variante HTML antes da JSON. Com `Accept: */*`
a escolha fica indeterminada entre as quatro.

Em `/api/positions` **existem** variantes CSV e GPX, então o cuidado lá é ainda maior.

---

## 8. Arquitetura de sincronia do Rastor

### 8.1 As quatro regras

1. **Sincronia é unidirecional, TrackMax → Rastor.** O job temporizado só lê. Escrita é sempre
   consequência de ação humana explícita ou de evento de negócio nomeado, por fila separada, com log
   próprio. Se as duas coisas compartilharem código, um erro de leitura vira uma escrita.

2. **Cada campo tem um dono declarado, e nenhum campo tem dois donos.** A TrackMax é dona de `status`,
   `lastUpdate`, `positionId`, `geofenceIds` e `dataCadastro`. O Rastor é dono do lado comercial. Os
   campos de cadastro puro exigem escolha explícita, campo a campo.

3. **Espelho local e comparação antes de escrever.** Antes de empurrar, faça um `GET` fresco e compare
   com o último estado conhecido. Se mudou na TrackMax desde a última leitura, alguém editou pela
   plataforma: sinalize conflito, não sobrescreva.

4. **Escreva só o que difere, e nunca com diff vazio.** Se não há mudança real de valor, o `PUT` não
   sai. Essa regra sozinha teria impedido o incidente da âncora.

### 8.2 Feed de mudanças

Em vez de reler e comparar 16 mil dispositivos a cada ciclo, consulte
`GET /api/loginfo?from={ultima_sync}&to={agora}&type=edit` e traga apenas o que a plataforma registrou
como alterado. O log guarda o estado anterior de cada edição, o que também serve de caixa preta para
provar o que o Rastor fez e reconstruir manualmente o que tiver sido sobrescrito.

Exige perfil admin. Quirks conhecidos: `message` e `before` vêm HTML-encodados; `type` tem o formato
`ação|Entidade`; `from` e `to` são obrigatórios em ISO.

### 8.3 Disjuntor de volume

A proteção mais barata e mais eficaz. Um lote legítimo de correção comercial mexe em dezenas de
registros; um bug mexe em milhares.

```
se (mudancas > 50) ou (mudancas > 5% da base):
    notificar operador, abortar o lote inteiro
```

### 8.4 Concorrência e cadência

Serialize as escritas. O Traccar mantém as entidades em cache na memória, e dois `PUT` simultâneos
sobre o mesmo registro produzem resultado indefinido. Um lote é laço sequencial com pausa pequena,
nunca `Promise.all`. Isso também protege o servidor, que atende a operação inteira enquanto o lote roda.

Cadastros mudam pouco: um ciclo por hora é generoso. Para status ao vivo, um ciclo curto separado,
lendo apenas `status` e `lastUpdate`.

### 8.5 Banco de dados

Nunca escreva direto no Postgres da TrackMax, nem para correção pontual. O Traccar não relê o cache,
então a aplicação segue com o valor antigo até reiniciar e você fica com dois estados divergentes.
Toda alteração passa pela API.

### 8.6 Datas

ISO 8601 em UTC nas requisições. Conversão para fuso local só na apresentação. Data local sem fuso é
interpretada como UTC e nasce deslocada em três horas.

---

## 9. Roteiro de implantação

| Fase | O que | Critério para avançar |
|---|---|---|
| 1 | Carga inicial somente leitura, com a conta `deviceReadonly`, sem nenhuma rota de escrita no código | Dados validados por alguns dias. Mapa `deviceId → groupId` e lista de grupos guardados como rede de segurança |
| 2 | Sincronia temporizada, ainda só leitura | Ciclos estáveis, sem divergência acumulada |
| 3 | Escrita manual em **um** registro de teste, com diff do `GET` antes e depois, campo a campo | Colunas custom persistiram. Coluna sem setter é descartada em silêncio com resposta 200 |
| 4 | Bloqueio automatizado, em modo de simulação por alguns ciclos | Lista de quem seria bloqueado conferida por humano |

## 10. Checklist antes de ligar escrita em produção

- [ ] Conta `rastor_escrita` é **gestor**, não admin (§5.2)
- [ ] Conta `rastor_leitura` tem `deviceReadonly: true`
- [ ] Todo `PUT` nasce de `GET` fresco, com o objeto completo
- [ ] `groupId` protegido por guarda explícita, com desvínculo só por intenção declarada
- [ ] `photo` normalizado para `""` em User
- [ ] `calendarId` e `expirationTime` removidos do payload de Device
- [ ] `attributes` reenviado inteiro, com merge
- [ ] `id` do corpo validado contra o `id` da URL
- [ ] Disjuntor de volume ativo, com notificação ao operador
- [ ] Modo de simulação disponível em todo lote
- [ ] Escritas serializadas, sem paralelismo
- [ ] `DELETE` indisponível em rotina automática
- [ ] Backup do mapa `deviceId → groupId` anterior ao lote
- [ ] `Accept: application/json` em todas as requisições

---

## 11. Onde continuar

| Assunto | Documento |
|---|---|
| CRUD detalhado com exemplos | `API VERIFICAR/api-cadastros-integracao.md` |
| Mapa dos 24 resources REST | `docs/03-API.md` do repositório/pasta da TrackMax (**não existe neste repositório**; aqui `docs/03-BACKEND-NODE.md` é outra coisa) |
| Campos reais de Device/Group/User | `memory/reference_api_campos_device_group_user.md` |
| Colunas custom do Device e sujeira de dado | `memory/project_trackmax_device_model.md` |
| Auditoria `/loginfo` | `api-auditoria.md` e `memory/reference_auditoria_loginfo.md` |
| Manutenções, revendas, compartilhamento | demais arquivos de `API VERIFICAR/` |
| Módulo cliente de referência | `API VERIFICAR/rastor-client/` |

---

## 12. Conformidade do RASTOR com este contrato (2026-08-14)

Levantamento feito ao arquivar o guia, contra o código deste repositório.
`arquivo:linha` aqui aponta para **este** repositório, não para o jar.

> **Revalidado contra o código em 2026-09-16.** Mudanças desde 14/08: (a) existe a trava global
> `TRACKING_SOMENTE_LEITURA` (`backend-node/src/config/env.ts`), que recusa qualquer PUT/POST/DELETE na
> plataforma; (b) o bloqueio saiu de `dunning.routes.ts` para `modules/dunning/dunning.bloqueio.ts`,
> chamado pela rota `POST /dunning/run` (com `dry_run`) e pelo job `regua-cobranca`; (c) escrita que falha
> por queda da plataforma vai para `fila_de_sincronizacao` e é repetida pelo job `fila-plataforma`, em
> série; (d) o vigia denuncia `atos_em_volume_anomalo` e `bloqueio_travado_pela_metade` (alerta, não
> disjuntor); (e) `deleteDevice` ganhou chamadores. Os itens abaixo foram ajustados a isso.

### Já cumprido

| Item | Onde |
|---|---|
| `Accept: application/json` em toda chamada | `services/tracking/traccar-service.ts` (header fixo em `req`) |
| Sincronia unidirecional: o job só lê | `modules/sync/sync.routes.ts` — `getGroups`, `getAllDevices`, `getPositions`, e escrita só no banco do RASTOR |
| Datas em UTC ISO 8601 | `utcIso8601` em `services/http-client.ts`, aplicado nas posições |
| `all=true` com queda para consulta sem parâmetro | `traccar-service.ts` — sem isso, conta de revenda lista vazio |
| `from`/`to` obrigatórios junto de `deviceId` | `getPosition` e `getPositionsInRange` |
| Read-modify-write no update de device | `safeUpdateDeviceAttrs` faz GET, mescla e PUT com o objeto inteiro |

### Ainda NÃO cumprido — não ligar escrita antes de resolver

1. **O bloqueio da régua grava no lugar errado — AINDA VALE em 16/09/2026.** `modules/dunning/dunning.bloqueio.ts` chama
   `safeUpdateDeviceAttrs(id, { disabled: suspender })`, e esse método mescla o que recebe dentro de
   `attributes`. O resultado é `attributes.disabled`, não a coluna nativa `disabled` — a armadilha 6
   deste guia. A plataforma responde 200 e **nada é bloqueado**. Além disso, a §6.2 diz que bloqueio
   de cobrança é `disabled` no **usuário**, não no device.
2. **`id` do corpo não é validado contra o da URL** (armadilha 2). `updateDevice` monta
   `{ ...data, id: Number(deviceId) }`, o que na prática usa o id da URL — mas não há guarda que
   recuse divergência declarada pelo chamador.
3. **Sem disjuntor de volume** que interrompa o lote (o vigia só alerta, depois). Modo de simulação existe
   na régua (`dry_run`) e a repetição de escrita falha é serializada pelo job `fila-plataforma`; a trava
   global `TRACKING_SOMENTE_LEITURA` cobre o caso "não escrever nada".
4. **`photo` não normalizado** em `createUser` (armadilha 3).
5. **`deleteDevice` agora tem chamadores** — `modules/vehicles/vehicles.service.ts` (exclusão de veículo
   pela tela, ação manual de um registro) e `workers/fila-plataforma.ts` (repete a exclusão que falhou por
   queda). A §3.2 proíbe `DELETE` em rotina automática: o repique no job é automático, ainda que só
   repita uma exclusão pedida por humano. Conferir contra a política antes de ligar escrita.
6. **`enableUser`/`disableUser` mandam PUT parcial** (`{ id, disabled }`) em `traccar-service.ts` —
   exatamente a substituição total da §1, que zeraria o usuário. Hoje **não têm chamador** no backend;
   não usar sem trocar por GET-merge-PUT.
