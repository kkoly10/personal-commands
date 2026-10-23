import fs from 'node:fs';import fsp from 'node:fs/promises';
// Windows does not implement POSIX uid/group mode semantics or directory
// fsync. Keep regular-file fsync and atomic rename on every platform. This
// reports no Windows ACL or sudden-power-loss directory durability guarantee.
export function ownerModeMatches(stat,mask=0o077,platform=process.platform){return platform==='win32'||((stat.mode&mask)===0&&(typeof process.getuid!=='function'||stat.uid===process.getuid()));}
export function syncDirectorySync(directory){if(process.platform==='win32')return false;const fd=fs.openSync(directory,'r');try{fs.fsyncSync(fd);}finally{fs.closeSync(fd);}return true;}
export async function syncDirectory(directory){if(process.platform==='win32')return false;const handle=await fsp.open(directory,'r');try{await handle.sync();}finally{await handle.close();}return true;}
