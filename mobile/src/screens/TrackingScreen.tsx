// Mapa / Posicoes — a lista de onde cada veiculo estava na ultima posicao.
//
// ─── Por que esta tela saiu de `placeholders.tsx` ─────────────────────
// Ela era um placeholder que dizia "Total dispositivos: 12" e oferecia um
// botao para abrir o painel web. Numa tela de rastreamento isso e quase nada:
// quem abre o app no celular quer saber de UM carro — onde esta, se o motor
// esta ligado, se esta bloqueado —, e um numero total nao responde nenhuma
// das tres.
//
// O mapa continua fora (depende de `react-native-maps`, que o app nao tem), e
// o botao para o painel web segue aqui por causa disso. O que mudou e que a
// lista agora responde sozinha o que da para responder sem mapa.
//
// ─── Os chips sao os MESMOS do painel, de proposito ───────────────────
// Chave para a ignicao, cadeado para o bloqueio, nas mesmas cores e com os
// mesmos tres estados. Quem opera olha as duas telas no mesmo dia, e um
// desenho que muda de significado entre elas custa mais caro que desenho
// nenhum. Ver `frontend/src/pages/Tracking.jsx` — se um lado mudar, o outro
// muda junto.

import React from 'react';
import { ScrollView, View, Text, StyleSheet, RefreshControl, Linking, TouchableOpacity } from 'react-native';
import Svg, { Path, Circle } from 'react-native-svg';
import { Header } from '../components/Header';
import { Screen } from '../components/Screen';
import { LoadingState, ErrorState, EmptyState } from '../components/States';
import { getTrackingPositions, type TrackingPosition } from '../services/api';
import { WEB_URL } from '../config';
import { colors, radius, spacing } from '../theme';

/* ── Chave e cadeado ──────────────────────────────────────────────────
 * Os mesmos tracos do painel (`IconeChave`, `IconeCadeado*`), redesenhados
 * aqui porque o app nao compartilha codigo com o frontend web. Copia
 * consciente: sao seis linhas de path, e um pacote compartilhado so para elas
 * custaria mais do que mante-las iguais a vista. */
const Icone = ({ cor, children }: { cor: string; children: React.ReactNode }) => (
  <Svg width={15} height={15} viewBox="0 0 24 24" fill="none" stroke={cor}
    strokeWidth={2} strokeLinecap="round" strokeLinejoin="round">{children}</Svg>
);
const IconeChave = ({ cor }: { cor: string }) => (
  <Icone cor={cor}><Circle cx={7.5} cy={15.5} r={4.5} /><Path d="M10.7 12.3 21 2" /><Path d="m17 6 3 3" /></Icone>
);
/* Cadeado e EMOJI, e nao SVG - ver o mesmo bloco em
 * `frontend/src/pages/Tracking.jsx`. Em resumo: o que distingue cadeado aberto
 * de fechado e o ARCO, e no tamanho real do icone ele cabe em um ou dois
 * pixels de traco. Duas versoes vetoriais foram tentadas e o dono viu as duas
 * iguais no celular. O emoji ja vem com a forma resolvida; a cor semantica
 * fica no texto do chip. */
const CadeadoFechado = () => <Text style={{ fontSize: 13 }}>{'\u{1F512}'}</Text>;
const CadeadoAberto = () => <Text style={{ fontSize: 13 }}>{'\u{1F513}'}</Text>;
function Chip({ texto, cor, children }: { texto: string; cor?: string; children?: React.ReactNode }) {
  return (
    <View style={styles.chip}>
      {children}
      <Text style={[styles.chipTexto, cor ? { color: cor } : null]}>{texto}</Text>
    </View>
  );
}

/**
 * Quando a posicao chegou, por extenso.
 *
 * O cartao do painel mostra as duas coisas: "ha 3 min" diz se o dado esta
 * fresco, a data diz DE QUANDO ele e — e e a segunda que se confere contra o
 * que o cliente conta por telefone. Aqui so cabe uma, e a escolhida e a data:
 * no celular, a pessoa costuma estar justamente nessa conversa.
 */
function quando(iso?: string | null): string | null {
  if (!iso) return null;
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return null;
  return d.toLocaleString('pt-BR', {
    day: '2-digit', month: '2-digit', year: 'numeric', hour: '2-digit', minute: '2-digit',
  });
}

/** A cor da borda: o estado de relance, sem precisar ler os chips. */
function corDoEstado(p: TrackingPosition): string {
  if (p.ignicao !== 1) return colors.textTertiary;
  return (p.velocidade ?? 0) > 0 ? colors.green : colors.orange;
}

function CartaoDoVeiculo({ p }: { p: TrackingPosition }) {
  const bloqueado = p.bloqueio === 1;
  const semBloqueio = p.bloqueio == null;
  const corBloqueio = bloqueado ? colors.red : colors.textTertiary;
  const lat = Number(p.latitude);
  const lng = Number(p.longitude);
  const temCoords = Number.isFinite(lat) && Number.isFinite(lng) && !(lat === 0 && lng === 0);
  const data = quando(p.data_hora);

  return (
    <View style={[styles.cartao, { borderLeftColor: corDoEstado(p) }]}>
      <Text style={styles.placa}>{p.placa || 'Sem placa'}</Text>

      <Text style={styles.modelo} numberOfLines={1}>
        {(p.veiculo_modelo || 'Modelo nao informado').toUpperCase()}
        {p.client_nome ? ` · ${p.client_nome}` : ''}
      </Text>

      <Text style={styles.endereco} numberOfLines={2}>
        {p.endereco || (temCoords ? `${lat.toFixed(5)}, ${lng.toFixed(5)}` : 'sem localizacao')}
      </Text>

      <View style={styles.chips}>
        <Chip
          texto={p.ignicao == null ? 'Ignicao —' : (p.ignicao === 1 ? 'Ignicao ligada' : 'Ignicao desligada')}
          cor={p.ignicao === 1 ? colors.blue : colors.textTertiary}
        >
          <IconeChave cor={p.ignicao === 1 ? colors.blue : colors.textTertiary} />
        </Chip>

        <Chip texto={`${p.velocidade ?? 0} km/h`} />

        <Chip
          texto={semBloqueio ? 'Bloqueio —' : (bloqueado ? 'Bloqueado' : 'Desbloqueado')}
          cor={corBloqueio}
        >
          {bloqueado ? <CadeadoFechado /> : <CadeadoAberto />}
        </Chip>
      </View>

      {data ? <Text style={styles.quando}>Ultima posicao: {data}</Text> : null}
    </View>
  );
}

export function TrackingScreen() {
  const [dados, setDados] = React.useState<TrackingPosition[]>([]);
  const [carregando, setCarregando] = React.useState(true);
  const [erro, setErro] = React.useState<string | null>(null);
  const [atualizando, setAtualizando] = React.useState(false);

  const carregar = React.useCallback(async () => {
    try { setDados(await getTrackingPositions()); setErro(null); }
    catch (e: any) { setErro(e?.response?.data?.message ?? e?.message ?? 'Nao foi possivel buscar as posicoes.'); }
    finally { setCarregando(false); setAtualizando(false); }
  }, []);

  React.useEffect(() => { void carregar(); }, [carregar]);

  return (
    <Screen>
      <Header title="Mapa / Posicoes" leadingType="menu" />
      <ScrollView
        contentContainerStyle={styles.lista}
        refreshControl={
          <RefreshControl
            refreshing={atualizando}
            onRefresh={() => { setAtualizando(true); void carregar(); }}
            tintColor={colors.blue}
          />
        }
      >
        {carregando ? <LoadingState /> : erro ? <ErrorState message={erro} /> : (
          dados.length === 0 ? (
            <EmptyState
              icone={'\u{1F4CD}'}
              title="Nenhuma posicao recebida"
              description="As posicoes chegam da plataforma de rastreamento. Em empresa que opera em modo manual, esta lista fica vazia."
            />
          ) : (
            <>
              {dados.map((p, i) => <CartaoDoVeiculo key={String(p.vehicle_id ?? i)} p={p} />)}

              {/* O mapa continua no painel: o app nao tem `react-native-maps`,
                  e prometer um mapa que nao existe e pior que indicar onde ele
                  esta. Ver o topo deste arquivo. */}
              <TouchableOpacity
                onPress={() => Linking.openURL(`${WEB_URL}/tracking`)}
                activeOpacity={0.7}
                style={styles.webBtn}
              >
                <Text style={styles.webBtnText}>Ver no mapa (painel web)</Text>
              </TouchableOpacity>
            </>
          )
        )}
      </ScrollView>
    </Screen>
  );
}

const styles = StyleSheet.create({
  lista: { padding: spacing.lg, gap: spacing.md },
  cartao: {
    backgroundColor: colors.surface,
    borderRadius: radius.lg,
    borderLeftWidth: 4,
    padding: spacing.md,
    gap: 6,
  },
  placa: { fontSize: 17, fontWeight: '700', color: colors.text },
  modelo: { fontSize: 13, color: colors.textSecondary },
  endereco: { fontSize: 13, color: colors.text },
  chips: { flexDirection: 'row', flexWrap: 'wrap', gap: 6 },
  chip: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 5,
    paddingVertical: 3,
    paddingHorizontal: 9,
    borderRadius: radius.pill,
    backgroundColor: colors.surfaceSecondary,
  },
  chipTexto: { fontSize: 12, fontWeight: '600', color: colors.textTertiary },
  quando: { fontSize: 12, color: colors.textTertiary },
  webBtn: {
    marginTop: spacing.sm,
    backgroundColor: colors.blue,
    borderRadius: radius.md,
    paddingVertical: spacing.md,
    alignItems: 'center',
  },
  webBtnText: { color: '#fff', fontWeight: '600', fontSize: 15 },
});
