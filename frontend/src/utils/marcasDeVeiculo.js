/**
 * AS MARCAS QUE EXISTEM NA RUA — para a empresa que ainda nao cadastrou nada.
 *
 * As sugestoes de Marca e Modelo do lead vem de `/leads/veiculos-conhecidos`,
 * que devolve o que a propria empresa ja escreveu. Essa e a lista certa: ela
 * aprende a grafia da casa e cobre o modelo que nenhum catalogo teria.
 *
 * So que ela nasce VAZIA. A empresa 65 tinha tres marcas no cadastro de
 * veiculos quando isto foi escrito (08/10/2026), e uma empresa no primeiro dia
 * tem zero — justamente quando a padronizacao mais importa, porque e a primeira
 * grafia que todas as outras vao copiar depois.
 *
 * Entao esta lista e o PISO, nao o teto: ela entra embaixo do que a empresa
 * usa, nunca por cima, e o campo continua aceitando texto livre. Marca que nao
 * esta aqui se digita e, a partir do segundo lead, ela mesma vira sugestao.
 *
 * Nao e uma lista de todas as marcas do mundo: sao as que aparecem numa frota
 * brasileira — carro, moto, caminhao, onibus e agricola, que e o que o RASTOR
 * rastreia. A ordem e alfabetica porque aqui nao ha frequencia para medir.
 */
export const MARCAS_DE_VEICULO = [
  'AGRALE', 'AUDI', 'BMW', 'BYD', 'CAOA CHERY', 'CASE', 'CATERPILLAR',
  'CHEVROLET', 'CHRYSLER', 'CITROEN', 'DAF', 'DODGE', 'DUCATI', 'FIAT',
  'FORD', 'GWM', 'HARLEY-DAVIDSON', 'HONDA', 'HYUNDAI', 'IVECO', 'JAC',
  'JEEP', 'JOHN DEERE', 'KAWASAKI', 'KIA', 'LAND ROVER', 'MAN',
  'MASSEY FERGUSON', 'MERCEDES-BENZ', 'MITSUBISHI', 'NEW HOLLAND', 'NISSAN',
  'PEUGEOT', 'RAM', 'RENAULT', 'SCANIA', 'SHINERAY', 'SUZUKI', 'TOYOTA',
  'TRIUMPH', 'VALTRA', 'VOLARE', 'VOLKSWAGEN', 'VOLVO', 'YAMAHA',
]
