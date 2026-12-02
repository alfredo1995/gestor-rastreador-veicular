/**
 * O TELEFONE COMO O PAINEL GUARDA — e por que o 55 na frente e um defeito.
 *
 * ─── O prejuizo real, medido em 08/10/2026 ────────────────────────────
 *
 * Relato do dono: "os leads, por exemplo o numero 11991785801, estao ficando
 * salvos como (55) 119917858, ai nao ta dando pra discar".
 *
 * Medido no banco de producao no mesmo dia: a DRIVE RASTREAMENTO (empresa 65)
 * tinha **1.018 leads** com treze digitos no telefone, todos comecando em 55 —
 * a carteira dela inteira, subida por planilha exportada de sistema que grava
 * no formato internacional (`5511991785801`).
 *
 * O painel nao recusou nada e nao avisou nada: `varchar(20)` cabe, e a tela
 * mascara com a regra brasileira — que le os dois primeiros digitos como DDD.
 * Entao `5511991785801` virava "(55) 11991-7858": o 55 ocupando o lugar do
 * DDD, o 11 engolido pelo prefixo, e o ultimo digito do numero cortado pelo
 * teto de onze. Tres defeitos num campo so, e nenhum deles visivel como erro —
 * so como "o telefone esta errado" na hora de ligar para o cliente.
 *
 * ─── A regra, e so ela ────────────────────────────────────────────────
 *
 * Telefone brasileiro tem 10 digitos (fixo) ou 11 (celular). Com o codigo do
 * pais na frente, 12 ou 13. Tirar os dois primeiros digitos SO nesses dois
 * tamanhos e o que separa "codigo do pais" de "DDD 55".
 *
 * **O DDD 55 EXISTE** — e Santa Maria, Uruguaiana e a regiao oeste do Rio
 * Grande do Sul. A primeira versao deste comentario afirmava o contrario
 * ("nao ha DDD 55 no Brasil") e a conclusao continuava certa pelo motivo
 * errado: o que torna o corte seguro nao e o DDD inexistir, e **nenhum numero
 * nacional ter 12 ou 13 digitos**. Justificativa errada sustentando regra
 * certa e o que autoriza a proxima pessoa a "corrigir" o tamanho e levar a
 * regra junto.
 *
 * Nao valida nem recusa: devolve o numero na forma em que o painel discar, e
 * deixa passar intacto o que nao reconhece. Campo de cadastro que recusa o que
 * nao entende e campo que perde dado — e um telefone estranho gravado como
 * esta pode ser conferido por quem atende; um telefone apagado, nao.
 */

/** So os digitos, sem mascara nem espaco. */
export function digitosDoTelefone(valor: unknown): string {
  return String(valor ?? '').replace(/[^0-9]/g, '')
}

/**
 * O 55 do pais fora da frente — quando o que sobra e um telefone daqui.
 *
 * Recebe e devolve SO DIGITOS de proposito: a decisao depende do tamanho, e
 * mascara ("+55 (11) 99178-5801" tem 21 caracteres) mudaria a contagem.
 */
export function semCodigoDoPais(digitos: string): string {
  if (!digitos.startsWith('55')) return digitos
  if (digitos.length !== 12 && digitos.length !== 13) return digitos
  return digitos.slice(2)
}

/**
 * O telefone na forma que o cadastro guarda: digitos, sem o codigo do pais.
 *
 * E a forma que a BUSCA compara e que o `tel:` do cartao disca. Usada na
 * importacao de planilha (a porta por onde as 1.018 linhas entraram) e na
 * comparacao de identidade do funil — sem ela, `5511991785801` e
 * `11991785801` sao dois contatos diferentes para o mesmo cliente, e o
 * "pulado por telefone repetido" deixa de pegar a segunda subida da mesma
 * planilha.
 */
export function telefoneDoCadastro(valor: unknown): string {
  return semCodigoDoPais(digitosDoTelefone(valor))
}


/**
 * OS DDDs QUE EXISTEM — a lista da Anatel, e nada alem dela.
 *
 * ─── Por que uma LISTA, e nao "dois digitos quaisquer" ────────────────
 *
 * A faixa de 11 a 99 tem 89 numeros; o Brasil usa 67. Os 22 que faltam —
 * 10, 20, 23, 25, 26, 29, 30, 36, 39, 40, 50, 52, 56, 57, 58, 59, 60, 70,
 * 72, 76, 78, 80, 90 — nao sao DDD de lugar nenhum: numero que comeca com
 * eles nao completa chamada em canto algum do pais, e hoje o cadastro
 * gravava todos sem piscar.
 *
 * Medido no banco de producao em 09/10/2026: dos 1.994 telefones gravados
 * (clientes e leads, campos `telefone` e `whatsapp`), **nenhum** tem DDD fora
 * desta lista. Entao a regra nao desfaz nada do que esta la — ela e so a
 * porta, fechada antes de o primeiro entrar.
 *
 * ─── O DDD 55 ESTA NA LISTA, e isso e deliberado ──────────────────────
 *
 * Esta lista nasceu de um relato — "simulei um erro onde o telefone 55 seria
 * o prefixo do pais e nao o DDD do Brasil" — e a conclusao honesta e que ela
 * NAO resolve esse caso: **55 e Santa Maria, Uruguaiana e o oeste do Rio
 * Grande do Sul**, e ha 1 lead de producao com ele. `(55) 99952-5677` e um
 * celular gaucho bem formado e indistinguivel de um numero colado com o
 * codigo do pais na frente, porque os dois tem exatamente a mesma cara.
 *
 * Quem protege contra o 55 do pais nao e esta lista, e `semCodigoDoPais`
 * acima: ele corta o 55 quando o total e 12 ou 13 digitos, que e o unico
 * tamanho em que o 55 so pode ser pais. Tirar o 55 daqui bloquearia cliente
 * de verdade do RS para nao resolver nada — e esta e a TERCEIRA vez que o
 * DDD 55 e discutido neste arquivo (ver `semCodigoDoPais`); fica escrito
 * para a quarta nao recomecar do zero.
 */
const DDDS_VALIDOS = new Set([
  '11', '12', '13', '14', '15', '16', '17', '18', '19',             // SP
  '21', '22', '24', '27', '28',                                     // RJ / ES
  '31', '32', '33', '34', '35', '37', '38',                         // MG
  '41', '42', '43', '44', '45', '46', '47', '48', '49',             // PR / SC
  '51', '53', '54', '55',                                           // RS
  '61', '62', '63', '64', '65', '66', '67', '68', '69',             // DF GO TO MT MS AC RO
  '71', '73', '74', '75', '77', '79',                               // BA / SE
  '81', '82', '83', '84', '85', '86', '87', '88', '89',             // PE AL PB RN CE PI
  '91', '92', '93', '94', '95', '96', '97', '98', '99',             // PA AM RR AP MA
])

/**
 * O TELEFONE QUE NAO PODE EXISTIR — e por que o cadastro recusa SO ele.
 *
 * ─── A regra, em duas linhas ──────────────────────────────────────────
 *
 * Desde a migracao da Anatel, TODO celular no Brasil tem NOVE digitos depois
 * do DDD, e o primeiro deles e sempre 9; fixo tem oito, e comeca em 2, 3, 4 ou
 * 5. Com DDD, entao:
 *
 * - **onze digitos** -> e celular, e a terceira casa tem que ser 9;
 * - **dez digitos com 9 na terceira casa** -> e celular SEM O NONO DIGITO:
 *   numero de antes da migracao, que nao completa mais chamada nenhuma.
 *
 * Fixo de dez digitos passa, e passa de proposito: o campo "Telefone" de um
 * cadastro recebe fixo de empresa todo dia, e exigir celular ali trocaria um
 * problema por outro.
 *
 * ─── O prejuizo real, medido em 08/10/2026 ────────────────────────────
 *
 * **Onze digitos comecando em 55.** O relato do dono ("esta ficando salvo como
 * (55) 119917858, ai nao ta dando pra discar") foi tratado como problema de
 * LEITURA: a mascara lia o 55 como DDD. Era, e o conserto cobriu as 1.018
 * linhas de treze digitos. Mas duas ja tinham passado pelo caminho inteiro:
 * alguem abriu a ficha, a mascara antiga desenhou "(55) 11986-9573" cortando
 * os dois ultimos digitos, e o Salvar gravou **a mascara** de volta. O que
 * ficou no banco tem ONZE digitos — e onze digitos nao sao alcancados por
 * `semCodigoDoPais`, que exige 12 ou 13: o numero estragado passava intacto,
 * mascarava igual e **se regravava a cada Salvar**. O defeito deixou de
 * depender da planilha e passou a se auto-sustentar.
 *
 * **Dez digitos com 9 na terceira casa.** Medido no mesmo dia, depois que a
 * regra de cima ja existia: 6 leads e 12 clientes de producao com celular de
 * dez digitos — numero antigo, copiado de cadastro velho. Ninguem reclamou,
 * porque esse erro nao volta como erro: volta como ligacao que nao completa,
 * `wa.me` dizendo que o numero nao existe e cobranca mandada para o vazio.
 * Volta como cliente que "sumiu".
 *
 * ─── Por que ESTAS formas podem ser recusadas ─────────────────────────
 *
 * O resto deste arquivo deixa passar o que nao entende — anotacao estranha
 * quem atende confere, telefone apagado nao. Estas duas sao diferentes porque
 * nao sao estranhas, sao **impossiveis**: nenhum telefone do Brasil tem essa
 * forma. Com 55 na frente nao ha terceira leitura — ou o 55 e o DDD de Santa
 * Maria (que existe), e ai a terceira casa tem que ser 9, ou e o codigo do
 * pais, e ai o numero obedece as regras daqui de qualquer forma.
 *
 * A recusa tambem e o que FECHA o ciclo do numero truncado: sem ela, reabrir a
 * ficha e salvar regravava o estrago, e o lead nunca saia desse estado por
 * conta propria. Mascara consertada arruma quem ENTRA; a recusa arruma quem ja
 * esta dentro, porque obriga a correcao a passar por quem tem o numero.
 *
 * **Nao se completa o numero sozinho.** Pre-fixar o 9 acertaria o celular
 * antigo e estragaria em silencio o truncado, que ja perdeu digito em outro
 * lugar. Quem tem o numero e quem cadastra: a recusa devolve a pergunta para
 * essa pessoa, com o numero digitado no texto.
 *
 * ─── O QUE ENTROU EM 09/10/2026, e o que continua passando ────────────
 *
 * A regra acima so sabia falar de numero que JA TINHA dez ou onze digitos.
 * `(11) 9995` — meio numero, digitado e salvo sem terminar — passava, e
 * `(70) 99952-5677` tambem, com um DDD que nao e de lugar nenhum. Agora o
 * cadastro exige o numero INTEIRO: DDD da lista da Anatel (`DDDS_VALIDOS`),
 * mais oito digitos de fixo ou nove de celular.
 *
 * Continua passando, e cada um por um motivo medido:
 *
 * - **vazio** — lead novo quase sempre nasce sem telefone;
 * - **zero na frente** — `(018) 3908-1457`, `0800`, `0300`: ver o comentario
 *   dentro da funcao, e o cliente real que deixou de gravar por causa disso;
 * - **fixo de dez digitos** — decisao do dono em 09/10/2026, com o numero na
 *   mesa: ha 123 fixos em producao, 10 deles de clientes da APOLLOSAT, que e
 *   empresa de verdade. Exigir celular no campo "Telefone" trocaria um
 *   problema por outro;
 * - **texto que nao e numero** — nao da para contar digito de "nao tem".
 *
 * O `soCelular` existe para o UNICO campo onde fixo nao faz sentido: WhatsApp
 * nao atende em telefone fixo, e o numero gravado ali vira `wa.me` e fila de
 * cobranca. Em producao ha 1 WhatsApp de dez digitos, e ele esta na empresa
 * 66, que e a base de teste.
 */
/**
 * As regras, uma funcao cada — e por que elas estao separadas assim.
 *
 * A conferencia nasceu com duas regras e cresceu para sete em 09/10/2026.
 * Numa funcao so, cada uma virava mais um `if` no meio de um paragrafo de
 * comentario, e a catraca de lint do repositorio reprovava com razao: o que
 * se perde ali nao e estilo, e a possibilidade de ler UMA regra sem atravessar
 * as outras seis.
 *
 * Cada funcao recebe os digitos JA limpos (sem mascara, sem o 55 do pais) e
 * devolve o motivo da recusa ou `null`. A ordem de chamada esta em
 * `motivoDeTelefoneInvalido`, e ela importa: tamanho antes de forma, porque
 * nao da para julgar a terceira casa de um numero que tem duas.
 */
type Conferencia = (d: string, valor: unknown, rotulo: string) => string | null

/*
 * NUMERO PELA METADE — a falha que o campo ACEITAVA em silencio.
 *
 * Ate 09/10/2026 so havia recusa para numero de dez ou onze digitos com a
 * forma errada. Quem parava de digitar no meio — `(11) 9995`, seis digitos —
 * salvava, e o cadastro ficava com um telefone que nao disca e que nenhuma
 * tela acusa: a mascara desenha o pedaco sem reclamar, e o erro so volta
 * meses depois, como ligacao que nao completa.
 *
 * O teto de onze pega o lado oposto: 12 ou 13 digitos que NAO comecam em 55
 * ja passaram por `semCodigoDoPais` sem corte, entao sobrou digito a mais —
 * numero estrangeiro, ou dois numeros colados no mesmo campo.
 */
const motivoDeTamanho: Conferencia = (d, valor, rotulo) => {
  if (d.length < 10) {
    return (
      `${rotulo} "${String(valor)}" esta incompleto: tem ${d.length} ` +
      `${d.length === 1 ? 'digito' : 'digitos'}, e um telefone do Brasil tem DDD + oito ` +
      '(fixo) ou nove (celular) digitos. Digite o numero inteiro, com DDD.'
    )
  }
  if (d.length > 11) {
    return (
      `${rotulo} "${String(valor)}" tem ${d.length} digitos: e mais do que cabe num telefone ` +
      'do Brasil (onze, com DDD). Confira se nao ha dois numeros no mesmo campo.'
    )
  }
  return null
}

/*
 * DDD QUE NAO E DE LUGAR NENHUM. Ver `DDDS_VALIDOS` acima, inclusive o
 * paragrafo sobre o 55 — que ESTA na lista, porque e Santa Maria/RS.
 */
const motivoDeDdd: Conferencia = (d, valor, rotulo) => {
  const ddd = d.slice(0, 2)
  if (DDDS_VALIDOS.has(ddd)) return null
  return (
    `${rotulo} "${String(valor)}" comeca com ${ddd}, que nao e DDD de nenhuma cidade do ` +
    'Brasil. Use o DDD de onde o cliente esta — 11 para Sao Paulo, 21 para o Rio, 31 para ' +
    'Belo Horizonte. O 55 do codigo do pais nao entra aqui.'
  )
}

/*
 * A FORMA DEPOIS DO DDD: onze digitos sao celular (9 na terceira casa), dez
 * sao fixo (2, 3, 4 ou 5).
 *
 * As outras terceiras casas de um numero de dez digitos sao celular que
 * perdeu o nono digito: a Anatel migrou as faixas 6, 7, 8 e 9 para nove
 * digitos, entao `(44) 9998-0053` e `(44) 8812-3456` sao o mesmo defeito — e
 * ate 09/10/2026 so o primeiro era recusado. Medido em producao no mesmo dia:
 * das 143 linhas de dez digitos, a terceira casa e 2 (2x), 3 (121x) e 9 (18x)
 * — ninguem perde cadastro com esta regra, e os 18 ja eram recusados.
 *
 * 0 e 1 na terceira casa nao sao nem uma coisa nem outra (numero local nao
 * comeca assim), e ganham texto proprio: mandar "falta o 9" para quem digitou
 * `(11) 1234-5678` manda a pessoa escrever um numero igualmente impossivel.
 */
const motivoDaForma: Conferencia = (d, valor, rotulo) => {
  if (d.length === 11) {
    if (d[2] === '9') return null
    return (
      `${rotulo} "${String(valor)}" nao pode existir: numero de onze digitos e celular, e ` +
      'celular comeca com 9 depois do DDD. Quase sempre e numero cortado — confira o numero ' +
      'completo com o cliente (com DDD, sem o 55 do pais).'
    )
  }
  if (['2', '3', '4', '5'].includes(d[2] as string)) return null
  if (d[2] === '0' || d[2] === '1') {
    return (
      `${rotulo} "${String(valor)}" nao pode existir: depois do DDD, telefone fixo comeca ` +
      'em 2, 3, 4 ou 5, e celular em 9. Confira o numero com o cliente.'
    )
  }
  return (
    `${rotulo} "${String(valor)}" esta incompleto: celular no Brasil tem NOVE digitos ` +
    'depois do DDD. Falta o 9 na frente — confirme o numero com o cliente.'
  )
}

/*
 * WHATSAPP NAO ATENDE EM FIXO. O numero gravado nesse campo vira link `wa.me`
 * e mensagem da regua de cobranca: um fixo ali nao devolve erro, devolve
 * silencio — a mensagem some e ninguem descobre que o cliente nunca foi
 * avisado. Ver [[bot-de-whatsapp-tem-quatro-elos]], o mesmo padrao de falha
 * que responde "sucesso".
 */
const motivoDeNaoSerCelular: Conferencia = (d, valor, rotulo) => {
  if (d.length !== 10) return null
  return (
    `${rotulo} "${String(valor)}" e um telefone fixo, e WhatsApp so existe em celular: ` +
    'sao onze digitos (DDD + 9 + oito). Se o cliente nao tem WhatsApp, deixe o campo vazio.'
  )
}

export function motivoDeTelefoneInvalido(
  valor: unknown,
  rotulo = 'Telefone',
  opcoes: { soCelular?: boolean } = {}
): string | null {
  const d = semCodigoDoPais(digitosDoTelefone(valor))
  /*
   * NUMERO QUE COMECA EM ZERO NAO E "DDD + ASSINANTE", e as regras abaixo
   * so sabem falar dessa forma.
   *
   * Prejuizo real, medido em producao em 08/10/2026, no dia em que a faixa de
   * recusa entrou: `01839081457` — o fixo `(018) 3908-1457`, escrito com o
   * zero de prefixo que meio cadastro do Brasil usa — era RECUSADO como
   * "celular que nao pode existir", porque tem onze digitos e a terceira casa
   * e o 8 do DDD. Ele esta no cadastro da COMERCIAL J PERES (empresa 2), que
   * e cliente de verdade: o cadastro dela nao gravava mais.
   *
   * O mesmo acontecia com `0800`, `0300` e `0500` — onze digitos, terceira
   * casa nao-9 —, que sao justamente o telefone que uma EMPRESA poe no
   * cadastro. Um campo que recusa o 0800 do cliente nao esta protegendo nada.
   *
   * Em portugues claro: o zero da frente e prefixo de discagem (0 + DDD) ou
   * marca de numero nao-geografico. Nos dois casos a contagem de digitos
   * deixa de significar o que as regras de baixo assumem, e a unica resposta
   * honesta e deixar passar — como faz o resto deste arquivo com o que nao
   * reconhece.
   */
  if (d.startsWith('0')) return null
  /*
   * VAZIO E TEXTO PASSAM, e as regras de baixo nao sabem falar deles.
   *
   * Campo em branco e lead que nasceu sem telefone — a maioria. E "nao tem",
   * "falar com a esposa" ou um ramal anotado no campo errado nao tem digito
   * para contar: recusar isso nao produz um numero certo, produz um cadastro
   * que nao grava. O resto deste arquivo trata assim tudo o que nao entende.
   */
  if (d === '') return null
  /*
   * A ORDEM IMPORTA: tamanho, depois DDD, depois forma. Nao da para julgar a
   * terceira casa de um numero que tem duas, e um DDD inexistente num numero
   * pela metade e ruido — o que falta ali e o resto do numero.
   *
   * `soCelular` entra por ULTIMO porque e a unica regra que depende do campo,
   * e nao do numero: o texto dela fala de WhatsApp, e so faz sentido depois de
   * o numero ter se provado um telefone valido.
   */
  const conferencias: Conferencia[] = [motivoDeTamanho, motivoDeDdd, motivoDaForma]
  if (opcoes.soCelular) conferencias.push(motivoDeNaoSerCelular)
  for (const conferir of conferencias) {
    const motivo = conferir(d, valor, rotulo)
    if (motivo) return motivo
  }
  return null
}

/**
 * Os campos de telefone do cadastro — cliente e lead juntos.
 *
 * Lista unica de proposito: nome que falta aqui e campo que volta a travar a
 * gravacao, e o defeito nao aparece como erro de telefone, aparece como "nao
 * consigo salvar o cliente". Nome que sobra nao faz nada — campo ausente do
 * corpo e do registro simplesmente nao e olhado.
 */
export const CAMPOS_DE_TELEFONE = [
  'telefone', 'whatsapp', 'telefone_fixo', 'telefone_emergencia',
] as const

/**
 * O corpo do PUT sem o telefone RECUSADO QUE NAO MUDOU.
 *
 * ─── O prejuizo real, medido em producao em 08/10/2026 ────────────────
 *
 * A faixa de recusa (`motivoDeTelefoneInvalido`) entrou neste mesmo dia e
 * vale no PUT. O formulario de cliente reenvia TODOS os campos a cada Salvar,
 * inclusive o telefone que a pessoa nao encostou. Resultado medido pela rota,
 * na empresa 66:
 *
 *   PUT { nome, telefone (o do banco, intacto), observacoes }  -> RECUSADO
 *   PUT { observacoes }                                        -> GRAVOU
 *
 * Ou seja: todo cadastro que JA TINHA um telefone fora da regra deixou de
 * poder ser editado — em NADA. Trocar a observacao, corrigir o endereco,
 * mudar o plano: tudo respondia erro de telefone. Em producao isso alcancava
 * 3 clientes da COMERCIAL J PERES (empresa 2, cliente de verdade), 10 da
 * empresa de teste e 7 leads.
 *
 * E a recusa nem estava errada nesses casos: `6796638364` e mesmo um celular
 * sem o nono digito. O erro era a CONSEQUENCIA — travar o registro inteiro
 * por causa de um campo que ninguem estava mudando, e cujo valor certo esta
 * com o cliente, nao com quem opera a tela.
 *
 * ─── A regra ──────────────────────────────────────────────────────────
 *
 * Regra de campo so pesa quando aquele campo e o que se esta mudando. Se o
 * telefone enviado tem os MESMOS digitos do que esta gravado, ele nao e uma
 * tentativa de escrever nada: sai do corpo, e o Salvar julga o resto.
 *
 * Tirar do corpo (em vez de afrouxar a recusa) e o que preserva as duas
 * coisas ao mesmo tempo: quem TENTA gravar um numero impossivel continua
 * sendo recusado — inclusive quem tenta CORRIGIR um desses cadastros com
 * outro numero errado —, e quem so quer mudar a observacao consegue.
 *
 * Nao e perda de dado: o campo retirado tinha exatamente o valor que ja
 * esta no banco. E nao e porta dos fundos: numero DIFERENTE do gravado passa
 * pela recusa normalmente, e e assim que o cadastro sai desse estado.
 *
 * Ver [[form-que-reenvia-tudo-vira-bloqueio]] — e o mesmo defeito do modal da
 * Agenda, na mesma semana, por reenviar campo que ninguem tocou.
 */
export function semTelefoneQueNaoMudou<T extends Record<string, unknown>>(
  corpo: T,
  atual: Record<string, unknown> | null | undefined
): T {
  if (!atual) return corpo
  let copia: Record<string, unknown> | null = null
  for (const campo of CAMPOS_DE_TELEFONE) {
    if (!(campo in corpo) || !(campo in atual)) continue
    // So sai do corpo o que SERIA RECUSADO: telefone bom segue o caminho
    // normal, para a gravacao continuar gravando o que a tela mandou.
    if (motivoDeTelefoneInvalido(corpo[campo]) === null) continue
    if (telefoneDoCadastro(corpo[campo]) !== telefoneDoCadastro(atual[campo])) continue
    copia ??= { ...corpo }
    delete copia[campo]
  }
  return (copia as T) ?? corpo
}
