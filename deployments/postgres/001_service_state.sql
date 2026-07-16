BEGIN;

CREATE TABLE IF NOT EXISTS service_workspace_policies (
  tenant_id text NOT NULL,
  workspace_id text NOT NULL,
  record jsonb NOT NULL,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now(),
  PRIMARY KEY (tenant_id, workspace_id)
);

CREATE TABLE IF NOT EXISTS service_campaigns (
  tenant_id text NOT NULL,
  workspace_id text NOT NULL,
  campaign_id text NOT NULL,
  request_idempotency_key text NOT NULL,
  request_content_hash char(64) NOT NULL,
  record jsonb NOT NULL,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now(),
  PRIMARY KEY (tenant_id, workspace_id, campaign_id),
  UNIQUE (tenant_id, workspace_id, request_idempotency_key)
);

CREATE TABLE IF NOT EXISTS service_work_items (
  tenant_id text NOT NULL,
  workspace_id text NOT NULL,
  work_item_id text NOT NULL,
  campaign_id text NOT NULL,
  idempotency_key char(64) NOT NULL,
  status text NOT NULL CHECK (status IN ('cancelled','completed','failed','queued','running')),
  priority integer NOT NULL,
  available_at timestamptz NOT NULL,
  lease_worker_id text,
  lease_expires_at timestamptz,
  record jsonb NOT NULL,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now(),
  PRIMARY KEY (tenant_id, workspace_id, work_item_id),
  UNIQUE (tenant_id, workspace_id, idempotency_key),
  FOREIGN KEY (tenant_id, workspace_id, campaign_id)
    REFERENCES service_campaigns (tenant_id, workspace_id, campaign_id)
);

CREATE INDEX IF NOT EXISTS ix_service_work_claim
  ON service_work_items (tenant_id, workspace_id, status, available_at, priority DESC);
CREATE INDEX IF NOT EXISTS ix_service_work_active_scenario
  ON service_work_items (tenant_id, workspace_id, status, ((record->>'scenarioContentHash')));

CREATE TABLE IF NOT EXISTS service_generation_runs (
  tenant_id text NOT NULL,
  workspace_id text NOT NULL,
  generation_run_record_id text NOT NULL,
  campaign_id text NOT NULL,
  work_item_id text NOT NULL,
  status text NOT NULL CHECK (status IN ('completed','failed','queued','running')),
  record jsonb NOT NULL,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now(),
  PRIMARY KEY (tenant_id, workspace_id, generation_run_record_id),
  FOREIGN KEY (tenant_id, workspace_id, work_item_id)
    REFERENCES service_work_items (tenant_id, workspace_id, work_item_id)
);

CREATE TABLE IF NOT EXISTS service_published_bundles (
  tenant_id text NOT NULL,
  workspace_id text NOT NULL,
  run_id text NOT NULL,
  generation_run_record_id text NOT NULL,
  object_key text NOT NULL,
  manifest_content_hash char(64) NOT NULL,
  total_bytes bigint NOT NULL CHECK (total_bytes > 0),
  record jsonb NOT NULL,
  published_at timestamptz NOT NULL,
  PRIMARY KEY (tenant_id, workspace_id, run_id),
  FOREIGN KEY (tenant_id, workspace_id, generation_run_record_id)
    REFERENCES service_generation_runs (tenant_id, workspace_id, generation_run_record_id)
);

CREATE TABLE IF NOT EXISTS service_human_reviews (
  tenant_id text NOT NULL,
  workspace_id text NOT NULL,
  review_id text NOT NULL,
  target_content_hash char(64) NOT NULL,
  status text NOT NULL CHECK (status IN ('approved','pending','rejected')),
  record jsonb NOT NULL,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now(),
  PRIMARY KEY (tenant_id, workspace_id, review_id)
);

CREATE TABLE IF NOT EXISTS service_retention_evaluations (
  tenant_id text NOT NULL,
  workspace_id text NOT NULL,
  evaluation_id text NOT NULL,
  record jsonb NOT NULL,
  evaluated_at timestamptz NOT NULL,
  PRIMARY KEY (tenant_id, workspace_id, evaluation_id)
);

CREATE TABLE IF NOT EXISTS service_outbox (
  sequence_id bigint GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
  event_id uuid NOT NULL UNIQUE,
  tenant_id text NOT NULL,
  workspace_id text NOT NULL,
  event_type text NOT NULL,
  aggregate_id text NOT NULL,
  payload jsonb NOT NULL,
  occurred_at timestamptz NOT NULL DEFAULT now(),
  dispatched_at timestamptz
);

CREATE TABLE IF NOT EXISTS service_inbox (
  consumer_id text NOT NULL,
  event_id uuid NOT NULL,
  tenant_id text NOT NULL,
  workspace_id text NOT NULL,
  processed_at timestamptz NOT NULL DEFAULT now(),
  PRIMARY KEY (consumer_id, event_id)
);

DO $policy$
DECLARE
  table_name text;
BEGIN
  FOREACH table_name IN ARRAY ARRAY[
    'service_workspace_policies',
    'service_campaigns',
    'service_work_items',
    'service_generation_runs',
    'service_published_bundles',
    'service_human_reviews',
    'service_retention_evaluations',
    'service_outbox',
    'service_inbox'
  ]
  LOOP
    EXECUTE format('ALTER TABLE %I ENABLE ROW LEVEL SECURITY', table_name);
    EXECUTE format('ALTER TABLE %I FORCE ROW LEVEL SECURITY', table_name);
    IF NOT EXISTS (
      SELECT 1 FROM pg_policies WHERE schemaname = current_schema()
        AND tablename = table_name AND policyname = 'tenant_workspace_isolation'
    ) THEN
      EXECUTE format(
        'CREATE POLICY tenant_workspace_isolation ON %I USING (
          tenant_id = current_setting(''app.tenant_id'', true)
          AND workspace_id = current_setting(''app.workspace_id'', true)
        ) WITH CHECK (
          tenant_id = current_setting(''app.tenant_id'', true)
          AND workspace_id = current_setting(''app.workspace_id'', true)
        )',
        table_name
      );
    END IF;
  END LOOP;
END
$policy$;

COMMIT;
