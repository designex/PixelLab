"""PixelLab BiRefNet V2 inference for local, single-file safetensors weights.
Architecture: ZhengPeng7/BiRefNet-V2 (MIT), DINOv3. No remote code loading.
Handles DINOv3 ViT-S+ and ViT-L, with the full-resolution decoder in strips.
"""
import sys
import os
import math

def progress(step, text):
    print(f'{step}|{text}', flush=True)

progress(26, '启动抠图引擎')
import torch
import torch.nn.functional as F
from PIL import Image, ImageChops
from safetensors.torch import load_file

torch.set_num_threads(max(1, min(8, (os.cpu_count() or 2) - 1)))
gelu = F.gelu
cat = lambda *x: torch.cat(x, 1)
resize = lambda x, n: F.interpolate(x, (n, n), mode='bilinear', align_corners=True)

class Segment:
    def __init__(self, file, lite, cuda):
        self.cuda = cuda
        self.device = torch.device('cuda' if cuda else 'cpu')
        self.dtype = torch.bfloat16 if cuda and torch.cuda.is_bf16_supported() else torch.float32
        self.w = load_file(file, device='cpu')
        if ('bb.layer.0.mlp.gate_proj.weight' in self.w) != lite or 'decoder.pyramid_necks.0.weight' not in self.w:
            raise ValueError('请检查 BiRefNet v2 模型与选项是否匹配')
        self.layers = [3,5,7,11] if lite else [5,11,17,23]
        for name in self.w:
            self.w[name] = self.cast(self.w[name])

    def cast(self, x):
        return x.to(device=self.device, dtype=self.dtype)

    def linear(self, key, x):
        return F.linear(x, self.w[key+'.weight'], self.w.get(key+'.bias'))

    def conv(self, key, x, dilation=1, stride=1):
        w = self.w[key+'.weight']
        pad = (w.size(-1)//2)*dilation if stride == 1 else 0
        return F.conv2d(x, w, self.w.get(key+'.bias'), stride, pad, dilation, x.size(1)//w.size(1))

    def norm(self, key, x):
        spatial = x.ndim == 4 and not key.endswith('context_branch.norm2')
        t = x.movedim(1,3) if spatial else x
        y = F.layer_norm(t, t.shape[-1:], self.w[key+'.weight'], self.w[key+'.bias'], 1e-6 if spatial else 1e-5)
        return y.movedim(3,1) if spatial else y

    def pipe(self, key, x, names='01'):
        return self.norm(key+'.'+names[1], self.conv(key+'.'+names[0], x))

    def features(self, img):
        y = self.conv('bb.embeddings.patch_embeddings', img, stride=16)
        side = y.shape[-1]
        coord = (torch.arange(side, device=self.device, dtype=torch.float32)+.5)*2/side-1
        pts = torch.stack(torch.meshgrid(coord,coord,indexing='ij'),-1).reshape(-1,2,1)
        omega = 100.**(-torch.arange(16,device=self.device)/16.)
        phase = (pts*omega*(2*math.pi)).flatten(1).repeat(1,2)
        cosine, sine = self.cast(phase.cos()), self.cast(phase.sin())
        def rope(v):
            a,b = v[:,:,5:].chunk(2,dim=-1)
            p = torch.cat((-b,a),-1)*sine + v[:,:,5:]*cosine
            return torch.cat((v[:,:,:5],p),2)
        x = cat(self.w['bb.embeddings.cls_token'], self.w['bb.embeddings.register_tokens'], y.flatten(2).transpose(1,2))
        features = []
        for i in range(self.layers[-1]+1):
            path = f'bb.layer.{i}.'
            h = self.norm(path+'norm1',x)
            def project(k):
                return self.linear(path+'attention.'+k+'_proj',h).reshape(1,h.size(1),-1,64).transpose(1,2)
            q,k,v = rope(project('q')), rope(project('k')), project('v')
            # Keep the non-flash fallback bounded on older GPUs.
            pieces = [F.scaled_dot_product_attention(chunk,k,v) for chunk in q.split(512 if self.cuda and self.dtype==torch.float32 else 4096,2)]
            attention = torch.cat(pieces,2).transpose(1,2).reshape_as(x)
            x = x + self.linear(path+'attention.o_proj', attention)*self.w[path+'layer_scale1.lambda1']
            h = self.norm(path+'norm2',x)
            up = self.linear(path+'mlp.up_proj',h)
            hidden = up*F.silu(self.linear(path+'mlp.gate_proj',h)) if self.layers[0]==3 else gelu(up)
            x = x + self.linear(path+'mlp.down_proj',hidden)*self.w[path+'layer_scale2.lambda1']
            if i in self.layers:
                features.append(x[:,5:].transpose(1,2).reshape(1,-1,side,side).contiguous())
            progress(35+round(33*(i+1)/(self.layers[-1]+1)), '分析主体与背景')
        features[-1] = self.squeeze(features[-1])
        return features

    def squeeze(self, x):
        p = 'squeeze_module.'
        y = gelu(self.norm(p+'norm_in', self.conv(p+'conv_in',x)))
        branches = []
        for i,d in enumerate([1,6,12,18],1):
            name = p+f'aspp.aspp{i}.'
            branches.append(gelu(self.norm(name+'norm', self.conv(name+'atrous_conv',y,d))))
        pool = self.pipe(p+'aspp.global_avg_pool',y.mean((2,3),keepdim=True),'12')
        branches.append(gelu(pool).expand(-1,-1,*x.shape[2:]))
        y = gelu(self.norm(p+'aspp.norm1',self.conv(p+'aspp.conv1',cat(*branches))))
        return x + self.norm(p+'norm_out',self.conv(p+'conv_out',y))

    def detail(self, idx, img, semantic):
        p = f'decoder.inward_refs.{idx}.'
        block = p+'ipt_blk.'
        stride = [32,16,8,4,1][idx]
        border = stride//5
        if stride>1:
            tiles = F.unfold(F.pad(img,[border]*4,mode='reflect') if border else img,
                             kernel_size=stride+2*border,stride=stride)
            img = tiles.reshape(1,-1,*semantic.shape[2:])
        if block+'compress.proj.weight' in self.w:
            img = gelu(self.norm(block+'compress.norm',self.conv(block+'compress.proj',img)))
        y = gelu(self.pipe(block+'blocks',gelu(self.pipe(block+'blocks',img)),'34'))
        gate = p+'gate.'
        if idx==4:
            combo = cat(self.conv(gate+'conv_sem_align',semantic),self.conv(gate+'conv_det_align',y))
            z = self.conv(gate+'branch_3x3.1',self.conv(gate+'branch_3x3.0',combo))
            z = gelu(self.norm(gate+'norm',z+self.conv(gate+'branch_1x1',combo)))
            return y * self.conv(gate+'conv_out',z).sigmoid()
        side = y.size(-1)
        window = min(16,side)
        pad = -side%window
        rows = (side+pad)//window
        def partition(z):
            z = F.pad(z,(0,pad,0,pad)) if pad else z
            tiles = z.reshape(-1,16,rows,window,rows,window).permute(2,4,0,3,5,1)
            return tiles.reshape(rows*rows,-1,window*window,16)
        q = partition(self.pipe(gate+'q_proj',y))
        k,v = partition(self.pipe(gate+'kv_proj',semantic)).chunk(2,1)
        y2 = torch.cat([F.scaled_dot_product_attention(a,b,c) for a,b,c in zip(q.split(64),k.split(64),v.split(64))])
        grid = y2.reshape(rows,rows,6,window,window,16).permute(2,5,0,3,1,4).reshape(1,96,side+pad,side+pad)
        return y * self.conv(gate+'gate_proj',self.conv(gate+'out_proj',grid[:,:,:side,:side])).sigmoid()

    def decode(self,i,x):
        p = f'decoder.decoder_blocks.{i}.'
        t = gelu(self.norm(p+'norm_in',self.conv(p+'conv_in',x)))
        branch = p+'dual_branch.'
        edge = branch+'boundary_branch'
        fine = self.pipe(edge,gelu(self.pipe(edge,t)),'34')
        ctx = branch+'context_branch.'
        a = gelu(self.conv(ctx+'proj_in',self.norm(ctx+'norm1',t)))
        b = self.conv(ctx+'lka.dw_dilated',self.conv(ctx+'lka.dw',a),3)
        h = t+self.conv(ctx+'proj_out',a*self.conv(ctx+'lka.pw',b))
        z = self.norm(ctx+'norm2',h.movedim(1,3))
        z = self.linear(ctx+'ffn.fc2',gelu(self.linear(ctx+'ffn.fc1',z)))
        wide = h + z.movedim(3,1)
        both = cat(fine,wide)
        mixed = torch.lerp(wide,fine,self.conv(branch+'fusion_gate.0',both).sigmoid())
        mixed = mixed + self.conv(branch+'fusion_proj',both)*.1
        out = self.pipe(p+'shortcut',x) + self.norm(p+'norm_out',self.conv(p+'conv_out',mixed))
        if i==3:
            return out
        g = f'decoder.or_module.{i}.'
        feat = gelu(self.pipe(g+'feat',gelu(self.pipe(g+'feat',out)),'34'))
        return out * (1+self.conv(g+'gdt_convs_attn',feat).sigmoid())

    def logits(self,img):
        n = img.size(-1)
        last = None
        for i,feat in enumerate(reversed(self.features(img))):
            side = n >> (5-i)
            neck = self.conv(f'decoder.pyramid_necks.{i}',resize(feat,side))
            if last is not None:
                neck = neck+resize(last,side)
            last = self.decode(i,cat(neck,self.detail(i,img,neck)))
            progress(70+i*4,'提取多尺度边缘')
        # 3 px halo covers both feature convolutions and the last gate.
        line = torch.linspace(-1,1,n,device=self.device,dtype=torch.float32)
        strips = []
        step = max(32,131072//n)
        for start in range(0,n,step):
            y0,y1 = max(0,start-3),min(start+step+3,n)
            yy,xx = torch.meshgrid(line[y0:y1],line,indexing='ij')
            sem = self.cast(F.grid_sample(last.float(),torch.stack((xx,yy),2)[None],align_corners=True,padding_mode='border'))
            detail = self.detail(4,img[:,:,y0:y1],sem)
            logits = self.conv('decoder.conv_out1',cat(sem,detail))
            strips.append(logits[:,:,start-y0:start-y0+min(step,n-start)].float().cpu())
            del sem, detail, logits
            progress(82+round(12*min(1,(start+step)/n)),'细化透明边缘')
        return torch.cat(strips,2)

@torch.inference_mode()
def run(file, model, side, allow_gpu):
    cuda = allow_gpu and torch.cuda.is_available()
    progress(30,'加载抠图模型 · '+('CUDA' if cuda else 'CPU'))
    engine = Segment(file, model=='blite', cuda)
    with Image.open('input.png') as src:
        raw = src.convert('RGBA')
    rgb = raw.convert('RGB').resize((side,side),Image.Resampling.BICUBIC)
    img = torch.frombuffer(bytearray(rgb.tobytes()),dtype=torch.uint8).view(side,side,3).float()/255
    img = (img-torch.tensor([.485,.456,.406]))/torch.tensor([.229,.224,.225])
    logits = engine.logits(engine.cast(img.permute(2,0,1)[None].contiguous()))
    progress(95,'合成透明 PNG')
    a = F.interpolate(logits,size=(raw.height,raw.width),mode='bicubic',align_corners=False)
    data = a.sigmoid_().mul_(255).round_().to(torch.uint8).contiguous().numpy().tobytes()
    raw.putalpha(ImageChops.multiply(raw.getchannel('A'), Image.frombytes('L',raw.size,data)))
    if raw.getchannel('A').getextrema()[1] < 16:
        print('hint|empty',flush=True)
    raw.save('output.png',compress_level=2)
    print('backend|'+('CUDA' if cuda else 'CPU'),flush=True)

if __name__=='__main__':
    run(sys.argv[1],sys.argv[2],int(sys.argv[3]),sys.argv[4]=='gpu')

