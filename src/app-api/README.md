# EmbraceBoard App API

Subscription, billing, and business logic service for EmbraceBoard.

## Overview

This service handles:
- User subscription management (via DodoPayments)
- Usage quota tracking and enforcement
- Clerk authentication integration
- Webhook handling for Clerk and DodoPayments events
- Session management for frontend

## Tech Stack

- **Runtime:** Node.js 18+
- **Framework:** Express
- **Database:** PostgreSQL
- **ORM:** Prisma
- **Auth:** Clerk
- **Payments:** DodoPayments

## Prerequisites

- Node.js 18+ installed
- PostgreSQL database (local or hosted on Railway)
- Clerk account and API keys
- DodoPayments account and product setup (for production)

## Setup

### 1. Install Dependencies

```bash
cd src/app-api
yarn install
```

### 2. Configure Environment

Copy `.env.example` to `.env`:

```bash
cp .env.example .env
```

Edit `.env` and fill in your credentials:
- `DATABASE_URL` - PostgreSQL connection string
- `CLERK_SECRET_KEY` - From Clerk dashboard
- `DODOPAYMENTS_API_KEY`, `DODOPAYMENTS_ENV`, `DODOPAYMENTS_WEBHOOK_KEY`, `DODOPAYMENTS_PRICE_ID_PRO_MONTHLY`
- `INTERNAL_API_KEY` - Generate with `openssl rand -hex 32`
- `PAYWALL_BYPASS_USER_IDS` - Comma-separated Clerk user IDs that should skip the paywall

### 3. Set Up Database

Generate Prisma client:

```bash
yarn db:generate
```

Run migrations:

```bash
yarn db:migrate
```

Seed database (validates connectivity):

```bash
yarn db:seed
```

### 4. Start Development Server

```bash
yarn dev
```

Server will start on `http://localhost:8787`

## Database Commands

```bash
# Generate Prisma client
yarn db:generate

# Create new migration
yarn db:migrate

# Deploy migrations (production)
yarn db:migrate:deploy

# Seed database
yarn db:seed

# Open Prisma Studio (database GUI)
yarn db:studio
```

## Database Schema

### Models

- **User** - Synced from Clerk, linked to subscriptions and usage
- **Subscription** - DodoPayments subscription data
- **UsageQuota** - Current period usage tracking
- **UsageEvent** - Historical usage events for analytics

### Relationships

```
User (1) ──→ (0..1) Subscription
User (1) ──→ (0..1) UsageQuota
User (1) ──→ (0..*) UsageEvent
```

## Development Workflow

### Phase 1: Schema Setup ✅

- [x] Create Prisma schema
- [x] Set up migrations
- [x] Validate database connectivity

### Phase 2: API Skeleton (Next)

- [ ] Create Express server
- [ ] Add Clerk authentication middleware
- [ ] Implement `/api/session` endpoint
- [ ] Implement `/api/subscription/checkout` stub

### Phase 3: DodoPayments Integration ✅

- [x] Add checkout flow
- [x] Implement webhook handlers
- [x] Test subscription lifecycle

### Phase 4: Usage Tracking

- [ ] Implement quota checking
- [ ] Add usage event tracking
- [ ] Integrate with LLM service

### Phase 5: Frontend Integration

- [ ] Update session endpoint with subscription data
- [ ] Build subscription management UI

## Environment Variables

See `.env.example` for full list of required environment variables.

### Required for Development

- `DATABASE_URL`
- `CLERK_SECRET_KEY`
- `INTERNAL_API_KEY`
- `PAYWALL_BYPASS_USER_IDS` (optional, comma-separated list of Clerk user IDs that should bypass the paywall)

### Required for Production

- All development variables, plus:
- `DODOPAYMENTS_API_KEY`
- `DODOPAYMENTS_ENV`
- `DODOPAYMENTS_WEBHOOK_KEY`
- `DODOPAYMENTS_PRICE_ID_PRO_MONTHLY`

## Database Hosting Options

### Railway (Recommended)

1. Create new PostgreSQL service in Railway
2. Copy `DATABASE_URL` from service variables
3. Paste into `.env`

## Migration Strategy

### Existing Clerk Users

Run the migration script to sync existing users:

```bash
ts-node scripts/migrate-users.ts
```

This will:
1. Fetch all users from Clerk
2. Create user records in database
3. Skip subscription creation (users must subscribe separately)

### New Users (Ongoing)

Set up Clerk webhook to auto-create users on signup:

1. Go to Clerk Dashboard → Webhooks
2. Add endpoint: `https://api.embraceboard.com/webhooks/clerk`
3. Select event: `user.created`
4. Copy webhook secret to `.env`

## Testing

### Run Type Checks

```bash
yarn lint
```

### Manual Testing

```bash
# Health check
curl http://localhost:8787/health

# Session endpoint (requires Clerk JWT)
curl -H "Authorization: Bearer <clerk-jwt>" \
  http://localhost:8787/api/session
```

## Deployment

### Railway

1. Create new service
2. Link GitHub repository
3. Set root directory to `src/app-api`
4. Add all environment variables
5. Deploy

Build command: `yarn build && yarn db:migrate:deploy`
Start command: `yarn start`

## Troubleshooting

### Database connection fails

- Verify `DATABASE_URL` is correct
- Check database is running
- Ensure SSL mode is correct (add `?sslmode=require` for cloud databases)

### Prisma client errors

```bash
# Regenerate Prisma client
yarn db:generate
```

### Migration conflicts

```bash
# Reset database (WARNING: deletes all data)
yarn prisma migrate reset
```

## Documentation

- [Prisma Docs](https://www.prisma.io/docs)
- [Clerk Express Docs](https://clerk.com/docs/references/backend/express)
- [DodoPayments API Docs](https://docs.dodopayments.com/)

## Support

For issues or questions, see:
- Main project README: `../../README.md`
- DodoPayments configuration: `../../docs/dodopayments-configuration.md`
