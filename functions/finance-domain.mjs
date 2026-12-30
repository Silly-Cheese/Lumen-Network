import { fail,checkedRecord,boundedText } from "./domain.mjs";
import { noteText,onlineLink,documentDate } from "./documents-domain.mjs";
export const DUES_CENTS=200;
export const MONEY_CATEGORIES=Object.freeze({
 dues:["Optional $2 membership contributions","inflow"],fundraising:["Fundraising proceeds","inflow"],school_allocation:["School allocation","inflow"],opening_balance:["Opening balance recorded","inflow"],other_income:["Other local inflow","inflow"],project_supplies:["Project supplies","outflow"],event_costs:["Event costs","outflow"],other_expense:["Other local outflow","outflow"]
});
export const canFinance=p=>p.scope==="chapter"&&["faculty_representative","student_representative","deputy_student_representative","finance_development_officer"].includes(p.role);
export function assertFinance(p){if(!canFinance(p))fail("permission-denied","Detailed school financial records are restricted to authorized chapter personnel.");}
const int=(v,name,max)=>{if(!Number.isSafeInteger(v)||v<1||v>max)fail("invalid-argument",name+" must be a positive whole number in the supported range.");return v;};
const date=v=>{const d=documentDate(v);if(!d)fail("invalid-argument","Enter the record date.");return d;};
export function entryInput(data){
 checkedRecord(data,["category","description","date","amountCents","contributionCount","note","link"]);
 if(typeof data.category!=="string"||!Object.hasOwn(MONEY_CATEGORIES,data.category))fail("invalid-argument","Choose a financial category.");
 const category=data.category,dues=category==="dues";
 if(dues&&data.amountCents!==null)fail("invalid-argument","Optional contributions are recorded at exactly $2 each.");
 if(!dues&&data.contributionCount!==null)fail("invalid-argument","Contribution count is only for optional membership contributions.");
 const contributionCount=dues?int(data.contributionCount,"Number of voluntary contributions",100000):null;
 const amountCents=dues?contributionCount*DUES_CENTS:int(data.amountCents,"Amount in cents",100000000);
 return {category,direction:MONEY_CATEGORIES[category][1],description:boundedText(data.description,"Description",150),date:date(data.date),amountCents,contributionCount,currency:"USD",note:noteText(data.note,"Local note",1500),link:data.link===""?"":onlineLink(data.link)};
}
export function resourceInput(data){
 checkedRecord(data,["item","direction","quantity","unit","date","purpose","note","link"]);
 if(!["received","used"].includes(data.direction))fail("invalid-argument","Choose received or used.");
 return {item:boundedText(data.item,"Resource name",120),direction:data.direction,quantity:int(data.quantity,"Quantity",1000000),unit:boundedText(data.unit,"Unit",40),date:date(data.date),purpose:boundedText(data.purpose,"Purpose",150,0),note:noteText(data.note,"Local note",1500),link:data.link===""?"":onlineLink(data.link)};
}
export const emptyFinance=()=>({inflowCents:0,outflowCents:0,duesCount:0,ledgerEntries:0,resourceEntries:0});
export function applyFinanceDelta(base,kind,row,sign){
 const out={...emptyFinance(),...(base||{})};
 if(kind==="entry"){
  out[row.direction==="inflow"?"inflowCents":"outflowCents"]+=sign*row.amountCents;
  out.duesCount+=sign*(row.contributionCount||0);out.ledgerEntries+=sign;
 }else out.resourceEntries+=sign;
 for(const k of Object.keys(emptyFinance()))if(!Number.isSafeInteger(out[k])||out[k]<0)fail("failed-precondition","Chapter financial totals require reconciliation.");
 return out;
}
