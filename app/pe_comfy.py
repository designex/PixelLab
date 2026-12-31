"""Optional local ComfyUI bridge for single-file Qwen PE checkpoints."""
import sys, os, json
from pathlib import Path
job = json.loads(Path(sys.argv[1]).read_text(encoding='utf8'))
sys.argv = [sys.argv[0]]
sys.path.insert(0, job['code'])
import numpy as np
from PIL import Image, ImageOps
import torch
import folder_paths
import comfy.model_management
import comfy.sd

def pixels(path):
    with Image.open(path) as im:
        pic = ImageOps.exif_transpose(im).convert('RGB')
        pic.thumbnail((960,960),Image.Resampling.LANCZOS)
        return torch.from_numpy(np.array(pic).astype('float32')/255.0).unsqueeze(0)

with torch.inference_mode():
    clip = comfy.sd.load_clip(ckpt_paths=[job['file']],clip_type=comfy.sd.CLIPType.QWEN_IMAGE)
    images = [pixels(p) for p in job['images']]
    tokens = clip.tokenize(job['prompt'], images=images, image=None, skip_template=False,
                           min_length=1, thinking=True, system_prompt=job['system'])
    ids = clip.generate(tokens,do_sample=True,max_length=4096,temperature=1.0,
                        top_p=0.95,top_k=20,min_p=0.0,seed=job['seed'],
                        repetition_penalty=1.0,presence_penalty=job['penalty'])
    Path(job['output']).write_text(clip.decode(ids),encoding='utf8')

