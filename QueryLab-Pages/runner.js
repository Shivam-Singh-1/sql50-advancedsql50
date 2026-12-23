'use strict';
importScripts('./sql-wasm.js','./mysql-compat.js');
function explain(e){
 const msg=String(e.message||e);
 if(msg.startsWith('ERROR '))return msg;
 const rules=[[/no such column/i,1054],[/no such table/i,1146],[/ambiguous column/i,1052],[/no such function/i,1305],[/misuse of aggregate/i,1111],[/syntax error|incomplete input|unrecognized token/i,1064]];
 const match=rules.find(([pattern])=>pattern.test(msg));
 return match?'ERROR '+match[1]+': '+msg:msg;
}
initSqlJs({locateFile:name=>new URL(name,self.location.href).href}).then(SQL=>{
 self.onmessage=({data:{sql,tables,cases,allowDelete}})=>{
  try{
   if(sql.length>32000)throw Error('Query is too long');
   const query=translate(sql,allowDelete);
   for(let i=0;i<cases.length;i++){
    const value=runFixture(SQL,tables,cases[i],query,allowDelete);
    self.postMessage({kind:'case',value})
   }
   self.postMessage({kind:'done'})
  }catch(e){self.postMessage({kind:'error',message:explain(e)})}
 };
 self.postMessage({kind:'ready'})
}).catch(e=>self.postMessage({kind:'initError',message:String(e)}));

