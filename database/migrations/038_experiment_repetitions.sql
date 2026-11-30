-- Duas execuções válidas não podem ter o mesmo número de repetição nas mesmas condições. Invalidadas e canceladas
-- deixam o número livre para serem refeitas.
CREATE UNIQUE INDEX executions_repetition_unique ON experiment.executions
  (project_id,segment_set_id,code_version_id,system_version,configuration,settings_sha256,repetition)
  WHERE status NOT IN ('invalidated','cancelled');
