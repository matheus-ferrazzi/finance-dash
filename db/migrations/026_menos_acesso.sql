-- Revisão 29/12/2026: o usuário de leitura do painel e do Zeca não precisa do registro cru da Pluggy. Ele enxergava porque
-- toda tabela nova já nascia com SELECT para ele: a partir daqui, tabela nova que o painel for ler pede GRANT na migração.
BEGIN;
DO $$ BEGIN
  IF EXISTS (SELECT 1 FROM pg_roles WHERE rolname = 'bot_readonly') THEN
    REVOKE ALL ON pluggy_transacoes, financas_lancamentos_removidos FROM bot_readonly;
    ALTER DEFAULT PRIVILEGES IN SCHEMA public REVOKE SELECT ON TABLES FROM bot_readonly;
    ALTER DEFAULT PRIVILEGES REVOKE SELECT ON TABLES FROM bot_readonly;
  END IF;
END $$;
COMMIT;
