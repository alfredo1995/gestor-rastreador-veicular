/**
 * "O rastreador esta transmitindo?" — no celular do tecnico.
 *
 * ─── O buraco que isto tapa ───────────────────────────────────────────
 *
 * O servidor responde essa pergunta desde 25/09/2026 e o painel a faz desde
 * entao. O APLICATIVO nao: ele fazia check-list, fotos e assinatura, e nao
 * havia uma linha em `mobile/src/` chamando `/transmissao`. Quem instalasse
 * pelo celular — que e o caminho natural de quem esta em campo — montava o
 * conjunto, colhia a assinatura e ia embora sem nunca perguntar se o
 * equipamento que acabou de instalar estava vivo.
 *
 * Conferir custa uma chamada, com o tecnico ainda ao lado do carro. Depois,
 * custa uma segunda visita — e a primeira pessoa a descobrir o aparelho mudo e
 * o cliente, dias depois, abrindo o mapa vazio com a fatura ja emitida.
 *
 * ─── O que este arquivo NAO decide ────────────────────────────────────
 *
 * Cor, rotulo e frase saem de `lib/transmissao.ts`, que e TypeScript puro e
 * tem guarda na suite do backend (`transmissao-no-app.test.ts`). Aqui fica so
 * o desenho: o aplicativo nao tem suite propria, entao regra que mora dentro
 * de um componente e regra sem prova nenhuma.
 */

import React, { useState } from 'react';
import { View, Text, StyleSheet, TouchableOpacity, ActivityIndicator, Linking } from 'react-native';
import {
  conferirTransmissao, type ResultadoDaTransmissao,
} from '../services/api';
import {
  VISUAL_DA_TRANSMISSAO, VISUAL_DO_LOCAL, textoDoLocal, corDaMoldura,
  estadoEmLinhas, coordenadaEmTexto,
} from '../lib/transmissao';
import { colors, radius, spacing } from '../theme';

interface Props {
  id: number | string;
  /** O ultimo resultado gravado, vindo do detalhe da ordem. */
  inicial: ResultadoDaTransmissao | null;
}

export function TesteDeTransmissao({ id, inicial }: Props) {
  const [resultado, setResultado] = useState<ResultadoDaTransmissao | null>(inicial);
  const [conferindo, setConferindo] = useState(false);

  async function conferir() {
    setConferindo(true);
    try {
      setResultado(await conferirTransmissao(id));
    } catch (e: unknown) {
      // A rota responde 200 mesmo com o rastreador mudo, entao chegar aqui e
      // a rede do celular ou a sessao — e NAO um veredito sobre o
      // equipamento. Escrever "nao transmite" neste ponto seria inventar uma
      // medicao que nao houve, e mandar o tecnico desmontar o painel do carro
      // por causa de um 4G ruim de subsolo de oficina.
      const err = e as { response?: { data?: { message?: string } } };
      setResultado({
        status: 'plataforma_indisponivel',
        transmitindo: null,
        mensagem: err.response?.data?.message
          ?? 'Não foi possível conferir agora. Isto não diz nada sobre o rastreador — tente de novo.',
        medido_em: new Date().toISOString(),
      });
    } finally {
      setConferindo(false);
    }
  }

  const visual = resultado ? VISUAL_DA_TRANSMISSAO[resultado.status] : undefined;
  const moldura = corDaMoldura(resultado?.status, resultado?.local?.status);
  const visualDoLocal = resultado?.local
    ? VISUAL_DO_LOCAL[resultado.local.status]
    : undefined;

  return (
    <View style={estilos.bloco}>
      <Text style={estilos.titulo}>O rastreador está transmitindo?</Text>
      <Text style={estilos.ajuda}>
        Confira depois de montar o conjunto, antes de sair do local. Também
        confere se a posição vem do local da instalação.
      </Text>

      <TouchableOpacity
        onPress={() => void conferir()}
        disabled={conferindo}
        style={[estilos.botao, conferindo && { opacity: 0.6 }]}
      >
        {conferindo
          ? <ActivityIndicator color={colors.blue} size="small" />
          : <Text style={estilos.botaoTexto}>Conferir agora</Text>}
      </TouchableOpacity>

      {resultado && visual && (
        <View style={[
          estilos.quadro,
          // A moldura segue o PIOR dos dois vereditos: verde com um aviso
          // vermelho pequeno dentro e lido como "aprovado" por quem esta com
          // pressa, no sol, ao lado do veiculo.
          { borderColor: moldura ?? visual.cor, backgroundColor: `${moldura ?? visual.cor}14` },
        ]}>
          <View style={estilos.linhaDoTopo}>
            <View style={[estilos.bolinha, { backgroundColor: visual.cor }]} />
            <Text style={[estilos.rotulo, { color: visual.cor }]}>{visual.rotulo}</Text>
            {!!resultado.medido_em && (
              <Text style={estilos.quando}>{horaCurta(resultado.medido_em)}</Text>
            )}
          </View>

          <Text style={estilos.mensagem}>{resultado.mensagem}</Text>

          {/* As tres linhas de estado e a localizacao so aparecem quando a
              plataforma foi de fato consultada. Mostra-las nos estados que
              param antes ("falta montar", "modo manual") encheria a tela de
              "Nao informado" que nao informa nada sobre o aparelho — informa
              que a pergunta nem chegou a ser feita, e isso a mensagem de cima
              ja disse. */}
          {!!resultado.id_na_plataforma && (
            <View style={estilos.estado}>
              {estadoEmLinhas(resultado).map((l) => (
                <View key={l.rotulo} style={estilos.linhaDeEstado}>
                  <Text style={estilos.rotuloDeEstado}>{l.rotulo}</Text>
                  <Text style={[
                    estilos.valorDeEstado,
                    { color: l.cor },
                    l.atencao && { fontWeight: '700' },
                  ]}>{l.valor}</Text>
                </View>
              ))}

              {!!resultado.localizacao && (
                <View style={estilos.localizacao}>
                  <Text style={estilos.rotuloDeEstado}>Localização</Text>
                  {!!resultado.localizacao.endereco && (
                    <Text style={estilos.endereco}>{resultado.localizacao.endereco}</Text>
                  )}
                  <Text style={estilos.coordenada}>
                    {coordenadaEmTexto(resultado.localizacao)}
                    {resultado.localizacao.precisao_m !== null
                      ? `  ·  ±${resultado.localizacao.precisao_m} m` : ''}
                    {resultado.localizacao.velocidade_kmh !== null
                      ? `  ·  ${resultado.localizacao.velocidade_kmh} km/h` : ''}
                  </Text>
                  <TouchableOpacity
                    onPress={() => void Linking.openURL(
                      // O mapa recebe a coordenada com PONTO decimal, sempre:
                      // `toFixed` do celular nao muda por idioma, mas a virgula
                      // que a tela mostra quebraria a URL.
                      `https://maps.google.com/?q=${resultado.localizacao!.latitude},${resultado.localizacao!.longitude}`
                    )}
                    style={estilos.botaoDoMapa}
                  >
                    <Text style={estilos.botaoTexto}>Abrir no mapa</Text>
                  </TouchableOpacity>
                </View>
              )}
            </View>
          )}

          {/* `nao_medido` nao vira quadro: sem posicao na plataforma nao ha o
              que comparar, e a linha de cima ja explicou. Ver LOCAL_SEM_QUADRO. */}
          {visualDoLocal && (
            <View style={estilos.blocoDoLocal}>
              <View style={[estilos.bolinha, { backgroundColor: visualDoLocal.cor, marginTop: 4 }]} />
              <View style={{ flex: 1 }}>
                <Text style={[estilos.rotuloDoLocal, { color: visualDoLocal.cor }]}>
                  {visualDoLocal.rotulo}
                </Text>
                <Text style={estilos.textoDoLocal}>{textoDoLocal(resultado.local)}</Text>
              </View>
            </View>
          )}
        </View>
      )}
    </View>
  );
}

/**
 * "29/09 17:01" — data e hora curtas.
 *
 * Nao usa `toLocaleString` com opcoes: no Android o motor JS do React Native
 * pode vir sem os dados de internacionalizacao completos, e o carimbo sai
 * como uma data em ingles no meio de uma tela em portugues.
 */
function horaCurta(iso: string): string {
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return '';
  const dois = (n: number) => String(n).padStart(2, '0');
  return `${dois(d.getDate())}/${dois(d.getMonth() + 1)} ${dois(d.getHours())}:${dois(d.getMinutes())}`;
}

const estilos = StyleSheet.create({
  bloco: {
    marginTop: spacing.md,
    paddingTop: spacing.md,
    borderTopWidth: StyleSheet.hairlineWidth,
    borderTopColor: colors.separator,
  },
  titulo: { color: colors.text, fontSize: 14, fontWeight: '600' },
  ajuda: { color: colors.textSecondary, fontSize: 12, marginTop: 2, lineHeight: 17 },

  botao: {
    alignSelf: 'flex-start',
    marginTop: spacing.sm,
    // 44pt de altura minima: e o alvo de toque do iOS HIG, e esta tela e usada
    // com luva de trabalho.
    minHeight: 44,
    minWidth: 140,
    alignItems: 'center',
    justifyContent: 'center',
    paddingHorizontal: spacing.md,
    borderRadius: radius.md,
    backgroundColor: colors.blue + '18',
  },
  botaoTexto: { color: colors.blue, fontSize: 14, fontWeight: '600' },

  quadro: {
    marginTop: spacing.md,
    padding: spacing.md,
    borderRadius: radius.md,
    borderWidth: 1,
  },
  linhaDoTopo: { flexDirection: 'row', alignItems: 'center', gap: spacing.sm },
  bolinha: { width: 10, height: 10, borderRadius: 5 },
  rotulo: { fontSize: 13, fontWeight: '700', flex: 1 },
  quando: { color: colors.textTertiary, fontSize: 11, fontVariant: ['tabular-nums'] },
  mensagem: { color: colors.text, fontSize: 13, marginTop: spacing.sm, lineHeight: 19 },

  estado: {
    marginTop: spacing.sm,
    paddingTop: spacing.sm,
    borderTopWidth: StyleSheet.hairlineWidth,
    borderTopColor: colors.separator,
    gap: 2,
  },
  linhaDeEstado: {
    flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between',
    paddingVertical: 3,
  },
  rotuloDeEstado: {
    color: colors.textSecondary, fontSize: 11, fontWeight: '700',
    textTransform: 'uppercase', letterSpacing: 0.4,
  },
  valorDeEstado: { fontSize: 13, fontWeight: '600' },

  localizacao: { marginTop: spacing.sm },
  endereco: { color: colors.text, fontSize: 13, marginTop: 2, lineHeight: 18 },
  coordenada: {
    color: colors.textSecondary, fontSize: 12, marginTop: 2,
    fontVariant: ['tabular-nums'],
  },
  botaoDoMapa: {
    alignSelf: 'flex-start', marginTop: spacing.sm,
    minHeight: 44, minWidth: 140,
    alignItems: 'center', justifyContent: 'center',
    paddingHorizontal: spacing.md, borderRadius: radius.md,
    backgroundColor: colors.blue + '18',
  },

  blocoDoLocal: {
    flexDirection: 'row',
    gap: spacing.sm,
    marginTop: spacing.sm,
    paddingTop: spacing.sm,
    borderTopWidth: StyleSheet.hairlineWidth,
    borderTopColor: colors.separator,
  },
  rotuloDoLocal: { fontSize: 12, fontWeight: '700' },
  textoDoLocal: { color: colors.text, fontSize: 12, marginTop: 2, lineHeight: 17 },
});
