import { sql } from 'drizzle-orm';
import { db, isDatabaseConfigured } from './index.ts';

let schemaEnsured = false;

async function execDdlSafe(statement: ReturnType<typeof sql>): Promise<void> {
  try {
    await db.execute(statement);
  } catch (err: unknown) {
    const code =
      typeof err === 'object' && err !== null && 'code' in err
        ? String((err as { code?: unknown }).code)
        : '';
    const causeCode =
      typeof err === 'object' &&
      err !== null &&
      'cause' in err &&
      typeof (err as { cause?: unknown }).cause === 'object' &&
      (err as { cause?: unknown }).cause !== null &&
      'code' in ((err as { cause?: { code?: unknown } }).cause || {})
        ? String((err as { cause?: { code?: unknown } }).cause?.code)
        : '';
    if (code === '42501' || causeCode === '42501') {
      return;
    }
    throw err;
  }
}

/**
 * Ensures any newly introduced columns/tables exist safely in Cloud SQL PostgreSQL
 * on server boot without failing when running under a non-owner application DB role.
 */
export async function ensureDatabaseSchema(): Promise<void> {
  if (schemaEnsured) return;
  if (!isDatabaseConfigured) {
    schemaEnsured = true;
    return;
  }

  const existingCols = await db.execute(sql`
    SELECT table_name, column_name
    FROM information_schema.columns
    WHERE table_schema = 'public'
      AND (
        (table_name = 'users' AND column_name IN ('password_hash', 'auth_provider'))
        OR (table_name = 'user_settings' AND column_name = 'fraud_threshold_percent')
        OR (table_name = 'expenses' AND column_name IN ('source_product_id', 'source_stock_log_id'))
        OR (table_name = 'customers' AND column_name IN ('return_reason', 'source', 'approval_status', 'external_order_id'))
        OR (table_name = 'business_partners' AND column_name = 'paid_amount')
        OR (table_name = 'customer_receipts' AND column_name = 'is_courier_sticker')
        OR (table_name = 'website_integrations' AND column_name = 'id')
      );
  `);

  const rows = Array.isArray(existingCols?.rows) ? existingCols.rows : [];
  const has = (t: string, c: string) =>
    rows.some((r) => String(r.table_name) === t && String(r.column_name) === c);

  if (!has('users', 'password_hash') || !has('users', 'auth_provider')) {
    await execDdlSafe(sql`
      ALTER TABLE users
      ADD COLUMN IF NOT EXISTS password_hash text NOT NULL DEFAULT '',
      ADD COLUMN IF NOT EXISTS auth_provider text NOT NULL DEFAULT 'google';
    `);
  }

  if (!has('user_settings', 'fraud_threshold_percent')) {
    await execDdlSafe(sql`
      ALTER TABLE user_settings
      ADD COLUMN IF NOT EXISTS fraud_threshold_percent double precision NOT NULL DEFAULT 50;
    `);
  }

  if (!has('expenses', 'source_product_id') || !has('expenses', 'source_stock_log_id')) {
    await execDdlSafe(sql`
      ALTER TABLE expenses
      ADD COLUMN IF NOT EXISTS source_product_id text NOT NULL DEFAULT '',
      ADD COLUMN IF NOT EXISTS source_stock_log_id text NOT NULL DEFAULT '';
    `);
  }

  if (
    !has('customers', 'return_reason') ||
    !has('customers', 'source') ||
    !has('customers', 'approval_status') ||
    !has('customers', 'external_order_id')
  ) {
    await execDdlSafe(sql`
      ALTER TABLE customers
      ADD COLUMN IF NOT EXISTS return_reason text NOT NULL DEFAULT '',
      ADD COLUMN IF NOT EXISTS source text NOT NULL DEFAULT 'manual',
      ADD COLUMN IF NOT EXISTS approval_status text NOT NULL DEFAULT 'approved',
      ADD COLUMN IF NOT EXISTS external_order_id text NOT NULL DEFAULT '';
    `);
  }

  if (!has('business_partners', 'paid_amount')) {
    await execDdlSafe(sql`
      ALTER TABLE business_partners
      ADD COLUMN IF NOT EXISTS paid_amount double precision NOT NULL DEFAULT 0;
    `);
  }

  // One-time safe backfill for legacy partner rows where paid_amount defaults to 0
  await db.execute(sql`
    UPDATE business_partners
    SET paid_amount = GREATEST(0, invested_amount - due_amount)
    WHERE paid_amount = 0 AND invested_amount > due_amount;
  `);

  if (!has('customer_receipts', 'is_courier_sticker')) {
    await execDdlSafe(sql`
      ALTER TABLE customer_receipts
      ADD COLUMN IF NOT EXISTS is_courier_sticker boolean NOT NULL DEFAULT false,
      ADD COLUMN IF NOT EXISTS pathao_consignment_id text NOT NULL DEFAULT '',
      ADD COLUMN IF NOT EXISTS pathao_order_id text NOT NULL DEFAULT '',
      ADD COLUMN IF NOT EXISTS recipient_zone text NOT NULL DEFAULT '',
      ADD COLUMN IF NOT EXISTS recipient_area text NOT NULL DEFAULT '',
      ADD COLUMN IF NOT EXISTS item_quantity integer NOT NULL DEFAULT 1,
      ADD COLUMN IF NOT EXISTS item_weight double precision NOT NULL DEFAULT 0.5;
    `);
  }

  if (!has('website_integrations', 'id')) {
    await execDdlSafe(sql`
      CREATE TABLE IF NOT EXISTS website_integrations (
        id text PRIMARY KEY,
        user_id text NOT NULL REFERENCES users(uid) ON DELETE CASCADE,
        business_id text NOT NULL DEFAULT '',
        name text NOT NULL,
        platform text NOT NULL DEFAULT 'woocommerce',
        website_url text NOT NULL DEFAULT '',
        webhook_token_hash text NOT NULL,
        webhook_token_preview text NOT NULL DEFAULT '',
        auto_approve boolean NOT NULL DEFAULT false,
        is_active boolean NOT NULL DEFAULT true,
        order_count integer NOT NULL DEFAULT 0,
        last_order_at text NOT NULL DEFAULT '',
        created_at timestamp NOT NULL DEFAULT now(),
        updated_at timestamp NOT NULL DEFAULT now()
      );
    `);
  }

  schemaEnsured = true;
}
