import {readmeMention} from './readme.mts';
import {createRouter,type Row} from './router.mts';
export function parseInput(raw:Row){
  const doi=String(raw.doi??'').trim().replace(/^https?:\/\/(dx\.)?doi\.org\//i,'');
  const repo=String(raw.repo??'').trim().replace(/^https:\/\/github\.com\//i,'').replace(/\/$/,'').replace(/\.git$/,'');
  if(!/^10\.\d{4,9}\/[-._;()/:A-Z0-9]+$/i.test(doi) || doi.length>220 || doi.includes('..'))throw Error('Enter a DOI such as 10.18653/v1/N19-1423.');
  if(!/^[a-z0-9][a-z0-9-]{0,38}\/[a-z0-9_.-]{1,100}$/i.test(repo)||['.','..'].includes(repo.split('/')[1]))throw Error('Use a public github.com/owner/repository URL.');
  const idea=String(raw.idea??'').trim(),hours=Number(raw.hours??4);
  if(idea.length>150 || !Number.isInteger(hours) || hours<1 || hours>48)throw Error('Use up to 150 characters and 1–48 whole hours.');
  const hardware=raw.hardware==='GPU'?'GPU':'CPU';
  return {doi,repo,idea,hours,hardware,fallback:raw.fallback===true};
}
export function chooseTask(issues:Row[],pulls:Row[]){
  const tokens=(s:string)=>new Set(s.toLowerCase().match(/[a-z0-9]{4,}/g)??[]);
  function score(i:Row){
    const labels=i.labels?.map((l:Row)=>l.name).join(' ')??'';
    return (/good first issue/i.test(labels)?4:0)+(/help wanted/i.test(labels)?2:0)+(/document|readme|example|docs/i.test(labels+' '+i.title)?1:0);
  }
  return issues.filter(i=>i.state==='open' && !i.pull_request && !i.locked && !i.assignee && !i.assignees?.length && i.title && !/collaboration request|sponsorship|promotion|advertis/i.test(i.title))
    .filter(i=>!pulls.some(p=>{
      const mention=new RegExp('#'+i.number+'\\b|/issues/'+i.number+'\\b');
      const a=tokens(i.title), b=tokens(p.title??'');
      return mention.test((p.title??'')+' '+(p.body??'')) || [...a].filter(t=>b.has(t)).length>=Math.min(3,Math.max(1,a.size));
    })).sort((a,b)=>score(b)-score(a)||b.number-a.number)[0];
}
export function reviewDiscussion(events:Row[],expected:number){
  if(events.some(e=>e.source?.issue?.pull_request || e.source?.issue?.html_url?.includes('/pull/') || e.event==='connected'))return 'Linked work';
  const comments=events.filter(e=>e.event==='commented');
  if(comments.some(e=>typeof e.body!=='string'||!e.body.trim()))return 'Needs review';
  if(comments.some(e=>/\b(?:let['’]s wait|hold off|on hold|blocked by|do not work|defer(?:red)?|wait for|please wait|not planned)\b/i.test(e.body)))return 'Work deferred';
  if(comments.some(e=>/\b(?:assign (?:it |this )?(?:to )?me|working on|work on this|take this|claim this|opened a PR)\b|\/pull\/\d+/i.test(e.body)))return 'Possible claim';
  if(events.length>=100||comments.length!==expected||events.some(e=>['assigned','closed','locked'].includes(e.event)))return 'Needs review';
  return 'No overlap detected in sample';
}
export async function investigate(input:ReturnType<typeof parseInput>,router:ReturnType<typeof createRouter>){
  const {read,note}=router;
  const {doi,repo}=input, url='https://github.com/'+repo;
  const [article,repository]=await Promise.all([read('paper',doi),read('repo',repo)]);
  const p=article?.data,r=repository?.data;
  const citations=p?.publication_date && /^https:\/\/openalex\.org\/W\d+$/.test(p?.id)?read('citing',p.id):null;
  const related=input.idea?read('related',input.idea):null;
  const report:Row={doi,repo,idea:input.idea,hours:input.hours,hardware:input.hardware,date:new Date().toISOString(),paper:p?{via:article?.via,id:p.id,title:p.title||p.display_name,
    year:p.publication_year,authors:p.authors??p.authorships?.slice(0,6).map((a:Row)=>a.author?.display_name).filter(Boolean)}:null,
    project:r?{via:repository?.via,disabled:r.disabled,archived:r.archived,pushed:r.pushed_at,license:r.license?.spdx_id,description:r.description}:null,
    checks:[],plan:[],forks:[]};
  function check(label:string,value:string,link:string,source?:string){
    report.checks.push({label,value:value||'Unresolved',link,source:source??''});
  }
  check('Paper identity',p?'DOI matched':'','https://doi.org/'+doi,article?.via);
  check('Public repository',r?r.full_name:'',url,repository?.via);
  check('Paper and code link','User supplied · unverified',url);
  if(!r){
    report.task={title:'Confirm the repository address',detail:'The public repository could not be verified. Check its owner and name against the paper before selecting an issue.',link:url};
  }else{
    const branch=r.archived || r.disabled;
    note('Choose investigation',branch?'Archived or disabled · inspect forks':'Active path · skip fork search');
    const [rel,doc,forks,issues,pulls]=await Promise.all([read('releases',repo),read('docs',repo),
      branch?read('forks',repo):null,!branch&&r.has_issues!==false?read('issues',repo):null,!branch&&r.has_issues!==false?read('pulls',repo):null]);
    const mention=readmeMention(doc?.data,doi,p?.title??p?.display_name);
    if(mention){
      const association=report.checks.find((c:Row)=>c.label==='Paper and code link');
      Object.assign(association,{value:'README mentions this paper',source:doc?.via,...mention});
    }
    const tag=rel?.data?.find((t:Row)=>!t.draft && !t.prerelease);
    check('Repository status',r.archived?'Archived':r.disabled?'Disabled':r.archived===false?'Not archived':'',url,repository?.via);
    check('License',r.license?.spdx_id==='NOASSERTION'?'':r.license?.spdx_id,url,repository?.via);
    check('Stable release',tag?.tag_name,tag?.html_url??url+'/releases',rel?.via);
    check('README',doc?.data?.name,doc?.data?.html_url??url+'#readme',doc?.via);
    if(branch){
      report.forks=(forks?.data??[]).filter((f:Row)=>f.archived===false && !f.disabled && f.pushed_at && f.full_name)
        .sort((a:Row,b:Row)=>b.pushed_at.localeCompare(a.pushed_at)).slice(0,3).map((f:Row)=>({name:f.full_name,date:f.pushed_at,url:f.html_url}));
      const fork=report.forks[0];
      check('Forks sampled',forks?forks.data.length+' returned · '+report.forks.length+' shortlisted':'',url+'/forks',forks?.via);
      report.task=fork?{title:'Compare '+fork.name+' with the original',detail:'This unarchived fork has the latest push in the inspected sample. Check the evaluation script and dataset split before treating it as a replacement. Recent activity alone cannot establish fidelity.',link:fork.url}
        :{title:'Trace the original evaluation instructions',detail:'The original project is archived or disabled. No suitable fork was confirmed. Document the historical setup and search for an author-endorsed successor.',link:url+'/forks'};
    }else{
      const issuesOnly=issues?.data?.filter((i:Row)=>!i.pull_request && i.state==='open');
      let issue:Row|undefined;
      let candidates=issuesOnly??[];
      if(pulls && r.archived===false){
        for(let n=0;n<3 && router.count()<12;n++){
          const candidate=chooseTask(candidates,pulls.data);
          if(!candidate)break;
          const timeline=await read('timeline',repo+'/'+candidate.number);
          const verdict=timeline?reviewDiscussion(timeline.data,candidate.comments):'Discussion unavailable';
          check('Issue #'+candidate.number,verdict,candidate.html_url,timeline?.via);
          note('Review #'+candidate.number,verdict);
          if(verdict==='No overlap detected in sample'){issue=candidate;break}
          if(!timeline)break;
          candidates=candidates.filter((i:Row)=>i.number!==candidate.number);
        }
      }
      check('Issue feed records',issues?issues.data.length+' including PRs':'',url+'/issues',issues?.via);
      check('Open issues sampled',issuesOnly?String(issuesOnly.length):'',url+'/issues',issues?.via);
      check('Pull requests sampled',pulls?.data?String(pulls.data.length):'',url+'/pulls',pulls?.via);
      report.task=issue?{title:'#'+issue.number+' · '+issue.title,link:issue.html_url,detail:'Unassigned when checked. No obvious claim, hold or linked PR appeared in the sampled discussion and open pull requests. Recheck with maintainers before starting.'}
      :{title:'Audit the setup instructions',detail:'No issue could be confidently recommended from this sample. Compare the README with the paper’s environment and dataset requirements. Record a specific missing step before proposing a change.',link:doc?.data?.html_url??url};
    }
  }
  const [later,matches]=await Promise.all([citations,related]);
  function summarize(response:Awaited<ReturnType<typeof read>>,chronological:boolean){
    if(!response)return null;
    const unique=new Map<string,Row>();
    for(const w of response.data){
      if(w.id===p?.id || (chronological && (!p.publication_date || !(w.publication_date>p.publication_date))))continue;
      unique.set(w.id,{title:w.title,url:w.id,date:w.publication_date});
    }
    const works=[...unique.values()];
    if(chronological)works.sort((a,b)=>b.date.localeCompare(a.date));
    return {via:response.via,works:works.slice(0,6)};
  }
  report.citations=summarize(later,true);
  if(!report.citations){
    report.citationNote=!p?'The DOI lookup did not verify a paper. Check the DOI with the publisher.':
      !p.id?'No OpenAlex work ID was available for this paper.':
      !p.publication_date?'The paper has no verified publication date. Later works cannot be dated relative to it.':
      'The citation lookup did not return a verified response. See the activity log.';
  }
  report.related=summarize(matches,false);
  const minutes=input.hours*60;
  const outcome=!r?'Save the verified repository URL or record which source is missing.':
    report.forks.length?'List one code difference and its effect on the evaluation protocol.':
    r.archived||r.disabled?'Record the historical setup and any missing version pins.':
    report.task.title.startsWith('#')?'Recheck the discussion and linked PRs. Draft one test case for the issue.':
    'Document a missing setup step or confirm the README covers it.';
  report.plan=[
    {minutes:minutes/4,title:p?'Locate the reported result':'Resolve the publication',done:p?'Record the table, dataset split and metric.':'Confirm the DOI and title with the publisher.'},
    {minutes:minutes/4,title:r?'Trace the code version':'Check the author’s code link',done:'Save the author link and revision, or document why they remain unknown.'},
    {minutes:minutes/2,title:report.task.title,done:outcome+(input.hardware==='CPU'?' Flag any GPU-only steps.':' Record GPU memory requirements if documented.')}
  ];
  report.calls=router.count();report.requests=router.requests();return report;
}
