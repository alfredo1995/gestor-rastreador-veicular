#!/usr/bin/env node
/**
 * PLANILHAS FICTICIAS para exercitar a importacao de leads.
 *
 * Tres arquivos, e cada um existe para provar uma coisa diferente — planilha
 * de ensaio que so tem linha boa nao ensina a ler o resultado, que e
 * justamente o que se olha depois de importar:
 *
 *   1. `leads-exemplo-limpa.csv` (12 linhas) — o caminho feliz, com o
 *      cabecalho do proprio modelo. Serve para ver os contatos caindo no
 *      estagio que a coluna dizia, e nao todos em "Novos".
 *   2. `leads-exemplo-com-problemas.csv` (15 linhas) — o cabecalho vem do
 *      sistema ANTIGO ("Fone", "Etapa", "Municipio", "Responsavel", "Qtd",
 *      "Cod. antigo"), e as linhas trazem os quatro jeitos de nao entrar:
 *      sem nome, repetida dentro da propria planilha, estagio que nao existe
 *      e UF que nao cabe. Serve para ver a conferencia apontando a coluna
 *      que vai ser IGNORADA e o resultado dizendo o motivo de cada linha.
 *   3. `leads-exemplo-volume.csv` (150 linhas) — volume, para ver a tela com
 *      uma lista de verdade e nao com tres exemplos.
 *
 * Os telefones ficam todos na faixa (41) 3555-0xxx / (41) 9 9555-0xxx, que
 * nao e usada por nenhum seed: assim a planilha pode ser importada numa
 * empresa de teste sem colidir com contato que ja esta la — e colisao de
 * telefone e exatamente o que faz uma linha boa ser pulada sem explicacao
 * obvia.
 *
 * Uso:  node gerar-planilhas-de-teste.mjs [pasta-de-saida]
 *       (sem pasta, escreve em `planilhas/` ao lado deste arquivo)
 */
import { writeFileSync, mkdirSync } from 'node:fs'
import { join } from 'node:path'

const SAIDA = process.argv[2] || join(import.meta.dirname, 'planilhas')
mkdirSync(SAIDA, { recursive: true })

/** BOM + `;` + CRLF: e o que faz o Excel em portugues abrir sem torcer. */
function escrever(nome, linhas) {
  const texto = '﻿' + linhas.join('\r\n') + '\r\n'
  writeFileSync(join(SAIDA, nome), texto, 'utf8')
  console.log(`  ${nome}  ${linhas.length - 1} linha(s)`)
}

const fixo = (n) => `(41) 3555-0${String(n).padStart(3, '0')}`
const celular = (n) => `(41) 99555-0${String(n).padStart(3, '0')}`

// ── 1. a limpa ────────────────────────────────────────────────────────
const CABECALHO = 'Nome;Telefone;WhatsApp;E-mail;CPF/CNPJ;Cidade;UF;Estágio;Origem;'
  + 'Marca do veículo;Modelo do veículo;Tipo do veículo;Cor do veículo;Ano do veículo;'
  + 'Qtd. de veículos;Plano;Valor estimado;Observação'

const LIMPA = [
  ['TRANSPORTADORA CAMPO LARGO LTDA', fixo(101), celular(101), 'frota@campolargo.com.br', '', 'CAMPO LARGO', 'PR', 'negociacao', 'indicacao', 'VOLVO', 'FH 460', 'caminhao', 'BRANCO', '2021', '6', 'Rastreamento Frota', '1.079,40', 'Seis carretas. Quer relatorio de jornada.'],
  ['PADARIA PAO DOURADO ME', fixo(102), celular(102), '', '', 'CURITIBA', 'PR', 'qualificado', 'site', 'FIAT', 'FIORINO', 'van', 'BRANCO', '2022', '2', 'Rastreamento Plus', '159,80', 'Duas vans de entrega.'],
  ['ANDERSON LUIZ MOREIRA', '', celular(103), 'anderson.moreira@exemplo.com', '', 'PINHAIS', 'PR', 'novo', 'whatsapp', 'HONDA', 'CG 160', 'moto', 'PRETO', '2023', '1', '', '44,90', 'Moto de aplicativo.'],
  ['DISTRIBUIDORA SETE RIOS LTDA', fixo(104), '', 'compras@seterios.com.br', '', 'SAO JOSE DOS PINHAIS', 'PR', 'proposta', 'google ads', 'MERCEDES-BENZ', 'SPRINTER', 'van', 'PRATA', '2020', '4', 'Rastreamento Plus', '479,60', 'Pediu proposta por e-mail.'],
  ['MARIA HELENA BATISTA', '', celular(105), '', '', 'ARAUCARIA', 'PR', 'novo', 'indicacao', 'VOLKSWAGEN', 'GOL', 'carro', 'PRATA', '2019', '1', '', '79,90', 'Indicada pela vizinha.'],
  ['LOCADORA PONTA GROSSA VEICULOS', fixo(106), celular(106), 'locacao@lpgveiculos.com.br', '', 'PONTA GROSSA', 'PR', 'negociacao', 'telefone', 'CHEVROLET', 'ONIX', 'carro', 'BRANCO', '2023', '12', 'Rastreamento Frota', '958,80', 'Doze carros de locacao. Comparando preco.'],
  ['JOSE RIBAMAR DA CONCEICAO', fixo(107), '', '', '', 'COLOMBO', 'PR', 'novo', 'site', 'FIAT', 'STRADA', 'carro', 'VERMELHO', '2021', '1', '', '79,90', 'Ligou pedindo bloqueio.'],
  ['AGROPECUARIA VALE DO IGUACU', fixo(108), celular(108), 'contato@valedoiguacu.com.br', '', 'UNIAO DA VITORIA', 'PR', 'qualificado', 'indicacao', 'FORD', 'RANGER', 'carro', 'PRATA', '2022', '3', 'Rastreamento Plus', '239,70', 'Tres caminhonetes da fazenda.'],
  ['EXPRESSO LITORAL CARGAS LTDA', fixo(109), '', 'operacao@litoralcargas.com.br', '', 'PARANAGUA', 'PR', 'proposta', 'site', 'SCANIA', 'R 450', 'caminhao', 'AZUL', '2020', '5', 'Rastreamento Frota', '899,50', 'Rota do porto. Quer cerca eletronica.'],
  ['CLAUDIA REGINA DOS SANTOS', '', celular(110), 'claudia.santos@exemplo.com', '', 'CURITIBA', 'PR', 'novo', 'whatsapp', 'YAMAHA', 'FACTOR 150', 'moto', 'AZUL', '2024', '1', '', '44,90', 'Moto nova, quer rastreador junto.'],
  ['CONSTRUTORA ALTO DA GLORIA LTDA', fixo(111), celular(111), '', '', 'CURITIBA', 'PR', 'qualificado', 'google ads', 'IVECO', 'DAILY', 'van', 'BRANCO', '2021', '2', 'Rastreamento Plus', '159,80', 'Vans de obra.'],
  ['MERCADO BOM JARDIM EIRELI', fixo(112), '', 'bomjardim@exemplo.com.br', '', 'CAMPINA GRANDE DO SUL', 'PR', 'novo', 'indicacao', 'RENAULT', 'MASTER', 'van', 'BRANCO', '2018', '1', '', '79,90', 'Entrega do mercado.'],
]
escrever('leads-exemplo-limpa.csv', [CABECALHO, ...LIMPA.map((l) => l.join(';'))])

// ── 2. a do sistema antigo, com problema ──────────────────────────────
// O cabecalho NAO usa os nomes do modelo de proposito: quem exporta do CRM
// velho nao renomeia coluna para agradar o novo. "Cod. antigo" nao existe no
// RASTOR e tem de aparecer na conferencia como IGNORADA — coluna ignorada
// nao da erro: o lead entraria sem telefone e isso so apareceria no dia em
// que alguem tentasse ligar.
const CABECALHO_VELHO = 'Nome;Fone;Celular;Email;Documento;Municipio;UF;Etapa;Canal;'
  + 'Marca;Modelo;Tipo;Cor;Ano;Qtd;Plano;Valor;Responsavel;Obs;Cód. antigo'

const SUJAS = [
  ['AUTO CENTER SANTA FELICIDADE LTDA', fixo(201), celular(201), 'contato@santafelicidade.com.br', '', 'CURITIBA', 'PR', 'qualificado', 'indicacao', 'FIAT', 'DUCATO', 'van', 'BRANCO', '2021', '2', 'Rastreamento Plus', 'R$ 159,80', '', 'Oficina com duas vans.', 'CRM-20101'],
  ['SERGIO MURILO FONTANA', '', celular(202), '', '', 'CURITIBA', 'PR', 'novo', 'whatsapp', 'HONDA', 'BIZ 125', 'moto', 'VERMELHO', '2023', '1', '', 'R$ 44,90', '', 'Perguntou preco por WhatsApp.', 'CRM-20102'],
  ['FRIGORIFICO DOIS PINHEIROS LTDA', fixo(203), '', 'logistica@2pinheiros.com.br', '', 'CASTRO', 'PR', 'proposta', 'site', 'VOLVO', 'FH 540', 'caminhao', 'BRANCO', '2022', '8', 'Rastreamento Frota', 'R$ 1.439,20', '', 'Frota refrigerada. Quer temperatura.', 'CRM-20103'],
  // SEM NOME: entrou torta da exportacao antiga. E pulada, dizendo isso.
  ['', fixo(204), '', '', '', 'CURITIBA', 'PR', 'novo', 'site', 'FIAT', 'STRADA', 'carro', 'PRETO', '2020', '1', '', 'R$ 79,90', '', 'Linha sem nome.', 'CRM-20104'],
  ['PATRICIA GOMES DE ARAUJO', '', celular(205), 'patricia.araujo@exemplo.com', '', 'FAZENDA RIO GRANDE', 'PR', 'negociacao', 'google ads', 'CHEVROLET', 'ONIX', 'carro', 'BRANCO', '2022', '1', '', 'R$ 79,90', '', 'Pediu desconto.', 'CRM-20105'],
  // ESTAGIO QUE NAO EXISTE: e RECUSADA, com o motivo. Estagio desconhecido
  // nao da erro em lugar nenhum e faria o lead sumir do quadro.
  ['TRANSPORTES ARAUCARIA SUL LTDA', fixo(206), '', '', '', 'ARAUCARIA', 'PR', 'aguardando retorno', 'indicacao', 'SCANIA', 'P 310', 'caminhao', 'AZUL', '2019', '3', 'Rastreamento Frota', 'R$ 539,70', '', 'Etapa que so existia no sistema antigo.', 'CRM-20106'],
  // REPETIDA dentro da propria planilha: mesma empresa, mesmo telefone.
  ['AUTO CENTER SANTA FELICIDADE LTDA', fixo(201), celular(201), 'contato@santafelicidade.com.br', '', 'CURITIBA', 'PR', 'qualificado', 'indicacao', 'FIAT', 'DUCATO', 'van', 'BRANCO', '2021', '2', 'Rastreamento Plus', 'R$ 159,80', '', 'Repetida de proposito.', 'CRM-20101'],
  // UF QUE NAO CABE em varchar(2): recusada em vez de virar "SA".
  ['COMERCIO DE PECAS SAO MIGUEL LTDA', fixo(208), '', 'pecas@saomiguel.com.br', '', 'SAO MIGUEL DO IGUACU', 'PARANA', 'novo', 'site', 'FORD', 'TRANSIT', 'van', 'PRATA', '2021', '1', '', 'R$ 79,90', '', 'UF escrita por extenso.', 'CRM-20108'],
  ['ELIANE CRISTINA PAVAN', '', celular(209), '', '', 'CURITIBA', 'PR', 'novo', 'telefone', 'YAMAHA', 'NMAX 160', 'moto', 'PRETO', '2024', '1', '', 'R$ 44,90', '', 'Scooter nova.', 'CRM-20109'],
  ['SUPERMERCADOS TRES LAGOAS LTDA', fixo(210), celular(210), 'compras@treslagoas.com.br', '', 'LAPA', 'PR', 'qualificado', 'indicacao', 'MERCEDES-BENZ', 'ACCELO', 'caminhao', 'BRANCO', '2020', '4', 'Rastreamento Frota', 'R$ 719,60', '', 'Entrega propria.', 'CRM-20110'],
  ['MARCOS VINICIUS TEIXEIRA', fixo(211), '', 'marcos.teixeira@exemplo.com', '', 'PIRAQUARA', 'PR', 'proposta', 'whatsapp', 'VOLKSWAGEN', 'SAVEIRO', 'carro', 'BRANCO', '2021', '1', '', 'R$ 79,90', '', 'Quer bloqueio e botao de panico.', 'CRM-20111'],
  ['LOCACOES RIO NEGRO EIRELI', fixo(212), celular(212), '', '', 'RIO NEGRO', 'PR', 'negociacao', 'site', 'RENAULT', 'KWID', 'carro', 'CINZA', '2023', '10', 'Rastreamento Frota', 'R$ 799,00', '', 'Dez carros. Pediu contrato anual.', 'CRM-20112'],
  ['JOAO BATISTA DE SOUZA FILHO', '', celular(213), '', '', 'CURITIBA', 'PR', 'novo', 'indicacao', 'HONDA', 'CIVIC', 'carro', 'PRETO', '2018', '1', '', 'R$ 79,90', '', 'Carro do filho.', 'CRM-20113'],
  ['METALURGICA BOQUEIRAO LTDA', fixo(214), '', 'adm@metalboqueirao.com.br', '', 'CURITIBA', 'PR', 'qualificado', 'google ads', 'IVECO', 'TECTOR', 'caminhao', 'AZUL', '2019', '2', 'Rastreamento Plus', 'R$ 359,80', '', 'Entrega de perfis.', 'CRM-20114'],
  ['VANESSA APARECIDA LIMA', '', celular(215), 'vanessa.lima@exemplo.com', '', 'ALMIRANTE TAMANDARE', 'PR', 'novo', 'whatsapp', 'FIAT', 'MOBI', 'carro', 'VERMELHO', '2022', '1', '', 'R$ 79,90', '', 'Primeiro carro.', 'CRM-20115'],
]
escrever('leads-exemplo-com-problemas.csv', [CABECALHO_VELHO, ...SUJAS.map((l) => l.join(';'))])

// ── 3. a de volume ────────────────────────────────────────────────────
const PRIMEIROS = ['ANA', 'BRUNO', 'CARLA', 'DIEGO', 'ELAINE', 'FABIO', 'GISELE', 'HELIO',
  'IVANA', 'JONAS', 'KATIA', 'LUCAS', 'MARTA', 'NELSON', 'OLIVIA', 'PAULO', 'QUELI',
  'RICARDO', 'SONIA', 'TIAGO']
const SOBRENOMES = ['ALVES', 'BARBOSA', 'CARDOSO', 'DUARTE', 'ESTEVES', 'FARIAS',
  'GONCALVES', 'HENRIQUES', 'IGLESIAS', 'JARDIM']
const CIDADES = [['CURITIBA', 'PR'], ['PONTA GROSSA', 'PR'], ['MARINGA', 'PR'],
  ['CASCAVEL', 'PR'], ['JOINVILLE', 'SC'], ['BLUMENAU', 'SC'], ['SAO PAULO', 'SP'],
  ['CAMPINAS', 'SP']]
const ESTAGIOS = ['novo', 'novo', 'novo', 'qualificado', 'qualificado', 'proposta', 'negociacao']
const ORIGENS = ['site', 'whatsapp', 'indicacao', 'google ads', 'telefone', 'facebook ads']
const VEICULOS = [['FIAT', 'STRADA', 'carro'], ['HONDA', 'CG 160', 'moto'],
  ['VOLKSWAGEN', 'GOL', 'carro'], ['MERCEDES-BENZ', 'SPRINTER', 'van'],
  ['VOLVO', 'FH 460', 'caminhao'], ['CHEVROLET', 'ONIX', 'carro'],
  ['YAMAHA', 'FACTOR 150', 'moto'], ['RENAULT', 'MASTER', 'van']]
const CORES = ['BRANCO', 'PRATA', 'PRETO', 'VERMELHO', 'AZUL', 'CINZA']

const volume = []
for (let i = 0; i < 150; i++) {
  // Tudo derivado do INDICE, nunca de sorteio: a planilha precisa sair igual
  // toda vez que alguem rodar, senao dois ensaios nao sao comparaveis.
  const nome = `${PRIMEIROS[i % PRIMEIROS.length]} ${SOBRENOMES[(i * 3) % SOBRENOMES.length]} `
    + `${SOBRENOMES[(i * 7 + 4) % SOBRENOMES.length]}`
  const [cidade, uf] = CIDADES[i % CIDADES.length]
  const [marca, modelo, tipo] = VEICULOS[i % VEICULOS.length]
  const qtd = (i % 5) + 1
  const valor = (qtd * 79.9).toFixed(2).replace('.', ',')
  volume.push([
    nome, fixo(300 + i), celular(300 + i), '', '', cidade, uf,
    ESTAGIOS[i % ESTAGIOS.length], ORIGENS[i % ORIGENS.length],
    marca, modelo, tipo, CORES[i % CORES.length], String(2016 + (i % 9)),
    String(qtd), '', valor, `Contato ${i + 1} da lista antiga.`,
  ].join(';'))
}
escrever('leads-exemplo-volume.csv', [CABECALHO, ...volume])

console.log(`\nescritas em ${SAIDA}`)
