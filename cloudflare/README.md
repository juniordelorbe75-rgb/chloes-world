# Migración a Cloudflare — La tienda de Chloe

Rama aislada de main. El frontend original se conserva en public/. Workers sirve tanto archivos estáticos como API bajo un dominio, D1 guarda catálogo y pedidos, R2 guarda fotos. No se necesita Render ni un servidor Node en producción. No se ha publicado ni probado todavía en Cloudflare.

## Prueba local (Node 24+, Wrangler 4.45+)
Desde la raíz:
```powershell
git switch cloudflare-migration
node --check cloudflare/worker.mjs
node --test cloudflare/inventory.test.mjs
npx wrangler@4 d1 migrations apply DB --local
npx wrangler@4 dev
```
Antes de iniciar dev, configura ADMIN_PASSWORD con una contraseña aleatoria de 16+ caracteres en .dev.vars local (no subir a GitHub). Verifica que .dev.vars y .wrangler/ estén excluidos. Prueba /health, /api/store, /admin, creación/edición/archivo de productos y fotos JPG/PNG/WebP, pedidos repetidos y cancelaciones.

## Recuperación de datos de Render (antes de activar pedidos)
No borrar ni cambiar el disco existente. Si Render sigue suspendido, solicitar a soporte acceso o respaldo del disco persistente /var/data. Con el servicio sin escrituras, sacar un respaldo consistente de store.db con la API backup de SQLite y todos los archivos de uploads/. No copiar un SQLite activo sin su WAL. Confirmar que la copia abre con PRAGMA integrity_check. No publicar datos reales, clientes, credenciales ni imágenes privadas en GitHub.
El archivo cloudflare/export-data.mjs genera un SQL de datos a partir de una copia consistente. Importa productos, configuraciones y pedidos; no sesiones. Desactiva los pedidos temporalmente. No modifica el respaldo original.

## Publicación (solo cuando los datos estén respaldados)
En una PC con acceso a Cloudflare:
1. Habilitar Workers Free y R2 Standard. R2 tiene franquicia gratuita, pero puede generar cargos si se supera.
2. Ejecutar npx wrangler@4 login, npx wrangler@4 d1 create chloe-store y npx wrangler@4 r2 bucket create chloe-store-images (solo si no existen). Añadir database_id devuelto en wrangler.jsonc. No reutilizar una base de otro proyecto.
3. En una D1 NUEVA, ejecutar primero npx wrangler@4 d1 execute DB --remote --file=cloudflare/migrations/0001_schema.sql. Si hay datos antiguos, generar el SQL fuera del repo con node cloudflare/export-data.mjs RUTA_BACKUP RUTA_SQL y ejecutar npx wrangler@4 d1 execute DB --remote --file=RUTA_SQL. Si no se recuperó ningún dato, no asumir que la tienda estaba vacía.
4. Subir cada archivo del respaldo uploads/ a R2 usando su nombre original sin prefijo: npx wrangler@4 r2 object put chloe-store-images/NOMBRE.jpg --file=RUTA_FOTO --remote. Comprobar que todos los nombres coinciden con las URLs /uploads/ almacenadas en la base.
5. Ejecutar npx wrangler@4 d1 migrations apply DB --remote. Esto aplica el esquema idempotente y los triggers de inventario DESPUÉS de importar pedidos históricos (no antes).
6. Ejecutar npx wrangler@4 deploy y npx wrangler@4 secret put ADMIN_PASSWORD; introducir una nueva contraseña privada, larga y aleatoria. La administración falla cerrada mientras no exista ese secreto. No enviarlo en chat. El usuario por defecto es admin.
7. Verificar la URL workers.dev que devuelve Wrangler; revisar /health, /api/store y /admin. Confirmar el catálogo, todas las fotos, cantidad de pedidos históricos, existencias, pedidos/cancelaciones y persistencia. Habilitar pedidos en el panel solamente tras validar los datos. No eliminar Render hasta confirmar todo y conservar respaldo.
8. Opcional: conectar este repositorio en Workers Builds para despliegues futuros desde la rama revisada. No configurar despliegue automático de ramas que compartan la base de producción.

## Notas
El nuevo backend utiliza triggers SQLite para reservar/devolver unidades atómicamente y evitar dobles descuentos. Las sesiones antiguas no se migran. Un cron cada 15 minutos expira pedidos pendientes mayores de 24 h y limpia sesiones y límites de intentos. Las imágenes permanecen en R2; no se exponen las credenciales. La versión requiere validación real de límites CPU/carga y pruebas de integración D1/R2 antes de producción.
