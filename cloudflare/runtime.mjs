import {DurableObject} from 'cloudflare:workers';
import {randomBytes,createHash,scryptSync,timingSafeEqual} from 'node:crypto';
import {Buffer} from 'node:buffer';
const security={
  'X-Content-Type-Options':'nosniff','X-Frame-Options':'DENY','Referrer-Policy':'same-origin',
  'Strict-Transport-Security':'max-age=31536000',
  'Content-Security-Policy':"default-src 'self'; script-src 'self'; style-src 'self' 'unsafe-inline' https://fonts.googleapis.com; font-src 'self' https://fonts.gstatic.com; img-src 'self' data: blob:; connect-src 'self'; frame-ancestors 'none'; base-uri 'none'; form-action 'self'"
};
function response(body,status=200,headers={}){return new Response(body,{status,headers:{...security,...headers}})}
export default {
  async fetch(request,env){
    const url=new URL(request.url);
    if(url.pathname.startsWith('/api/')||url.pathname==='/health'||url.pathname.startsWith('/uploads/')){
      return env.STORE.get(env.STORE.idFromName('chloe-store-v1')).fetch(request);
    }
    if(!['GET','HEAD'].includes(request.method))return response('Método no permitido.',405);
    if(url.pathname==='/admin'||url.pathname==='/admin/')url.pathname='/admin.html';
    if(url.pathname==='/')url.pathname='/index.html';
    const asset=await env.ASSETS.fetch(new Request(url,request));
    const headers=new Headers(asset.headers);for(const [k,v] of Object.entries(security))headers.set(k,v);
    if(url.pathname.endsWith('.html'))headers.set('Cache-Control','no-store');
    return new Response(asset.body,{status:asset.status,headers});
  }
};
export class ChloeStore extends DurableObject {
  constructor(ctx,env){
    super(ctx,env);this.env=env;
    const salt=randomBytes(32);
    this.credentials={salt,passwordHash:typeof env.ADMIN_PASSWORD==='string'?scryptSync(env.ADMIN_PASSWORD,salt,32):null};
    const sql=ctx.storage.sql;
    this.db={
      exec:q=>sql.exec(q),transaction:fn=>ctx.storage.transactionSync(fn),
      prepare:q=>({
        all:(...args)=>sql.exec(q,...args).toArray(),get:(...args)=>sql.exec(q,...args).toArray()[0],
        run:(...args)=>{sql.exec(q,...args).toArray();return sql.exec('SELECT changes() AS changes,last_insert_rowid() AS lastInsertRowid').one()}
      })
    };
    openStore(this.db);
    sql.exec('CREATE TABLE IF NOT EXISTS photos(path TEXT PRIMARY KEY,data BLOB NOT NULL); CREATE TABLE IF NOT EXISTS rates(key TEXT PRIMARY KEY,n INTEGER NOT NULL,until INTEGER NOT NULL); CREATE INDEX IF NOT EXISTS rates_expiry ON rates(until); CREATE INDEX IF NOT EXISTS sessions_expiry ON sessions(expires); CREATE INDEX IF NOT EXISTS orders_expiry ON orders(status,created);');
  }
  async fetch(request){
    const headers=Object.fromEntries(request.headers),limit=new URL(request.url).pathname==='/api/admin/images'?7500000:150000;
    let parsedBody,bodySize=0;
    if(request.body){
      if(Number(headers['content-length']||0)>limit)return response('{}',413);
      const reader=request.body.getReader(),chunks=[];
      for(;;){const {done,value}=await reader.read();if(done)break;bodySize+=value.length;if(bodySize>limit){await reader.cancel();return response('{}',413)}chunks.push(value)}
      try{parsedBody=JSON.parse(Buffer.concat(chunks).toString('utf8'))}catch{}
    }
    const res={
      json:(status,value,extra={})=>response(JSON.stringify(value),status,{'Content-Type':'application/json; charset=utf-8','Cache-Control':'no-store',...extra}),
      binary:(data,mime)=>response(data,200,{'Content-Type':mime,'Cache-Control':'public,max-age=31536000,immutable'})
    };
    return handle({url:request.url,method:request.method,headers,parsedBody,bodySize},res,this.db,this.env.ADMIN_PASSWORD,this.env.ADMIN_USERNAME||'admin',this.env.PUBLIC_URL||'',this.credentials);
  }
}
/* STORE_ROUTES */
