import type {Row,createRouter} from './router.mts';

type Source={path:string,link:string,via:string,lines:string[]};
type Rule={label:string,scope:RegExp,needs:[string,RegExp][],step:string};
const docs=/readme/i;
const datasetPattern=/\b(squad|mnli|multinli|sst-?2|cifar|imagenet|glue|wikitext|conll|coco)(?=\b|[_\d])/i;
const normalize=(name:string)=>name.toLowerCase().replace('multinli','mnli').replace('sst-2','sst2');
const code=/\.(py|sh|ipynb|r|jl|js|ts|scala|cc|cpp)$/i;
const config=/(?:requirements[^/]*\.txt|environment\.ya?ml|dockerfile|pyproject\.toml|setup\.py|pipfile|conda\.ya?ml)$/i;
const rules:Rule[]=[
  {label:'Dataset and split',scope:/readme|data|split|process|train|run_|eval/i,needs:[
    ['dataset name',/\b(?:squad|mnli|sst-?2|cifar|imagenet|glue|wikitext|conll|coco|bookscorpus|wikipedia|dataset(?:_name)?\s*[:=]\s*["']?\w{2,})/i],
    ['dataset version',/(?:squad|dataset|imagenet|cifar|glue|wikitext|conll|coco)[ _-]*(?:version\s*)?v?\d+(?:\.\d+)?\b|(?:dataset_version|dataset_revision)\s*[:=]\s*["']?[\w.-]+/i],
    ['test or validation split',/\b(?:test|validation|dev|held.out)[ _-](?:split|set|data|file|examples)|split\s*[:=]\s*['"](?:test|validation|dev)|\b(?:dev|test)[._-]v?\d*\.*(?:json|csv|tsv)/i]
  ],step:'Verify the dataset version and test split before running anything.'},
  {label:'Dependencies',scope:config,needs:[['exact version pins',/^\s*(?:FROM\s+[\w./-]+:\d[\w.-]*|(?:-\s*)?[\w.-]+(?:\[[\w,-]+\])?\s*(?:==|=(?!=))\s*\d+(?:\.\d+)+|[\w.-]+\s*=\s*["']\d+\.\d+)/i]],step:'Identify pinned package versions and record unresolved dependencies.'},
  {label:'Model weights',scope:/readme|release|download|checkpoint/i,needs:[['checkpoint link',/https:\/\/[^\s)]+(?:\.ckpt|\.safetensors|\.pt|\.pth|\.bin|model[^ )]*\.zip|bert[^ )]*\.zip|pytorch_model|checkpoint[^ )]*\.tar)/i]],step:'Locate the checkpoint and verify its revision and access requirements.'},
  {label:'Run command',scope:/readme|\.sh$|makefile/i,needs:[['training or evaluation invocation',/\b(?:python(?:3)?|torchrun|accelerate launch|bash|sh)\s+(?:-m\s+)?[\w./-]*(?:train|eval|run_|finetune|fine_tune|predict)[\w./-]*/i]],step:'Locate the training or evaluation command and verify its arguments.'},
  {label:'Settings',scope:/readme|config|\.py$|\.sh$|\.ya?ml$|\.json$/i,needs:[
    ['seed value',/(?:seed(?:_value)?\s*[:=(]\s*|--seed\s+)\d+/i],
    ['hyperparameters',/(?:learning_rate|batch_size|num_train_epochs|--lr|epochs)["']?\s*(?:[:=]|\s)\s*\d/i]
  ],step:'Record the random seed and hyperparameters used for the result.'},
  {label:'Metric',scope:code,needs:[['scoring implementation',/^\s*(?:def\s+[\w]*(?:metric|accuracy|f1|score|exact_match|evaluate|perplexity)\w*\s*\(|(?:return\s+|[\w., ]+\s*=\s*)?(?:tf\.)?(?:metrics\.)?(?:accuracy_score|f1_score|bleu_score|accuracy|compute_metrics)\s*\()/i]],step:'Find the scoring implementation and confirm the metric definition.'},
  {label:'Hardware',scope:docs,needs:[['GPU model or memory requirement',/\b(?:[AVHTP]\d{2,3}|RTX\s*\d{4}|TPU\s*v\d+|(?:\d+\s*(?:GB|GiB).{0,24}(?:GPU|VRAM|memory))|(?:GPU|VRAM|memory).{0,24}\d+\s*(?:GB|GiB))\b/i]],step:'Check the required accelerator and available memory.'}
];

export function decodeFile(data:Row|undefined){
  if(data?.encoding!=='base64'||typeof data.content!=='string'||data.content.length>1_500_000)return;
  const bytes=Buffer.from(data.content,'base64');
  if(bytes.includes(0)||bytes.length!==data.size||!bytes.length)return;
  try{return new TextDecoder('utf-8',{fatal:true}).decode(bytes).split(/\r?\n/)}catch{return}
}

export function selectFiles(tree:Row[]){
  const candidates=tree.filter(f=>f?.type==='blob'&&f.mode!=='120000'&&typeof f.path==='string'&&
    /^[\w./-]+$/.test(f.path)&&!f.path.includes('..')&&f.size>0&&f.size<=250000&&/^[a-f0-9]{40}$/.test(f.sha));
  candidates.sort((a,b)=>a.path.length-b.path.length||a.path.localeCompare(b.path));
  const selected=new Set<Row>();
  for(const rule of [config,config,/eval|metric|scor/i,/data|split|process/i,/train|run_|config/i,/eval|metric|scor|run_/i]){
    const f=candidates.find(f=>!selected.has(f)&&rule.test(f.path)&&(config.test(f.path)||code.test(f.path)||/config.*\.(json|ya?ml)$/i.test(f.path)));
    if(f)selected.add(f);
  }
  return [...selected];
}

type Result={data:Row|Row[],via:string}|null|undefined;
export async function assess(input:Row,repo:Row|undefined,doc:Result,releases:Result,
    read:ReturnType<typeof createRouter>['read'],note:ReturnType<typeof createRouter>['note']){
  const sources:Source[]=[],unavailable:string[]=[];
  const root='https://github.com/'+input.repo;
  const lines=decodeFile(doc?.data);
  if(lines&&doc)sources.push({path:'README',lines,link:(doc.data as Row).html_url,via:doc.via});
  else unavailable.push('README');
  if(Array.isArray(releases?.data)){
    for(const release of releases.data.slice(0,5)){
      const assets=(release.assets??[]).map((a:Row)=>a.browser_download_url).filter((v:unknown)=>typeof v==='string');
      if(assets.length)sources.push({path:'Release '+release.tag_name,via:releases.via,link:release.html_url,lines:assets});
    }
  }
  let coverage='README and available release assets only';
  if(input.target&&repo){
    const tree=repo.default_branch?await read('tree',input.repo+'/'+repo.default_branch):null;
    if(tree){
      coverage=tree.data.truncated?'Partial repository tree':'Repository tree sampled';
      const files=selectFiles(tree.data.tree);
      for(const f of files){
        const blob=await read('blob',input.repo+'/'+f.sha);
        const content=decodeFile(blob?.data);
        if(!content||!blob){unavailable.push(f.path);continue}
        sources.push({path:f.path,lines:content,via:blob.via,link:root+'/blob/'+repo.default_branch+'/'+f.path});
      }
    }else{coverage='Repository tree unavailable';unavailable.push('Repository tree')}
  }
  const rows:Row[]=[{label:'Target result',status:input.target?'Found':"Couldn't check",step:'Identify the table, score and metric to reproduce.',
    missing:input.target?[]:['table and score'],evidence:input.target?[{path:'Your input',via:'User supplied',text:input.target,link:'https://doi.org/'+input.doi}]:[]}];
  const target=input.target??'';
  const dataset=target.match(datasetPattern)?.[1]?.toLowerCase();
  const version=dataset?target.match(new RegExp(dataset+'[ _-]*v?(\\d+\\.\\d+)','i'))?.[1]:undefined;
  const metric=target.match(/\b(f1|accuracy|bleu|perplexity|exact.match)\b/i)?.[1];
  // Limit task-specific settings to the relevant heading or task script when identifiable.
  const readme=sources.find(s=>s.path==='README');
  const matchesDataset=(line:string)=>!!dataset&&normalize(line).includes(normalize(dataset));
  const exactVersion=version?new RegExp('(?:^|[^\\d.])'+version.replace('.','\\.')+'(?!\\d|\\.\\d)'):null;
  const headers=readme?.lines.map(l=>/^#+\s/.test(l)&&matchesDataset(l))??[];
  const start=headers.findIndex((hit,i)=>hit&&(!exactVersion||exactVersion.test(readme!.lines[i])));
  const conflictingVersion=start<0&&!!version&&headers.some(Boolean);
  let end=readme?.lines.length??0;
  if(start>=0&&readme){
    const depth=readme.lines[start].match(/^#+/)![0].length;
    const next=readme.lines.findIndex((l,i)=>i>start&&new RegExp('^#{1,'+depth+'}\\s').test(l));
    if(next>=0)end=next;
  }
  for(const rule of rules){
    const inspected=sources.filter(s=>rule.scope.test(s.path));
    const targetedCommand=rule.label==='Run command' && dataset && inspected.some(src=>src.lines.some(l=>l.length<2000&&rule.needs[0][1].test(l)&&l.toLowerCase().includes(dataset)));
    const missing:string[]=[],evidence:Row[]=[];
    for(const [name,pattern] of rule.needs){
      let found=false;
      for(const s of inspected){
        const i=s.lines.findIndex((line,index)=>{
          if(line.length>2000||!pattern.test(line))return false;
          if(dataset&&['Dataset and split','Settings','Metric','Run command','Hardware'].includes(rule.label)){
            if(s===readme && (conflictingVersion||start>=0&&(index<start||index>=end)))return false;
            if(s!==readme && start>=0 && !matchesDataset(s.path))return false;
            const explicit=(s.path+' '+line).replaceAll('_',' ').match(datasetPattern)?.[1];
            if(explicit&&normalize(explicit)!==normalize(dataset))return false;
          }
          if(rule.label==='Model weights'){
            if(/\bensemble\b/i.test(target)&&!/ensemble/i.test(line))return false;
            if(/\bbert[ -]large\b/i.test(target)&&!/bert[ -]large|L-24_H-1024/i.test(line))return false;
          }
          if(rule.label==='Dataset and split' && dataset){
            const context=(s.path+' '+s.lines.slice(Math.max(0,index-3),index+2).join(' ')).toLowerCase();
            if(!(s===readme&&start>=0)&&!matchesDataset(context))return false;
            if(name==='dataset version' && exactVersion && !exactVersion.test(line))return false;
            if(name.includes('split') && /\btest\b/i.test(target) && !/test/i.test(line))return false;
          }
          if(rule.label==='Metric'&&metric&&!line.toLowerCase().includes(metric.toLowerCase()))return false;
          if(name==='training or evaluation invocation' && targetedCommand && dataset&&!line.toLowerCase().includes(dataset))return false;
          return true;
        });
        if(i<0)continue;
        const text=(name==='GPU model or memory requirement'?s.lines.slice(Math.max(0,i-1),i+2).join(' '):s.lines[i]).trim();
        evidence.push({name,path:s.path,via:s.via,link:s.link+(s.path.startsWith('Release ')?'':'#L'+(i+1)),text:text.length>320?s.lines[i].match(pattern)?.[0]:text});
        found=true;break;
      }
      if(!found)missing.push(name);
    }
    rows.push({label:rule.label,step:rule.step,missing,evidence,status:!missing.length?'Found':inspected.length?'Not found in inspected files':"Couldn't check"});
  }
  note('Reproduction review',sources.length+' sources inspected · '+rows.filter(r=>r.missing.length).length+' unresolved rows');
  return {coverage,inspected:sources.map(({path,via,link})=>({path,via,link})),unavailable,rows};
}

export function makePlan(report:Row,outcome:string){
  const gaps=report.repro.rows.filter((r:Row)=>r.missing.length);
  const tasks:Row[]=gaps.map((r:Row)=>({title:r.step,done:'Record or explain what is unavailable for '+r.missing.join(', ')+'.'}));
  if(!report.paper)tasks.unshift({title:'Resolve the publication',done:'Verify the DOI with the publisher.'});
  tasks.push({title:'Check the original revision',done:'Confirm the author link, code revision and which evidence applies to the chosen result.'});
  tasks.push({title:report.task.title,link:report.task.link,done:outcome+(report.hardware==='CPU'?' Flag GPU-only steps.':' Record GPU memory needs.')});
  const minutes=report.hours*60;
  return tasks.map((task,i)=>({...task,minutes:Math.floor(minutes/tasks.length)+(i<minutes%tasks.length?1:0)}));
}
