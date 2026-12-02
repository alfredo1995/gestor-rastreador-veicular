/**
 * Contrato de listagem dos modulos-nucleo.
 *
 * Estes sao os modulos que estarao no escopo qualquer que seja a decisao da
 * reuniao: cadastro de veiculo, ordem de servico, rastreador, usuario, plano.
 * Se algum deles quebrar, o sistema nao opera.
 *
 * Cada linha abaixo gera a bateria comum — exige autenticacao, recusa token de
 * usuario inexistente, envelope padrao, paginacao, pagina alem do fim, e
 * confere NO BANCO que todo registro devolvido pertence ao tenant do usuario.
 *
 * As regras proprias de cada modulo ficam em arquivos separados, ao lado do
 * codigo. Aqui esta so o piso comum.
 */
import { testarContratoDeListagem } from '../test-support/contrato-crud.js'

testarContratoDeListagem({ nome: 'veiculos', rota: '/api/vehicles', tabela: 'vehicles' })
testarContratoDeListagem({ nome: 'ordens de servico', rota: '/api/service-orders', tabela: 'service_orders' })
testarContratoDeListagem({ nome: 'rastreadores', rota: '/api/devices', tabela: 'devices' })
testarContratoDeListagem({ nome: 'chips', rota: '/api/chips', tabela: 'chips' })
testarContratoDeListagem({ nome: 'usuarios', rota: '/api/users', tabela: 'users' })
testarContratoDeListagem({ nome: 'vendedores', rota: '/api/sellers', tabela: 'sellers' })
testarContratoDeListagem({ nome: 'instaladores', rota: '/api/installers', tabela: 'installers' })
testarContratoDeListagem({ nome: 'planos', rota: '/api/plans', tabela: 'plans' })
testarContratoDeListagem({ nome: 'despesas', rota: '/api/expenses', tabela: 'expenses' })
// Modelos de rastreador sao catalogo: a listagem devolve os modelos globais
// (tenant_id NULL) mais os do proprio tenant, e responde com facetas de
// contagem em vez de paginas. Nao e falta de paginacao, e o formato da tela.
testarContratoDeListagem({
  nome: 'modelos de rastreador',
  rota: '/api/device-models',
  tabela: 'device_models',
  semPaginacao: true,
  catalogoCompartilhado: true,
})
