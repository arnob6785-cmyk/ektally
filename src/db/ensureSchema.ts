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

  await execDdlSafe(sql`
    CREATE TABLE IF NOT EXISTS users (
      id serial PRIMARY KEY,
      uid text NOT NULL UNIQUE,
      email text NOT NULL,
      display_name text NOT NULL DEFAULT '',
      photo_url text NOT NULL DEFAULT '',
      password_hash text NOT NULL DEFAULT '',
      auth_provider text NOT NULL DEFAULT 'google',
      is_admin boolean NOT NULL DEFAULT false,
      login_count integer NOT NULL DEFAULT 1,
      first_login_at timestamp NOT NULL DEFAULT now(),
      last_login_at timestamp NOT NULL DEFAULT now(),
      created_at timestamp NOT NULL DEFAULT now(),
      updated_at timestamp NOT NULL DEFAULT now()
    );
  `);

  await execDdlSafe(sql`
    CREATE TABLE IF NOT EXISTS user_settings (
      id text PRIMARY KEY,
      user_id text NOT NULL UNIQUE REFERENCES users(uid) ON DELETE CASCADE,
      business_name text NOT NULL DEFAULT 'EkTally',
      owner_name text NOT NULL DEFAULT 'Owner',
      currency_code text NOT NULL DEFAULT 'BDT',
      currency_symbol text NOT NULL DEFAULT '৳',
      low_stock_threshold integer NOT NULL DEFAULT 5,
      usd_to_bdt_rate double precision NOT NULL DEFAULT 120,
      personal_monthly_budget double precision NOT NULL DEFAULT 35000,
      address text NOT NULL DEFAULT 'Dhaka, Bangladesh',
      phone text NOT NULL DEFAULT '',
      fraud_threshold_percent double precision NOT NULL DEFAULT 50,
      businesses_cleared boolean NOT NULL DEFAULT false,
      categories_seeded boolean NOT NULL DEFAULT false,
      created_at timestamp NOT NULL DEFAULT now(),
      updated_at timestamp NOT NULL DEFAULT now()
    );
  `);

  await execDdlSafe(sql`
    CREATE TABLE IF NOT EXISTS receipt_templates (
      id text PRIMARY KEY,
      user_id text NOT NULL UNIQUE REFERENCES users(uid) ON DELETE CASCADE,
      business_name text NOT NULL DEFAULT 'My BD Business',
      business_tagline text NOT NULL DEFAULT '',
      business_phone text NOT NULL DEFAULT '',
      business_address text NOT NULL DEFAULT '',
      memo_title text NOT NULL DEFAULT 'Invoice',
      logo_type text NOT NULL DEFAULT 'monogram',
      logo_text text NOT NULL DEFAULT 'BD',
      logo_data_url text NOT NULL DEFAULT '',
      logo_size text NOT NULL DEFAULT 'md',
      logo_position text NOT NULL DEFAULT 'left',
      text_style text NOT NULL DEFAULT 'modern_sans',
      font_size_scale text NOT NULL DEFAULT 'md',
      accent_color text NOT NULL DEFAULT '#16a34a',
      header_bg_color text NOT NULL DEFAULT '#ffffff',
      paper_style text NOT NULL DEFAULT 'a4_clean',
      footer_note text NOT NULL DEFAULT '',
      created_at timestamp NOT NULL DEFAULT now(),
      updated_at timestamp NOT NULL DEFAULT now()
    );
  `);

  await execDdlSafe(sql`
    CREATE TABLE IF NOT EXISTS businesses (
      id text PRIMARY KEY,
      user_id text NOT NULL REFERENCES users(uid) ON DELETE CASCADE,
      name text NOT NULL,
      is_default boolean NOT NULL DEFAULT false,
      created_at timestamp NOT NULL DEFAULT now(),
      updated_at timestamp NOT NULL DEFAULT now()
    );
  `);

  await execDdlSafe(sql`
    CREATE TABLE IF NOT EXISTS expense_categories (
      id text PRIMARY KEY,
      user_id text NOT NULL REFERENCES users(uid) ON DELETE CASCADE,
      mode text NOT NULL,
      key text NOT NULL,
      label text NOT NULL,
      photo_url text NOT NULL DEFAULT '',
      quantity double precision NOT NULL DEFAULT 0,
      unit_price double precision NOT NULL DEFAULT 0,
      created_at timestamp NOT NULL DEFAULT now(),
      updated_at timestamp NOT NULL DEFAULT now()
    );
  `);

  await execDdlSafe(sql`
    CREATE TABLE IF NOT EXISTS expenses (
      id text PRIMARY KEY,
      user_id text NOT NULL REFERENCES users(uid) ON DELETE CASCADE,
      user_email text NOT NULL DEFAULT '',
      business_id text NOT NULL DEFAULT '',
      mode text NOT NULL DEFAULT 'business',
      title text NOT NULL,
      description text NOT NULL DEFAULT '',
      category text NOT NULL,
      amount double precision NOT NULL DEFAULT 0,
      paid_amount double precision NOT NULL DEFAULT 0,
      due_amount double precision NOT NULL DEFAULT 0,
      payment_status text NOT NULL DEFAULT 'paid',
      quantity double precision NOT NULL DEFAULT 0,
      unit_price double precision NOT NULL DEFAULT 0,
      currency text NOT NULL DEFAULT 'BDT',
      date text NOT NULL,
      payment_method text NOT NULL DEFAULT 'Cash',
      ad_account_id text NOT NULL DEFAULT '',
      campaign_name text NOT NULL DEFAULT '',
      partner_or_agency text NOT NULL DEFAULT '',
      model_name text NOT NULL DEFAULT '',
      photographer_name text NOT NULL DEFAULT '',
      studio_name text NOT NULL DEFAULT '',
      vendor_or_courier text NOT NULL DEFAULT '',
      source_product_id text NOT NULL DEFAULT '',
      source_stock_log_id text NOT NULL DEFAULT '',
      receipt_thumb text NOT NULL DEFAULT '',
      receipt_count integer NOT NULL DEFAULT 0,
      created_at timestamp NOT NULL DEFAULT now(),
      updated_at timestamp NOT NULL DEFAULT now()
    );
  `);

  await execDdlSafe(sql`
    CREATE TABLE IF NOT EXISTS expense_receipts (
      id text PRIMARY KEY,
      expense_id text NOT NULL REFERENCES expenses(id) ON DELETE CASCADE,
      user_id text NOT NULL REFERENCES users(uid) ON DELETE CASCADE,
      file_name text NOT NULL DEFAULT 'receipt.jpg',
      mime_type text NOT NULL DEFAULT 'image/jpeg',
      width integer NOT NULL DEFAULT 100,
      height integer NOT NULL DEFAULT 100,
      size_bytes integer NOT NULL DEFAULT 1,
      data_url text NOT NULL DEFAULT '',
      created_at timestamp NOT NULL DEFAULT now(),
      updated_at timestamp NOT NULL DEFAULT now()
    );
  `);

  await execDdlSafe(sql`
    CREATE TABLE IF NOT EXISTS products (
      id text PRIMARY KEY,
      user_id text NOT NULL REFERENCES users(uid) ON DELETE CASCADE,
      user_email text NOT NULL DEFAULT '',
      business_id text NOT NULL DEFAULT '',
      name text NOT NULL,
      sku text NOT NULL,
      category text NOT NULL,
      purchase_cost double precision NOT NULL DEFAULT 0,
      selling_price double precision NOT NULL DEFAULT 0,
      currency text NOT NULL DEFAULT 'BDT',
      stock_qty integer NOT NULL DEFAULT 0,
      low_stock_threshold integer NOT NULL DEFAULT 5,
      notes text NOT NULL DEFAULT '',
      variants jsonb NOT NULL DEFAULT '[]'::jsonb,
      attributes jsonb NOT NULL DEFAULT '{}'::jsonb,
      thumbnail_url text NOT NULL DEFAULT '',
      photo_count integer NOT NULL DEFAULT 0,
      created_at timestamp NOT NULL DEFAULT now(),
      updated_at timestamp NOT NULL DEFAULT now()
    );
  `);

  await execDdlSafe(sql`
    CREATE TABLE IF NOT EXISTS product_photos (
      id text PRIMARY KEY,
      product_id text NOT NULL REFERENCES products(id) ON DELETE CASCADE,
      user_id text NOT NULL REFERENCES users(uid) ON DELETE CASCADE,
      file_name text NOT NULL DEFAULT 'product.jpg',
      mime_type text NOT NULL DEFAULT 'image/jpeg',
      caption text NOT NULL DEFAULT '',
      width integer NOT NULL DEFAULT 100,
      height integer NOT NULL DEFAULT 100,
      size_bytes integer NOT NULL DEFAULT 1,
      data_url text NOT NULL DEFAULT '',
      created_at timestamp NOT NULL DEFAULT now(),
      updated_at timestamp NOT NULL DEFAULT now()
    );
  `);

  await execDdlSafe(sql`
    CREATE TABLE IF NOT EXISTS product_stock_logs (
      id text PRIMARY KEY,
      user_id text NOT NULL REFERENCES users(uid) ON DELETE CASCADE,
      business_id text NOT NULL DEFAULT '',
      product_id text NOT NULL REFERENCES products(id) ON DELETE CASCADE,
      product_name text NOT NULL,
      sku text NOT NULL DEFAULT '',
      variant_color text NOT NULL DEFAULT '',
      variant_size text NOT NULL DEFAULT '',
      change_type text NOT NULL DEFAULT 'restock',
      quantity_delta integer NOT NULL DEFAULT 0,
      previous_qty integer NOT NULL DEFAULT 0,
      new_qty integer NOT NULL DEFAULT 0,
      unit_cost double precision NOT NULL DEFAULT 0,
      date text NOT NULL DEFAULT '',
      reference_id text NOT NULL DEFAULT '',
      notes text NOT NULL DEFAULT '',
      created_at timestamp NOT NULL DEFAULT now()
    );
  `);

  await execDdlSafe(sql`
    CREATE TABLE IF NOT EXISTS customers (
      id text PRIMARY KEY,
      user_id text NOT NULL REFERENCES users(uid) ON DELETE CASCADE,
      business_id text NOT NULL DEFAULT '',
      serial_number integer NOT NULL DEFAULT 1,
      order_date text NOT NULL DEFAULT '',
      booked_date text NOT NULL DEFAULT '',
      name text NOT NULL,
      phone text NOT NULL,
      number_option text NOT NULL DEFAULT 'Call / Phone',
      email text NOT NULL DEFAULT '',
      address text NOT NULL DEFAULT '',
      district text NOT NULL DEFAULT 'Dhaka',
      zone text NOT NULL DEFAULT '',
      area text NOT NULL DEFAULT '',
      item_type text NOT NULL DEFAULT 'parcel',
      store_name text NOT NULL DEFAULT '',
      merchant_order_id text NOT NULL DEFAULT '',
      item_weight double precision NOT NULL DEFAULT 0.5,
      product_name text NOT NULL DEFAULT '',
      product_size text NOT NULL DEFAULT '',
      quantity double precision NOT NULL DEFAULT 1,
      unit_price double precision NOT NULL DEFAULT 0,
      items jsonb NOT NULL DEFAULT '[]'::jsonb,
      delivery_charge double precision NOT NULL DEFAULT 0,
      actual_delivery_charge double precision,
      amount_to_collect double precision NOT NULL DEFAULT 0,
      paid_amount double precision NOT NULL DEFAULT 0,
      due_amount double precision NOT NULL DEFAULT 0,
      stock_deducted_items jsonb NOT NULL DEFAULT '[]'::jsonb,
      order_details text NOT NULL DEFAULT '',
      order_status text NOT NULL DEFAULT 'pending',
      return_reason text NOT NULL DEFAULT '',
      source text NOT NULL DEFAULT 'manual',
      approval_status text NOT NULL DEFAULT 'approved',
      external_order_id text NOT NULL DEFAULT '',
      notes text NOT NULL DEFAULT '',
      total_orders integer NOT NULL DEFAULT 0,
      total_spent double precision NOT NULL DEFAULT 0,
      last_order_date text NOT NULL DEFAULT '',
      created_at timestamp NOT NULL DEFAULT now(),
      updated_at timestamp NOT NULL DEFAULT now()
    );
  `);

  await execDdlSafe(sql`
    CREATE TABLE IF NOT EXISTS business_partners (
      id text PRIMARY KEY,
      user_id text NOT NULL REFERENCES users(uid) ON DELETE CASCADE,
      business_id text NOT NULL DEFAULT '',
      name text NOT NULL,
      phone text NOT NULL DEFAULT '',
      share_percent double precision NOT NULL DEFAULT 0,
      invested_amount double precision NOT NULL DEFAULT 0,
      paid_amount double precision NOT NULL DEFAULT 0,
      due_amount double precision NOT NULL DEFAULT 0,
      currency text NOT NULL DEFAULT 'BDT',
      notes text NOT NULL DEFAULT '',
      created_at timestamp NOT NULL DEFAULT now(),
      updated_at timestamp NOT NULL DEFAULT now()
    );
  `);

  await execDdlSafe(sql`
    CREATE TABLE IF NOT EXISTS personal_loans (
      id text PRIMARY KEY,
      user_id text NOT NULL REFERENCES users(uid) ON DELETE CASCADE,
      direction text NOT NULL DEFAULT 'given',
      person_name text NOT NULL,
      phone text NOT NULL DEFAULT '',
      amount double precision NOT NULL DEFAULT 0,
      paid_amount double precision NOT NULL DEFAULT 0,
      currency text NOT NULL DEFAULT 'BDT',
      date text NOT NULL,
      due_date text NOT NULL DEFAULT '',
      notes text NOT NULL DEFAULT '',
      created_at timestamp NOT NULL DEFAULT now(),
      updated_at timestamp NOT NULL DEFAULT now()
    );
  `);

  await execDdlSafe(sql`
    CREATE TABLE IF NOT EXISTS pathao_parcels (
      id text PRIMARY KEY,
      user_id text NOT NULL REFERENCES users(uid) ON DELETE CASCADE,
      business_id text NOT NULL DEFAULT '',
      customer_id text NOT NULL DEFAULT '',
      merchant_order_id text NOT NULL DEFAULT '',
      consignment_id text NOT NULL DEFAULT '',
      store_id integer NOT NULL DEFAULT 0,
      store_name text NOT NULL DEFAULT '',
      courier_provider text NOT NULL DEFAULT 'pathao',
      courier_integration_id text NOT NULL DEFAULT '',
      city_id integer NOT NULL DEFAULT 0,
      zone_id integer NOT NULL DEFAULT 0,
      area_id integer NOT NULL DEFAULT 0,
      recipient_name text NOT NULL,
      recipient_phone text NOT NULL DEFAULT '',
      recipient_address text NOT NULL DEFAULT '',
      recipient_district text NOT NULL DEFAULT 'Dhaka',
      delivery_type integer NOT NULL DEFAULT 48,
      item_type integer NOT NULL DEFAULT 2,
      item_quantity integer NOT NULL DEFAULT 1,
      item_weight double precision NOT NULL DEFAULT 0.5,
      amount_to_collect double precision NOT NULL DEFAULT 0,
      delivery_fee double precision NOT NULL DEFAULT 0,
      item_description text NOT NULL DEFAULT '',
      special_instruction text NOT NULL DEFAULT '',
      order_status text NOT NULL DEFAULT 'Queued (Draft)',
      dispatch_mode text NOT NULL DEFAULT 'queued',
      created_at timestamp NOT NULL DEFAULT now(),
      updated_at timestamp NOT NULL DEFAULT now()
    );
  `);

  await execDdlSafe(sql`
    CREATE TABLE IF NOT EXISTS courier_integrations (
      id text PRIMARY KEY,
      user_id text NOT NULL REFERENCES users(uid) ON DELETE CASCADE,
      business_id text NOT NULL DEFAULT '',
      provider text NOT NULL DEFAULT 'pathao',
      label text NOT NULL,
      is_default boolean NOT NULL DEFAULT false,
      is_active boolean NOT NULL DEFAULT true,
      environment text NOT NULL DEFAULT 'production',
      base_url text NOT NULL DEFAULT 'https://api-hermes.pathao.com',
      merchant_id text NOT NULL DEFAULT '',
      store_id integer NOT NULL DEFAULT 0,
      store_name text NOT NULL DEFAULT '',
      client_id text NOT NULL DEFAULT '',
      client_secret text NOT NULL DEFAULT '',
      username text NOT NULL DEFAULT '',
      password text NOT NULL DEFAULT '',
      api_key text NOT NULL DEFAULT '',
      api_secret text NOT NULL DEFAULT '',
      created_at timestamp NOT NULL DEFAULT now(),
      updated_at timestamp NOT NULL DEFAULT now()
    );
  `);

  await execDdlSafe(sql`
    CREATE TABLE IF NOT EXISTS customer_receipts (
      id text PRIMARY KEY,
      user_id text NOT NULL REFERENCES users(uid) ON DELETE CASCADE,
      user_email text NOT NULL DEFAULT '',
      business_id text NOT NULL DEFAULT '',
      receipt_number text NOT NULL,
      issue_date text NOT NULL,
      issue_time text NOT NULL DEFAULT '',
      memo_title text NOT NULL DEFAULT 'Invoice',
      status text NOT NULL DEFAULT 'paid',
      payment_method text NOT NULL DEFAULT 'Cash',
      business_name text NOT NULL DEFAULT 'My BD Business',
      business_tagline text NOT NULL DEFAULT '',
      business_phone text NOT NULL DEFAULT '',
      business_address text NOT NULL DEFAULT '',
      logo_type text NOT NULL DEFAULT 'monogram',
      logo_text text NOT NULL DEFAULT 'BD',
      logo_data_url text NOT NULL DEFAULT '',
      logo_size text NOT NULL DEFAULT 'md',
      logo_position text NOT NULL DEFAULT 'left',
      text_style text NOT NULL DEFAULT 'modern_sans',
      font_size_scale text NOT NULL DEFAULT 'md',
      accent_color text NOT NULL DEFAULT '#16a34a',
      header_bg_color text NOT NULL DEFAULT '#ffffff',
      paper_style text NOT NULL DEFAULT 'a4_clean',
      customer_name text NOT NULL,
      customer_phone text NOT NULL DEFAULT '',
      customer_email text NOT NULL DEFAULT '',
      customer_address text NOT NULL DEFAULT '',
      customer_district text NOT NULL DEFAULT 'Dhaka',
      delivery_zone text NOT NULL DEFAULT 'inside_dhaka',
      courier_name text NOT NULL DEFAULT '',
      items jsonb NOT NULL DEFAULT '[]'::jsonb,
      currency text NOT NULL DEFAULT 'BDT',
      subtotal double precision NOT NULL DEFAULT 0,
      delivery_charge double precision NOT NULL DEFAULT 0,
      discount_amount double precision NOT NULL DEFAULT 0,
      vat_percent double precision NOT NULL DEFAULT 0,
      vat_amount double precision NOT NULL DEFAULT 0,
      grand_total double precision NOT NULL DEFAULT 0,
      paid_amount double precision NOT NULL DEFAULT 0,
      due_amount double precision NOT NULL DEFAULT 0,
      footer_note text NOT NULL DEFAULT '',
      is_courier_sticker boolean NOT NULL DEFAULT false,
      pathao_consignment_id text NOT NULL DEFAULT '',
      pathao_order_id text NOT NULL DEFAULT '',
      recipient_zone text NOT NULL DEFAULT '',
      recipient_area text NOT NULL DEFAULT '',
      item_quantity integer NOT NULL DEFAULT 1,
      item_weight double precision NOT NULL DEFAULT 0.5,
      created_at timestamp NOT NULL DEFAULT now(),
      updated_at timestamp NOT NULL DEFAULT now()
    );
  `);

  await execDdlSafe(sql`
    CREATE TABLE IF NOT EXISTS activity_logs (
      id text PRIMARY KEY,
      user_id text NOT NULL REFERENCES users(uid) ON DELETE CASCADE,
      actor_email text NOT NULL DEFAULT '',
      business_id text NOT NULL DEFAULT '',
      mode text NOT NULL DEFAULT 'business',
      action text NOT NULL,
      summary text NOT NULL,
      entity_type text NOT NULL,
      entity_id text NOT NULL,
      amount double precision NOT NULL DEFAULT 0,
      currency text NOT NULL DEFAULT 'BDT',
      created_at timestamp NOT NULL DEFAULT now()
    );
  `);

  const existingCols = await db.execute(sql`
    SELECT table_name, column_name
    FROM information_schema.columns
    WHERE table_schema = 'public'
      AND (
        (table_name = 'users' AND column_name IN ('password_hash', 'auth_provider'))
        OR (table_name = 'user_settings' AND column_name = 'fraud_threshold_percent')
        OR (table_name = 'expenses' AND column_name IN ('source_product_id', 'source_stock_log_id'))
        OR (table_name = 'customers' AND column_name IN ('return_reason', 'source', 'approval_status', 'external_order_id', 'actual_delivery_charge'))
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
    !has('customers', 'external_order_id') ||
    !has('customers', 'actual_delivery_charge')
  ) {
    await execDdlSafe(sql`
      ALTER TABLE customers
      ADD COLUMN IF NOT EXISTS return_reason text NOT NULL DEFAULT '',
      ADD COLUMN IF NOT EXISTS source text NOT NULL DEFAULT 'manual',
      ADD COLUMN IF NOT EXISTS approval_status text NOT NULL DEFAULT 'approved',
      ADD COLUMN IF NOT EXISTS external_order_id text NOT NULL DEFAULT '',
      ADD COLUMN IF NOT EXISTS actual_delivery_charge double precision;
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
