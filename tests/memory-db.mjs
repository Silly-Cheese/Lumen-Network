import assert from "node:assert/strict";
export class MemoryDB {
  constructor(){this.rows=new Map();this.sequence=0;}
  collection(path){return new Query(this,path)}
  async runTransaction(fn,options={}){
    const writes=[];
    const tx={
      get:async target=>{
        if(writes.length)throw new Error("Transaction read after write");
        return target instanceof Ref?target.snapshot():target.snapshot();
      },
      create:(r,v)=>writes.push(["create",r.path,v]),
      update:(r,v)=>writes.push(["update",r.path,v]),
      set:(r,v,o={})=>writes.push([o.merge?"merge":"set",r.path,v])
    };
    const result=await fn(tx);
    if(options.readOnly&&writes.length)throw new Error("Write in read-only transaction");
    for(const [op,path,v] of writes){
      if(op==="create"&&this.rows.has(path))throw new Error("Already exists");
      if(op==="update"&&!this.rows.has(path))throw new Error("Missing update target");
      this.rows.set(path,op==="update"||op==="merge"?{...(this.rows.get(path)||{}),...v}:{...v});
    }
    return result;
  }
}
class Ref {
  constructor(db,path){this.db=db;this.path=path;this.id=path.split("/").at(-1);}
  collection(name){return new Query(this.db,this.path+"/"+name)}
  snapshot(){const data=this.db.rows.get(this.path);return {id:this.id,exists:!!data,data:()=>data?{...data}:undefined};}
}
class Query {
  constructor(db,path,filters=[],after=null,limit=Infinity){Object.assign(this,{db,path,filters,after,max:limit});}
  doc(id){return new Ref(this.db,this.path+"/"+(id||"id"+String(++this.db.sequence).padStart(4,"0")))}
  where(k,o,v){assert.ok(["==","array-contains","in"].includes(o));return new Query(this.db,this.path,[...this.filters,[k,o,v]],this.after,this.max)}
  orderBy(){return this;}
  startAfter(id){return new Query(this.db,this.path,this.filters,id,this.max)}
  limit(n){return new Query(this.db,this.path,this.filters,this.after,n)}
  snapshot(){
    const docs=[...this.db.rows.keys()].filter(k=>k.startsWith(this.path+"/")&&k.split("/").length===this.path.split("/").length+1).map(k=>new Ref(this.db,k).snapshot()).filter(s=>this.filters.every(([k,o,v])=>o==="=="?s.data()[k]===v:o==="in"?v.includes(s.data()[k]):Array.isArray(s.data()[k])&&s.data()[k].includes(v))&&(this.after===null||s.id>this.after)).sort((a,b)=>a.id.localeCompare(b.id)).slice(0,this.max);
    return {docs,empty:docs.length===0};
  }
}
