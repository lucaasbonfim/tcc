-- Conferência de uma amostra dos segmentos contra o documento original, feita em planilha antes do congelamento.
CREATE TABLE experiment.segment_checks (
  set_id UUID PRIMARY KEY REFERENCES experiment.segment_sets(id),
  segments TEXT[] NOT NULL CHECK(cardinality(segments)>0),
  population INTEGER NOT NULL CHECK(population>=cardinality(segments)),
  created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  answers JSONB,
  file JSONB,
  answered_at TIMESTAMPTZ,
  CHECK((answers IS NULL)=(answered_at IS NULL) AND (answers IS NULL)=(file IS NULL))
);
CREATE FUNCTION experiment.protect_segment_check() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
  IF TG_OP='DELETE' OR OLD.answers IS NOT NULL OR NEW.segments<>OLD.segments THEN
    RAISE EXCEPTION 'Registro preservado não pode ser alterado.' USING ERRCODE='integrity_constraint_violation';
  END IF;
  RETURN NEW;
END $$;
CREATE TRIGGER segment_checks_preserved BEFORE UPDATE OR DELETE ON experiment.segment_checks FOR EACH ROW EXECUTE FUNCTION experiment.protect_segment_check();
