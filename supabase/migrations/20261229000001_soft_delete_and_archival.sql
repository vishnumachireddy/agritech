-- Non-destructive additive migration: Soft delete, archival, retention policies & audit logs.
-- Does NOT drop tables, remove rows, or permanently delete any existing production data.

-- 1. Retention policies configuration table
CREATE TABLE IF NOT EXISTS public.retention_policies (
  table_name TEXT PRIMARY KEY,
  category TEXT NOT NULL,
  inactivity_archive_days INTEGER NOT NULL DEFAULT 365,
  permanent_purge_days INTEGER NULL,
  protected BOOLEAN NOT NULL DEFAULT TRUE,
  auto_purge_enabled BOOLEAN NOT NULL DEFAULT FALSE,
  archive_statuses TEXT[] NOT NULL DEFAULT ARRAY[]::TEXT[],
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_by TEXT NULL
);

-- Seed safe default retention policies (financial, booking, order, profile, crop & traceability are protected)
INSERT INTO public.retention_policies (table_name, category, inactivity_archive_days, permanent_purge_days, protected, auto_purge_enabled, archive_statuses)
VALUES
  ('profiles', 'identity_history', 1095, NULL, TRUE, FALSE, ARRAY[]::TEXT[]),
  ('farmer_details', 'agricultural_history', 1095, NULL, TRUE, FALSE, ARRAY[]::TEXT[]),
  ('crops', 'agricultural_history', 365, NULL, TRUE, FALSE, ARRAY['sold','harvested','closed','archived']),
  ('orders', 'financial_order_history', 730, NULL, TRUE, FALSE, ARRAY['delivered','cancelled','rejected']),
  ('bulk_orders', 'financial_order_history', 730, NULL, TRUE, FALSE, ARRAY['fulfilled','cancelled','rejected']),
  ('bulk_requests', 'financial_order_history', 730, NULL, TRUE, FALSE, ARRAY['fulfilled','cancelled','rejected']),
  ('farmer_commitments', 'financial_order_history', 730, NULL, TRUE, FALSE, ARRAY['completed','cancelled','rejected']),
  ('drone_bookings', 'booking_history', 730, NULL, TRUE, FALSE, ARRAY['COMPLETED','CANCELLED','REJECTED']),
  ('crop_traceability', 'compliance_history', 1825, NULL, TRUE, FALSE, ARRAY[]::TEXT[]),
  ('delivery_tracking', 'telemetry_log', 180, 730, FALSE, FALSE, ARRAY[]::TEXT[]),
  ('notifications', 'operational_log', 90, 365, FALSE, FALSE, ARRAY[]::TEXT[]),
  ('market_prices', 'market_analytics', 730, NULL, TRUE, FALSE, ARRAY[]::TEXT[]),
  ('government_schemes', 'catalog', 1095, NULL, TRUE, FALSE, ARRAY[]::TEXT[])
ON CONFLICT (table_name) DO NOTHING;

-- 2. Immutable audit log for soft delete, restore, archive, backup & purge actions
CREATE TABLE IF NOT EXISTS public.deletion_audit_logs (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  action TEXT NOT NULL CHECK (action IN ('soft_delete', 'restore', 'archive', 'backup', 'purge', 'policy_update')),
  table_name TEXT NOT NULL,
  record_id TEXT NOT NULL,
  actor_id TEXT NOT NULL DEFAULT 'system',
  actor_role TEXT NOT NULL DEFAULT 'system',
  reason TEXT NULL,
  backup_id TEXT NULL,
  metadata JSONB NOT NULL DEFAULT '{}'::JSONB,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);
CREATE INDEX IF NOT EXISTS idx_deletion_audit_table_created ON public.deletion_audit_logs (table_name, created_at DESC);

-- 3. Archive storage & verified pre-purge backup snapshots
CREATE TABLE IF NOT EXISTS public.archived_records (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  source_table TEXT NOT NULL,
  source_record_id TEXT NOT NULL,
  payload JSONB NOT NULL,
  archive_reason TEXT NULL,
  archived_by TEXT NOT NULL DEFAULT 'system',
  archived_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  restored_at TIMESTAMPTZ NULL
);
CREATE INDEX IF NOT EXISTS idx_archived_records_source ON public.archived_records (source_table, source_record_id);

CREATE TABLE IF NOT EXISTS public.archive_backups (
  backup_id TEXT PRIMARY KEY,
  source_table TEXT NOT NULL,
  record_count INTEGER NOT NULL DEFAULT 0,
  checksum_sha256 TEXT NOT NULL,
  reason TEXT NULL,
  created_by TEXT NOT NULL DEFAULT 'system',
  payload JSONB NOT NULL,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

-- 4. Add non-destructive soft-delete / archival columns to existing core tables (only if each table exists)
DO $$
DECLARE
  tbl TEXT;
  target_tables TEXT[] := ARRAY[
    'profiles', 'farmer_details', 'crops', 'orders', 'bulk_orders',
    'bulk_requests', 'farmer_commitments', 'drone_bookings',
    'crop_traceability', 'delivery_tracking', 'notifications',
    'market_prices', 'government_schemes'
  ];
BEGIN
  FOREACH tbl IN ARRAY target_tables LOOP
    IF EXISTS (
      SELECT 1 FROM information_schema.tables
      WHERE table_schema = 'public' AND table_name = tbl
    ) THEN
      EXECUTE format('ALTER TABLE public.%I ADD COLUMN IF NOT EXISTS is_deleted BOOLEAN NOT NULL DEFAULT FALSE', tbl);
      EXECUTE format('ALTER TABLE public.%I ADD COLUMN IF NOT EXISTS deleted_at TIMESTAMPTZ NULL', tbl);
      EXECUTE format('ALTER TABLE public.%I ADD COLUMN IF NOT EXISTS deleted_by TEXT NULL', tbl);
      EXECUTE format('ALTER TABLE public.%I ADD COLUMN IF NOT EXISTS deleted_reason TEXT NULL', tbl);
      EXECUTE format('ALTER TABLE public.%I ADD COLUMN IF NOT EXISTS is_archived BOOLEAN NOT NULL DEFAULT FALSE', tbl);
      EXECUTE format('ALTER TABLE public.%I ADD COLUMN IF NOT EXISTS archived_at TIMESTAMPTZ NULL', tbl);
      EXECUTE format('ALTER TABLE public.%I ADD COLUMN IF NOT EXISTS updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()', tbl);
      EXECUTE format(
        'CREATE INDEX IF NOT EXISTS idx_%s_active ON public.%I (is_deleted, is_archived) WHERE is_deleted = FALSE AND is_archived = FALSE',
        tbl, tbl
      );
    END IF;
  END LOOP;
END $$;

-- Note:
-- Soft deletion preserves historical records and relationships without physically removing rows.
-- To reclaim PostgreSQL storage after approved archival & verified backup (outside this migration),
-- move eligible archived rows to cold object storage and run VACUUM (ANALYZE) / pg_repack manually.
