"""Exercise the host protocol and UI against a disposable portable profile."""
import tempfile,subprocess,shutil,os,re
from pathlib import Path
from playwright.sync_api import sync_playwright
base=Path(__file__).resolve().parents[1]
with tempfile.TemporaryDirectory(prefix="PixelLab 桌面 ") as tmp:
 root=Path(tmp)
 shutil.copytree(base/'app',root/'app',ignore=shutil.ignore_patterns('covers','thumbs'))
 def start():
  p=subprocess.Popen(['node','--expose-gc','--use-env-proxy','--use-system-ca','app/server.cjs','--desktop'],cwd=root,stdin=subprocess.PIPE,stdout=subprocess.PIPE,text=True)
  p.stdin.write('START\n');p.stdin.flush()
  line=p.stdout.readline().strip()
  assert re.fullmatch(r'PixelLab 0.0.36  \|  http://127\.0\.0\.1:\d+/[a-f0-9]{48}/',line),line
  return p,line.split('  |  ')[1]
 proc,url=start()
 try:
  with sync_playwright() as pw:
   b=pw.chromium.launch(executable_path=os.getenv('CHROME'),args=['--no-sandbox','--disable-dev-shm-usage','--disable-gpu'])
   page=b.new_page(viewport={'width':1500,'height':940})
   page.set_default_timeout(8500)
   errors=[]
   page.on('pageerror',lambda err:errors.append(str(err)))
   page.goto(url)
   page.wait_for_selector('#pxlab-studio[data-ready="1"]')
   assert page.request.get(url.split('/')[0]+'//'+url.split('/')[2]+'/').status==403
   assert page.request.post(url+'api/ping').status==400
   page.fill('#px-prompt','PixelLab desktop test')
   for shortcut in ('Control+r','F5','Control+Shift+r'):
    page.keyboard.press(shortcut)
    assert page.input_value('#px-prompt')=='PixelLab desktop test'
   page.click('[data-tab=expand]')
   page.set_input_files('#px-file',str(base/'app/logo.png'))
   page.wait_for_selector('#px-one')
   zone=page.locator('#px-zone')
   zone.hover()
   ratio=page.locator('#px-viewRatio')
   before=ratio.inner_text()
   page.keyboard.down('Control');page.mouse.wheel(0,-100);page.keyboard.up('Control');page.wait_for_timeout(450)
   print('zoom',before,ratio.inner_text())
   assert before!=ratio.inner_text() and page.evaluate('visualViewport.scale')==1
   zone.click(button='right')
   page.locator('.desktopCanvasMenu button',has_text='实际大小').click()
   assert ratio.inner_text()=='100%'
   zone.click(button='right');page.keyboard.press('Escape')
   assert page.locator('.desktopCanvasMenu').evaluate('el=>el.hidden && el.inert')
   page.locator('.desktopCanvasMenu').wait_for(state='hidden',timeout=600)
   assert not page.locator('.desktopCanvasMenu').is_visible()
   for tab in ['edit','sr','matte','lib','settings','gen']:
    page.click('[data-tab='+tab+']')
    page.wait_for_timeout(150)
   assert not errors,errors
   b.close()
  proc.stdin.write('STATUS\n');proc.stdin.flush()
  assert proc.stdout.readline().strip()=='IDLE'
  proc.stdin.write('STOP\n');proc.stdin.flush()
  assert proc.wait(timeout=12)==0
  sentinel=root/'data'/'retention-test.txt';sentinel.write_text('ok')
  proc,again=start()
  assert url!=again and sentinel.read_text()=='ok'
  proc.stdin.close()
  assert proc.wait(timeout=12)==0
  print('Desktop protocol and UI OK')
 finally:
  if proc.poll() is None:proc.kill();proc.wait()
