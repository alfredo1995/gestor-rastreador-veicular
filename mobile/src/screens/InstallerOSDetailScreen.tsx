// Detalhe da OS (perfil instalador) - dados do cliente, veiculo,
// checklist + acoes Iniciar e Concluir.

import React, { useCallback, useEffect, useState } from 'react';
import {
  View, Text, StyleSheet, ScrollView, TouchableOpacity, Linking,
  ActivityIndicator, TextInput, Alert,
} from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';
import { useRoute, useNavigation } from '@react-navigation/native';
import * as ImagePicker from 'expo-image-picker';
import {
  getMyAgenda, startServiceOrder, finishServiceOrder, AgendaItem,
  getChecklistModelo, saveChecklist, getPendencias, ESTADO, MOMENTO,
  enviarFotoDaOS, listarFotosDaOS, removerFotoDaOS, registrarAssinaturaDaOS,
  lerDetalheDaOS,
  type ItemDeChecklist, type FotoDaOS, type MomentoDoChecklist,
  type ResultadoDaTransmissao,
} from '../services/api';
import { QuadroDeAssinatura } from '../components/QuadroDeAssinatura';
import { TesteDeTransmissao } from '../components/TesteDeTransmissao';
import { colors, radius, spacing } from '../theme';

const todayISO = () => new Date().toISOString().slice(0, 10);

const STATUS_COLOR: Record<string, string> = {
  aberta: colors.cyan,
  agendada: colors.indigo,
  em_andamento: colors.orange,
  aguardando_peca: colors.yellow,
  concluida: colors.green,
  cancelada: colors.textTertiary,
};

/**
 * Os tres estados de cada item do check-list.
 *
 * "Nao se aplica" nao e enfeite: uma moto sem reboque nao tem seta de reboque,
 * e marcar isso como defeito enche o comprovante de avaria que nao existe.
 * Marcar como "funciona" seria pior — seria mentira.
 */
const ESTADOS: Array<{ valor: number; rotulo: string; cor: string }> = [
  { valor: ESTADO.FUNCIONA, rotulo: 'OK', cor: colors.green },
  { valor: ESTADO.NAO_FUNCIONA, rotulo: 'Falha', cor: colors.red },
  { valor: ESTADO.NAO_SE_APLICA, rotulo: 'N/A', cor: colors.textTertiary },
];

export function InstallerOSDetailScreen() {
  const route = useRoute<any>();
  const nav = useNavigation<any>();
  const id = route.params?.id;

  const [os, setOs] = useState<AgendaItem | null>(null);
  const [loading, setLoading] = useState(true);
  const [busy, setBusy] = useState(false);
  const [observacoes, setObservacoes] = useState('');
  const [assinaturaNome, setAssinaturaNome] = useState('');

  const [forma, setForma] = useState<'carro' | 'moto'>('carro');
  const [itens, setItens] = useState<ItemDeChecklist[]>([]);
  /**
   * Respostas POR PASSAGEM. ANTES e a vistoria de chegada (avaria
   * preexistente, defende o instalador); DEPOIS e a de saida, e e a unica
   * prova de que a instalacao nao quebrou nada.
   */
  const [porMomento, setPorMomento] = useState<Record<string, Record<string, number>>>(
    { antes: {}, depois: {} }
  );
  const [momento, setMomento] = useState<MomentoDoChecklist>(MOMENTO.ANTES);
  const [salvandoLista, setSalvandoLista] = useState(false);

  const respostas = porMomento[momento] ?? {};
  const setRespostas = (
    fn: Record<string, number> | ((p: Record<string, number>) => Record<string, number>)
  ) => setPorMomento((p) => ({
    ...p, [momento]: typeof fn === 'function' ? fn(p[momento] ?? {}) : fn,
  }));

  const [fotos, setFotos] = useState<FotoDaOS[]>([]);
  const [enviandoFoto, setEnviandoFoto] = useState(false);
  const [assinando, setAssinando] = useState(false);
  const [assinada, setAssinada] = useState(false);

  /**
   * O ultimo resultado GRAVADO da conferencia de transmissao.
   *
   * Carregado junto com as fotos, na mesma resposta: quem reabre a ordem
   * precisa ver o que ja foi medido, e nao um quadro em branco que convida a
   * gastar outra chamada na plataforma — no 3G de uma oficina, cada ida e
   * volta custa.
   */
  const [transmissao, setTransmissao] = useState<ResultadoDaTransmissao | null>(null);

  const carregarFotos = useCallback(async () => {
    try { setFotos(await listarFotosDaOS(id)); } catch { /* a tela serve sem a lista */ }
  }, [id]);

  /**
   * Camera ou galeria. A galeria fica porque instalacao em subsolo perde a
   * conexao: o tecnico fotografa antes e anexa quando o sinal volta.
   */
  async function anexarFoto(daCamera: boolean) {
    const permissao = daCamera
      ? await ImagePicker.requestCameraPermissionsAsync()
      : await ImagePicker.requestMediaLibraryPermissionsAsync();
    if (!permissao.granted) {
      Alert.alert('Permissão negada', daCamera
        ? 'Autorize o acesso à câmera nos ajustes do aparelho.'
        : 'Autorize o acesso às fotos nos ajustes do aparelho.');
      return;
    }
    const opcoes: ImagePicker.ImagePickerOptions = {
      mediaTypes: ['images'],
      // A rota recusa acima de 8 MB, e foto de celular passa disso. Reduzir
      // aqui evita o tecnico descobrir o limite depois de esperar o upload.
      quality: 0.6,
      allowsEditing: false,
    };
    const r = daCamera
      ? await ImagePicker.launchCameraAsync(opcoes)
      : await ImagePicker.launchImageLibraryAsync(opcoes);
    if (r.canceled || !r.assets?.length) return;

    const escolhida = r.assets[0]!;
    setEnviandoFoto(true);
    try {
      await enviarFotoDaOS(id, {
        uri: escolhida.uri,
        nome: escolhida.fileName ?? 'instalacao.jpg',
        tipo: escolhida.mimeType ?? 'image/jpeg',
      });
      await carregarFotos();
    } catch (e: unknown) {
      const err = e as { response?: { data?: { message?: string } } };
      Alert.alert('Erro', err.response?.data?.message ?? 'Falha ao enviar a foto.');
    } finally { setEnviandoFoto(false); }
  }

  async function apagarFoto(foto: FotoDaOS) {
    try {
      await removerFotoDaOS(id, foto.id);
      await carregarFotos();
    } catch (e: unknown) {
      const err = e as { response?: { data?: { message?: string } } };
      Alert.alert('Erro', err.response?.data?.message ?? 'Falha ao remover.');
    }
  }

  async function salvarAssinatura(dataUrl: string) {
    setAssinando(true);
    try {
      await registrarAssinaturaDaOS(id, dataUrl, assinaturaNome);
      setAssinada(true);
      Alert.alert('OK', 'Assinatura registrada.');
    } catch (e: unknown) {
      const err = e as { response?: { data?: { message?: string } } };
      Alert.alert('Erro', err.response?.data?.message ?? 'Falha ao registrar a assinatura.');
    } finally { setAssinando(false); }
  }

  const carregarModelo = useCallback(async (proximaForma?: 'carro' | 'moto') => {
    try {
      const m = await getChecklistModelo(id, proximaForma);
      setForma(m.forma);
      setItens(m.itens);
      // Trocar de modelo zera as respostas de proposito: as chaves de carro e
      // de moto sao diferentes, e aproveitar as antigas guardaria resposta de
      // item que o novo modelo nem tem. Zera AS DUAS passagens, pelo mesmo
      // motivo.
      setPorMomento({ antes: {}, depois: {} });
    } catch { /* sem modelo a tela ainda serve para o resto */ }
  }, [id]);

  const load = useCallback(async () => {
    setLoading(true);
    try {
      // Reusa /agenda/me e procura a OS pelo id (sem endpoint /agenda/os/:id especifico)
      const r = await getMyAgenda(todayISO());
      let found = r.items.find((x) => Number(x.id) === Number(id)) ?? null;
      if (!found) {
        // Fallback: tenta amanha
        const tom = new Date(); tom.setDate(tom.getDate() + 1);
        const tomIso = tom.toISOString().slice(0, 10);
        const r2 = await getMyAgenda(tomIso);
        found = r2.items.find((x) => Number(x.id) === Number(id)) ?? null;
      }
      setOs(found);
      if (found) setObservacoes(found.observacoes ?? '');
      await carregarModelo();
      // Fotos e transmissao saem da MESMA resposta: sao dois campos de
      // `GET /service-orders/:id`, e pedir duas vezes seria uma ida e volta a
      // mais na conexao de campo. (Por isso aqui nao se chama `carregarFotos`,
      // que continua de pe para o refresh depois de anexar ou remover foto.)
      try {
        const d = await lerDetalheDaOS(id);
        setFotos(d.photos);
        setTransmissao(d.transmissao);
      } catch { /* a tela serve sem o historico */ }
    } finally { setLoading(false); }
  }, [id, carregarModelo]);

  useEffect(() => { void load(); }, [load]);

  const respondidos = itens.filter((i) => respostas[i.chave] !== undefined).length;

  async function salvarChecklist(): Promise<boolean> {
    if (!itens.length) return true;
    const lista = itens
      .filter((i) => respostas[i.chave] !== undefined)
      .map((i) => ({ chave: i.chave, status: respostas[i.chave]! }));
    if (!lista.length) return true;
    setSalvandoLista(true);
    try {
      await saveChecklist(id, forma, lista, momento);
      return true;
    } catch (e: unknown) {
      const err = e as { response?: { data?: { message?: string } } };
      Alert.alert('Erro', err.response?.data?.message ?? 'Falha ao salvar o checklist.');
      return false;
    } finally { setSalvandoLista(false); }
  }

  async function handleStart() {
    if (!os) return;
    setBusy(true);
    try {
      await startServiceOrder(os.id);
      Alert.alert('OK', 'OS iniciada.');
      await load();
    } catch (e: unknown) {
      const err = e as { response?: { data?: { message?: string } } };
      Alert.alert('Erro', err.response?.data?.message ?? 'Falha ao iniciar.');
    } finally { setBusy(false); }
  }

  async function handleFinish() {
    if (!os) return;
    setBusy(true);
    try {
      // O check-list vai ANTES da conclusao. Antes ele nao ia nunca: o
      // aplicativo contava os itens pendentes, avisava, e mandava so observacao
      // e assinatura — o que o tecnico marcou morria no aparelho.
      if (!(await salvarChecklist())) return;

      // Quem decide o que falta e o servidor, com as regras da EMPRESA. O
      // aplicativo perguntava por conta propria e deixava passar com "Concluir
      // mesmo assim?", que e o contrario de uma exigencia.
      const { pode_concluir, pendencias } = await getPendencias(os.id);
      if (!pode_concluir) {
        Alert.alert('Falta concluir', pendencias.map((p) => `• ${p.mensagem}`).join('\n'));
        return;
      }

      await finishServiceOrder(os.id, { observacoes, assinatura_nome: assinaturaNome || undefined });
      Alert.alert('OK', 'OS concluída com sucesso.', [
        { text: 'OK', onPress: () => nav.goBack() },
      ]);
    } catch (e: unknown) {
      const err = e as { response?: { data?: { message?: string } } };
      Alert.alert('Erro', err.response?.data?.message ?? 'Falha ao concluir.');
    } finally { setBusy(false); }
  }

  if (loading) {
    return (
      <SafeAreaView style={{ flex: 1, backgroundColor: colors.bg, alignItems: 'center', justifyContent: 'center' }}>
        <ActivityIndicator color={colors.blue} />
      </SafeAreaView>
    );
  }

  if (!os) {
    return (
      <SafeAreaView style={{ flex: 1, backgroundColor: colors.bg }} edges={['top']}>
        <View style={styles.header}>
          <TouchableOpacity onPress={() => nav.goBack()}>
            <Text style={styles.back}>← Voltar</Text>
          </TouchableOpacity>
        </View>
        <Text style={{ padding: spacing.lg, color: colors.textTertiary }}>OS não encontrada.</Text>
      </SafeAreaView>
    );
  }

  const c = STATUS_COLOR[os.status] ?? colors.cyan;
  const podeIniciar = os.status === 'agendada' || os.status === 'aberta';
  const podeConcluir = os.status === 'em_andamento';

  return (
    <SafeAreaView style={{ flex: 1, backgroundColor: colors.bg }} edges={['top']}>
      <View style={styles.header}>
        <TouchableOpacity onPress={() => nav.goBack()}>
          <Text style={styles.back}>← Voltar</Text>
        </TouchableOpacity>
        <Text style={styles.headerTitle}>{os.numero_os ?? `OS #${os.id}`}</Text>
        <View style={[styles.statusPill, { backgroundColor: `${c}1A` }]}>
          <Text style={[styles.statusText, { color: c }]}>{os.status?.replace(/_/g, ' ').toUpperCase()}</Text>
        </View>
      </View>

      <ScrollView contentContainerStyle={styles.scroll}>
        {/* Hora + tipo */}
        <View style={[styles.card, { flexDirection: 'row', alignItems: 'center', gap: spacing.md }]}>
          <View style={styles.timeBadge}>
            <Text style={styles.timeText}>{os.hora_agendada || '--:--'}</Text>
          </View>
          <View style={{ flex: 1 }}>
            <Text style={styles.tipo}>{String(os.tipo_servico ?? '-').replace(/_/g, ' ').toUpperCase()}</Text>
            <Text style={styles.valor}>R$ {Number(os.valor ?? 0).toFixed(2)}</Text>
          </View>
        </View>

        {/* Cliente */}
        <View style={styles.card}>
          <Text style={styles.cardLabel}>Cliente</Text>
          <Text style={styles.cardTitle}>{os.client_nome ?? '-'}</Text>
          {os.client_telefone && (
            <View style={{ flexDirection: 'row', gap: spacing.sm, marginTop: spacing.sm }}>
              <TouchableOpacity onPress={() => Linking.openURL(`tel:${String(os.client_telefone).replace(/\D/g, '')}`)} style={styles.actionBtn}>
                <Text style={styles.actionBtnText}>Ligar</Text>
              </TouchableOpacity>
              <TouchableOpacity
                onPress={() => Linking.openURL(`https://wa.me/55${String(os.client_telefone).replace(/\D/g, '').replace(/^55/, '')}`)}
                style={[styles.actionBtn, { backgroundColor: colors.green }]}>
                <Text style={styles.actionBtnText}>WhatsApp</Text>
              </TouchableOpacity>
            </View>
          )}
        </View>

        {/* Veiculo + Endereco */}
        <View style={styles.card}>
          {os.vehicle_placa && (
            <>
              <Text style={styles.cardLabel}>Veículo</Text>
              <Text style={styles.cardTitle}>{os.vehicle_placa}</Text>
            </>
          )}
          {os.endereco && (
            <>
              <Text style={[styles.cardLabel, { marginTop: spacing.md }]}>Endereço</Text>
              <Text style={styles.cardText}>{os.endereco}</Text>
              <TouchableOpacity
                onPress={() => Linking.openURL(`https://maps.google.com/?q=${encodeURIComponent(os.endereco ?? '')}`)}
                style={[styles.actionBtn, { marginTop: spacing.sm, alignSelf: 'flex-start' }]}>
                <Text style={styles.actionBtnText}>Abrir no Maps</Text>
              </TouchableOpacity>
            </>
          )}
        </View>

        {/* Descricao */}
        {os.descricao_problema && (
          <View style={styles.card}>
            <Text style={styles.cardLabel}>Descrição do Serviço</Text>
            <Text style={styles.cardText}>{os.descricao_problema}</Text>
          </View>
        )}

        {/* Checklist */}
        <View style={styles.card}>
          <Text style={styles.cardLabel}>Checklist da Instalação</Text>

          {/* A PASSAGEM vem primeiro e ocupa a largura toda: e a escolha que
              muda o significado de tudo abaixo, e responder a lista achando
              que esta no antes quando esta no depois e o erro caro desta tela. */}
          <View style={styles.momentoRow}>
            {([MOMENTO.ANTES, MOMENTO.DEPOIS] as const).map((m) => {
              const ativo = momento === m;
              const preenchidos = Object.keys(porMomento[m] ?? {}).length;
              return (
                <TouchableOpacity key={m} onPress={() => setMomento(m)}
                  style={[styles.momentoBtn, ativo && styles.momentoBtnAtivo]}>
                  <Text style={[styles.momentoText, ativo && styles.momentoTextAtivo]}>
                    {m === MOMENTO.DEPOIS ? 'Depois' : 'Antes'}
                    {preenchidos > 0 ? ` · ${preenchidos}` : ''}
                  </Text>
                </TouchableOpacity>
              );
            })}
          </View>
          <Text style={styles.momentoAjuda}>
            {momento === MOMENTO.DEPOIS
              ? 'O que continua funcionando quando saí'
              : 'O que já estava quebrado quando cheguei'}
          </Text>

          <View style={styles.formaRow}>
            {(['carro', 'moto'] as const).map((f) => (
              <TouchableOpacity key={f}
                onPress={() => { if (f !== forma) void carregarModelo(f); }}
                style={[styles.formaBtn, forma === f && styles.formaBtnAtivo]}>
                <Text style={[styles.formaText, forma === f && styles.formaTextAtivo]}>
                  {f === 'carro' ? 'Carro' : 'Moto'}
                </Text>
              </TouchableOpacity>
            ))}
          </View>

          {itens.map((item, i) => {
            const anterior = i > 0 ? itens[i - 1]!.grupo : null;
            const marcado = respostas[item.chave];
            return (
              <View key={item.chave}>
                {item.grupo !== anterior && (
                  <Text style={styles.grupo}>{item.grupo}</Text>
                )}
                <View style={styles.checkRow}>
                  <Text style={styles.checkText}>{item.rotulo}</Text>
                  <View style={styles.estadoRow}>
                    {ESTADOS.map((e) => (
                      <TouchableOpacity key={e.valor}
                        onPress={() => setRespostas((p) => ({ ...p, [item.chave]: e.valor }))}
                        style={[
                          styles.estadoBtn,
                          marcado === e.valor && { backgroundColor: e.cor, borderColor: e.cor },
                        ]}>
                        <Text style={[
                          styles.estadoText,
                          marcado === e.valor && { color: '#FFF' },
                        ]}>{e.rotulo}</Text>
                      </TouchableOpacity>
                    ))}
                  </View>
                </View>
              </View>
            );
          })}

          <Text style={styles.checkProgress}>
            {respondidos} de {itens.length} respondidos
          </Text>
          {itens.length > 0 && (
            <TouchableOpacity onPress={() => void salvarChecklist()} disabled={salvandoLista}
              style={[styles.actionBtn, { alignSelf: 'flex-start', marginTop: spacing.sm }]}>
              <Text style={styles.actionBtnText}>
                {salvandoLista
                  ? 'Salvando...'
                  : `Salvar check-list ${momento === MOMENTO.DEPOIS ? 'DEPOIS' : 'ANTES'}`}
              </Text>
            </TouchableOpacity>
          )}

          {/* O unico item da conferencia que a MAQUINA responde, e por isso ele
              fica no FIM do bloco e nao no meio da lista: so faz sentido depois
              que o conjunto foi montado, e perguntar antes disso responde
              sempre "falta montar". Mesma posicao que no painel. */}
          <TesteDeTransmissao id={id} inicial={transmissao} />
        </View>

        {/* Observacoes */}
        <View style={styles.card}>
          <Text style={styles.cardLabel}>Observações</Text>
          <TextInput
            multiline
            value={observacoes}
            onChangeText={setObservacoes}
            placeholder="Anotações da instalação..."
            placeholderTextColor={colors.textTertiary}
            style={styles.textarea}
          />
        </View>

        {/* Fotos da instalação */}
        <View style={styles.card}>
          <Text style={styles.cardLabel}>Fotos da instalação ({fotos.length})</Text>
          <View style={{ flexDirection: 'row', gap: spacing.sm, marginBottom: spacing.sm }}>
            <TouchableOpacity onPress={() => anexarFoto(true)} disabled={enviandoFoto}
              style={styles.actionBtn}>
              <Text style={styles.actionBtnText}>{enviandoFoto ? 'Enviando...' : 'Tirar foto'}</Text>
            </TouchableOpacity>
            <TouchableOpacity onPress={() => anexarFoto(false)} disabled={enviandoFoto}
              style={[styles.actionBtn, { backgroundColor: colors.textSecondary }]}>
              <Text style={styles.actionBtnText}>Da galeria</Text>
            </TouchableOpacity>
          </View>
          {fotos.length === 0 ? (
            <Text style={styles.aviso}>
              Nenhuma foto. Em disputa com o cliente, a foto é a prova da instalação.
            </Text>
          ) : (
            fotos.map((f) => (
              <View key={f.id} style={styles.linhaFoto}>
                <Text style={styles.nomeFoto} numberOfLines={1}>
                  {f.descricao || f.arquivo.split('/').pop()}
                </Text>
                <TouchableOpacity onPress={() => apagarFoto(f)}>
                  <Text style={styles.remover}>Remover</Text>
                </TouchableOpacity>
              </View>
            ))
          )}
        </View>

        {/* Assinatura */}
        <View style={styles.card}>
          <Text style={styles.cardLabel}>Assinatura do cliente</Text>
          <TextInput
            value={assinaturaNome}
            onChangeText={setAssinaturaNome}
            placeholder="Nome de quem assinou"
            placeholderTextColor={colors.textTertiary}
            style={[styles.input, { marginBottom: spacing.sm }]}
          />
          <QuadroDeAssinatura
            onSalvar={salvarAssinatura}
            salvando={assinando}
            jaAssinada={assinada}
          />
        </View>

        {/* Acoes */}
        {podeIniciar && (
          <TouchableOpacity onPress={handleStart} disabled={busy}
            style={[styles.bigBtn, { backgroundColor: colors.orange }]}>
            <Text style={styles.bigBtnText}>{busy ? '...' : 'Iniciar OS'}</Text>
          </TouchableOpacity>
        )}
        {podeConcluir && (
          <TouchableOpacity onPress={handleFinish} disabled={busy}
            style={[styles.bigBtn, { backgroundColor: colors.green }]}>
            <Text style={styles.bigBtnText}>{busy ? '...' : 'Concluir OS'}</Text>
          </TouchableOpacity>
        )}
        {os.status === 'concluida' && (
          <View style={[styles.bigBtn, { backgroundColor: colors.green + '22' }]}>
            <Text style={[styles.bigBtnText, { color: colors.green }]}>Concluída</Text>
          </View>
        )}
      </ScrollView>
    </SafeAreaView>
  );
}

const styles = StyleSheet.create({
  header: {
    flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between',
    paddingHorizontal: spacing.lg, paddingVertical: spacing.md,
    borderBottomWidth: StyleSheet.hairlineWidth, borderBottomColor: colors.separator,
    backgroundColor: colors.surface, gap: spacing.sm,
  },
  back: { color: colors.blue, fontSize: 16 },
  headerTitle: { color: colors.text, fontSize: 16, fontWeight: '700', flex: 1, textAlign: 'center' },
  statusPill: { paddingHorizontal: spacing.sm, paddingVertical: 3, borderRadius: 999 },
  statusText: { fontSize: 9, fontWeight: '700', letterSpacing: 0.4 },

  scroll: { padding: spacing.lg, paddingBottom: spacing.xxl, gap: spacing.sm },

  card: {
    backgroundColor: colors.surface, borderRadius: radius.lg,
    padding: spacing.md, marginBottom: spacing.sm,
  },
  cardLabel: { color: colors.textSecondary, fontSize: 11, fontWeight: '700', textTransform: 'uppercase', letterSpacing: 0.5, marginBottom: spacing.xs },
  cardTitle: { color: colors.text, fontSize: 16, fontWeight: '600' },
  cardText: { color: colors.text, fontSize: 14 },

  timeBadge: {
    width: 64, height: 64, borderRadius: radius.md,
    backgroundColor: colors.blue + '18',
    alignItems: 'center', justifyContent: 'center',
  },
  timeText: { color: colors.blue, fontSize: 18, fontWeight: '700', fontVariant: ['tabular-nums'] },
  tipo: { color: colors.text, fontSize: 14, fontWeight: '700' },
  valor: { color: colors.green, fontSize: 16, fontWeight: '700', marginTop: 2 },

  actionBtn: {
    backgroundColor: colors.blue, borderRadius: radius.md,
    paddingHorizontal: spacing.md, paddingVertical: spacing.sm,
  },
  actionBtnText: { color: '#FFF', fontSize: 13, fontWeight: '600' },

  checkRow: {
    flexDirection: 'row', alignItems: 'center', gap: spacing.sm,
    paddingVertical: spacing.sm, justifyContent: 'space-between',
  },
  checkText: { color: colors.text, fontSize: 14, flex: 1 },
  checkProgress: { color: colors.textSecondary, fontSize: 12, marginTop: spacing.sm, textAlign: 'right' },

  grupo: {
    color: colors.textSecondary, fontSize: 11, fontWeight: '700',
    textTransform: 'uppercase', letterSpacing: 0.5,
    marginTop: spacing.md, marginBottom: spacing.xs,
  },
  estadoRow: { flexDirection: 'row', gap: 4 },
  estadoBtn: {
    minWidth: 44, paddingHorizontal: spacing.sm, paddingVertical: 6,
    borderRadius: radius.md, borderWidth: 1, borderColor: colors.separator,
    alignItems: 'center',
  },
  estadoText: { color: colors.textSecondary, fontSize: 12, fontWeight: '600' },

  momentoRow: { flexDirection: 'row', gap: spacing.sm, marginBottom: 4 },
  momentoBtn: {
    flex: 1, alignItems: 'center', paddingVertical: 9, borderRadius: 10,
    borderWidth: 1, borderColor: colors.separator,
  },
  momentoBtnAtivo: { backgroundColor: colors.blue, borderColor: colors.blue },
  momentoText: { color: colors.textSecondary, fontSize: 14, fontWeight: '700' },
  momentoTextAtivo: { color: '#FFF' },
  momentoAjuda: { color: colors.textTertiary, fontSize: 12, marginBottom: spacing.sm },

  formaRow: { flexDirection: 'row', gap: spacing.sm, marginBottom: spacing.sm },
  formaBtn: {
    paddingHorizontal: spacing.md, paddingVertical: 6, borderRadius: 999,
    borderWidth: 1, borderColor: colors.separator,
  },
  formaBtnAtivo: { backgroundColor: colors.blue, borderColor: colors.blue },
  formaText: { color: colors.textSecondary, fontSize: 13, fontWeight: '600' },
  formaTextAtivo: { color: '#FFF' },

  aviso: { color: colors.textTertiary, fontSize: 12, marginTop: spacing.sm, lineHeight: 17 },

  linhaFoto: {
    flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between',
    gap: spacing.sm, paddingVertical: spacing.sm,
    borderTopWidth: StyleSheet.hairlineWidth, borderTopColor: colors.separator,
  },
  nomeFoto: { color: colors.text, fontSize: 13, flex: 1 },
  remover: { color: colors.red, fontSize: 13, fontWeight: '600' },

  input: {
    backgroundColor: colors.bg, borderRadius: radius.md,
    padding: spacing.md, fontSize: 16, color: colors.text,
  },
  textarea: {
    backgroundColor: colors.bg, borderRadius: radius.md,
    padding: spacing.md, fontSize: 14, color: colors.text,
    minHeight: 80, textAlignVertical: 'top',
  },

  bigBtn: {
    borderRadius: radius.md, padding: spacing.lg,
    alignItems: 'center', marginTop: spacing.md,
  },
  bigBtnText: { color: '#FFF', fontSize: 16, fontWeight: '700' },
});
