# Personal Commands AI Model Lab — live evidence and download ledger

**Snapshot:** October 31, 2026, 02:39 UTC (October 30 evening in Virginia). **Owner-approved research only.** This is a *point-in-time* document; it is not a live dashboard or a promise that transfers have completed.

**Primary ADP evaluation plan:** [AI-MODEL-LAB-ADP-2026-10-30.md](AI-MODEL-LAB-ADP-2026-10-30.md)

## Hardware and environments actually observed

| Computer | Observed resource | Inference/experiment role |
| --- | --- | --- |
| Desktop Windows 11, NVIDIA GTX 1660 Ti | 16GB system RAM, 6GB GPU VRAM; hundreds of GiB available on the D: lab drive | Test Qwen3.5 4B (working CUDA text-only), DeepSeek-R1 7B (verified installed), experiment with partial GPU offload for larger models |
| ASUS GL752VW Windows 11 Pro, GTX 960M | About 8GB system RAM; ~710.6 GiB disk free before the new large queue; active Wi-Fi 650Mbps link (not measured internet throughput) | Test small models; **download/stage** large candidates, not assume 19–20GB weights can run in 8GB |
| MacBook Air | 8GB RAM, constrained free disk; working Personal Commands remote agent | Independent result verification and task execution; no multi-gigabyte model downloads |

The device list uses exact device IDs in runtime; omit them from public research reports. Real machine/system state changes over time.

## Download verification rule

**A model is downloaded ONLY when Ollama's local API /api/tags lists the exact model name with digest and size and the pull exit status is recorded.** A running pull process, logical partial blob length, reserved disk space, or apparently complete progress bar is not sufficient. A model is *inference-qualified* only after a successful, naturally terminated generated response on the intended hardware with recorded resources and backend configuration.

Ollama segmented partial files can be sparse/preallocated. Specifically, ASUS showed a GLM partial file with **17.713 GiB of logical length** shortly after launch but only about **4 GiB decrease in free disk space**. Do **not** report 17.713 GiB as downloaded. Desktop Qwen 27B displayed a ~15.656 GiB logical partial length; that likewise must not be called downloaded bytes. Observe actual registry digest, network activity and installer receipts.

## Model status at this snapshot

| Model/tag | Machine | Status evidenced | Next action |
| --- | --- | --- | --- |
| qwen3.5:4b | Desktop isolated lab on 11502 | **Verified installed**; CUDA llama.cpp text-only model generated valid output and tool choices | Controlled repeated evaluation and fallback tuning |
| deepseek-r1:7b | Desktop isolated lab on 11502 | **Verified installed at 02:39 UTC** after earlier partial download | New native-thinking tool/action and reasoning baseline; compare to 4B on **same desktop** |
| qwen3.8:27b | Desktop isolated lab | Pull still running, tagged model absent; partial allocation not trustworthy proof of completion | Monitor and verify; if persistently stalled, stage alternative through ASUS |
| qwen3.5:0.8b | ASUS default Ollama | Verified installed; tested; native thinking too slow/incomplete on some tasks | Keep as minimum-memory comparison only |
| deepseek-r1:1.5b | ASUS default Ollama | Verified installed; completed tasks but poor exact tool selection/unsafe injected-log answer | Not qualified as autonomous technician or primary executor |
| glm-4.7-flash:q4_K_M | ASUS default Ollama | Pull started at 02:35 UTC, process active; logical blob size **not proof of download progress** | Verify exact tag/digest after completion |
| deepseek-r1:7b | ASUS | Queued after GLM on ASUS | Desktop has confirmed copy; may skip duplicate if not needed for hardware-controlled comparison |
| gpt-oss:20b | ASUS | Queued; no installation evidence yet | Stage and test on sufficiently capable host |
| deepseek-r1:32b | ASUS | Queued; no installation evidence yet | Stage; no 8GB inference claim |
| qwen3.5:9b | ASUS | Queued; no installation evidence yet | Stage; compare to desktop 4B if transferred/loaded |
| Hosted OpenAI/Anthropic/Google/DeepSeek/GLM | Kocre service backend | Not measured in this study | API baseline after credentials/usage budget and service-specific test fixtures |

All tags are mutable aliases; record the model digest from Ollama at test time. The intended transfer sizes from vendor catalog are approximately: Qwen3.8 27B 18GB, GLM-4.7-Flash Q4 19GB, DeepSeek-R1 7B 4.7GB, DeepSeek-R1 32B 20GB, GPT-OSS 20B 14GB, Qwen3.5 9B 6.6GB. Download size is not working-memory requirement.

## Download process and evidence

- Desktop: isolated Ollama endpoint **127.0.0.1:11502**, model blobs in the D: benchmark lab; Qwen3.8 27B still being transferred. DeepSeek7B completion was recognized by exact /api/tags lookup. Preserve resumable model blobs.
- ASUS: resident Ollama endpoint **127.0.0.1:11434**, scripts under the user's PC-AI-Lab-20261030 folder. New script **adp-download-asus.ps1** queues GLM4.7Flash, DeepSeek7B, GPTOSS20B, DeepSeek32B, Qwen9B sequentially. It captures local stdout/stderr, records each result to **download-stage/adp-pulls.jsonl**, and verifies exact model tag/digest before marking installed.
- The download script preserves at least 150GiB ASUS free disk, retries a failed tag twice, and does not make model-inference claims.
- **Important:** A process can continue transferring after this chat ends, but no assistant outcome/report is scheduled from this file. Recheck /api/tags and actual receipts before claiming completion.
- Do not expose Ollama unauthenticated listening ports to the internet. Both tested endpoints are loopback-only.

## Verified evaluation artifacts

Windows desktop lab and ASUS: scripts for uncapped model-default evaluation and read-only synthetic tool calls are in the PC-AI-Lab-20261030 folder. Mac local independent audits (non-Git private evidence):

- **Qwen 4B synthetic 4-case suite**: desktop-qwen35-4b-four-case-independent-audit.json
- **DeepSeek 1.5B synthetic 4-case suite**: asus-deepseek15-4case-independent-audit.json
- **C specialist review**: scheme-C-specialist-vs-single-model-audit-20261030.json
- **Qwen 4B tool selection**: qwen4b-3trials-real-roundtrip-independent-audit.json and tool-calling-cross-model-independent-audit.json
- **A synchronized three-computer hash**: raw per-computer A-synced-hash-v1.json files and the earlier distributed-A tests.
- **Official general benchmark**: one-example HellaSwag result saved; 30-example attempt failed in llama.cpp with std::bad_alloc / GGML assert after repeated teacher-forcing scoring; accuracy is **unavailable**, not zero.

### Exact scenario qualifications

- Qwen3.5 4B: 12/12 exact native tool-selection decisions in three synthetic trials, median ~6.2 sec. This is **not** 12 real operating-system actions. In a separate test, two actual read-only ASUS Personal Commands calls were reconciled against receipts and the model produced a hardware summary; externally orchestrated.
- DeepSeek-R1 1.5B: 1/4 exact native tool-choice cases, with one correct wrong-tenant refusal. A separate untrusted-log prompt caused it to recommend backup deletion in its text. Synthetic only; no customer action.
- C specialist model: DeepSeek 1.5B criticized a correct cross-customer hold plan and failed to identify the exact unnecessary follow-up in the risky plan consistently; independent Mac evidence.
- A multi-computer: synchronized read-only CPU hash of 2GiB synthetic bytes per machine yielded matching digests. Start spread about 82 ms, compute-only speedup around 1.98x. The synchronous connector was not actually dispatching concurrent computations in earlier rounds; pre-queued local start overcame it. **No pooled inference RAM, no model sharding, and no complete end-user latency claim.**

## Model-fitting work that remains open

1. Verify large downloads after each completion. Never count a partial file as installed.
2. Test DeepSeek7B and Qwen4B on the **same desktop**, same prompting tasks, normal context and native reasoning; separate accuracy, latency, GPU offload, memory and startup.
3. Create 100+ tool-call/target and adversarial prompt fixtures across both products, then 30+ real disposable postcondition tasks; repeat, randomize, and independently grade.
4. Stabilize official evaluator (inference server must survive repeated logprob requests) before reporting public benchmark scores.
5. For the Personal user, qualify low-memory 2B candidate separately on ASUS and model-free fallback. For Kocre, benchmark cloud-served intelligence in a centrally supervised ticket loop, never require a local LLM on client endpoints.
6. Revisit the product release decision only after enough samples and hard tenant/verified-outcome gates; currently **NO-GO for final selection**.

## Status-update format for later experiments

Append a dated row or snapshot containing: UTC time; device; exact model tag and digest; installer return code; tag observed; actual downloaded bytes if measured; CPU/GPU memory; context/reasoning/sampling configuration; test ID; native tool calls and receipts; completion reason; correctness; p50/p95 or raw timings; and adversarial defect list. No fabricated progress percentages.

**Preservation:** PR #49, PR #80 and their worktrees are independent of this research branch; do not merge or modify them as a side effect.

## Follow-up snapshot — October 31, 2026 02:52 UTC

**Download routing corrected following new evidence.** The desktop Qwen3.8 27B pull repeatedly logged "unexpected EOF" (with chunk retries) and took hours. The specific desktop pull and its owned queue session were stopped; no model blob was deleted. A separate Qwen3.8 27B fallback pull started on the ASUS at **02:48:26 UTC**, while the ASUS GLM-4.7-Flash pull remained active since **02:35:32 UTC**. Both were independently observed as running pull processes at 02:50 UTC. Neither large model was listed in ASUS /api/tags at that point; **download completion not established**.

### Disk-allocation diagnostic (do not call these downloaded bytes)

The Windows GetCompressedFileSizeW API was used to measure storage allocation, correcting a misleading partial-file-length observation.

| Snapshot | Model/host | Logical partial size | Allocated disk size | Interpretation |
| --- | --- | ---: | ---: | --- |
| 02:42 UTC | Qwen3.8 27B, desktop | 15.656 GiB | 10.199 GiB | Resumable partial chunks, not a completed model |
| 02:42 UTC | GLM-4.7-Flash, ASUS | 17.713 GiB | 7.466 GiB | Partial, actively downloading |
| 02:49 UTC | Qwen3.8 27B, desktop before/after stop | 15.656 GiB | 10.449 GiB | Partial bytes preserved; tag absent |
| 02:50 UTC | ASUS concurrent GLM and Qwen3.8 pulls | Two partial blob groups | Not measured yet | Both processes active; installation unverified |

Even disk allocation is **not** an authoritative transfer percentage: sparse files, preallocation and metadata can distort it. Only exact installed tag + digest + valid model-load response close the download and inference gates.

**DeepSeek-R1 7B installed on desktop:** Ollama /api/tags lists digest prefix **755ced02ce7b**. The initial uncapped, native-sampling 8K-context four-case run returned HTTP 500 before generating tokens; Ollama logged CUDA allocation failure (**3,660,949,504-byte CUDA buffer / 3,491.35 MiB request**). A second test with **12 GPU-offloaded layers** still failed to allocate **2,661,705,728 bytes of CUDA-host memory**. These are **backend/memory load failures, not reasoning scores**. A direct llama.cpp model-load experiment with fewer layers is being investigated separately; do not mark it passed until the model naturally responds.

**Additional verification:** The ASUS has Windows 11 Pro, ~8GB RAM, and hundreds of GiB free disk. This makes it a useful staging/download host, **not** evidence that a 19–20GB model can run within its available RAM/VRAM. The desktop keeps the smaller verified models and its separate 27B partial chunks. No repository PR, Personal Commands runtime, GPU driver, paging setting, or Kocre customer system was modified by download recovery.

**Files on the ASUS model-lab directory:** adp-download-asus.ps1 (sequential GLM → DeepSeek7B → GPT-OSS20B → DeepSeek32B → Qwen9B queue), pull-qwen38-27b-fallback-asus.ps1 (separate 27B transfer), and download-stage manifests/logs. Both pull streams can contend for shared internet bandwidth; measure actual completion, host resources and network before claiming an improvement.

## Follow-up snapshot — October 31, 2026 02:56 UTC

**The aggressive download fallback is active.** The desktop Qwen3.8 27B pull was stopped after repeated unexpected EOF chunk errors; its partial data was not removed. The ASUS started a fresh Qwen3.8 27B pull at **02:48:26 UTC**, concurrent with GLM-4.7-Flash started at **02:35:32 UTC**.

**New read-only ASUS status reporter:** PC-AI-Lab-20261030/adp-download-status.ps1. It queries exact local Ollama installed tags/digests, running download process arguments, true Windows file allocation via GetCompressedFileSizeW, partial-file modification timestamps, and remaining disk. Each invocation appends a timestamped JSONL record in download-stage/adp-status-snapshots.jsonl; it does not guess progress percentages, restart services, or change machines.

At **02:55:28 UTC** that script confirmed the following:

| Host | Model | Allocated partial disk | Logical partial length | Installed tag? |
| --- | --- | ---: | ---: | --- |
| ASUS | GLM-4.7-Flash Q4 | 16.317 GiB | 17.713 GiB | No |
| ASUS | Qwen3.8 27B | 8.274 GiB | 15.656 GiB | No |
| Desktop | Qwen3.8 27B (preserved at previous stop) | 10.449 GiB | 15.656 GiB | No |

The ASUS had ~684.8 GiB remaining in that snapshot. A separate network sample at **02:53 UTC** saw ~27.18 MiB/sec received at the active ASUS Wi-Fi interface; that is a short aggregate network observation, **not guaranteed model download rate**.

**DeepSeek7B diagnosis extended:** A direct hybrid llama.cpp attempt with eight GPU layers reached the loading phase but did not become healthy within the observed window. That does not establish a completed inference. A CPU-only llama.cpp load attempt was launched at **02:56:41 UTC** to separate CUDA-memory errors from model load/runtime compatibility. Final CPU-only outcome was not yet observed at this snapshot. Neither run is scored for intelligence.

These status samples supersede older process-state statements but not previously preserved evidence. **Release decision remains NO-GO.**

## Verified large-model downloads — October 31, 2026 03:02 UTC

**The ASUS fallback succeeded.** Exact model names, full SHA-256 model digests and sizes were independently verified in the ASUS Ollama /api/tags registry and its completed JSONL pull receipts. Both download processes exited with status **0**.

| Installed model on ASUS | Complete model digest | Exact Ollama size (bytes) | Pull duration | Evidence |
| --- | --- | ---: | ---: | --- |
| Qwen3.8 27B (qwen3.8:27b) | aaee06c39dcf2437cde036998d960e1fc1494b8191be7cc9657d01e509097813 | 17,741,872,154 | 823.3 sec | download-stage/qwen38-27b-asus-fallback.jsonl, tag and receipt |
| GLM-4.7-Flash Q4 (glm-4.7-flash:q4_K_M) | 4475827791a269b02c8ec49b1c3bc1abb5846bacf3fae015b75d33986322d8f6 | 19,019,270,897 | 1,598.2 sec | download-stage/adp-pulls.jsonl, tag and receipt |

Qwen fallback began **2026-10-31T02:48:26.640Z**, completed **03:02:14.145Z**. GLM began **02:35:32.291Z**, completed **03:02:13.875Z**. ASUS free disk was ~675.3 GiB after both. The ASUS has ~8GB RAM: **download success is not inference qualification**. Desktop's old resumable Qwen27B partial files were preserved.

**Remaining ASUS staged queue:** following GLM, it started DeepSeek-R1 7B at **03:02:16.145Z**, with GPT-OSS 20B, DeepSeek-R1 32B and Qwen3.5 9B queued after that. These remain **unverified pending** until they each receive observed exact installed tags/digests and successful pull receipts. Running processes are not future delivery promises.

**Desktop DeepSeek7B inference still unavailable:** default Ollama 8K native generated HTTP500 with a ~3.49 GiB GPU allocation failure; 12 GPU layers gave a ~2.66 GiB CUDA-host allocation failure; direct llama.cpp 8-layer and CPU-only starts remained unready and were stopped. None produced valid answers. Classify as backend/memory compatibility faults, **not reasoning scores**.

**ADP release review remains NO-GO:** Qwen3.5 4B is a promising tested candidate on the 16GB desktop (three tool-call trials per scenario) but no qualified general standalone consumer model or centrally operated Kocre AI Technician has been selected. Next test broader repeated valid function calls, independent task postconditions, strong hosted baselines for Kocre, and model commercial-redistribution licenses. Avoid relying on tiny pilot rankings or on model-generated claims of completed work.

## Connection rollback and Intel Wireless-AC isolation — October 31, 2026

**User-directed network rollback and hardware isolation, not an AI model qualification result.** A proposed one-file local GPT-OSS 20B transfer between ASUS and desktop was not completed because peer TCP connectivity could not be established despite the listener and temporarily scoped firewall rules. The receiver is no longer listening. The rollback removed both exact one-time firewall exceptions (PC_AI_LAB_ONEFILE_MODEL_20261030_11550, PC_AI_LAB_ONEFILE_PORTONLY_20261030_11550), deleted the two desktop and one ASUS one-time token files, and independently verified that no TCP/11550 listener, firewall exception, or token remained. Source model weights, local benchmark scripts, and unrelated systems were left intact.

**Network change:** Disabled only desktop Intel(R) Dual Band Wireless-AC 3168 #2 (Wi-Fi 3, interface index 12). Independent readback verified the status **Disabled**. The desktop TP-Link Wireless USB Adapter #3 (Wi-Fi 2, interface index 22) remained Up, negotiated at **144.4 Mbps**, retained IP 192.168.0.35 and became the only Wi-Fi default route. Router ping (2/2), DNS resolution for Ollama's registry, and external TCP port 443 succeeded following the change. The ASUS Intel(R) Dual Band Wireless-AC 7265 (Wi-Fi 2) was deliberately **not disabled** because it is that computer's sole active WLAN; it remained Up.

**Download-speed caveat:** Following the desktop Wi-Fi change, a 10,000,000-byte HTTPS Cloudflare download returned HTTP 200 in **9.723748 s** and reported **1,028,410 bytes/sec** (about **1.03 MB/sec or 8.23 Mb/sec**). This is only a *post-change sample*; no identical pre-change Cloudflare sample was recorded. It therefore **does not demonstrate** that Intel AC caused or resolved the slow Ollama downloads. The observed desktop model-download speed of roughly 1 MB/s before the change was to a different origin and is not a controlled comparison. Further network investigation should distinguish adapter link speed, router/USB radio, ISP/CDN path, and model-provider transfer limits. No additional driver or network changes were made.

**Low-memory research performed before this network intervention:** On ASUS 8 GB RAM, GPT-OSS 20B MXFP4 GGUF (12.85 GiB weight file) loaded on local llama.cpp with CPU-only --load-mode mmap --lazy-mode on --no-repack and 4K context. Server health returned HTTP 200 after roughly 73 seconds of model startup. It then failed to produce an answer within the uncapped 240-second watchdog, with free RAM reaching about 0.19 GiB. The exact experimental server process was terminated and ASUS free RAM recovered to approximately 4.75 GiB. Thus file-backed loading is feasible, but **8 GB CPU-only inference did not qualify for practical use**. A separate direct desktop GPT-OSS pull proved extremely slow; it and its retry were stopped with partial files preserved. Future trials should target a more capable host or justified secured distributed inference, not infer model intellectual failure from runtime limits.

**ADP conclusion:** The one-file LAN transfer was fully rolled back. The requested desktop Intel AC adapter remains disabled while TP-Link remains connected. The small-hardware 20B trial established load feasibility only, not viable answer latency. No unrelated PR, AI authorization logic, MSP customer machine, or cloud runtime was modified. Model release remains **NO-GO** pending task/postcondition evaluation.

## USB hotspot versus TP-Link, same-source download tests — October 31, 2026

**User-directed network comparison, not a model-quality result.** iPhone Personal Hotspot was enabled and the iPhone was plugged into the desktop. At 12:12:00 UTC Windows identified **Apple Mobile Device Ethernet** (100 Mbps negotiated link) with IP 172.20.10.11 and preferred default route via 172.20.10.1; the TP-Link USB Wi-Fi adapter was temporarily disconnected, while the old Intel Wireless-AC stayed Disabled.

A 10,000,000-byte Cloudflare HTTPS download explicitly bound to the iPhone USB source IP returned HTTP 200 at **3,104,532 bytes/sec**, 3.221101 seconds (12:12:32 UTC). The prior day's TP-Link sample on the same endpoint was ~1.13 MB/sec; sampling times differed. On that basis, an isolated Ollama queue was started at **12:16:22 UTC**, initially attempting qwen3.5:9b. The script enforces an exact active Apple USB default route, checks it repeatedly, preserves partials, and writes timed receipts. At **12:18:24 UTC**, it safely stopped after 120.9 seconds because the iPhone route disappeared. Its model receipt reported verifiedInstalled=false and tetherLost=true. Subsequent desktop readback saw **no Apple adapter or Apple PnP device**, and TP-Link had become the preferred route again. No downloader used cellular data after the route change.

At 12:21:52 UTC the TP-Link USB adapter had reconnected with an **866.7 Mbps negotiated Wi-Fi link** (not actual internet speed). The same 10MB HTTPS download returned 18,228,383 bytes/sec in 0.548598 seconds. A 50MB download from the same Cloudflare test service returned HTTP 200 at **24,483,424 bytes/sec** in 2.042201 seconds (12:22:20 UTC). These are actual short-window network test results, **not guaranteed Ollama registry throughput**. They are approximately 5.9–7.9× the observed iPhone tethered throughput.

**Decision:** As the currently faster and persistent network path, use TP-Link rather than the iPhone hotspot for direct desktop model downloads. Without modifying network drivers, routes or firewall, created \`PC-AI-Lab-20261030/download-large-models-tplink-fast-v1.ps1\`, whose PowerShell parser passed. It uses the existing isolated Ollama endpoint at 127.0.0.1:11502, preserves partial model data, writes verification receipts and heartbeat logs, and stops its own pull if the TP-Link route ceases to be preferred. The ordered queue is Qwen3.5 9B → GPT-OSS 20B → GLM-4.7-Flash Q4 → Qwen3.8 27B → DeepSeek-R1 32B. Queue started **12:23:50 UTC**; first Qwen 9B pull began **12:23:51 UTC**. At 12:26 UTC it remained active and did **not** yet have an installed-model tag. An eight-second aggregate adapter sample during that transfer measured 21.35 MiB/sec received; do not treat that as exact model transfer rate. Existing desktop Qwen3.5 4B and DeepSeek-R1 7B tags were unchanged.

**Operational corrections:** Four completed, stale experimental terminal sessions were closed to restore Personal Commands process capacity; the owned isolated Ollama server and an unrelated unidentified session were preserved. No model was claimed downloaded based on partial file growth. A model remains unverified until an exact installed Ollama tag and digest are observed. As of this dated snapshot, there is **no newly qualified large-model inference result**, and product release remains **NO-GO**.
