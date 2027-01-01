"""Build a Windows x64 WinForms host against Microsoft .NET 4.8 references."""
from pathlib import Path
import os,shutil,struct,subprocess,tempfile
import pefile

def resource(kind,name,lang,data):
    return struct.pack('<IIHHHHIHHII',len(data),32,65535,kind,65535,name,0,0x1030,lang,0,0)+data+b'\0'*(-len(data)%4)

def build_host(base):
    src=base/'source'
    sdk=src/'WebView2'
    dest=base/'runtime/desktop'
    dest.mkdir(exist_ok=True,parents=True)
    shutil.copyfile(sdk/'WebView2Loader.dll',dest/'WebView2Loader.dll')
    refs=Path(os.environ['NET48_REFS'])
    args=[os.environ.get('MCS','mcs'),'-nostdlib','-noconfig','-langversion:latest','-target:winexe','-platform:x64','-optimize+',f'-out:{base}/PixelLab.exe']
    for dll in sorted(sdk.glob('Microsoft.*.dll')):
        args.extend([f'-r:{dll}',f'-resource:{dll},{dll.name}'])
    for name in 'mscorlib System System.Core System.Drawing System.Windows.Forms System.Web.Extensions System.IO.Compression System.Xml System.Net.Http'.split():
        args.append(f'-r:{refs}/{name}.dll')
    args.append(str(src/'PixelLab.cs'))
    subprocess.run(args+[f'-win32icon:{src}/pixel.ico'],check=True)
    buf=resource(0,0,0,b'')
    with pefile.PE(str(base/'PixelLab.exe')) as pe:
        for typ in pe.DIRECTORY_ENTRY_RESOURCE.entries:
            for item in typ.directory.entries:
                for lang in item.directory.entries:
                    d=lang.data.struct
                    if typ.id!=24:
                        buf+=resource(typ.id,item.id,lang.id,pe.get_data(d.OffsetToData,d.Size))
    with tempfile.TemporaryDirectory() as tmp:
        res=Path(tmp)/'host.res'
        res.write_bytes(buf+resource(24,1,1033,(src/'manifest.xml').read_bytes()))
        subprocess.run(args+[f'-win32res:{res}'],check=True)
