import test from 'node:test';
import assert from 'node:assert/strict';
import {catalog,createDraft,evaluateDraft} from '../demo/core.mjs';
import {reviewMapping} from '../demo/mapping-review.mjs';
import {buildWorksheet} from '../demo/worksheet.mjs';
const condition=(signal,operator,value)=>({kind:'condition',signal,operator,value});
const draft=(...children)=>createDraft('Mapping fixture',{kind:'group',logic:'AND',children});
test('documented visitor concept remains advisory; no API request is emitted',()=>{
 const review=reviewMapping(draft(condition('visitorType','equals','returning')));
 assert.equal(review.apiReady,false);assert.equal(review.scope,'documentation-only');assert.equal(review.conditions[0].status,'documented-concept');assert.equal(review.conditions[0].category,'Visitor Profile');assert.ok(!('targetRule' in review));
});
test('nested signal mapping remains site-contract-dependent, preserving numeric and negation cautions',()=>{
 const value=draft(condition('visitorType','not_equals','new'),{kind:'group',logic:'OR',children:[condition('deviceType','equals','tablet'),condition('pageType','equals','product'),condition('locale','equals','pt-BR'),condition('cartItems','at_least',2)]});
 const review=reviewMapping(value);
 assert.deepEqual(review.conditions.map(c=>c.path),['1','2.1','2.2','2.3','2.4']);assert.ok(review.conditions.every(c=>c.status==='requires-site-contract'));assert.match(review.conditions[0].note,/practitioner confirms that this exclusion can be built/);assert.match(review.conditions[4].note,/numeric comparison/);assert.equal(review.apiReady,false);
 assert.throws(()=>reviewMapping({...value,vendorCompatibility:'verified'}));
});

test('same-parameter AND is explicitly flagged at the group boundary; OR-only alternatives are not',()=>{
 const range=draft({kind:'group',logic:'AND',children:[condition('cartItems','at_least',1),condition('cartItems','at_most',3)]});
 const r=reviewMapping(range);assert.equal(r.schema,'harrier-adobe-review/4');
 assert.deepEqual(r.groupRisks.map(({path,signal,code})=>({path,signal,code})),[{path:'1',signal:'cartItems',code:'same-parameter-and'}]);
 assert.match(r.groupRisks[0].note,/custom expressions/);assert.equal(r.apiReady,false);
 const choices=draft({kind:'group',logic:'OR',children:[condition('pageType','equals','product'),condition('pageType','equals','homepage')]});
 assert.equal(reviewMapping(choices).groupRisks.length,0);
 const nested=draft(condition('pageType','not_equals','checkout'),{kind:'group',logic:'OR',children:[condition('pageType','equals','product'),condition('pageType','equals','homepage')]});
 assert.deepEqual(reviewMapping(nested).groupRisks.map(x=>[x.path,x.signal]),[['root','pageType']]);
});

const risks=tree=>reviewMapping(createDraft('Risk fixture',tree)).groupRisks.map(r=>[r.path,r.signal,r.code]);
const group=(logic,...children)=>({kind:'group',logic,children});
test('OR across different signals is flagged because the documented category default is AND',()=>{
 assert.deepEqual(risks(group('OR',condition('visitorType','equals','returning'),condition('pageType','equals','checkout'))),[['root','pageType, visitorType','cross-signal-or']]);
 assert.deepEqual(risks(group('AND',condition('locale','equals','en-US'),group('OR',condition('visitorType','equals','returning'),condition('deviceType','equals','tablet')))),[['2','deviceType, visitorType','cross-signal-or']]);
 assert.deepEqual(risks(group('AND',condition('visitorType','equals','returning'),condition('pageType','equals','checkout'))),[]);
});
test('OR over one signal is flagged only when an operator other than equals is involved',()=>{
 assert.deepEqual(risks(group('OR',condition('pageType','equals','product'),condition('pageType','equals','homepage'))),[]);
 assert.deepEqual(risks(group('OR',condition('pageType','not_equals','product'),condition('pageType','not_equals','homepage'))),[['root','pageType','same-parameter-or-operators']]);
 assert.deepEqual(risks(group('OR',condition('cartItems','at_most',0),condition('cartItems','at_least',4))),[['root','cartItems','same-parameter-or-operators']]);
});
test('candidate evaluators are named only for custom parameters, and desktop has an explicit caution',()=>{
 const {conditions}=reviewMapping(draft(condition('cartItems','at_least',2),condition('visitorType','equals','new'),condition('deviceType','equals','desktop'),condition('deviceType','equals','tablet')));
 assert.deepEqual(conditions.map(c=>c.candidateEvaluator),['Is greater than or equal to',null,null,null]);
 assert.match(conditions[2].note,/no desktop option/);assert.doesNotMatch(conditions[3].note,/no desktop option/);
});
test('negation on a built-in category asks for a practitioner, and only a custom parameter is tested without a value',()=>{
 const recipe=/Send the value, a different value and no value/,absent=/absent values|value is absent|no value/;
 for(const signal of Object.keys(catalog))for(const value of catalog[signal].operators.includes('not_equals')?catalog[signal].values:[]){
  const draft=createDraft('Negation',group('AND',condition(signal,'not_equals',value))),review=reviewMapping(draft),[row]=review.conditions;
  const text=buildWorksheet(draft),custom=row.category==='Custom parameter',name=signal+' '+value;
  assert.equal(row.confidence,'open',name);assert.equal(row.status,'requires-site-contract',name);assert.equal(review.apiReady,false);
  assert.equal(evaluateDraft(draft,{}),'unknown',name);
  assert.ok(text.includes(row.settle)&&text.includes(row.note),name);
  if(custom){assert.match(row.settle,recipe,name);assert.match(row.note,absent,name);assert.equal(row.candidateEvaluator,'Does not equal');continue;}
  assert.equal(row.candidateEvaluator,null);
  assert.doesNotMatch([row.known,row.settle,row.note].join(' '),absent,name);assert.doesNotMatch(text,recipe,name);
  assert.match(row.settle,/^Ask an Adobe Target practitioner whether this exclusion can be built\. If it can, /,name);
  assert.match(row.settle,/Write down every case that stays open or cannot be reproduced\.$/,name);
  assert.match(row.settle,signal==='visitorType'?/visit twice/:/a phone, a tablet and a computer/,name);
 }
 // Side by side, each rule keeps its own test in the worksheet.
 const mixed=buildWorksheet(createDraft('Mixed',group('AND',condition('visitorType','not_equals','new'),condition('deviceType','not_equals','tablet'),condition('pageType','not_equals','checkout'))));
 const tests=mixed.split('### Tests that would settle each mapping')[1].split('## 4.')[0].split('\n').filter(line=>/^\| \d/.test(line));
 assert.deepEqual(tests.map(line=>[line.slice(2,3),recipe.test(line)]),[['1',false],['2',false],['3',true]]);
});
