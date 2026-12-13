// Wiki Renaissance pilot: portable Inox table verbs; JS is the data/output boundary.
import { readFileSync } from 'node:fs';
import { pathToFileURL } from 'node:url';
import { VM } from '../../experiments/javascript-inox/toy-runner.js';

const library = readFileSync(new URL('../../lib/web-table.nox', import.meta.url), 'utf8');
const entity = c => '&#' + c.codePointAt(0) + ';';
const escape = (text, format) => String(text).replace(/[\r\n]/g, ' ')
  .replace(format === 'md' ? /[&<>"'|\[\]\\*_`~]/g : /[&<>"']/g, entity);
const literal = s => JSON.stringify(s);
export function tableProgram({columns, rows}, format) {
  if (!['md','html'].includes(format) || !Array.isArray(columns) || !columns.length ||
      !columns.every(c=>typeof c==='string') || !Array.isArray(rows) ||
      rows.some(r=>!Array.isArray(r)||r.length!==columns.length)) throw Error('Invalid table');
  const cell = v => {
    if(typeof v==='string') return literal(escape(v,format));
    if(!v || typeof v.label!=='string' || typeof v.href!=='string' ||
      !/^[a-z0-9][a-z0-9-]*\.(md|html)$/.test(v.href)) throw Error('Invalid local cell link');
    return literal(escape(v.label,format))+' '+literal(v.href)+' '+format+'.link';
  };
  const row = (cells, head=false) => format+'.row.begin '+cells.map(c=>cell(c)+' '+
    (format==='html'&&head?'html.head.cell':format+'.cell')).join(' ')+' '+format+'.row.end';
  return [format==='html'?'html.table.begin':'',row(columns,true),
    format==='html'?'html.table.body':'md.row.begin '+columns.map(()=> 'md.rule.cell').join(' ')+' md.row.end',
    ...rows.map(r=>row(r)),format==='html'?'html.table.end':''].filter(Boolean).join('\n');
}
export function renderTable(model, format='md') {
  const vm=new VM({maxSteps:500000}), output=[];
  vm.primitive('out',v=>output.push(String(v.pop().value)));
  vm.primitive('text.join',v=>{
    const b=v.pop().value,a=v.pop().value;
    if(typeof a!=='string'||typeof b!=='string')throw Error('expected text');
    v.push({name:'',type:'literal',value:a+b});
  });
  vm.evaluate(library+'\n'+tableProgram(model,format));
  if(vm.DSP||vm.CSP||vm.frames.size)throw Error('unbalanced Inox table');
  return output.join('');
}
if(process.argv[1] && import.meta.url===pathToFileURL(process.argv[1]).href)
  process.stdout.write(renderTable(JSON.parse(readFileSync(0,'utf8')),process.argv[2]||'md'));
