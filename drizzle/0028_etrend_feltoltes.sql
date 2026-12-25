-- 0028 – A vendég által kapott (külső) edzői étrend feltöltése, ellenőrzési és jóváhagyási folyamattal (2026-12-25).
--
--  * A feltöltés SOHA nem lesz automatikusan étrend, és nem hagyja jóvá semmit. Állapotai:
--      piszkozat (a fájlok feltöltése folyik) → feltoltve (beküldve) → ellenorzes_alatt → rogzitve | elutasitva;
--      a vendég a még nem ellenőrzött beküldést visszavonhatja (visszavonva).
--    A „rögzítve” csak azt jelenti, hogy egy admin megnézte és feldolgozta (megjegyzéssel, esetleg egy étrendhez
--    kapcsolva); az étrend jóváhagyása a meglévő, külön folyamat marad.
--  * A fájl az adatbázisban van (bytea), típus- és méretkorláttal: PDF, JPEG, PNG, HEIC, DOCX; legfeljebb 4 MB
--    fájlonként, 10 fájl beküldésenként. A típust a fájl eleje (magic bytes) is igazolja, nem csak a kiterjesztés.
--  * Csak a vendég (a sajátját) és az admin látja. Edző és konyha nem fér hozzá (az étrend egészségügyi adat lehet).
--  * Senki nem töröl: a megőrzés a megőrzési szabályokhoz tartozik (automatikus törlés nincs).
--  * Minden lépés naplózva (audit_log), a fájl tartalma nélkül.

ALTER TYPE notification_event ADD VALUE IF NOT EXISTS 'etrend_feltoltes';
--> statement-breakpoint

CREATE OR REPLACE FUNCTION app_upload_magic_ok(mime text, c bytea) RETURNS boolean
LANGUAGE sql IMMUTABLE AS $$
  SELECT CASE mime
    WHEN 'application/pdf' THEN substring(c FROM 1 FOR 5) = decode('255044462d', 'hex')
    WHEN 'image/jpeg' THEN substring(c FROM 1 FOR 3) = decode('ffd8ff', 'hex')
    WHEN 'image/png' THEN substring(c FROM 1 FOR 8) = decode('89504e470d0a1a0a', 'hex')
    WHEN 'image/heic' THEN substring(c FROM 5 FOR 4) = decode('66747970', 'hex')
      AND encode(substring(c FROM 9 FOR 4), 'escape') IN ('heic', 'heix', 'hevc', 'hevx', 'heim', 'heis', 'mif1', 'msf1')
    WHEN 'application/vnd.openxmlformats-officedocument.wordprocessingml.document' THEN substring(c FROM 1 FOR 4) = decode('504b0304', 'hex')
    ELSE false
  END
$$;
--> statement-breakpoint

CREATE TABLE IF NOT EXISTS diet_uploads (
  id serial PRIMARY KEY,
  customer_id integer NOT NULL REFERENCES customers(id) ON DELETE CASCADE,
  trainer_name text NOT NULL,
  trainer_email text,
  title text,
  valid_from date NOT NULL,
  guest_note text,
  status text NOT NULL DEFAULT 'piszkozat',
  review_note text,
  reviewed_by integer REFERENCES users(id) ON DELETE SET NULL,
  reviewed_at timestamptz,
  diet_id integer REFERENCES diets(id) ON DELETE SET NULL,
  submitted_at timestamptz,
  created_at timestamptz NOT NULL DEFAULT now(),
  CONSTRAINT diet_uploads_status CHECK (status IN ('piszkozat', 'feltoltve', 'ellenorzes_alatt', 'rogzitve', 'elutasitva', 'visszavonva')),
  CONSTRAINT diet_uploads_trainer CHECK (length(btrim(trainer_name)) BETWEEN 1 AND 120),
  CONSTRAINT diet_uploads_email CHECK (trainer_email IS NULL OR (length(trainer_email) <= 200 AND trainer_email ~ '^[^@[:space:]]+@[^@[:space:]]+\.[^@[:space:]]+$')),
  CONSTRAINT diet_uploads_texts CHECK (coalesce(length(title), 0) <= 120 AND coalesce(length(guest_note), 0) <= 1000 AND coalesce(length(review_note), 0) <= 1000),
  CONSTRAINT diet_uploads_decision_note CHECK (status NOT IN ('rogzitve', 'elutasitva') OR length(btrim(coalesce(review_note, ''))) > 0),
  CONSTRAINT diet_uploads_diet_only_recorded CHECK (diet_id IS NULL OR status = 'rogzitve')
);
--> statement-breakpoint
CREATE INDEX IF NOT EXISTS diet_uploads_customer_idx ON diet_uploads (customer_id);
--> statement-breakpoint
CREATE INDEX IF NOT EXISTS diet_uploads_status_idx ON diet_uploads (status);
--> statement-breakpoint

CREATE TABLE IF NOT EXISTS diet_upload_files (
  id serial PRIMARY KEY,
  upload_id integer NOT NULL REFERENCES diet_uploads(id) ON DELETE CASCADE,
  file_name text NOT NULL,
  mime text NOT NULL,
  size integer NOT NULL,
  sha256 text NOT NULL,
  content bytea NOT NULL,
  created_at timestamptz NOT NULL DEFAULT now(),
  CONSTRAINT diet_upload_files_name CHECK (length(file_name) BETWEEN 1 AND 200),
  CONSTRAINT diet_upload_files_size CHECK (size BETWEEN 1 AND 4194304 AND octet_length(content) = size),
  CONSTRAINT diet_upload_files_magic CHECK (app_upload_magic_ok(mime, content))
);
--> statement-breakpoint
CREATE INDEX IF NOT EXISTS diet_upload_files_upload_idx ON diet_upload_files (upload_id);
--> statement-breakpoint

-- Access: the guest reads their own, the admin reads all; nobody writes directly (only through the functions below).
REVOKE ALL ON diet_uploads, diet_upload_files FROM agora_app, agora_staff, agora_kitchen, agora_trainer;
--> statement-breakpoint
REVOKE ALL ON SEQUENCE diet_uploads_id_seq, diet_upload_files_id_seq FROM agora_app, agora_staff, agora_kitchen, agora_trainer;
--> statement-breakpoint
GRANT SELECT ON diet_uploads, diet_upload_files TO agora_app, agora_staff;
--> statement-breakpoint
ALTER TABLE diet_uploads ENABLE ROW LEVEL SECURITY;
--> statement-breakpoint
ALTER TABLE diet_uploads FORCE ROW LEVEL SECURITY;
--> statement-breakpoint
ALTER TABLE diet_upload_files ENABLE ROW LEVEL SECURITY;
--> statement-breakpoint
ALTER TABLE diet_upload_files FORCE ROW LEVEL SECURITY;
--> statement-breakpoint
DROP POLICY IF EXISTS diet_uploads_own ON diet_uploads;
--> statement-breakpoint
CREATE POLICY diet_uploads_own ON diet_uploads FOR SELECT TO agora_app
  USING (app_role() = 'ugyfel' AND customer_id = app_customer_id());
--> statement-breakpoint
DROP POLICY IF EXISTS diet_uploads_admin ON diet_uploads;
--> statement-breakpoint
CREATE POLICY diet_uploads_admin ON diet_uploads FOR SELECT TO agora_staff USING (app_role() IN ('admin', 'system'));
--> statement-breakpoint
DROP POLICY IF EXISTS diet_upload_files_own ON diet_upload_files;
--> statement-breakpoint
CREATE POLICY diet_upload_files_own ON diet_upload_files FOR SELECT TO agora_app
  USING (app_role() = 'ugyfel' AND EXISTS (SELECT 1 FROM diet_uploads u WHERE u.id = upload_id AND u.customer_id = app_customer_id()));
--> statement-breakpoint
DROP POLICY IF EXISTS diet_upload_files_admin ON diet_upload_files;
--> statement-breakpoint
CREATE POLICY diet_upload_files_admin ON diet_upload_files FOR SELECT TO agora_staff USING (app_role() IN ('admin', 'system'));
--> statement-breakpoint

CREATE OR REPLACE FUNCTION app_my_upload(uid integer) RETURNS diet_uploads
LANGUAGE plpgsql SECURITY DEFINER SET search_path = public AS $$
DECLARE u diet_uploads;
BEGIN
  IF app_role() <> 'ugyfel' OR app_customer_id() IS NULL THEN
    RAISE EXCEPTION 'Csak vendég tölthet fel étrendet.' USING ERRCODE = 'insufficient_privilege';
  END IF;
  SELECT * INTO u FROM diet_uploads WHERE id = uid AND customer_id = app_customer_id() FOR UPDATE;
  IF NOT FOUND THEN
    RAISE EXCEPTION 'Nincs ilyen feltöltésed.' USING ERRCODE = 'P0001';
  END IF;
  RETURN u;
END
$$;
--> statement-breakpoint

CREATE OR REPLACE FUNCTION app_diet_upload_start(trainer text, email text, ttl text, starts date, note text) RETURNS integer
LANGUAGE plpgsql SECURITY DEFINER SET search_path = public AS $$
DECLARE new_id integer;
BEGIN
  IF app_role() <> 'ugyfel' OR app_customer_id() IS NULL THEN
    RAISE EXCEPTION 'Csak vendég tölthet fel étrendet.' USING ERRCODE = 'insufficient_privilege';
  END IF;
  IF (SELECT count(*) FROM diet_uploads WHERE customer_id = app_customer_id() AND status IN ('piszkozat', 'feltoltve', 'ellenorzes_alatt')) >= 3 THEN
    RAISE EXCEPTION 'Egyszerre legfeljebb 3 feldolgozás alatt álló feltöltésed lehet. Várd meg az ellenőrzést, vagy vonj vissza egyet.' USING ERRCODE = 'P0001';
  END IF;
  IF (SELECT count(*) FROM diet_uploads WHERE customer_id = app_customer_id() AND created_at > now() - interval '24 hours') >= 5 THEN
    RAISE EXCEPTION 'Egy nap alatt legfeljebb 5 feltöltést indíthatsz.' USING ERRCODE = 'P0001';
  END IF;
  INSERT INTO diet_uploads (customer_id, trainer_name, trainer_email, title, valid_from, guest_note)
  VALUES (app_customer_id(), btrim(trainer), nullif(btrim(email), ''), nullif(btrim(ttl), ''), starts, nullif(btrim(note), ''))
  RETURNING id INTO new_id;
  RETURN new_id;
END
$$;
--> statement-breakpoint

CREATE OR REPLACE FUNCTION app_diet_upload_add_file(uid integer, name text, kind text, c bytea) RETURNS integer
LANGUAGE plpgsql SECURITY DEFINER SET search_path = public AS $$
DECLARE
  u diet_uploads := app_my_upload(uid);
  hash text := encode(sha256(c), 'hex');
  new_id integer;
BEGIN
  IF u.status <> 'piszkozat' THEN
    RAISE EXCEPTION 'A beküldött feltöltéshez már nem adható fájl.' USING ERRCODE = 'P0001';
  END IF;
  IF (SELECT count(*) FROM diet_upload_files WHERE upload_id = uid) >= 10 THEN
    RAISE EXCEPTION 'Egy feltöltéshez legfeljebb 10 fájl tartozhat.' USING ERRCODE = 'P0001';
  END IF;
  IF c IS NULL OR octet_length(c) = 0 OR octet_length(c) > 4194304 THEN
    RAISE EXCEPTION 'A fájl üres, vagy nagyobb 4 MB-nál.' USING ERRCODE = 'P0001';
  END IF;
  IF NOT coalesce(app_upload_magic_ok(kind, c), false) THEN
    RAISE EXCEPTION 'A fájl tartalma nem egyezik a típusával (PDF, JPG, PNG, HEIC vagy DOCX lehet).' USING ERRCODE = 'P0001';
  END IF;
  IF EXISTS (SELECT 1 FROM diet_upload_files WHERE upload_id = uid AND sha256 = hash) THEN
    RAISE EXCEPTION 'Ezt a fájlt már hozzáadtad.' USING ERRCODE = 'P0001';
  END IF;
  INSERT INTO diet_upload_files (upload_id, file_name, mime, size, sha256, content)
  VALUES (uid, left(btrim(name), 200), kind, octet_length(c), hash, c)
  RETURNING id INTO new_id;
  RETURN new_id;
END
$$;
--> statement-breakpoint

CREATE OR REPLACE FUNCTION app_diet_upload_submit(uid integer) RETURNS void
LANGUAGE plpgsql SECURITY DEFINER SET search_path = public AS $$
DECLARE
  u diet_uploads := app_my_upload(uid);
  files integer;
  guest text;
BEGIN
  IF u.status <> 'piszkozat' THEN
    RAISE EXCEPTION 'Ezt a feltöltést már beküldted.' USING ERRCODE = 'P0001';
  END IF;
  SELECT count(*) INTO files FROM diet_upload_files WHERE upload_id = uid;
  IF files = 0 THEN
    RAISE EXCEPTION 'Adj hozzá legalább egy fájlt.' USING ERRCODE = 'P0001';
  END IF;
  UPDATE diet_uploads SET status = 'feltoltve', submitted_at = now() WHERE id = uid;
  SELECT btrim(coalesce(us.last_name, '') || ' ' || coalesce(us.first_name, '')) INTO guest
    FROM customers cu JOIN users us ON us.id = cu.user_id WHERE cu.id = u.customer_id;
  INSERT INTO audit_log (user_id, role, action, entity, entity_id, details)
  VALUES (app_user_id(), 'ugyfel', 'etrend_feltoltes_bekuldve', 'diet_uploads', uid, jsonb_build_object('files', files));
  PERFORM app_notify_role('etrend_feltoltes', 'admin',
    jsonb_build_object('audience', 'admin', 'uploadId', uid, 'guest', guest, 'fileCount', files, 'status', 'feltoltve'), false);
END
$$;
--> statement-breakpoint

CREATE OR REPLACE FUNCTION app_diet_upload_withdraw(uid integer) RETURNS void
LANGUAGE plpgsql SECURITY DEFINER SET search_path = public AS $$
DECLARE u diet_uploads := app_my_upload(uid);
BEGIN
  IF u.status NOT IN ('piszkozat', 'feltoltve') THEN
    RAISE EXCEPTION 'Az ellenőrzés alatt álló vagy lezárt feltöltés már nem vonható vissza.' USING ERRCODE = 'P0001';
  END IF;
  UPDATE diet_uploads SET status = 'visszavonva' WHERE id = uid;
  INSERT INTO audit_log (user_id, role, action, entity, entity_id, details)
  VALUES (app_user_id(), 'ugyfel', 'etrend_feltoltes_visszavonva', 'diet_uploads', uid, jsonb_build_object('from', u.status));
END
$$;
--> statement-breakpoint

-- The admin's review. Never creates or approves a diet: "rogzitve" records that the upload was processed (with a
-- note, and optionally the guest's diet it was recorded in); that diet keeps its own status and approval.
CREATE OR REPLACE FUNCTION app_diet_upload_review(uid integer, next_status text, note text, diet integer) RETURNS void
LANGUAGE plpgsql SECURITY DEFINER SET search_path = public AS $$
DECLARE
  u diet_uploads;
  guest_user integer;
BEGIN
  IF app_role() <> 'admin' THEN
    RAISE EXCEPTION 'Csak admin ellenőrizheti a feltöltött étrendet.' USING ERRCODE = 'insufficient_privilege';
  END IF;
  SELECT * INTO u FROM diet_uploads WHERE id = uid FOR UPDATE;
  IF NOT FOUND THEN
    RAISE EXCEPTION 'Nincs ilyen feltöltés.' USING ERRCODE = 'P0001';
  END IF;
  IF NOT ((u.status = 'feltoltve' AND next_status IN ('ellenorzes_alatt', 'rogzitve', 'elutasitva'))
       OR (u.status = 'ellenorzes_alatt' AND next_status IN ('rogzitve', 'elutasitva'))) THEN
    RAISE EXCEPTION 'Ez az állapotváltás nem lehetséges (% → %).', u.status, next_status USING ERRCODE = 'P0001';
  END IF;
  IF next_status IN ('rogzitve', 'elutasitva') AND length(btrim(coalesce(note, ''))) = 0 THEN
    RAISE EXCEPTION 'A döntéshez írd le az indoklást (mit rögzítettél, vagy miért utasítod el).' USING ERRCODE = 'P0001';
  END IF;
  IF diet IS NOT NULL AND (next_status <> 'rogzitve' OR NOT EXISTS (SELECT 1 FROM diets d WHERE d.id = diet AND d.customer_id = u.customer_id)) THEN
    RAISE EXCEPTION 'Csak a vendég saját étrendje kapcsolható a rögzített feltöltéshez.' USING ERRCODE = 'P0001';
  END IF;
  UPDATE diet_uploads
    SET status = next_status, review_note = nullif(left(btrim(coalesce(note, '')), 1000), ''), reviewed_by = app_user_id(), reviewed_at = now(),
        diet_id = CASE WHEN next_status = 'rogzitve' THEN diet END
    WHERE id = uid;
  INSERT INTO audit_log (user_id, role, action, entity, entity_id, details)
  VALUES (app_user_id(), 'admin', 'etrend_feltoltes_ellenorzes', 'diet_uploads', uid,
          jsonb_build_object('from', u.status, 'to', next_status, 'note', left(coalesce(note, ''), 500), 'dietId', diet));
  SELECT user_id INTO guest_user FROM customers WHERE id = u.customer_id;
  PERFORM app_notify('etrend_feltoltes', guest_user,
    jsonb_build_object('audience', 'vendeg', 'uploadId', uid, 'status', next_status, 'trainerName', u.trainer_name), false);
END
$$;
--> statement-breakpoint

REVOKE ALL ON FUNCTION app_upload_magic_ok(text, bytea), app_my_upload(integer), app_diet_upload_start(text, text, text, date, text),
  app_diet_upload_add_file(integer, text, text, bytea), app_diet_upload_submit(integer), app_diet_upload_withdraw(integer),
  app_diet_upload_review(integer, text, text, integer) FROM PUBLIC;
--> statement-breakpoint
GRANT EXECUTE ON FUNCTION app_diet_upload_start(text, text, text, date, text), app_diet_upload_add_file(integer, text, text, bytea),
  app_diet_upload_submit(integer), app_diet_upload_withdraw(integer) TO agora_app;
--> statement-breakpoint
GRANT EXECUTE ON FUNCTION app_diet_upload_review(integer, text, text, integer) TO agora_staff;
--> statement-breakpoint
GRANT EXECUTE ON FUNCTION app_upload_magic_ok(text, bytea) TO agora_app, agora_staff;
