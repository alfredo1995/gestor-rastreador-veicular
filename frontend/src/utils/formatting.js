// Utilidades compartilhadas de formatação e UI
// Consumido por CrudPage, Clients, Vehicles, VehicleAssembly, Tenants, PlatformPlans...

/**
 * Data de coluna DATE — a que representa um DIA, sem hora.
 *
 * `timeZone: 'UTC'` nao e enfeite. A API serializa coluna DATE como
 * `2026-09-03T00:00:00.000Z` — meia-noite EM UTC. Sem forcar o fuso, o
 * navegador mostra esse instante no fuso de quem le, e no Brasil (-3h) ele cai
 * no DIA ANTERIOR.
 *
 * Achado em 03/09/2026 percorrendo o cadastro: montei um conjunto escolhendo
 * 03/09 e o cartao de Montar Veiculo exibiu 02/09. O banco tinha 03/09 — quem
 * errava era so a exibicao, e por isso ninguem tinha notado: nao ha erro, nao
 * ha log, so uma data um dia atras num documento de instalacao.
 *
 * Use aqui: vencimento, competencia, data_instalacao, data_compra,
 * data_agendada, cashflow.data, periodo_inicio/fim, vigencia.
 * NAO use para campo que tem hora de verdade (created_at, assinado_em,
 * respondido_em, expires_at, proxima_acao) — ali o fuso de quem le e o certo,
 * e forcar UTC passaria a errar o dia no outro sentido, de noite.
 */
export function dataBr(v, vazio = '—') {
  return v ? new Date(v).toLocaleDateString('pt-BR', { timeZone: 'UTC' }) : vazio
}

/**
 * Data de um INSTANTE (coluna com hora), mostrada so como data.
 *
 * Aqui o fuso local e o CORRETO: um contrato assinado as 22h de 03/09 em
 * Sao Paulo foi assinado no dia 3, e mostrar em UTC diria dia 4. Existe
 * separada de `dataBr` para a escolha ficar visivel em quem chama — foi
 * confundir as duas que produziu o defeito de 03/09/2026.
 */
export function dataDoInstanteBr(v, vazio = '—') {
  return v ? new Date(v).toLocaleDateString('pt-BR') : vazio
}

/**
 * Data E HORA de um instante — com a hora omitida quando nao ha hora combinada.
 *
 * ─── O prejuizo real, medido em 09/10/2026 ────────────────────────────
 *
 * A `proxima_acao` do lead e o horario em que a vendedora combinou de passar
 * no cliente. Ela era mostrada por `dataDoInstanteBr` no cartao e na ficha do
 * funil — **so a data**. A hora existia so dentro do formulario de Editar.
 *
 * Isso custou caro duas vezes no mesmo campo. O defeito de fuso de 08/10
 * empurrava a hora +3h a CADA Salvar, e 94 leads da empresa 65 derivaram sem
 * ninguem notar: quem abria a ficha via "16/10/2026" e seguia em frente, com o
 * compromisso ja remarcado para tres horas depois. Campo que ninguem ve e
 * campo que ninguem confere — e um erro de HORA so aparece quando a visita
 * nao acontece.
 *
 * ─── Por que a hora some quando e 00:00 ───────────────────────────────
 *
 * Nem todo agendamento tem hora: quem preenche so a data deixa 00:00, e
 * escrever "16/10/2026 00:00" inventa uma meia-noite que ninguem combinou.
 * Medido no banco antes de decidir: na empresa 65 (producao, 136 agendamentos)
 * **nenhum** cai em 00:00 — compromisso real sempre tem hora; na 66 (teste),
 * 41 de 46 caem, que e o seed sem hora. Entao 00:00 significa "sem hora
 * combinada", e a funcao mostra so a data. Quem marcar de verdade para a
 * meia-noite ve so o dia, e isso esta documentado aqui de proposito.
 *
 * O fuso e o LOCAL, como em `dataDoInstanteBr` e pelo mesmo motivo: a hora que
 * importa e a do relogio de quem vai a visita.
 */
export function instanteBr(v, vazio = '—') {
  if (!v) return vazio
  const d = new Date(v)
  if (Number.isNaN(d.getTime())) return vazio
  const data = d.toLocaleDateString('pt-BR')
  const hora = d.toLocaleTimeString('pt-BR', { hour: '2-digit', minute: '2-digit' })
  return hora === '00:00' ? data : `${data} ${hora}`
}

/**
 * "ha 3 h" — o tempo DECORRIDO, para lista ordenada do mais recente.
 *
 * Vivia dentro de `pages/Notifications.jsx`. Saiu de la quando o sino da barra
 * superior passou a mostrar os mesmos avisos: duas copias da mesma regra
 * fariam o sino e a tela discordarem sobre a idade do MESMO aviso — e a
 * primeira a envelhecer seria a que ninguem abre.
 *
 * Devolve os dois: `curto` para a linha, `completo` para o `title` de quem
 * precisa do minuto exato.
 */
export function tempoDecorrido(iso) {
  if (!iso) return { curto: '—', completo: '' }
  const d = new Date(iso)
  if (Number.isNaN(d.getTime())) return { curto: '—', completo: '' }
  const completo = d.toLocaleString('pt-BR')
  const seg = Math.floor((Date.now() - d.getTime()) / 1000)
  if (seg < 0) return { curto: completo, completo }      // relogio adiantado: mostra o cru
  if (seg < 60) return { curto: 'agora', completo }
  const min = Math.floor(seg / 60)
  if (min < 60) return { curto: `há ${min} min`, completo }
  const h = Math.floor(min / 60)
  if (h < 24) return { curto: `há ${h} h`, completo }
  const dias = Math.floor(h / 24)
  if (dias === 1) return { curto: 'ontem', completo }
  if (dias < 30) return { curto: `há ${dias} dias`, completo }
  // `created_at` e INSTANTE (tem hora), entao o fuso de quem le e o certo —
  // mas quem decide isso e `dataDoInstanteBr`, nao quem chama. Formatar a mao
  // foi o que espalhou a data um dia antes por sete telas em 03/09/2026.
  return { curto: dataDoInstanteBr(iso), completo }
}

/**
 * O valor de um `<input type="date">` — e por que ele precisa de uma funcao.
 *
 * O input de data do HTML so aceita `YYYY-MM-DD`. A API devolve a coluna como
 * ISO completo (`2026-10-26T00:00:00.000Z`), e o navegador, recebendo isso,
 * NAO reclama: ele descarta o valor e desenha o campo VAZIO, com o
 * `dd/mm/aaaa` cinza. Para quem usa, a data "nao foi salva" — e ela esta no
 * banco, intacta.
 *
 * Medido em 06/10/2026, a partir do relato do dono sobre a Data de Compra do
 * rastreador: o valor estava gravado (`2026-10-06T00:00:00.000Z`) e o
 * formulario abria em branco. Pior nas telas com data OBRIGATORIA — fatura e
 * despesa: o campo vazio reprova no `required` do HTML, e a edicao inteira
 * fica travada ate alguem redigitar o vencimento.
 *
 * `time`, `month` e `datetime-local` tem a mesma regra, com recortes
 * diferentes; por isso o tipo entra como parametro e o padrao e `date`.
 *
 * O recorte e do ISO EM UTC de proposito: estas colunas guardam dia civil a
 * meia-noite UTC (ver `core/dates.ts` no backend). Converter para o fuso local
 * antes de cortar jogaria o dia para tras no Brasil.
 */
export function paraCampoDeData(valor, tipo = 'date') {
  if (valor == null || valor === '') return ''
  const s = String(valor)
  if (tipo === 'month') return s.slice(0, 7)
  if (tipo === 'time') return s.slice(0, 5)
  /*
   * `datetime-local` NAO pode ser recortado do ISO em UTC — e a excecao da
   * regra escrita acima, que vale para as colunas de DIA CIVIL.
   *
   * ─── O prejuizo real, medido em 08/10/2026 ────────────────────────
   *
   * Relato: "o agendamento fica trocando o horario", e antes dele "o
   * agendamento ainda troca o horario". O campo e a Proxima Acao do lead — o
   * UNICO `datetime-local` do painel, e o que a vendedora chama de
   * agendamento.
   *
   * **A primeira versao deste comentario errou a causa, e o relato voltou no
   * mesmo dia.** Ela afirmava que o banco guardava `17:30Z` (o instante) e que
   * o defeito era recortar esse ISO. Medido em producao em 08/10/2026, pelo
   * Prisma, contra a coluna de verdade:
   *
   *   instante enviado:      2026-10-08T16:40:00.000Z  (13:40 em Sao Paulo)
   *   gravado na coluna:     13:40          <- a HORA DE PAREDE, nao o instante
   *   Prisma devolve:        13:40:00.000Z  <- um `Z` que e MENTIRA
   *
   * `timestamp without time zone` nao guarda fuso, e o Prisma converte o
   * instante pelo fuso da SESSAO do PostgreSQL na escrita (tambem
   * `America/Sao_Paulo`) — mas na leitura **nao converte de volta**: ele
   * carimba um `Z` em hora de parede. A assimetria era a causa.
   *
   * Entao o recorte em 16 caracteres estava CERTO para esta coluna, e trocar
   * o recorte por conversao virou o sinal do erro: a ficha e o formulario
   * passaram a concordar em -3h. Era isso o "ainda troca o horario".
   *
   * ─── O que resolveu, e por que nao foi aqui ───────────────────────
   *
   * A coluna virou `timestamptz` (delta
   * `2026-10-08-agendamento-do-lead-como-instante-postgres.sql`). Agora o `Z`
   * da resposta e verdade, e esta funcao — que converte — esta certa, junto
   * com `dataDoInstanteBr` na ficha e o cartao do funil. Os tres leem a mesma
   * coisa pela primeira vez.
   *
   * A licao de processo: a camada errada foi corrigida porque o fuso foi
   * DEDUZIDO do codigo em vez de medido no banco. Tres relogios diferentes
   * participam disso (ver [[tres-relogios-vps-app-banco]]), e nenhum deles se
   * descobre lendo o arquivo.
   *
   * ─── A regra ──────────────────────────────────────────────────────
   *
   * Coluna de DIA CIVIL (`date`, `month`) guarda meia-noite UTC e se recorta
   * do ISO em UTC. Coluna de INSTANTE se converte para o relogio de quem le,
   * como manda o cabecalho deste arquivo ("ali o fuso de quem le e o certo").
   *
   * So converte o que declara fuso (`Z` ou `+03:00`). String sem fuso ja e
   * hora de parede e passa recortada, como antes: assim a funcao continua
   * servindo campo que nunca viu um instante, e nao inventa deslocamento em
   * valor que o proprio formulario acabou de digitar.
   */
  if (tipo === 'datetime-local') {
    if (!/(?:Z|[+-]\d{2}:?\d{2})$/.test(s)) return s.slice(0, 16)
    const d = new Date(s)
    if (Number.isNaN(d.getTime())) return s.slice(0, 16)
    const dd = (n) => String(n).padStart(2, '0')
    return `${d.getFullYear()}-${dd(d.getMonth() + 1)}-${dd(d.getDate())}T${dd(d.getHours())}:${dd(d.getMinutes())}`
  }
  if (tipo === 'date') return s.slice(0, 10)
  /*
   * QUALQUER OUTRO TIPO PASSA INTEIRO — e esta linha e um conserto, nao um
   * detalhe. A primeira versao terminava com `return s.slice(0, 10)` como
   * PADRAO, e o `CrudPage` chama esta funcao para TODO campo do formulario.
   * Resultado, no ar por uma hora em 06/10/2026: nome, cidade e telefone
   * cortados em 10 caracteres em cerca de 30 telas — "TEC OPERAC",
   * "BELO HORIZ", "(31) 5256-". O dono percebeu pelo telefone, que e onde o
   * corte doi primeiro: nao dava para digitar o numero completo.
   *
   * A licao: funcao que recorta precisa recortar SO o que ela sabe recortar.
   * Padrao silencioso aplicado a entrada desconhecida vira perda de dado.
   */
  return s
}

export function removeAccents(str) {
  if (str == null) return ''
  return String(str).normalize('NFD').replace(/[\u0300-\u036f]/g, '')
}

/**
 * A CAIXA DO PAINEL — texto de cadastro em maiusculas, sem acento.
 *
 * Existe para o catalogo nao ganhar "Suntech", "SUNTECH" e "suntech" como tres
 * coisas diferentes (foi assim que o parque chegou a 22 grafias de modelo), e
 * para "SAO PAULO" e "São Paulo" serem a mesma cidade na busca e no
 * agrupamento.
 *
 * Esta funcao e o UNICO lugar onde a regra mora. Ate 28/09/2026 ela estava
 * copiada em cinco: `aplicarCaixa` do CrudPage, `handleField` de Clientes, o
 * `up` de Empresas, o `up` de Montar Veiculo e o `comoOPainelGrava` da busca
 * de CEP — e cada copia tinha a sua propria lista de excecoes, o que e
 * exatamente como a mesma cidade acabava gravada de dois jeitos conforme a
 * tela por onde foi cadastrada.
 *
 * ─── O QUE NAO PASSA POR AQUI ──────────────────────────────────────
 * Campo cujo conteudo o COMPUTADOR le, e em que a caixa muda o significado:
 * e-mail, senha, URL, dominio, APN, protocolo, token, fuso horario e chave
 * PIX aleatoria. Maiuscula neles nao padroniza nada — quebra. Quem chama
 * declara a excecao (`lowercase`, `caixa: 'baixa'`, `caixa: 'livre'` do
 * catalogo da empresa); ela nunca e deduzida do tipo do dado.
 */
export function caixaDoPainel(valor) {
  return removeAccents(valor).toUpperCase()
}

export function formatCpfCnpj(val) {
  const digits = String(val || '').replace(/\D/g, '').slice(0, 14)
  if (digits.length <= 11) {
    return digits.replace(/(\d{3})(\d{3})(\d{3})(\d{0,2})/, (_, a, b, c, d) =>
      d ? `${a}.${b}.${c}-${d}` : c ? `${a}.${b}.${c}` : b ? `${a}.${b}` : a
    )
  }
  return digits.replace(/(\d{2})(\d{3})(\d{3})(\d{4})(\d{0,2})/, (_, a, b, c, d, e) =>
    e ? `${a}.${b}.${c}/${d}-${e}` : d ? `${a}.${b}.${c}/${d}` : c ? `${a}.${b}.${c}` : b ? `${a}.${b}` : a
  )
}

/**
 * O 55 do codigo do pais fora da frente — quando o que sobra e um numero daqui.
 *
 * ─── O prejuizo real, medido em 08/10/2026 ──────────────────────────
 *
 * Relato: "os leads, por exemplo o numero 11991785801, estao ficando salvos
 * como (55) 119917858, ai nao ta dando pra discar". Medido no banco de
 * producao no mesmo dia: a empresa 65 tinha **1.018 de 1.311 leads** com
 * treze digitos no telefone, todos comecando em 55 — a carteira dela inteira,
 * subida por planilha exportada de sistema que grava no formato internacional
 * (`5511991785801`).
 *
 * Ninguem recusou e ninguem avisou: a coluna cabe, e `formatPhone` mascarava
 * pela regra brasileira, que le os dois primeiros digitos como DDD. Entao
 * `5511991785801` virava "(55) 11991-7858" — o 55 no lugar do DDD, o 11
 * engolido pelo prefixo e o ultimo digito cortado pelo teto de onze. Tres
 * defeitos num campo so, nenhum com cara de erro: so o telefone errado na
 * hora de ligar para o cliente.
 *
 * ─── Por que e seguro tirar ─────────────────────────────────────────
 *
 * Telefone brasileiro tem 10 digitos (fixo) ou 11 (celular); com o codigo do
 * pais, 12 ou 13. So nesses dois tamanhos o 55 da frente e codigo de pais —
 * porque **nenhum numero nacional tem 12 ou 13 digitos**. (A primeira versao
 * deste comentario dizia "nao existe DDD 55 no Brasil". Existe: e Santa Maria
 * e o oeste do Rio Grande do Sul. A regra continua certa, mas pelo motivo
 * acima — e justificativa errada e o que autoriza a proxima pessoa a mexer no
 * tamanho achando que entendeu.) Em qualquer outro tamanho o numero passa
 * intacto: campo de cadastro que "corrige" o que nao entende perde dado, e
 * telefone estranho gravado como esta ainda pode ser conferido por quem
 * atende.
 *
 * A MESMA regra vive no backend em `core/telefone.ts`, que limpa a importacao
 * de planilha — a porta por onde as 1.018 linhas entraram. Aqui ela conserta
 * a LEITURA: as linhas que ja estao no banco voltam a discar sem esperar
 * correcao de dado, porque toda tela mascara na abertura.
 */
function semCodigoDoPais(digitos) {
  if (!digitos.startsWith('55')) return digitos
  if (digitos.length !== 12 && digitos.length !== 13) return digitos
  return digitos.slice(2)
}

/**
 * A MASCARA NAO APAGA DIGITO — nem um, nunca.
 *
 * ─── O prejuizo real, medido em 08/10/2026 ──────────────────────────
 *
 * Esta funcao cortava com `.slice(0, maxDigits)`, e o formulario grava o que
 * ela DESENHA. Entao ela nao era so uma mascara: era uma porta de escrita, e
 * cortava dado de verdade em dois casos medidos no mesmo dia.
 *
 * - `5511986957338` (treze digitos, da planilha) virava "(55) 11986-9573" —
 *   com os dois ultimos digitos APAGADOS. Dois leads da empresa 65 estao
 *   assim no banco porque alguem abriu a ficha e salvou. Um foi recuperado do
 *   backup de 07/10; o outro nasceu assim e **nao existe em backup nenhum**:
 *   os dois digitos foram perdidos para sempre.
 * - Pior, o estrago se auto-sustenta: o que sobrou tem ONZE digitos, e a
 *   regra do codigo do pais so alcanca 12 e 13. O numero errado passa intacto,
 *   mascara igual e se regrava a cada Salvar. Consertar a leitura do 55 nao
 *   tirava o lead desse estado.
 *
 * ─── A regra ────────────────────────────────────────────────────────
 *
 * `maxDigits` deixa de CORTAR e passa a ser so a forma PREFERIDA do campo. O
 * que nao couber na forma conhecida aparece cru, sem mascara: um numero
 * estranho visivel quem atende confere, um digito apagado ninguem recupera.
 *
 * Consequencia deliberada no campo de telefone FIXO (`maxDigits` 10): colar
 * um celular de onze digitos ali passa a mostrar "(11) 99178-5801" em vez de
 * "(11) 9917-8580". A pessoa ve que colou no campo errado — antes o campo
 * fingia aceitar e gravava um numero que nao disca.
 *
 * A guarda esta em `telefone-nao-perde-digito.test.js`, e ela mede os DIGITOS
 * que entram contra os que saem — nao o formato. Mascara que concorda com
 * mascara nao prova nada sobre o que foi para o banco.
 */
export function formatPhone(val, maxDigits = 11) {
  const digits = semCodigoDoPais(String(val || '').replace(/\D/g, ''))
  // Forma que a mascara brasileira nao sabe desenhar: passa CRUA. O teto e
  // `maxDigits` ou 11, o que for maior — assim o campo de fixo continua
  // desenhando um celular colado nele, em vez de cortar o digito a mais.
  if (digits.length > Math.max(maxDigits, 11)) return digits
  /*
   * ZERO NA FRENTE PASSA CRU, pelo mesmo motivo do teto acima: a mascara
   * brasileira le as duas primeiras casas como DDD, e aqui elas nao sao DDD.
   * `01839081457` — o fixo `(018) 3908-1457`, escrito com o zero de prefixo —
   * virava "(01) 83908-1457", um DDD que nao existe e um numero que ninguem
   * reconhece. O mesmo valia para `0800`, `0300` e `0500`.
   *
   * Os digitos nao se perdem nos dois casos; o que se perde e a leitura, e
   * quem confere o telefone pelo print confere a leitura.
   */
  if (digits.startsWith('0')) return digits
  if (digits.length <= 10) {
    return digits.replace(/(\d{2})(\d{4})(\d{0,4})/, (_, a, b, c) =>
      c ? `(${a}) ${b}-${c}` : b ? `(${a}) ${b}` : a ? `(${a}` : ''
    )
  }
  return digits.replace(/(\d{2})(\d{5})(\d{0,4})/, (_, a, b, c) =>
    c ? `(${a}) ${b}-${c}` : b ? `(${a}) ${b}` : a ? `(${a}` : ''
  )
}

/**
 * Os DDDs que existem — a lista da Anatel, espelhando `core/telefone.ts`.
 *
 * São 67 dos 89 números entre 11 e 99. Os 22 que faltam (10, 20, 23, 25, 26,
 * 29, 30, 36, 39, 40, 50, 52, 56, 57, 58, 59, 60, 70, 72, 76, 78, 80, 90) não
 * são DDD de cidade nenhuma, e o campo gravava todos sem reclamar.
 *
 * **O 55 ESTÁ na lista de propósito**: é Santa Maria, Uruguaiana e o oeste do
 * RS, e há 1 lead de produção com ele. `(55) 99952-5677` é um celular gaúcho
 * bem formado — indistinguível de um número colado com o código do país na
 * frente, porque têm exatamente a mesma cara. Quem protege contra o 55 do país
 * é `semCodigoDoPais`, que corta nos tamanhos 12 e 13, onde o 55 só pode ser
 * país. Tirar o 55 daqui bloquearia cliente real do RS sem resolver nada.
 */
const DDDS_VALIDOS = new Set([
  '11', '12', '13', '14', '15', '16', '17', '18', '19',
  '21', '22', '24', '27', '28',
  '31', '32', '33', '34', '35', '37', '38',
  '41', '42', '43', '44', '45', '46', '47', '48', '49',
  '51', '53', '54', '55',
  '61', '62', '63', '64', '65', '66', '67', '68', '69',
  '71', '73', '74', '75', '77', '79',
  '81', '82', '83', '84', '85', '86', '87', '88', '89',
  '91', '92', '93', '94', '95', '96', '97', '98', '99',
])

/**
 * O NONO DÍGITO — o que o formulário recusa antes de mandar para a API.
 *
 * Desde a migração da Anatel todo celular do Brasil tem NOVE dígitos depois do
 * DDD, e o primeiro deles é sempre 9; fixo tem oito e começa em 2, 3, 4 ou 5.
 * Então, com DDD: onze dígitos é celular (terceira casa = 9), e dez dígitos
 * com 9 na terceira casa é **celular sem o nono dígito** — número que não
 * completa chamada.
 *
 * Medido no banco de produção em 08/10/2026: 12 clientes e 6 leads com celular
 * de dez dígitos, e um de cada com onze dígitos sem o 9 (truncados pela
 * máscara antiga). Nenhum deles tinha reclamação aberta, porque esse erro não
 * volta como erro — volta como ligação que não completa, `wa.me` dizendo que o
 * número não existe e cobrança mandada para o vazio.
 *
 * **A mesma regra vive no backend** (`core/telefone.ts`, `motivoDeTelefoneInvalido`),
 * e é lá que ela vale: esta cópia existe só para a pessoa descobrir no campo, e
 * não depois do Salvar. Fixo de dez dígitos passa, vazio passa, e texto que não
 * é número passa — campo de cadastro que recusa o que não entende perde dado.
 *
 * **Não completa o número sozinho.** Pré-fixar o 9 acertaria o celular antigo e
 * estragaria em silêncio o truncado, que já perdeu dígito em outro lugar. Quem
 * tem o número é quem cadastra.
 *
 * ─── O que entrou em 09/10/2026 ──────────────────────────────────────
 *
 * Até aqui, a regra só sabia falar de número que JÁ TINHA dez ou onze dígitos.
 * `(11) 9995` — meio número — passava, e `(70) 99952-5677` também, com um DDD
 * que não é de lugar nenhum. Agora o campo exige o número INTEIRO: DDD da
 * lista da Anatel, mais oito dígitos de fixo ou nove de celular.
 *
 * Continuam passando vazio, número com zero na frente (`0800`, `(018) ...`),
 * fixo de dez dígitos (decisão do dono — há 123 em produção, 10 de clientes
 * reais) e texto que não é número.
 *
 * `soCelular` é para o campo WhatsApp, o único onde fixo não faz sentido: o
 * número gravado ali vira `wa.me` e mensagem da régua, e um fixo não devolve
 * erro, devolve silêncio.
 */
export function motivoDeTelefoneInvalido(valor, { soCelular = false } = {}) {
  const d = semCodigoDoPais(String(valor || '').replace(/\D/g, ''))
  /*
   * NÚMERO QUE COMEÇA EM ZERO não é "DDD + assinante", e as duas regras abaixo
   * só sabem falar dessa forma. `(018) 3908-1457` (zero de prefixo) e `0800`
   * têm onze dígitos com terceira casa diferente de 9: eram recusados como
   * "celular impossível" no dia em que a faixa entrou — e o primeiro é dado
   * real de uma empresa de verdade, cujo cadastro deixou de gravar.
   *
   * Espelha `core/telefone.ts`. As duas cópias têm que concordar: a de baixo
   * é a que vale, e a de cima é a que a pessoa VÊ — divergindo, a tela recusa
   * o que a API aceita e ninguém descobre por que o Salvar não passa.
   */
  if (d.startsWith('0')) return null
  // Vazio e texto sem dígito passam: campo em branco é lead que nasceu sem
  // telefone, e "falar com a esposa" não tem dígito para contar.
  if (d === '') return null
  if (d.length < 10) return `Número incompleto: ${d.length} de 10 ou 11 dígitos (com DDD)`
  if (d.length > 11) return `Número longo demais: ${d.length} dígitos — o máximo é 11, com DDD`
  if (!DDDS_VALIDOS.has(d.slice(0, 2))) {
    return `DDD ${d.slice(0, 2)} não existe: use 11 (SP), 21 (RJ), 31 (BH)… — não o 55 do país`
  }
  if (d.length === 11 && d[2] !== '9') return 'Número impossível: celular começa com 9 depois do DDD'
  if (d.length === 10 && (d[2] === '0' || d[2] === '1')) {
    return 'Número impossível: depois do DDD, fixo começa em 2, 3, 4 ou 5, e celular em 9'
  }
  // 6, 7, 8 e 9 na terceira casa são faixas de CELULAR: dez dígitos ali é
  // número de antes do nono dígito, e não um fixo.
  if (d.length === 10 && !['2', '3', '4', '5'].includes(d[2])) {
    return 'Falta o 9: celular tem nove dígitos depois do DDD'
  }
  if (soCelular && d.length === 10) {
    return 'WhatsApp só existe em celular: onze dígitos (DDD + 9 + oito)'
  }
  return null
}

/**
 * O telefone está MUDANDO? — e por que a conferência depende disso.
 *
 * O formulário reenvia todo campo a cada Salvar. Um telefone gravado antes da
 * faixa de recusa existir fazia a conferência barrar o Salvar INTEIRO: não
 * dava para mudar o endereço, o plano nem a observação de quem já tinha um
 * número fora da regra. Medido em produção em 08/10/2026: 13 clientes e 7
 * leads, três deles de uma empresa de verdade. O relato chegou como "problema
 * pra salvar número de telefone".
 *
 * Regra de campo só pesa quando aquele campo é o que se está mudando. Compara
 * por DÍGITOS porque a máscara é redesenhada ao abrir a ficha: `4499723458` e
 * `(44) 9972-3458` são o mesmo número, e a diferença de pontuação não é uma
 * tentativa de escrever nada.
 *
 * Quem TENTA escrever um número impossível continua barrado — inclusive quem
 * tenta corrigir um desses cadastros com outro número errado. Espelha
 * `semTelefoneQueNaoMudou` em `core/telefone.ts`.
 */
export function telefoneMudou(valor, original) {
  const digitos = (v) => semCodigoDoPais(String(v || '').replace(/\D/g, ''))
  return digitos(valor) !== digitos(original)
}

// Toast singleton timer compartilhado
let _toastTimer = null
export function copyToClipboard(text, setToast) {
  if (!text || text === '-') return
  navigator.clipboard.writeText(String(text)).then(() => {
    clearTimeout(_toastTimer)
    setToast('Copiado!')
    _toastTimer = setTimeout(() => setToast(''), 1800)
  }).catch(() => {})
}

// Opções de motivo usadas nos modais de inativar/excluir (Clients, Vehicles, VehicleAssembly, Tenants...)
export const MOTIVO_OPTIONS = [
  { value: 'inadimplente', label: 'Inadimplente' },
  { value: 'servicos_cancelados', label: 'Serviços Cancelados' },
  { value: 'outros', label: 'Outros' },
]

/* `actionBtnStyle` SAIU em 09/10/2026.
 *
 * Era o quadrado de 32x32 pintado de uma cor com um emoji dentro — o botao de
 * acao de toda tela de CrudPage, de Empresas e dos Planos da plataforma.
 * Quatro deles lado a lado num cartao viravam um bloco de icones sem palavra
 * nenhuma, e cada tela escolhia as cores por conta. Pedido do dono no mesmo
 * dia, depois de ver Clientes e Indicacoes no padrao: "aplicar esse padrao de
 * botao em veiculos, rastreadores e todos os botoes do rastor".
 *
 * Quem quiser um botao de acao usa `ios-btn ios-btn-secondary ios-btn-sm` com
 * a PALAVRA do que ele faz, e `color: var(--color-red)` so no destrutivo.
 */

/**
 * A cor do badge de CADA status (usado por `getStatusBadge` em ui.jsx).
 *
 * ─── O defeito que isto corrige, medido em 02/10/2026 ─────────────────
 *
 * Pedido do dono em cima de um print de Chamados: "trocar a cor de acordo com
 * cada status". ABERTO, AGUARDANDO, RESOLVIDO e FECHADO saiam os quatro
 * CINZAS — nao porque alguem escolheu cinza, mas porque nenhum deles estava
 * neste mapa e `getStatusBadge` cai em `ios-badge-gray` quando nao acha a
 * chave. O fallback e silencioso: a tela desenha, o build passa, e a coluna
 * que existe para diferenciar nao diferencia nada.
 *
 * Contados no banco de producao no mesmo dia, QUINZE estados em uso caiam
 * nesse cinza — os cinco de chamado, `em_andamento` e `agendada` das ordens,
 * `em_uso` dos chips, `novo`/`convertido`/`descartado` dos leads, `assinado`
 * dos contratos, `confirmado` do pagamento e `enviado`/`lido`/`erro` das
 * notificacoes. 528 chips "em uso" entre eles.
 *
 * ─── De onde sai cada cor ─────────────────────────────────────────────
 *
 * Dos CARTOES DE FILTRO da propria tela (`utils/statusFilters.js`): o topo de
 * Chamados ja mostrava "Abertos" em ciano e "Resolvidos" em verde enquanto os
 * badges embaixo eram cinza. A cor certa ja estava escolhida — faltava o badge
 * usar a mesma. Por isso `aberta`, `estoque` e `instalado` TROCARAM de cor
 * aqui: estavam azul, cinza e azul contra o ciano, o indigo e o verde que a
 * mesma tela ja usava no filtro.
 *
 * `conferir:badges` (CI) reprova status oferecido num filtro e ausente daqui,
 * e classe `ios-badge-*` que o CSS nao define — foi assim que `ios-badge-cyan`
 * viveu sem existir desde que este mapa nasceu.
 */
export const STATUS_BADGE_MAP = {
  // Cadastro
  ativo: 'ios-badge-green',
  inativo: 'ios-badge-gray',
  suspenso: 'ios-badge-orange',
  inadimplente: 'ios-badge-red',
  excluido: 'ios-badge-gray',

  // Dinheiro
  pendente: 'ios-badge-orange',
  pago: 'ios-badge-green',
  atrasado: 'ios-badge-red',
  confirmado: 'ios-badge-green',
  cancelado: 'ios-badge-red',

  // Ordem de servico
  aberta: 'ios-badge-cyan',
  agendada: 'ios-badge-indigo',
  em_andamento: 'ios-badge-orange',
  aguardando_peca: 'ios-badge-yellow',
  concluida: 'ios-badge-green',
  cancelada: 'ios-badge-red',

  // Chamado de suporte — a ordem e a da vida do chamado
  aberto: 'ios-badge-cyan',
  aguardando: 'ios-badge-yellow',
  resolvido: 'ios-badge-green',
  // Cinza de PROPOSITO, e nao por falta de cor: fechado e o estado em que o
  // chamado sai da fila. Quem varre a tela procura o que ainda pede trabalho.
  fechado: 'ios-badge-gray',

  // Rastreador e chip
  estoque: 'ios-badge-indigo',
  instalado: 'ios-badge-green',
  manutencao: 'ios-badge-orange',
  disponivel: 'ios-badge-green',
  em_uso: 'ios-badge-cyan',
  defeito: 'ios-badge-orange',
  removido: 'ios-badge-gray',
  livre: 'ios-badge-green',
  vinculado: 'ios-badge-blue',
  bancada: 'ios-badge-orange',
  com_tecnico: 'ios-badge-purple',
  enviado_instalacao: 'ios-badge-cyan',

  // Lead
  novo: 'ios-badge-blue',
  convertido: 'ios-badge-green',
  descartado: 'ios-badge-gray',

  // Contrato
  assinado: 'ios-badge-green',

  // Mensagem: pendente (laranja) -> enviado -> lido, e `erro` em vermelho.
  // `lido` e o fim feliz, entao fica com o verde; `enviado` e meio do caminho.
  enviado: 'ios-badge-blue',
  lido: 'ios-badge-green',
  erro: 'ios-badge-red',
}

/**
 * A ignicao tem TRES estados, e o terceiro e o que faltava.
 *
 * `last_positions.ignicao` e nulavel de proposito: nem todo rastreador
 * reporta a entrada de ignicao. Em producao, 9 dos 400 aparelhos nao mandam
 * o atributo. Ate 27/08/2026 a tela escrevia `p.ignicao ? 'ON' : 'OFF'`, e
 * como nulo e falso em JavaScript esses 9 apareciam DESLIGADOS — a mesma
 * afirmacao de quem realmente respondeu "desligado", sem nada distinguindo
 * "o carro esta parado" de "este aparelho nao sabe dizer".
 *
 * A diferenca importa em quem chama a central: mandar o cliente para um
 * veiculo dito desligado que na verdade nunca informou nada e como o
 * atendimento erra. Sem informacao, a tela diz que nao tem informacao.
 */
export function ignicaoTexto(v) {
  if (v === null || v === undefined) return 'N/D'
  return v ? 'ON' : 'OFF'
}

export function ignicaoClasse(v) {
  // Desligado e o estado NORMAL — 268 dos 400 veiculos, a qualquer hora — e
  // por isso fica cinza. Laranja e para o que pede providencia, e aqui isso e
  // o "nao informado": aparelho a conferir na proxima manutencao. Pintar OFF
  // de laranja deixaria a tela inteira em alerta e ninguem olharia os 9 que
  // importam.
  if (v === null || v === undefined) return 'ios-badge-orange'
  return v ? 'ios-badge-green' : 'ios-badge-gray'
}

/** Frase para o balao do mapa e para o detalhe. */
export function ignicaoFrase(v) {
  if (v === null || v === undefined) return 'ignição não informada'
  return v ? 'ignição ligada' : 'ignição desligada'
}

/**
 * A fonte da IMAGEM do QR Code do PIX — que vem em duas formas.
 *
 * Asaas e Mercado Pago mandam base64 puro (PNG). A **Efí manda o data URI
 * inteiro, e em SVG** (`data:image/svg+xml;base64,...`) — medido em produção
 * em 16/09/2026, e só em produção: a homologação dela não devolve PIX nenhum.
 *
 * Acrescentar `data:image/png;base64,` por cima de um data URI produz o
 * prefixo DUAS vezes e a imagem não aparece; declarar `png` para um SVG também
 * não renderiza. Perguntar custa uma linha, e o defeito é invisível até alguém
 * abrir a fatura e ver um quadrado vazio.
 *
 * Vive aqui, e não numa das telas, porque são DUAS que montam essa imagem: a
 * de Cobranças e a Fatura Pública — e a segunda é a que o CLIENTE abre. Uma
 * cópia divergiria na primeira correção.
 */
export function fonteDoQrCode(imagem) {
  return String(imagem).startsWith('data:') ? imagem : `data:image/png;base64,${imagem}`
}
