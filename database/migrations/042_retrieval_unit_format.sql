-- Formato das unidades de recuperação. O formato 2 inclui o package e os imports do arquivo na unidade de
-- cada tipo de primeiro nível. Os índices anteriores ficam preservados com o formato 1, associados às
-- execuções que os utilizaram, e uma nova execução cria o índice no formato atual.
ALTER TABLE experiment.retrieval_indexes ADD COLUMN unit_format INTEGER NOT NULL DEFAULT 1 CHECK(unit_format>0);
DROP INDEX experiment.retrieval_indexes_code;
CREATE UNIQUE INDEX retrieval_indexes_code ON experiment.retrieval_indexes(code_version_id,embedding_digest,unit_format) WHERE kind='code';
