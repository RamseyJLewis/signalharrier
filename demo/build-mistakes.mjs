// Which mistakes in a hand-built audience would the planned test visitors reveal?
// Each mistake is a changed copy of the neutral rule, compared on every listed value
// combination. This says nothing about how Adobe Target itself behaves.
import {catalog,signalNames,compareValue,decide} from './core.mjs';
const opposite=Object.freeze({equals:'not_equals',not_equals:'equals',at_least:'below',at_most:'above'});
// Comparisons a builder could pick by mistake, but that the neutral format does not offer.
const extra=Object.freeze({above:(a,b)=>a>b,below:(a,b)=>a<b});
const verbs=Object.freeze({at_least:'“at least”',at_most:'“at most”',equals:'“equals”',not_equals:'“does not equal”',above:'“greater than”',below:'“less than”'});
const holds=(node,values)=>Object.hasOwn(extra,node.operator)?extra[node.operator](values[node.signal],node.value):compareValue(node.operator,values[node.signal],node.value);
const evaluate=(node,values)=>node.kind==='group'
 ?decide(node.logic,node.children.map(child=>evaluate(child,values)))
 :holds(node,values)?'match':'no-match';
const swapAt=(node,path,change)=>path.length===0?change(node):{...node,children:node.children.map((child,i)=>i===path[0]-1?swapAt(child,path.slice(1),change):child)};

// Leaving out a child changes its parent, not the child itself.
const drop=(node,path)=>({...node,children:path.length===1?node.children.filter((_,i)=>i!==path[0]-1):node.children.map((child,i)=>i===path[0]-1?drop(child,path.slice(1)):child)});

export function buildMistakes(tree){
 const found=[];
 const add=(kind,path,text,change)=>found.push({kind,path:path.join('.')||'root',text,tree:change?swapAt(tree,path,change):drop(tree,path)});
 const walk=(node,path)=>{
  const at=path.join('.');
  if(node.kind==='group'){
   const where=path.length?'Group '+at:'The whole audience';
   if(node.children.length>1){
    add('logic',path,where+' joined with '+(node.logic==='AND'?'OR instead of AND':'AND instead of OR'),n=>({...n,logic:n.logic==='AND'?'OR':'AND'}));
    // Adobe documents that several values in one category are alternatives.
    if(node.logic==='AND')for(const signal of Object.keys(catalog)){
     const same=node.children.filter(child=>child.signal===signal);
     if(same.length>1&&same.length<node.children.length)add('merged',path,where+': the '+signalNames[signal].toLowerCase()+' conditions entered as alternatives',n=>({...n,children:[...n.children.filter(child=>child.signal!==signal),{kind:'group',logic:'OR',children:same}]}));
    }
    node.children.forEach((child,i)=>add('left-out',[...path,i+1],(child.kind==='group'?'Group ':'Rule ')+[...path,i+1].join('.')+' left out',null));
   }
   node.children.forEach((child,i)=>walk(child,[...path,i+1]));return;
  }
  const {operator,signal}=node,rule='Rule '+at+' built with ',use=other=>add('operator',path,rule+verbs[other]+' instead of '+verbs[operator],n=>({...n,operator:other}));
  use(opposite[operator]);
  if(operator==='at_least'){use('above');use('at_most');use('equals');}
  if(operator==='at_most'){use('below');use('at_least');use('equals');}
  if(catalog[signal].type==='enum')for(const value of catalog[signal].values)if(value!==node.value)add('value',path,'Rule '+at+' built with '+value+' instead of '+node.value,n=>({...n,value}));
 };
 walk(tree,[]);
 return found;
}

// combinations: every full visitor. visitors: the ones already planned, in worksheet order.
// Returns the visitors to add so that every detectable mistake changes at least one result.
export function coverMistakes(tree,combinations,visitors){
 const right=new Map(combinations.map(visitor=>[visitor,evaluate(tree,visitor)]));
 const mistakes=[],sameResult=[];
 for(const mistake of buildMistakes(tree)){
  const differs=combinations.filter(visitor=>evaluate(mistake.tree,visitor)!==right.get(visitor));
  if(differs.length)mistakes.push({...mistake,differs:new Set(differs)});else sameResult.push(mistake.text);
 }
 const known=visitors.map(visitor=>combinations.find(c=>Object.keys(c).every(signal=>c[signal]===visitor[signal])));
 let open=mistakes.filter(m=>!known.some(visitor=>m.differs.has(visitor)));const added=[];
 while(open.length){
  // The visitor that reveals the most open mistakes comes next. Ties go to the earliest combination.
  let best=null,most=0;
  for(const visitor of combinations){const count=open.filter(m=>m.differs.has(visitor)).length;if(count>most){most=count;best=visitor;}}
  added.push({visitor:best,expect:right.get(best)});open=open.filter(m=>!m.differs.has(best));
 }
 const all=[...known,...added.map(a=>a.visitor)];
 return {added,sameResult,mistakes:mistakes.map(({kind,path,text,differs})=>({kind,path,text,revealedBy:all.flatMap((visitor,i)=>differs.has(visitor)?[i+1]:[])}))};
}
