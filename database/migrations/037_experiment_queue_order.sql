-- Posição de cada execução na fila. As execuções criadas juntas têm a mesma data, e a ordem entre elas passa a ser
-- a de inserção, que alterna a configuração que começa em cada repetição.
CREATE SEQUENCE experiment.execution_queue_position;
ALTER TABLE experiment.executions ADD COLUMN queue_position BIGINT;
WITH ordered AS (SELECT id,row_number() OVER (ORDER BY created_at,repetition,configuration) AS position FROM experiment.executions)
UPDATE experiment.executions e SET queue_position=ordered.position FROM ordered WHERE ordered.id=e.id;
SELECT setval('experiment.execution_queue_position',COALESCE((SELECT max(queue_position) FROM experiment.executions),0)+1,false);
ALTER TABLE experiment.executions ALTER COLUMN queue_position SET DEFAULT nextval('experiment.execution_queue_position');
ALTER TABLE experiment.executions ALTER COLUMN queue_position SET NOT NULL;
ALTER SEQUENCE experiment.execution_queue_position OWNED BY experiment.executions.queue_position;
