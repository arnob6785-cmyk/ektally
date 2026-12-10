# EkTally — BD Business & Personal Ledger

EkTally is a full-stack, multi-tenant business operations ledger, inventory & courier dispatch manager, website order approval hub, and custom receipt/shipping-sticker studio built specifically for Bangladesh F-Commerce, D2C e-commerce brands, retail merchants, and personal finance tracking.

---

## Why EkTally? (Use Cases & Benefits)

### Ideal Use Cases
- **F-Commerce & D2C Online Stores (Bangladesh)**: Manage Facebook/Instagram/WhatsApp and website orders end-to-end—from pending approval and phone fraud/delivery-ratio checks to courier booking, COD reconciliation, and branded cash memos.
- **Multi-Brand / Multi-Store Entrepreneurs**: Operate multiple isolated businesses under one login with a single workspace switcher, plus a dedicated **Personal Mode** for personal expenses and loans.
- **Small Retail & Wholesale Teams**: Track multi-variant inventory (colors & sizes), automatic order stock deduction/restoration, partner equity capital splits, and recurring operational expenses.

### Key Benefits
- **Stop Fake & High-Risk COD Orders Early**: Check customer phone delivery success rates before booking courier parcels using a configurable delivery-ratio gate.
- **Approve Website Orders Before Deducting Stock**: Incoming WooCommerce, Shopify, or custom storefront orders can be held in a **Needs Approval** queue so you verify buyers first and only deduct inventory on approval.
- **Automated Revenue, Return & P&L Math**: Automatically accounts for delivery charges, partial payments, COD dues, paid returns, and unpaid returns (deducting return courier charges accurately).
- **Print-Ready Invoices & Courier Stickers**: Generate A4, A5, 80mm/58mm POS thermal receipts, and 4×6" or 3×2" shipping stickers as PDF or PNG directly in the browser.
- **Offline-Resilient PWA & Bilingual UI**: Installable Progressive Web App with instant **English / বাংলা (Bangla)** switching and **Dark / Light** themes.

---

## Core Functionalities

### 1. Business Overview & Analytics
- Real-time KPI summary for paid product revenue, COD dues, net profit, operational expenses, and return impact.
- Interactive overview charts and date-range filters (`Today`, `Last 7 Days`, `This Month`, `Custom`, `All`).
- Dedicated **Business Simulator & Calculator** (`/calculator`) for unit profit margins, break-even modeling, and income/expense scenario planning.

### 2. Customer Orders & Approval Queue (`/customers`)
- Multi-item orders with product linking, color/size variants, quantity, delivery charge, paid/due tracking, and serial numbering.
- Quick order status workflow: `Pending`, `Packed`, `Sent to Hub`, `Booked` (with booked follow-up date), `Due`, `Paid Delivered`, `Paid Return`, `Unpaid Return`, and `No Call`.
- **Website Pending Queue**: Filter and approve/reject incoming website orders directly from the Customers page or the top **Notification Bell**.
- Lossless **CSV Import & Export** (including courier-ready CSV export) and bulk selection for delete, export, or batch courier dispatch.

### 3. Website Store Order Sync (`/settings` → Website Integrations)
- Supports **WooCommerce**, **Shopify**, and **Custom Website / REST JSON** webhooks via `/api/public/website-orders/:integrationId`.
- Per-integration SHA-256 hashed secret tokens (`x-website-secret`, `x-webhook-secret`, or `Authorization: Bearer`), secret rotation, manual vs. auto-approval toggle, built-in **Setup Guide** (`JSON` & `cURL` snippets), and one-click **Test Order** simulation.

### 4. Multi-Courier Dispatch & Parcel Tracking (`/pathao`, `/settings`)
- Supports **Pathao Courier**, **Steadfast Courier**, **RedX**, and **Custom/Manual** couriers (with per-business credential isolation).
- Live pickup store, city, zone, and area lookup; batch dispatch; consignment tracking sync; and a configurable **Delivery Ratio / Fraud Gate** powered by BD courier phone checks.

### 5. Inventory & Variant Stock Logs (`/products`)
- Product catalog with purchase cost, selling price, low-stock threshold alerts, multi-photo uploads, and **Color × Size** stock matrices.
- Automatic stock deduction on approved/active orders and automatic restoration when orders are rejected, returned, or deleted, backed by an immutable stock audit log.

### 6. Custom Receipt, Invoice & Sticker Studio (`/receipts`)
- Pre-fill directly from any customer order or linked courier parcel.
- Customize business branding, uploaded logo, typography (`Modern Sans`, `Classic Serif`, `Monospace Thermal`, `Editorial Display`, `Compact Grotesk`, `Bangla Clean`), accent/header colors, and paper formats (`A4`, `A5`, `80mm POS`, `58mm Mini`, `4×6" Sticker`, `3×2" Box Sticker`, `Dark Luxury`).
- Export to **PDF** or **PNG** or print directly.

### 7. Expenses, Partners & Personal Loans (`/expenses`, `/partners`, `/loans`)
- **Expenses**: Business & Personal expense tracking with custom categories, payment status (`Paid` / `Partial` / `Due`), campaign/vendor metadata, receipt image attachments, and CSV import/export.
- **Partners**: Track partner capital investments and automatically compute equity ownership shares.
- **Personal Loans**: Track money lent/borrowed, partial repayments, and remaining balances.

### 8. Security & Authentication (`/login`, `/profile`, `/admin`)
- Email & password **Sign Up** and **Sign In** using `crypto.scrypt` password hashing, HMAC-SHA256 signed `HttpOnly` session cookies, brute-force lockout, rate limiting, and CSRF header/origin validation.
- Optional **Continue with Google** via Firebase Auth (when configured with your own Firebase project and authorized domain).
- Password change support on `/profile` and admin workspace overview on `/admin`.

---

## Tech Stack

- **Frontend**: React 19, TypeScript, Vite 8, React Router 7, Tailwind CSS v4, Lucide Icons, jsPDF, Vite PWA
- **Backend**: Node.js 22+, Express 4, Zod validation
- **Database**: PostgreSQL with Drizzle ORM (`drizzle-orm` / `drizzle-kit`) + automatic in-memory fallback when no SQL database is configured

---

## Getting Started & Deployment

### Prerequisites
- **Node.js 22+** (supports native TypeScript execution for `node server.ts`)
- **PostgreSQL** (recommended for persistent production storage; if omitted, the server runs with an ephemeral in-memory store for testing)

### Environment Variables
Copy `.env.example` to `.env` and configure the variables you need:

```bash
cp .env.example .env
```

Key variables:
- `PORT` — Server port (defaults to `3000`; automatically supports cPanel Passenger socket pipes)
- `NODE_ENV` — Set to `production` when deploying
- `DATA_DIR` — Directory where the persistent SQLite database (`ektally.sqlite`) and fallback session secret are stored when PostgreSQL is not configured (defaults to `./data`; on cPanel, point to a dedicated folder outside the app root such as `/home/<user>/ektally_data`)
- `AUTH_SESSION_SECRET` — Strong random string (16+ chars) so login sessions stay valid across server restarts
- `DATABASE_URL` (or `SQL_HOST`, `SQL_USER`, `SQL_PASSWORD`, `SQL_DB_NAME`) — Optional PostgreSQL connection settings (if omitted, EkTally automatically persists all data in SQLite inside `DATA_DIR`)
- `ADMIN_EMAILS` — Comma-separated list of admin email addresses
- `PATHAO_*`, `BD_COURIER_*` — Optional default courier / phone-check credentials (users can also configure per-account integrations in **Settings**)
- `FIREBASE_API_KEY` + `firebase-applet-config.json` — Optional, only needed if enabling Google Sign-In

### Install, Build & Run

```bash
# Install dependencies
npm install

# Run development server (Express + Vite middleware on port 3000)
npm run dev

# Run type-check, ESLint, and unit tests
npm run lint
npx eslint .
npx tsx --test src/lib/businessCalc.test.ts

# Build frontend production bundle (outputs to dist/)
npm run build

# Start production server (Node 22.18+ runs server.ts directly)
NODE_ENV=production npm start
```

### Direct cPanel Deployment (Node.js 22+)

1. Upload the project archive into a folder outside `public_html` (e.g., `/home/<user>/ektally_app`) and extract it.
2. In cPanel **Setup Node.js App → Create Application**:
   - **Node.js version**: `22.23.5` (or `22.18+`)
   - **Application mode**: `Production`
   - **Application root**: `ektally_app`
   - **Application URL**: your domain or subdomain
   - **Application startup file**: `server.ts`
3. Add environment variables: `NODE_ENV=production`, `DATA_DIR=/home/<user>/ektally_data`, `AUTH_SESSION_SECRET=<random-32-char-secret>`, and optionally `ADMIN_EMAILS=<your-email>` (plus `DATABASE_URL` if using PostgreSQL).
4. Click **Run NPM Install**, then **Run JS Script** → `build`, then **Restart**.

> **Note on Google Sign-In (`Continue with Google`)**: If you host EkTally on a new domain, update `firebase-applet-config.json` with your own Firebase web app config and add your hosted domain under **Firebase Console → Authentication → Settings → Authorized domains**. Email & password authentication works out of the box without Firebase.
