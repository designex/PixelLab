"""Cross-build the portable Windows app. Run from a clean checkout with Python 3.12."""
from pathlib import Path
import hashlib, json, os, shutil, subprocess, sys, zipfile, urllib.parse
from concurrent.futures import ThreadPoolExecutor
from tempfile import TemporaryDirectory

root = Path(__file__).resolve().parents[1]
tools = root / 'tools'
cache = Path(os.environ.get('PIXELLAB_CACHE',root/'build/cache')).resolve()
cache.mkdir(parents=True, exist_ok=True)
dist = root/'dist'
dist.mkdir(exist_ok=True)
version = (root/'release/version.txt').read_text().strip()

def sha(p):
    with p.open('rb') as f:
        return hashlib.file_digest(f, 'sha256').hexdigest()

def fetch(name, url, digest):
    p = cache/name
    if not p.exists() or sha(p) != digest:
        tmp = p.with_suffix('.part')
        subprocess.run(['curl','-fLsS','--retry','4','--retry-all-errors','--max-time','600','-o',tmp,url],check=True)
        if sha(tmp) != digest:
            raise ValueError('Checksum mismatch for '+name)
        tmp.replace(p)
    return p

def native(base):
    zig = [os.environ['ZIG']] if 'ZIG' in os.environ else [sys.executable,'-m','ziglang']
    src = base/'source'
    def run(*args):
        subprocess.run(zig+list(args),cwd=src,check=True)
    run('rc','/fo','launcher.res','launcher.rc')
    for name,target,subsystem,libs in [
        ('launcher','PixelLab.exe','windows',['launcher.res','-luser32']),
        ('pixelshell','runtime/PixelShell.exe','windows',['-lshell32','-lole32','-luser32']),
        ('worker','runtime/sd/PixelEngine.exe','console',['-luser32'])]:
        run('cc','-target','x86_64-windows-gnu','-Oz','-g0','-fno-stack-protector','-c',name+'.c','-o',name+'.obj')
        run('cc','-target','x86_64-windows-gnu','-nostdlib','-Wl,--subsystem,'+subsystem,
            '-Wl,--entry,mainCRTStartup','-s',name+'.obj',*libs,'-lkernel32','-o',str(base/target))
        (src/(name+'.obj')).unlink()
    (src/'launcher.res').unlink()

def gallery(base):
    rev='90f22e6a7490f543ce7255ebc2a0e5da544807fa'
    # Verify the images individually. A change in the GitHub archive container is harmless.
    path=cache/'gallery.zip'
    if not path.exists():
        subprocess.run(['curl','-fsSL','--retry','4','-o',path,'https://codeload.github.com/sjh9714/krea2-wildcards/zip/'+rev],check=True)
    from PIL import Image
    folder=base/'app'
    for d in ('covers','thumbs'):
        (folder/d).mkdir(exist_ok=True)
    with zipfile.ZipFile(path) as z:
        for name,digest in json.loads((tools/'covers.json').read_text()).items():
            data=z.read('krea2-wildcards-'+rev+'/images/'+name)
            if hashlib.sha256(data).hexdigest()!=digest:
                raise ValueError(name)
            dest=folder/'covers'/name
            dest.write_bytes(data)
            with Image.open(dest) as im:
                im.thumbnail((360,300))
                im.save(folder/'thumbs'/name,quality=83)

def runtime(base):
    rt=base/'runtime'
    node=fetch('node.exe','https://nodejs.org/dist/v24.24.0/win-x64/node.exe','48d1892809ac34d21aed7b21b3fbf6d6a4273b34a6637215e02f2d8fcefcb38e')
    shutil.copyfile(node,rt/'node.exe')
    archives={
        'sd':('leejet/stable-diffusion.cpp/releases/download/master-1351-c86b7ed/sd-master-c86b7ed-bin-win-vulkan-x64.zip','09ad5ecbfa4f54acb17f9e4ea94efcd42aa8bf993308e7990dfa057055fef0ca'),
        'pe':('ggml-org/llama.cpp/releases/download/b13744/llama-b13744-bin-win-vulkan-x64.zip','9b9c97dff897fd11fb55bfb3e70b182cd063fe55c529c0339a29feae8364565e')}
    manifest=json.loads((tools/'engine-files.json').read_text())
    for key,(url,digest) in archives.items():
        with zipfile.ZipFile(fetch(key+'.zip','https://github.com/'+url,digest)) as z:
            z.extractall(rt/key,manifest[key])
    py=rt/'matte'
    with zipfile.ZipFile(fetch('python.zip','https://www.python.org/ftp/python/3.12.10/python-3.12.10-embed-amd64.zip','4acbed6dd1c744b0376e3b1cf57ce906f9dc9e95e68824584c8099a63025a3c3')) as z:
        z.extractall(py)
    (py/'python312._pth').write_text('python312.zip\n.\npackages\nimport site\n')
    def wheel(spec):
        url,digest=spec
        name=urllib.parse.unquote(url.split('/')[-1])
        return fetch(name,url,digest)
    with ThreadPoolExecutor(4) as pool:
        for path in pool.map(wheel,json.loads((tools/'wheels.json').read_text())):
            with zipfile.ZipFile(path) as z:
                z.extractall(py/'packages', [n for n in z.namelist() if not n.endswith('.lib') and not n.startswith('torch/include/')])

with TemporaryDirectory() as d:
    base=Path(d)/'PixelLab'
    (base/'runtime/sd').mkdir(parents=True)
    for sub in ['app','source','notices']:
        shutil.copytree(root/sub,base/sub,ignore=shutil.ignore_patterns('__pycache__','covers','thumbs'))
    shutil.copyfile(root/'使用说明.txt',base/'使用说明.txt')
    with ThreadPoolExecutor(3) as pool:
        for result in [pool.submit(fn,base) for fn in (native,gallery,runtime)]:
            result.result()
    for path in ['PixelLab.exe','runtime/PixelShell.exe','runtime/sd/PixelEngine.exe','runtime/sd/stable-diffusion.dll','runtime/matte/packages/torch/lib/torch_cpu.dll','runtime/matte/packages/packaging/version.py','runtime/pe/llama-server.exe']:
        if not (base/path).is_file():
            raise FileNotFoundError(path)
    out=dist/f'PixelLab-v{version}-Windows-x64.zip'
    with zipfile.ZipFile(out,'w',zipfile.ZIP_DEFLATED,compresslevel=6) as z:
        for f in sorted(base.rglob('*')):
            if f.is_file():
                z.write(f,f.relative_to(base.parent))
    with zipfile.ZipFile(out) as z:
        if z.testzip() is not None:
            raise ValueError('Corrupt ZIP')
    digest=sha(out)
    (dist/'SHA256SUMS.txt').write_text(f'{digest}  {out.name}\n')
    print(out,digest)
