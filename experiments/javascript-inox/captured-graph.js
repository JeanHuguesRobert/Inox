// GPT-6.2 under Jean Hugues Noël Robert's direction, #41, 2026-11-29.
// Bounded JavascriptInox graph experiment, not XNX or a snapshot ABI.
// Only straight-line blocks, explicitly supported primitives, scalar Cells
// and boxes. Graph IDs are local to the document, not source VM addresses.
export const FORMAT = 'inox.experimental.captured-graph.v0';
const primitives = new Set(['dup', 'drop', 'swap', '+', '*', 'at', 'at!', 'run', 'block.return']);
const scalar = v => v === null || typeof v === 'string' || typeof v === 'boolean' ||
  (typeof v === 'number' && Number.isFinite(v) && !Object.is(v, -0));
function requireThat(ok, message) { if (!ok) throw Error('Inox graph: ' + message); }
const named = c => c && typeof c.name === 'string';
const idle = vm => requireThat(vm.IP === null && vm.definition === null && vm.CSP === 0,
  'VM must be idle');
function primitive(vm, name) {
  const address = vm.words.get(name);
  requireThat(primitives.has(name) && vm.primitiveEntries.has(address) &&
    vm.cells[address]?.type === 'primitive', 'unsupported primitive ' + name);
  return vm.cells[address].value;
}
export function captureGraph(vm, roots) {
  idle(vm);
  requireThat(Array.isArray(roots) && roots.length > 0, 'expected roots');
  const nodes = [], boxes = new Map(), code = new Map();
  function reference(kind, identity, map, fill) {
    if (map.has(identity)) return map.get(identity);
    const id = nodes.length, node = {kind};
    map.set(identity, id);
    nodes.push(node); // register before traversing: cycles and aliases
    fill(node);
    return id;
  }
  function cell(c) {
    requireThat(named(c), 'invalid Cell name');
    const {name, type, value} = c;
    if (type === 'literal' && scalar(value) || type === 'void' && value === null)
      return {name, type, value};
    if (type === 'box') {
      requireThat(value && typeof value === 'object' && value.cell, 'invalid box');
      return {name, type, ref: reference('box', value, boxes, n => { n.cell = cell(value.cell); })};
    }
    if (type === 'block') {
      requireThat(Number.isSafeInteger(value) && value >= 0 && value < vm.cells.length,
        'invalid block entry');
      return {name, type, ref: reference('code', value, code, n => {
        n.instructions = [];
        for (let ip = value; ip < vm.cells.length; ip++) {
          const c = vm.cells[ip];
          requireThat(named(c), 'invalid instruction');
          if (c.type === 'return') {
            n.instructions.push({name:c.name, type:'return'});
            return;
          }
          if (c.type === 'primitive') {
            requireThat(primitive(vm, c.name) === c.value, 'rebound primitive ' + c.name);
            n.instructions.push({name:c.name, type:'primitive'});
            // Source anonymous blocks end with block.return, captured blocks
            // with return. Do not scan into the enclosing definition.
            if (c.name === 'block.return') return;
          } else if (c.type === 'runtime-literal') {
            n.instructions.push({name:c.name, type:c.type, cell:cell(c.value)});
          } else if (c.type === 'literal' && scalar(c.value)) {
            n.instructions.push(cell(c));
          } else throw Error('Inox graph: unsupported instruction ' + c.type);
        }
        throw Error('Inox graph: unterminated block');
      })};
    }
    throw Error('Inox graph: unsupported Cell ' + type);
  }
  const encodedRoots = roots.map(cell);
  return {format:FORMAT, roots:encodedRoots, nodes};
}
export function loadGraph(vm, graph) {
  idle(vm);
  requireThat(graph?.format === FORMAT && Array.isArray(graph.roots) &&
    graph.roots.length > 0 && Array.isArray(graph.nodes), 'invalid graph');
  const {nodes, roots} = graph;
  // Validate every node and resolve imports before touching the destination.
  function checkCell(c) {
    requireThat(named(c), 'invalid Cell name');
    if (c.type === 'literal') requireThat(scalar(c.value), 'invalid scalar');
    else if (c.type === 'void') requireThat(c.value === null, 'invalid void');
    else if (c.type === 'box' || c.type === 'block') {
      requireThat(Number.isSafeInteger(c.ref) && c.ref >= 0 &&
        nodes[c.ref]?.kind === (c.type === 'box' ? 'box' : 'code'), 'invalid reference');
    } else throw Error('Inox graph: unsupported Cell ' + c.type);
  }
  const terminal = c => c.type === 'return' || c.type === 'primitive' && c.name === 'block.return';
  const imports = new Map();
  roots.forEach(checkCell);
  for (const n of nodes) {
    requireThat(n && typeof n === 'object', 'invalid node');
    if (n.kind === 'box') checkCell(n.cell);
    else if (n.kind === 'code') {
      const a = n.instructions;
      requireThat(Array.isArray(a) && a.length > 0, 'empty code');
      for (let i = 0; i < a.length; i++) {
        const c = a[i];
        requireThat(named(c), 'invalid instruction');
        requireThat(terminal(c) === (i === a.length - 1), 'invalid block terminator');
        if (c.type === 'primitive') imports.set(c.name, primitive(vm, c.name));
        else if (c.type === 'runtime-literal') checkCell(c.cell);
        else if (c.type === 'literal') checkCell(c);
        else requireThat(c.type === 'return', 'unsupported instruction ' + c.type);
      }
    } else throw Error('Inox graph: unsupported node ' + n.kind);
  }
  // Allocate logical identities once, then link. Code addresses are relocated
  // against the destination's current Cell array. No dictionary mutations.
  let next = vm.cells.length;
  const identities = nodes.map(n => {
    if (n.kind === 'box') return {cell:null};
    const entry = next;
    next += n.instructions.length;
    return entry;
  });
  const decode = c => ({
    name:c.name, type:c.type,
    value:c.type === 'box' || c.type === 'block' ? identities[c.ref] : c.value
  });
  for (let i = 0; i < nodes.length; i++) {
    const n = nodes[i];
    if (n.kind === 'box') identities[i].cell = decode(n.cell);
    else for (const c of n.instructions) {
      vm.alloc(c.type === 'primitive' ? {name:c.name,type:c.type,value:imports.get(c.name)} :
        c.type === 'runtime-literal' ? {name:c.name,type:c.type,value:decode(c.cell)} :
        c.type === 'return' ? {name:c.name,type:c.type,value:null} : decode(c));
    }
  }
  return roots.map(decode);
}
