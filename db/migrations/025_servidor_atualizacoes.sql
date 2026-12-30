-- Revisão 29/12/2026: atualizações da VPS (pacotes de segurança, reinício pendente, imagens com versão nova), medidas uma
-- vez por dia por /root/checar_atualizacoes.sh e lidas pelo aviso técnico. Uma linha só.
BEGIN;
CREATE TABLE IF NOT EXISTS financas_servidor (
  id              int PRIMARY KEY DEFAULT 1 CHECK (id = 1),
  verificado_em   timestamptz NOT NULL,
  listas_em       timestamptz,
  seguranca       int NOT NULL DEFAULT 0,
  seguranca_desde timestamptz,
  reinicio_desde  timestamptz,
  imagens         jsonb NOT NULL DEFAULT '[]'
);
DO $$ BEGIN
  IF EXISTS (SELECT 1 FROM pg_roles WHERE rolname = 'pluggy_worker') THEN GRANT SELECT ON financas_servidor TO pluggy_worker; END IF;
END $$;
COMMIT;
