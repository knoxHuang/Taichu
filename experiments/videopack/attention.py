"""MPS wall time and retained driver allocations for one Wan-style self-attention layer.
Does not approximate end-to-end video quality, model memory, decoder cost or peak memory.
"""

import json
import math
import sys
import time
from pathlib import Path
from statistics import median

root, backend, w, h, n, batch = sys.argv[1:]
sys.path.insert(0, str(Path(root).resolve()))
sys.argv = [sys.argv[0]]
import torch
from comfy.ldm.modules import attention

backend_fn = {
    "quad": attention.attention_sub_quad,
    "split": attention.attention_split,
    "sdpa": attention.attention_pytorch,
}[backend]
tokens = int(w) // 32 * (int(h) // 32) * ((int(n) - 1) // 4 + 1)
heads = 24
torch.manual_seed(9021)
with torch.inference_mode():
    q, k, v = [torch.randn((int(batch), tokens, 3072), dtype=torch.float16) for _ in range(3)]
    # Independent float32, one head at the start and in the middle.
    sample = [0, tokens // 2]
    query = q[0, sample, :128].float()
    weights = torch.softmax((query @ k[0, :, :128].float().T) / math.sqrt(128), dim=-1)
    expected = weights @ v[0, :, :128].float()
    q, k, v = [x.to("mps") for x in (q, k, v)]
    torch.mps.synchronize()
    baseline = torch.mps.driver_allocated_memory() / 2**20
    times = []
    for _ in range(3):
        start = time.perf_counter()
        value = backend_fn(q, k, v, heads)
        torch.mps.synchronize()
        times.append((time.perf_counter() - start) * 1000)
        retained = torch.mps.driver_allocated_memory() / 2**20
        observed = value[0, sample, :128].cpu().float()
        error = (observed - expected).abs().max().item()
        assert error < 0.002 and torch.isfinite(value).all()
        del value
    print(
        json.dumps(
            dict(
                backend=backend,
                shape=[int(batch), tokens, 3072],
                medianMs=round(median(times), 3),
                retainedDeltaMiB=round(retained - baseline, 1),
                maxSampleError=error,
                runs=times,
            )
        )
    )
