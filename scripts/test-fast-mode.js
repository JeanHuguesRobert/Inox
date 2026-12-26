// GPT-6.2 under Jean Hugues Noel Robert, 2026-12-26. FBF #42.
import assert from 'node:assert/strict';
import {spawnSync} from 'node:child_process';
const [exe, mode='dynamic'] = process.argv.slice(2);
assert.ok(['dynamic','static'].includes(mode));
const fixed=mode==='static';
const cmd=exe||process.execPath, prefix=exe?[]:['bin/inox.js'];
const cases=[
 ['enable, disable, previous state', 'to p 1 2 = fast! drop fast? value-of out "|" out 1 1 = fast! value-of out "|" out fast? value-of out "|" out 1 2 = fast! value-of out "|" out fast? value-of out . p', fixed?'1|1|1|1|1':'0|0|1|1|0'],
 ['idempotent settings','to p 1 2 = fast! drop 1 2 = fast! value-of out "|" out 1 1 = fast! drop 1 1 = fast! value-of out . p',fixed?'1|1':'0|1'],
 ['save and restore normal','to p 1 2 = fast! drop 1 1 = fast! >saved fast? value-of out "|" out $saved fast! drop fast? value-of out . p',fixed?'1|1':'1|0'],
 ['save and restore fast','to p 1 1 = fast! drop 1 2 = fast! >saved fast? value-of out "|" out $saved fast! drop fast? value-of out . p',fixed?'1|1':'0|1'],
 ['result is boolean with fast? name; preserve lower data','to p 17 1 1 = fast! dup type-of out "|" out name-of out "|" out out . p','boolean|fast?|17'],
];
let passed=0;
for(const boot of ['0','1'])for(const [label,source,expected] of cases){
 const r=spawnSync(cmd,[...prefix,'-e',source],{encoding:'utf8',timeout:20000,env:{...process.env,INOX_WITH_L9:boot,INOX_FULL:'0',INOX_L9:'0',INOX_TEST:'0',INOX_SMOKE:'0'}});
 assert.ifError(r.error);
 assert.equal(r.status,0,label+' '+r.stdout+r.stderr);
 assert.equal(r.stdout.replace(/^cli-stdlib\.nox \(basic old-school\) loaded/,''),expected,label+' boot='+boot+' '+mode);
 passed++;
}
console.log('Fast mode previous-state contract: '+passed+'/'+passed+' ('+mode+')');
