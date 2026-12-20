-- Les tables d'ACADIA ne sont lues que par le serveur du site (connexion Prisma).
-- Sur Supabase, les roles "anon" et "authenticated" (cle publique du navigateur, utilisee par Team OS)
-- recoivent par defaut des droits sur le schema public : on les retire, pour les tables actuelles et futures.
-- Sans effet sur le site, ni sur une base PostgreSQL ordinaire ou ces roles n'existent pas.
DO $$
DECLARE
  r TEXT;
BEGIN
  FOREACH r IN ARRAY ARRAY['anon', 'authenticated'] LOOP
    IF EXISTS (SELECT 1 FROM pg_roles WHERE rolname = r) THEN
      EXECUTE format('REVOKE ALL ON ALL TABLES IN SCHEMA public FROM %I', r);
      EXECUTE format('REVOKE ALL ON ALL SEQUENCES IN SCHEMA public FROM %I', r);
      EXECUTE format('ALTER DEFAULT PRIVILEGES IN SCHEMA public REVOKE ALL ON TABLES FROM %I', r);
      EXECUTE format('ALTER DEFAULT PRIVILEGES IN SCHEMA public REVOKE ALL ON SEQUENCES FROM %I', r);
    END IF;
  END LOOP;
END $$;
