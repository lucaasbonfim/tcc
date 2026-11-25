-- Regras de negócio selecionadas pelo pesquisador. Um segmento pode sustentar mais de uma regra.
CREATE TABLE experiment.rules (
  id UUID PRIMARY KEY,
  set_id UUID NOT NULL REFERENCES experiment.segment_sets(id),
  position INTEGER NOT NULL CHECK(position>0),
  code TEXT NOT NULL,
  statement TEXT NOT NULL CHECK(length(trim(statement)) BETWEEN 1 AND 2000),
  UNIQUE(set_id,code),
  UNIQUE(set_id,position),
  UNIQUE(set_id,id)
);
ALTER TABLE experiment.segments ADD CONSTRAINT segments_set_identity UNIQUE(set_id,id);
CREATE TABLE experiment.rule_segments (
  set_id UUID NOT NULL,
  rule_id UUID NOT NULL,
  segment_id UUID NOT NULL,
  PRIMARY KEY(rule_id,segment_id),
  FOREIGN KEY(set_id,rule_id) REFERENCES experiment.rules(set_id,id),
  FOREIGN KEY(set_id,segment_id) REFERENCES experiment.segments(set_id,id)
);
CREATE TRIGGER rules_frozen BEFORE INSERT OR UPDATE OR DELETE ON experiment.rules
  FOR EACH ROW EXECUTE FUNCTION experiment.refuse_frozen_child();
CREATE TRIGGER rule_segments_frozen BEFORE INSERT OR UPDATE OR DELETE ON experiment.rule_segments
  FOR EACH ROW EXECUTE FUNCTION experiment.refuse_frozen_child();
