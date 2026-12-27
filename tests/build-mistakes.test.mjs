import test from 'node:test';
import assert from 'node:assert/strict';
import {catalog,createDraft,evaluateDraft} from '../demo/core.mjs';
import {examples} from '../demo/drafts.mjs';
import {buildMistakes} from '../demo/build-mistakes.mjs';
import {buildWorksheet,planTestVisitors} from '../demo/worksheet.mjs';
import {confidenceLabels,reviewMapping} from '../demo/mapping-review.mjs';
const c=(signal,operator,value)=>({kind:'condition',signal,operator,value});
const g=(logic,...children)=>({kind:'group',logic,children});
const plan=(...children)=>planTestVisitors(createDraft('Case',g('AND',...children)));
// Written apart from the product code, including the two comparisons the neutral format lacks.
const truth={equals:(a,b)=>a===b,not_equals:(a,b)=>a!==b,at_least:(a,b)=>a>=b,at_most:(a,b)=>a<=b,above:(a,b)=>a>b,below:(a,b)=>a<b};
const passes=(node,v)=>node.kind==='condition'?truth[node.operator](v[node.signal],node.value):node.logic==='AND'?node.children.every(x=>passes(x,v)):node.children.some(x=>passes(x,v));
const every=signals=>signals.reduce((rows,s)=>rows.flatMap(row=>catalog[s].values.map(v=>({...row,[s]:v}))),[{}]);
// Fixed seed, so a failure can be repeated.
let seed=20261227;const random=n=>{seed=(Math.imul(seed,1103515245)+12345)>>>0;return (seed>>>8)%n;};
const pick=list=>list[random(list.length)];
function randomTree(depth=1){
 const children=[],keys=new Set(),size=1+random(3);
 for(let i=0;i<size;i++){
  const signal=pick(Object.keys(catalog)),child=depth<3&&random(4)===0?randomTree(depth+1):c(signal,pick(catalog[signal].operators),pick(catalog[signal].values));
  const key=JSON.stringify(child);if(!keys.has(key)){keys.add(key);children.push(child);}
 }
 return g(pick(['AND','OR']),...children);
}
test('for random audiences, each mistake lists exactly the visitors that differ, and none that matters goes unnoticed',()=>{
 let ready=0,addedRows=0;
 for(let round=0;round<400;round++){
  const tree=randomTree();let draft;try{draft=createDraft('Random',tree);}catch{continue;}
  const p=planTestVisitors(draft),all=every(p.signals);
  if(!p.readyForSignOff){assert.deepEqual([p.mistakes,p.sameResult],[[],[]]);continue;}
  ready++;addedRows+=p.visitors.filter(v=>!v.checks.length).length;
  for(const v of p.visitors)assert.equal(evaluateDraft(draft,v.visitor),v.expect);
  const built=buildMistakes(draft.tree);assert.equal(built.length,p.mistakes.length+p.sameResult.length);
  for(const {text,tree:wrong} of built){
   const matters=all.some(v=>passes(wrong,v)!==passes(draft.tree,v)),listed=p.mistakes.filter(m=>m.text===text);
   if(!matters){assert.ok(p.sameResult.includes(text));continue;}
   const differ=p.visitors.flatMap((v,i)=>passes(wrong,v.visitor)!==passes(draft.tree,v.visitor)?[i+1]:[]);
   assert.ok(differ.length>0,text);assert.deepEqual(listed.map(m=>m.revealedBy),[differ],text);
  }
 }
 assert.ok(ready>100,'enough audiences were tested: '+ready);assert.ok(addedRows>0,'some audiences needed an extra visitor');
});
test('defaults that Adobe documents are among the mistakes',()=>{
 const p=plan(c('pageType','equals','product'),c('cartItems','at_least',1),c('cartItems','at_most',3));
 // Several values in one category are alternatives, so a range can turn into “any number”.
 assert.ok(p.mistakes.some(m=>m.kind==='merged'&&/cart items.*alternatives/.test(m.text)&&m.revealedBy.length));
 assert.ok(p.mistakes.some(m=>/Rule 2 built with “greater than” instead of “at least”/.test(m.text)));
 const either=planTestVisitors(createDraft('Either',examples.find(e=>e.id==='engaged-or-returning').tree));
 assert.ok(either.mistakes.some(m=>/joined with AND instead of OR/.test(m.text)));
});
test('mistakes that listed values cannot show are named, not hidden',()=>{
 const draft=createDraft('Two values',g('AND',c('visitorType','equals','new'))),p=planTestVisitors(draft);
 assert.deepEqual(p.sameResult,[]);
 // Five is the largest listed value, so “at least five” and “equals five” look the same.
 const top=createDraft('Top',g('AND',c('cartItems','at_least',5)));
 assert.ok(planTestVisitors(top).sameResult.some(t=>/“equals” instead of “at least”/.test(t)));
 assert.match(buildWorksheet(top),/testing cannot reveal them: .*“equals” instead of “at least”/);
});
test('the worksheet limits its claim and skips the list when the audience needs fixing',()=>{
 const text=buildWorksheet(createDraft('Fine',examples[0].tree));
 assert.match(text,/### If a result differs/);assert.match(text,/values outside the list and Target’s own behavior are not covered/);
 const impossible=buildWorksheet(createDraft('Broken',examples.find(e=>e.id==='contradiction').tree));
 assert.doesNotMatch(impossible,/If a result differs/);
});
test('confidence describes public pages only, and every condition names a test that would settle it',()=>{
 for(const signal of Object.keys(catalog))for(const operator of catalog[signal].operators)for(const value of catalog[signal].values){
  const review=reviewMapping(createDraft('One',g('AND',c(signal,operator,value)))),[row]=review.conditions;
  assert.ok(Object.hasOwn(confidenceLabels,row.confidence));assert.ok(row.known.length>20&&row.settle.length>20);
  assert.equal(row.confidence==='documented',signal==='visitorType'&&operator==='equals');
  if(operator==='not_equals'||value==='desktop')assert.equal(row.confidence,'open');
  assert.equal(Object.values(review.confidence).reduce((a,b)=>a+b),1);assert.equal(review.apiReady,false);
 }
 const text=buildWorksheet(createDraft('Case',examples[0].tree));
 assert.match(text,/None of these mappings has been tested in Adobe Target/);assert.doesNotMatch(text,/\bverified mapping|confidence score/i);
});
test('a name that Adobe refuses gets a warning, and other names do not',()=>{
 for(const name of ['=Sale','+Plus','-Minus','!Not','@Team'])assert.match(buildWorksheet(createDraft(name,examples[0].tree)),/Rename this audience before building it/,name);
 for(const name of ['Sale = yes','Returning'])assert.doesNotMatch(buildWorksheet(createDraft(name,examples[0].tree)),/Rename this audience/);
});
