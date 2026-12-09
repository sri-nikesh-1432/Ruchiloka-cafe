# Neon PostgreSQL + Cloudflare R2 Non-Destructive Migration Plan

Ruchiloka Café currently runs PostgreSQL (`@prisma/client` + Express serverless API on Netlify) without Supabase Auth/Storage lock-in. Both the relational database and object storage are ready to scale economically on **Neon PostgreSQL + Cloudflare R2**.

## 1. Estimated Monthly Operating Cost (INR @ ~₹85/USD)
| Service | Usage Profile | Estimated Cost (INR / mo) | Notes |
| --- | --- | --- | --- |
| **Neon PostgreSQL (Launch)** | ~3 GB DB storage + pooled compute | **₹250 – ₹450 / mo** (~$3–$5 USD) | Storage $0.35/GB-month (`~$1.05` for 3 GB) + auto-suspending serverless compute |
| **Cloudflare R2** | Gallery photos, banners, private proofs (<10 GB) | **₹0 / mo** | First **10 GB-month** standard storage FREE + **zero egress fees** |
| **Postmark / Resend** | Workshop passes & staff invites (<1,000/mo) | **₹0 – ₹850 / mo** | Free tier / low-volume starter |
| **Netlify Hosting** | Static Next.js + Express Serverless Functions | **₹0** (Free Starter) / Pro as needed | Existing deployment preserved |

## 2. Database vs File Storage Separation
- **Neon PostgreSQL** stores structured relational records: branches, staff, permissions, inventory, purchases, workshops, registrations, pass codes, and storage object keys (`payment_proof_storage_key`).
- **Cloudflare R2 (`apps/api/src/lib/storage/storageProvider.ts`)** stores binary files using AWS Signature V4 (`PUT`/`GET`):
  - **Public prefix (`public/...`)**: gallery images & workshop banners served via `R2_PUBLIC_URL`.
  - **Private prefix (`private/workshop-proofs/...`)**: payment screenshots & receipts NEVER exposed publicly; streamed strictly through `GET /api/v1/admin/workshops/registrations/:regId/proof` after authentication + branch verification.

## 3. Non-Destructive Migration Steps (Zero Downtime / Zero Data Loss)
1. **Provision Neon Branch/Database**: Create Neon project in Mumbai (`ap-south-1`) or Singapore (`ap-southeast-1`) for low Hyderabad latency.
2. **Backup Production Database**:
   ```bash
   pg_dump "$CURRENT_DATABASE_URL" --format=custom --no-owner --no-acl -f ruchiloka_backup_$(date +%F).dump
   ```
3. **Restore Snapshot to Neon**:
   ```bash
   pg_restore --dbname="$NEON_DATABASE_URL" --no-owner --no-acl ruchiloka_backup_YYYY-MM-DD.dump
   ```
4. **Apply Multi-Branch, Gallery & Workshops Schema Migration**:
   ```bash
   DATABASE_URL="$NEON_DATABASE_URL" npx prisma migrate deploy --schema=apps/api/prisma/schema.prisma
   ```
   - Seeds Kukatpally & Miyapur branches cleanly.
   - Backfills existing records onto Kukatpally (`00000000-0000-4000-8000-000000000101`).
   - Renames `"Non-Food"` category to `"Cleaning & Housekeeping"`.
   - Preserves all existing inventory products, stock movements, gallery photos, reviews, menu items, and staff accounts.
5. **Configure Cloudflare R2 Environment Variables**:
   - `R2_ACCOUNT_ID`, `R2_ACCESS_KEY_ID`, `R2_SECRET_ACCESS_KEY`, `R2_BUCKET`, `R2_PUBLIC_URL`
   - Keep `CLOUDINARY_*` optional as secondary fallback.
6. **Verify Before Cutover**: Run `npx prisma db pull --print` / smoke tests against Neon URL before switching Netlify's `DATABASE_URL` / `NETLIFY_DB_URL`. Retain old database snapshot read-only for 14 days as rollback safety net.
