import { describe, it, expect } from 'vitest'
import { digitosDoTelefone, semCodigoDoPais, telefoneDoCadastro, motivoDeTelefoneInvalido } from './telefone.js'

/**
 * REGRESSAO de 08/10/2026: "os leads, por exemplo o numero 11991785801, estao
 * ficando salvos como (55) 119917858, ai nao ta dando pra discar".
 *
 * 1.018 de 1.311 leads de uma empresa de producao, subidos por planilha no
 * formato internacional. Ver o cabecalho de `telefone.ts`.
 *
 * A regra desta guarda tem DOIS lados, e o segundo e o que costuma faltar:
 * ela cobra que o 55 saia quando e codigo de pais, e cobra que ele FIQUE
 * quando nao e. Guarda que so testa o primeiro lado fica verde com um
 * `replace('55','')` que estraga todo numero de DDD 55... que nao existe, mas
 * tambem estraga `5511` no meio e o numero curto que comeca em 55.
 */
describe('o 55 do codigo do pais', () => {
  it('sai do celular em formato internacional (13 digitos)', () => {
    expect(telefoneDoCadastro('5511991785801')).toBe('11991785801')
  })

  it('sai do fixo em formato internacional (12 digitos)', () => {
    expect(telefoneDoCadastro('553134567890')).toBe('3134567890')
  })

  it('sai tambem quando o numero vem mascarado', () => {
    expect(telefoneDoCadastro('+55 (11) 99178-5801')).toBe('11991785801')
  })

  it('NAO sai de um celular que ja esta certo e por acaso comeca em 55', () => {
    // DDD 55 nao existe no Brasil, mas este numero tem onze digitos: tirar
    // dois faria dele um numero de nove, que nao disca em lugar nenhum.
    expect(telefoneDoCadastro('55991785801')).toBe('55991785801')
  })

  it('NAO sai de numero curto que comeca em 55', () => {
    expect(telefoneDoCadastro('5533')).toBe('5533')
  })

  it('NAO sai do que nao comeca em 55', () => {
    expect(telefoneDoCadastro('11991785801')).toBe('11991785801')
  })

  it('e idempotente: passar duas vezes nao tira dois pares de digitos', () => {
    const uma = telefoneDoCadastro('5511991785801')
    expect(telefoneDoCadastro(uma)).toBe(uma)
  })

  it('numero com 14 digitos ou mais passa intacto', () => {
    // Nao e telefone brasileiro: o painel nao sabe o que e, e campo de
    // cadastro que "corrige" o que nao entende perde dado.
    expect(telefoneDoCadastro('551199178580112')).toBe('551199178580112')
  })
})

describe('digitos e entrada estranha', () => {
  it('tira mascara, espaco e sinal', () => {
    expect(digitosDoTelefone('(11) 9 9178-5801')).toBe('11991785801')
  })

  it('nulo, indefinido e texto sem numero viram vazio', () => {
    expect(digitosDoTelefone(null)).toBe('')
    expect(digitosDoTelefone(undefined)).toBe('')
    expect(digitosDoTelefone('nao tem')).toBe('')
  })

  it('semCodigoDoPais recebe SO digitos — mascara mudaria a contagem', () => {
    // "+55 (11) 99178-5801" tem 19 caracteres: nenhum dos dois tamanhos que a
    // regra reconhece. Por isso a funcao publica limpa antes de decidir.
    expect(semCodigoDoPais('+55 (11) 99178-5801')).toBe('+55 (11) 99178-5801')
    expect(semCodigoDoPais('5511991785801')).toBe('11991785801')
  })
})

/**
 * O NONO DIGITO.
 *
 * A guarda tem DOIS lados, e o segundo e o que costuma faltar: ela cobra que o
 * celular incompleto seja recusado, e cobra que o FIXO de dez digitos e o
 * celular inteiro PASSEM. Guarda que so testa o primeiro lado fica verde com um
 * "recusa tudo que tem dez digitos", que bloquearia o telefone de empresa — e o
 * campo de cadastro passaria a perder dado, que e o erro oposto e pior.
 */
describe('o nono digito do celular', () => {
  it('recusa o celular de dez digitos (o 9 nao foi digitado)', () => {
    const motivo = motivoDeTelefoneInvalido('(44) 9998-0053')
    expect(motivo, 'passou um celular que nao completa chamada').toBeTruthy()
    expect(motivo).toContain('NOVE')
  })

  it('o FIXO de dez digitos passa — ele tem oito digitos de proposito', () => {
    expect(motivoDeTelefoneInvalido('(41) 3555-0100')).toBeNull()
    expect(motivoDeTelefoneInvalido('(11) 2345-6789')).toBeNull()
  })

  it('o celular inteiro passa, mascarado ou so em digitos', () => {
    expect(motivoDeTelefoneInvalido('(44) 99998-0053')).toBeNull()
    expect(motivoDeTelefoneInvalido('44999980053')).toBeNull()
  })

  it('o formato internacional de treze digitos passa', () => {
    // `5511991785801` e um celular inteiro: o 55 sai antes da contagem.
    expect(motivoDeTelefoneInvalido('5511991785801')).toBeNull()
    expect(motivoDeTelefoneInvalido('+55 (11) 99178-5801')).toBeNull()
  })

  it('recusa os onze digitos que o truncamento produz', () => {
    // A forma antiga de `telefoneImpossivel`: so que agora a regra vale para
    // QUALQUER DDD, e nao so para o 55 da frente — onze digitos no Brasil sao
    // sempre celular, e celular sempre comeca com 9.
    expect(motivoDeTelefoneInvalido('(55) 11986-9573')).toBeTruthy()
  })

  /*
   * ESTA AFIRMACAO ESTAVA INVERTIDA, e o teste segurava o defeito no lugar.
   *
   * A linha dizia `expect(motivoDeTelefoneInvalido('01839081457')).toBeTruthy()`
   * — ou seja, afirmava como CORRETO recusar `(018) 3908-1457`, um fixo
   * escrito com o zero de prefixo. Esse numero e dado real da empresa 2, e a
   * recusa deixou o cadastro dela sem poder ser gravado no mesmo dia em que a
   * faixa entrou.
   *
   * E o mesmo acidente de `mover a ultima parada para a frente TROCA as duas
   * de horario`: a guarda escrita junto com a regra herda a premissa da regra,
   * e passa a afirmar o defeito. Ver
   * [[parar-de-destruir-nao-e-parar-de-mover]].
   */
  it('numero que comeca em zero nao e julgado pela contagem de digitos', () => {
    // 0 + DDD + fixo de oito: onze digitos, terceira casa nao-9.
    expect(motivoDeTelefoneInvalido('01839081457')).toBeNull()
    expect(motivoDeTelefoneInvalido('(018) 3908-1457')).toBeNull()
    // Nao-geografico, que e o telefone que uma EMPRESA cadastra.
    expect(motivoDeTelefoneInvalido('08007771234')).toBeNull()
    expect(motivoDeTelefoneInvalido('0300 313 1234')).toBeNull()
  })

  it('o celular de Santa Maria (DDD 55 de verdade) passa', () => {
    expect(motivoDeTelefoneInvalido('55998765432')).toBeNull()
  })

  it('vazio, nulo e texto sem numero passam', () => {
    // Campo de cadastro que recusa o que nao entende perde dado: "nao tem"
    // continua "nao tem".
    expect(motivoDeTelefoneInvalido('')).toBeNull()
    expect(motivoDeTelefoneInvalido(null)).toBeNull()
    expect(motivoDeTelefoneInvalido('nao tem')).toBeNull()
  })

  it('o rotulo entra na mensagem — WhatsApp nao manda olhar o Telefone', () => {
    expect(motivoDeTelefoneInvalido('4499980053', 'WhatsApp')).toContain('WhatsApp')
  })
})

/**
 * O DDD QUE EXISTE, E O NUMERO INTEIRO.
 *
 * Entrou em 09/10/2026, a pedido do dono, depois de ele simular um cadastro
 * com `(55) 99952-5677` achando que o 55 era o codigo do pais no lugar do DDD.
 *
 * A guarda tem TRES lados, e o terceiro e o que esta regra mais arrisca
 * quebrar:
 *
 * 1. recusa o DDD que nao existe e o numero pela metade — o que foi pedido;
 * 2. **aceita os 67 DDDs reais, o 55 entre eles** — recusar o 55 era a leitura
 *    obvia do pedido, e teria bloqueado todo cliente do oeste do RS para nao
 *    resolver nada, porque um celular de Santa Maria e indistinguivel de um
 *    numero colado com o 55 do pais;
 * 3. **aceita o que ja passava**: fixo de dez digitos, zero na frente, vazio,
 *    texto. Regra nova e onde a antiga morre em silencio — ver
 *    [[guarda-nova-engole-o-caso-do-teste]].
 */
describe('o DDD e o numero inteiro', () => {
  it('recusa os DDDs que nao sao de cidade nenhuma', () => {
    // Os 22 buracos da faixa 11-99. Um de cada ponta e um do meio.
    for (const ddd of ['10', '20', '30', '50', '60', '70', '80', '90', '23', '39']) {
      const motivo = motivoDeTelefoneInvalido(`${ddd}999525677`)
      expect(motivo, `DDD ${ddd} passou, e ele nao existe`).toBeTruthy()
      expect(motivo).toContain(ddd)
    }
  })

  /*
   * O LADO QUE A REGRA MAIS ARRISCA. Uma lista escrita a mao esquece DDD, e
   * DDD esquecido nao aparece como erro: aparece como "nao consigo cadastrar
   * esse cliente", meses depois, numa cidade so. Entao a guarda cobra os 67,
   * um por um — nao uma amostra.
   */
  it('aceita os 67 DDDs que existem no Brasil', () => {
    const todos = [
      11, 12, 13, 14, 15, 16, 17, 18, 19,
      21, 22, 24, 27, 28,
      31, 32, 33, 34, 35, 37, 38,
      41, 42, 43, 44, 45, 46, 47, 48, 49,
      51, 53, 54, 55,
      61, 62, 63, 64, 65, 66, 67, 68, 69,
      71, 73, 74, 75, 77, 79,
      81, 82, 83, 84, 85, 86, 87, 88, 89,
      91, 92, 93, 94, 95, 96, 97, 98, 99,
    ]
    expect(todos.length, 'a lista do teste mudou de tamanho').toBe(67)
    for (const ddd of todos) {
      expect(motivoDeTelefoneInvalido(`${ddd}999525677`), `DDD ${ddd} foi recusado`).toBeNull()
    }
  })

  it('o DDD 55 e Santa Maria/RS, e o celular de la passa inteiro', () => {
    // O numero exato do relato de 09/10/2026. Recusar isto era o pedido
    // literal, e seria o defeito: ver o comentario de `DDDS_VALIDOS`.
    expect(motivoDeTelefoneInvalido('(55) 99952-5677')).toBeNull()
  })

  it('recusa o numero pela metade, dizendo quantos digitos faltam', () => {
    const motivo = motivoDeTelefoneInvalido('(11) 9995')
    expect(motivo, 'meio numero foi gravado sem reclamacao').toBeTruthy()
    expect(motivo).toContain('6')
    // E o numero digitado aparece no texto: "incompleto" sem o numero nao diz
    // qual dos quatro campos de telefone da ficha esta errado.
    expect(motivo).toContain('(11) 9995')
  })

  it('recusa digito a mais — dois numeros colados no mesmo campo', () => {
    // 12 digitos que NAO comecam em 55 nao sao formato internacional: nada os
    // corta, entao sobrou digito.
    expect(motivoDeTelefoneInvalido('119995256771')).toBeTruthy()
  })

  it('dez digitos so e fixo se a terceira casa for 2, 3, 4 ou 5', () => {
    // 6, 7 e 8 eram faixa de celular antes do nono digito: dez digitos ali e
    // numero truncado, igual ao 9 — e passava ate 09/10/2026.
    expect(motivoDeTelefoneInvalido('4488120053')).toContain('NOVE')
    expect(motivoDeTelefoneInvalido('4477120053')).toContain('NOVE')
    // 0 e 1 nao sao nem fixo nem celular, e ganham texto proprio: mandar
    // "falta o 9" manda escrever um numero igualmente impossivel.
    expect(motivoDeTelefoneInvalido('4411120053')).toContain('2, 3, 4 ou 5')
  })

  it('WhatsApp exige celular; Telefone continua aceitando fixo', () => {
    const fixo = '(41) 3555-0100'
    expect(motivoDeTelefoneInvalido(fixo, 'Telefone')).toBeNull()
    const motivo = motivoDeTelefoneInvalido(fixo, 'WhatsApp', { soCelular: true })
    expect(motivo, 'fixo no WhatsApp vira wa.me que nao entrega nada').toBeTruthy()
    expect(motivo).toContain('WhatsApp')
    // E o celular passa nos dois.
    expect(motivoDeTelefoneInvalido('(41) 99555-0100', 'WhatsApp', { soCelular: true })).toBeNull()
  })

  /*
   * O TERCEIRO LADO, repetido de proposito: tudo o que ja passava continua
   * passando. Sem isto, "recusa numero incompleto" vira "recusa 0800", e o
   * cadastro da empresa 2 para de gravar de novo — exatamente o acidente de
   * 08/10/2026, documentado dentro de `motivoDeTelefoneInvalido`.
   */
  it('nada do que ja passava passou a ser recusado', () => {
    for (const bom of [
      '', 'nao tem', '(41) 3555-0100', '(44) 99998-0053', '44999980053',
      '5511991785801', '+55 (11) 99178-5801', '01839081457', '(018) 3908-1457',
      '08007771234', '0300 313 1234', '55998765432',
    ]) {
      expect(motivoDeTelefoneInvalido(bom), `"${bom}" passou a ser recusado`).toBeNull()
    }
  })
})
