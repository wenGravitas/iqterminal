/** Caller has drained admitted commands. EOF first; ownership waits for actual process exit. */
export async function drainSignerChild(child,closed,graceMs=10000,killMs=5000){
 let force;
 const terminate=setTimeout(()=>{child.kill('SIGTERM');force=setTimeout(()=>child.kill('SIGKILL'),killMs);},graceMs);
 try{child.stdin.end();await closed;}finally{clearTimeout(terminate);clearTimeout(force);}
}
