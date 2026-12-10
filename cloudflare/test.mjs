import {test} from 'node:test';
import assert from 'node:assert/strict';
const base=process.env.TEST_URL||'http://127.0.0.1:8787';
if(!['127.0.0.1','localhost'].includes(new URL(base).hostname))throw Error('This test creates disposable local data only.');
const password='test-password-only-24-characters';
const png='data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mP8/x8AAusB9Y9Zl1sAAAAASUVORK5CYII=';
let cookie='',csrf='';
async function req(path,method='GET',body,headers={}){
  const r=await fetch(base+path,{method,headers:{Cookie:cookie,'X-CSRF-Token':csrf,...(body?{'Content-Type':'application/json'}:{}),...headers},...(body?{body:JSON.stringify(body)}:{})});
  const raw=await r.text();let data;try{data=JSON.parse(raw)}catch{data=raw}return{status:r.status,data,headers:r.headers};
}
test('Cloudflare runtime: authentication, photos, transactions, stock and storefront',async()=>{
  assert.equal((await req('/')).status,200);
  assert.equal((await req('/admin')).status,200);
  assert.equal((await req('/health')).data.status,'ok');
  assert.equal((await req('/api/admin/products')).status,401);
  assert.equal((await req('/api/admin/login','POST',{username:'admin',password:'wrong'})).status,401);
  const login=await req('/api/admin/login','POST',{username:'admin',password});assert.equal(login.status,200,JSON.stringify(login.data));
  cookie=login.headers.get('set-cookie').split(';')[0];csrf=login.data.csrf;
  assert.match(login.headers.get('set-cookie'),/Secure/);
  assert.equal((await req('/api/admin/session')).status,200);
  assert.equal((await req('/api/admin/settings','PUT',{}, {'X-CSRF-Token':'wrong'})).status,403);
  assert.equal((await req('/api/admin/settings','PUT',{}, {Origin:'https://evil.example'})).status,403);
  assert.equal((await req('/api/admin/images','POST',{data:'data:image/svg+xml;base64,PHN2Zz4='})).status,400);
  const image=await req('/api/admin/images','POST',{data:png});assert.equal(image.status,201,JSON.stringify(image.data));
  const photo=await req(image.data.url);assert.equal(photo.status,200);assert.equal(photo.headers.get('content-type'),'image/png');
  const made=await req('/api/admin/products','POST',{name:'Prueba local',category:'Ropa',description:'Prueba',price:12345,stock:3,sizes:['S'],images:[image.data.url],active:true});assert.equal(made.status,201,JSON.stringify(made.data));
  const p=made.data;
  assert.equal((await req('/api/admin/settings','PUT',{name:'La tienda de Chloe',ordersEnabled:true})).status,200);
  const order={customer:'Prueba local',phone:'8095551234',fulfillment:'recogida',items:[{id:p.id,quantity:2,size:'S',price:1}],requestKey:crypto.randomUUID()};
  const rollback=await req('/api/orders','POST',{...order,items:[{id:p.id,quantity:1,size:'S'},{id:9999999,quantity:1,size:''}]});assert.equal(rollback.status,409);
  assert.equal((await req('/api/store')).data.products.find(x=>x.id===p.id).stock,3);
  const orders=await Promise.all([req('/api/orders','POST',order),req('/api/orders','POST',{...order,requestKey:crypto.randomUUID()})]);
  assert.deepEqual(orders.map(x=>x.status).sort(),[201,409]);
  const success=orders.find(x=>x.status===201);assert.equal(success.data.subtotal,24690);
  const original=orders[0].status===201?order:null;
  if(original){const retry=await req('/api/orders','POST',original);assert.equal(retry.data.id,success.data.id)}
  assert.equal((await req('/api/store')).data.products.find(x=>x.id===p.id).stock,1);
  for(let i=0;i<2;i++)assert.equal((await req('/api/admin/orders/'+success.data.id,'PUT',{status:'cancelado'})).status,200);
  assert.equal((await req('/api/store')).data.products.find(x=>x.id===p.id).stock,3);
  assert.equal((await req('/api/admin/products/'+p.id,'DELETE')).status,200);
  assert.equal((await req('/api/store')).data.products.some(x=>x.id===p.id),false);
  assert.equal((await req('/api/admin/logout','POST',{})).status,200);
  assert.equal((await req('/api/admin/session')).status,401);
});
