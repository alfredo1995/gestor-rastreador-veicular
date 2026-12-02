# -*- coding: utf-8 -*-
"""
Monta a pagina do roteiro do CICLO COMPLETO — os passos, com o print de cada um.

    python montar-ciclo.py <roteiro.json> <saida.html> [--embutir]

Irmao de `montar-artefato.py`, e de proposito com o MESMO desenho: os roteiros
do repositorio precisam parecer o mesmo documento, senao quem le acha que sao
sistemas diferentes. O que este acrescenta, e que o outro nao sabe fazer:

  1. DUAS LARGURAS NA MESMA PAGINA. Este percurso atravessa a mesa (1366px) e o
     celular do tecnico e o do cliente (412px). Print de computador numa coluna
     de 236px nao se le, e print de celular na largura inteira vira um poste —
     entao a largura do passo sai do APARELHO em que ele foi tirado, que o
     `ciclo-indice.json` registra, e nao de um campo escrito a mao.
  2. PREPARO. O artefato e um passo a passo para alguem REPETIR: sem dizer
     antes em que empresa, com quais logins e com que estoque, o leitor comeca
     e trava no meio.
  3. ONDE SE TROPECA. As armadilhas medidas no proprio percurso, no pe da
     pagina — o valor de um roteiro esta tanto no que travou quanto nos vistos.

Por padrao as imagens ficam FORA do HTML (`prints/<arquivo>.png`), para a
pagina publicada servir 56 arquivos em vez de carregar 8 MB de base64 de uma
vez. Com `--embutir` elas entram na pagina, que passa a abrir sozinha de um
arquivo so — util para mandar por e-mail.
"""
import base64
import io
import json
import os
import sys

DOWN = os.path.join(os.path.expanduser('~'), 'Downloads')

# De onde saem os PNGs. Por padrao `Downloads`, que e onde o percurso os deixa;
# `--de=<pasta>` aponta para outra — e e assim que a versao PUBLICADA usa os
# prints reduzidos a 256 cores (2,4 MB no lugar de 6,1, sem perder uma letra),
# sem reescrever por cima dos originais que ficaram em Downloads.
ORIGEM = [DOWN]

# O prefixo dos PNGs e do indice. `ciclo-` por padrao; `--prefixo=afiliado-`
# monta o roteiro do programa de indicacao com o mesmo desenho — que e o ponto
# deste montador: roteiros irmaos tem de parecer o mesmo documento.
PREFIXO = ['ciclo-']

ESTILO = u'''
  :root {
    color-scheme: light dark;
    --ground: #eef1f6;
    --surface: #ffffff;
    --surface-2: #f6f8fb;
    --linha: #d3dae6;
    --tinta: #141a24;
    --tinta-fraca: #5a6678;
    --azul: #0a63d6;
    --campo: #c75a12;
    --bom: #0f7a46;
    --sombra: 0 1px 2px rgba(20,26,36,.06), 0 10px 24px -14px rgba(20,26,36,.3);
    --display: "Franklin Gothic Medium", "Segoe UI Semibold", "Helvetica Neue", Arial, sans-serif;
    --corpo: Corbel, "Segoe UI", system-ui, -apple-system, sans-serif;
    --dado: Consolas, ui-monospace, "SF Mono", Menlo, monospace;
  }
  @media (prefers-color-scheme: dark) {
    :root:not([data-theme="light"]) {
      --ground: #0d1117; --surface: #161c26; --surface-2: #1c232f; --linha: #2b3545;
      --tinta: #e8edf5; --tinta-fraca: #94a1b5; --azul: #5aa2ff; --campo: #f08a3c; --bom: #3fc07e;
      --sombra: 0 1px 2px rgba(0,0,0,.5), 0 10px 24px -14px rgba(0,0,0,.8);
    }
  }
  :root[data-theme="dark"] {
    --ground: #0d1117; --surface: #161c26; --surface-2: #1c232f; --linha: #2b3545;
    --tinta: #e8edf5; --tinta-fraca: #94a1b5; --azul: #5aa2ff; --campo: #f08a3c; --bom: #3fc07e;
    --sombra: 0 1px 2px rgba(0,0,0,.5), 0 10px 24px -14px rgba(0,0,0,.8);
  }

  * { box-sizing: border-box; }
  body {
    margin: 0; background: var(--ground); color: var(--tinta);
    font-family: var(--corpo); font-size: 17px; line-height: 1.6;
    -webkit-font-smoothing: antialiased;
  }
  .folha { max-width: 1120px; margin: 0 auto; padding: 48px 24px 96px; }
  code, .dado { font-family: var(--dado); font-size: .88em; }

  header.capa { display: grid; gap: 18px; padding-bottom: 32px; border-bottom: 2px solid var(--tinta); }
  .etiqueta {
    font-family: var(--dado); font-size: 12px; letter-spacing: .14em; text-transform: uppercase;
    color: var(--campo); display: flex; gap: 10px; flex-wrap: wrap; align-items: center;
  }
  .etiqueta span.ponto { width: 6px; height: 6px; border-radius: 50%; background: var(--campo); }
  h1 {
    font-family: var(--display); font-weight: 600; letter-spacing: -.02em;
    font-size: clamp(34px, 6vw, 58px); line-height: 1.03; margin: 0; text-wrap: balance;
  }
  .linha-fina { font-size: 19px; color: var(--tinta-fraca); max-width: 62ch; margin: 0; }
  .linha-fina strong { color: var(--tinta); font-weight: 600; }

  .provas { display: grid; gap: 14px; grid-template-columns: repeat(auto-fit, minmax(230px, 1fr)); margin: 32px 0 8px; }
  .prova {
    background: var(--surface); border: 1px solid var(--linha); border-radius: 4px;
    padding: 16px 18px; box-shadow: var(--sombra);
  }
  .prova b { display: block; font-family: var(--display); font-size: 15px; letter-spacing: .01em; margin-bottom: 4px; }
  .prova span { font-size: 15px; color: var(--tinta-fraca); }

  /* PREPARO: o que precisa estar de pe ANTES do passo 1. Fica logo abaixo da
     capa porque quem vai repetir o percurso le daqui, e nao do meio. */
  .preparo {
    margin-top: 40px; background: var(--surface); border: 1px solid var(--linha);
    border-left: 3px solid var(--campo); border-radius: 4px; padding: 24px 26px;
    box-shadow: var(--sombra);
  }
  .preparo h2 {
    font-family: var(--display); font-size: 13px; letter-spacing: .18em; text-transform: uppercase;
    color: var(--campo); margin: 0 0 6px;
  }
  .preparo .sub { margin: 0 0 18px; color: var(--tinta-fraca); font-size: 16px; max-width: 70ch; }
  .preparo dl { margin: 0; display: grid; grid-template-columns: minmax(150px, 220px) 1fr; gap: 10px 22px; }
  .preparo dt { font-family: var(--display); font-size: 15px; }
  .preparo dd { margin: 0; color: var(--tinta-fraca); font-size: 16px; }
  .preparo dd code { color: var(--tinta); background: var(--surface-2); padding: 1px 5px; border-radius: 3px; }
  @media (max-width: 680px) { .preparo dl { grid-template-columns: 1fr; gap: 2px 0; }
    .preparo dd { margin-bottom: 12px; } }

  .ato { margin: 64px 0 8px; padding-top: 18px; border-top: 1px solid var(--linha); }
  .ato h2 {
    font-family: var(--display); font-weight: 600; font-size: 13px; letter-spacing: .2em;
    text-transform: uppercase; color: var(--campo); margin: 0 0 2px;
    display: flex; align-items: baseline; gap: 10px;
  }
  /* A numeracao do ato existe porque isto E uma sequencia: a ordem entre as
     etapas e a propria materia do documento — montar depois de concluir deixa
     a placa sem ativacao. Numero aqui nao e enfeite, e a informacao. */
  .ato h2 .n { font-variant-numeric: tabular-nums; color: var(--tinta-fraca); }
  .ato-sub { margin: 0; font-size: 22px; color: var(--tinta); font-family: var(--display); letter-spacing: -.01em; }

  .passo {
    display: grid; grid-template-columns: 54px 1fr; gap: 10px 22px; align-items: start;
    padding: 26px 0; border-bottom: 1px solid var(--linha);
  }
  .passo-rail { display: flex; justify-content: flex-end; }
  .passo-num {
    font-family: var(--dado); font-size: 15px; font-variant-numeric: tabular-nums;
    color: var(--surface); background: var(--tinta); border-radius: 3px;
    padding: 3px 7px; letter-spacing: .04em;
  }
  .passo-corpo h3 {
    font-family: var(--display); font-weight: 600; font-size: 23px; letter-spacing: -.01em;
    margin: -2px 0 8px; text-wrap: balance;
  }
  .passo-corpo p { margin: 0; max-width: 58ch; color: var(--tinta); }
  .passo-corpo p + p { margin-top: 10px; }
  .passo-corpo strong { color: var(--azul); }
  .passo-corpo em { color: var(--campo); font-style: normal; font-weight: 600; }

  /* O aparelho do passo. Diz em que tela aquilo acontece — e neste percurso
     isso muda de dono: a mesa e da empresa, o celular e do tecnico (e, no ato
     do contrato, do proprio cliente). */
  .aparelho {
    font-family: var(--dado); font-size: 11px; letter-spacing: .1em; text-transform: uppercase;
    color: var(--tinta-fraca); border: 1px solid var(--linha); border-radius: 999px;
    padding: 2px 9px; white-space: nowrap; align-self: center;
  }
  .passo-topo { display: flex; gap: 12px; align-items: baseline; justify-content: space-between; }

  figure.tela { margin: 14px 0 0; grid-column: 2; }
  figure.tela img {
    display: block; width: 100%; height: auto; border-radius: 14px;
    border: 1px solid var(--linha); background: var(--surface); box-shadow: var(--sombra);
  }
  /* Print de celular na largura da coluna viraria um poste de 412px esticado a
     1000: a largura dele e a largura real do aparelho, e o resto e respiro. */
  .passo.celular figure.tela { max-width: 340px; }

  .fecho { margin-top: 64px; display: grid; gap: 28px; grid-template-columns: repeat(auto-fit, minmax(320px, 1fr)); }
  .bloco { background: var(--surface); border: 1px solid var(--linha); border-radius: 4px; padding: 22px 24px; box-shadow: var(--sombra); }
  .bloco h2 { font-family: var(--display); font-size: 13px; letter-spacing: .18em; text-transform: uppercase; color: var(--campo); margin: 0 0 14px; }
  .bloco.largo { grid-column: 1 / -1; }
  table { width: 100%; border-collapse: collapse; font-size: 15.5px; }
  th, td { text-align: left; padding: 7px 0; border-bottom: 1px solid var(--linha); vertical-align: top; }
  /* O rotulo precisa de largura E de respiro: sem os dois, "Ativacao da placa"
     quebra em duas linhas e a segunda encosta no valor — "Ativacao da" colado
     em "09/10/2026" parece uma frase, e nao duas colunas. */
  th { font-weight: 400; color: var(--tinta-fraca); width: 36%; padding-right: 16px; }
  td { font-family: var(--dado); font-variant-numeric: tabular-nums; }
  td.ok { color: var(--bom); }
  .bloco ul { margin: 0; padding-left: 18px; }
  .bloco li { margin-bottom: 10px; color: var(--tinta-fraca); }
  .bloco li b { color: var(--tinta); font-weight: 600; }

  footer { margin-top: 48px; padding-top: 18px; border-top: 1px solid var(--linha); color: var(--tinta-fraca); font-size: 14.5px; }
  footer p { max-width: 78ch; }

  :focus-visible { outline: 2px solid var(--azul); outline-offset: 3px; }

  @media (max-width: 760px) {
    .folha { padding: 32px 16px 72px; }
    .passo { grid-template-columns: 40px 1fr; }
    .passo-rail { justify-content: flex-start; }
    figure.tela { grid-column: 1 / -1; }
    .passo.celular figure.tela { max-width: 100%; }
  }
  @media (prefers-reduced-motion: no-preference) {
    figure.tela img { transition: transform .2s ease; }
    figure.tela img:hover { transform: translateY(-2px); }
  }
'''

APARELHO = {
    'mesa': u'mesa &middot; 1366px',
    'celular': u'celular &middot; 412px',
}


def fonte_da_imagem(arquivo, embutir):
    nome = u'%s%s.png' % (PREFIXO[0], arquivo)
    if not embutir:
        return u'prints/' + nome
    with open(os.path.join(ORIGEM[0], nome), 'rb') as f:
        return u'data:image/png;base64,' + base64.b64encode(f.read()).decode()


def montar(roteiro, indice, embutir):
    # O aparelho de cada print sai do INDICE que o percurso escreveu, e nao de
    # um campo repetido no texto: foi o programa que mudou a largura da janela,
    # e so ele sabe em qual delas cada arquivo foi fotografado.
    onde_de = {p['arquivo']: p['onde'] for p in indice['prints']}

    partes = []
    ato_atual = None
    numero_do_ato = 0
    for i, passo in enumerate(roteiro['passos'], start=1):
        if passo['ato'] != ato_atual:
            ato_atual = passo['ato']
            numero_do_ato += 1
            partes.append(
                u'<section class="ato"><h2><span class="n">%d</span>%s</h2>'
                u'<p class="ato-sub">%s</p></section>'
                % (numero_do_ato, ato_atual, roteiro['atos'][ato_atual]))
        onde = onde_de.get(passo['arquivo'], 'mesa')
        corpo = u''.join(u'<p>%s</p>' % t for t in passo['texto'].split(u'\n\n'))
        partes.append(u'''
<article class="passo %(onde)s">
  <div class="passo-rail"><span class="passo-num">%(n)02d</span></div>
  <div class="passo-corpo">
    <div class="passo-topo">
      <h3>%(titulo)s</h3>
      <span class="aparelho">%(aparelho)s</span>
    </div>
    %(corpo)s
  </div>
  <figure class="tela">
    <img src="%(src)s" alt="%(alt)s" loading="lazy" width="%(w)d">
  </figure>
</article>''' % {
            'onde': onde,
            'n': i,
            'titulo': passo['titulo'],
            'aparelho': APARELHO[onde],
            'corpo': corpo,
            'src': fonte_da_imagem(passo['arquivo'], embutir),
            'alt': passo['titulo'].replace('"', ''),
            'w': 412 if onde == 'celular' else 1366,
        })

    preparo = u'\n'.join(
        u'<dt>%s</dt><dd>%s</dd>' % (p[0], p[1]) for p in roteiro['preparo'])
    gravado = u'\n'.join(
        u'<tr><th>%s</th><td%s>%s</td></tr>' % (l[0], ' class="ok"' if len(l) > 2 else '', l[1])
        for l in roteiro['gravado'])
    fora = u'\n'.join(u'<li><b>%s</b> %s</li>' % (f[0], f[1]) for f in roteiro['fora'])
    tropeco = u'\n'.join(u'<li><b>%s</b> %s</li>' % (t[0], t[1]) for t in roteiro['tropecos'])
    provas = u'\n'.join(
        u'<div class="prova"><b>%s</b><span>%s</span></div>' % (p['titulo'], p['texto'])
        for p in roteiro['provas'])

    return u'''<title>%(titulo)s</title>
<style>%(estilo)s</style>

<div class="folha">
  <header class="capa">
    <div class="etiqueta"><span class="ponto"></span>%(etiqueta)s</div>
    <h1>%(titulo)s</h1>
    <p class="linha-fina">%(linha)s</p>
    <div class="provas">%(provas)s</div>
  </header>

  <section class="preparo">
    <h2>Antes do passo 1</h2>
    <p class="sub">%(preparo_sub)s</p>
    <dl>%(preparo)s</dl>
  </section>

  %(passos)s

  <div class="fecho">
    <div class="bloco">
      <h2>%(titulo_gravado)s</h2>
      <table>%(gravado)s</table>
    </div>
    <div class="bloco">
      <h2>O que este roteiro nao fez</h2>
      <ul>%(fora)s</ul>
    </div>
    <div class="bloco largo">
      <h2>Onde se tropeca</h2>
      <ul>%(tropecos)s</ul>
    </div>
  </div>

  <footer>%(rodape)s</footer>
</div>
''' % {
        'titulo': roteiro['titulo'],
        'estilo': ESTILO,
        'etiqueta': roteiro['etiqueta'],
        'linha': roteiro['linha'],
        'provas': provas,
        'preparo_sub': roteiro['preparo_sub'],
        'preparo': preparo,
        'passos': u'\n'.join(partes),
        'titulo_gravado': roteiro.get('titulo_gravado', 'O que esta rodada escreveu'),
        'gravado': gravado,
        'fora': fora,
        'tropecos': tropeco,
        'rodape': roteiro['rodape'],
    }


def main():
    if len(sys.argv) < 3:
        print(__doc__)
        raise SystemExit(2)
    embutir = '--embutir' in sys.argv
    for a in sys.argv[3:]:
        if a.startswith('--de='):
            ORIGEM[0] = a[len('--de='):]
        if a.startswith('--prefixo='):
            PREFIXO[0] = a[len('--prefixo='):]
    if not os.path.isdir(ORIGEM[0]):
        raise SystemExit('pasta de prints nao existe: ' + ORIGEM[0])
    with io.open(sys.argv[1], encoding='utf-8') as f:
        roteiro = json.load(f)
    # O indice e irmao dos prints: mesmo prefixo, e ele que diz em que
    # aparelho cada passo foi fotografado.
    caminho_indice = os.path.join(ORIGEM[0], '%sindice.json' % PREFIXO[0])
    if not os.path.exists(caminho_indice):
        caminho_indice = os.path.join(DOWN, '%sindice.json' % PREFIXO[0])
    with io.open(caminho_indice, encoding='utf-8') as f:
        indice = json.load(f)

    # Um passo sem print, ou um print sem passo, e erro de quem escreveu o
    # texto — e silencioso: a pagina sai com 55 passos e ninguem percebe que o
    # 23 sumiu. Entao ela nao sai.
    nos_textos = [p['arquivo'] for p in roteiro['passos']]
    nos_prints = [p['arquivo'] for p in indice['prints']]
    faltando = [a for a in nos_prints if a not in nos_textos]
    sobrando = [a for a in nos_textos if a not in nos_prints]
    if faltando or sobrando:
        raise SystemExit(
            'texto e percurso discordam.\n  print sem texto: %s\n  texto sem print: %s'
            % (faltando or '(nenhum)', sobrando or '(nenhum)'))

    pagina = montar(roteiro, indice, embutir)
    with io.open(sys.argv[2], 'w', encoding='utf-8', newline='') as f:
        f.write(pagina)
    print('escrito: %s (%d KB, %d passos, imagens %s de %s)'
          % (sys.argv[2], os.path.getsize(sys.argv[2]) // 1024, len(roteiro['passos']),
             'embutidas' if embutir else 'em prints/', ORIGEM[0]))


if __name__ == '__main__':
    main()
