import {AgentError} from './errors.mjs';

export function parseSwapUsage(raw) {
  const match=String(raw).match(/total\s*=\s*([\d.]+)M\s+used\s*=\s*([\d.]+)M\s+free\s*=\s*([\d.]+)M/);
  if(!match)throw new AgentError('Swap statistics unavailable.','RESOURCE_SAMPLE_INVALID');
  return {totalMiB:Number(match[1]),usedMiB:Number(match[2]),freeMiB:Number(match[3])};
}

export function parseTopMemoryProcesses(raw,maxResults=12) {
  const lines=String(raw).split(/\r?\n/);
  const results=[];
  for(const line of lines) {
    const m=line.trim().match(/^(\d+)\s+(.+?)\s+(\d+(?:\.\d+)?[KMG])\s+([\d.]+)\s*$/);
    if(!m)continue;
    results.push({pid:Number(m[1]),name:m[2],topReportedMemory:m[3],cpuPercent:Number(m[4])});
    if(results.length>=maxResults)break;
  }
  return results;
}

export function resourceWarnings({ramTotalMiB,swapUsedMiB,availableDiskBytes,topProcesses=[]}) {
  const warnings=[];
  if(swapUsedMiB>=Math.min(4096,ramTotalMiB/2))warnings.push('HEAVY_SWAP');
  if(availableDiskBytes<10*1024**3)warnings.push('LOW_DATA_VOLUME_SPACE');
  if(topProcesses.some(p=>{
    const n=Number.parseFloat(p.topReportedMemory);
    const mib=p.topReportedMemory.endsWith('G')?n*1024:p.topReportedMemory.endsWith('M')?n:n/1024;
    return mib>=ramTotalMiB*1.5;
  }))warnings.push('HIGH_PROCESS_MEMORY_ACCOUNTING');
  return warnings;
}
