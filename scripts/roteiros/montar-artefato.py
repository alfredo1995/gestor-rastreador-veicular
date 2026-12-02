# -*- coding: utf-8 -*-
"""
Monta a pagina de um roteiro — os passos, com o print de cada um embutido.

    python montar-artefato.py <roteiro.json> <saida.html>

O roteiro e um JSON com o texto; os PNGs vem de `Downloads/<prefixo>NN-*.png`,
que e onde `percorrer.mjs` os deixa. O desenho da pagina mora AQUI, e nao em
cada roteiro: os dois lados do mesmo dia — o do tecnico, no celular, e o do
escritorio, no computador — precisam parecer o mesmo documento, senao o leitor
acha que sao dois sistemas.

Formato do JSON:

    {
      "titulo":   "O dia do tecnico no celular",
      "etiqueta": "Percorrido em producao · 07/10/2026 · empresa 66",
      "linha":    "<p> de abertura, com <strong> e tudo>",
      "provas":   [{"titulo": "...", "texto": "..."}],
      "atos":     {"Chegar": "O tecnico abre o dia"},
      "passos":   [{"arquivo": "01-login", "ato": "Chegar",
                    "titulo": "A entrada", "texto": "..."}],
      "gravado":  [["Situacao da ordem", "concluida", "ok"]],
      "fora":     [["Assinatura do cliente", "esta empresa nao exige..."]],
      "rodape":   "..."
    }
"""
import base64
import io
import json
import os
import sys

DOWN = os.path.join(os.path.expanduser('~'), 'Downloads')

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

  .ato { margin: 64px 0 8px; padding-top: 18px; border-top: 1px solid var(--linha); }
  .ato h2 {
    font-family: var(--display); font-weight: 600; font-size: 13px; letter-spacing: .2em;
    text-transform: uppercase; color: var(--campo); margin: 0 0 2px;
  }
  .ato-sub { margin: 0; font-size: 22px; color: var(--tinta); font-family: var(--display); letter-spacing: -.01em; }

  .passo {
    display: grid; grid-template-columns: 54px 1fr var(--larg-tela, 236px); gap: 22px; align-items: start;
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
  .passo-corpo strong { color: var(--azul); }
  .passo-corpo em { color: var(--campo); font-style: normal; font-weight: 600; }

  /* TELA LARGA: print de computador nao cabe numa coluna de 236px — a 1366
     de largura reduzida a um quinto, nenhum texto da tela se le. Nesse modo o
     print desce para BAIXO do texto e ocupa a largura inteira da coluna de
     conteudo, que e o unico jeito de a tela fotografada continuar legivel. */
  .passo.largo { grid-template-columns: 54px 1fr; }
  .passo.largo figure.tela { grid-column: 2; margin-top: 14px; }

  figure.tela { margin: 0; }
  figure.tela img {
    display: block; width: 100%; height: auto; border-radius: 14px;
    border: 1px solid var(--linha); background: var(--surface); box-shadow: var(--sombra);
  }

  .fecho { margin-top: 64px; display: grid; gap: 28px; grid-template-columns: repeat(auto-fit, minmax(320px, 1fr)); }
  .bloco { background: var(--surface); border: 1px solid var(--linha); border-radius: 4px; padding: 22px 24px; box-shadow: var(--sombra); }
  .bloco h2 { font-family: var(--display); font-size: 13px; letter-spacing: .18em; text-transform: uppercase; color: var(--campo); margin: 0 0 14px; }
  table { width: 100%; border-collapse: collapse; font-size: 15.5px; }
  th, td { text-align: left; padding: 7px 0; border-bottom: 1px solid var(--linha); }
  th { font-weight: 400; color: var(--tinta-fraca); }
  td { font-family: var(--dado); font-variant-numeric: tabular-nums; }
  td.ok { color: var(--bom); }
  .bloco ul { margin: 0; padding-left: 18px; }
  .bloco li { margin-bottom: 10px; color: var(--tinta-fraca); }
  .bloco li b { color: var(--tinta); font-weight: 600; }

  footer { margin-top: 48px; padding-top: 18px; border-top: 1px solid var(--linha); color: var(--tinta-fraca); font-size: 14.5px; }

  @media (max-width: 760px) {
    .passo { grid-template-columns: 40px 1fr; }
    .passo-rail { justify-content: flex-start; }
    figure.tela { grid-column: 1 / -1; max-width: min(100%, 420px); }
  }
  @media (prefers-reduced-motion: no-preference) {
    figure.tela img { transition: transform .2s ease; }
    figure.tela img:hover { transform: translateY(-2px); }
  }
'''


def b64(prefixo, arquivo):
    caminho = os.path.join(DOWN, u'%s%s.png' % (prefixo, arquivo))
    with open(caminho, 'rb') as f:
        return base64.b64encode(f.read()).decode()


def montar(roteiro):
    partes = []
    ato_atual = None
    for i, passo in enumerate(roteiro['passos'], start=1):
        if passo['ato'] != ato_atual:
            ato_atual = passo['ato']
            partes.append(
                u'<section class="ato"><h2>%s</h2><p class="ato-sub">%s</p></section>'
                % (ato_atual, roteiro['atos'][ato_atual]))
        largo = u' largo' if roteiro.get('modo') == 'largo' else u''
        partes.append((u'''
<article class="passo%s">''' % largo) + u'''
  <div class="passo-rail"><span class="passo-num">%02d</span></div>
  <div class="passo-corpo">
    <h3>%s</h3>
    <p>%s</p>
  </div>
  <figure class="tela">
    <img src="data:image/png;base64,%s" alt="%s" loading="lazy">
  </figure>
</article>''' % (i, passo['titulo'], passo['texto'],
                 b64(roteiro['prefixo'], passo['arquivo']),
                 passo['titulo'].replace('"', '')))

    gravado = u'\n'.join(
        u'<tr><th>%s</th><td%s>%s</td></tr>' % (linha[0], ' class="ok"' if len(linha) > 2 else '', linha[1])
        for linha in roteiro['gravado'])
    fora = u'\n'.join(u'<li><b>%s</b> %s</li>' % (f[0], f[1]) for f in roteiro['fora'])
    provas = u'\n'.join(
        u'<div class="prova"><b>%s</b><span>%s</span></div>' % (p['titulo'], p['texto'])
        for p in roteiro['provas'])

    return u'''<title>%(titulo)s</title>
<style>%(estilo)s
  .folha { --larg-tela: %(larg)spx; }
</style>

<div class="folha">
  <header class="capa">
    <div class="etiqueta"><span class="ponto"></span>%(etiqueta)s</div>
    <h1>%(titulo)s</h1>
    <p class="linha-fina">%(linha)s</p>
    <div class="provas">%(provas)s</div>
  </header>

  %(passos)s

  <div class="fecho">
    <div class="bloco">
      <h2>%(titulo_gravado)s</h2>
      <table>%(gravado)s</table>
    </div>
    <div class="bloco">
      <h2>O que este roteiro nao exercitou</h2>
      <ul>%(fora)s</ul>
    </div>
  </div>

  <footer>%(rodape)s</footer>
</div>
''' % {
        'titulo': roteiro['titulo'],
        'estilo': ESTILO,
        'larg': roteiro.get('largura_da_tela', 236),
        'etiqueta': roteiro['etiqueta'],
        'linha': roteiro['linha'],
        'provas': provas,
        'passos': u'\n'.join(partes),
        'titulo_gravado': roteiro.get('titulo_gravado', 'O que ficou gravado'),
        'gravado': gravado,
        'fora': fora,
        'rodape': roteiro['rodape'],
    }


def main():
    if len(sys.argv) < 3:
        print(__doc__)
        raise SystemExit(2)
    with io.open(sys.argv[1], encoding='utf-8') as f:
        roteiro = json.load(f)
    pagina = montar(roteiro)
    with io.open(sys.argv[2], 'w', encoding='utf-8', newline='') as f:
        f.write(pagina)
    print('escrito: %s (%d KB, %d passos)'
          % (sys.argv[2], os.path.getsize(sys.argv[2]) // 1024, len(roteiro['passos'])))


if __name__ == '__main__':
    main()
