import test from 'node:test';
import assert from 'node:assert/strict';
import {createDraft,explainDraft} from '../demo/core.mjs';
import {examples} from '../demo/drafts.mjs';
import {answerDraft} from '../demo/audience-analysis.mjs';
const c=(signal,operator,value)=>({kind:'condition',signal,operator,value});
const g=(logic,...children)=>({kind:'group',logic,children});
const answer=tree=>answerDraft(createDraft('Test',tree));
test('every example has a one-sentence answer that says what the rule does',()=>{
 const said=Object.fromEntries(examples.map(e=>[e.id,answer(e.tree)]));
 assert.deepEqual(said,{
  'returning-desktop':'This audience matches when visitor type is returning and device type is desktop.',
  'exclude-checkout':'This audience matches when page type has a value other than checkout.',
  'cart-range':'This audience matches when cart items are at least 1 and cart items are at most 3.',
  'engaged-or-returning':'This audience matches when visitor type is returning or cart items are at least 2.',
  'nested-precedence':'This audience matches when page type is product, either device type is mobile or device type is tablet, and either locale is en-US or locale is en-GB.',
  contradiction:'This audience can never match. Its conditions contradict each other.'
 });
});
test('mixed AND and OR keep their grouping in words',()=>{
 const page=c('pageType','equals','product'),phone=c('deviceType','equals','mobile'),back=c('visitorType','equals','returning'),cart=c('cartItems','at_least',2);
 assert.equal(answer(g('OR',page,g('AND',phone,back))),'This audience matches when page type is product or both device type is mobile and visitor type is returning.');
 assert.equal(answer(g('AND',page,g('OR',phone,back))),'This audience matches when page type is product and either device type is mobile or visitor type is returning.');
 assert.equal(answer(g('OR',page,g('AND',phone,back,cart))),'This audience matches when page type is product or all of these are true: device type is mobile, visitor type is returning and cart items are at least 2.');
});
test('a rule too deep or long for one clear sentence points to the outline instead of guessing',()=>{
 const deep=g('AND',c('pageType','equals','product'),g('OR',c('deviceType','equals','mobile'),g('AND',c('visitorType','equals','returning'),c('cartItems','at_least',2))));
 assert.equal(answer(deep),'This audience matches when both parts of the rule below are true.');
 const long=g('OR',...['product','homepage'].map(v=>c('pageType','equals',v)),...['mobile','tablet'].map(v=>c('deviceType','equals',v)),c('locale','equals','en-US'),c('cartItems','equals',2));
 assert.equal(answer(long),'This audience matches when at least one of the 6 parts of the rule below is true.');
});
test('a group with one child reads as that child',()=>{
 assert.equal(answer(g('AND',g('OR',c('pageType','not_equals','checkout')))),'This audience matches when page type has a value other than checkout.');
});
test('a rule that excludes nobody says so first',()=>{
 assert.match(answer(g('OR',c('pageType','equals','product'),c('pageType','not_equals','product'))),/^This audience matches every value, so it does not narrow the audience\./);
});
test('“is not” never sounds as if a missing value would match',()=>{
 const draft=createDraft('Test',g('AND',c('pageType','not_equals','checkout')));
 assert.doesNotMatch(answerDraft(draft),/is not|isn’t|everyone/);
 assert.deepEqual([{pageType:'product'},{pageType:'checkout'},{}].map(visitor=>explainDraft(draft,visitor).outcome),['match','no-match','unknown']);
});
