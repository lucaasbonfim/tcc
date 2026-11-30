-- Passos concluídos. Cada um é gravado junto com os artefatos que produziu, e por isso não se repete na retomada.
CREATE TABLE experiment.execution_steps (
  execution_id UUID NOT NULL REFERENCES experiment.executions(id),
  key TEXT NOT NULL,
  detail JSONB NOT NULL DEFAULT '{}',
  started_at TIMESTAMPTZ NOT NULL,
  finished_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  PRIMARY KEY(execution_id,key)
);

CREATE TABLE experiment.findings (
  id UUID PRIMARY KEY,
  execution_id UUID NOT NULL REFERENCES experiment.executions(id),
  call_id UUID NOT NULL REFERENCES experiment.agent_calls(id),
  position INTEGER NOT NULL,
  kind TEXT NOT NULL CHECK(kind IN ('ambiguidade','omissao','inconsistencia')),
  segments TEXT[] NOT NULL CHECK(cardinality(segments)>0),
  description TEXT NOT NULL,
  justification TEXT NOT NULL,
  UNIQUE(execution_id,position)
);
CREATE TABLE experiment.doubts (
  id UUID PRIMARY KEY,
  execution_id UUID NOT NULL REFERENCES experiment.executions(id),
  call_id UUID NOT NULL REFERENCES experiment.agent_calls(id),
  segments TEXT[] NOT NULL,
  description TEXT NOT NULL
);

CREATE TABLE experiment.cases (
  id UUID PRIMARY KEY,
  execution_id UUID NOT NULL REFERENCES experiment.executions(id),
  code TEXT NOT NULL,
  rule_code TEXT NOT NULL,
  position INTEGER NOT NULL,
  status TEXT NOT NULL DEFAULT 'elaborated' CHECK(status IN ('elaborated','not_automatable','no_test','structural_failure','impediment','in_review','withheld',
    'released','executed','in_correction','closed','return_refused','unresolved','open_at_limit')),
  status_reason TEXT,
  classification TEXT,
  UNIQUE(execution_id,code),
  UNIQUE(execution_id,position),
  CHECK(status NOT IN ('closed','return_refused','open_at_limit') OR classification IS NOT NULL)
);
CREATE TABLE experiment.case_versions (
  id UUID PRIMARY KEY,
  case_id UUID NOT NULL REFERENCES experiment.cases(id),
  version INTEGER NOT NULL CHECK(version>0),
  content JSONB NOT NULL,
  call_id UUID NOT NULL REFERENCES experiment.agent_calls(id),
  cycle INTEGER NOT NULL CHECK(cycle>=0),
  foundation JSONB,
  UNIQUE(case_id,version),
  CHECK((version=1)=(foundation IS NULL))
);

CREATE TABLE experiment.unit_tests (
  id UUID PRIMARY KEY,
  case_id UUID NOT NULL REFERENCES experiment.cases(id),
  case_version_id UUID NOT NULL REFERENCES experiment.case_versions(id),
  version INTEGER NOT NULL CHECK(version>0),
  cycle INTEGER NOT NULL CHECK(cycle>=0),
  round INTEGER NOT NULL CHECK(round>=0),
  package TEXT,
  code TEXT NOT NULL,
  call_id UUID NOT NULL REFERENCES experiment.agent_calls(id),
  UNIQUE(case_id,version)
);
CREATE TABLE experiment.reviews (
  id UUID PRIMARY KEY,
  unit_test_id UUID NOT NULL REFERENCES experiment.unit_tests(id),
  cycle INTEGER NOT NULL CHECK(cycle>=0),
  round INTEGER NOT NULL CHECK(round>=0),
  decision TEXT NOT NULL CHECK(decision IN ('liberado','devolvido')),
  problems JSONB NOT NULL,
  call_id UUID NOT NULL REFERENCES experiment.agent_calls(id),
  UNIQUE(unit_test_id)
);
CREATE TABLE experiment.test_executions (
  id UUID PRIMARY KEY,
  unit_test_id UUID NOT NULL REFERENCES experiment.unit_tests(id),
  cycle INTEGER NOT NULL CHECK(cycle>=0),
  status TEXT NOT NULL,
  result JSONB NOT NULL,
  duration_ms BIGINT NOT NULL,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  UNIQUE(unit_test_id)
);
CREATE TABLE experiment.verdicts (
  id UUID PRIMARY KEY,
  test_execution_id UUID NOT NULL UNIQUE REFERENCES experiment.test_executions(id),
  cycle INTEGER NOT NULL CHECK(cycle>=0),
  classification TEXT NOT NULL CHECK(classification IN ('conforme','divergencia','erro_do_teste','erro_de_ambiente','requisito_ambiguo','inconclusivo')),
  content JSONB NOT NULL,
  call_id UUID NOT NULL REFERENCES experiment.agent_calls(id)
);
-- `cycle` é o ciclo aberto pela devolução. Recusada, ela não abre ciclo.
CREATE TABLE experiment.returns (
  id UUID PRIMARY KEY,
  case_id UUID NOT NULL REFERENCES experiment.cases(id),
  verdict_id UUID NOT NULL UNIQUE REFERENCES experiment.verdicts(id),
  cycle INTEGER NOT NULL CHECK(cycle>0),
  reason TEXT NOT NULL CHECK(reason IN ('D1','D2','D3','D4','D5')),
  evidence JSONB NOT NULL,
  accepted BOOLEAN NOT NULL,
  refusal TEXT,
  answer TEXT CHECK(answer IN ('manter_caso','corrigir_caso','nao_resolvido')),
  guidance TEXT,
  answer_call_id UUID REFERENCES experiment.agent_calls(id),
  resolved BOOLEAN,
  CHECK(accepted=(refusal IS NULL)),
  CHECK(accepted OR answer IS NULL)
);
CREATE INDEX cases_execution ON experiment.cases(execution_id,rule_code,position);
