import {test} from 'node:test';
import assert from 'node:assert/strict';
import {renderTable} from './render.mjs';
test('same data, two projections, escaping and links',()=>{
  const model={columns:['Nom','Naissance'],rows:[[{label:'A & B <script>',href:'personne-a.md'},'1704 | 1710']]};
  assert.equal(renderTable(model),'| Nom | Naissance |\n| --- | --- |\n| [A &#38; B &#60;script&#62;](personne-a.md) | 1704 &#124; 1710 |\n');
  assert.match(renderTable(model,'html'),/<td><a href='personne-a.md'>A &#38; B &#60;script&#62;<\/a><\/td>/);
  assert.throws(()=>renderTable({columns:['X'],rows:[[{label:'A',href:'javascript:alert(1)'}]]}));
  assert.throws(()=>renderTable({columns:['X'],rows:[[]]}));
});
test('arbitrary width and empty body',()=>{
  assert.equal(renderTable({columns:['A','B','C'],rows:[]}), '| A | B | C |\n| --- | --- | --- |\n');
});
