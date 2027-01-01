/* Original AlignFinder benchmark setups, extracted from 0.11.3.7 app.js. */
(function(root){
'use strict';
const studies=Object.freeze([
  Object.freeze({id:'chesterfield-staveley',label:'Chesterfield–Staveley bypass',description:'Local road concept with locked A–N1 and N2–B tie-in straights.',start:'53.253361, -1.416107',end:'53.271173, -1.353641',via:Object.freeze(['53.255185, -1.415991','53.270902, -1.353920']),tieIns:true,preset:'local',scale:'auto',accessPolicy:'auto',margin:'2',step:'50',finishVerticalMode:'auto',preferFinishDescent:true,notice:'Chesterfield–Staveley tie-in benchmark selected. N1 and N2 define the terminal straights. Generate to calculate.'}),
  Object.freeze({id:'hs2-birmingham-leeds',label:'HS2 · Birmingham–Leeds',description:'Illustrative strategic high-speed railway concept; not the official HS2 alignment.',start:'52.4780, -1.8900',end:'53.7950, -1.5480',via:Object.freeze([]),tieIns:false,preset:'hsr',scale:'auto',accessPolicy:'auto',margin:'2',step:'50',finishVerticalMode:'auto',preferFinishDescent:true,notice:'Benchmark selected. Illustrative endpoints, not the official HS2 alignment.'})
]);
const get=id=>studies.find(s=>s.id===id);
const api={studies,get};
if(typeof module!=='undefined')module.exports=api;else root.AlignmentBenchmarks=api;
})(typeof self!=='undefined'?self:globalThis);
