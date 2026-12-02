# -*- coding: utf-8 -*-
"""
Monta a pagina do roteiro de TESTE — o passo a passo que uma pessoa executa.

    python montar-funcionalidades.py [saida.html]

Irmao de `montar-artefato.py`, com a mesma familia visual (os roteiros desta
pasta precisam parecer o mesmo documento), e tres diferencas que vem de o
documento ser para EXECUTAR e nao para ler:

1. Cada passo tem tres campos, nao um: o que fazer, o que TEM QUE acontecer, e
   o cuidado. Roteiro de teste sem resultado esperado nao e teste — e passeio.
2. Cada passo tem uma marca de conferido, guardada no proprio navegador de
   quem executa. Quarenta e cinco passos nao se percorrem de uma sentada, e
   sem isso a pessoa perde o lugar.
3. A largura de cada print sai do INDICE que o percurso escreveu, nao do
   roteiro: cinco telas sao de celular (412 px) e as outras de computador
   (1366), e print de computador espremido numa coluna estreita nao se le.

As imagens entram como WebP. Em PNG as 45 telas dao 5 MB, que viram quase 7 MB
em base64 — perto demais do teto de 16 MB da pagina publicada, e lento de
abrir. Em WebP de qualidade 72 a mesma volta da pouco mais de 1 MB, e nenhuma
letra da tela se perde (conferido abrindo lado a lado).

Ele RECUSA montar se texto e percurso discordarem — passo sem print, ou print
sem passo. O modo de falhar sem isso e o pior possivel: uma pagina a menos,
bem formatada, que ninguem nota.
"""
import base64
import io
import json
import os
import sys

from PIL import Image

DOWN = os.path.join(os.path.expanduser('~'), 'Downloads')
AQUI = os.path.dirname(os.path.abspath(__file__))
ROTEIRO = os.path.join(AQUI, 'roteiro-funcionalidades.json')
INDICE = os.path.join(DOWN, 'teste-indice.json')
LARGURA_MAXIMA = 1100   # o print de 1366 nao precisa de mais que isto na pagina
QUALIDADE = 72

ESTILO = u'''
  :root {
    --ground: #eef1f6;
    --surface: #ffffff;
    --surface-2: #f6f8fb;
    --linha: #d3dae6;
    --linha-forte: #b9c3d4;
    --tinta: #141a24;
    --tinta-fraca: #5a6678;
    --azul: #0a63d6;
    --campo: #c75a12;
    --bom: #0f7a46;
    --bom-fundo: #eaf6ef;
    --atencao: #8a5a08;
    --atencao-fundo: #fdf4e3;
    --nao: #9f2318;
    --nao-fundo: #fcedeb;
    --sombra: 0 1px 2px rgba(20,26,36,.06), 0 10px 24px -14px rgba(20,26,36,.3);
    --display: "Franklin Gothic Medium", "Segoe UI Semibold", "Helvetica Neue", Arial, sans-serif;
    --corpo: Corbel, "Segoe UI", system-ui, -apple-system, sans-serif;
    --dado: Consolas, ui-monospace, "SF Mono", Menlo, monospace;
  }
  @media (prefers-color-scheme: dark) {
    :root:not([data-theme="light"]) {
      --ground: #0d1117; --surface: #161c26; --surface-2: #1c232f;
      --linha: #2b3545; --linha-forte: #3b485c;
      --tinta: #e8edf5; --tinta-fraca: #94a1b5;
      --azul: #5aa2ff; --campo: #f08a3c;
      --bom: #3fc07e; --bom-fundo: #11291e;
      --atencao: #e0a93f; --atencao-fundo: #2a2213;
      --nao: #ef7a6d; --nao-fundo: #2c1715;
      --sombra: 0 1px 2px rgba(0,0,0,.5), 0 10px 24px -14px rgba(0,0,0,.8);
    }
  }
  :root[data-theme="dark"] {
    --ground: #0d1117; --surface: #161c26; --surface-2: #1c232f;
    --linha: #2b3545; --linha-forte: #3b485c;
    --tinta: #e8edf5; --tinta-fraca: #94a1b5;
    --azul: #5aa2ff; --campo: #f08a3c;
    --bom: #3fc07e; --bom-fundo: #11291e;
    --atencao: #e0a93f; --atencao-fundo: #2a2213;
    --nao: #ef7a6d; --nao-fundo: #2c1715;
    --sombra: 0 1px 2px rgba(0,0,0,.5), 0 10px 24px -14px rgba(0,0,0,.8);
  }

  * { box-sizing: border-box; }
  body {
    margin: 0; background: var(--ground); color: var(--tinta);
    font-family: var(--corpo); font-size: 17px; line-height: 1.6;
    -webkit-font-smoothing: antialiased;
  }
  .folha { max-width: 1120px; margin: 0 auto; padding: 44px 24px 96px; }
  code, .dado { font-family: var(--dado); font-size: .86em; }
  a { color: var(--azul); }
  :focus-visible { outline: 2px solid var(--azul); outline-offset: 2px; }

  /* ── Capa ───────────────────────────────────────────────────────────── */
  header.capa { display: grid; gap: 18px; padding-bottom: 28px; border-bottom: 2px solid var(--tinta); }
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

  /* ── Barra de progresso, que acompanha a rolagem ────────────────────── */
  .barra {
    position: sticky; top: 0; z-index: 20; margin: 0 -24px 0; padding: 10px 24px;
    background: color-mix(in srgb, var(--ground) 88%, transparent);
    backdrop-filter: blur(8px); border-bottom: 1px solid var(--linha);
    display: flex; align-items: center; gap: 14px; flex-wrap: wrap;
  }
  .barra .conta {
    font-family: var(--dado); font-size: 13px; font-variant-numeric: tabular-nums;
    color: var(--tinta-fraca); white-space: nowrap;
  }
  .barra .conta b { color: var(--tinta); font-size: 15px; }
  .barra .trilho { flex: 1 1 160px; height: 6px; border-radius: 3px; background: var(--linha); overflow: hidden; }
  .barra .cheio { height: 100%; width: 0; background: var(--bom); transition: width .25s ease; }
  .barra button {
    font-family: var(--corpo); font-size: 13px; color: var(--tinta-fraca);
    background: var(--surface); border: 1px solid var(--linha); border-radius: 4px;
    padding: 5px 11px; cursor: pointer;
  }
  .barra button:hover { color: var(--tinta); border-color: var(--linha-forte); }

  /* ── Blocos de preparo e de aviso ───────────────────────────────────── */
  .antes { display: grid; gap: 20px; grid-template-columns: 1.25fr 1fr; margin: 30px 0 8px; }
  .caixa { background: var(--surface); border: 1px solid var(--linha); border-radius: 4px; padding: 20px 22px; box-shadow: var(--sombra); }
  .caixa.nao { background: var(--nao-fundo); border-color: color-mix(in srgb, var(--nao) 32%, transparent); }
  .caixa h2 {
    font-family: var(--display); font-size: 13px; letter-spacing: .18em; text-transform: uppercase;
    color: var(--campo); margin: 0 0 14px;
  }
  .caixa.nao h2 { color: var(--nao); }
  .caixa p.intro { margin: -6px 0 14px; font-size: 15.5px; color: var(--tinta-fraca); }
  .caixa dl { margin: 0; display: grid; gap: 12px; }
  .caixa dt { font-family: var(--display); font-weight: 600; font-size: 15.5px; }
  .caixa.nao dt { color: var(--nao); }
  .caixa dd { margin: 2px 0 0; font-size: 15.5px; color: var(--tinta-fraca); }
  .caixa dd b { color: var(--tinta); font-weight: 600; }

  /* ── Ato ────────────────────────────────────────────────────────────── */
  .ato { margin: 58px 0 4px; padding-top: 18px; border-top: 1px solid var(--linha); }
  .ato h2 {
    font-family: var(--display); font-weight: 600; font-size: 13px; letter-spacing: .2em;
    text-transform: uppercase; color: var(--campo); margin: 0 0 2px;
    display: flex; align-items: baseline; gap: 10px;
  }
  .ato h2 span.faixa { font-family: var(--dado); letter-spacing: .04em; color: var(--tinta-fraca); text-transform: none; }
  .ato-sub { margin: 0; font-size: 22px; color: var(--tinta); font-family: var(--display); letter-spacing: -.01em; }

  /* ── Passo ──────────────────────────────────────────────────────────── */
  .passo {
    display: grid; grid-template-columns: 56px 1fr; gap: 20px; align-items: start;
    padding: 26px 0; border-bottom: 1px solid var(--linha);
    /* a barra de progresso e grudada no topo: sem esta folga, pular para um
       passo pelo endereco (#p23) esconde o titulo dele debaixo da barra. */
    scroll-margin-top: 76px;
  }
  /* O print de celular fica ao LADO do texto, na largura em que foi tirado
     (412 px). Encolhido para a coluna de 236 que os outros roteiros usam, a
     tela fotografada deixa de ser legivel — e o print existe para ser lido. */
  .passo.estreito { grid-template-columns: 56px 1fr 412px; }
  .rail { display: grid; gap: 8px; justify-items: center; }
  .rail .num {
    font-family: var(--dado); font-size: 15px; font-variant-numeric: tabular-nums;
    color: var(--surface); background: var(--tinta); border-radius: 3px;
    padding: 3px 7px; letter-spacing: .04em;
  }
  .rail input[type="checkbox"] { width: 20px; height: 20px; accent-color: var(--bom); cursor: pointer; }
  .passo.feito .rail .num { background: var(--bom); }
  .passo.feito .corpo h3 { color: var(--tinta-fraca); }

  .corpo h3 {
    font-family: var(--display); font-weight: 600; font-size: 23px; letter-spacing: -.01em;
    margin: -2px 0 6px; text-wrap: balance;
  }
  .onde {
    font-family: var(--dado); font-size: 12.5px; color: var(--tinta-fraca);
    background: var(--surface-2); border: 1px solid var(--linha); border-radius: 3px;
    padding: 2px 8px; display: inline-block; margin-bottom: 12px;
  }
  .campo { display: grid; gap: 4px; margin-bottom: 12px; max-width: 64ch; }
  .campo .rotulo {
    font-family: var(--dado); font-size: 11px; letter-spacing: .13em; text-transform: uppercase;
    color: var(--tinta-fraca);
  }
  .campo p { margin: 0; }
  .campo.resultado { border-left: 3px solid var(--bom); padding-left: 12px; }
  .campo.resultado .rotulo { color: var(--bom); }
  .campo.cuidado {
    border-left: 3px solid var(--atencao); padding-left: 12px;
    background: var(--atencao-fundo); padding: 10px 12px; border-radius: 0 4px 4px 0;
  }
  .campo.cuidado .rotulo { color: var(--atencao); }
  .corpo em { color: var(--campo); font-style: normal; font-weight: 600; }
  .corpo strong, .corpo b { font-weight: 600; }

  /* O print e o TERCEIRO filho da grade. Sem dizer a coluna, o print de
     computador cai na linha de baixo e na coluna 1 — a do numero, de 56 px —
     e sai do tamanho de uma unha, com a legenda quebrada em quatro linhas.
     A pagina compila, nenhum aviso aparece, e so abrindo se ve. */
  figure.tela { margin: 14px 0 0; grid-column: 2; }
  .passo.estreito figure.tela { grid-column: 3; grid-row: 1; margin-top: 0; }
  figure.tela img {
    display: block; width: 100%; height: auto; border-radius: 12px;
    border: 1px solid var(--linha); background: var(--surface); box-shadow: var(--sombra);
  }
  figure.tela figcaption {
    font-family: var(--dado); font-size: 11.5px; color: var(--tinta-fraca);
    margin-top: 6px; text-align: right;
  }

  /* ── Fecho ──────────────────────────────────────────────────────────── */
  .fecho { margin-top: 56px; }
  .fecho .caixa ul { margin: 0; padding-left: 18px; display: grid; gap: 10px; }
  .fecho .caixa li { color: var(--tinta-fraca); }
  .fecho .caixa li b { color: var(--tinta); font-weight: 600; }
  footer { margin-top: 36px; padding-top: 18px; border-top: 1px solid var(--linha); color: var(--tinta-fraca); font-size: 14.5px; }

  @media (max-width: 860px) {
    .antes { grid-template-columns: 1fr; }
    .passo, .passo.estreito { grid-template-columns: 40px 1fr; }
    .passo.estreito figure.tela { grid-column: 1 / -1; max-width: min(100%, 420px); margin-top: 14px; }
  }
'''

SCRIPT = u'''
  (function () {
    // A marca de conferido fica no navegador de quem executa: 45 passos nao se
    // percorrem de uma sentada, e sem isso a pessoa recomeca sem saber onde parou.
    var CHAVE = 'rastor-teste-guiado-v1'
    var feitos
    try { feitos = JSON.parse(localStorage.getItem(CHAVE) || '[]') } catch (e) { feitos = [] }
    var caixas = Array.prototype.slice.call(document.querySelectorAll('.passo input[type="checkbox"]'))
    var cheio = document.querySelector('.barra .cheio')
    var conta = document.querySelector('.barra .conta b')

    function pintar() {
      var n = 0
      caixas.forEach(function (c) {
        var passo = c.closest('.passo')
        if (c.checked) { n++; passo.classList.add('feito') } else { passo.classList.remove('feito') }
      })
      conta.textContent = n
      cheio.style.width = (caixas.length ? (n / caixas.length) * 100 : 0) + '%'
    }

    function guardar() {
      var marcados = caixas.filter(function (c) { return c.checked }).map(function (c) { return c.dataset.passo })
      try { localStorage.setItem(CHAVE, JSON.stringify(marcados)) } catch (e) { /* aba privativa */ }
    }

    caixas.forEach(function (c) {
      if (feitos.indexOf(c.dataset.passo) !== -1) c.checked = true
      c.addEventListener('change', function () { pintar(); guardar() })
    })

    document.querySelector('.barra button').addEventListener('click', function () {
      caixas.forEach(function (c) { c.checked = false })
      pintar(); guardar()
    })

    pintar()
  })()
'''


def imagem(arquivo, largura_do_print):
    """PNG do percurso -> WebP embutido. Reduz so o print de computador."""
    caminho = os.path.join(DOWN, arquivo + '.png')
    img = Image.open(caminho).convert('RGB')
    if img.width > LARGURA_MAXIMA and largura_do_print > 600:
        altura = int(img.height * LARGURA_MAXIMA / img.width)
        img = img.resize((LARGURA_MAXIMA, altura), Image.LANCZOS)
    buf = io.BytesIO()
    img.save(buf, 'WEBP', quality=QUALIDADE, method=6)
    return base64.b64encode(buf.getvalue()).decode(), img.width, img.height


def conferir(roteiro, indice):
    """Texto e percurso tem que falar das MESMAS telas."""
    do_texto = [p['arquivo'] for p in roteiro['passos']]
    do_percurso = [p['arquivo'] for p in indice]
    faltando = [a for a in do_texto if a not in do_percurso]
    sobrando = [a for a in do_percurso if a not in do_texto]
    repetido = [a for a in set(do_texto) if do_texto.count(a) > 1]
    erros = []
    if faltando:
        erros.append(u'passo sem print: %s' % ', '.join(faltando))
    if sobrando:
        erros.append(u'print sem passo: %s' % ', '.join(sobrando))
    if repetido:
        erros.append(u'print usado duas vezes: %s' % ', '.join(repetido))
    if erros:
        raise SystemExit(u'RECUSADO — ' + u' | '.join(erros))


def montar(roteiro, indice):
    larguras = dict((p['arquivo'], p['largura']) for p in indice)
    partes = []
    ato_atual = None
    por_ato = {}
    for p in roteiro['passos']:
        por_ato[p['ato']] = por_ato.get(p['ato'], 0) + 1

    for i, p in enumerate(roteiro['passos'], start=1):
        if p['ato'] != ato_atual:
            ato_atual = p['ato']
            n = por_ato[ato_atual]
            partes.append(
                u'<section class="ato"><h2>%s <span class="faixa">%d passo%s</span></h2>'
                u'<p class="ato-sub">%s</p></section>'
                % (ato_atual, n, u's' if n > 1 else u'', roteiro['atos'][ato_atual]))

        largura = larguras[p['arquivo']]
        dados, lw, lh = imagem(p['arquivo'], largura)
        estreito = u' estreito' if largura <= 600 else u''
        cuidado = u''
        if p.get('cuidado'):
            cuidado = (u'<div class="campo cuidado"><span class="rotulo">Cuidado</span>'
                       u'<p>%s</p></div>' % p['cuidado'])
        partes.append(u'''
<article class="passo%(estreito)s" id="p%(n)02d">
  <div class="rail">
    <span class="num">%(n)02d</span>
    <input type="checkbox" data-passo="%(n)02d" aria-label="Passo %(n)02d conferido">
  </div>
  <div class="corpo">
    <h3>%(titulo)s</h3>
    <span class="onde">%(onde)s</span>
    <div class="campo"><span class="rotulo">Fazer</span><p>%(fazer)s</p></div>
    <div class="campo resultado"><span class="rotulo">Tem que acontecer</span><p>%(esperar)s</p></div>
    %(cuidado)s
  </div>
  <figure class="tela">
    <img src="data:image/webp;base64,%(dados)s" alt="%(alt)s" width="%(lw)d" height="%(lh)d" loading="lazy">
    <figcaption>%(legenda)s</figcaption>
  </figure>
</article>''' % {
            'estreito': estreito, 'n': i, 'titulo': p['titulo'], 'onde': p['onde'],
            'fazer': p['fazer'], 'esperar': p['esperar'], 'cuidado': cuidado,
            'dados': dados, 'alt': p['titulo'].replace('"', ''), 'lw': lw, 'lh': lh,
            'legenda': u'celular · 412 px' if largura <= 600 else u'computador · 1366 px',
        })

    preparo = u'\n'.join(u'<dt>%s</dt><dd>%s</dd>' % (i[0], i[1])
                         for i in roteiro['preparo']['itens'])
    naoaperte = u'\n'.join(u'<dt>%s</dt><dd>%s</dd>' % (i[0], i[1])
                           for i in roteiro['naoaperte']['itens'])
    fora = u'\n'.join(u'<li><b>%s</b> — %s</li>' % (f[0], f[1]) for f in roteiro['fora'])

    return u'''<title>%(titulo)s</title>
<style>%(estilo)s</style>

<div class="folha">
  <header class="capa">
    <div class="etiqueta"><span class="ponto"></span>%(etiqueta)s</div>
    <h1>%(titulo)s</h1>
    <p class="linha-fina">%(linha)s</p>
  </header>

  <div class="barra">
    <span class="conta"><b>0</b> de %(total)d passos conferidos</span>
    <span class="trilho"><span class="cheio"></span></span>
    <button type="button">Limpar marcas</button>
  </div>

  <div class="antes">
    <div class="caixa">
      <h2>%(titulo_preparo)s</h2>
      <dl>%(preparo)s</dl>
    </div>
    <div class="caixa nao">
      <h2>%(titulo_nao)s</h2>
      <p class="intro">%(texto_nao)s</p>
      <dl>%(naoaperte)s</dl>
    </div>
  </div>

  %(passos)s

  <div class="fecho">
    <div class="caixa">
      <h2>O que este roteiro nao cobre</h2>
      <ul>%(fora)s</ul>
    </div>
  </div>

  <footer>%(rodape)s</footer>
</div>

<script>%(script)s</script>
''' % {
        'titulo': roteiro['titulo'], 'estilo': ESTILO, 'etiqueta': roteiro['etiqueta'],
        'linha': roteiro['linha'], 'total': len(roteiro['passos']),
        'titulo_preparo': roteiro['preparo']['titulo'], 'preparo': preparo,
        'titulo_nao': roteiro['naoaperte']['titulo'], 'texto_nao': roteiro['naoaperte']['texto'],
        'naoaperte': naoaperte, 'passos': u'\n'.join(partes), 'fora': fora,
        'rodape': roteiro['rodape'], 'script': SCRIPT,
    }


def main():
    saida = sys.argv[1] if len(sys.argv) > 1 else os.path.join(DOWN, 'teste-guiado-rastor.html')
    with io.open(ROTEIRO, encoding='utf-8') as f:
        roteiro = json.load(f)
    with io.open(INDICE, encoding='utf-8') as f:
        indice = json.load(f)
    conferir(roteiro, indice)
    pagina = montar(roteiro, indice)
    with io.open(saida, 'w', encoding='utf-8', newline='') as f:
        f.write(pagina)
    print(u'escrito: %s (%.1f MB, %d passos)'
          % (saida, os.path.getsize(saida) / 1048576.0, len(roteiro['passos'])))


if __name__ == '__main__':
    main()
