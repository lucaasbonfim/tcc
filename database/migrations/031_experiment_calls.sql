-- Uma execução é uma repetição de uma configuração em uma versão de projeto.
CREATE TABLE experiment.executions (
  id UUID PRIMARY KEY,
  project_id UUID NOT NULL,
  code_version_id UUID NOT NULL,
  segment_set_id UUID NOT NULL,
  configuration TEXT NOT NULL CHECK(configuration IN ('centralized','multi_agent')),
  system_version TEXT NOT NULL CHECK(system_version IN ('original','modified')),
  repetition INTEGER NOT NULL CHECK(repetition>0),
  settings JSONB NOT NULL,
  settings_sha256 CHAR(64) NOT NULL,
  status TEXT NOT NULL DEFAULT 'pending' CHECK(status IN ('pending','running','paused','completed','failed','invalidated','cancelled')),
  status_reason TEXT,
  resume_after TIMESTAMPTZ,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  started_at TIMESTAMPTZ,
  finished_at TIMESTAMPTZ,
  FOREIGN KEY(project_id,code_version_id) REFERENCES research.code_versions(project_id,id),
  FOREIGN KEY(project_id,segment_set_id) REFERENCES experiment.segment_sets(project_id,id)
);

-- Cada agente tem uma sessão por execução. A sessão do Claude Code só é trocada se ainda não houve resposta.
CREATE TABLE experiment.agent_sessions (
  id UUID PRIMARY KEY,
  execution_id UUID NOT NULL REFERENCES experiment.executions(id),
  agent TEXT NOT NULL CHECK(agent IN ('agent1','agent2','agent3','agent4','central')),
  claude_session_id UUID NOT NULL UNIQUE,
  instructions_sha256 CHAR(64) NOT NULL,
  effort TEXT NOT NULL,
  established BOOLEAN NOT NULL DEFAULT false,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  UNIQUE(execution_id,agent)
);

CREATE TABLE experiment.agent_calls (
  id UUID PRIMARY KEY,
  session_id UUID NOT NULL REFERENCES experiment.agent_sessions(id),
  sequence INTEGER NOT NULL CHECK(sequence>0),
  task TEXT NOT NULL CHECK(length(task) BETWEEN 1 AND 80),
  corrects_call_id UUID REFERENCES experiment.agent_calls(id),
  status TEXT NOT NULL DEFAULT 'running' CHECK(status IN ('running','completed','failed')),
  failure TEXT,
  manifest JSONB NOT NULL,
  input JSONB NOT NULL,
  schema_sha256 CHAR(64) NOT NULL,
  output JSONB,
  trajectory JSONB,
  format_corrections INTEGER NOT NULL DEFAULT 0 CHECK(format_corrections>=0),
  claude_code_version TEXT,
  response_models TEXT[],
  auxiliary_models TEXT[],
  input_tokens BIGINT,
  output_tokens BIGINT,
  cache_read_tokens BIGINT,
  cache_creation_tokens BIGINT,
  session_usage JSONB,
  auxiliary_usage JSONB,
  compactions INTEGER,
  retry_wait_ms BIGINT,
  rate_limit JSONB,
  started_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  finished_at TIMESTAMPTZ,
  elapsed_ms BIGINT,
  UNIQUE(session_id,sequence),
  CHECK((status='running')=(finished_at IS NULL)),
  CHECK(status<>'completed' OR (failure IS NULL AND output IS NOT NULL)),
  CHECK(status<>'failed' OR failure IS NOT NULL)
);
CREATE INDEX agent_calls_session ON experiment.agent_calls(session_id,sequence);

-- Pausas descontadas do tempo de processamento.
CREATE TABLE experiment.execution_pauses (
  id UUID PRIMARY KEY,
  execution_id UUID NOT NULL REFERENCES experiment.executions(id),
  reason TEXT NOT NULL CHECK(reason IN ('usage_limit','service_failure')),
  started_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  expected_resume TIMESTAMPTZ,
  finished_at TIMESTAMPTZ,
  CHECK(finished_at IS NULL OR finished_at>=started_at)
);
CREATE UNIQUE INDEX execution_pauses_open ON experiment.execution_pauses(execution_id) WHERE finished_at IS NULL;
