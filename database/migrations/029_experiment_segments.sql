CREATE SCHEMA experiment;

-- Cada importação é uma versão do conjunto de segmentos de um documento.
CREATE TABLE experiment.segment_sets (
  id UUID PRIMARY KEY,
  project_id UUID NOT NULL,
  document_id UUID NOT NULL,
  version INTEGER NOT NULL CHECK(version>0),
  status TEXT NOT NULL DEFAULT 'draft' CHECK(status IN ('draft','frozen')),
  source JSONB NOT NULL,
  warnings JSONB NOT NULL DEFAULT '[]',
  uncovered JSONB NOT NULL,
  content_sha256 CHAR(64),
  created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  frozen_at TIMESTAMPTZ,
  UNIQUE(project_id,version),
  UNIQUE(project_id,id),
  FOREIGN KEY(project_id,document_id) REFERENCES research.documents(project_id,id),
  CHECK((status='frozen')=(frozen_at IS NOT NULL AND content_sha256 IS NOT NULL))
);

CREATE TABLE experiment.segments (
  id UUID PRIMARY KEY,
  set_id UUID NOT NULL REFERENCES experiment.segment_sets(id),
  position INTEGER NOT NULL CHECK(position>0),
  internal_id TEXT NOT NULL,
  original_id TEXT,
  kind TEXT,
  pages INTEGER[] NOT NULL CHECK(cardinality(pages)>0),
  literal_text TEXT NOT NULL CHECK(length(trim(literal_text))>0),
  transcribed BOOLEAN NOT NULL,
  text_check TEXT NOT NULL CHECK(text_check IN ('found','not_found','transcribed')),
  confirmation TEXT CHECK(confirmation IS NULL OR length(trim(confirmation)) BETWEEN 1 AND 2000),
  confirmed_at TIMESTAMPTZ,
  UNIQUE(set_id,internal_id),
  UNIQUE(set_id,position),
  CHECK((confirmation IS NULL)=(confirmed_at IS NULL)),
  CHECK(transcribed=(text_check='transcribed'))
);

-- Depois de congelado, o conjunto não muda nem é apagado.
CREATE FUNCTION experiment.refuse_frozen_set() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
  IF OLD.status='frozen' THEN
    RAISE EXCEPTION 'Conjunto congelado não pode ser alterado.' USING ERRCODE='integrity_constraint_violation';
  END IF;
  IF TG_OP='DELETE' THEN RETURN OLD; END IF;
  RETURN NEW;
END $$;
CREATE TRIGGER segment_sets_frozen BEFORE UPDATE OR DELETE ON experiment.segment_sets
  FOR EACH ROW EXECUTE FUNCTION experiment.refuse_frozen_set();

CREATE FUNCTION experiment.refuse_frozen_child() RETURNS trigger LANGUAGE plpgsql AS $$
DECLARE
  target UUID;
BEGIN
  IF TG_OP='DELETE' THEN target := OLD.set_id; ELSE target := NEW.set_id; END IF;
  IF TG_OP='UPDATE' AND OLD.set_id<>NEW.set_id THEN
    RAISE EXCEPTION 'Registro não pode mudar de conjunto.' USING ERRCODE='integrity_constraint_violation';
  END IF;
  IF EXISTS(SELECT 1 FROM experiment.segment_sets WHERE id=target AND status='frozen') THEN
    RAISE EXCEPTION 'Conjunto congelado não pode ser alterado.' USING ERRCODE='integrity_constraint_violation';
  END IF;
  IF TG_OP='DELETE' THEN RETURN OLD; END IF;
  RETURN NEW;
END $$;
CREATE TRIGGER segments_frozen BEFORE INSERT OR UPDATE OR DELETE ON experiment.segments
  FOR EACH ROW EXECUTE FUNCTION experiment.refuse_frozen_child();
