import {DatabaseSync} from 'node:sqlite';
import {writeFileSync} from 'node:fs';
const [source,target]=process.argv.slice(2);
if(!source||!target)throw Error('Uso: node cloudflare/export-data.mjs backup.db datos.sql');
const db=new DatabaseSync(source,{readOnly:true});
if(db.prepare('PRAGMA integrity_check').get().integrity_check!=='ok')throw Error('Respaldo SQLite inválido');
const literal=v=>v===null?'NULL':typeof v==='number'?String(v):"'"+String(v).replaceAll("'","''")+"'";
let output='-- Importar únicamente en D1 nueva, antes de instalar los triggers.\n';
for(const table of ['products','settings','orders']){
  for(const row of db.prepare('SELECT * FROM '+table).iterate()){
    if(table==='settings'){const value=JSON.parse(row.value);value.ordersEnabled=false;row.value=JSON.stringify(value);}
    output+=(table==='settings'?'INSERT OR REPLACE INTO ':'INSERT INTO ')+table+'('+Object.keys(row).join(',')+') VALUES('+Object.values(row).map(literal).join(',')+');\n';
  }
}
db.close();writeFileSync(target,output,{flag:'wx',mode:0o600});console.log('SQL creado. Contiene datos privados: no subir a GitHub.');
