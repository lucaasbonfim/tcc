-- Execução que refaz outra, invalidada ou cancelada, com o mesmo número de repetição.
ALTER TABLE experiment.executions ADD COLUMN replaces_execution_id UUID REFERENCES experiment.executions(id);
CREATE UNIQUE INDEX executions_replaces_unique ON experiment.executions(replaces_execution_id) WHERE replaces_execution_id IS NOT NULL;
