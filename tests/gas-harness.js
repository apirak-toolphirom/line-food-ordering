const fs=require('fs'),vm=require('vm');
function Sheet(name){this.name=name;this.d=[];}
Sheet.prototype={
 getLastRow(){return this.d.length},getLastColumn(){return Math.max(0,...this.d.map(r=>r.length))},getMaxRows(){return 1000},
 getDataRange(){const s=this;return{getValues(){const w=s.getLastColumn();return s.d.map(r=>{const x=r.slice();while(x.length<w)x.push('');return x})}}},
 appendRow(r){this.d.push(r.slice())},setFrozenRows(){},
 getRange(r,c,nr,nc){const s=this;nr=nr||1;nc=nc||1;const rg={
  setValues(v){for(let i=0;i<nr;i++)for(let j=0;j<nc;j++){while(s.d.length<r+i)s.d.push([]);s.d[r-1+i][c-1+j]=v[i][j]}return rg},
  setValue(v){while(s.d.length<r)s.d.push([]);s.d[r-1][c-1]=v;return rg},
  getValues(){const o=[];for(let i=0;i<nr;i++){const row=[];for(let j=0;j<nc;j++)row.push(((s.d[r-1+i]||[])[c-1+j])??'');o.push(row)}return o},
  setFontWeight(){return rg},setNumberFormat(){return rg}};return rg}};
const SS={sheets:{},getId(){return 'X'},getSheetByName(n){return this.sheets[n]||null},insertSheet(n){return this.sheets[n]=new Sheet(n)},getSheets(){return Object.values(this.sheets)},deleteSheet(s){delete this.sheets[s.name]}};
const props={};const cache={};
const fetches=[];
const ctx={console,JSON,Math,Date,Object,Array,String,Number,isNaN,parseInt,parseFloat,RegExp,Error,
 SpreadsheetApp:{getActiveSpreadsheet:()=>SS,openById:()=>SS},
 PropertiesService:{getScriptProperties:()=>({getProperty:k=>props[k]||null,setProperty:(k,v)=>props[k]=v})},
 CacheService:{getScriptCache:()=>({get:k=>cache[k]||null,put:(k,v)=>cache[k]=v})},
 LockService:{getScriptLock:()=>({waitLock(){},releaseLock(){}})},
 Utilities:{getUuid:()=>'u'+Math.random().toString(16).slice(2),formatDate:(d,tz,p)=>{const t=new Date(d.getTime()+7*3600e3),z=n=>String(n).padStart(2,'0');
   return p.replace('yyyy',t.getUTCFullYear()).replace('yy',String(t.getUTCFullYear()).slice(2)).replace('MM',z(t.getUTCMonth()+1)).replace('dd',z(t.getUTCDate())).replace('HH',z(t.getUTCHours())).replace('mm',z(t.getUTCMinutes())).replace('ss',z(t.getUTCSeconds())).replace('u',String(t.getUTCDay()||7))}},
 ContentService:{createTextOutput:s=>({s,setMimeType(){return this}}),MimeType:{JSON:1}},
 UrlFetchApp:{fetch:(u,o)=>{fetches.push([u,o]);return{getResponseCode:()=>200,getContentText:()=>'{}'}}},
 Logger:{log:()=>{}},ScriptApp:{getService:()=>({getUrl:()=>'https://x/exec'})}};
vm.createContext(ctx);
vm.runInContext(fs.readFileSync(process.env.GS||process.argv[2],'utf8')+'\n;this.__=(n)=>eval(n);',ctx);
module.exports={ctx,SS,props,fetches,call:(fn,...a)=>ctx.__(fn)(...a),api:b=>JSON.parse(ctx.__('api_')(b).s),reset:()=>ctx.__('_cfg=null;_shops=null')};
