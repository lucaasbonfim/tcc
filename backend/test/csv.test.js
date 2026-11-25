import test from 'node:test';
import assert from 'node:assert/strict';
import { csvCell } from '../src/research/shared/csv.js';

test('célula de CSV escapa delimitadores e fórmulas', () => {
  assert.equal(csvCell('a,"b"'),'"a,""b"""');
  assert.equal(csvCell('=SUM(1)'), '"\'=SUM(1)"');
});
