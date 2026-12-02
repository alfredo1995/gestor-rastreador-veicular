# -*- coding: utf-8 -*-
u"""
Monta a pagina do roteiro de telefone e horario — com os prints embutidos.

    python montar-telefone-e-horario.py <saida.html>

Por que um montador proprio, e nao o `montar-artefato.py` da casa:

Os roteiros da casa sao documentos de LEITURA — contam um dia de trabalho e
terminam. Este e um documento de TRABALHO: quem o abre vai percorrer os
passos, marcar o que passou e o que falhou, colar o que apareceu na tela e sair
com um relatorio pronto para mandar a quem corrige. Isso pede caixa de marcar,
campo de anotacao e um resumo que se monta sozinho — e nada disso cabe no
montador da casa sem torce-lo.

O DESENHO, porem, e o mesmo: as mesmas cores, as mesmas tres familias de letra
e a mesma folha de 1120px de `montar-artefato.py`. Documento que nasce do mesmo
sistema e parece de outro faz o leitor achar que sao dois sistemas — e e
justamente esse leitor que vamos pedir para confiar nos numeros daqui.

A unica cor nova e o VERMELHO de "falhou". Ela ja existia: e a cor em que os
quadros de medicao dos proprios prints escrevem NAO CONFERE. Sem ela na pagina,
o print e a legenda discordariam sobre a aparencia de um defeito.
"""
import base64
import io
import os
import sys

DOWN = os.path.join(os.path.expanduser('~'), 'Downloads')
PREFIXO = 'telhora-'


def img(arquivo):
    caminho = os.path.join(DOWN, PREFIXO + arquivo + '.png')
    with open(caminho, 'rb') as f:
        return 'data:image/png;base64,' + base64.b64encode(f.read()).decode()


ESTILO = u'''
  /* As cores e as letras vem de `montar-artefato.py`, o montador dos roteiros
     da casa. Mudar aqui sem mudar la faz dois documentos do mesmo dia
     parecerem de dois sistemas. */
  :root {
    --ground: #eef1f6;
    --surface: #ffffff;
    --surface-2: #f6f8fb;
    --linha: #d3dae6;
    --tinta: #141a24;
    --tinta-fraca: #5a6678;
    --azul: #0a63d6;
    --campo: #c75a12;
    --bom: #0f7a46;
    --mal: #b3261e;
    --mal-fundo: #fdeceb;
    --bom-fundo: #e9f5ee;
    --sombra: 0 1px 2px rgba(20,26,36,.06), 0 10px 24px -14px rgba(20,26,36,.3);
    --display: "Franklin Gothic Medium", "Segoe UI Semibold", "Helvetica Neue", Arial, sans-serif;
    --corpo: Corbel, "Segoe UI", system-ui, -apple-system, sans-serif;
    --dado: Consolas, ui-monospace, "SF Mono", Menlo, monospace;
  }
  @media (prefers-color-scheme: dark) {
    :root:not([data-theme="light"]) {
      --ground: #0d1117; --surface: #161c26; --surface-2: #1c232f; --linha: #2b3545;
      --tinta: #e8edf5; --tinta-fraca: #94a1b5; --azul: #5aa2ff; --campo: #f08a3c;
      --bom: #3fc07e; --mal: #ff6b6b; --mal-fundo: #2a1a1c; --bom-fundo: #14261e;
      --sombra: 0 1px 2px rgba(0,0,0,.5), 0 10px 24px -14px rgba(0,0,0,.8);
    }
  }
  :root[data-theme="dark"] {
    --ground: #0d1117; --surface: #161c26; --surface-2: #1c232f; --linha: #2b3545;
    --tinta: #e8edf5; --tinta-fraca: #94a1b5; --azul: #5aa2ff; --campo: #f08a3c;
    --bom: #3fc07e; --mal: #ff6b6b; --mal-fundo: #2a1a1c; --bom-fundo: #14261e;
    --sombra: 0 1px 2px rgba(0,0,0,.5), 0 10px 24px -14px rgba(0,0,0,.8);
  }

  * { box-sizing: border-box; }
  body {
    margin: 0; background: var(--ground); color: var(--tinta);
    font-family: var(--corpo); font-size: 17px; line-height: 1.6;
    -webkit-font-smoothing: antialiased;
  }
  .folha { max-width: 1120px; margin: 0 auto; padding: 40px 24px 96px; }
  code, .dado { font-family: var(--dado); font-size: .88em; }
  a { color: var(--azul); }
  :focus-visible { outline: 2px solid var(--azul); outline-offset: 2px; border-radius: 3px; }

  /* ─── Capa ─── */
  header.capa { display: grid; gap: 18px; padding-bottom: 30px; border-bottom: 2px solid var(--tinta); }
  .etiqueta {
    font-family: var(--dado); font-size: 12px; letter-spacing: .14em; text-transform: uppercase;
    color: var(--campo); display: flex; gap: 10px; flex-wrap: wrap; align-items: center;
  }
  .etiqueta span.ponto { width: 6px; height: 6px; border-radius: 50%; background: var(--campo); }
  h1 {
    font-family: var(--display); font-weight: 600; letter-spacing: -.02em;
    font-size: clamp(32px, 5.4vw, 54px); line-height: 1.04; margin: 0; text-wrap: balance;
  }
  .linha-fina { font-size: 19px; color: var(--tinta-fraca); max-width: 64ch; margin: 0; }
  .linha-fina strong { color: var(--tinta); font-weight: 600; }

  .provas { display: grid; gap: 14px; grid-template-columns: repeat(auto-fit, minmax(220px, 1fr)); margin-top: 8px; }
  .prova {
    background: var(--surface); border: 1px solid var(--linha); border-radius: 4px;
    padding: 14px 16px; box-shadow: var(--sombra);
  }
  .prova b { display: block; font-family: var(--display); font-size: 15px; margin-bottom: 3px; }
  .prova span { font-size: 15px; color: var(--tinta-fraca); }
  .prova span.dado { font-family: var(--dado); font-size: 14px; }

  /* ─── Placar grudado no topo ─── */
  .placar {
    position: sticky; top: 0; z-index: 40; margin: 0 -24px 0; padding: 10px 24px;
    background: color-mix(in srgb, var(--ground) 92%, transparent);
    backdrop-filter: blur(10px); border-bottom: 1px solid var(--linha);
    display: flex; gap: 10px; flex-wrap: wrap; align-items: center;
  }
  .placar .marca {
    font-family: var(--display); font-size: 12px; letter-spacing: .18em;
    text-transform: uppercase; color: var(--tinta-fraca); margin-right: auto;
  }
  .contagem {
    font-family: var(--dado); font-size: 13px; font-variant-numeric: tabular-nums;
    border: 1px solid var(--linha); border-radius: 999px; padding: 3px 12px;
    background: var(--surface); white-space: nowrap;
  }
  .contagem.bom { color: var(--bom); border-color: color-mix(in srgb, var(--bom) 40%, var(--linha)); }
  .contagem.mal { color: var(--mal); border-color: color-mix(in srgb, var(--mal) 40%, var(--linha)); }
  .barra { height: 4px; width: 100%; background: var(--linha); border-radius: 999px; overflow: hidden; display: flex; }
  .barra i { display: block; height: 100%; transition: width .25s ease; }
  .barra i.bom { background: var(--bom); }
  .barra i.mal { background: var(--mal); }

  /* ─── Blocos de texto ─── */
  .ato { margin: 56px 0 4px; padding-top: 18px; border-top: 1px solid var(--linha); }
  .ato h2 {
    font-family: var(--display); font-weight: 600; font-size: 13px; letter-spacing: .2em;
    text-transform: uppercase; color: var(--campo); margin: 0 0 2px;
  }
  .ato-sub { margin: 0; font-size: 22px; font-family: var(--display); letter-spacing: -.01em; }
  .ato p.nota { margin: 10px 0 0; color: var(--tinta-fraca); max-width: 64ch; }

  .bloco {
    background: var(--surface); border: 1px solid var(--linha); border-radius: 4px;
    padding: 22px 24px; box-shadow: var(--sombra); margin-top: 22px;
  }
  .bloco h3 {
    font-family: var(--display); font-size: 13px; letter-spacing: .18em;
    text-transform: uppercase; color: var(--campo); margin: 0 0 14px;
  }
  .bloco p { margin: 0 0 12px; max-width: 70ch; }
  .bloco p:last-child { margin-bottom: 0; }
  .bloco ul { margin: 0; padding-left: 18px; }
  .bloco li { margin-bottom: 10px; color: var(--tinta-fraca); }
  .bloco li b { color: var(--tinta); font-weight: 600; }
  .bloco li:last-child { margin-bottom: 0; }

  .rolante { overflow-x: auto; }
  table { width: 100%; border-collapse: collapse; font-size: 15.5px; }
  th, td { text-align: left; padding: 8px 14px 8px 0; border-bottom: 1px solid var(--linha); vertical-align: top; }
  th { font-weight: 400; color: var(--tinta-fraca); white-space: nowrap; }
  td { font-family: var(--dado); font-variant-numeric: tabular-nums; }
  td.ok { color: var(--bom); }
  td.ruim { color: var(--mal); }
  td.texto { font-family: var(--corpo); color: var(--tinta-fraca); }

  pre {
    margin: 0; padding: 14px 16px; background: var(--surface-2); border: 1px solid var(--linha);
    border-radius: 4px; overflow-x: auto; font-family: var(--dado); font-size: 13.5px; line-height: 1.65;
  }

  /* ─── O passo: o print, a instrucao e a marcacao ─── */
  .passo {
    background: var(--surface); border: 1px solid var(--linha); border-radius: 4px;
    box-shadow: var(--sombra); margin-top: 22px; overflow: hidden;
  }
  .passo[data-estado="passou"] { border-left: 4px solid var(--bom); }
  .passo[data-estado="falhou"] { border-left: 4px solid var(--mal); }
  .passo[data-estado=""] { border-left: 4px solid var(--linha); }
  .passo-topo {
    display: flex; gap: 14px; align-items: baseline; flex-wrap: wrap;
    padding: 18px 24px 0;
  }
  .passo-id {
    font-family: var(--dado); font-size: 13px; font-variant-numeric: tabular-nums;
    color: var(--surface); background: var(--tinta); border-radius: 3px; padding: 2px 7px;
  }
  .passo-topo h4 {
    font-family: var(--display); font-weight: 600; font-size: 21px; letter-spacing: -.01em;
    margin: 0; flex: 1 1 320px; text-wrap: balance;
  }
  .selo {
    font-family: var(--dado); font-size: 11px; letter-spacing: .1em; text-transform: uppercase;
    border: 1px solid var(--linha); border-radius: 999px; padding: 2px 10px; color: var(--tinta-fraca);
    white-space: nowrap;
  }
  .selo.percorrido { color: var(--azul); border-color: color-mix(in srgb, var(--azul) 40%, var(--linha)); }
  .passo-corpo { padding: 12px 24px 0; }
  .passo-corpo p { margin: 0 0 12px; max-width: 70ch; }
  .passo-corpo strong { color: var(--azul); }
  .passo-corpo em { color: var(--campo); font-style: normal; font-weight: 600; }

  .campos { display: grid; gap: 10px; grid-template-columns: repeat(auto-fit, minmax(210px, 1fr)); margin-bottom: 14px; }
  .campo { background: var(--surface-2); border: 1px solid var(--linha); border-radius: 4px; padding: 10px 12px; }
  .campo b {
    display: block; font-family: var(--display); font-size: 11px; letter-spacing: .14em;
    text-transform: uppercase; color: var(--tinta-fraca); margin-bottom: 4px; font-weight: 600;
  }
  .campo span { font-family: var(--dado); font-size: 15px; word-break: break-all; }
  .campo span.ok { color: var(--bom); }
  .campo span.ruim { color: var(--mal); }

  figure.tela { margin: 14px 0 0; }
  figure.tela img {
    display: block; width: 100%; height: auto; border-radius: 10px;
    border: 1px solid var(--linha); background: var(--surface);
  }
  figure.tela figcaption {
    font-size: 14px; color: var(--tinta-fraca); margin-top: 8px; font-family: var(--dado);
  }

  .marcacao {
    display: flex; gap: 10px; flex-wrap: wrap; align-items: center;
    padding: 14px 24px; margin-top: 16px; background: var(--surface-2);
    border-top: 1px solid var(--linha);
  }
  .marcacao .rotulo {
    font-family: var(--display); font-size: 11px; letter-spacing: .14em;
    text-transform: uppercase; color: var(--tinta-fraca); margin-right: auto; font-weight: 600;
  }
  /* Botao: conteudo centralizado e tamanho unico, como manda o padrao do
     painel (32px de altura, 11,5px de letra). */
  button {
    font-family: var(--corpo); font-size: 11.5px; letter-spacing: .06em; text-transform: uppercase;
    min-height: 32px; padding: 0 14px; border-radius: 6px; cursor: pointer;
    border: 1px solid var(--linha); background: var(--surface); color: var(--tinta-fraca);
    display: inline-flex; align-items: center; justify-content: center; gap: 6px;
    font-weight: 600;
  }
  button:hover { border-color: var(--tinta-fraca); color: var(--tinta); }
  button[aria-pressed="true"].bom { background: var(--bom-fundo); border-color: var(--bom); color: var(--bom); }
  button[aria-pressed="true"].mal { background: var(--mal-fundo); border-color: var(--mal); color: var(--mal); }
  button[aria-pressed="true"].neutro { background: var(--surface); border-color: var(--tinta-fraca); color: var(--tinta); }
  button.acao { background: var(--azul); border-color: var(--azul); color: #fff; }
  button.acao:hover { filter: brightness(1.08); color: #fff; }

  .anotacao { padding: 0 24px 18px; display: grid; gap: 8px; }
  .anotacao label {
    font-family: var(--display); font-size: 11px; letter-spacing: .14em;
    text-transform: uppercase; color: var(--tinta-fraca); font-weight: 600;
  }
  textarea {
    width: 100%; min-height: 72px; resize: vertical; padding: 10px 12px;
    border: 1px solid var(--linha); border-radius: 4px; background: var(--surface-2);
    color: var(--tinta); font-family: var(--dado); font-size: 13.5px; line-height: 1.6;
  }
  textarea::placeholder { color: var(--tinta-fraca); opacity: .75; }

  /* ─── Relatorio ─── */
  #relatorio { min-height: 420px; font-size: 13px; background: var(--surface-2); }
  .acoes { display: flex; gap: 10px; flex-wrap: wrap; margin-bottom: 14px; }
  .aviso { font-size: 15px; color: var(--tinta-fraca); margin: 10px 0 0; }

  footer { margin-top: 56px; padding-top: 18px; border-top: 1px solid var(--linha); color: var(--tinta-fraca); font-size: 14.5px; }
  footer p { margin: 0 0 8px; max-width: 72ch; }

  @media (max-width: 680px) {
    .folha { padding: 24px 16px 72px; }
    .placar { margin: 0 -16px; padding: 10px 16px; }
    .passo-topo, .passo-corpo, .marcacao, .anotacao { padding-left: 16px; padding-right: 16px; }
  }
  @media (prefers-reduced-motion: reduce) {
    * { transition: none !important; }
  }
'''


# ─────────────────────────────────────────────────────────────────────────
# Os passos. `print` vazio = passo que o testador roda; sem print nenhum,
# porque fingir um print de algo que ninguem percorreu e o oposto do que este
# documento faz.
# ─────────────────────────────────────────────────────────────────────────
PASSOS = [
    # ── FLUXO 1: TELEFONE ──
    {
        'ato': 'telefone',
        'id': '1.1',
        'titulo': 'Celular de 11 dígitos, digitado na tela',
        'texto': u'No funil, <strong>+ Novo Lead</strong>. No campo <strong>Telefone</strong>, digite '
                 u'<code>11991785801</code> — onze dígitos, um celular de São Paulo. '
                 u'Este é o caso de controle: se ele falhar, o defeito não é o código do país.',
        'campos': [(u'Entrada', '11991785801', ''), (u'Esperado', '(11) 99178-5801', ''),
                   (u'Medido em 08/10', '(11) 99178-5801', 'ok')],
        'print': '04-telefone-11991785801',
        'legenda': u'A máscara acerta: DDD 11, nove dígitos, nada cortado.',
    },
    {
        'ato': 'telefone',
        'id': '1.2',
        'titulo': u'O mesmo número com o 55 do país — o caso do relato',
        'texto': u'Apague o campo e digite <code>5511991785801</code>: o mesmo número, no formato que '
                 u'sistema de fora exporta. <em>É aqui que o defeito aparece.</em> O 55 ocupa o lugar do '
                 u'DDD, o 11 é engolido pelo prefixo e o último dígito cai fora do teto de onze — '
                 u'três estragos num campo só, e nenhum com cara de erro.',
        'campos': [(u'Entrada', '5511991785801', ''), (u'Esperado', '(11) 99178-5801', ''),
                   (u'Medido em 08/10', '(55) 11991-7858', 'ruim')],
        'print': '05-telefone-5511991785801',
        'legenda': u'O painel de medição no canto mostra o que foi digitado, o que se esperava e o que a tela devolveu.',
    },
    {
        'ato': 'telefone',
        'id': '1.3',
        'titulo': u'O mesmo número já mascarado, com +55',
        'texto': u'Agora <code>+55 11 99178-5801</code>, como vem de uma agenda de celular ou de um '
                 u'WhatsApp copiado. A máscara e o sinal de mais não mudam nada: o que conta são os '
                 u'dígitos, e eles são os mesmos treze do passo anterior.',
        'campos': [(u'Entrada', '+55 11 99178-5801', ''), (u'Esperado', '(11) 99178-5801', ''),
                   (u'Medido em 08/10', '(55) 11991-7858', 'ruim')],
        'print': '06-telefone-5511991785801',
        'legenda': u'Mesma entrada em outra roupa, mesmo resultado — o defeito é de contagem, não de formato.',
    },
    {
        'ato': 'telefone',
        'id': '1.4',
        'titulo': u'Fixo de 10 dígitos',
        'texto': u'<code>1133334444</code>. Serve para provar que a máscara sabe a diferença entre fixo '
                 u'e celular — e, principalmente, que uma correção do caso 1.2 não vai quebrar este.',
        'campos': [(u'Entrada', '1133334444', ''), (u'Esperado', '(11) 3333-4444', ''),
                   (u'Medido em 08/10', '(11) 3333-4444', 'ok')],
        'print': '07-telefone-1133334444',
        'legenda': u'Oito dígitos depois do DDD, sem o nove — a máscara acerta.',
    },
    {
        'ato': 'telefone',
        'id': '1.5',
        'titulo': u'Pela API, sem passar pela tela — a porta que trouxe as 1.017 linhas',
        'texto': u'Os leads da empresa 65 <strong>não foram digitados</strong>: subiram por planilha. '
                 u'Então conferir só o teclado não cobre o defeito. Este passo manda '
                 u'<code>POST /api/leads</code> com o telefone cru e lê de volta o que ficou gravado. '
                 u'<em>O servidor não normaliza nada</em> — guarda a string como chegou, máscara e tudo.',
        'campos': [(u'Enviado', '5511991785801', ''), (u'Gravado', '5511991785801', 'ruim'),
                   (u'WhatsApp enviado', '+55 11 99178-5801', ''), (u'WhatsApp gravado', '+55 11 99178-5801', 'ruim')],
        'print': '13-via-api',
        'legenda': u'O que entra pela API é o que fica no banco: nem o 55 sai, nem a máscara.',
    },

    # ── FLUXO 2: HORÁRIO ──
    {
        'ato': 'horario',
        'id': '2.1',
        'titulo': u'Marcar 14:30 e salvar',
        'texto': u'No mesmo cadastro de lead, o campo <strong>Próxima Ação</strong> — é o '
                 u'<code>datetime-local</code> que a vendedora chama de agendamento. Marque '
                 u'<strong>amanhã, 14:30</strong> e salve. Até aqui nada de errado: a tela diz salvo, '
                 u'sem aviso nenhum.',
        'campos': [(u'Marcado', '2026-10-09 14:30', ''), (u'Esperado no banco', '2026-10-09T17:30:00.000Z', ''),
                   (u'Medido em 08/10', '2026-10-09T17:30:00.000Z', 'ok')],
        'print': '08-horario-marcado',
        'legenda': u'O horário como a pessoa marcou, antes de qualquer volta.',
    },
    {
        'ato': 'horario',
        'id': '2.2',
        'titulo': u'O que o servidor devolve',
        'texto': u'Antes de reabrir, olhe a resposta da API. <strong>O instante gravado está certo</strong>: '
                 u'17:30 em Greenwich é 14:30 em São Paulo. <em>Isto elimina o banco e o Prisma da '
                 u'investigação</em> — o que quer que esteja errado acontece na volta, ao desenhar o campo.',
        'campos': [(u'proxima_acao', '2026-10-09T17:30:00.000Z', ''),
                   (u'No relógio de São Paulo', '09/10/2026 14:30', 'ok'),
                   (u'Coluna', 'timestamp without time zone', '')],
        'print': '10-resposta-api',
        'legenda': u'O JSON cru da API, na mesma tela — é o que a aba Network mostraria.',
    },
    {
        'ato': 'horario',
        'id': '2.3',
        'titulo': u'Reabrir o mesmo lead — o horário andou?',
        'texto': u'Volte ao funil, abra o cartão, clique em <strong>Editar</strong> e olhe o campo. '
                 u'<em>Ele abre três horas adiante.</em> E repare: a ficha ao lado mostra o horário '
                 u'certo — as duas telas discordam sobre o mesmo lead, o que faz parecer que o sistema '
                 u'mexe no dado sozinho.',
        'campos': [(u'Marcado', '2026-10-09 14:30', ''), (u'Reabriu em', '2026-10-09 17:30', 'ruim'),
                   (u'Diferença', '+3 h', 'ruim')],
        'print': '11-reabriu',
        'legenda': u'Primeira reabertura: 14:30 virou 17:30 sem ninguém tocar no campo.',
    },
    {
        'ato': 'horario',
        'id': '2.4',
        'titulo': u'Salvar de novo, sem tocar em nada — e ele anda outra vez',
        'texto': u'Com o formulário aberto em 17:30, clique em <strong>Salvar</strong> e reabra. '
                 u'<em>20:30.</em> Esta é a diferença entre "mudou uma vez" e "anda a cada Salvar", e é '
                 u'ela que explica o relato: quem edita o lead três vezes empurra o compromisso para o '
                 u'dia seguinte sem jamais ter digitado um horário novo.',
        'campos': [(u'Marcado', '2026-10-09 14:30', ''), (u'1ª reabertura', '2026-10-09 17:30', 'ruim'),
                   (u'2ª reabertura', '2026-10-09 20:30', 'ruim')],
        'print': '12-segunda-volta',
        'legenda': u'O veredito do próprio percurso: anda a cada Salvar.',
    },
    {
        'ato': 'horario',
        'id': '2.5',
        'titulo': u'Virada de dia — marcar 23:30',
        'texto': u'<strong>Este passo ainda não foi percorrido.</strong> Marque <strong>23:30</strong> e '
                 u'salve; reabra. Com o deslocamento de três horas, 23:30 deveria reaparecer como '
                 u'02:30 <em>do dia seguinte</em> — ou seja, a <strong>data</strong> muda, não só a hora. '
                 u'É o caso que transforma um agendamento de hoje à noite num de amanhã de madrugada, '
                 u'e o que mais confunde quem olha a agenda. Faça o mesmo com 00:30.',
        'campos': [(u'Entrada', '23:30 de hoje', ''), (u'Esperado', '23:30 de hoje', ''),
                   (u'Suspeita', '02:30 de amanhã', '')],
        'print': '',
        'legenda': '',
    },
]

ATOS = {
    'telefone': (u'Fluxo 1', u'O telefone do lead',
                 u'Cinco entradas no mesmo campo, e uma pela porta de trás. O que se mede em cada uma '
                 u'é o que a tela mostra depois da máscara — não o que foi digitado.'),
    'horario': (u'Fluxo 2', u'O horário do agendamento',
                u'A Próxima Ação do lead, marcada, salva e reaberta duas vezes. O que se mede é se o '
                u'relógio é o mesmo em cada volta.'),
}


def passo_html(p):
    campos = u'\n'.join(
        u'<div class="campo"><b>%s</b><span class="%s">%s</span></div>' % (rot, cls, val)
        for rot, val, cls in p['campos'])

    if p['print']:
        tela = (u'<figure class="tela"><img src="%s" alt="%s" loading="lazy">'
                u'<figcaption>%s</figcaption></figure>'
                % (img(p['print']), p['titulo'].replace('"', ''), p['legenda']))
        selo = u'<span class="selo percorrido">percorrido em 08/10</span>'
    else:
        tela = u''
        selo = u'<span class="selo">a percorrer</span>'

    return u'''
<article class="passo" data-caso="%(id)s" data-estado="">
  <div class="passo-topo">
    <span class="passo-id">%(id)s</span>
    <h4>%(titulo)s</h4>
    %(selo)s
  </div>
  <div class="passo-corpo">
    <p>%(texto)s</p>
    <div class="campos">%(campos)s</div>
    %(tela)s
  </div>
  <div class="marcacao">
    <span class="rotulo">Resultado deste caso</span>
    <button type="button" class="bom" data-marca="passou" aria-pressed="false">Passou</button>
    <button type="button" class="mal" data-marca="falhou" aria-pressed="false">Falhou</button>
    <button type="button" class="neutro" data-marca="" aria-pressed="true">Pendente</button>
  </div>
  <div class="anotacao">
    <label for="nota-%(id)s">Anotações e log — cole aqui o payload, o erro ou o que apareceu na tela</label>
    <textarea id="nota-%(id)s" data-nota="%(id)s" placeholder="Ex.: PUT /api/leads/1467 &rarr; 200, corpo { &quot;proxima_acao&quot;: &quot;2026-10-09T17:30&quot; }"></textarea>
  </div>
</article>''' % dict(p, selo=selo, campos=campos, tela=tela)


def montar():
    corpo = []
    ato_atual = None
    for p in PASSOS:
        if p['ato'] != ato_atual:
            ato_atual = p['ato']
            rotulo, titulo, nota = ATOS[ato_atual]
            corpo.append(
                u'<section class="ato"><h2>%s</h2><p class="ato-sub">%s</p><p class="nota">%s</p></section>'
                % (rotulo, titulo, nota))
        corpo.append(passo_html(p))

    return PAGINA % {'estilo': ESTILO, 'passos': u'\n'.join(corpo)}


PAGINA = u'''<title>Telefone e Horário do Lead</title>
<style>%(estilo)s</style>

<div class="folha">

<div class="placar" role="status" aria-live="polite">
  <span class="marca">Roteiro de verificação</span>
  <span class="contagem bom" id="c-passou">0 passou</span>
  <span class="contagem mal" id="c-falhou">0 falhou</span>
  <span class="contagem" id="c-pendente">10 pendentes</span>
  <div class="barra"><i class="bom" id="b-passou" style="width:0%%"></i><i class="mal" id="b-falhou" style="width:0%%"></i></div>
</div>

<header class="capa">
  <div class="etiqueta">
    <span class="ponto"></span>
    <span>Percorrido em produção · 08/10/2026 · empresa 66 (TESTE GERAL)</span>
    <span class="ponto"></span>
    <span>código b017728</span>
  </div>
  <h1>O telefone que perde um dígito e o horário que anda três horas</h1>
  <p class="linha-fina">
    Dois defeitos do cadastro de lead, <strong>reproduzidos na tela</strong> e com o print de cada
    passo. Os dois têm a mesma assinatura: ninguém recebe erro. A tela responde 200, diz salvo, e o
    estrago só aparece na hora de ligar para o cliente ou de chegar na visita.
  </p>
  <p class="linha-fina">
    Marque cada caso enquanto percorre, cole o que apareceu, e o <a href="#relatorio-secao">resumo
    no fim</a> se monta sozinho para você mandar a quem corrige.
  </p>
  <div class="provas">
    <div class="prova"><b>Onde rodar</b><span>Empresa 66 (TESTE GERAL). Nunca a 65 — é cliente real.</span></div>
    <div class="prova"><b>Quem reclamou</b><span class="dado">"(55) 119917858, aí não tá dando pra discar"</span></div>
    <div class="prova"><b>Leads afetados</b><span class="dado">1.017 de 1.311 na empresa 65</span></div>
    <div class="prova"><b>Produção em 08/10</b><span class="dado">b017728 · sem correção</span></div>
  </div>
</header>

<section class="ato" style="border-top:0;margin-top:34px">
  <h2>Antes de começar</h2>
  <p class="ato-sub">O que já está medido — e o que isso elimina</p>
</section>

<div class="bloco">
  <h3>As suspeitas que o percurso derrubou</h3>
  <div class="rolante">
    <table>
      <tr><th>Suspeita</th><th>Medido</th><th>Veredito</th></tr>
      <tr>
        <td class="texto">Limite de tamanho da coluna</td>
        <td>varchar(20)</td>
        <td class="texto">Descartada. Treze dígitos cabem com folga; nada foi truncado pelo banco.</td>
      </tr>
      <tr>
        <td class="texto">Ingestão por webhook</td>
        <td>POST /api/leads</td>
        <td class="texto">Descartada como <i>causa</i>, confirmada como <i>porta</i>: as 1.017 linhas
            vieram de planilha, e a API grava a string como chegou — sem normalizar.</td>
      </tr>
      <tr>
        <td class="texto">Máscara cortando o número</td>
        <td class="ruim">(55) 11991-7858</td>
        <td class="texto"><b>Confirmada.</b> A máscara brasileira lê os dois primeiros dígitos como DDD.
            Com o 55 na frente, o DDD real vira prefixo e o último dígito estoura o teto de onze.</td>
      </tr>
      <tr>
        <td class="texto">Fuso / conversão no Prisma</td>
        <td class="ok">17:30:00.000Z</td>
        <td class="texto">Descartada. O instante gravado está <b>certo</b> — 17:30Z é 14:30 em São Paulo.
            O erro acontece na volta, ao desenhar o campo.</td>
      </tr>
      <tr>
        <td class="texto">Dessincronia entre tela e servidor</td>
        <td class="ruim">+3 h por Salvar</td>
        <td class="texto"><b>Confirmada, e é só da tela.</b> O ISO em UTC é recortado em 16 caracteres e
            entregue ao campo como se fosse hora de parede.</td>
      </tr>
    </table>
  </div>
</div>

<div class="bloco">
  <h3>Por que o horário anda, e por que anda de novo</h3>
  <p>
    O campo é um <code>&lt;input type="datetime-local"&gt;</code>, que só entende hora de parede —
    <code>2026-10-09T14:30</code>, sem fuso. A API devolve um instante:
    <code>2026-10-09T17:30:00.000Z</code>. Recortar esse texto nos 16 primeiros caracteres entrega
    <code>2026-10-09T17:30</code> ao campo: a hora de Greenwich, apresentada como se fosse a daqui.
  </p>
  <p>
    O segundo Salvar é o que fecha a conta. O formulário agora tem 17:30 escrito, lê isso como hora
    local, converte para 20:30Z e grava. Reabre em 20:30. <b>Cada volta soma três horas</b>, e nenhuma
    delas pede confirmação a ninguém.
  </p>
  <p>
    A ficha do lead, ao lado, mostra o horário certo — ela converte em vez de recortar. Duas telas
    discordando em três horas sobre o mesmo lead é o que faz o defeito parecer que o sistema mexe no
    dado sozinho.
  </p>
</div>

%(passos)s

<section class="ato">
  <h2>Verificação técnica</h2>
  <p class="ato-sub">Onde olhar quando a tela e o banco discordam</p>
  <p class="nota">Três lugares, e a ordem importa: se o banco já está certo, não adianta procurar no
  banco. Foi essa ordem que eliminou o Prisma em dois minutos.</p>
</section>

<div class="bloco">
  <h3>1 · No banco</h3>
  <pre>ssh rastor-tec "docker exec rastor-pg psql -U rastor -d rastor -c \\
  \\"SELECT id, nome, telefone, whatsapp, proxima_acao
      FROM client_leads
     WHERE tenant_id = 66
     ORDER BY id DESC LIMIT 5;\\""</pre>
  <p class="aviso">
    O telefone sai <b>como foi gravado</b>, sem máscara nenhuma — é o valor cru que a régua de
    cobrança e o disparo de WhatsApp vão usar. <code>proxima_acao</code> é
    <code>timestamp without time zone</code> e o sistema a grava em UTC: subtraia três horas para ler
    no relógio de São Paulo.
  </p>
</div>

<div class="bloco">
  <h3>2 · Quantos leads já estão com o 55 na frente</h3>
  <pre>SELECT tenant_id,
       count(*) AS leads,
       count(*) FILTER (
         WHERE length(regexp_replace(telefone,'[^0-9]','','g')) IN (12,13)
           AND regexp_replace(telefone,'[^0-9]','','g') LIKE '55%%'
       ) AS com_55
  FROM client_leads
 GROUP BY tenant_id
 ORDER BY tenant_id;</pre>
  <p class="aviso">Em 08/10/2026 às 11h: empresa 65 com <b>1.017 de 1.311</b>; empresas 63 e 66 com zero.</p>
</div>

<div class="bloco">
  <h3>3 · Na aba Network, no PUT do formulário</h3>
  <p>O que distingue um defeito de leitura de um defeito de escrita cabe num campo do corpo:</p>
  <div class="rolante">
    <table>
      <tr><th>O corpo do PUT traz</th><th>Então</th></tr>
      <tr><td>"2026-10-09T14:30"</td><td class="texto">hora de parede, sem fuso — o servidor resolve com o
        relógio dele. Funciona por coincidência enquanto API e usuário estiverem no mesmo fuso.</td></tr>
      <tr><td>"2026-10-09T17:30:00.000Z"</td><td class="texto">instante declarado — é o que se quer, e o
        que prova que a tela converteu antes de mandar.</td></tr>
      <tr><td>"2026-10-09T17:30"</td><td class="ruim">a hora de Greenwich sendo reenviada como se fosse
        local. É a assinatura do defeito: salve e ela vira 20:30.</td></tr>
    </table>
  </div>
</div>

<section class="ato" id="relatorio-secao">
  <h2>Fechamento</h2>
  <p class="ato-sub">Resumo do diagnóstico</p>
  <p class="nota">Monta o relatório com o que você marcou e anotou acima. O texto sai pronto para colar
  numa mensagem ou num chamado.</p>
</section>

<div class="bloco">
  <div class="acoes">
    <button type="button" class="acao" id="montar">Montar relatório</button>
    <button type="button" id="copiar">Copiar</button>
    <button type="button" id="limpar">Limpar marcações</button>
  </div>
  <textarea id="relatorio" readonly placeholder="Marque os casos acima e clique em Montar relatório."></textarea>
  <p class="aviso">
    Tudo o que você marca e escreve fica <b>só neste navegador</b> e volta quando você reabrir a
    página. Nada é enviado a lugar nenhum.
  </p>
</div>

<footer>
  <p>
    <b>Este roteiro reproduz; não conserta.</b> Ele é o "antes" contra o qual a correção vai ser
    conferida — rodar de novo depois do deploy é o "depois". Em 08/10/2026 a produção estava em
    <code>b017728</code>, sem nenhuma das duas correções.
  </p>
  <p>
    Os prints saíram de um percurso de verdade, com a conta de administração da empresa 66, por
    <code>scripts/roteiros/percorrer-telefone-e-horario.mjs</code>. Os dois leads de sonda que ele cria
    são apagados no fim.
  </p>
</footer>

</div>

<script>
(() => {
  'use strict'
  const CHAVE = 'rastor-telhora-v1'
  const passos = [...document.querySelectorAll('.passo')]

  /* O estado mora no navegador de quem testa. Um roteiro de dez casos com
     campo de log em cada um perde meia hora de trabalho num F5 — e quem perde
     uma vez para de anotar, que e justamente o que o documento pede. */
  function ler() {
    try { return JSON.parse(localStorage.getItem(CHAVE) || '{}') } catch { return {} }
  }
  function gravar(estado) {
    try { localStorage.setItem(CHAVE, JSON.stringify(estado)) } catch { /* modo privado */ }
  }

  const estado = ler()

  function pintar() {
    let passou = 0, falhou = 0
    for (const art of passos) {
      const caso = art.dataset.caso
      const marca = (estado[caso] && estado[caso].marca) || ''
      art.dataset.estado = marca
      for (const b of art.querySelectorAll('[data-marca]')) {
        b.setAttribute('aria-pressed', String(b.dataset.marca === marca))
      }
      if (marca === 'passou') passou++
      if (marca === 'falhou') falhou++
    }
    const total = passos.length
    const pendente = total - passou - falhou
    document.getElementById('c-passou').textContent = passou + ' passou'
    document.getElementById('c-falhou').textContent = falhou + ' falhou'
    document.getElementById('c-pendente').textContent = pendente + (pendente === 1 ? ' pendente' : ' pendentes')
    document.getElementById('b-passou').style.width = (passou / total * 100) + '%%'
    document.getElementById('b-falhou').style.width = (falhou / total * 100) + '%%'
  }

  for (const art of passos) {
    const caso = art.dataset.caso
    for (const b of art.querySelectorAll('[data-marca]')) {
      b.addEventListener('click', () => {
        estado[caso] = Object.assign({}, estado[caso], { marca: b.dataset.marca })
        gravar(estado); pintar()
      })
    }
    const nota = art.querySelector('[data-nota]')
    if (estado[caso] && estado[caso].nota) nota.value = estado[caso].nota
    nota.addEventListener('input', () => {
      estado[caso] = Object.assign({}, estado[caso], { nota: nota.value })
      gravar(estado)
    })
  }

  const ROTULO = { passou: 'PASSOU', falhou: 'FALHOU', '': 'PENDENTE' }

  document.getElementById('montar').addEventListener('click', () => {
    const agora = new Date().toLocaleString('pt-BR')
    const linhas = [
      'VERIFICACAO - telefone e horario do lead',
      'Percorrido em: ' + agora,
      'Ambiente: painel.rastor.com.br, empresa 66 (TESTE GERAL)',
      'Codigo em producao no percurso de referencia: b017728',
      '',
      'RESULTADO POR CASO',
      '',
    ]
    let passou = 0, falhou = 0, pendente = 0
    for (const art of passos) {
      const caso = art.dataset.caso
      const titulo = art.querySelector('h4').textContent.trim()
      const marca = (estado[caso] && estado[caso].marca) || ''
      const nota = ((estado[caso] && estado[caso].nota) || '').trim()
      if (marca === 'passou') passou++; else if (marca === 'falhou') falhou++; else pendente++
      linhas.push('[' + ROTULO[marca] + '] ' + caso + '  ' + titulo)
      for (const c of art.querySelectorAll('.campo')) {
        linhas.push('        ' + c.querySelector('b').textContent + ': ' + c.querySelector('span').textContent)
      }
      if (nota) linhas.push('    anotacao: ' + nota.split('\\n').join('\\n              '))
      linhas.push('')
    }
    linhas.push('PLACAR: ' + passou + ' passou, ' + falhou + ' falhou, ' + pendente + ' pendente')
    linhas.push('')
    linhas.push('O QUE O PERCURSO DE REFERENCIA JA ELIMINOU')
    linhas.push('- Tamanho da coluna: client_leads.telefone e varchar(20); 13 digitos cabem.')
    linhas.push('- Banco/Prisma no horario: o instante gravado esta certo (17:30Z = 14:30 BRT).')
    linhas.push('- O telefone quebra na MASCARA de leitura, que le os 2 primeiros digitos como DDD.')
    linhas.push('- A API grava a string como chegou: nao tira o 55 nem a mascara.')
    linhas.push('- O horario quebra ao RECORTAR o ISO em UTC para o campo datetime-local;')
    linhas.push('  por isso ele soma +3h a cada Salvar, e nao so uma vez.')
    document.getElementById('relatorio').value = linhas.join('\\n')
  })

  document.getElementById('copiar').addEventListener('click', async (ev) => {
    const area = document.getElementById('relatorio')
    if (!area.value) { area.placeholder = 'Monte o relatorio primeiro.'; return }
    const botao = ev.currentTarget
    try {
      await navigator.clipboard.writeText(area.value)
      botao.textContent = 'Copiado'
    } catch {
      /* A area de transferencia pode estar barrada na moldura. O recuo nao e
         um erro: seleciona o texto para a pessoa copiar com o teclado, e diz
         isso — botao que falha calado ensina a nao confiar no botao. */
      area.focus(); area.select()
      botao.textContent = 'Selecionado - Ctrl+C'
    }
    setTimeout(() => { botao.textContent = 'Copiar' }, 2600)
  })

  document.getElementById('limpar').addEventListener('click', () => {
    for (const k of Object.keys(estado)) delete estado[k]
    gravar(estado)
    for (const t of document.querySelectorAll('[data-nota]')) t.value = ''
    document.getElementById('relatorio').value = ''
    pintar()
  })

  pintar()
})()
</script>
'''


if __name__ == '__main__':
    saida = sys.argv[1] if len(sys.argv) > 1 else 'telefone-e-horario.html'
    html = montar()
    with io.open(saida, 'w', encoding='utf-8') as f:
        f.write(html)
    print('%s  %.1f MB' % (saida, os.path.getsize(saida) / 1048576.0))
