-- 2026-12-25 G7: konfigurálható megőrzési szabályok. Új adatkörök (feltöltött étrendfájlok, rendelések, MI-profil,
-- inaktív vendégfiókok), a lejárt adatokkal végzendő művelet (törlés vagy anonimizálás), tervezet → jóváhagyott
-- állapot és naplózott próbafuttatás. A rendszer továbbra sem töröl semmit: törlő futtatás nincs, azt csak a jogi
-- megőrzési idők meghatározása után, külön fejlesztéssel és jóváhagyással lehet bevezetni (docs/adatmegorzes.md).
ALTER TABLE retention_policies DROP CONSTRAINT IF EXISTS retention_policies_kind_check;
--> statement-breakpoint
ALTER TABLE retention_policies ADD CONSTRAINT retention_policies_kind_check CHECK (kind IN (
  'audit_log', 'order_status_history', 'notifications', 'sessions', 'password_resets', 'ai_generations',
  'diet_uploads', 'orders', 'ai_profiles', 'inactive_accounts'));
--> statement-breakpoint
ALTER TABLE retention_policies ADD COLUMN IF NOT EXISTS action text;
--> statement-breakpoint
ALTER TABLE retention_policies ADD COLUMN IF NOT EXISTS status text NOT NULL DEFAULT 'nincs_dontes';
--> statement-breakpoint
ALTER TABLE retention_policies ADD COLUMN IF NOT EXISTS approved_by integer REFERENCES users(id) ON DELETE SET NULL;
--> statement-breakpoint
ALTER TABLE retention_policies ADD COLUMN IF NOT EXISTS approved_at timestamptz;
--> statement-breakpoint
-- A már rögzített időszak (0022) tervezet: jóváhagyás nélkül egyik sem számít elfogadott szabálynak.
UPDATE retention_policies SET status = 'tervezet' WHERE months IS NOT NULL AND status = 'nincs_dontes';
--> statement-breakpoint
ALTER TABLE retention_policies ADD CONSTRAINT retention_policies_action_check CHECK (action IS NULL OR action IN ('torles', 'anonimizalas'));
--> statement-breakpoint
ALTER TABLE retention_policies ADD CONSTRAINT retention_policies_status_check CHECK (
  (status = 'nincs_dontes' AND months IS NULL AND action IS NULL AND approved_at IS NULL)
  OR (status = 'tervezet' AND months IS NOT NULL AND approved_at IS NULL)
  OR (status = 'jovahagyva' AND months IS NOT NULL AND action IS NOT NULL AND btrim(note) <> '' AND approved_at IS NOT NULL));
--> statement-breakpoint
INSERT INTO retention_policies (kind) VALUES ('diet_uploads'), ('orders'), ('ai_profiles'), ('inactive_accounts')
ON CONFLICT (kind) DO NOTHING;
--> statement-breakpoint
-- Rögzítés: időszak (üres = nincs döntés), művelet (lehet még üres), a döntés alapja. Minden módosítás tervezetbe
-- teszi vissza a szabályt (a korábbi jóváhagyás elvész), és naplózódik.
CREATE OR REPLACE FUNCTION app_retention_set_rule(k text, m integer, act text, why text) RETURNS void
LANGUAGE plpgsql SECURITY DEFINER SET search_path = public AS $$
DECLARE
  prev retention_policies%ROWTYPE;
  v_note text := left(nullif(btrim(coalesce(why, '')), ''), 450);
  v_act text := nullif(btrim(coalesce(act, '')), '');
BEGIN
  IF app_role() <> 'admin' THEN
    RAISE EXCEPTION 'A megőrzési szabályt csak admin rögzítheti.' USING ERRCODE = 'insufficient_privilege';
  END IF;
  IF v_note IS NULL THEN
    RAISE EXCEPTION 'Add meg a döntés alapját (pl. adatkezelési tájékoztató, jogi vélemény).' USING ERRCODE = 'check_violation';
  END IF;
  IF m IS NOT NULL AND (m < 1 OR m > 240) THEN
    RAISE EXCEPTION 'A megőrzési idő 1 és 240 hónap között lehet.' USING ERRCODE = 'check_violation';
  END IF;
  IF v_act IS NOT NULL AND v_act NOT IN ('torles', 'anonimizalas') THEN
    RAISE EXCEPTION 'Ismeretlen művelet.' USING ERRCODE = 'check_violation';
  END IF;
  IF m IS NULL AND v_act IS NOT NULL THEN
    RAISE EXCEPTION 'Művelet csak megőrzési idővel együtt adható meg.' USING ERRCODE = 'check_violation';
  END IF;
  SELECT * INTO prev FROM retention_policies WHERE kind = k FOR UPDATE;
  IF NOT FOUND THEN
    RAISE EXCEPTION 'Ismeretlen adatkör.' USING ERRCODE = 'check_violation';
  END IF;
  UPDATE retention_policies
     SET months = m, action = v_act, note = v_note, decided_by = app_user_id(), decided_at = now(),
         status = CASE WHEN m IS NULL THEN 'nincs_dontes' ELSE 'tervezet' END, approved_by = NULL, approved_at = NULL
   WHERE kind = k;
  INSERT INTO audit_log (user_id, role, action, entity, entity_id, details)
  VALUES (app_user_id(), 'admin', 'megorzes_beallitas', 'retention_policies', NULL,
          jsonb_build_object('kind', k, 'old', prev.months, 'new', m, 'oldAction', prev.action, 'action', v_act,
                             'wasApproved', prev.status = 'jovahagyva', 'note', v_note));
END
$$;
--> statement-breakpoint
-- A 0022-es hívás a műveletet megtartja (időszak nélkül nincs művelet).
CREATE OR REPLACE FUNCTION app_retention_set(k text, m integer, why text) RETURNS void
LANGUAGE plpgsql SECURITY DEFINER SET search_path = public AS $$
BEGIN
  PERFORM app_retention_set_rule(k, m, CASE WHEN m IS NULL THEN NULL ELSE (SELECT rp.action FROM retention_policies rp WHERE rp.kind = k) END, why);
END
$$;
--> statement-breakpoint
-- Jóváhagyás: csak teljes (időszak + művelet + alap) tervezet. Jóváhagyott szabály sem indít törlést.
CREATE OR REPLACE FUNCTION app_retention_approve(k text) RETURNS void
LANGUAGE plpgsql SECURITY DEFINER SET search_path = public AS $$
DECLARE
  r retention_policies%ROWTYPE;
BEGIN
  IF app_role() <> 'admin' THEN
    RAISE EXCEPTION 'A megőrzési szabályt csak admin hagyhatja jóvá.' USING ERRCODE = 'insufficient_privilege';
  END IF;
  SELECT * INTO r FROM retention_policies WHERE kind = k FOR UPDATE;
  IF NOT FOUND THEN
    RAISE EXCEPTION 'Ismeretlen adatkör.' USING ERRCODE = 'check_violation';
  END IF;
  IF r.status <> 'tervezet' THEN
    RAISE EXCEPTION 'Csak rögzített, még jóvá nem hagyott szabály hagyható jóvá.' USING ERRCODE = 'check_violation';
  END IF;
  IF r.action IS NULL THEN
    RAISE EXCEPTION 'Jóváhagyás előtt add meg, mi történjen a lejárt adatokkal (törlés vagy anonimizálás).' USING ERRCODE = 'check_violation';
  END IF;
  UPDATE retention_policies SET status = 'jovahagyva', approved_by = app_user_id(), approved_at = now() WHERE kind = k;
  INSERT INTO audit_log (user_id, role, action, entity, entity_id, details)
  VALUES (app_user_id(), 'admin', 'megorzes_jovahagyas', 'retention_policies', NULL,
          jsonb_build_object('kind', k, 'months', r.months, 'action', r.action, 'note', r.note, 'decidedBy', r.decided_by));
END
$$;
--> statement-breakpoint
CREATE OR REPLACE FUNCTION app_retention_report()
RETURNS TABLE (kind text, months integer, total bigint, older bigint, oldest timestamptz)
LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path = public AS $$
DECLARE
  p record;
  cut timestamptz;
BEGIN
  IF coalesce(nullif(app_role(), ''), 'system') NOT IN ('admin', 'system') THEN
    RAISE EXCEPTION 'Ehhez nincs jogosultságod.' USING ERRCODE = 'insufficient_privilege';
  END IF;
  FOR p IN SELECT rp.kind, rp.months FROM retention_policies rp ORDER BY rp.kind LOOP
    cut := CASE WHEN p.months IS NULL THEN NULL ELSE now() - make_interval(months => p.months) END;
    kind := p.kind;
    months := p.months;
    CASE p.kind
      WHEN 'audit_log' THEN
        SELECT count(*), count(*) FILTER (WHERE a.created_at < cut), min(a.created_at) INTO total, older, oldest FROM audit_log a;
      WHEN 'order_status_history' THEN
        SELECT count(*), count(*) FILTER (WHERE h.changed_at < cut), min(h.changed_at) INTO total, older, oldest FROM order_status_history h;
      WHEN 'notifications' THEN
        SELECT count(*), count(*) FILTER (WHERE n.created_at < cut), min(n.created_at) INTO total, older, oldest FROM notifications n;
      WHEN 'sessions' THEN
        SELECT count(*), count(*) FILTER (WHERE s.created_at < cut), min(s.created_at) INTO total, older, oldest FROM sessions s;
      WHEN 'password_resets' THEN
        SELECT count(*), count(*) FILTER (WHERE r.created_at < cut), min(r.created_at) INTO total, older, oldest FROM password_resets r;
      WHEN 'ai_generations' THEN
        SELECT count(*), count(*) FILTER (WHERE g.created_at < cut), min(g.created_at) INTO total, older, oldest FROM ai_generations g;
      WHEN 'diet_uploads' THEN
        SELECT count(*), count(*) FILTER (WHERE coalesce(d.submitted_at, d.created_at) < cut), min(coalesce(d.submitted_at, d.created_at))
          INTO total, older, oldest FROM diet_uploads d;
      WHEN 'orders' THEN
        SELECT count(*), count(*) FILTER (WHERE o.created_at < cut), min(o.created_at) INTO total, older, oldest FROM orders o;
      WHEN 'ai_profiles' THEN
        SELECT count(*), count(*) FILTER (WHERE ap.updated_at < cut), min(ap.updated_at) INTO total, older, oldest FROM ai_profiles ap;
      WHEN 'inactive_accounts' THEN
        SELECT count(*), count(*) FILTER (WHERE coalesce(x.last_login_at, x.created_at) < cut), min(coalesce(x.last_login_at, x.created_at))
          INTO total, older, oldest FROM users x WHERE x.role = 'ugyfel';
    END CASE;
    IF cut IS NULL THEN
      older := NULL;
    END IF;
    RETURN NEXT;
  END LOOP;
END
$$;
--> statement-breakpoint
-- Próbafuttatás: megszámolja, mit érintene a szabály, és naplózza. Semmit nem töröl és nem módosít.
CREATE OR REPLACE FUNCTION app_retention_dry_run() RETURNS jsonb
LANGUAGE plpgsql SECURITY DEFINER SET search_path = public AS $$
DECLARE
  v jsonb;
BEGIN
  IF app_role() <> 'admin' THEN
    RAISE EXCEPTION 'Próbafuttatást csak admin indíthat.' USING ERRCODE = 'insufficient_privilege';
  END IF;
  SELECT jsonb_agg(jsonb_build_object('kind', r.kind, 'months', r.months, 'action', p.action, 'status', p.status,
                                      'total', r.total, 'older', r.older) ORDER BY r.kind)
    INTO v FROM app_retention_report() r JOIN retention_policies p ON p.kind = r.kind;
  INSERT INTO audit_log (user_id, role, action, entity, entity_id, details)
  VALUES (app_user_id(), 'admin', 'megorzes_probafuttatas', 'retention_policies', NULL, jsonb_build_object('rows', v, 'deleted', 0));
  RETURN v;
END
$$;
--> statement-breakpoint
REVOKE ALL ON FUNCTION app_retention_set_rule(text, integer, text, text), app_retention_approve(text), app_retention_dry_run() FROM PUBLIC;
--> statement-breakpoint
GRANT EXECUTE ON FUNCTION app_retention_set_rule(text, integer, text, text), app_retention_approve(text), app_retention_dry_run() TO agora_staff;
