# Benchmark & Observability Report — Day 14

> Mọi con số dưới đây được trích xuất trực tiếp từ các file JSON trong `reports/`, file CSV trong `benchmark-results/` và ảnh chụp thực tế trong `screenshots/`.

**Họ tên:** Nguyen Minh Phuong (MSSV: 2A202603997)  
**Ngày chạy:** 2026-11-26  
**Môi trường:** Linux 6.17.0-40-generic, 18 CPU threads / 15 GiB RAM, Python 3.12.3, Docker 29.5.2 & Docker Compose v5.1.1

---

## 1. SLO của agent

| SLI | SLO | Lý do chọn ngưỡng này |
|---|---|---|
| p95 latency `/ask` | `< 500 ms` | Với trải nghiệm chat tương tác, 95% người dùng cần nhận phản hồi trong nửa giây; ngưỡng 500ms khớp mặc định của `load_test.py` và lỏng hơn mức bình thường (~215–230ms) để tránh báo động giả nhưng đủ chặt để phát hiện bão hòa hoặc tail latency lan rộng. |
| Error rate `/ask` | `< 2.0 %` | Mock LLM có tỉ lệ lỗi upstream nền ~1%; đặt SLO < 2% (error budget 2%) cho phép chịu được lỗi ngắn hạn của upstream nhưng sẽ báo động khi lỗi hệ thống tăng bất thường (alert đặt ở > 5% trong 1 phút). |
| Accuracy trên golden dataset | `≥ 85 %` (mục tiêu sau sửa KB: `100 %`) | Đảm bảo chất lượng trả lời không giảm sút khi thay đổi prompt/model/retrieval; mọi PR không đạt ngưỡng hoặc có regression so với baseline sẽ bị chặn merge ở CI. |

---

## 2. Benchmark hiệu năng (develop, `load_test.py`)

### 2.1 Concurrency vs latency (agent v2)

Nguồn dữ liệu: `reports/load_v2_c1.json`, `reports/load_v2_c10.json`, `reports/load_v2_c50.json`, `reports/load_v2_c100.json` (`--requests 300`).

| Concurrency | RPS | p50 (ms) | p95 (ms) | p99 (ms) | Error rate | SLO |
|---|---|---|---|---|---|---|
| 1 | 4.12 | 188.3 | 220.4 | 1692.8 | 0.67% (2/300) | PASS |
| 10 | 40.07 | 184.7 | 214.6 | 1664.3 | 1.00% (3/300) | PASS |
| 50 | 111.24 | 194.4 | 230.2 | 1706.0 | 0.67% (2/300) | PASS |
| 100 | 75.35 | 273.2 | 2184.0 | 2357.4 | 1.33% (4/300) | FAIL |

**Nhận xét:** RPS **không tăng tuyến tính** theo concurrency. Từ concurrency 1 → 10, RPS tăng gần tuyến tính (~4.12 → 40.07 req/s, ~9.7x) vì tải còn thấp hơn năng lực event loop của 1 process uvicorn. Lên concurrency 50, RPS chỉ tăng còn ~2.8x (111.24 req/s) do bắt đầu xuất hiện chi phí xếp hàng/chuyển ngữ cảnh và các request slow chiếm slot. Đến concurrency 100, hệ thống bị **bão hòa (saturation)**: hàng đợi phình to làm p50 tăng lên 273.2ms, p95 nhảy vọt từ 230.2ms lên **2184.0ms** (vi phạm SLO ≤ 500ms) và throughput thậm chí **giảm ngược** xuống 75.35 req/s.

### 2.2 Tail latency

Nguồn dữ liệu: `reports/load_v2_slow_0.json`, `reports/load_v2_slow_0.03.json`, `reports/load_v2_slow_0.1.json` (`--requests 300 --concurrency 20`).

| `MOCK_SLOW_RATE` | avg (ms) | p95 (ms) | p99 (ms) |
|---|---|---|---|
| 0 | 188.1 | 214.6 | 219.0 |
| 0.03 (mặc định) | 238.2 | 219.0 | 1687.0 |
| 0.1 | 313.3 | 1677.6 | 1702.0 |

**Nhận xét:** **p99** (và **p95** khi tỉ lệ request chậm vượt 5%) nhạy nhất với tail latency:
- Khi `MOCK_SLOW_RATE` tăng từ `0` lên `0.03` (3% request chậm), `avg` chỉ nhích nhẹ +50.1ms (188.1 → 238.2ms) và `p95` gần như không đổi (219.0ms), nhưng `p99` đã tăng gấp **7.7 lần** lên **1687.0ms**.
- Khi `MOCK_SLOW_RATE = 0.1` (10% request chậm > ngưỡng 5%), cả `p95` cũng bật vọt lên **1677.6ms** (vi phạm SLO), trong khi `avg` chỉ là **313.3ms** (vẫn trông có vẻ "ổn" dưới 500ms).
- Do đó **SLO không nên đặt theo average** vì trung bình cộng bị kéo xuống bởi đa số request nhanh và che giấu hoàn toàn trải nghiệm tệ của nhóm người dùng ở đuôi phân phối (tail latency).

---

## 3. Benchmark chất lượng (develop, `eval/run_eval.py`)

Nguồn dữ liệu: `reports/eval_v1.json`, `reports/eval_v2.json`, `reports/eval_v2_fixed.json` (golden dataset 23 câu hỏi).

| Chỉ số | Agent v1 | Agent v2 | Agent v2 (sau khi sửa KB) |
|---|---|---|---|
| Accuracy | 4.3% (1/23) | 91.3% (21/23) | 100.0% (23/23) |
| Avg tokens / câu | 58.0 | 109.1 | 113.8 |
| Tổng cost (USD) | $0.000417 | $0.000762 | $0.000792 |
| Cost / câu đúng (USD) | $0.00041715 | $0.00003627 | $0.00003443 |
| Quality gate | FAIL | PASS (≥ 80%, 0 regression) | PASS (≥ 100%, 0 regression) |

**Những câu v2 trả lời sai ban đầu và cách sửa:**

| ID | Keyword bị thiếu | Đã sửa gì |
|---|---|---|
| `security-02` | `token`, `hết hạn`, `chữ ký` | Thêm entry từ khóa `["jwt"]` vào `KNOWLEDGE_BASE` trong `develop/utils/mock_llm.py` (và đồng bộ sang `production/utils/mock_llm.py`) giải thích JWT là token có chữ ký số, chứa thông tin user và thời điểm hết hạn, khác với API key cố định. |
| `scaling-03` | `cpu`, `memory`, `custom metrics` | Thêm entry từ khóa `["hpa", "kubernetes", "autoscal"]` vào `KNOWLEDGE_BASE` giải thích Kubernetes HPA tự động scale pod theo CPU, memory hoặc custom metrics (RPS, độ dài hàng đợi). |

**Quality gate trong CI (Exercise 7.3):**
- Script `eval/run_eval.py` trả về **exit code `0`** khi đạt `--min-accuracy` và không có câu nào bị regression so với `--baseline`, ngược lại trả **exit code `1`**.
- Đã cấu hình workflow GitHub Actions tại [`.github/workflows/eval.yml`](.github/workflows/eval.yml): mỗi khi có Pull Request, CI tự bật agent v2 ở chế độ `MOCK_ERROR_RATE=0` và chạy `python eval/run_eval.py --url http://localhost:8002 --min-accuracy 0.85`. Nếu accuracy tụt xuống dưới 85% (hoặc regression so với baseline), exit code `1` sẽ đánh fail job và chặn merge PR.

**Nhận xét về trade-off chất lượng / chi phí / latency giữa v1 và v2:**
- **Chất lượng:** v2 (có RAG retrieval) tăng accuracy từ **4.3% → 91.3%** (và **100.0%** sau khi bổ sung KB) mà không có câu nào bị regression.
- **Chi phí:** v2 tốn gấp ~1.9× số token mỗi câu (`109.1` vs `58.0`) và tổng cost tăng ~1.83× (`$0.000762` vs `$0.000417`) do phải đưa context vào prompt. Tuy nhiên xét theo **cost / câu trả lời đúng**, v2 rẻ hơn v1 tới **~11.5 lần** (`$0.00003627` vs `$0.00041715`), và sau sửa KB còn rẻ hơn **~12.1 lần** (`$0.00003443`).
- **Latency:** v2 chậm hơn v1 khoảng ~20–26ms ở mức p50/p95 thông thường (`p95`: 213.8ms vs 187.8ms giữa `eval_v2` và `eval_v1`) do bước `search_knowledge_base` (~20ms). *(Lưu ý: `eval_v2_fixed` có `p95 = 1529.4ms` chỉ vì mẫu eval nhỏ 23 câu gặp ngẫu nhiên 2 câu trúng `MOCK_SLOW_RATE=3%` — minh họa rõ lý do không dùng bộ eval nhỏ để kết luận latency mà phải đo bằng load test).*

---

## 4. Observability stack (production)

### 4.1 Screenshot & Trả lời Exercise 7.4

- [x] Dashboard Grafana khi đang có tải (thấy rõ 4 Golden Signals, Latency, LLM, Instances): [screenshots/grafana-dashboard.png](screenshots/grafana-dashboard.png)
- [x] Một trace chậm trong Jaeger (thấy rõ span `chat mock-llm-small` chiếm 1.7s): [screenshots/jaeger-slow-trace.png](screenshots/jaeger-slow-trace.png)
- [x] Một trace lỗi trong Jaeger (mã 503, dấu lỗi trên span `chat mock-llm-small`): [screenshots/jaeger-error-trace.png](screenshots/jaeger-error-trace.png)
- [x] Trang Alerts của Prometheus với **3 alert đang FIRING** (và 1 alert PENDING): [screenshots/prometheus-alert-firing.png](screenshots/prometheus-alert-firing.png)

**Trả lời 4 câu hỏi Exercise 7.4 (chạy 2 replicas dưới tải 30 users):**
1. **p95 và avg đang là bao nhiêu? Khoảng cách nói lên điều gì?**  
   Đo trực tiếp từ Prometheus lúc đang có tải (trùng khớp với Grafana): **`p95 = 290.5 ms`** (Grafana hiển thị `290.35 ms`), **`avg = 224.0 ms`** (và trên biểu đồ đường, `p99` nhảy lên `~1.8s`). Khoảng cách giữa `avg` (~224ms) với `p95`/`p99` (~290ms / ~1800ms) cho thấy phân phối latency bị lệch phải (right-skewed) do có nhóm request bị tail latency kéo dài.
2. **Panel "Requests/s theo instance": Nginx có chia đều traffic cho 2 instance không?**  
   **Có.** Prometheus ghi nhận `10.200.2.4:8000` đạt **5.75 req/s** và `10.200.2.5:8000` đạt **5.80 req/s** (tỉ lệ gần như 50/50 nhờ cơ chế round-robin của Nginx upstream).
3. **Vì sao input tokens/s lớn hơn output tokens/s?**  
   Prometheus đo được **input = 889.9 tokens/s** so với **output = 463.9 tokens/s** (~1.92 lần). Nguyên nhân là với agent v2 (RAG), mỗi request gửi vào LLM phải chứa `SYSTEM_PROMPT` + đoạn tài liệu `context` tìm được từ knowledge base + câu hỏi người dùng, trong khi câu trả lời đầu ra ngắn gọn hơn nhiều.
4. **`curl http://localhost:8080/metrics` trả về gì? Vì sao?**  
   Trả về **HTTP `404 Not Found`**. Trong `nginx/nginx.conf`, block `location = /metrics { return 404; }` cố tình chặn truy cập từ bên ngoài vì `/metrics` chỉ dành cho Prometheus scrape trong mạng Docker nội bộ (`obs_net`); để lộ `/metrics` ra Internet sẽ làm rò rỉ thông tin nhạy cảm về route, lưu lượng, chi phí và kiến trúc hệ thống.

### 4.2 Thí nghiệm "phá hệ thống"

Unit test alert rules (`promtool test rules /p/alert_rules_test.yml`): **SUCCESS**.

Thực nghiệm chạy trên stack 2 replicas với 35 Locust users, ghi nhận thời gian thực tế từ Prometheus `/api/v1/alerts`:

| # | Thay đổi | Alert nào firing | Thời gian từ lúc đổi → firing | Panel nào phản ánh rõ nhất |
|---|---|---|---|---|
| A | `MOCK_ERROR_RATE=0.25` (≥ 0.2) | **`AgentHighErrorRate`** (`for: 1m`, ngưỡng > 5%) | **84.2 giây** | Golden Signals *Error rate* chuyển đỏ; *Requests/s theo status code* & *LLM calls theo kết quả* hiện nhánh 503/error tăng mạnh. |
| B | `MOCK_SLOW_RATE=0.35` (≥ 0.3) | **`AgentHighLatencyP95`** (`for: 2m`, ngưỡng > 1s) | **139.3 giây** | Golden Signals *Latency p95* chuyển đỏ (> 1s); biểu đồ *Latency /ask — p50/p95/p99* có đường p95 vượt ngưỡng đỏ 1s. |
| C | `LLM_MODEL=mock-llm-large` | `LLMCostBurnRateHigh` (`for: 2m`, dùng cửa sổ `[5m]` > $2/h) | Ở trạng thái **`PENDING`** tại thời điểm chụp ảnh (t = 139.3s, sau ~2m nữa sẽ chuyển `FIRING`) | *Cost burn rate (USD/giờ)* tăng ~16× và *LLM latency p95 theo model* tăng ~2.5× (chuyển sang series `mock-llm-large`). |
| D | `docker pause` 1 instance agent (`c590a60a6b4d`) | **`AgentInstanceDown`** (`for: 30s`, `up == 0`) | **40.0 giây** (từ lúc `docker pause` tới lúc firing) | *Instances up* giảm từ 2 xuống 1; *Requests/s theo instance* rớt nhánh của container bị pause. *(Các lỗi 504 timeout ở Nginx không xuất hiện trong error rate của agent vì request chưa kịp được agent trả về).* |
| E | `AGENT_VERSION=v1` | **Không có alert nào firing** | N/A (không firing) | *Retrieval hit ratio (agent v2)* mất dữ liệu / về 0, *Tokens/s* giảm gần một nửa, bảng *Phiên bản đang chạy* đổi sang `v1`. |

**Thí nghiệm E không làm alert nào firing. Phát hiện loại sự cố này trong production bằng cách nào?**  
Các alert hạ tầng (4 Golden Signals) chỉ đo được dịch vụ có *sống, nhanh và không lỗi HTTP 5xx* hay không — khi hạ cấp xuống `v1`, agent vẫn trả `HTTP 200` thậm chí nhanh hơn và rẻ hơn, nhưng chất lượng câu trả lời tụt từ 100% xuống 4.3%. Để phát hiện lỗi chất lượng trong production cần kết hợp:
1. **CI/CD Quality Gate:** Chạy `eval/run_eval.py` trên golden dataset so với baseline trước mỗi lần merge/deploy (chặn deploy nếu accuracy giảm hoặc có regression).
2. **Online evaluation & user feedback:** Chạy đánh giá định kỳ trên mẫu traffic thật (LLM-as-a-judge / semantic similarity) và theo dõi tín hiệu người dùng (thumbs up/down, retry rate).
3. **Alert trên metric đặc thù của RAG/Agent:** Đặt alert khi `retrieval_hit_ratio` tụt đột ngột, tỉ lệ trả lời fallback/generic tăng, hoặc `agent_info{version=...}` thay đổi ngoài kế hoạch.

### 4.3 Debug bằng trace

Trace chậm nhất tìm được từ log JSON và mở trực tiếp trong Jaeger ([screenshots/jaeger-slow-trace.png](screenshots/jaeger-slow-trace.png)):

- **`trace_id`:** `ae1a52b457ed76e5dea0d6eaed30ea16`
- **Tổng thời gian (`POST /ask`):** `1711.2 ms` (hiển thị `1.7s` trên Jaeger)
- **Span chiếm nhiều thời gian nhất:** `chat mock-llm-small` (`1689.7 ms`, chiếm **98.7%** tổng thời gian request; trong khi bước `agent.retrieve_context` chỉ mất `20.3 ms` ≈ 1.2%). Điều này chứng minh nút thắt nằm ở lời gọi LLM upstream chứ không phải logic xử lý hay retrieval của ứng dụng.
- **Dòng log JSON tương ứng** (trích từ `docker compose -p k5-day14-observability logs agent | grep ae1a52b457ed76e5dea0d6eaed30ea16`):

```json
{"ts": "2026-11-26T07:03:52.032993+00:00", "level": "INFO", "service": "observable-agent", "instance": "fa608f3e7012", "event": "llm_call", "trace_id": "ae1a52b457ed76e5dea0d6eaed30ea16", "span_id": "315f243333b7f6be", "request_id": "9ed327d9228b", "model": "mock-llm-small", "agent_version": "v2", "input_tokens": 83, "output_tokens": 44, "cost_usd": 3.9e-05, "llm_ms": 1689.7}
{"ts": "2026-11-26T07:03:52.033311+00:00", "level": "INFO", "service": "observable-agent", "instance": "fa608f3e7012", "event": "http_request", "trace_id": "ae1a52b457ed76e5dea0d6eaed30ea16", "span_id": "315f243333b7f6be", "request_id": "9ed327d9228b", "method": "POST", "route": "/ask", "status": 200, "ms": 1711.2}
```

*(Trace lỗi đối chiếu trong [screenshots/jaeger-error-trace.png](screenshots/jaeger-error-trace.png): `trace_id = c741a1d2c7440ae67abf1bf2d4b2b08f`, sự kiện `llm_error`: `"Upstream LLM error: 503 Service Unavailable (mock)"` tại span `chat mock-llm-small` mất `82.4 ms`).*

---

## 5. Benchmark scaling (production, Locust headless, 100 users, 2 phút)

Nguồn dữ liệu: `benchmark-results/scale_1_stats.csv` và `benchmark-results/scale_3_stats.csv` (dòng `POST /ask`; trong ngoặc là dòng `Aggregated` gồm cả `GET /health`).

| Số instance | RPS | p50 (ms) | p95 (ms) | p99 (ms) | Failures |
|---|---|---|---|---|---|
| 1 | 59.54 (Agg: 65.73) | 190 | 220 | 1700 | 78 / 7,091 (1.10%) |
| 3 | 60.20 (Agg: 66.30) | 190 | 220 | 1700 | 69 / 7,168 (0.96%) |

**Giải thích kết quả:** Scale từ 1 lên 3 instance **không làm giảm p50/p95/p99** (giữ nguyên `190 / 220 / 1700 ms`) và RPS chỉ nhích nhẹ từ `59.54` lên `60.20 req/s`. Lý do là:
1. **Nút thắt nằm ở upstream LLM (I/O-bound):** Phần lớn thời gian xử lý (~98%) là chờ phản hồi bất đồng bộ từ LLM (`asyncio.sleep` mô phỏng network call). Vì FastAPI/uvicorn chạy bất đồng bộ (async), chỉ 1 instance đã đủ sức giữ hàng trăm kết nối chờ I/O cùng lúc mà chưa chạm giới hạn CPU 0.5 core.
2. **Tải bị giới hạn bởi số user Locust & think time:** Với 100 virtual users có thời gian nghỉ giữa các request, tốc độ sinh tải tối đa chỉ khoảng ~60 req/s. Khi chưa vượt ngưỡng CPU/event-loop của 1 instance, thêm instance chỉ giúp **tăng tính sẵn sàng (high availability / failover)** và **dự phòng cho tải lớn hơn nhiều**, chứ không làm mỗi lời gọi LLM tự nhiên chạy nhanh hơn — muốn giảm p95 phải tối ưu LLM (chọn model nhanh hơn, streaming, caching câu trả lời lặp lại hoặc rút gọn prompt).

---

## 6. Kết luận

- **3 điều học được về benchmark & observability:**
  1. **Đo bằng phân vị (p95/p99) và cost/câu đúng thay vì số trung bình:** Average che giấu tail latency của người dùng kém may mắn nhất; còn so sánh chất lượng giữa các phiên bản RAG cần nhìn cả accuracy, regression và cost trên mỗi câu trả lời đúng.
  2. **Kết hợp đủ 3 trụ cột Metrics – Traces – Logs:** Metrics (Prometheus/Grafana) phát hiện *có bất thường*, Traces (OpenTelemetry/Jaeger) khoanh vùng *bước nào chậm/lỗi*, và JSON Logs gắn `trace_id` cung cấp *ngữ cảnh chi tiết* để sửa lỗi nhanh.
  3. **Observability hạ tầng không thay thế được đánh giá chất lượng AI:** Một lỗi cấu hình như hạ cấp `v2 → v1` vẫn cho dashboard xanh toàn bộ; phải có eval golden dataset trong CI và giám sát chất lượng đầu ra.
- **Nếu đưa agent lên production thật, cần thêm metric / alert:**
  - **Nginx / Load Balancer metrics** (tỉ lệ 502/504, upstream connect timeout) và **synthetic probe từ bên ngoài** để bắt các lỗi xảy ra trước khi request kịp tới agent.
  - **Redis & Rate-limit/Budget metrics** (`rate_limit_rejected_total`, `cost_guard_rejected_total`, độ trễ Redis) để cảnh báo sớm khi bị spam hoặc sắp cạn ngân sách ngày.
  - **LLM Quality & Guardrail metrics** (retrieval empty rate, tỷ lệ fallback, điểm chấm online eval/user thumbs-down rate) để phát hiện suy giảm chất lượng câu trả lời trong thời gian thực.
