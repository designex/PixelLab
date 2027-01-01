"""Run syntax checks and start a disposable, offline PixelLab instance."""
import ast
import json
from pathlib import Path
import shutil
import subprocess
import tempfile
from urllib.request import Request, urlopen

root = Path(__file__).resolve().parents[1]
version = (root/'release/version.txt').read_text().strip()
for directory in ('app', 'tools', 'source'):
    for path in (root/directory).iterdir():
        if path.suffix in {'.js', '.cjs'}:
            subprocess.run(['node', '--check', path], check=True)
        elif path.suffix == '.py':
            ast.parse(path.read_bytes(), filename=str(path))
        elif path.suffix == '.json':
            json.loads(path.read_bytes())

with tempfile.TemporaryDirectory() as temp:
    target = Path(temp)
    shutil.copytree(root/'app', target/'app', ignore=shutil.ignore_patterns('covers','thumbs'))
    proc = subprocess.Popen(['node', target/'app/server.cjs', '--headless'],
                            cwd=target, stdout=subprocess.PIPE, text=True)
    try:
        url = proc.stdout.readline().strip().split('  |  ')[1]
        assert version in urlopen(url, timeout=10).read().decode()
        def post(route, payload):
            req = Request(url+'api/'+route, data=json.dumps(payload).encode(),
                          headers={'X-PixelLab':'local'})
            return json.loads(urlopen(req, timeout=15).read())
        state = post('initial', {})
        assert 'qt' in state['parts'] and not {'q','ob','pet','pei','pev','pht','phi'}.intersection(state['parts'])
        assert len(list((target/'History').glob('*/'))) == 5
        assert len(list((target/'Assets/Uncategorized').glob('*/'))) == 5
        rows = post('templates', {'op':'list'})['rows']
        assert len(rows) == 23 + len(json.loads((root/'tools/covers.json').read_bytes()))
        assert len({row['id'] for row in rows}) == len(rows)
        print('PixelLab', version, 'OK • templates', len(rows))
    finally:
        proc.terminate()
        proc.wait(timeout=10)
