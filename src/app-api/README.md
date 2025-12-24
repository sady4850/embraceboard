# EmbraceBoard App API

Subscription, billing, and business logic service for EmbraceBoard.

## Features

- **User Management**: Clerk authentication integration
- **Subscriptions**: DodoPayments integration for billing
- **Usage Tracking**: Token usage and quota management
- **Webhooks**: Clerk and DodoPayments event handling

## Quick Start

```bash
# Install dependencies
yarn install

# Configure environment
cp .env.example .env
# Edit .env with your credentials

# Generate Prisma client
yarn db:generate

# Run migrations
yarn db:migrate

# Development (auto-reload)
yarn dev

# Production
yarn build && yarn start
```

Server runs on http://localhost:8787

## API Endpoints

### Health
- `GET /health` - Service health check
- `GET /health/db` - Database connection check

### Session (Protected - Clerk Auth)
- `GET /api/session` - Get user session with subscription status

### Account (Protected)
- `GET /api/account` - Get account details
- `DELETE /api/account` - Delete account

### Subscription (Protected)
- `POST /api/subscription/checkout` - Create checkout session
- `POST /api/subscription/portal` - Create customer portal session
- `GET /api/subscription/status` - Get subscription status

### Usage (Internal - API Key Auth)
- `POST /api/usage/record` - Record token usage
- `GET /api/usage/quota/:userId` - Get user quota

### Admin (Protected + Admin Role)
- `GET /api/admin/users` - List all users
- `GET /api/admin/subscriptions` - List subscriptions

### Webhooks
- `POST /webhooks/clerk` - Clerk user events
- `POST /webhooks/dodopayments` - Payment events

## Environment Variables

### Required
```bash
DATABASE_URL=postgresql://...     # PostgreSQL connection
CLERK_SECRET_KEY=sk_...           # Clerk authentication
INTERNAL_API_KEY=                 # Service-to-service auth (openssl rand -hex 32)
```

### Clerk Configuration
```bash
CLERK_PUBLISHABLE_KEY=pk_...      # Clerk publishable key
CLERK_WEBHOOK_SECRET=whsec_...    # Webhook verification
```

### DodoPayments (Production)
```bash
DODOPAYMENTS_API_KEY=sk_...       # DodoPayments API key
DODOPAYMENTS_WEBHOOK_SECRET=...   # Webhook verification
```

### Server
```bash
PORT=8787                         # Server port
NODE_ENV=development              # Environment
FRONTEND_URL=http://localhost:5173
FRONTEND_URLS=http://localhost:5173,http://localhost:4173
```

### Checkout URLs
```bash
CHECKOUT_SUCCESS_URL=http://localhost:5173?subscribed=true
CHECKOUT_CANCEL_URL=http://localhost:5173/pricing
```

## Database

### Commands
```bash
yarn db:generate      # Generate Prisma client
yarn db:migrate       # Create/run migrations
yarn db:migrate:deploy # Deploy migrations (production)
yarn db:seed          # Seed database
yarn db:studio        # Open Prisma Studio (database GUI)
```

### Schema

```
User (1) ──→ (0..1) Subscription
User (1) ──→ (0..*) UsageEvent
```

**Models:**
- **User** - Synced from Clerk, linked to subscriptions
- **Subscription** - DodoPayments subscription data
- **UsageEvent** - Token usage events for analytics

## Development

### Scripts
```bash
yarn dev          # Development with auto-reload
yarn build        # Build TypeScript
yarn start        # Start production server
yarn lint         # Run linter
yarn typecheck    # TypeScript check
```

### Testing
```bash
# Health check
curl http://localhost:8787/health

# Database check
curl http://localhost:8787/health/db

# Session (requires Clerk JWT)
curl -H "Authorization: Bearer <clerk-jwt>" \
  http://localhost:8787/api/session
```

## Deployment

### Railway
- Root directory: `src/app-api`
- Build: `yarn build`
- Deploy: `yarn db:migrate:deploy && yarn db:generate && yarn start`

Set all required environment variables in Railway dashboard.

### Webhook Setup

**Clerk:**
1. Dashboard → Webhooks → Add endpoint
2. URL: `https://your-api.railway.app/webhooks/clerk`
3. Events: `user.created`, `user.updated`, `user.deleted`

**DodoPayments:**
1. Dashboard → Webhooks → Add endpoint
2. URL: `https://your-api.railway.app/webhooks/dodopayments`
3. Events: `subscription.*`, `payment.*`

## Troubleshooting

### Database connection fails
- Verify `DATABASE_URL` format
- Add `?sslmode=require` for cloud databases
- Check database is running

### Prisma client errors
```bash
yarn db:generate  # Regenerate client
```

### Migration conflicts
```bash
yarn prisma migrate reset  # WARNING: Deletes all data
```
