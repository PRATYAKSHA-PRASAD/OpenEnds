import type {Row,createRouter} from './router.mts';

const branch=/^(?!.*\.\.)(?!.*\/\/)[\w][\w./-]{0,199}$/;
const project=/^[a-z0-9][a-z0-9-]{0,38}\/[\w.-]{1,100}$/i;
const sensitive=/(?:^|[/_.-])(?:eval\w*|test\w*|metrics?|benchmarks?|scor\w*|data\w*|splits?|preprocess\w*|tokeniz\w*|train\w*|run_\w+)(?:[/_.-]|$)/i;

export async function compareForks(repo:string,base:string,records:Row[],read:ReturnType<typeof createRouter>['read']){
  const selected=records.filter(f=>f.archived===false&&!f.disabled&&f.pushed_at&&project.test(f.full_name))
    .sort((a,b)=>b.pushed_at.localeCompare(a.pushed_at)).slice(0,3);
  async function inspect(f:Row){
    const row:Row={name:f.full_name,url:f.html_url,date:f.pushed_at,base,head:f.default_branch,comparison:null};
    if(!base||!f.default_branch||!branch.test(base)||!branch.test(f.default_branch))return row;
    const ref=repo.split('/')[0]+':'+base+'...'+f.full_name.split('/')[0]+':'+f.default_branch;
    const link='https://github.com/'+repo+'/compare/'+encodeURIComponent(ref);
    const result=await read('compare',repo+'/'+ref);
    if(!result)return row;
    const data=result.data;
    const files=data.files?.map((file:Row)=>({
      path:file.filename,status:file.status,review:sensitive.test(file.filename)||sensitive.test(file.previous_filename??'')
    }))??null;
    row.comparison={link,via:result.via,ahead:data.ahead_by,behind:data.behind_by,files,
      baseSha:data.base_commit?.sha,mergeBase:data.merge_base_commit?.sha};
    return row;
  }
  const forks:Row[]=[];
  for(const f of selected)forks.push(await inspect(f));
  // Put potentially consequential differences first for human review.
  const priority=(f:Row)=>!f.comparison?0:f.comparison.files?.some((file:Row)=>file.review)?3:f.comparison.ahead?2:1;
  return forks.sort((a,b)=>priority(b)-priority(a));
}
