-- Os projetos são avaliados só na versão fixada por commit, sem cópias com defeitos inseridos. A versão do sistema
-- deixa de existir, e a unicidade da repetição passa a não depender dela.
DROP INDEX experiment.executions_repetition_unique;
ALTER TABLE experiment.executions DROP COLUMN system_version;
CREATE UNIQUE INDEX executions_repetition_unique ON experiment.executions
  (project_id,segment_set_id,code_version_id,configuration,settings_sha256,repetition)
  WHERE status NOT IN ('invalidated','cancelled');
