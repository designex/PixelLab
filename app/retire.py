# Remove only files matching the retired distribution. Keep edited and untracked files.
import base64,csv,hashlib,json,os,zipfile
from pathlib import Path
root=Path(__file__).resolve().parent.parent
def plain(p):
    return not p.is_symlink() and not getattr(p,'is_junction',lambda:False)()
def valid(p):
    if not p.is_relative_to(root) or '..' in p.parts:return False
    while p!=root:
        if not plain(p):return False
        p=p.parent
    return True
def digest(p):
    with p.open('rb') as f:return hashlib.file_digest(f,'sha256').hexdigest()
def drop(p,expect):
    try:
        if valid(p) and p.is_file() and digest(p)==expect:
            p.unlink()
            return True
    except OSError:pass
def prune(d):
    if not valid(d) or not d.is_dir():return
    for f in d.iterdir():
        if f.is_dir() and plain(f):prune(f)
    try:d.rmdir()
    except OSError:pass
files=json.loads((root/'app/obsolete.json').read_text())
gpu='0ad925202387f4e7314302a1b4f8860fa824357f9b1466d7992bf276370ebcff'
base=root/'runtime/paint'
def clear_gpu(d):
    rec=d/'torch-2.8.0+cu128.dist-info/RECORD'
    if not valid(rec) or not rec.is_file():return
    for row in csv.reader(rec.read_text(encoding='utf8').splitlines()):
        if len(row)!=3 or not row[1].startswith('sha256='):continue
        path=Path(row[0])
        if not path.parts or path.anchor or '..' in path.parts or ':' in row[0] or path.parts[0] not in ['torch','torchgen','functorch',rec.parent.name,'torch-2.8.0+cu128.data']:continue
        drop(d/path,base64.urlsafe_b64decode(row[1][7:]+'==').hex())
    if valid(rec):rec.unlink(missing_ok=True)
def clear_lib(d):
    support=root/'app/paintlib/support.zip'
    if not valid(support) or not support.is_file() or digest(support)!=files['app/paintlib/support.zip']:return
    with zipfile.ZipFile(support) as z:
        for name in z.namelist():
            if (d/name).is_file():drop(d/name,hashlib.sha256(z.read(name)).hexdigest())
if valid(base) and base.is_dir():
    for name,expected,clean in [('cu128',gpu,clear_gpu),('lib19',files['app/paintlib/support.zip'],clear_lib)]:
        for suffix in ['', '.install']:
            d=base/(name+suffix)
            if not valid(d) or not d.is_dir():continue
            flag=d/'ready'
            if not suffix and (not valid(flag) or not flag.is_file() or flag.read_text()!=expected):continue
            try:
                clean(d)
                if valid(flag) and flag.is_file() and flag.read_text()==expected:flag.unlink()
                prune(d)
            except Exception:pass
    drop(base/'cuda280.whl',gpu)
    drop(base/'cuda280.whl.part',gpu)
    try:base.rmdir()
    except OSError:pass
for name,expected in files.items():drop(root/name,expected)
for d in ['app/paintlib','app/anypaint']:prune(root/d)

