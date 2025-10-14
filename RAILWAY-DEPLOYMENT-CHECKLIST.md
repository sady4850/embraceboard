# Railway Deployment - Quick Checklist

**Target**: Canvas Server Phase 1
**Repository**: https://github.com/sady4850/embraceboard
**Date**: October 10, 2025

---

## Pre-Deployment ✅

- [x] Code committed and pushed to GitHub
- [x] Server tested locally
- [x] railway.json configured
- [x] Procfile present
- [x] .env.example documented
- [x] PORT environment variable correctly used in server.ts

---

## Railway Setup (15 minutes)

### 1. Create Project (2 min)
- [ ] Go to https://railway.app/dashboard
- [ ] Click "New Project"
- [ ] Select "Deploy from GitHub repo"
- [ ] Choose repository: `sady4850/embraceboard`

### 2. Configure Root Directory (1 min)
- [ ] Set root directory: `src/canvas-server`

### 3. Set Environment Variables (5 min)
```
NODE_ENV=production
FRONTEND_URL=http://localhost:5173
MAX_ROOM_SIZE=50
MESSAGE_SIZE_LIMIT=5242880
```
**Note**: Railway auto-provides PORT variable

### 4. Deploy (5 min)
- [ ] Railway auto-deploys from main branch
- [ ] Wait for build to complete
- [ ] Copy deployment URL

### 5. Verify (2 min)
- [ ] Test health endpoint: `https://your-url.up.railway.app/health`
- [ ] Test metrics endpoint: `https://your-url.up.railway.app/metrics`

---

## Post-Deployment

### Update Frontend
- [ ] Update `src/frontend/canvas-chat/.env.development`:
      ```
      VITE_APP_WS_SERVER_URL=https://your-url.up.railway.app
      ```

### Test End-to-End
- [ ] Open 2 browser tabs at http://localhost:5173
- [ ] Join same room in both tabs
- [ ] Verify real-time collaboration works
- [ ] Test drawing sync
- [ ] Test cursor/selection sync
- [ ] Test participant list

### Monitor
- [ ] Check Railway logs for errors
- [ ] Monitor memory usage (expected: ~50-100 MB)
- [ ] Verify uptime after 24 hours

---

## Deployment URL

After deployment, record your URL here:

```
Canvas Server URL: https://________________________.up.railway.app
```

Update this in:
- [ ] Frontend `.env.development`
- [ ] Frontend `.env.production` (when ready)
- [ ] README.md
- [ ] Documentation

---

## Troubleshooting

**Build fails?**
→ Check Railway logs, verify Node version >=18

**Service won't start?**
→ Check environment variables are set

**Can't connect from frontend?**
→ Verify FRONTEND_URL includes your frontend domain

**CORS errors?**
→ Add your frontend URL to FRONTEND_URL env var

---

## Quick Commands

**Test Health:**
```bash
curl https://your-service.up.railway.app/health
```

**Test Metrics:**
```bash
curl https://your-service.up.railway.app/metrics
```

**Test WebSocket (browser console):**
```javascript
const socket = io('https://your-service.up.railway.app');
socket.on('connect', () => console.log('Connected!'));
```

---

## Need Help?

- Full Guide: `docs/railway-deployment-guide.md`
- Railway Docs: https://docs.railway.app
- GitHub Issues: https://github.com/sady4850/embraceboard/issues

---

**Status**: Ready to Deploy ✅
**Time Required**: ~20 minutes
**Cost**: Free tier available ($5/month credit)
