CREATE EXTENSION IF NOT EXISTS vector;

-- Um índice por conjunto congelado (requisitos) ou por versão do código, para cada modelo de embeddings.
CREATE TABLE experiment.retrieval_indexes (
  id UUID PRIMARY KEY,
  kind TEXT NOT NULL CHECK(kind IN ('requirements','code')),
  segment_set_id UUID REFERENCES experiment.segment_sets(id),
  code_version_id UUID REFERENCES research.code_versions(id),
  embedding_model TEXT NOT NULL,
  embedding_digest TEXT NOT NULL,
  dimensions INTEGER NOT NULL CHECK(dimensions>0),
  content_sha256 CHAR(64) NOT NULL,
  unit_count INTEGER NOT NULL CHECK(unit_count>0),
  elapsed_ms BIGINT NOT NULL,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  CHECK((kind='requirements')=(segment_set_id IS NOT NULL)),
  CHECK((kind='code')=(code_version_id IS NOT NULL))
);
CREATE UNIQUE INDEX retrieval_indexes_requirements ON experiment.retrieval_indexes(segment_set_id,embedding_digest) WHERE kind='requirements';
CREATE UNIQUE INDEX retrieval_indexes_code ON experiment.retrieval_indexes(code_version_id,embedding_digest) WHERE kind='code';

CREATE TABLE experiment.retrieval_units (
  index_id UUID NOT NULL REFERENCES experiment.retrieval_indexes(id),
  key TEXT NOT NULL,
  path TEXT,
  symbol TEXT NOT NULL,
  kind TEXT NOT NULL CHECK(kind IN ('segment','class','method','file')),
  content TEXT NOT NULL,
  search TSVECTOR NOT NULL,
  embedding vector NOT NULL,
  PRIMARY KEY(index_id,key)
);
CREATE INDEX retrieval_units_search ON experiment.retrieval_units USING gin(search);

CREATE TABLE experiment.retrievals (
  id UUID PRIMARY KEY,
  execution_id UUID NOT NULL REFERENCES experiment.executions(id),
  index_id UUID NOT NULL REFERENCES experiment.retrieval_indexes(id),
  task TEXT NOT NULL,
  query TEXT NOT NULL,
  parameters JSONB NOT NULL,
  results JSONB NOT NULL,
  elapsed_ms BIGINT NOT NULL,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now()
);
CREATE INDEX retrievals_execution ON experiment.retrievals(execution_id,created_at);
