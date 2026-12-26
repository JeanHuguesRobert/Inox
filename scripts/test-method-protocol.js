// AbstractInox receiver-last invariant — Principal decision 2026-12-13.
// GPT-6.2 under JHR; #34/#42. One set of observable expectations.
import assert from 'node:assert/strict';
import {spawnSync} from 'node:child_process';
import {fileURLToPath} from 'node:url';
const cwd=fileURLToPath(new URL('..',import.meta.url));
const cases=[
 ['parenthesized run uses current method', 'to p 0 { 1 + } >b from: 1 to: 5 do: { $b .run() }; out. p','5'],
 ['block argument and parenthesized call agree', 'to integer.apply >n >b $n $b run. to integer.apply{ integer.apply. to p 5 .apply{ 2 * } out 5 .apply( { 2 * } ) out. p','1010'],
 ['parenthesized method preserves dynamic redefinition', 'to integer.calc drop 1. to p 0 .calc() out /integer /calc { drop 2 } define-method 0 .calc() out. p','12'],
 ['literal zero tag dispatch agrees across syntax forms', 'to integer.void drop 42. to integer.interpret drop drop 99. to p 1 .void out "|" out 1 .void() out. p','42|42'],
 ['postfix two arguments in order','to p sample/class{ thing/superclass calc/it-method{ >b >a $a out $b out } } 3 7 sample/make{ } .calc. p','37'],
 ['parenthesized two arguments in order','to p sample/class{ thing/superclass calc/it-method{ >b >a $a out $b out } } sample/make{ } .calc( 3, 7 ). p','37'],
 ['inherited two arguments in order','to p sample/class{ thing/superclass calc/it-method{ >b >a $a out $b out } } child/class{ sample/superclass } child/make{ } .calc( 3, 7 ). p','37'],
 ['raw method sees receiver at top','to p sample/class{ thing/superclass raw/method{ drop out out } } 3 7 sample/make{ } .raw. p','73'],
 ['dynamic tag preserves receiver','to p sample/class{ thing/superclass calc/it-method{ >b >a $a out $b out } } 3 7 sample/make{ } /calc run-method. p','37'],
 ['keyword selector and argument order','to integer.a:b: drop >b >a $a out $b out. to p 0 .a: 3 b: 7 ;. p','37'],
 ['unknown name is interpret argument','to integer.interpret >target >name $target out "|" out $name out. to p 9 "never-seen-method-20261213" run-method-by-name. p','9|never-seen-method-20261213'],
 ['path call preserves arguments','to p sample/class{ thing/superclass calc/it-method{ >b >a $a out $b out } relay/it-method{ @calc( 3, 7 ) } } sample/make{ } .relay. p','37'],
 ['nested path with owning receiver and balanced stack','to p aa/class{ thing/superclass value/attribute calc/it-method{ >b >a @value out $a out $b out } } bb/class{ thing/superclass relay/it-method{ @child.calc( 3, 7 ) } } bb/make{ aa/make{ 9 :value } :child } >obj data-depth >before $obj .relay $obj .relay data-depth $before - out. p','9379370'],
 ['path no arguments','to p sample/class{ thing/superclass ping/it-method{ 42 } relay/it-method{ @ping() } } sample/make{ } .relay out. p','42'],
 ['block argument receiver','to p array[] >a 7 $a .push 8 $a .push $a .each{ out }. p','78'],
 ['nested argument call','to p array[] >a array[] >b $a .push( $b .length ) 0 $a .get out. p','0'],
 ['map two arguments','to p map[] >m $m .set( /k, 42 ) $m .at( /k ) out. p','42'],
 ['contains positive and negative','to p if: ( "abcd" .contains?( "bc" ) ) then: { "T" out } else: { "F" out }; if: ( "bc" .contains?( "abcd" ) ) then: { "T" out } else: { "F" out };. p','TF'],
 ['prefix and suffix','to p if: ( "abcd" .starts-with?( "ab" ) ) then: { "T" out } else: { "F" out }; if: ( "abcd" .ends-with?( "cd" ) ) then: { "T" out } else: { "F" out };. p','TT'],
 ['longer suffix is false','to p if: ( "ab" .ends-with?( "abc" ) ) then: { "T" out } else: { "F" out };. p','F'],
 ['repeat and zero count','to p "ab" .repeat( 3 ) out "|" out "ab" .repeat( 0 ) text.length out. p','ababab|0'],
 ['replace two args and repeated matches','to p "abcbb" .replace( "b", "X" ) out. p','aXcXX'],
 ['replace no match and deletion','to p "abc" .replace( "q", "X" ) out "|" out "abba" .replace( "b", "" ) out. p','abc|aa'],
 ['split preserves empty fields','to p ",a,,b," .split( "," ) >a $a .length out "|" out $a .each{ out "|" out }. p','5||a||b||'],
 ['split no match and empty text','to p "abc" .split( "," ) >a $a .length out 0 $a .get out "|" out "" .split( "," ) .length out. p','1abc|1'],
 ['empty replace pattern fails rather than loops','to p try: { "abc" .replace( "", "x" ) drop "BAD" out } catch: { >e $e out };. p','empty-replace-pattern'],
 ['empty split separator fails rather than loops','to p try: { "abc" .split( "" ) drop "BAD" out } catch: { >e $e out };. p','empty-split-separator'],
 ['qualified method entry matches dynamic call','to p 3 "ab" text.repeat out "|" out "b" "X" "abc" text.replace out. p','ababab|aXc'],
 ["three levels including member it", "to p aa/class{ thing/superclass calc/it-method{ >b >a $a out $b out } } bb/class{ thing/superclass } cc/class{ thing/superclass relay/it-method{ @child.it.calc( 3, 7 ) } } cc/make{ bb/make{ aa/make{ } :it } :child } .relay. p", "37"],
 ["scalar final receiver", "to p aa/class{ thing/superclass relay/it-method{ @n.succ() } } aa/make{ 41 :n } .relay out. p", "42"],
 ["path block", "to p aa/class{ thing/superclass relay/it-method{ @items.each{ out } } } array[] >a 7 $a .push 8 $a .push aa/make{ $a :items } .relay. p", "78"],
 ["path returns reference from temporary owner", "to p aa/class{ thing/superclass relay/it-method{ @child.lowercase() } } aa/make{ \"HELLO\" :child } .relay out. p", "hello"],
 ["restore outer it after path", "to p aa/class{ thing/superclass value/attribute calc/it-method{ @value } } bb/class{ thing/superclass value/attribute relay/it-method{ @child.calc() out @value out } } bb/make{ aa/make{ 7 :value } :child 9 :value } .relay. p", "79"],
 ["inherited path with nested args", "to p aa/class{ thing/superclass calc/it-method{ >a $a 1 + } } child/class{ aa/superclass } bb/class{ thing/superclass relay/it-method{ @child.calc( @n.succ() ) } } bb/make{ child/make{ } :child 40 :n } .relay out. p", "42"],
 ['qualified and dynamic push agree','to p stack[] >s 7 $s stack.push 8 $s .push $s .pop out $s .pop out array[] >a 9 $a array.push 6 $a .push 0 $a .get out 1 $a .get out. p','8796'],
 ['same method identity survives cache clear and redefinition','to integer.combine drop. to p 3 7 integer.combine out 3 7 .combine out all/ all/ clear-method-cache 3 7 .combine out /integer /combine { drop drop 42 } define-method 3 7 integer.combine out 3 7 .combine out 3 7 /integer.combine as-verb run out. p','33334242'],
 ['qualified and dynamic enqueue agree','to p queue[] >q 7 $q queue.enqueue 8 $q .enqueue $q .dequeue out $q .dequeue out $q .length out. p','780'],
 ['qualified and dynamic list push agree','to p list[] >q 7 $q list.push 8 $q .push $q .each{ out }. p','78'],
 ['zero capacity array set allocates storage','to p array[] >a $a array.capacity out 0 7 $a .set 0 9 $a .set 0 $a .get out $a array.capacity out $a .length out. p','0911'],
 ['array set grows through shared aliases','to p array[] >a $a >b from: 0 to: 99 do: { ii ii $a .set }; 0 $b .get out "|" out 99 $b .get out "|" out $b .length out. p','0|99|100'],
 ['negative array index updates last element','to p array[] >a 0 7 $a .set 1 8 $a .set -1 9 $a .set -1 $a .get out $a .length out. p','92'],
 ['stack push consumes a sole owner and value','to p data-depth >before "temporary" stack[] stack.push data-depth $before - out. p','0'],
 ['qualified queue.push uses same convention','to p queue[] >q 7 $q queue.push 8 $q queue.enqueue $q .dequeue out $q .dequeue out. p','78'],
 ['push forms share one dictionary identity','to p stack[] >s 7 $s stack.push 8 $s .push $s .push( 9 ) $s .pop out $s .pop out $s .pop out. p','987'],
 ['indexed mutation has the same argument order','to p array[] >a 0 7 $a array.put 1 8 $a stack.put $a .set( 0, 9 ) 0 $a .get out 1 $a .get out $a .length out. p','982'],
 ['stack put preserves forwarded growth','to p stack[] >s 0 7 $s stack.put 1 8 $s stack.put -1 9 $s stack.put 0 $s stack.fetch out 1 $s stack.fetch out. p','79'],
];
for(const [name,source,expected] of cases){
 const r=spawnSync(process.execPath,['bin/inox.js','-e',source],{cwd,encoding:'utf8',timeout:15000,env:{...process.env,INOX_WITH_L9:'1',INOX_FULL:'0',INOX_L9:'0'}});
 assert.ifError(r.error);assert.equal(r.status,0,name+': '+r.stdout+r.stderr);assert.equal(r.stdout,expected,name);
 assert.doesNotMatch(r.stdout+r.stderr,/FATAL:|missing-method|missing-verb|Assert failure|Assertion failed|Parser\. Undefined verb/);
 console.log('PASS '+name);
}

const failures=[
 ['missing member stops caller','to p aa/class{ thing/superclass relay/it-method{ @missing.succ() "BAD" out } } aa/make{ } .relay "AFTER" out. p','Object variable not found, named missing'],
 ['scalar intermediate stops caller','to p aa/class{ thing/superclass relay/it-method{ @n.child.succ() "BAD" out } } aa/make{ 7 :n } .relay "AFTER" out. p','run-@method: path target is not an object'],
 ['array set rejects index before first element','to p array[] >a 0 7 $a .set -2 9 $a .set "AFTER" out. p','array.put, index out of range'],
 ['array get rejects index before first element','to p array[] >a 0 7 $a .set -2 $a .get drop "AFTER" out. p','array.get, index out of range'],
 ['array set rejects unallocated sparse gap','to p array[] >a 2 9 $a .set "AFTER" out. p','array.put, index out of range'],
 ['array get rejects empty array','to p array[] >a 0 $a .get drop "AFTER" out. p','array.get, index out of range'],
 ['obsolete push order rejected','to p stack[] 7 stack.push "AFTER" out. p','stack.push: expected value and receiver'],
 ['indexed mutation rejects wrong receiver','to p 0 7 9 stack.put "AFTER" out. p','stack.put: expected index, value and receiver'],
];
for(const [name,source,diagnostic] of failures){
 const r=spawnSync(process.execPath,['bin/inox.js','-e',source],{cwd,encoding:'utf8',timeout:15000,env:{...process.env,INOX_WITH_L9:'1',INOX_FULL:'0',INOX_L9:'0'}});
 assert.ifError(r.error);assert.equal(r.status,1,name);assert.ok(r.stdout.includes('FATAL: '+diagnostic),name);
 assert.doesNotMatch(r.stdout,/BAD|AFTER/,name);
 console.log('PASS '+name);
}
console.log('Method protocol: '+(cases.length+failures.length)+'/'+(cases.length+failures.length));
