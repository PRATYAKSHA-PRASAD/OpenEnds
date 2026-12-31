import test from 'node:test';
import assert from 'node:assert/strict';
import {assess,makePlan,decodeFile,selectFiles} from '../lib/repro.mts';
import {parseInput} from '../lib/investigate.mts';
import {unwrap,type Row} from '../lib/router.mts';

const input=parseInput({doi:'10.1234/xyz',repo:'org/repo',target:'Table 2 SQuAD 1.1 Test F1 93.2'});
const doc=(text:string)=>({size:Buffer.byteLength(text),encoding:'base64',content:Buffer.from(text).toString('base64'),html_url:'https://github.com/org/repo/blob/main/README.md'});
const sha='b'.repeat(40);
const file=(path:string)=>({sha,path,type:'blob',size:104,mode:'100644'});
async function inspect(text:string,path:string,source:string){
  return assess(input,{default_branch:'main'},{via:'fixture',data:doc(text)},null,
    async op=>({via:'fixture',data:op==='tree'?{tree:[file(path)]}:doc(source)}),()=>{});
}
test('a link to weights and a command are separate from a verified result',async()=>{
  const r=await inspect('SQuAD 1.1 test split\npython run_squad.py\nhttps://example.org/bert_model.zip\n--seed 42\n--learning_rate 0.001\nGPU memory 16 GB','eval.py','def f1_score(a,b):');
  const byName=Object.fromEntries(r.rows.map(v=>[v.label,v]));
  assert.equal(r.rows.length,8);
  for(const name of ['Dataset and split','Model weights','Run command','Settings','Metric','Hardware']){
    assert.equal(byName[name].status,'Found',name);
    assert.ok(byName[name].evidence.every((e:Row)=>e.link.startsWith('https://github.com/org/repo/blob/main/')));
  }
  assert.equal(byName.Dependencies.status,"Couldn't check");
  assert.equal(byName.Metric.evidence[0].path,'eval.py');
});
test('missing test split and wrong scoring function stay unresolved',async()=>{
  const r=await inspect('SQuAD 1.1 validation set','eval.py','def accuracy_score(predictions):');
  assert.deepEqual(r.rows.find(v=>v.label==='Dataset and split')?.missing,['test or validation split']);
  assert.equal(r.rows.find(v=>v.label==='Metric')?.status,'Not found in inspected files');
  const plan=makePlan({hours:1,hardware:'CPU',paper:{},task:{title:'Inspect original'},repro:r},'Verify');
  assert.ok(plan[0].title.includes('test split'));
  assert.equal(plan.reduce((n,m)=>n+m.minutes,0),60);
});
test('a lower bound is not an exact pin',async()=>{
  for(const [text,expected] of [['numpy>=1.20','Not found in inspected files'],['numpy==1.20.1','Found']]){
    const r=await inspect('Example','requirements.txt',text);
    assert.equal(r.rows.find(v=>v.label==='Dependencies')?.status,expected);
  }
});
test('missing target avoids extra calls and unreadable files are not negative evidence',async()=>{
  const r=await assess({...input,target:''},{default_branch:'main'},null,null,async()=>{throw Error('unexpected')},()=>{});
  assert.ok(r.rows.every(v=>v.status==="Couldn't check"));
  assert.equal(decodeFile({...doc('x'),size:5}),undefined);
  assert.throws(()=>parseInput({...input,target:'x'.repeat(181)}));
});
test('sample excludes symlinks, oversized and unrelated files and validates blob identity',()=>{
  assert.equal(selectFiles([{...file('requirements.txt'),mode:'120000'},{...file('run.py'),size:1e7},file('photo.png')]).length,0);
  const blob={...doc('foo'),sha,url:'https://api.github.com/repos/org/repo/git/blobs/'+sha};
  assert.equal(unwrap(blob,'blob','org/repo/'+sha),blob);
  assert.equal(unwrap(blob,'blob','other/repo/'+sha),undefined);
});


test('pretraining settings do not establish the SQuAD seed or the ensemble checkpoint',async()=>{
  const r=await assess({...input,target:'SQuAD 1.1 ensemble Test F1 93.2'},undefined,{via:'fixture',data:doc('### SQuAD 1.1\n--train_batch_size=12\n### Pretraining\n--seed=123\nhttps://example.org/weights.pt')},null,async()=>null,()=>{});
  assert.deepEqual(r.rows.find(v=>v.label==='Settings')?.missing,['seed value']);
  assert.deepEqual(r.rows.find(v=>v.label==='Model weights')?.missing,['checkpoint link']);
});

test('a different SQuAD version and an unrelated task script cannot fill target gaps',async()=>{
  const r=await inspect('### SQuAD 1.10\ntest split\npython run_squad.py\n--seed=5','run_mnli.py','def f1_score(predictions):');
  for(const label of ['Dataset and split','Run command','Settings','Metric']){
    assert.notEqual(r.rows.find(v=>v.label===label)?.status,'Found',label);
  }
});
