# Deployment Information

## Public URL
https://lab14-production-ff72153b.up.railway.app

## Demo & Log Monitor Web UI (Vercel)
https://day14-agent-demo.vercel.app (mã nguồn tại `demo-web/`, gồm 2 màn hình: **Live Demo** và **Monitor & Logs** đọc trực tiếp từ backend Railway qua Vercel Serverless Proxy — không lộ `AGENT_API_KEY` ra trình duyệt)

## Platform
Railway (Project: `lab14`, kèm dịch vụ managed `Redis`)

## Test Commands

Đặt `BASE="https://lab14-production-ff72153b.up.railway.app"` và `AGENT_API_KEY` bằng giá trị đã cấu hình trên Railway Dashboard:

```bash
BASE="https://lab14-production-ff72153b.up.railway.app"

# 1. Health check (kỳ vọng: 200)
curl -sS -o /dev/null -w '%{http_code}\n' "$BASE/health"

# 2. Readiness check — kiểm tra kết nối Redis (kỳ vọng: 200)
curl -sS -o /dev/null -w '%{http_code}\n' "$BASE/ready"

# 3. API Test không có API key (kỳ vọng: 401)
curl -sS -o /dev/null -w '%{http_code}\n' -X POST "$BASE/ask" \
  -H 'Content-Type: application/json' \
  -d '{"question":"Hello"}'

# 4. API Test có X-API-Key hợp lệ (kỳ vọng: 200)
curl -sS -o /dev/null -w '%{http_code}\n' -X POST "$BASE/ask" \
  -H 'Content-Type: application/json' \
  -H "X-API-Key: $AGENT_API_KEY" \
  -d '{"question":"Hello"}'
```

## Environment Variables Set

Các biến môi trường được đặt trực tiếp trên Railway (không ghi trong source code hay commit vào Git):

- `PORT` (Railway tự động inject)
- `ENVIRONMENT=production`
- `REDIS_URL=${{Redis.REDIS_URL}}` (trỏ tới dịch vụ Redis trong cùng project Railway)
- `AGENT_API_KEY` (secret đặt trên Railway Variables)
- `RATE_LIMIT_PER_MINUTE=10`
- `DAILY_BUDGET_USD=1.0`

## Screenshots

- [Deployment dashboard](screenshots/dashboard.png)
- [Service running](screenshots/running.png)
- [Test results](screenshots/test.png)
