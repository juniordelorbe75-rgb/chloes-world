-- Apply only AFTER importing historical orders and inventory.
CREATE TRIGGER IF NOT EXISTS reserve_stock BEFORE INSERT ON orders WHEN NEW.status='pendiente' BEGIN
  SELECT CASE WHEN COALESCE((SELECT json_extract(value,'$.ordersEnabled') FROM settings WHERE id=1),0)<>1 THEN RAISE(ABORT,'ORDERS_DISABLED') END;
  SELECT CASE WHEN EXISTS(SELECT 1 FROM json_each(NEW.items) i LEFT JOIN products p ON p.id=json_extract(i.value,'$.id') WHERE p.id IS NULL OR p.active<>1 OR p.price<>json_extract(i.value,'$.price') OR p.name<>json_extract(i.value,'$.name') OR (json_array_length(p.sizes)>0 AND NOT EXISTS(SELECT 1 FROM json_each(p.sizes) s WHERE s.value=json_extract(i.value,'$.size'))) OR (json_array_length(p.sizes)=0 AND json_extract(i.value,'$.size')<>'')) THEN RAISE(ABORT,'PRODUCT_CHANGED') END;
  SELECT CASE WHEN EXISTS(SELECT 1 FROM json_each(NEW.items) i JOIN products p ON p.id=json_extract(i.value,'$.id') GROUP BY p.id HAVING SUM(json_extract(i.value,'$.quantity'))>MAX(p.stock)) THEN RAISE(ABORT,'OUT_OF_STOCK') END;
  UPDATE products SET stock=stock-(SELECT SUM(json_extract(i.value,'$.quantity')) FROM json_each(NEW.items) i WHERE json_extract(i.value,'$.id')=products.id) WHERE id IN (SELECT json_extract(value,'$.id') FROM json_each(NEW.items));
END;
CREATE TRIGGER IF NOT EXISTS validate_order_status BEFORE UPDATE OF status ON orders WHEN OLD.status<>NEW.status BEGIN
  SELECT CASE WHEN NOT ((OLD.status='pendiente' AND NEW.status IN ('confirmado','cancelado','expirado')) OR (OLD.status='confirmado' AND NEW.status IN ('preparando','cancelado')) OR (OLD.status='preparando' AND NEW.status IN ('entregado','cancelado'))) THEN RAISE(ABORT,'INVALID_TRANSITION') END;
END;
CREATE TRIGGER IF NOT EXISTS release_stock AFTER UPDATE OF status ON orders WHEN OLD.status<>NEW.status AND NEW.status IN ('cancelado','expirado') BEGIN
  UPDATE products SET stock=stock+(SELECT SUM(json_extract(i.value,'$.quantity')) FROM json_each(OLD.items) i WHERE json_extract(i.value,'$.id')=products.id) WHERE id IN (SELECT json_extract(value,'$.id') FROM json_each(OLD.items));
END;
