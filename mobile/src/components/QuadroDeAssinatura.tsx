/**
 * Quadro de assinatura do cliente, no aplicativo do tecnico.
 *
 * ─── O que havia antes ────────────────────────────────────────────────
 *
 * Um campo de texto pedindo "Nome completo do responsavel", gravado na coluna
 * `assinatura`. Nome digitado por quem esta segurando o celular do tecnico nao
 * prova nada — e a coluna tem 255 caracteres justamente porque nasceu para
 * caber um caminho de arquivo.
 *
 * ─── Como o desenho vira imagem ───────────────────────────────────────
 *
 * `react-native-svg` desenha o traco enquanto o dedo anda, e nao sabe exportar
 * bitmap. Os pontos ja estao em memoria: a exportacao rasteriza as mesmas
 * coordenadas e encoda um PNG em JavaScript puro. Ver `lib/png.ts` — o
 * caminho comum seria mais uma biblioteca nativa so para fotografar uma View.
 */

import React, { useRef, useState } from 'react'
import { View, Text, StyleSheet, PanResponder, TouchableOpacity, LayoutChangeEvent } from 'react-native'
import Svg, { Path } from 'react-native-svg'
import { colors, radius, spacing } from '../theme'
import { paraCaminhoSvg, paraDataUrl, temTraco, type Ponto, type Traco } from '../lib/assinatura'

const ALTURA = 180
const ESPESSURA = 2

interface Props {
  /** Recebe o PNG pronto, como data URL. */
  onSalvar: (dataUrl: string) => Promise<void> | void
  salvando?: boolean
  jaAssinada?: boolean
}

export function QuadroDeAssinatura({ onSalvar, salvando = false, jaAssinada = false }: Props) {
  const [tracos, setTracos] = useState<Traco[]>([])
  const [largura, setLargura] = useState(0)

  // O traco em andamento vive num ref, e nao no estado: `onPanResponderMove`
  // dispara dezenas de vezes por segundo, e um setState por evento faz o
  // desenho engasgar no meio da assinatura.
  const emAndamento = useRef<Traco>([])

  const pan = useRef(
    PanResponder.create({
      onStartShouldSetPanResponder: () => true,
      onMoveShouldSetPanResponder: () => true,
      onPanResponderGrant: (e) => {
        emAndamento.current = [ponto(e.nativeEvent)]
        setTracos((anteriores) => [...anteriores, emAndamento.current])
      },
      onPanResponderMove: (e) => {
        emAndamento.current.push(ponto(e.nativeEvent))
        // Troca a referencia do ULTIMO traco para o React repintar; os
        // anteriores seguem sendo os mesmos objetos e nao sao redesenhados.
        setTracos((anteriores) => [...anteriores.slice(0, -1), [...emAndamento.current]])
      },
      onPanResponderRelease: () => { emAndamento.current = [] },
      onPanResponderTerminate: () => { emAndamento.current = [] },
    })
  ).current

  function medir(e: LayoutChangeEvent) { setLargura(e.nativeEvent.layout.width) }

  function limpar() {
    emAndamento.current = []
    setTracos([])
  }

  async function salvar() {
    if (!temTraco(tracos) || !largura) return
    await onSalvar(paraDataUrl(tracos, largura, ALTURA, ESPESSURA))
  }

  const assinou = temTraco(tracos)

  return (
    <View>
      <View
        style={styles.quadro}
        onLayout={medir}
        {...pan.panHandlers}
      >
        {largura > 0 && (
          <Svg width={largura} height={ALTURA}>
            {tracos.map((t, i) => (
              <Path
                key={i}
                d={paraCaminhoSvg(t)}
                stroke="#111"
                strokeWidth={ESPESSURA}
                strokeLinecap="round"
                strokeLinejoin="round"
                fill="none"
              />
            ))}
          </Svg>
        )}
        {!assinou && (
          <Text style={styles.dica} pointerEvents="none">
            {jaAssinada ? 'Assinada. Desenhe de novo para substituir.' : 'Peça ao cliente para assinar aqui'}
          </Text>
        )}
      </View>

      <View style={styles.acoes}>
        <TouchableOpacity
          onPress={salvar}
          disabled={!assinou || salvando}
          style={[styles.btn, { backgroundColor: assinou && !salvando ? colors.blue : colors.separator }]}
        >
          <Text style={styles.btnTexto}>
            {salvando ? 'Enviando...' : jaAssinada ? 'Substituir assinatura' : 'Salvar assinatura'}
          </Text>
        </TouchableOpacity>
        <TouchableOpacity onPress={limpar} disabled={!assinou} style={[styles.btn, styles.btnClaro]}>
          <Text style={[styles.btnTexto, { color: colors.text }]}>Limpar</Text>
        </TouchableOpacity>
      </View>
    </View>
  )
}

function ponto(e: { locationX: number; locationY: number }): Ponto {
  return { x: e.locationX, y: e.locationY }
}

const styles = StyleSheet.create({
  // Fundo BRANCO, e nao a cor do tema: o PNG gravado tem fundo branco, e o
  // quadro precisa mostrar o que sera gravado.
  quadro: {
    height: ALTURA,
    backgroundColor: '#FFFFFF',
    borderRadius: radius.md,
    borderWidth: 1,
    borderColor: colors.separator,
    borderStyle: 'dashed',
    overflow: 'hidden',
    justifyContent: 'center',
  },
  dica: {
    position: 'absolute',
    alignSelf: 'center',
    color: colors.textTertiary,
    fontSize: 13,
  },
  acoes: { flexDirection: 'row', gap: spacing.sm, marginTop: spacing.sm },
  btn: {
    paddingHorizontal: spacing.md,
    paddingVertical: spacing.sm,
    borderRadius: radius.md,
  },
  btnClaro: { backgroundColor: colors.bg },
  btnTexto: { color: '#FFF', fontSize: 14, fontWeight: '600' },
})
