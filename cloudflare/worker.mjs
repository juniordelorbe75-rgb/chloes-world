import {Buffer} from 'node:buffer';
import {timingSafeEqual} from 'node:crypto';
const categories=['Dulces','Juegos','Ropa'];
const statuses=['pendiente','confirmado','preparando','entregado','cancelado','expirado'];
const text=(v,max=500)=>String(v??'').trim().slice(0,max);
const integer=(v,min,max)=>Number.isSafeInteger(v)&&v>=min&&v<=max;
const fail=(status,message)=>{throw Object.assign(new Error(message),{status})};
const hex=n=>Buffer.from(crypto.getRandomValues(new Uint8Array(n))).toString('hex');
const hash=async v=>Buffer.from(await crypto.subtle.digest('SHA-256',new TextEncoder().encode(v))).toString('hex');
const product=row=>({...row,sizes:JSON.parse(row.sizes),images:JSON.parse(row.images),active:!!row.active});
const imagePath=/^\/uploads\/[a-f0-9]{32}\.(jpg|png|webp)$/;
const mime={jpg:'image/jpeg',png:'image/png',webp:'image/webp'};
const cookieAttrs='; HttpOnly; SameSite=Strict; Secure; Path=/';
const security={'X-Content-Type-Options':'nosniff','X-Frame-Options':'DENY','Referrer-Policy':'same-origin','Strict-Transport-Security':'max-age=31536000','Content-Security-Policy':"default-src 'self'; script-src 'self'; style-src 'self' 'unsafe-inline' https://fonts.googleapis.com; font-src 'self' https://fonts.gstatic.com; img-src 'self' data: blob:; connect-src 'self'; frame-ancestors 'none'; base-uri 'none'; form-action 'self'"};
function json(status,value,extra={}){return new Response(JSON.stringify(value),{status,headers:{...security,'Content-Type':'application/json; charset=utf-8','Cache-Control':'no-store',...extra}})}
async function body(req,max=150000){
  if(Number(req.headers.get('content-length')||0)>max)fail(413,'Solicitud demasiado grande.');
  const reader=req.body?.getReader();if(!reader)fail(400,'Solicitud JSON inválida.');
  const chunks=[];let n=0;for(;;){const {done,value}=await reader.read();if(done)break;n+=value.length;if(n>max){await reader.cancel();fail(413,'Solicitud demasiado grande.');}chunks.push(value);}
  try{const value=JSON.parse(Buffer.concat(chunks).toString('utf8'));if(!value||typeof value!=='object'||Array.isArray(value))throw Error();return value}catch{fail(400,'Solicitud JSON inválida.')}
}
function database(env){return {stmt:(sql,...args)=>env.DB.prepare(sql).bind(...args),first:(sql,...args)=>env.DB.prepare(sql).bind(...args).first(),all:async(sql,...args)=>(await env.DB.prepare(sql).bind(...args).all()).results,run:(sql,...args)=>env.DB.prepare(sql).bind(...args).run()}}
async function maintenance(env){
  const d=database(env),now=Date.now();
  await env.DB.batch([d.stmt("UPDATE orders SET status='expirado' WHERE status='pendiente' AND created<?",new Date(now-86400000).toISOString()),d.stmt('DELETE FROM sessions WHERE expires<?',now),d.stmt('DELETE FROM rate_limits WHERE expires<?',now)]);
}
async function route(req,env){
  const url=new URL(req.url),path=url.pathname,method=req.method,d=database(env);
  if(!['GET','HEAD','POST','PUT','DELETE'].includes(method))fail(405,'Método no permitido.');
  const write=!['GET','HEAD'].includes(method);
  if(write){const origin=req.headers.get('origin');if((origin&&origin!==url.origin)||req.headers.get('sec-fetch-site')==='cross-site')fail(403,'Origen no permitido.');if(['POST','PUT'].includes(method)&&!req.headers.get('content-type')?.startsWith('application/json'))fail(415,'Usa formato JSON.');}
  const ip=req.headers.get('CF-Connecting-IP')||'local';
  async function limit(key,max,window=600000){
    const now=Date.now(),row=await d.first('INSERT INTO rate_limits(key,n,expires) VALUES(?,1,?) ON CONFLICT(key) DO UPDATE SET n=CASE WHEN expires<=? THEN 1 ELSE n+1 END,expires=CASE WHEN expires<=? THEN excluded.expires ELSE expires END RETURNING n',key,now+window,now,now);if(row.n>max)fail(429,'Demasiados intentos. Espera unos minutos.');
  }
  const settings=async()=>JSON.parse((await d.first('SELECT value FROM settings WHERE id=1')).value);
  const username=env.ADMIN_USERNAME||'admin';
  if(path==='/health'&&method==='GET'){await d.first('SELECT 1 AS ok');return json(200,{status:'ok',app:'chloes-world'})}
  if(path==='/api/store'&&method==='GET')return json(200,{settings:await settings(),products:(await d.all('SELECT * FROM products WHERE active=1 ORDER BY id DESC')).map(product)});
  if(path==='/api/admin/login'&&method==='POST'){
    if(typeof env.ADMIN_PASSWORD!=='string'||env.ADMIN_PASSWORD.length<16)fail(503,'Administración no configurada.');
    await limit('login:global',100);await limit('login:'+await hash(ip),12);
    const p=await body(req,5000),expected=Buffer.from(await hash(env.ADMIN_PASSWORD),'hex'),candidate=Buffer.from(await hash(text(p.password,1000)),'hex');
    if(!timingSafeEqual(expected,candidate)||text(p.username,100)!==username)fail(401,'Usuario o contraseña incorrectos.');
    const token=hex(32),csrf=hex(24);await d.run('INSERT INTO sessions VALUES(?,?,?)',await hash(token),csrf,Date.now()+28800000);
    return json(200,{csrf},{'Set-Cookie':'cw_session='+token+cookieAttrs+'; Max-Age=28800'});
  }
  if(path.startsWith('/api/admin/')){
    if(typeof env.ADMIN_PASSWORD!=='string'||env.ADMIN_PASSWORD.length<16)fail(503,'Administración no configurada.');
    const token=(req.headers.get('cookie')||'').split(';').map(x=>x.trim()).find(x=>x.startsWith('cw_session='))?.slice(11)||'';
    const session=/^[a-f0-9]{64}$/.test(token)?await d.first('SELECT * FROM sessions WHERE token=? AND expires>?',await hash(token),Date.now()):null;
    if(!session)fail(401,'Inicia sesión.');if(write&&req.headers.get('x-csrf-token')!==session.csrf)fail(403,'Actualiza el panel e inténtalo de nuevo.');
    if(path==='/api/admin/session'&&method==='GET')return json(200,{csrf:session.csrf,username});
    if(path==='/api/admin/logout'&&method==='POST'){await d.run('DELETE FROM sessions WHERE token=?',session.token);return json(200,{ok:true},{'Set-Cookie':'cw_session='+cookieAttrs+'; Max-Age=0'})}
    if(path==='/api/admin/products'&&method==='GET')return json(200,(await d.all('SELECT * FROM products ORDER BY id DESC')).map(product));
    const pm=path.match(/^\/api\/admin\/products\/(\d+)$/);
    if((path==='/api/admin/products'&&method==='POST')||(pm&&method==='PUT')){
      const p=await body(req),name=text(p.name,120),description=text(p.description,3000);
      if(!name||!categories.includes(p.category))fail(400,'Completa el nombre y una categoría válida.');
      if(!integer(p.price,1,100000000)||!integer(p.stock,0,100000))fail(400,'Precio o existencias inválidos.');
      const sizes=[...new Set((Array.isArray(p.sizes)?p.sizes:[]).map(x=>text(x,30)).filter(Boolean))];if(sizes.length>25)fail(400,'Máximo 25 tallas u opciones.');
      const images=[...new Set(Array.isArray(p.images)?p.images:[])];if(images.length<1||images.length>6)fail(400,'Sube entre una y seis fotos del producto.');
      for(const img of images)if(typeof img!=='string'||!imagePath.test(img)||!await env.IMAGES.head(img.slice(9)))fail(400,'La foto no está disponible. Vuelve a subirla.');
      const now=new Date().toISOString(),args=[name,description,p.category,p.price,p.stock,JSON.stringify(sizes),JSON.stringify(images),p.active===false?0:1];
      const row=pm?await d.first('UPDATE products SET name=?,description=?,category=?,price=?,stock=?,sizes=?,images=?,active=?,updated=? WHERE id=? RETURNING *',...args,now,Number(pm[1])):await d.first('INSERT INTO products(name,description,category,price,stock,sizes,images,active,created,updated) VALUES(?,?,?,?,?,?,?,?,?,?) RETURNING *',...args,now,now);
      if(!row)fail(404,'Producto no encontrado.');return json(pm?200:201,product(row));
    }
    if(pm&&method==='DELETE'){const r=await d.run('UPDATE products SET active=0,updated=? WHERE id=?',new Date().toISOString(),Number(pm[1]));if(!r.meta.changes)fail(404,'Producto no encontrado.');return json(200,{ok:true})}
    if(path==='/api/admin/images'&&method==='POST'){
      await limit('upload:'+session.token,40,60000);const p=await body(req,7500000),m=typeof p.data==='string'&&p.data.match(/^data:image\/(jpeg|png|webp);base64,([A-Za-z0-9+/=]+)$/);if(!m)fail(400,'Solo se aceptan fotos JPG, PNG o WebP.');
      const img=Buffer.from(m[2],'base64');if(img.length<24||img.length>5*1024*1024)fail(400,'La foto debe pesar como máximo 5 MB.');
      const valid=m[1]==='jpeg'?img.subarray(0,3).equals(Buffer.from([255,216,255]))&&img.subarray(-2).equals(Buffer.from([255,217])):m[1]==='png'?img.subarray(0,8).equals(Buffer.from([137,80,78,71,13,10,26,10])):img.toString('ascii',0,4)==='RIFF'&&img.toString('ascii',8,12)==='WEBP';
      if(!valid)fail(400,'El contenido del archivo no corresponde a una foto válida.');
      const ext=m[1]==='jpeg'?'jpg':m[1],name=hex(16)+'.'+ext;await env.IMAGES.put(name,img,{httpMetadata:{contentType:mime[ext]}});return json(201,{url:'/uploads/'+name});
    }
    if(path==='/api/admin/settings'&&method==='GET')return json(200,await settings());
    if(path==='/api/admin/settings'&&method==='PUT'){
      const p=await body(req),whatsapp=text(p.whatsapp,20).replace(/[\s+()-]/g,'');if(whatsapp&&!/^\d{10,15}$/.test(whatsapp))fail(400,'WhatsApp debe incluir el código de país.');
      const value={name:text(p.name,80)||'La tienda de Chloe',whatsapp,delivery:text(p.delivery,1000),contact:text(p.contact,500),ordersEnabled:p.ordersEnabled===true};await d.run('UPDATE settings SET value=? WHERE id=1',JSON.stringify(value));return json(200,value);
    }
    if(path==='/api/admin/orders'&&method==='GET')return json(200,(await d.all('SELECT * FROM orders ORDER BY created DESC LIMIT 500')).map(o=>({...o,items:JSON.parse(o.items)})));
    const om=path.match(/^\/api\/admin\/orders\/([A-F0-9]{12})$/);
    if(om&&method==='PUT'){const p=await body(req);if(!statuses.includes(p.status)||p.status==='expirado')fail(400,'Estado inválido.');const r=await d.run('UPDATE orders SET status=? WHERE id=?',p.status,om[1]);if(!r.meta.changes)fail(404,'Pedido no encontrado.');return json(200,{ok:true})}
    fail(404,'Ruta no encontrada.');
  }
  if(path==='/api/orders'&&method==='POST'){
    await limit('orders:'+await hash(ip),15);const p=await body(req,20000);
    if(!/^[a-f0-9-]{20,64}$/.test(p.requestKey||''))fail(400,'Actualiza la página para preparar tu pedido.');
    const old=await d.first('SELECT id,subtotal FROM orders WHERE request_key=?',p.requestKey);if(old)return json(200,old);
    const customer=text(p.customer,100),phone=text(p.phone,30),address=text(p.address,600),notes=text(p.notes,1000),fulfillment=p.fulfillment;
    if(customer.length<2||!/^\+?[\d ()-]{8,30}$/.test(phone)||!['envio','recogida'].includes(fulfillment)||fulfillment==='envio'&&address.length<8)fail(400,'Completa tu nombre, teléfono y dirección de entrega.');
    if(!Array.isArray(p.items)||!p.items.length||p.items.length>30)fail(400,'Tu bolsa debe contener entre 1 y 30 artículos.');
    const seen=new Set(),items=[];let subtotal=0;
    for(const i of p.items){if(!i||!integer(i.id,1,Number.MAX_SAFE_INTEGER)||!integer(i.quantity,1,50))fail(400,'Cantidad inválida.');const size=text(i.size,30),key=i.id+':'+size;if(seen.has(key))fail(400,'Artículo repetido.');seen.add(key);}
    const rows=await d.all('SELECT * FROM products WHERE active=1 AND id IN (SELECT value FROM json_each(?))',JSON.stringify([...new Set(p.items.map(i=>i.id))]));
    for(const i of p.items){const row=rows.find(r=>r.id===i.id),size=text(i.size,30);if(!row)fail(409,'Un producto ya no está disponible.');const sizes=JSON.parse(row.sizes);if(sizes.length?!sizes.includes(size):!!size)fail(400,'Selecciona una talla u opción válida.');subtotal+=row.price*i.quantity;items.push({id:row.id,name:row.name,price:row.price,quantity:i.quantity,size});}
    const id=hex(6).toUpperCase();
    try{await d.run('INSERT INTO orders(id,customer,phone,address,fulfillment,notes,items,subtotal,created,request_key) VALUES(?,?,?,?,?,?,?,?,?,?)',id,customer,phone,address,fulfillment,notes,JSON.stringify(items),subtotal,new Date().toISOString(),p.requestKey)}catch(e){const existing=await d.first('SELECT id,subtotal FROM orders WHERE request_key=?',p.requestKey);if(existing)return json(200,existing);throw e}
    return json(201,{id,subtotal});
  }
  if(path.startsWith('/api/'))fail(404,'Ruta no encontrada.');
  if(write)fail(405,'Método no permitido.');
  if(imagePath.test(path)){const obj=method==='HEAD'?await env.IMAGES.head(path.slice(9)):await env.IMAGES.get(path.slice(9));if(!obj)fail(404,'Archivo no encontrado.');return new Response(method==='HEAD'?null:obj.body,{headers:{...security,'Content-Type':mime[path.split('.').pop()],'Cache-Control':'public,max-age=31536000,immutable','ETag':obj.httpEtag}})}
  if(path.startsWith('/uploads/'))fail(404,'Archivo no encontrado.');
  const response=await env.ASSETS.fetch(req);const headers=new Headers(response.headers);for(const [k,v] of Object.entries(security))headers.set(k,v);return new Response(response.body,{status:response.status,headers});
}
export default {
  async fetch(req,env){try{return await route(req,env)}catch(e){const message=String(e.message||'');for(const [code,display] of [['ORDERS_DISABLED','Todavía no estamos recibiendo pedidos.'],['PRODUCT_CHANGED','Un producto cambió. Actualiza tu bolsa.'],['OUT_OF_STOCK','No hay suficientes unidades.'],['INVALID_TRANSITION','Ese cambio de estado no está permitido.']])if(message.includes(code))return json(409,{error:display});return json(e.status||500,{error:e.status?e.message:'No se pudo completar la operación. Inténtalo de nuevo.'})}},
  async scheduled(event,env,ctx){ctx.waitUntil(maintenance(env))}
};
