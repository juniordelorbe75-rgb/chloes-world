// Adapt the existing store routes; fail the build if their structure changes.
import {readFileSync,writeFileSync,mkdirSync} from 'node:fs';
let source=readFileSync(new URL('../server.mjs',import.meta.url),'utf8').replaceAll('\r\n','\n');
function replace(from,to){if(!source.includes(from))throw Error('Store adapter needs review: '+from.slice(0,80));source=source.replace(from,to)}
source=source.slice(source.indexOf('const fail='),source.indexOf('\nif(process.argv[1]')).replace(/export /g,'');
replace("  mkdirSync(join(dataDir,'uploads'),{recursive:true});\n  const db=new DatabaseSync(join(dataDir,'store.db'));db.exec('PRAGMA journal_mode=WAL; PRAGMA foreign_keys=ON; PRAGMA busy_timeout=5000;');",'  const db=dataDir;');
replace("existsSync(join(dataDir,image.slice(1)))","dataDir.prepare('SELECT 1 FROM photos WHERE path=?').get(image)");
const a=source.indexOf('function createApp('), b=source.indexOf('    try{\n      const url=',a);
source=source.slice(0,a)+`function handle(req,res,db,password,username,publicUrl,credentials){
  const dataDir=db,production=true;
  const {salt,passwordHash}=credentials;
  function limit(key,max,window=600000){
    const now=Date.now(),row=db.prepare('SELECT * FROM rates WHERE key=?').get(key);
    if(!row||row.until<now){db.prepare('INSERT OR REPLACE INTO rates VALUES(?,?,?)').run(key,1,now+window);return}
    if(row.n>=max)fail(429,'Demasiados intentos. Espera unos minutos.');
    db.prepare('UPDATE rates SET n=n+1 WHERE key=?').run(key);
  }
  const send=(status,value,extra={})=>res.json(status,value,extra);
`+source.slice(b);
replace("const url=new URL(req.url,'http://localhost'),path=url.pathname;","const url=new URL(req.url),path=url.pathname;");
replace("      if(Date.now()-lastMaintenance>60000){expirePendingOrders(db);lastMaintenance=Date.now()}","      expirePendingOrders(db);db.prepare('DELETE FROM rates WHERE until<?').run(Date.now());");
replace("const ip=production&&process.env.RENDER&&isIP(forwarded)?forwarded:req.socket.remoteAddress||'unknown';","const ip=req.headers['cf-connecting-ip']||'unknown';");
const bodyStart=source.indexOf('      async function body('),bodyEnd=source.indexOf('      const cookie=',bodyStart);
source=source.slice(0,bodyStart)+`      function body(max=150000){
        if(req.bodySize>max)fail(413,'El archivo o solicitud es demasiado grande.');
        const value=req.parsedBody;if(!value||typeof value!=='object'||Array.isArray(value))fail(400,'Solicitud JSON inválida.');return value;
      }
`+source.slice(bodyEnd);
source=source.replaceAll('await body(', 'body(');
replace("      if(path==='/api/admin/login'&&req.method==='POST'){", "      if(path==='/api/admin/login'&&req.method==='POST'){\n        if(typeof password!=='string'||password.length<16)fail(503,'Administración pendiente de configuración.');");
replace("const target=join(dataDir,'uploads',name);writeFileSync(target+'.tmp',image);renameSync(target+'.tmp',target);", "db.prepare('INSERT INTO photos(path,data) VALUES(?,?)').run('/uploads/'+name,image);");
source=source.slice(0,source.indexOf('      let file;'))+`      if(/^\\/uploads\\/[a-f0-9]{32}\\.(jpg|png|webp)$/.test(path)){
        const photo=db.prepare('SELECT data FROM photos WHERE path=?').get(path);if(!photo)fail(404,'Archivo no encontrado.');
        const mime=path.endsWith('.png')?'image/png':path.endsWith('.webp')?'image/webp':'image/jpeg';
        return res.binary(req.method==='HEAD'?null:photo.data,mime);
      }
      fail(404,'Ruta no encontrada.');
    }catch(e){return send(e.status||500,{error:e.status?e.message:'No se pudo completar la operación. Inténtalo de nuevo.'});}
}
`;
replace("db.exec('BEGIN IMMEDIATE');",'return db.transaction(()=>{');
replace("db.exec('COMMIT');return rows.length}catch(e){db.exec('ROLLBACK');throw e}", 'return rows.length}catch(e){throw e}});');
source=source.replaceAll("db.exec('BEGIN IMMEDIATE');try{",'return db.transaction(()=>{try{');
source=source.replaceAll("db.exec('COMMIT');",'');
source=source.replaceAll("}catch(e){db.exec('ROLLBACK');throw e}",'}catch(e){throw e}});');
const template=readFileSync(new URL('./runtime.mjs',import.meta.url),'utf8');
mkdirSync(new URL('../dist/',import.meta.url),{recursive:true});
writeFileSync(new URL('../dist/worker.mjs',import.meta.url),template.replace('/* STORE_ROUTES */',source));