"""Fetch only public safetensors into a chosen external ComfyUI models directory."""

from hashlib import sha256
from pathlib import Path
from subprocess import run
from sys import argv
from time import monotonic

root = Path(argv[1]).resolve()
if root.is_relative_to(Path(__file__).resolve().parents[2]):
    raise SystemExit("Use an external model directory")
revision = "5df3a4a3ed0628002308022198249dbbbd045d09"
base = f"https://huggingface.co/Comfy-Org/Wan-2.2/resolve/{revision}/split_files/"
files = {
    "vae/wan2.2_vae.safetensors": "e40321bd36b9709991dae2530eb4ac303dd168276980d3e9bc4b6e2b75fed156",
    "diffusion_models/wan2.2_ti2v_5B_fp16.safetensors": "456f901338bd9eadbded3828b819109a9b68e8a525ca5cf8d0049a69fcfeca1e",
    "text_encoders/umt5_xxl_fp16.safetensors": "7b8850f1961e1cf8a77cca4c964a358d303f490833c6c087d0cff4b2f99db2af",
}
for name, expected in files.items():
    target = root / name
    target.parent.mkdir(parents=True, exist_ok=True)
    start = monotonic()
    file = target if target.exists() else target.with_suffix(".part")
    if file != target:
        print("Downloading", name, flush=True)
        run(
            [
                "curl",
                "--fail",
                "--silent",
                "--show-error",
                "--location",
                "--retry",
                "5",
                "--speed-time",
                "90",
                "--speed-limit",
                "1024",
                "--continue-at",
                "-",
                "--output",
                str(file),
                base + name,
            ],
            check=True,
        )
    digest = sha256()
    with file.open("rb") as stream:
        while block := stream.read(4 * 1024 * 1024):
            digest.update(block)
    if digest.hexdigest() != expected:
        raise SystemExit(f"Digest mismatch {file} {file.stat().st_size}")
    if file != target:
        file.rename(target)
    print(name, expected, target.stat().st_size, round(monotonic() - start, 2), flush=True)
