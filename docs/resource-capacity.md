# Resource Capacity Plan

## Measurements

No Honor 7X measurements are available in this environment. The following are planning estimates only:

| Component | Planning estimate | Required actual measurement |
| --- | --- | --- |
| Manager backend | 192 MB heap budget; process resident memory to measure | PM2 or `/proc` RSS, heap, CPU |
| One bot instance | Configurable 350 MB default | Paired idle RSS, spike RSS, CPU, GC behavior |
| Two simultaneous instances | 700 MB process budgets plus manager | Concurrent idle and media-processing RSS |
| Four simultaneous instances | 1.4 GB process budgets plus manager | Concurrent paired/idle/media RSS and swap pressure |

## Admission control

Deployment remains rejected when:
- available RAM is below the configured threshold;
- concurrent running instances reaches the configured limit;
- free storage is below the configured threshold;
- process or instance metadata limits are exceeded.

The resource guard never stops another user's instance to create room.

Actual measurements must come from the target device:
- `free`, `/proc/meminfo`, PM2 process RSS, storage, and CPU;
- idle, one-connected, two-connected, and four-connected scenarios;
- paired and media-operation scenarios;
- 15-minute sustained observation.
