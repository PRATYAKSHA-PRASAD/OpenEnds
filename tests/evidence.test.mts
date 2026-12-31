import test from 'node:test';
import assert from 'node:assert/strict';
import {readFile} from 'node:fs/promises';
import {archivedTask} from '../lib/forks.mts';

const evidence=JSON.parse(await readFile(new URL('../submission/evidence.json',import.meta.url),'utf8'));
test('published examples retain sources, plan decisions and measured request counts',()=>{
  assert.equal(evidence.length,3);
  for(const run of evidence){
    assert.equal(run.task.title,run.plan.at(-1).title);
    assert.equal(run.task.link,run.plan.at(-1).link);
    assert.ok(run.calls>0 && run.calls<=12);
    assert.equal(run.requests,run.events.filter((event:{ms?:number})=>event.ms!==undefined).length);
    assert.ok(run.requests<=40);
    assert.ok(run.checks.every((item:{link:string})=>item.link.startsWith('https://')));
  }
});
test('BERT evidence includes the paper title, a source line and the archived decision',()=>{
  const bert=evidence[0];
  const mention=bert.checks.find((c:{label:string})=>c.label==='Paper and code link');
  assert.equal(mention.value,'README mentions this paper');
  assert.equal(mention.source,'Produck · github');
  assert.ok(mention.link.endsWith('#L'+mention.line));
  assert.ok(mention.excerpt.includes('BERT: Pre-training of Deep Bidirectional Transformers'));
  assert.equal(bert.forks.length,3);
  assert.deepEqual(archivedTask('https://github.com/'+bert.repo,bert.forks,true),bert.task);
});
test('the unresolved example retains the upstream error and successful GitHub lookup',()=>{
  const run=evidence[2];
  assert.ok(run.events.some((e:{outcome:string})=>e.outcome==='Upstream HTTP 404'));
  assert.ok(run.events.some((e:{label:string,outcome:string})=>e.label==='repo' && e.outcome==='Validated via Produck'));
  assert.match(run.task.title,/incomplete/i);
});
