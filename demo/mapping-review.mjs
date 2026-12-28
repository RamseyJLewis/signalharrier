// Documentation-backed advisory only. Never emits an Adobe request or claims equivalence.
import {parseDraft} from './core.mjs';
const rows=Object.freeze({
 visitorType:{category:'Visitor Profile',status:'documented-concept',note:'Adobe documents new and returning visitor targeting; match the tenant definition and missing-value behavior before use.'},
 deviceType:{category:'Mobile / device targeting',status:'requires-site-contract',note:'Adobe documents mobile device targeting; desktop, mobile and tablet classifications are not proven equivalent to the fixture values.'},
 pageType:{category:'Custom parameter',status:'requires-site-contract',note:'Define an approved parameter representing page type; verify values and delivery context.'},
 locale:{category:'Custom parameter',status:'requires-site-contract',note:'Define an approved locale parameter; browser language is not necessarily the site locale.'},
 cartItems:{category:'Custom parameter',status:'requires-site-contract',note:'Define an approved cart-count parameter; verify numeric comparison and missing-value semantics.'}
});
// Evaluator names as listed on Adobe's custom-parameters page. A matching name is
// not proof of matching behavior, so these stay candidates.
const customParameterEvaluators=Object.freeze({equals:'Equals',not_equals:'Does not equal',at_least:'Is greater than or equal to',at_most:'Is less than or equal to'});
const groupNotes=Object.freeze({
 'same-parameter-and':'Adobe documents OR behavior for multiple values in a category and custom expressions for same-parameter AND. Preserve neutral grouping; validate any custom expression and nested precedence before mapping.',
 'cross-signal-or':'Adobe documents that rules across categories combine with AND by default, and that OR across categories needs an expression target. Mapping these signals as separate category rules could require all of them instead of any of them.',
 'same-parameter-or-operators':'Adobe documents OR for multiple values of one parameter, but not how that applies to negated or numeric evaluators. Several “does not equal” values joined by OR can match almost everyone. Verify each operator before mapping.'
});
// How far public pages support a mapping. It is about documentation, never about a tested result.
export const confidenceLabels=Object.freeze({documented:'Documented concept',partial:'Partly documented',open:'Open question'});
function confidenceOf({signal,operator,value}){
 // A built-in category has no parameter to send or leave out, so it needs its own test.
 if(operator==='not_equals'&&signal==='visitorType')return ['open','Adobe lists New Visitor and Returning Visitor. The review of that page did not settle whether either one can be excluded.','Ask an Adobe Target practitioner whether this exclusion can be built. If it can, visit twice in a clean test browser and compare how Target classifies each visit. Write down every case that stays open or cannot be reproduced.'];
 if(operator==='not_equals'&&signal==='deviceType')return ['open',(value==='desktop'?'The Mobile page lists no desktop option.':'Adobe lists Is Mobile Device, Is Mobile Phone and Is Tablet.')+' The review of that page did not settle whether a device type can be excluded.','Ask an Adobe Target practitioner whether this exclusion can be built. If it can, compare how Target classifies a phone, a tablet and a computer. Write down every case that stays open or cannot be reproduced.'];
 if(operator==='not_equals')return ['open','Adobe lists “Does not equal” for custom parameters. The pages do not say what happens when the value is absent.','Send the value, a different value and no value. Record all three results.'];
 if(signal==='visitorType')return ['documented','Adobe lists New Visitor and Returning Visitor. The page does not define them or give a time window.','Visit twice in a clean test browser, and record when Target starts to treat the visitor as returning.'];
 if(signal==='deviceType')return value==='desktop'
  ?['open','The Mobile page lists no desktop option.','Ask a practitioner how desktop visitors are selected, then test a computer, a phone and a tablet.']
  :['partial','Adobe lists Is Mobile Device, Is Mobile Phone and Is Tablet, and says Target misidentifies Safari on Mac and iPad from version 14.0.2.','Test a phone, a tablet and a computer, including Safari on a Mac and an iPad. Check whether tablets also count as mobile devices.'];
 if(signal==='cartItems')return ['partial',operator==='equals'?'Adobe lists Equals, and its audience FAQ says that two numbers are compared as numbers. One row of that FAQ is surprising, so test it.':'Adobe lists this comparison. The custom-parameters page does not say whether values are compared as numbers or as text.','Send the boundary value and its neighbors, then 10. As text, 10 sorts before 2.'];
 return ['partial','Adobe lists Equals for custom parameters. The page does not say whether capital letters matter.','Send the exact value, the same value in other capital letters, and a different value.'];
}
export function reviewMapping(value){
 const draft=parseDraft(value),conditions=[],groupRisks=[];
 const leaves=node=>node.kind==='condition'?[node]:node.children.flatMap(leaves);
 const signals=node=>new Set(leaves(node).map(leaf=>leaf.signal));
 function visit(node,path){
  if(node.kind==='group'){
   const at=path.join('.')||'root',add=(signal,code)=>groupRisks.push({path:at,signal,code,status:'requires-site-contract',note:groupNotes[code]});
   const seen=new Set(),repeated=new Set();
   for(const child of node.children)for(const signal of signals(child)){
    if(seen.has(signal))repeated.add(signal);seen.add(signal);
   }
   for(const signal of [...repeated].sort()){
    if(node.logic==='AND')add(signal,'same-parameter-and');
    else if(leaves(node).some(leaf=>leaf.signal===signal&&leaf.operator!=='equals'))add(signal,'same-parameter-or-operators');
   }
   if(node.logic==='OR'&&seen.size>1)add([...seen].sort().join(', '),'cross-signal-or');
   node.children.forEach((child,i)=>visit(child,[...path,i+1]));return;
  }
  const [confidence,known,settle]=confidenceOf(node),row=rows[node.signal],custom=row.category==='Custom parameter';
  conditions.push({path:path.join('.'),signal:node.signal,operator:node.operator,category:row.category,
    candidateEvaluator:custom?customParameterEvaluators[node.operator]:null,
    status:node.operator==='not_equals'?'requires-site-contract':row.status,
    confidence,known,settle,note:row.note
      +(node.signal==='deviceType'&&node.value==='desktop'?' The reviewed Mobile category page lists no desktop option; do not infer desktop from “not mobile”.':'')
      +(node.operator!=='not_equals'?'':custom?' Do not map negation until the behavior of absent values is tested.':' Do not map negation until a practitioner confirms that this exclusion can be built.')});
 }
 visit(draft.tree,[]);
 const confidence=Object.fromEntries(Object.keys(confidenceLabels).map(level=>[level,conditions.filter(c=>c.confidence===level).length]));
 return {schema:'harrier-adobe-review/4',apiReady:false,scope:'documentation-only',confidence,conditions,groupRisks,grouping:'Adobe documents AND/OR concepts, with one operator per rule level; nested serialization, limits and missing-value equivalence remain unverified.'};
}
