import os

import torch
from transformers import CLIPModel, CLIPProcessor


model_id = os.getenv("BUILD_CLIP_MODEL_ID", "wkcn/TinyCLIP-ViT-8M-16-Text-3M-YFCC15M")
output_path = os.getenv("BUILD_CLIP_CHECKPOINT", "/app/tinyclip")

model = CLIPModel.from_pretrained(model_id, torch_dtype=torch.bfloat16)
processor = CLIPProcessor.from_pretrained(model_id)
model.save_pretrained(output_path, safe_serialization=True)
processor.save_pretrained(output_path)
