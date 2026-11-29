import {open} from 'node:fs/promises';
import {constants} from 'node:fs';
/** Read the same verified descriptor; never follow a final-component symlink. */
export async function readPrivateConfiguration(path){
 if(typeof path!=='string'||!path.startsWith('/'))throw Error('Private service configuration requires an absolute path');
 const file=await open(path,constants.O_RDONLY|constants.O_NOFOLLOW|constants.O_NONBLOCK);
 try{
  const stat=await file.stat();
  if(!stat.isFile()||(stat.mode&0o077)!==0||stat.uid!==process.getuid())throw Error('Service configuration must be a private regular file owned by this user (mode 0600)');
  const bytes=Buffer.alloc(256*1024+1);let length=0;
  while(length<bytes.length){const {bytesRead}=await file.read(bytes,length,bytes.length-length,null);if(!bytesRead)break;length+=bytesRead;}
  if(length>256*1024)throw Error('Service configuration exceeds 256 KiB');
  return JSON.parse(bytes.subarray(0,length).toString('utf8'));
 }finally{await file.close();}
}
