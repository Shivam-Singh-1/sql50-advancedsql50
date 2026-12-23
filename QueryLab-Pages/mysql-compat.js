'use strict';
// SQL.js executes user SQL against fresh, in-memory tables. The runner never
// receives a solution or expected result. Dialect handling is shared by all cases.
function iso(value) {
 if(value==null)return null;
 return String(value).replace(/^(\d{4})[-/](\d{1,2})[-/](\d{1,2})(.*)$/,(_,y,m,d,t)=>
  y+'-'+m.padStart(2,'0')+'-'+d.padStart(2,'0')+(t.length===6?t+':00':t));
}
function midnight(value) {return Date.parse(iso(value).slice(0,10)+'T00:00:00Z')}
function setupFunctions(db){
 const fn=(name,func)=>db.create_function(name,func);
 fn('char_length',x=>x==null?null:Array.from(String(x)).length);
 fn('character_length',x=>x==null?null:Array.from(String(x)).length);
 fn('length',x=>x==null?null:new TextEncoder().encode(String(x)).length);
 fn('mysql_left',(x,n)=>x==null||n==null?null:Array.from(String(x)).slice(0,Math.max(0,n)).join(''));
 fn('mysql_right',(x,n)=>x==null||n==null?null:n<=0?'':Array.from(String(x)).slice(-n).join(''));
 fn('mysql_xor',(x,y)=>x==null||y==null?null:Number(BigInt(Math.trunc(x))^BigInt(Math.trunc(y))));
 fn('mysql_like_binary',(x,pat)=>x==null||pat==null?null:+new RegExp('^'+String(pat).replace(/[.*+?^$`{}()|[\]\\]/g,'\\$&').replaceAll('%','.*').replaceAll('_','.')+'$','su').test(x));
 fn('regexp',(pat,x)=>pat==null||x==null?null:+new RegExp(pat,'iu').test(x));
 fn('regexp_like',(x,pat)=>pat==null||x==null?null:+new RegExp(pat,'iu').test(x));
 fn('datediff',(x,y)=>x==null||y==null?null:(midnight(x)-midnight(y))/86400000);
 fn('year',x=>x==null?null:Number(iso(x).slice(0,4)));
 fn('month',x=>x==null?null:Number(iso(x).slice(5,7)));
 fn('day',x=>x==null?null:Number(iso(x).slice(8,10)));
 fn('dayofmonth',x=>x==null?null:Number(iso(x).slice(8,10)));
 fn('date_format',(date,fmt)=>{
  if(date==null||fmt==null)return null;
  const s=iso(date),m=s.slice(5,7),d=s.slice(8,10);
  const parts={Y:s.slice(0,4),y:s.slice(2,4),m,c:+m,d,e:+d,H:s.slice(11,13)||'00',i:s.slice(14,16)||'00',s:s.slice(17,19)||'00','%':'%'};
  return fmt.replace(/%(.)/g,(_,k)=>parts[k]??k)
 });
 fn('mysql_shift',(date,n,unit)=>{
  if(date==null||n==null)return null;
  const t=new Date(midnight(date));
  if(/month|year/i.test(unit)){
   const d=t.getUTCDate();t.setUTCDate(1);t.setUTCMonth(t.getUTCMonth()+n*(/year/i.test(unit)?12:1));
   t.setUTCDate(Math.min(d,new Date(Date.UTC(t.getUTCFullYear(),t.getUTCMonth()+1,0)).getUTCDate()));
  }else t.setUTCDate(t.getUTCDate()+n*(/week/i.test(unit)?7:1));
  return Number.isFinite(+t)?t.toISOString().slice(0,10):null;
 });
}
// Tokenize before rewriting so punctuation and keywords in comments or literals
// cannot change SQL operators. Resolve nested functions from the inside out.
function translate(sql,allowDelete){
 const pattern=/\s+|#[^\n]*|--(?=\s|$)[^\n]*|\/\*[\s\S]*?\*\/|'(?:\\[\s\S]|''|[^'\\])*'|"(?:\\[\s\S]|""|[^"\\])*"|`(?:``|[^`])*`|\d+(?:\.\d+)?(?:[eE][+-]?\d+)?|[a-zA-Z_$][\w$]*|<=>|<>|!=|<=|>=|==|&&|\|\||[\s\S]/g;
 const tokens=[];
 for(const [x] of sql.matchAll(pattern)){
  if(/^(?:\s|#|--|\/\*)/.test(x))continue;
  if(x[0]==="'"||x[0]==='"'){
   if(x.length===1)throw Error('ERROR 1064: Unclosed string');
   const s=x.slice(1,-1).replaceAll(x[0]+x[0],x[0]).replace(/\\(.)/gs,(_,c)=>({n:'\n',r:'\r',t:'\t','%':'\\%','_':'\\_'})[c]??c);
   tokens.push("'"+s.replaceAll("'","''")+"'")
  }else tokens.push(x)
 }
 if(tokens.at(-1)===';')tokens.pop();
 const first=tokens.find(x=>x!=='(')?.toUpperCase();
 if(!['SELECT','WITH',...(allowDelete?['DELETE']:[])].includes(first)||tokens.includes(';')||
 tokens.some(x=>/^(attach|detach|pragma|insert|replace_into|update|drop|create|alter|vacuum|load_extension)$/i.test(x)||(!allowDelete&&/^delete$/i.test(x))))
  throw Error('ERROR 1064: Enter one SELECT or WITH statement. DELETE is available for #196.');
 let pos=0;
 const join=a=>a.join(' ');
 function group(depth){
  if(depth>100)throw Error('ERROR 1064: Too many nested expressions');
  let a=[];
  while(pos<tokens.length&&tokens[pos]!==')'){
   let x=tokens[pos++];
   if(x==='('){
    const args=group(depth+1);
    if(tokens[pos++]!==')')throw Error('ERROR 1064: Missing closing parenthesis');
    const name=(a.at(-1)||'').toUpperCase();
    const params=[];let part=[];
    for(const arg of args){if(arg===','){params.push(join(part));part=[]}else part.push(arg)}
    if(part.length)params.push(join(part));
    let inside=join(args);
    if(['LEFT','RIGHT'].includes(name))a[a.length-1]='mysql_'+name;
    if(name==='IF')a[a.length-1]='iif';
    if(name==='CONCAT'){
     a.pop();x='('+params.join(' || ')+')';
    }else if(['DATE_ADD','ADDDATE','DATE_SUB','SUBDATE'].includes(name)&&params.length===2){
     const match=params[1].match(/^INTERVAL\s+(.+)\s+(DAY|WEEK|MONTH|YEAR)$/i);
     a.pop();x='mysql_shift('+params[0]+','+(name.includes('SUB')?'-':'')+'('+(match?match[1]:params[1])+"),'"+(match?match[2]:'day')+"')";
    }else{
     if(name==='GROUP_CONCAT'){
      // SQLite accepts a single argument for DISTINCT group_concat.
      inside=inside.replace(/^(DISTINCT\s+.+?)\s+SEPARATOR\s+','$/i,'$1');
      const key=inside.match(/^DISTINCT\s+([\w.`]+)$/i);
      if(key)inside+=' ORDER BY '+key[1];
      inside=inside.replace(/^(.+?)\s+ORDER BY (.+?)\s+SEPARATOR ('.*')$/i,'$1, $3 ORDER BY $2').replace(/\s+SEPARATOR\s+/i,', ');
     }
     x='('+inside+')';
    }
   }else if(x==='/' ){a.push('*','1.0')}
   else if(x==='<=>')x='IS';
   else if(x==='&&')x='AND';
   else if(x==='||')x='OR';
   else if(/^DIV$/i.test(x))x='/';
   else if(/^RLIKE$/i.test(x))x='REGEXP';
   if(x==='.'&&a.length&&pos<tokens.length){a[a.length-1]+='.'+tokens[pos++];continue}
   a.push(x)
  }
  for(let i=0;i<a.length;i++){
   if(/^INTERVAL$/i.test(a[i])&&i>=2&&['+','-'].includes(a[i-1])&&/^(DAY|WEEK|MONTH|YEAR)$/i.test(a[i+2])){
    const sign=a[i-1]==='-'?'-':'';
    a.splice(i-2,5,'mysql_shift('+a[i-2]+','+sign+'('+a[i+1]+"),'"+a[i+2]+"')");
    i-=2;
   }else if(a[i]==='^'&&i&&i+1<a.length){
    a.splice(i-1,3,'mysql_xor('+a[i-1]+','+a[i+1]+')');i--
   }else if(/^BINARY$/i.test(a[i])&&/^LIKE$/i.test(a[i+2])&&a[i+3]){
    a.splice(i,4,'mysql_like_binary('+a[i+1]+','+a[i+3]+')')
   }else if(/^BINARY$/i.test(a[i])&&a[i+1]&&a[i-1]?.toUpperCase()!=='COLLATE'){
    a.splice(i,2,a[i+1]+' COLLATE BINARY')
   }
  }
  // MySQL resolves aggregate aliases in HAVING before same-named base columns.
  const having=a.findIndex(t=>/^HAVING$/i.test(t));
  if(having>0){
   for(let i=2;i<having;i++)if(/^AS$/i.test(a[i])&&/^(SUM|COUNT|MIN|MAX|AVG)$/i.test(a[i-2])){
    for(let j=having+1;j<a.length&&!/^(ORDER|LIMIT|UNION)$/i.test(a[j]);j++){
     if(a[j].toUpperCase()===a[i+1].toUpperCase())a[j]=a[i-2]+a[i-1]
    }
   }
  }
  if(a.some(t=>/^UNION$/i.test(t))){
   a=a.map((t,i)=>/^\(\s*(SELECT|WITH)\b/i.test(t)&&(i===0||/^(UNION|ALL|DISTINCT)$/i.test(a[i-1]))?'SELECT * FROM '+t:t)
  }
  return a
 }
 let output=join(group(0));
 // MySQL single-target self-join deletes use a rowid subquery in SQLite.
 if(allowDelete){
  const match=output.match(/^DELETE (\w+) FROM (\w+) (?:AS )?(\w+) (?:INNER )?JOIN (\w+) (?:AS )?(\w+) ON (.+)$/i);
  if(match){
   const [,target,left,l,right,r,on]=match;
   const tbl=target.toLowerCase()===l.toLowerCase()?left:target.toLowerCase()===r.toLowerCase()?right:null;
   if(tbl)output='DELETE FROM '+tbl+' WHERE rowid IN (SELECT '+target+'.rowid FROM '+left+' AS '+l+' JOIN '+right+' AS '+r+' ON '+on+')';
  }
 }
 if(pos!==tokens.length)throw Error('ERROR 1064: Unexpected closing parenthesis');
 return output;
}
function fixtureValue(v,type){
 if(v==null||String(v).toLowerCase()==='null')return null;
 if(/date/i.test(type))return iso(v);
 if(/int|bool|float/i.test(type))return Number(v);
 return v;
}
function runFixture(SQL,tables,rows,query,deletion){
 const db=new SQL.Database();
 const ident=n=>'"'+n.replaceAll('"','""')+'"';
 try{
  setupFunctions(db);
  db.run('PRAGMA temp_store=MEMORY; PRAGMA trusted_schema=OFF;');
  tables.forEach(({name,schema},i)=>{
   const cols=schema.map(([col,t])=>ident(col)+' '+(/int|bool/i.test(t)?'INTEGER':t==='float'?'REAL':'TEXT COLLATE NOCASE'));
   db.run('CREATE TABLE '+ident(name)+' ('+cols.join(',')+')');
   const stmt=db.prepare('INSERT INTO '+ident(name)+' VALUES('+schema.map(()=>'?').join(',')+')');
   try{for(const row of rows[i])stmt.run(row.map((v,j)=>fixtureValue(v,schema[j][1])))}finally{stmt.free()}
  });
  const start=performance.now();
  if(deletion){db.run(query);query='SELECT * FROM '+ident(tables[0].name)}
  const stmt=db.prepare(query),out=[];let chars=0;
  try{
   while(stmt.step()){
    if(!out.length)out.push(stmt.getColumnNames());
    const row=stmt.get().map(x=>x===null?'NULL':String(x));
    chars+=row.reduce((s,x)=>s+x.length,0);
    if(out.length>2000||chars>1000000)throw Error('Output limit exceeded');
    out.push(row)
   }
  }finally{stmt.free()}
  return {rows:out,ms:performance.now()-start};
 }finally{db.close()}
}
if(typeof module!=='undefined')module.exports={translate,runFixture};

