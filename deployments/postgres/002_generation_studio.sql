BEGIN;

CREATE TABLE IF NOT EXISTS service_clinical_archetype_drafts (
  tenant_id text NOT NULL,
  workspace_id text NOT NULL,
  draft_id text NOT NULL,
  archetype_id text NOT NULL,
  revision integer NOT NULL CHECK (revision > 0),
  candidate_content_hash char(64) NOT NULL,
  record jsonb NOT NULL,
  created_at timestamptz NOT NULL,
  PRIMARY KEY (tenant_id, workspace_id, draft_id),
  UNIQUE (tenant_id, workspace_id, archetype_id, revision),
  UNIQUE (tenant_id, workspace_id, archetype_id, candidate_content_hash)
);

ALTER TABLE service_clinical_archetype_drafts ENABLE ROW LEVEL SECURITY;
ALTER TABLE service_clinical_archetype_drafts FORCE ROW LEVEL SECURITY;

DO $policy$
BEGIN
  IF NOT EXISTS (
    SELECT 1
    FROM pg_policies
    WHERE schemaname = current_schema()
      AND tablename = 'service_clinical_archetype_drafts'
      AND policyname = 'tenant_workspace_isolation'
  ) THEN
    CREATE POLICY tenant_workspace_isolation ON service_clinical_archetype_drafts
      USING (
        tenant_id = current_setting('app.tenant_id', true)
        AND workspace_id = current_setting('app.workspace_id', true)
      )
      WITH CHECK (
        tenant_id = current_setting('app.tenant_id', true)
        AND workspace_id = current_setting('app.workspace_id', true)
      );
  END IF;
END
$policy$;

COMMIT;
