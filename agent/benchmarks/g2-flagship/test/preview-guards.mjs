export const previewTarget=Object.freeze({project:'prj_PRNuWFLH0k8KE63m9D8HAAQ6JR02',team:'team_A3Dv2lg1siA9CtVB7BKdhkOi',scope:'komlan-kouhikos-projects',name:'qc-preview',branch:'qa/g2-flagship-20261017-b2',databaseProject:'gotyqamdmjxadntkvhkk',schema:'pc_g2_qa_20261017'});
export function checkProject(p){
 if(p.id!==previewTarget.project||p.accountId!==previewTarget.team||p.name!==previewTarget.name||p.ssoProtection?.enabled===false||p.ssoProtection?.deploymentType!=='all_except_custom_domains')throw Error('QA_PREVIEW_PROJECT_MISMATCH');
}
export function checkSecret(e,key){
 if(e.key!==key||e.gitBranch!==previewTarget.branch||e.target?.length!==1||e.target[0]!=='preview'||!['sensitive','secret'].includes(e.type)||!e.id)throw Error('QA_PREVIEW_SECRET_SCOPE_MISMATCH');
 return {id:e.id,key:e.key,type:e.type,target:e.target,gitBranch:e.gitBranch};
}
export function checkDeployment(d){
 if(d.projectId!==previewTarget.project||d.name!==previewTarget.name||(d.target!=null&&d.target!=='preview')||!/^dpl_[A-Za-z0-9]+$/.test(d.id)||!/^qc-preview-[a-z0-9-]+\.vercel\.app$/.test(d.url))throw Error('QA_PREVIEW_DEPLOYMENT_MISMATCH');
 return {id:d.id,url:d.url,target:d.target??'preview',readyState:d.readyState??d.status};
}
