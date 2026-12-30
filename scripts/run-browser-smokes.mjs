import {spawnSync} from "node:child_process";
import {fileURLToPath} from "node:url";
const root=fileURLToPath(new URL("../",import.meta.url));
const names=["documents","actions","programs","public"];
const failures=[];
for(const name of names){
 const r=spawnSync(process.execPath,["tests/"+name+"-browser-smoke.mjs"],{cwd:root,stdio:"inherit",env:process.env});
 if(r.status!==0)failures.push(name);
}
if(failures.length){console.error("Browser smoke failures: "+failures.join(", "));process.exitCode=1;}
