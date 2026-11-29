import {randomUUID} from 'node:crypto';
/** Scoped service lifetime cursor only; no account payload, credential or authority. */
export class AccountInvalidations{
 #epoch=randomUUID();#revision=0;#waiters=new Set();#closed=false;
 constructor({limit=32,deadlineMs=20000}={}){this.limit=limit;this.deadlineMs=deadlineMs;}
 get cursor(){return `${this.#epoch}:${this.#revision}`;}
 get pending(){return this.#waiters.size;}
 invalidate(){if(this.#closed)return;this.#revision++;for(const finish of [...this.#waiters])finish();}
 wait(cursor,signal){
  if(this.#closed)return Promise.reject(Error('Account invalidations closed'));
  if(signal?.aborted)return Promise.reject(Error('Account event consumer cancelled'));
  if(cursor!==this.cursor)return Promise.resolve({cursor:this.cursor,changed:true});
  if(this.#waiters.size>=this.limit)return Promise.reject(Error('Account event consumer capacity reached'));
  return new Promise((resolve,reject)=>{
   let timer;
   const finish=(error)=>{clearTimeout(timer);signal?.removeEventListener('abort',abort);this.#waiters.delete(finish);if(error)reject(error);else resolve({cursor:this.cursor,changed:cursor!==this.cursor});};
   const abort=()=>finish(Error('Account event consumer cancelled'));
   this.#waiters.add(finish);signal?.addEventListener('abort',abort,{once:true});timer=setTimeout(finish,this.deadlineMs);
  });
 }
 close(){if(this.#closed)return;this.#closed=true;for(const finish of [...this.#waiters])finish(Error('Account invalidations closed'));}
}
