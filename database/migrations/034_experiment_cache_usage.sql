-- A gravação de cache tem duas tarifas, conforme a duração; a coluna existente guarda o total.
ALTER TABLE experiment.agent_calls ADD COLUMN cache_creation_1h_tokens BIGINT;
