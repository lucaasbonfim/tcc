-- O gabarito é fechado antes das execuções só pelo hash do arquivo. O conteúdo entra depois que elas terminam.
CREATE TABLE experiment.reference_commitments (
  id UUID PRIMARY KEY,
  project_id UUID NOT NULL REFERENCES research.projects(id),
  kind TEXT NOT NULL CHECK(kind IN ('requirements','divergences')),
  sha256 CHAR(64) NOT NULL,
  registered_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  UNIQUE(project_id,kind)
);
CREATE TABLE experiment.reference_items (
  commitment_id UUID NOT NULL REFERENCES experiment.reference_commitments(id),
  code TEXT NOT NULL,
  position INTEGER NOT NULL,
  content JSONB NOT NULL,
  imported_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  PRIMARY KEY(commitment_id,code),
  UNIQUE(commitment_id,position)
);

-- Uma rodada reúne os itens de várias execuções, embaralhados e sem a origem.
CREATE TABLE experiment.judgement_rounds (
  id UUID PRIMARY KEY,
  project_id UUID NOT NULL REFERENCES research.projects(id),
  kind TEXT NOT NULL CHECK(kind IN ('findings','cases','divergences')),
  name TEXT NOT NULL CHECK(length(trim(name)) BETWEEN 1 AND 120),
  judges TEXT[] NOT NULL CHECK(cardinality(judges) BETWEEN 2 AND 10),
  execution_ids UUID[] NOT NULL CHECK(cardinality(execution_ids)>0),
  parameters JSONB NOT NULL,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now()
);
CREATE TABLE experiment.judgement_items (
  id UUID PRIMARY KEY,
  round_id UUID NOT NULL REFERENCES experiment.judgement_rounds(id),
  code TEXT NOT NULL,
  execution_id UUID NOT NULL REFERENCES experiment.executions(id),
  source_id UUID NOT NULL,
  position INTEGER NOT NULL,
  UNIQUE(round_id,code),
  UNIQUE(round_id,position),
  UNIQUE(round_id,source_id)
);
CREATE TABLE experiment.judgements (
  item_id UUID NOT NULL REFERENCES experiment.judgement_items(id),
  judge TEXT NOT NULL,
  answers JSONB NOT NULL,
  file JSONB NOT NULL,
  imported_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  PRIMARY KEY(item_id,judge)
);
CREATE TABLE experiment.consolidations (
  item_id UUID PRIMARY KEY REFERENCES experiment.judgement_items(id),
  answers JSONB NOT NULL,
  justification TEXT NOT NULL CHECK(length(trim(justification)) BETWEEN 1 AND 4000),
  decided_at TIMESTAMPTZ NOT NULL DEFAULT now()
);

-- Julgamentos individuais não são alterados depois de importados.
CREATE FUNCTION experiment.refuse_change() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
  RAISE EXCEPTION 'Registro preservado não pode ser alterado.' USING ERRCODE='integrity_constraint_violation';
END $$;
CREATE TRIGGER judgements_preserved BEFORE UPDATE OR DELETE ON experiment.judgements FOR EACH ROW EXECUTE FUNCTION experiment.refuse_change();
CREATE TRIGGER reference_items_preserved BEFORE UPDATE OR DELETE ON experiment.reference_items FOR EACH ROW EXECUTE FUNCTION experiment.refuse_change();
CREATE TRIGGER reference_commitments_preserved BEFORE UPDATE OR DELETE ON experiment.reference_commitments FOR EACH ROW EXECUTE FUNCTION experiment.refuse_change();
