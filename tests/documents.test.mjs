import test from "node:test";
import assert from "node:assert/strict";
import {onlineLink, documentDate, metadataInput, makeOptions, reviewInput, revisionInput} from "../functions/documents-domain.mjs";
const reject=(fn,code="invalid-argument")=>assert.throws(fn,e=>e.code===code);
test("online document URLs accept standard providers and reject unsafe or malformed links",()=>{
 const urls=["https://docs.google.com/document/d/ABC/edit?usp=sharing","https://school.sharepoint.com/:w:/r/sites/chapter/record.docx","https://www.notion.so/Shared-record","https://drive.google.com/file/d/ABC/view"];
 for(const u of urls)assert.equal(onlineLink(u),u);
 for(const u of ["javascript:alert(1)","http://docs.google.com/document/d/abc","data:text/html,abc","https://","https://user:pass@docs.google.com/record","https://localhost/","https://127.0.0.1/path","https://[::1]/","https://school.local/","https://school.example/","https://school.edu:444/","https://foo.com\\bad","https://foo.com/has space","https://foo.com/\nurl"]){
  reject(()=>onlineLink(u));
 }
});
test("valid optional dates and note length; reject extra fields and invalid review feedback",()=>{
 assert.equal(documentDate(""),"");assert.equal(documentDate("2028-02-29"),"2028-02-29");
 for(const x of ["2027-02-29","2026-02-30","2026-13-01","1800-01-01","yyyy-mm-dd",null])reject(()=>documentDate(x));
 assert.deepEqual(reviewInput("reviewed",""),{decision:"reviewed",note:""});
 reject(()=>reviewInput("changes_requested","   "));reject(()=>reviewInput("approved",""));
 const fields={title:"Minutes",url:"https://docs.google.com/document/d/ABC",documentDate:"2026-12-29",note:"Line one\nLine two"};
 assert.equal(revisionInput(fields).note,fields.note);
 reject(()=>revisionInput({...fields,version:1}));
});
test("chapter membership documentation is private; committee officers are scoped",()=>{
 const f={role:"faculty_representative",scope:"chapter",scopeId:"c1"};
 const o={role:"community_outreach_officer",scope:"chapter",scopeId:"c1"};
 const m={role:"membership_engagement_officer",scope:"chapter",scopeId:"c1"};
 reject(()=>metadataInput(f,"membership_records",null,"reviewable"));
 assert.equal(metadataInput(f,"membership_records",null,"local_only").visibility,"local_only");
 reject(()=>metadataInput(o,"committee_records","international_affairs","reviewable"),"permission-denied");
 reject(()=>metadataInput(o,"bylaws",null,"local_only"),"permission-denied");
 assert.deepEqual(makeOptions(o).map(x=>[x.id,x.allowedCommittees.map(c=>c.id)]),[["committee_records",["community_outreach"]]]);
 assert.deepEqual(makeOptions(m).map(x=>x.id),["membership_records","committee_records"]);
});
