-- dialeto: ambos

-- Modelos de rastreador sem nome: a coluna "Modelo" da tela mostrava "-"
--
-- MOTIVO
-- O catalogo global (`tenant_id IS NULL`, doze linhas vindas do seed) foi
-- gravado com `fabricante`, `modelo` e `protocolo` preenchidos e `nome` vazio.
-- Como `nome` e o rotulo que a listagem exibe na primeira coluna — e o campo
-- por onde ela ordena —, a tela mostrava doze linhas com a coluna "Modelo"
-- toda em "-", enquanto o modelo real (TK-103, FMB120, G52) estava logo ali,
-- guardado em `modelo`.
--
-- O conserto e copiar o que ja existe: onde `nome` esta vazio e `modelo` nao,
-- o `modelo` E o nome. Nao ha inferencia nem perda — `modelo` continua
-- intacto, e nenhuma linha com nome proprio e tocada.
--
-- Aditivo e reaplicavel: rodar duas vezes nao muda nada na segunda, porque a
-- condicao deixa de valer depois da primeira.

UPDATE device_models
   SET nome = modelo,
       updated_at = NOW()
 WHERE (nome IS NULL OR nome = '')
   AND modelo IS NOT NULL
   AND modelo <> '';
