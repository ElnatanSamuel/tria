"""Convert Biniyam Daniel's Amharic Whisper Tiny to whisper.cpp FP16.

Only the pinned checkpoint and verified Whisper multilingual vocabulary and
mel filters are accepted. No model code is loaded.
"""
import hashlib
import json
from pathlib import Path
import struct
import sys

MODEL_SHA = "beeceac0f225ddbaac8c2e7401d4b72b64ab270fe52ec11fad45b8fc5a9ba216"
FILTERS_AND_VOCAB_SHA = "423670fb93b22337e930c796dad8ac44bd001978fa1a742d4f4a7d4e8773f10c"


def tensor_name(key):
    key = key.removeprefix("model.")
    for old, new in [
        ("encoder.layer_norm", "encoder.ln_post"),
        ("decoder.layer_norm", "decoder.ln"),
        ("embed_positions.weight", "positional_embedding"),
        ("embed_tokens", "token_embedding"),
        ("layers.", "blocks."),
        ("self_attn", "attn"),
        ("encoder_attn", "cross_attn"),
        ("attn_layer_norm", "attn_ln"),
        ("final_layer_norm", "mlp_ln"),
        ("fc1", "mlp.0"), ("fc2", "mlp.2"),
        ("q_proj", "query"), ("k_proj", "key"),
        ("v_proj", "value"), ("out_proj", "out"),
    ]:
        key = key.replace(old, new)
    return key.encode("ascii")


def convert(checkpoint, reference, target):
    with reference.open("rb") as source:
        source.seek(48)
        resources = source.read(572465 - 48)
    if hashlib.sha256(resources).hexdigest() != FILTERS_AND_VOCAB_SHA:
        raise ValueError("Expected the ggml-small-q5_1.bin multilingual header")
    with checkpoint.open("rb") as source:
        digest = hashlib.sha256()
        for chunk in iter(lambda: source.read(1024 * 1024), b""):
            digest.update(chunk)
        if digest.hexdigest() != MODEL_SHA:
            raise ValueError("Expected the pinned shook-tiny-amharic-stage2-polish weights")
        source.seek(0)
        metadata = json.loads(source.read(int.from_bytes(source.read(8), "little")))
        data_offset = source.tell()
        with target.open("xb") as out:
            out.write(struct.pack("<12i", 0x67676D6C, 51865, 1500, 384, 6, 4, 448, 384, 6, 4, 80, 1))
            out.write(resources)
            for key, info in metadata.items():
                if key == "__metadata__":
                    continue
                name = tensor_name(key)
                shape = info["shape"][::-1]
                half = len(shape) > 1 and not name.endswith(b"positional_embedding")
                if name in (b"encoder.conv1.bias", b"encoder.conv2.bias"):
                    shape.insert(0, 1)
                out.write(struct.pack("<3i", len(shape), len(name), int(half)))
                out.write(struct.pack("<%di" % len(shape), *shape))
                out.write(name)
                start, end = info["data_offsets"]
                source.seek(data_offset + start)
                for pos in range(start, end, 65536):
                    raw = source.read(min(65536, end - pos))
                    if half:
                        n = len(raw) // 4
                        raw = struct.pack("<%de" % n, *struct.unpack("<%df" % n, raw))
                    out.write(raw)


if __name__ == "__main__":
    if len(sys.argv) != 4:
        sys.exit("Usage: convert_amharic.py model.safetensors ggml-small-q5_1.bin ggml-amharic.bin")
    convert(*map(Path, sys.argv[1:]))
