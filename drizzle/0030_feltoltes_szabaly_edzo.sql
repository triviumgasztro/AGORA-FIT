-- 2026-12-25 G8 (regresszió): a 0024-es konvenció szerint minden sorszintű szabály, amely az agora_app-ra
-- vonatkozik, az agora_trainer-re is vonatkozik; a tiltást a jogosultság adja. A 0028-as két szabály ezt kihagyta
-- (a trainer-db-role őrteszt jelezte). Az edző ettől sem lát semmit: a két táblára nincs joga, és a szabály
-- feltétele is csak a vendég saját sorait engedi (app_role() = 'ugyfel'). Adatot nem érint.
ALTER POLICY diet_uploads_own ON diet_uploads TO agora_app, agora_trainer;
--> statement-breakpoint
ALTER POLICY diet_upload_files_own ON diet_upload_files TO agora_app, agora_trainer;
