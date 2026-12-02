import { describe, it, expect } from 'vitest'
import fs from 'node:fs'
import path from 'node:path'
import { fileURLToPath } from 'node:url'

/**
 * PROTECAO QUE NAO PROTEGE PRECISA DIZER QUE NAO PROTEGE.
 *
 * ─── O que este arquivo guarda ────────────────────────────────────────
 *
 * O `.htaccess` da raiz tem 6,5 KB de WAF: injecao de SQL, XSS, path
 * traversal, bloqueio de scanner, extensao perigosa. Ele foi escrito para
 * LiteSpeed/Apache + PHP, que parou de rodar em 08/05/2026. **O nginx nao le
 * `.htaccess`** — o mecanismo simplesmente nao existe nesse servidor.
 *
 * Ate 08/09/2026 nada dizia isso. O arquivo abria com "Security Hardened", o
 * `CLAUDE.md` o descrevia como "Root: WAF + security headers", e a unica
 * mencao a ele na stack Node prometia que o nginx "replicava" o arquivo. Tres
 * lugares afirmando protecao ativa sobre um arquivo que ninguem le.
 *
 * O prejuizo nao e o arquivo morto: e a atencao que ele desvia. Quem revisa a
 * borda encontra um WAF completo, marca o assunto como resolvido, e nao vai
 * conferir o que o nginx faz de verdade.
 *
 * ─── O achado que o terceiro bloco encoda ─────────────────────────────
 *
 * `server_tokens off` estava no vhost do CONTAINER desde sempre, e nao
 * alcancava nada. No `proxy_pass`, o nginx ESCONDE o cabecalho `Server` que
 * vem de cima (`Server` esta na lista padrao de `proxy_hide_header`) e poe o
 * dele no lugar. Quem responde ao navegador e o vhost do HOST, e ele
 * anunciava a versao exata:
 *
 *     Server: nginx/1.24.0 (Ubuntu)      medido em 08/09/2026
 *
 * E a MESMA forma de defeito da v6.8.43 (cabecalho no nivel `server` que a
 * location descartava) e do `CRON_TZ` (variavel que o cron ignora): a defesa
 * existe, esta correta, e mora no lugar que ninguem consulta. Por isso a
 * guarda exige os DOIS lados — exigir so o container aprovaria exatamente o
 * estado que estava errado.
 */

const AQUI = path.dirname(fileURLToPath(import.meta.url))
const RAIZ = path.resolve(AQUI, '../../..')

const HTACCESS = path.join(RAIZ, '.htaccess')
const VHOST_CONTAINER = path.join(RAIZ, 'docker', 'nginx', 'conf.d', 'rastor.conf')
const VHOST_HOST = path.join(RAIZ, 'deploy', 'vps', 'nginx-painel.modelo.conf')

describe('.htaccess — declarado historico, e nao protecao ativa', () => {
  it('o aviso esta no TOPO, onde quem abre o arquivo bate primeiro', () => {
    const linhas = fs.readFileSync(HTACCESS, 'utf8').split(/\r?\n/)

    // A colheita antes do resultado: arquivo vazio passaria em tudo abaixo.
    expect(linhas.length).toBeGreaterThan(50)

    // So as primeiras linhas. Enterrado no meio, o aviso nao cumpre o papel —
    // quem abre um arquivo de configuracao le o cabecalho e pula para a regra
    // que veio procurar.
    const topo = linhas.slice(0, 20).join('\n')

    expect(
      topo,
      'O .htaccess precisa declarar, nas primeiras linhas, que nao e lido por ' +
        'ninguem. Sem isso ele se apresenta como WAF ativo (ele abre com "Security ' +
        'Hardened") e desvia a atencao de quem for revisar a borda de verdade.',
    ).toMatch(/NAO PROTEGE NADA|NAO E LIDO/i)
  })

  it('nenhum arquivo VIVO promete que o nginx replica o .htaccess', () => {
    // So o que descreve o sistema de HOJE. Os 13 documentos datados de 05/08
    // carregam banner de "fotografia" desde a v6.6.1, e historia declarada nao
    // vira mentira — acusa-los faria a guarda gritar a toa, que e como guarda
    // acaba desligada.
    const vivos = [
      path.join(RAIZ, 'CLAUDE.md'),
      VHOST_CONTAINER,
      VHOST_HOST,
      path.join(RAIZ, 'docker', 'nginx', 'conf.d', 'snippets', 'seguranca.conf'),
    ]

    const lidos = vivos.filter((f) => fs.existsSync(f))
    expect(lidos.length, 'a guarda nao achou os arquivos que devia ler').toBe(vivos.length)

    for (const arquivo of lidos) {
      // Por LINHA, e as duas palavras na mesma. Um regex costurando
      // "replica ... .htaccess" numa expressao so tem de adivinhar o que vem
      // no meio ("replicados DO .htaccess", "replica O .htaccess",
      // "replicando os headers do .htaccess") — e a primeira versao desta
      // guarda errou exatamente ai: nasceu passando sobre a frase que existia.
      const linhas = fs.readFileSync(arquivo, 'utf8').split(/\r?\n/)
      const promete = linhas.some((l) => /replic/i.test(l) && /\.htaccess/i.test(l))

      expect(
        promete,
        `${path.relative(RAIZ, arquivo)} afirma que o nginx replica o .htaccess. ` +
          'Ele nao replica: o WAF de query string e o bloqueio por User-Agent NAO ' +
          'foram portados, e a decisao de nao porta-los esta escrita no topo do ' +
          '.htaccess. Promessa de replica manda alguem confiar em regra que nao existe.',
      ).toBe(false)
    }
  })
})

describe('a versao do nginx nao sai na resposta', () => {
  /**
   * Os dois lados, e nao um. Ver o cabecalho: o do container sozinho e o
   * estado que ESTAVA errado.
   */
  it.each([
    ['vhost do container', VHOST_CONTAINER],
    ['vhost do host (modelo)', VHOST_HOST],
  ])('%s declara server_tokens off', (_nome, arquivo) => {
    const texto = fs.readFileSync(arquivo, 'utf8')

    // Sem comentario: a linha precisa estar VIVA, e os dois arquivos EXPLICAM
    // o defeito citando `server_tokens` no texto ao redor.
    const viva = texto
      .split(/\r?\n/)
      .some((l) => /^\s*server_tokens\s+off\s*;/.test(l))

    expect(
      viva,
      'Sem esta linha o nginx anuncia a versao exata em toda resposta, que e o ' +
        'primeiro dado que se procura para casar o servidor com uma CVE conhecida — ' +
        'a mesma razao pela qual a v6.8.43 tirou a versao do Node do GET /. Os DOIS ' +
        'vhosts precisam dela: no proxy_pass o nginx esconde o Server de cima e poe ' +
        'o dele, entao o do container nunca alcanca o navegador.',
    ).toBe(true)
  })
})
