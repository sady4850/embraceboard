# Railway.app Deployment Guide - Canvas Server

**Date**: October 10, 2025
**Service**: Canvas Server (Phase 1)
**Repository**: https://github.com/sady4850/embraceboard

---

## Pre-Deployment Checklist

### ✅ Prerequisites
- [x] Railway.app account (sign up at https://railway.app)
- [x] GitHub repository pushed with all code
- [x] Local testing complete
- [x] Environment variables documented

### ✅ Repository Status
- [x] Code committed to main branch
- [x] railway.json configuration present
- [x] Procfile configured
- [x] package.json has postinstall build script
- [x] .env.example documents required variables

---

## Deployment Architecture

```
┌─────────────────────────────────────────────────┐
│                 Railway.app                      │
│  ┌───────────────────────────────────────────┐  │
│  │  Canvas Server (Node.js + Socket.io)     │  │
│  │  - Port: Assigned by Railway ($PORT)     │  │
│  │  - WebSocket: Enabled                    │  │
│  │  - Auto-deploy: main branch              │  │
│  └───────────────────────────────────────────┘  │
└─────────────────────────────────────────────────┘
                        ▲
                        │ WSS/HTTPS
                        │
            ┌───────────┴────────────┐
            │   Canvas Chat          │
            │   (localhost:5173)     │
            │   or deployed frontend │
            └────────────────────────┘
```

---

## Step-by-Step Deployment

### Step 1: Create Railway Project

1. **Go to Railway Dashboard**
   - Navigate to https://railway.app/dashboard
   - Click "New Project"

2. **Choose Deployment Method**
   - Select "Deploy from GitHub repo"
   - Authorize Railway to access your GitHub account
   - Select repository: `sady4850/embraceboard`

3. **Configure Root Directory**
   - Railway will detect the monorepo
   - Set root directory: `src/canvas-server`
   - This tells Railway where to find package.json

### Step 2: Configure Environment Variables

In Railway dashboard, go to your service → Variables tab:

```bash
# Required Variables
PORT=3002                    # Railway will override with $PORT
NODE_ENV=production

# CORS Configuration
FRONTEND_URL=https://your-frontend-domain.com   # Or http://localhost:5173 for local testing

# Limits
MAX_ROOM_SIZE=50
MESSAGE_SIZE_LIMIT=5242880   # 5MB
```

**Important Notes:**
- Railway automatically provides `PORT` variable - don't override it
- Update `FRONTEND_URL` to match your deployed frontend domain
- For initial testing, you can use `http://localhost:5173`

### Step 3: Configure Build Settings

Railway should auto-detect from `railway.json`, but verify:

**Build Command:**
```bash
yarn build
```

**Start Command:**
```bash
yarn start
```

**Restart Policy:**
- Type: `ON_FAILURE`
- Max Retries: `10`

### Step 4: Deploy

1. **Trigger Deployment**
   - Railway will automatically deploy from main branch
   - Watch the build logs in the deployment tab

2. **Monitor Build Process**
   ```
   ✓ Cloning repository
   ✓ Installing dependencies (yarn install)
   ✓ Running build (yarn build)
   ✓ Starting service (yarn start)
   ```

3. **Get Deployment URL**
   - Railway will provide a URL like: `https://canvas-server-production.up.railway.app`
   - Copy this URL - you'll need it for frontend configuration

### Step 5: Verify Deployment

**Health Check:**
```bash
curl https://your-service.up.railway.app/health

# Expected response:
{
  "status": "healthy",
  "timestamp": "2025-10-10T...",
  "uptime": 123.45
}
```

**Metrics Check:**
```bash
curl https://your-service.up.railway.app/metrics

# Expected response:
{
  "connectedSockets": 0,
  "activeRooms": 0,
  "timestamp": "2025-10-10T..."
}
```

**WebSocket Test:**
- Open browser developer console
- Test WebSocket connection:
```javascript
const socket = io('https://your-service.up.railway.app');
socket.on('connect', () => console.log('Connected!'));
```

---

## Configure Frontend to Use Deployed Backend

### Local Development (Testing Deployed Backend)

Update `src/frontend/canvas-chat/.env.development`:
```bash
# Point to Railway deployment
VITE_APP_WS_SERVER_URL=https://your-service.up.railway.app
```

### Production Frontend

If deploying frontend separately, update production env:
```bash
# Production environment
VITE_APP_WS_SERVER_URL=https://your-canvas-server.up.railway.app
```

---

## Railway Configuration Files

### railway.json
```json
{
  "$schema": "https://railway.app/railway.schema.json",
  "build": {
    "builder": "NIXPACKS",
    "buildCommand": "yarn build"
  },
  "deploy": {
    "startCommand": "yarn start",
    "restartPolicyType": "ON_FAILURE",
    "restartPolicyMaxRetries": 10
  }
}
```

### Procfile
```
web: yarn start
```

### package.json (relevant parts)
```json
{
  "scripts": {
    "build": "tsc",
    "start": "node dist/server.js",
    "postinstall": "yarn build"
  },
  "engines": {
    "node": ">=18.0.0"
  }
}
```

---

## Monitoring & Logs

### View Logs
1. Go to Railway dashboard
2. Select your service
3. Click "Deployments" tab
4. Click on active deployment
5. View real-time logs

### Metrics to Monitor
- **Uptime**: Should be 99%+
- **Memory Usage**: ~50-100 MB expected
- **Response Time**: Health endpoint < 100ms
- **WebSocket Connections**: Monitor active sockets
- **Active Rooms**: Monitor room count

### Set Up Alerts (Optional)
- Configure email/Slack notifications for:
  - Service restarts
  - High memory usage (>500MB)
  - Failed health checks

---

## Domain Configuration (Optional)

### Custom Domain
1. Go to Railway dashboard → Settings
2. Click "Domains"
3. Add custom domain: `api.embraceboard.com`
4. Update DNS records as instructed
5. Railway provides automatic SSL certificate

### Update CORS
After adding custom domain, update environment variable:
```bash
FRONTEND_URL=https://embraceboard.com
```

---

## Troubleshooting

### Build Failures

**Issue**: `yarn install` fails
```bash
# Check: Node version
node --version  # Should be >=18.0.0

# Fix: Add to railway.json
"build": {
  "builder": "NIXPACKS",
  "buildCommand": "yarn install --frozen-lockfile && yarn build"
}
```

**Issue**: TypeScript compilation errors
```bash
# Check locally first:
cd src/canvas-server
yarn build

# If it works locally but fails on Railway, check Node versions match
```

### Runtime Errors

**Issue**: Service crashes on startup
```bash
# Check Railway logs for:
# - Missing environment variables
# - Port binding issues (make sure using process.env.PORT)
# - Dependency errors

# Verify in server.ts:
const PORT = process.env.PORT || 3002;
```

**Issue**: WebSocket connections fail
```bash
# Check CORS settings in Railway environment variables
# Verify frontend URL is in FRONTEND_URL variable

# Test with curl:
curl https://your-service.up.railway.app/health
```

**Issue**: High memory usage
```bash
# Monitor in Railway dashboard
# Phase 1 uses in-memory storage - expected to grow with rooms
# Consider Phase 1b upgrade if exceeding limits
```

### CORS Issues

**Symptom**: Frontend can't connect to backend

**Fix**:
1. Verify `FRONTEND_URL` environment variable is set correctly
2. Check browser console for CORS errors
3. Test with curl:
```bash
curl -H "Origin: https://your-frontend.com" \
     -H "Access-Control-Request-Method: GET" \
     -X OPTIONS \
     https://your-service.up.railway.app/health
```

---

## Rollback Plan

### If Deployment Fails

1. **Check Recent Deployments**
   - Railway dashboard → Deployments
   - View failed deployment logs

2. **Rollback to Previous Version**
   - Click on last successful deployment
   - Click "Redeploy"

3. **Fix Locally and Redeploy**
   ```bash
   # Fix issue locally
   git add .
   git commit -m "fix: deployment issue"
   git push origin main

   # Railway auto-deploys on push to main
   ```

---

## Cost Estimation

### Railway.app Pricing (as of Oct 2025)

**Starter Plan (Free):**
- $5 free credit per month
- Good for testing/development
- Limited to 500 hours execution time

**Developer Plan ($20/month):**
- Includes $20 credit
- Suitable for production with moderate traffic
- ~1 million WebSocket messages/month

**Estimated Usage:**
- Canvas Server: ~$10-15/month
- 100 MB memory
- Low CPU usage
- WebSocket connections included

### Phase 1 Limitations
- In-memory storage means single instance only
- No horizontal scaling
- For production at scale, consider Phase 1b (PostgreSQL + Redis)

---

## Next Steps After Deployment

### 1. Test End-to-End
```bash
# Open two browser tabs
# Navigate to: http://localhost:5173
# Both should connect to Railway backend
# Test:
# - Room creation
# - Real-time collaboration
# - User follow mode
# - Participant list updates
```

### 2. Monitor for 24 Hours
- Check Railway dashboard daily
- Monitor memory usage trend
- Check error logs
- Verify uptime

### 3. Update Documentation
- Add deployed URL to README
- Document any deployment-specific configurations
- Update frontend .env.example with production URL

### 4. Plan Phase 1b (Optional)
If ready for production scale:
- Deploy PostgreSQL on Railway
- Deploy Redis on Railway
- Migrate to persistent storage
- See: `docs/implementation-phase1-canvas-server-persistent.md`

---

## Deployment Checklist

Use this checklist when deploying:

- [ ] Railway account created
- [ ] GitHub repository connected
- [ ] Root directory set to `src/canvas-server`
- [ ] Environment variables configured
- [ ] Build command verified: `yarn build`
- [ ] Start command verified: `yarn start`
- [ ] Deployment successful
- [ ] Health endpoint responding
- [ ] Metrics endpoint responding
- [ ] WebSocket connections working
- [ ] Frontend updated with Railway URL
- [ ] End-to-end testing complete
- [ ] Monitoring setup
- [ ] Documentation updated

---

## Support Resources

**Railway Documentation:**
- https://docs.railway.app

**Socket.io on Railway:**
- https://socket.io/docs/v4/deployment/

**EmbraceBoard Resources:**
- GitHub: https://github.com/sady4850/embraceboard
- Docs: `docs/` directory
- Server README: `src/canvas-server/README.md`

---

**Last Updated**: October 10, 2025
**Status**: Ready for Deployment
**Phase**: 1 (In-Memory Storage)
