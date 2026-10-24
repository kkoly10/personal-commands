export function acceptBrowserStatus(current,next){return !current||next.leaseEpoch>=current.leaseEpoch?next:current;}
export function liveBrowserView({socketOpen,session,frame,lastFrameAt},now=Date.now()){return !!(socketOpen&&session?.state==='ready'&&frame&&Number.isFinite(lastFrameAt)&&lastFrameAt<=now&&now-lastFrameAt<5000);}
export function browserReplyMatches({requestGeneration,currentGeneration,selectedExecutor,metadata}){return !!(metadata&&requestGeneration===currentGeneration&&selectedExecutor===metadata.execution+':'+metadata.deviceId);}
