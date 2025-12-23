# Railway Migration Fix - UsageQuota Error

## Problem

Deployment logs show:
```
ERROR:  relation "public.UsageQuota" does not exist
```

This happens because:
1. Prisma client was generated **before** migrations ran
2. The old Prisma client still had `UsageQuota` model types
3. When the app starts, Prisma tries to query the old table

## Root Cause

**Previous Railway config:**
- Build: `yarn build && yarn db:generate` ← Generated client from schema
- Deploy: `yarn db:migrate:deploy && yarn start` ← Ran migrations, then started

**Problem:** Prisma client was generated during build, but migrations run during deploy. If the database had old migrations or the client was cached, it would try to query `UsageQuota` which was removed.

## Solution

**Updated Railway config:**
- Build: `yarn build` ← Only builds TypeScript
- Deploy: `yarn db:migrate:deploy && yarn db:generate && yarn start` ← Migrations → Regenerate client → Start

This ensures:
1. Migrations run first (removes `UsageQuota` table)
2. Prisma client regenerates with latest schema (no `UsageQuota` model)
3. App starts with correct Prisma client

## Files Changed

- `src/app-api/railway.json` - Updated build/deploy commands
- `src/app-api/server.ts` - Added database connection verification

## Next Steps

1. **Commit and push** the changes:
   ```bash
   git add src/app-api/railway.json src/app-api/server.ts
   git commit -m "fix: regenerate Prisma client after migrations on Railway"
   git push
   ```

2. **Railway will auto-redeploy** - Watch the deployment logs

3. **Verify** the fix:
   - Check deployment logs - should NOT show `UsageQuota` errors
   - Test `/health/db` endpoint - should return `"database": "connected"`
   - Verify app starts successfully

## Verification

After redeploy, check logs for:
- ✅ `✓ Database connection verified`
- ✅ `✓ DATABASE_URL configured with connection timeouts`
- ❌ Should NOT see `UsageQuota` errors

Test endpoint:
```bash
curl https://your-app-api.up.railway.app/health/db
```

Expected response:
```json
{
  "status": "ok",
  "database": "connected",
  "timestamp": "2025-11-25T..."
}
```

## If Issue Persists

1. **Clear Railway build cache:**
   - Railway Dashboard → Service → Settings
   - Click "Clear Build Cache"
   - Redeploy

2. **Verify migrations ran:**
   - Check deployment logs for `yarn db:migrate:deploy`
   - Should show migrations being applied
   - Should NOT show errors

3. **Check database directly:**
   - Railway Dashboard → PostgreSQL service → Connect
   - Run: `\dt` to list tables
   - Verify `UsageQuota` table does NOT exist
   - Verify `UsageEvent` table exists

4. **Manual fix (if needed):**
   ```bash
   # Connect to Railway PostgreSQL
   # Run migrations manually
   yarn db:migrate:deploy
   # Regenerate Prisma client
   yarn db:generate
   ```


