/**
 * A FAIXA VERMELHA DIZ QUAL CAMPO, E DIZ TODOS.
 *
 * ─── O defeito que originou este arquivo ──────────────────────────────
 *
 * A API recusa com o nome do campo:
 *
 *     { "message": "Dados invalidos.", "errors": { "imei": ["Required"] } }
 *
 * E a tela mostrava `Object.values(errors)[0]` — que **descarta a chave**. O
 * usuário lia a palavra `Required`, sozinha, em inglês, num painel inteiro em
 * português, sem nada dizendo a que campo ela se refere.
 *
 * Isso foi achado DUAS vezes:
 *
 *   03/09/2026  o dono foi cadastrar a primeira empresa pela tela e o Salvar
 *               "não fazia nada" — eram seis campos faltando no fim do modal.
 *   08/09/2026  o mesmo sintoma no cadastro de rastreador, no percurso de
 *               usabilidade.
 *
 * Entre as duas datas a correção existiu — **em uma cópia só**, dentro de
 * `Tenants.jsx`, com um mapa de rótulos escrito à mão. E é exatamente por isso
 * que ela não se espalhou: copiá-la para as outras vinte telas significaria
 * manter vinte mapas, e ninguém faz isso. A correção cara não viaja.
 *
 * ─── Por que aqui não precisa de mapa ─────────────────────────────────
 *
 * O `CrudPage` **já conhece o rótulo de cada campo**: é ele quem os desenha, a
 * partir de `formFields`. `rotulosDe()` extrai o mapa da mesma declaração que
 * a tela usa para renderizar — então rótulo novo aparece na mensagem de erro
 * sem ninguém lembrar de acrescentá-lo em dois lugares.
 *
 * Telas que montam o formulário à mão (Empresas, Planos de Plataforma) passam
 * o próprio mapa; o formato é o mesmo.
 */

/**
 * As mensagens do validador chegam em inglês; aqui viram o que se lê.
 *
 * Traduz só o que o Zod produz por PADRÃO. Mensagem escrita à mão no backend
 * já vem em português e passa inteira — é o caso de `motivoDeSenhaFraca` e do
 * aviso de documento duplicado, que explicam coisas que "obrigatório" não
 * explicaria.
 */
export function traduzir(msg) {
  const t = String(msg || '')
  if (t === 'Required') return 'obrigatório'
  if (t.indexOf('Invalid email') === 0) return 'e-mail inválido'
  if (t.indexOf('Expected number') === 0) return 'precisa ser um número'
  if (t.indexOf('Invalid enum value') === 0) return 'valor fora das opções'
  const min = t.match(/at least (\d+) character/)
  if (min) return min[1] === '1' ? 'obrigatório' : 'mínimo ' + min[1] + ' caracteres'
  const max = t.match(/at most (\d+) character/)
  if (max) return 'máximo ' + max[1] + ' caracteres'
  // FAIXA NUMERICA.
  // Achado em 08/09/2026 no cadastro de vendedor: comissao de 150% foi
  // recusada com "Number must be less than or equal to 100" — num painel
  // inteiro em portugues. O nome do campo ja vinha traduzido; o MOTIVO, nao.
  // As quatro formas do Zod, e a ordem importa: "less than or equal to"
  // precisa ser testada ANTES de "less than", senao a primeira nunca casa.
  const ateNum = t.match(/Number must be less than or equal to ([\d.,-]+)/)
  if (ateNum) return 'no máximo ' + ateNum[1]
  const deNum = t.match(/Number must be greater than or equal to ([\d.,-]+)/)
  if (deNum) return 'no mínimo ' + deNum[1]
  const menor = t.match(/Number must be less than ([\d.,-]+)/)
  if (menor) return 'precisa ser menor que ' + menor[1]
  const maior = t.match(/Number must be greater than ([\d.,-]+)/)
  if (maior) return 'precisa ser maior que ' + maior[1]
  if (t === 'Invalid date') return 'data inválida'
  if (t === 'Invalid url') return 'endereço inválido'
  if (t === 'Invalid input' || t === 'Invalid') return 'valor inválido'
  return t
}

/**
 * O mapa `chave → rótulo` a partir da MESMA declaração que desenha o formulário.
 *
 * Sem isto, a mensagem nomearia a coluna do banco (`nome_fantasia`,
 * `installation_point_id`), que é o nome que a pessoa NÃO vê em lugar nenhum
 * da tela — e mandar procurar um campo por um nome que não aparece é quase
 * tão ruim quanto não nomear.
 */
export function rotulosDe(formFields) {
  const mapa = {}
  for (const campo of formFields || []) {
    if (campo && campo.key) mapa[campo.key] = campo.label || campo.key
  }
  return mapa
}

/**
 * Monta a faixa vermelha nomeando CADA campo recusado.
 *
 * Lista todos, e não só o primeiro: com seis faltando, corrigir um de cada vez
 * são seis viagens até o fim do modal — e a cada viagem a pessoa aprende só
 * mais um campo, sem nunca ver o tamanho do problema.
 */
export function mensagemDeRecusa(errors, rotulos, fallback) {
  const campos = Object.keys(errors || {})
  if (!campos.length) return fallback || 'Erro ao salvar'
  const partes = campos.map((chave) => {
    const bruta = errors[chave]
    const primeira = Array.isArray(bruta) ? bruta[0] : bruta
    return ((rotulos && rotulos[chave]) || chave) + ': ' + traduzir(primeira)
  })
  return 'Corrija antes de salvar — ' + partes.join('  |  ')
}

/**
 * O tratamento inteiro de uma falha de gravação, num lugar só.
 *
 * `err` é o erro do axios. Devolve o texto para a faixa vermelha.
 *
 * Recusa por VALIDAÇÃO (422 com `errors`) nomeia os campos; qualquer outra
 * coisa mostra a mensagem que o servidor mandou — que nos casos que importam
 * é escrita à mão e explica mais do que qualquer tradução daria: documento
 * duplicado, valor cifrado que não coube, empresa suspensa.
 */
export function erroAoSalvar(err, rotulos, fallback) {
  const dados = err && err.response && err.response.data
  const errors = dados && dados.errors
  if (errors && Object.keys(errors).length) {
    return mensagemDeRecusa(errors, rotulos, fallback)
  }
  return (dados && dados.message) || fallback || 'Erro ao salvar'
}
