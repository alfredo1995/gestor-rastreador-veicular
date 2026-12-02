# -*- coding: utf-8 -*-
"""A foto que o tecnico envia na ordem — desenhada, e nao fotografada.

A empresa 66 exige uma foto para concluir a ordem. Usar uma foto de verdade
poria um veiculo real num roteiro de teste; usar um PNG de 1 pixel passaria
pela regra sem mostrar nada a quem le o artefato depois. Entao ela e um
desenho que se identifica como desenho: diz o que seria, e de onde veio.
"""
from PIL import Image, ImageDraw, ImageFont
import os

L, A = 1040, 780
img = Image.new('RGB', (L, A), (31, 33, 38))
d = ImageDraw.Draw(img)


def fonte(tam, negrito=False):
    nome = 'segoeuib.ttf' if negrito else 'segoeui.ttf'
    try:
        return ImageFont.truetype(os.path.join(r'C:\Windows\Fonts', nome), tam)
    except OSError:
        return ImageFont.load_default(tam)


# O vao atras do painel: faixas de plastico e um feixe de fios.
d.rounded_rectangle([60, 120, 980, 640], 18, fill=(46, 49, 56))
d.rounded_rectangle([60, 120, 980, 230], 18, fill=(54, 58, 66))
for i in range(14):
    y = 250 + i * 9
    d.line([(90, y), (470, y - 30)], fill=(70, 62, 52), width=3)
for i in range(9):
    y = 430 + i * 11
    d.line([(90, y), (430, y + 24)], fill=(58, 60, 70), width=3)

# O rastreador, com etiqueta de IMEI, e a abracadeira que o prende.
d.rounded_rectangle([520, 300, 880, 470], 12, fill=(24, 25, 29), outline=(96, 100, 110), width=2)
d.rounded_rectangle([548, 330, 852, 392], 6, fill=(238, 238, 240))
d.text((566, 344), 'RASTREADOR', font=fonte(21, True), fill=(28, 30, 36))
d.text((566, 366), 'instalado atras do painel', font=fonte(14), fill=(92, 96, 104))
d.ellipse([560, 416, 584, 440], fill=(60, 190, 120))
d.text((596, 419), 'alimentacao ligada', font=fonte(15), fill=(170, 176, 186))
d.line([(520, 360), (470, 360)], fill=(190, 60, 60), width=5)
d.line([(520, 400), (470, 410)], fill=(40, 40, 44), width=5)
d.line([(700, 300), (700, 240)], fill=(120, 124, 134), width=4)

# A legenda: o que isto e, e o que isto NAO e.
d.text((60, 40), 'FOTO DE ENSAIO — desenho, nao fotografia', font=fonte(26, True), fill=(245, 246, 248))
d.text((60, 76), 'Empresa 66 (TESTE GERAL) · roteiro do ciclo completo', font=fonte(17), fill=(150, 155, 165))
d.text((60, 680), 'Numa instalacao de verdade, aqui estaria a foto do aparelho no veiculo do cliente —',
       font=fonte(17), fill=(150, 155, 165))
d.text((60, 708), 'e e ela que prova onde o rastreador ficou quando alguem reclamar meses depois.',
       font=fonte(17), fill=(150, 155, 165))

img.save('foto-da-instalacao.png', optimize=True)
print('escrito: foto-da-instalacao.png (%d bytes)' % os.path.getsize('foto-da-instalacao.png'))
