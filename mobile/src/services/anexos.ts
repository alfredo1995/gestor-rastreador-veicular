// Abre um anexo financeiro (comprovante de pagamento, nota fiscal).
//
// Ate agosto/2026 esses arquivos eram servidos direto pelo nginx em
// /uploads/payouts/, e bastava um Linking.openURL. So que aquela pasta estava
// aberta na internet: quem descobrisse o nome do arquivo lia comprovante de
// pagamento de qualquer empresa, sem token nenhum. O caminho foi fechado e o
// arquivo agora so sai pela API, autenticado.
//
// Isso quebra o Linking.openURL: o navegador do celular abre a URL sem
// cabecalho e recebe 404. Nao ha como mandar Authorization num link comum.
// Por isso o arquivo passa a ser baixado com o token, guardado no cache do
// app e entregue ao visualizador nativo.

import * as FileSystem from 'expo-file-system/legacy';
import * as Sharing from 'expo-sharing';
import AsyncStorage from '@react-native-async-storage/async-storage';
import { API_BASE_URL } from './api';

export type TipoDeAnexo = 'comprovante' | 'nf';

/**
 * Extensao tirada do nome que o servidor guardou (`/uploads/payouts/x.pdf`).
 * Sem ela o Android nao sabe qual app abre o arquivo e oferece a lista toda.
 */
function extensaoDe(urlGuardada?: string | null): string {
  const achada = urlGuardada?.match(/\.[a-z0-9]{2,5}$/i)?.[0];
  return achada ? achada.toLowerCase() : '';
}

/**
 * Baixa o anexo autenticado e abre no visualizador do aparelho.
 *
 * Lanca `Error` com mensagem ja pronta para o usuario — quem chama so precisa
 * mostrar em um Alert.
 */
export async function abrirAnexo(
  payoutId: number | string,
  tipo: TipoDeAnexo,
  urlGuardada?: string | null,
): Promise<void> {
  const token = await AsyncStorage.getItem('rastor.token');
  if (!token) throw new Error('Sessao expirada. Entre novamente.');

  const pasta = FileSystem.cacheDirectory;
  if (!pasta) throw new Error('Sem espaco de cache para baixar o anexo.');

  const destino = `${pasta}${tipo}-${payoutId}${extensaoDe(urlGuardada)}`;

  const baixado = await FileSystem.downloadAsync(
    `${API_BASE_URL}/payouts/${payoutId}/${tipo}`,
    destino,
    { headers: { Authorization: `Bearer ${token}` } },
  );

  // downloadAsync grava o corpo da resposta mesmo quando ela e um erro. Sem
  // conferir o status, um 403 viraria um arquivo JSON que o usuario abriria
  // achando que era o comprovante.
  if (baixado.status !== 200) {
    await FileSystem.deleteAsync(destino, { idempotent: true });
    throw new Error(
      baixado.status === 404
        ? 'Anexo nao encontrado.'
        : 'Sem permissao para abrir este anexo.',
    );
  }

  if (!(await Sharing.isAvailableAsync())) {
    throw new Error('Este aparelho nao consegue abrir o arquivo.');
  }
  await Sharing.shareAsync(baixado.uri);
}
