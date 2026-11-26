# Day 14 Lab — Mission Answers

## Part 1: Localhost vs Production

### Exercise 1.1: Anti-patterns trong `01-localhost-vs-production/develop/app.py`

1. **Hardcode secrets trong source code** (dòng 17–18): `OPENAI_API_KEY = "sk-hardcoded-fake-key-never-do-this"` và `DATABASE_URL = "postgresql://admin:password123@localhost:5432/mydb"`. Nếu push lên GitHub (đặc biệt repo public), key và mật khẩu bị lộ ngay lập tức.
2. **In secret và debug ra stdout bằng `print()`** (dòng 33–34, 38): `print(f"[DEBUG] Using key: {OPENAI_API_KEY}")` vừa làm lộ API key vào log hệ thống, vừa không có định dạng cấu trúc (timestamp, log level, JSON) để log aggregator tìm kiếm/lọc.
3. **Không có config management / hardcode tham số vận hành** (dòng 21–22): `DEBUG = True`, `MAX_TOKENS = 500` cố định trong code, không thể thay đổi giữa dev/staging/production mà không sửa code và build lại.
4. **Không có health check (`/health`) và readiness (`/ready`) endpoint** (dòng 42–43): Nền tảng cloud hoặc load balancer không thể biết container còn sống hay đã sẵn sàng nhận traffic để tự restart hoặc điều hướng.
5. **Bind `localhost` và cố định port `8000` kèm `reload=True`** (dòng 49–54): `host="localhost"` chỉ lắng nghe loopback nên bên ngoài container không truy cập được; `port=8000` cứng không đọc biến `PORT` do Railway/Render cấp; `reload=True` tốn tài nguyên và gây mất ổn định trên production.
6. **Không xử lý graceful shutdown**: Khi container nhận `SIGTERM`, process bị ngắt đột ngột khiến các request đang xử lý (in-flight) bị lỗi giữa chừng.

> *Ví dụ anti-pattern đã được sửa trong `production/app.py`*: `develop/app.py` dòng 49–54 hardcode `host="localhost"`, `port=8000`, `reload=True` → `production/app.py` dòng 194–199 đọc `settings.host` (`0.0.0.0`), `settings.port` (từ env `PORT`), `reload=settings.debug`, đồng thời bổ sung `lifespan` (dòng 40–67), `/health` (dòng 135–149), `/ready` (dòng 152–161) và JSON logging (dòng 28–31).

### Exercise 1.2: Kết quả chạy bản `develop`

```bash
curl -X POST "http://localhost:8000/ask?question=Hello"
```

Kết quả thực tế (HTTP 200):

```json
{"answer":"Đây là câu trả lời từ AI agent (mock). Trong production, đây sẽ là response từ OpenAI/Anthropic."}
```

### Exercise 1.3: Bảng so sánh `develop` vs `production`

| Feature | Develop | Production | Tại sao quan trọng? |
|---|---|---|---|
| **Config & Secrets** | Hardcode trực tiếp trong code (`OPENAI_API_KEY`, `DATABASE_URL`, `PORT=8000`, `DEBUG=True`) | Đọc từ biến môi trường qua `config.py` (`Settings`, `os.getenv`), không commit secret | Tuân thủ 12-Factor App: cùng một artifact/image chạy được trên dev, staging, production; tránh rò rỉ secret qua Git và xoay vòng key không cần sửa code. |
| **Health check** | Không có `/health` hay `/ready` | Có `GET /health` (liveness) và `GET /ready` (readiness trả 503 khi chưa sẵn sàng) | Cloud orchestrator dùng `/health` để tự restart container treo và dùng `/ready` để load balancer chỉ gửi traffic tới instance đã sẵn sàng. |
| **Logging** | Dùng `print()` dạng text thuần, thậm chí in cả `OPENAI_API_KEY` | Structured JSON logging (`logging` với format JSON), không log secret | Log JSON dễ parse, tìm kiếm, lọc và gom nhóm trên Datadog/Loki/Cloud Logging; tránh rò rỉ thông tin nhạy cảm. |
| **Shutdown** | Tắt đột ngột khi process dừng | Graceful shutdown với `lifespan` và bắt `SIGTERM`, hạ `is_ready = False` trước khi thoát | Không cắt ngang request đang xử lý, đóng kết nối DB/Redis gọn gàng, giúp zero-downtime deployment. |
| **Network binding & CORS** | `host="localhost"`, `reload=True`, không cấu hình CORS | `host="0.0.0.0"`, đọc `PORT` từ env, `reload` tắt ở prod, CORS giới hạn `allowed_origins` | Trong container phải lắng nghe `0.0.0.0` và cổng platform cấp; tắt `reload` để ổn định hiệu năng; giới hạn CORS tăng bảo mật. |

---

## Part 2: Docker Containerization

### Exercise 2.1: Trả lời câu hỏi về `02-docker/develop/Dockerfile`

1. **Base image:** `python:3.11` (bản đầy đủ gồm OS Debian + bộ công cụ biên dịch + Python 3.11 runtime, kích thước lớn ~1 GB+).
2. **Working directory:** `/app` (`WORKDIR /app` — thư mục làm việc mặc định bên trong container chứa mã nguồn và chạy lệnh).
3. **Tại sao `COPY requirements.txt` đứng trước `COPY ... app.py`?** Để tận dụng **Docker layer cache**. Dependencies ít thay đổi hơn mã nguồn; khi chỉ sửa code `app.py`, Docker tái sử dụng cache của layer `RUN pip install -r requirements.txt` nên rebuild chỉ mất vài giây thay vì cài lại toàn bộ thư viện.
4. **Khác nhau giữa `CMD` và `ENTRYPOINT`:**
   - `ENTRYPOINT` định nghĩa tiến trình chính cố định luôn được thực thi khi container chạy (các đối số truyền thêm vào `docker run` sẽ nối vào sau `ENTRYPOINT`).
   - `CMD` cung cấp lệnh chạy mặc định (hoặc tham số mặc định cho `ENTRYPOINT`) và **có thể bị ghi đè hoàn toàn** khi truyền lệnh khác lúc `docker run <image> <command>`.

### Exercise 2.2: Kết quả build & chạy container `my-agent:develop`

Lệnh build từ gốc repo:

```bash
docker build -f 02-docker/develop/Dockerfile -t my-agent:develop .
docker run -d --rm -p 18000:8000 my-agent:develop
curl -sS -i -X POST "http://127.0.0.1:18000/ask?question=What%20is%20Docker?"
```

Kết quả thực tế:

```http
HTTP/1.1 200 OK
...
{"answer":"Container là cách đóng gói app để chạy ở mọi nơi. Build once, run anywhere!"}
```

### Exercise 2.3: So sánh kích thước image `develop` vs `production` (Multi-stage build)

- **Stage 1 (`builder`):** Dùng `python:3.11-slim`, cài đặt build tools (`gcc`, `libpq-dev`) và chạy `pip install --no-cache-dir --user -r requirements.txt` vào `/root/.local`.
- **Stage 2 (`runtime`):** Dùng `python:3.11-slim` sạch, tạo non-root user `appuser`, chỉ `COPY --from=builder` thư mục `/root/.local` sang `/home/appuser/.local` cùng mã nguồn, không mang theo `gcc`, `apt` cache hay build tools.
- **Tại sao image nhỏ hơn?** Loại bỏ hoàn toàn base image full Debian và toàn bộ compiler/headers của stage build, đồng thời giảm bề mặt tấn công (attack surface) khi chạy bằng user non-root.

**Số liệu đo thực tế bằng `docker images`:**
- `my-agent:develop`: **1.67 GB** (≈ 1,670 MB)
- `my-agent:advanced`: **240 MB**
- **Chênh lệch:** giảm **1,430 MB** (**≈ 85.6%** nhỏ hơn)

### Exercise 2.4: Docker Compose stack (`02-docker/production/docker-compose.yml`)

**Sơ đồ kiến trúc các service:**

```text
Client ──▶ Nginx (reverse proxy / LB, port 80)
               │
               ▼ (internal bridge network)
           Agent (FastAPI, port 8000, depends_on healthy)
             ├──▶ Redis (redis:7-alpine, port 6379 — session cache & rate limit)
             └──▶ Qdrant (qdrant:v1.9.0, port 6333 — vector DB cho RAG)
```

Các service giao tiếp với nhau qua mạng nội bộ Docker (`internal`, driver `bridge`) bằng tên service làm DNS (`redis:6379`, `qdrant:6333`, `agent:8000`); chỉ duy nhất Nginx mở cổng ra ngoài.

**Kết quả test thực tế qua Nginx** (do cổng 443 trên máy host đang bận nên map cổng Nginx sang `18080:80` bằng override tạm thời khi test):

```http
# GET /health
HTTP/1.1 200 OK
{"status":"ok","uptime_seconds":5.3,"version":"2.0.0","timestamp":"2026-11-26T06:45:41.864264"}

# POST /ask {"question": "Explain microservices"}
HTTP/1.1 200 OK
{"answer":"Tôi là AI agent được deploy lên cloud. Câu hỏi của bạn đã được nhận."}
```

---

## Part 3: Cloud Deployment

### Exercise 3.1 / 3.2: Deploy Agent Part 6 (`06-lab-complete/`) lên Cloud

- **Nền tảng chính:** Railway (Project `lab14` gồm service `lab14` chạy Docker image từ `06-lab-complete/Dockerfile` + service `Redis`)
- **Public URL:** https://lab14-production-ff72153b.up.railway.app (chi tiết lệnh test & biến môi trường: [DEPLOYMENT.md](DEPLOYMENT.md))
- **Screenshots:**
  - [Dashboard](screenshots/dashboard.png)
  - [Service Running](screenshots/running.png)
  - [Test Results](screenshots/test.png)

### So sánh `railway.toml` và `render.yaml`

| Tiêu chí | `railway.toml` (Railway) | `render.yaml` (Render Blueprint) | Lý do khác biệt |
|---|---|---|---|
| **Định dạng & phạm vi** | TOML — cấu hình build & deploy cho **1 service** riêng lẻ (`[build]`, `[deploy]`). | YAML — mô tả **toàn bộ hạ tầng dạng Blueprint (IaC)** gồm nhiều service (`web`, `redis`, `database`, `disk`...) trong cùng một file. | Railway quản lý đa service theo Project trên UI/CLI và tự nối biến giữa các service; Render Blueprint thiết kế để khai báo toàn bộ stack từ Git. |
| **Khai báo biến môi trường & secret** | Không khai báo env vars/secret trong `railway.toml`; đặt qua `railway variables set` hoặc Railway Dashboard. | Khai báo trực tiếp khối `envVars:` trong file, hỗ trợ `generateValue: true` (tự sinh secret) và `sync: false` (nhập tay trên dashboard, không commit giá trị thật). | Render tách rõ cấu hình công khai và secret placeholder ngay trong IaC; Railway tách hoàn toàn cấu hình runtime env khỏi file config code. |
| **Build & Healthcheck** | `builder = "DOCKERFILE"`, `healthcheckPath = "/health"`, có `restartPolicyType` & `restartPolicyMaxRetries`. | `runtime: docker` (hoặc `python`), `healthCheckPath: /health`, khai báo thêm `region`, `plan`, `autoDeploy`. | Render quản lý cả tier/region/scaling ngay trong Blueprint, còn Railway trừu tượng hóa tài nguyên theo usage-based billing. |

### Exercise 3.3: Phân tích CI/CD Pipeline của GCP Cloud Run (`cloudbuild.yaml` & `service.yaml`)

Khi có commit đẩy lên nhánh `main`, Google Cloud Build thực thi tự động 4 bước tuần tự theo `cloudbuild.yaml`: (1) chạy unit test bằng `pytest` trong container `python:3.11-slim` (`id: test`); (2) build Docker image gắn 2 tag `$COMMIT_SHA` và `latest` có tận dụng `--cache-from` (`id: build`); (3) đẩy toàn bộ tag image lên Container Registry `gcr.io/$PROJECT_ID/ai-agent` (`id: push`); và (4) deploy revision mới lên Cloud Run managed ở `asia-southeast1` với tài nguyên `512Mi RAM / 1 CPU`, scale `1–10` instance (tránh cold start) và nạp secret từ Secret Manager (`--set-secrets`). File `service.yaml` (Knative Service IaC) mô tả trạng thái mong muốn tương ứng, bổ sung `containerConcurrency: 80`, `secretKeyRef` cho `OPENAI_API_KEY`/`AGENT_API_KEY`, cùng hai probe là `livenessProbe` (`/health`) và `startupProbe` (`/ready`).

---

## Part 4: API Security

### Exercise 4.1: API Key Authentication (`04-api-gateway/develop/`)

- API key được kiểm tra trong dependency `verify_api_key` dùng `APIKeyHeader(name="X-API-Key", auto_error=False)` và so sánh với biến môi trường `AGENT_API_KEY`, inject vào `/ask` qua `Depends(verify_api_key)`.
- Nếu thiếu key → trả `401 Unauthorized`; nếu sai key → trả `403 Forbidden` (ở Part 6 chuẩn hóa cả thiếu và sai về `401`).
- **Rotate key:** Không sửa code; chỉ tạo key mới, cập nhật biến môi trường `AGENT_API_KEY` trên nền tảng cloud (hoặc hỗ trợ danh sách nhiều key hợp lệ trong giai đoạn chuyển tiếp), phát cho client rồi thu hồi key cũ.

**Output `curl -i` thực tế (bản develop, `AGENT_API_KEY=secret-key-123`):**

Không có key (`401`):
```http
HTTP/1.1 401 Unauthorized
date: Thu, 26 Nov 2026 06:47:25 GMT
server: uvicorn
content-length: 67
content-type: application/json

{"detail":"Missing API key. Include header: X-API-Key: <your-key>"}
```

Có key hợp lệ (`200`):
```http
HTTP/1.1 200 OK
date: Thu, 26 Nov 2026 06:47:25 GMT
server: uvicorn
content-length: 114
content-type: application/json

{"question":"Hello","answer":"Agent đang hoạt động tốt! (mock response) Hỏi thêm câu hỏi đi nhé."}
```

### Exercise 4.2 & 4.3: JWT Authentication & Rate Limiting (`04-api-gateway/production/`)

- **Thuật toán trong `rate_limiter.py`:** **Sliding Window Counter** (lưu `deque` các timestamp request theo `user_id`, xóa timestamp cũ hơn `now - 60s` trước khi đếm).
- **Giới hạn mặc định:** `student` (role `user`) = **10 requests/phút** (`rate_limiter_user`); `admin` = **100 requests/phút** (`rate_limiter_admin`).
- **Bypass/nâng hạn mức cho admin:** Trong `app.py` kiểm tra `role = user["role"]` từ payload JWT rồi chọn `rate_limiter_admin` (hoặc bỏ qua check nếu muốn bypass hoàn toàn).

**Output `curl -i` thực tế (lấy JWT từ `POST /auth/token` với `student/demo123`, đã che token):**

Request #1 với `Authorization: Bearer <REDACTED_JWT>` (`200`):
```http
HTTP/1.1 200 OK
date: Thu, 26 Nov 2026 06:47:25 GMT
server: uvicorn
content-length: 179
content-type: application/json
x-content-type-options: nosniff
x-frame-options: DENY
x-xss-protection: 1; mode=block
referrer-policy: strict-origin-when-cross-origin

{"question":"Test 1","answer":"Agent đang hoạt động tốt! (mock response) Hỏi thêm câu hỏi đi nhé.","usage":{"requests_remaining":9,"budget_remaining_usd":1.6e-05}}
```

Request #11 vượt giới hạn 10 req/phút (`429`):
```http
HTTP/1.1 429 Too Many Requests
date: Thu, 26 Nov 2026 06:47:27 GMT
server: uvicorn
x-ratelimit-limit: 10
x-ratelimit-remaining: 0
x-ratelimit-reset: 1795675707
retry-after: 59
content-length: 98
content-type: application/json
x-content-type-options: nosniff
x-frame-options: DENY
x-xss-protection: 1; mode=block
referrer-policy: strict-origin-when-cross-origin

{"detail":{"error":"Rate limit exceeded","limit":10,"window_seconds":60,"retry_after_seconds":59}}
```

### Exercise 4.4: Thiết kế Cost Guard

- **Tại sao cần cả Rate Limit và Cost Guard?** Rate limit chỉ giới hạn **tần suất (request/phút)**, không chặn được việc kẻ tấn công hoặc người dùng gửi các prompt cực dài/chạy liên tục cả ngày làm bùng nổ hóa đơn LLM. Cost Guard kiểm soát trực tiếp **chi phí tiền tệ (USD)** theo token đầu vào/đầu ra.
- **Cách triển khai với Redis (production-ready):**
  - Tạo key theo chu kỳ ngày hoặc tháng, ví dụ `cost:daily:<YYYY-MM-DD>` hoặc `budget:<user_id>:<YYYY-MM>`.
  - Trước khi gọi LLM (`check_budget()`): đọc tổng chi tiêu hiện tại từ Redis; nếu `spent >= BUDGET_USD` → chặn ngay bằng **HTTP 402 Payment Required**.
  - Sau khi gọi LLM (`record_cost()`): tính `cost = (input_tokens/1000)*PRICE_IN + (output_tokens/1000)*PRICE_OUT`, cập nhật nguyên tử bằng `INCRBYFLOAT` và đặt `EXPIRE` tự dọn key khi hết chu kỳ.

---

## Part 5: Scaling & Reliability

### Exercise 5.1–5.3: Health checks, Graceful shutdown & Stateless design

- **Liveness (`/health`) vs Readiness (`/ready`):**
  - `/health` kiểm tra process ứng dụng còn sống hay không (không phụ thuộc Redis/DB) → nếu fail, orchestrator **restart container**.
  - `/ready` kiểm tra ứng dụng đã sẵn sàng phục vụ traffic chưa (kết nối Redis `PING`, model đã nạp xong, chưa trong quá trình shutdown) → nếu trả `503`, load balancer **ngừng đẩy traffic** sang instance đó nhưng không restart vô ích.
- **Graceful shutdown (`SIGTERM`):** Khi nhận `SIGTERM`, server ngừng nhận kết nối mới, hạ trạng thái readiness, chờ các request đang chạy (in-flight) hoàn tất, đóng kết nối Redis/DB rồi mới thoát với exit code `0` — tránh rớt request khi rolling deploy.
- **Stateless design:** Lưu state (conversation history, rate limit counter, cost guard) trong **RAM** sẽ bị hỏng khi chạy nhiều instance sau load balancer (request 1 vào Agent 1, request 2 vào Agent 2 không thấy lịch sử) và mất sạch dữ liệu khi restart. Đưa state ra **Redis** giúp mọi instance đều đồng nhất và có thể scale ngang tự do.

### Exercise 5.4 & 5.5: Kết quả chạy stack 3 instances (`05-scaling-reliability/production/`)

Chạy bằng `docker compose -p k5-day14-scaling up -d --build --scale agent=3` và `python test_stateless.py`:

```text
Session ID: 10ff0d0e-8b42-4fac-a8fa-b53dac2f1c43

Request 1: [instance-b2febc]  Q: What is Docker?
Request 2: [instance-573b8d]  Q: Why do we need containers?
Request 3: [instance-241d06]  Q: What is Kubernetes?
Request 4: [instance-b2febc]  Q: How does load balancing work?
Request 5: [instance-573b8d]  Q: What is Redis used for?
------------------------------------------------------------
Total requests: 5
Instances used: {'instance-241d06', 'instance-573b8d', 'instance-b2febc'}
✅ All requests served despite different instances!

--- Conversation History ---
Total messages: 10
✅ Session history preserved across all instances via Redis!
```

**Giải thích:** Nginx phân phối 5 request tuần tự theo round-robin tới cả 3 instance (`instance-b2febc`, `instance-573b8d`, `instance-241d06`). Dù mỗi câu hỏi được xử lý bởi một container khác nhau, toàn bộ 10 message (5 câu hỏi + 5 câu trả lời) của session `10ff0d0e-8b42-4fac-a8fa-b53dac2f1c43` vẫn được lưu đầy đủ và truy xuất chính xác nhờ lưu tập trung trong Redis.

---

## Part 6: Kết quả `check_production_ready.py` (`06-lab-complete/`)

Chạy chế độ đầy đủ (có Docker) trong `06-lab-complete/`:

```text
================================================================
  📋 Checklist Deliverable
     ✅ Dockerfile (multi-stage, < 500 MB)
     ✅ docker-compose.yml (agent + redis)
     ✅ .dockerignore
     ✅ Health check endpoint (GET /health)
     ✅ Readiness endpoint (GET /ready)
     ✅ API Key authentication
     ✅ Rate limiting
     ✅ Cost guard
     ✅ Config từ environment variables
     ✅ Structured logging
     ✅ Graceful shutdown
     ✅ Public URL ready (Railway / Render config)
----------------------------------------------------------------
  Result: 12/12 tiêu chí đạt · 43/43 checks passed
  🎉 PASS 12/12 — PRODUCTION READY! Deploy nào!
================================================================
```

- Docker image size đo được bởi script: **56 MB** (< 500 MB).
- `docker stop` graceful shutdown: **exit code 0 trong 0.7s** (< 10s).

---

## AI Log

1. **Phân tích đề bài và cấu trúc nộp bài (Part 1–7):**
   - *Hỏi AI:* Phân tích yêu cầu đề bài Day 14 lớp K5, rubric chấm điểm và lộ trình thực hiện.
   - *Nhận được:* Bản tóm tắt đầy đủ các hạng mục cần làm, điểm khác biệt của lớp K5 (làm Part 6 ngay trong `06-lab-complete/`, dùng `-p` cho Docker Compose, deploy thẳng Part 6 ở CP6).
   - *Tự kiểm tra:* Đối chiếu trực tiếp lại từng mục với `README.md`, `CHECKPOINTS.md`, `RUBRIC.md`, `SUBMISSION.md` và `RULES.md`.
2. **Hoàn thiện mã nguồn Part 6 (`06-lab-complete/`):**
   - *Hỏi AI:* Hỗ trợ viết unit test (TDD) và cài đặt các module `config.py`, `redis_client.py`, `auth.py`, `rate_limiter.py`, `cost_guard.py`, `main.py`, `Dockerfile`, `docker-compose.yml`, `.dockerignore`, `.env.example`, `railway.toml`, `render.yaml`.
   - *Nhận được:* Bộ unit test `tests/test_agent.py` và mã nguồn hoàn chỉnh cho 12 tiêu chí (Redis sliding window sorted set, cost guard `INCRBYFLOAT`, JSON formatter, SIGTERM forwarding, multi-stage slim Dockerfile non-root).
   - *Tự sửa & kiểm tra:* Chạy `pytest 06-lab-complete/tests/test_agent.py` (7/7 pass) và chạy script chấm gốc `python 06-lab-complete/check_production_ready.py` (đầy đủ với Docker) xác nhận `PASS 12/12 · 43/43 checks passed`, kiểm tra lại từng dòng code để hiểu rõ cơ chế hoạt động.
3. **Thực nghiệm Part 1, 2, 4, 5 & Part 7 (Benchmark & Observability):**
   - *Hỏi AI:* Hỗ trợ chạy kịch bản thực nghiệm, thêm metric `agent_question_length_chars`, bổ sung 2 mục `KNOWLEDGE_BASE` cho `security-02` và `scaling-03`, viết workflow `.github/workflows/eval.yml`, và tự động hóa thu thập số liệu JSON/CSV + ảnh chụp Grafana/Jaeger/Prometheus.
   - *Nhận được:* Lệnh chạy thực nghiệm và cấu trúc báo cáo.
   - *Tự kiểm tra:* Toàn bộ số đo (image size, curl 401/200/429, stateless 3 instances, load test JSON, eval 23/23 PASS, Locust CSV, PromQL, trace Jaeger & alert Prometheus) đều được chạy trực tiếp trên máy thật và đối chiếu khớp với file JSON/CSV trong repo.
4. **Xây dựng Web Demo & Monitor trên Vercel (`demo-web/`) và endpoint `/admin/*`:**
   - *Hỏi AI:* Tạo trang web demo 2 màn hình (Live Demo + Monitor quản lý JSON logs) deploy lên Vercel kết nối với backend Railway.
   - *Nhận được:* Backend bổ sung Redis log store + `/admin/logs`, `/admin/stats`, `/admin/reset-limits` kèm unit test, và frontend Vite/React + Vercel Serverless Proxy trong `demo-web/`.
   - *Tự kiểm tra:* Chạy lại `pytest` (8/8 pass), `check_production_ready.py` đầy đủ với Docker xác nhận vẫn đạt `PASS 12/12 · 43/43 checks`, chạy `npm test` (4/4 pass) + `npm run build` và kiểm thử trực tiếp trên `https://day14-agent-demo.vercel.app`.
