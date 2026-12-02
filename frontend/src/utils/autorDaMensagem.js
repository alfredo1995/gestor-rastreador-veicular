/**
 * QUEM ESCREVEU — nome legível, papel e cor, a partir do perfil gravado.
 *
 * A conversa da ordem guarda `autor_perfil` como a chave do sistema
 * (`instalador`, `admin`, `supervisor`...). Isso é o nome da coluna, não o que
 * se mostra a uma pessoa: "instalador" aparecia cru embaixo de cada balão, e
 * quem lê a conversa procura "o técnico" e "o escritório" — foi assim que a
 * tela de Suporte já tinha resolvido o mesmo problema (`ConversaDoChamado`,
 * 26/09/2026), com um mapa próprio que ninguém mais podia reaproveitar.
 *
 * A COR tem função, não enfeite: ela é a única coisa que distingue dois autores
 * do MESMO lado da conversa. Numa ordem em que o supervisor e o financeiro
 * respondem, os dois balões ficam à direita, em azul, e sem cor na inicial a
 * leitura vira "o escritório falou duas vezes" quando foram duas pessoas
 * diferentes.
 *
 * Os valores são hexadecimais da paleta do `cupertino.css`, e não tokens CSS:
 * eles entram em `${cor}22` para montar o fundo da inicial, e um token com dois
 * dígitos de transparência colados no fim não é cor nenhuma — o navegador
 * descarta a regra e a inicial sai sem fundo, sem erro no build nem no lint
 * (memória `var-css-inexistente-pinta-o-tema-claro`). Os sete tons escolhidos
 * são os mesmos nos dois temas de propósito: a cor diz QUEM, e quem não muda
 * com o tema do aparelho de quem lê.
 */

const PAPEIS = {
  instalador:  { papel: 'técnico em campo', cor: '#FF9500' },
  admin:       { papel: 'administração',    cor: '#007AFF' },
  supervisor:  { papel: 'supervisão',       cor: '#5856D6' },
  financeiro:  { papel: 'financeiro',       cor: '#34C759' },
  suporte:     { papel: 'suporte',          cor: '#30B0C7' },
  vendedor:    { papel: 'vendas',           cor: '#FF2D55' },
  super_admin: { papel: 'plataforma',       cor: '#8E8E93' },
}

const DESCONHECIDO = { papel: 'autor sem perfil', cor: '#8E8E93' }

/** O papel e a cor de quem escreveu. Perfil novo no sistema cai no cinza. */
export function papelDoAutor(perfil) {
  return PAPEIS[perfil] ?? DESCONHECIDO
}

/**
 * As INICIAIS para o círculo do autor — no máximo duas letras.
 *
 * Primeira e última palavra, e não as duas primeiras: "Rafael Antunes de
 * Oliveira" vira RO, que é como a pessoa é reconhecida. Preposição não entra
 * (de, da, dos...), senão sobraria "RD".
 *
 * Sem nome, devolve nada — e quem desenha mostra o círculo vazio em vez de
 * inventar uma letra. Mensagem antiga pode ter `autor_nome` nulo (conta apagada
 * antes de a coluna existir), e uma inicial inventada ali apontaria para a
 * pessoa errada.
 */
export function iniciaisDoNome(nome) {
  const partes = String(nome ?? '')
    .trim()
    .split(/\s+/)
    .filter((p) => p.length > 1 && !/^(de|da|do|das|dos|e)$/i.test(p))
  if (!partes.length) return ''
  const primeira = partes[0][0]
  const ultima = partes.length > 1 ? partes[partes.length - 1][0] : ''
  return (primeira + ultima).toUpperCase()
}
