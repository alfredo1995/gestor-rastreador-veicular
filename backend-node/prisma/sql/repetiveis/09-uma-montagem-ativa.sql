-- dialeto: postgres

-- UM RASTREADOR ATIVO POR VEZ, E UM VEICULO MONTADO POR VEZ
--
-- Em `repetiveis/` pelo mesmo motivo do `05` e do `08`: o Prisma 5 nao
-- expressa unicidade PARCIAL, e tudo que nao esta no schema o `prisma db push`
-- REMOVE, sem avisar. O deploy roda o push ANTES do migrador, entao sem este
-- arquivo os indices desapareceriam a cada publicacao.
--
-- ─── O que eles impedem (analise de 17/09/2026) ──────────────────────
--
-- `device_assignments` nunca teve restricao de unicidade: so indices comuns.
-- A checagem de "ja esta ocupado" e feita ANTES e FORA da transacao, em
-- `vehicle-assembly.service.ts`, e a sincronizacao com a plataforma faz o mesmo
-- "busca, depois cria" — com tres caminhos possiveis ao mesmo tempo (a rota
-- manual, o job `sync-cadastros` e o item CADASTROS da fila). Duas leituras
-- simultaneas passam as duas e chegam juntas na escrita.
--
-- O resultado seria o mesmo IMEI em duas montagens ativas, ou dois
-- rastreadores no mesmo veiculo — e dai em diante o estoque mente: o aparelho
-- aparece instalado em dois lugares, e remover um deles devolve ao estoque um
-- equipamento que continua em campo.
--
-- ─── Por que PARCIAL (so `ativo`) ────────────────────────────────────
--
-- O historico e o proposito da tabela: remover uma montagem e baixa logica
-- (`status='removido'` + `data_remocao`), e a linha antiga FICA. Um unico
-- comum impediria o mesmo rastreador de ser instalado de novo depois de
-- retirado, que e o caso normal de troca de veiculo e de cliente que volta.
--
-- Por (tenant_id, ...) porque id de rastreador e de veiculo sao sequenciais
-- globais: a restricao vale DENTRO da empresa.
--
-- Idempotente.

CREATE UNIQUE INDEX IF NOT EXISTS uq_montagem_ativa_por_device
  ON device_assignments (tenant_id, device_id)
  WHERE status = 'ativo';

CREATE UNIQUE INDEX IF NOT EXISTS uq_montagem_ativa_por_veiculo
  ON device_assignments (tenant_id, vehicle_id)
  WHERE status = 'ativo';
