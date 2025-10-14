# Railway Deployment Plan - Canvas Server

**Created**: October 10, 2025
**Status**: Ready to Deploy
**Service**: Canvas Server (Phase 1)

---

## Overview

Deploy EmbraceBoard Canvas Server to Railway.app for public access and testing.

**Timeline**: 20-30 minutes
**Cost**: Free tier available ($5/month credit)
**Complexity**: Low (automated deployment)

---

## What We're Deploying

```
Canvas Server
├── Real-time collaboration (Socket.io)
├── HTTP endpoints (/health, /metrics)
├── In-memory room management
├── WebSocket event handling
└── CORS-enabled for frontend
```

---

## Deployment Strategy

### Phase 1: Initial Deployment (Today)
1. Deploy Canvas Server to Railway
2. Get public URL
3. Test basic functionality
4. Update frontend to connect

### Phase 2: Integration Testing (After Deployment)
1. Test with local frontend
2. Verify WebSocket connections
3. Test multi-user collaboration
4. Monitor for 24 hours

### Phase 3: Production Ready (When Stable)
1. Add custom domain (optional)
2. Set up monitoring alerts
3. Document production URLs
4. Consider Phase 1b upgrade

---

## Pre-Deployment Status

### ✅ Ready
- [x] Code complete and tested locally
- [x] All commits pushed to GitHub
- [x] railway.json configured
- [x] Procfile present
- [x] Environment variables documented
- [x] Server uses process.env.PORT correctly
- [x] CORS configured
- [x] Error handling in place
- [x] Logging system ready

### ⚠️ Limitations (Phase 1)
- In-memory storage only
- Single server instance
- Rooms lost on restart
- Not suitable for high-scale production

---

## Deployment Steps

### 1. Railway Setup (5 min)
```
1. Create Railway account
2. Connect GitHub repository
3. Set root directory: src/canvas-server
```

### 2. Configure (5 min)
```
Environment Variables:
- NODE_ENV=production
- FRONTEND_URL=http://localhost:5173  # Update later
- MAX_ROOM_SIZE=50
- MESSAGE_SIZE_LIMIT=5242880
```

### 3. Deploy (5 min)
```
1. Railway auto-deploys from main branch
2. Build: yarn install && yarn build
3. Start: yarn start
```

### 4. Verify (5 min)
```bash
# Test endpoints
curl https://your-url.up.railway.app/health
curl https://your-url.up.railway.app/metrics

# Test WebSocket (browser console)
const socket = io('https://your-url.up.railway.app');
```

### 5. Update Frontend (5 min)
```bash
# Update src/frontend/canvas-chat/.env.development
VITE_APP_WS_SERVER_URL=https://your-railway-url.up.railway.app
```

### 6. Test End-to-End (10 min)
```
1. Open two browser tabs
2. Navigate to http://localhost:5173
3. Join same room
4. Test real-time collaboration
```

---

## Expected Results

### After Successful Deployment

**Railway Dashboard:**
- ✅ Service running
- ✅ Build completed successfully
- ✅ 0 errors in logs
- ✅ Memory usage: ~50-100 MB
- ✅ Uptime: 100%

**Endpoints:**
```bash
# Health Check
GET https://your-url.up.railway.app/health
→ 200 OK { "status": "healthy", ... }

# Metrics
GET https://your-url.up.railway.app/metrics
→ 200 OK { "connectedSockets": 0, "activeRooms": 0, ... }
```

**WebSocket:**
- Connections accepted
- Room join/leave working
- Real-time updates syncing
- Participant tracking functional

---

## Post-Deployment Monitoring

### Day 1 (First 24 Hours)
- [ ] Check logs every 2 hours
- [ ] Monitor memory usage trend
- [ ] Verify no crashes
- [ ] Test from different networks
- [ ] Record any issues

### Week 1
- [ ] Daily uptime check
- [ ] Monitor active connections
- [ ] Check error rates
- [ ] Gather performance metrics
- [ ] Plan improvements

### Success Criteria
- ✅ 99%+ uptime
- ✅ <100ms health endpoint response
- ✅ <200 MB memory usage
- ✅ 0 critical errors
- ✅ Successful multi-user tests

---

## Rollback Plan

If deployment fails or issues arise:

### Immediate Actions
1. Check Railway logs for errors
2. Verify environment variables
3. Test locally to reproduce issue

### Rollback Options
1. **Redeploy previous version** (Railway dashboard)
2. **Fix and push** to GitHub (auto-deploys)
3. **Revert git commit** if necessary

### Emergency
```bash
# Stop service in Railway dashboard
# Fix issue locally
# Test locally
# Push fix to GitHub
# Railway auto-redeploys
```

---

## Cost Analysis

### Railway.app Pricing

**Free Tier:**
- $5 credit per month
- 500 execution hours
- Good for testing

**Expected Usage:**
- Canvas Server: ~$8-12/month
- 100 MB memory
- Low CPU
- WebSocket included

**Recommendation:**
- Start with free tier for testing
- Upgrade to Developer plan ($20/month) for production

---

## Next Steps After Deployment

### Immediate (Same Day)
1. ✅ Deploy to Railway
2. ✅ Verify basic functionality
3. ✅ Update frontend configuration
4. ✅ Test with 2-3 concurrent users

### Short Term (This Week)
1. Monitor stability for 7 days
2. Test with 5-10 concurrent users
3. Document any issues
4. Optimize if needed

### Medium Term (This Month)
1. Add custom domain (optional)
2. Set up monitoring alerts
3. Plan Phase 1b if scaling needed
4. Begin Phase 2 (LLM Service)

---

## Documentation References

**Detailed Guides:**
- `docs/railway-deployment-guide.md` - Full deployment guide
- `RAILWAY-DEPLOYMENT-CHECKLIST.md` - Quick checklist
- `src/canvas-server/README.md` - Server documentation

**Configuration Files:**
- `src/canvas-server/railway.json` - Railway config
- `src/canvas-server/Procfile` - Process definition
- `src/canvas-server/.env.example` - Environment variables

**Support:**
- Railway Docs: https://docs.railway.app
- GitHub Issues: https://github.com/sady4850/embraceboard/issues

---

## Risk Assessment

### Low Risk ✅
- Code well-tested locally
- Simple deployment process
- Railway handles infrastructure
- Easy rollback available
- Free tier for testing

### Medium Risk ⚠️
- CORS configuration
- WebSocket connections over internet
- First-time Railway deployment
- Environment variable setup

### Mitigation
- Follow checklist step-by-step
- Test immediately after deployment
- Monitor logs closely
- Keep local environment working
- Document any issues

---

## Decision Points

Before deploying, confirm:

1. **Ready to make Canvas Server public?**
   - Yes: Proceed with deployment
   - No: Continue local testing

2. **Frontend deployment plan?**
   - Now: Deploy frontend separately
   - Later: Keep frontend local for testing
   - Decision: Keep local initially ✓

3. **Custom domain needed?**
   - Now: Add custom domain
   - Later: Use Railway subdomain initially
   - Decision: Railway subdomain first ✓

4. **Monitoring setup?**
   - Basic: Railway dashboard only
   - Advanced: Add external monitoring
   - Decision: Railway dashboard ✓

---

## Final Checklist

Ready to deploy when:

- [x] All code pushed to GitHub
- [x] Local tests passing
- [x] Documentation complete
- [x] Deployment guides ready
- [x] Checklists prepared
- [x] Team informed (if applicable)
- [x] Time allocated (30 minutes)
- [ ] Railway account ready
- [ ] Decision to proceed

---

**Status**: ✅ Ready for Deployment
**Confidence**: High
**Recommended**: Proceed with deployment

**Next Action**: Follow RAILWAY-DEPLOYMENT-CHECKLIST.md
