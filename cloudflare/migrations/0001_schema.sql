CREATE TABLE IF NOT EXISTS products(id INTEGER PRIMARY KEY,name TEXT NOT NULL,description TEXT NOT NULL,category TEXT NOT NULL,price INTEGER NOT NULL CHECK(price>=0),stock INTEGER NOT NULL CHECK(stock>=0),sizes TEXT NOT NULL DEFAULT '[]',images TEXT NOT NULL DEFAULT '[]',active INTEGER NOT NULL DEFAULT 1,created TEXT NOT NULL,updated TEXT NOT NULL);
CREATE TABLE IF NOT EXISTS settings(id INTEGER PRIMARY KEY CHECK(id=1),value TEXT NOT NULL);
CREATE TABLE IF NOT EXISTS sessions(token TEXT PRIMARY KEY,csrf TEXT NOT NULL,expires INTEGER NOT NULL);
CREATE TABLE IF NOT EXISTS orders(id TEXT PRIMARY KEY,customer TEXT NOT NULL,phone TEXT NOT NULL,address TEXT NOT NULL,fulfillment TEXT NOT NULL,notes TEXT NOT NULL,items TEXT NOT NULL,subtotal INTEGER NOT NULL,status TEXT NOT NULL DEFAULT 'pendiente',created TEXT NOT NULL,request_key TEXT UNIQUE NOT NULL);
CREATE TABLE IF NOT EXISTS rate_limits(key TEXT PRIMARY KEY,n INTEGER NOT NULL,expires INTEGER NOT NULL);
CREATE INDEX IF NOT EXISTS orders_expiration ON orders(status,created);
CREATE INDEX IF NOT EXISTS sessions_expiration ON sessions(expires);
CREATE INDEX IF NOT EXISTS rate_expiration ON rate_limits(expires);
INSERT OR IGNORE INTO settings VALUES(1,'{"name":"La tienda de Chloe","whatsapp":"","delivery":"Envíos y pago a coordinar antes de confirmar el pedido.","contact":"","ordersEnabled":false}');
