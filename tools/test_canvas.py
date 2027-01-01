"""Exercise the host protocol and UI against a disposable portable profile."""
import tempfile,subprocess,shutil,os,re
from pathlib import Path
from playwright.sync_api import sync_playwright
base=Path(__file__).resolve().parents[1]
with tempfile.TemporaryDirectory(prefix="PixelLab 桌面 ") as tmp:
 root=Path(tmp)
 shutil.copytree(base/'app',root/'app',ignore=shutil.ignore_patterns('covers','thumbs'))
 js=root/'app/ui.js'
 js.write_text(js.read_text().replace('const lack=missing(m);','const lack=[];').replace('guard(init)', '''
// Test the real history pipeline with deterministic outputs in the temporary profile only.
window.calls=[];window.testPlan=()=>plan();
device.infer=async(v,images)=>{
 const im=await decode(images[0]), c=canvas(Math.ceil(v.w/32)*32,Math.ceil(v.h/32)*32), g=c.getContext('2d');
 window.requestTest=[v,im.width,im.height];
 g.drawImage(im,0,0);dispose(im);
 calls.push([v.prompt,images.length,...g.getImageData(0,0,1,1).data]);
 g.fillStyle=calls.length===1?'red':'blue';g.fillRect(0,0,v.w,v.h);
 return asPNG(c)
};
window.currentId=()=>cur.edit?.historyId;
window.checkFiles=async()=>{const p=plan();await confirmEdit(p);return (await prepareInput(usedRefs()[0],p,states.edit)).length};
window.inspectRefs=()=>[usedIndices(),mappedPrompt(states.edit)];
window.seedHistory=async()=>{
 const blob=await(await fetch('logo.png')).blob(), pic=await decode(blob);
 const a={name:'test',type:names.gen,model:models.qt,params:{...def(),prompt:'test'},cat:'未分类',w:pic.width,h:pic.height,prompt:'test',loras:[],thumb:await thumb(blob),blob};
 cur.gen=a;records.unshift(a);await persistHistory('gen',a);await loadStage();film()
};
guard(init)'''))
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
   page.on('pageerror',lambda err:errors.append(str(err)) or print(err.stack))
   page.goto(url)
   page.wait_for_selector('#pxlab-studio[data-ready="1"]')
   page.context.grant_permissions(['clipboard-read','clipboard-write'],origin=url.split('/',3)[0]+'//'+url.split('/')[2])
   page.set_default_timeout(3500)
   loc=page.locator
   page.hover('[data-tab=edit]')
   loc('#px-hint.shown').wait_for()
   assert '图片编辑' in loc('#px-hint').inner_text()
   page.keyboard.press('Escape')
   loc('#px-hint.shown').wait_for(state='detached')
   page.fill('#px-prompt','demo')
   page.click('#px-newCanvas')
   assert page.input_value('#px-prompt')==''
   assert not loc('#px-peGroup,#px-enhancedBox').count()
   page.click('[data-tab=settings]')
   page.wait_for_selector('#px-items [data-part=qt]')
   assert not loc('#px-items [data-part=pet],#px-items [data-part=pei],#px-items [data-part=pev],#px-items [data-part=pht],#px-items [data-part=phi]').count()
   assert '提示词增强' not in loc('#px-settings').inner_text()
   page.click('[data-tab=gen]')
   page.click('#px-openTpl')
   loc('#px-findTpl').wait_for()
   page.click('#px-exitTpl')
   page.evaluate('seedHistory()')
   record=loc('#px-film .record').first
   for active in ('true','false','true'):
    record.hover()
    record.locator('.quick button').first.click()
    record.locator('.quick button[aria-pressed="'+active+'"]').wait_for()
   print('asset toggle OK')
   page.click('[data-tab=lib]')
   page.click('#px-zoom')
   page.click('#px-bigCopy')
   loc("#px-copyStatus").filter(has_text="已复制图片").wait_for()
   assert page.evaluate("async()=> (await navigator.clipboard.read())[0].types.includes('image/png')")
   page.click('#px-back')
   page.click('[data-tab=expand]')
   assert page.input_value('#px-model')=='qt' and page.input_value('#px-steps')=='8'
   assert not loc('#px-lora').is_visible()
   page.select_option('#px-preset','1')
   assert page.input_value('#px-sampler')=='RES Multistep'
   assert page.input_value('#px-steps')=='8'
   page.click('[data-tab=lib]')
   page.click('#px-toEdit')
   loc('.refPic').first.wait_for()
   assert loc('#px-blank').is_visible()
   page.set_input_files('#px-file',[str(base/'app/logo.png')])
   ref=loc('.refPic')
   ref.nth(1).wait_for()
   assert loc('#px-blank').is_visible()
   assert not loc('#px-openTpl').is_visible()
   page.fill('#px-prompt','清空 @图1 ')
   loc("#px-clearPrompt").hover()
   loc("#px-hint.shown").wait_for()
   page.click('#px-clearPrompt')
   assert page.input_value('#px-prompt')=='' and ref.count()==2 and not loc('dialog[open]').count()
   assert loc('#px-char').inner_text().startswith('0 /')
   page.fill('#px-prompt','编辑 @图2 ')
   assert page.evaluate('inspectRefs()')==[[1],'编辑 <image1> ']
   assert page.is_enabled('#px-run')
   assert page.evaluate('checkFiles()')==1
   ref.first.drag_to(loc('#px-zone'))
   assert page.evaluate("checkFiles()")==2
   page.wait_for_selector('#px-one')
   assert page.evaluate('inspectRefs()')==[[0,1],'编辑 <image2> ']
   page.click('#px-newCanvas')
   assert ref.count()==2 and page.input_value('#px-prompt')=='' and loc('#px-blank').is_visible()
   ref.nth(1).click(button='right')
   menu=loc('.desktopCanvasMenu button')
   menu.filter(has_text='添加到画布').click()
   page.wait_for_selector('#px-one')
   assert page.evaluate('inspectRefs()')[0]==[1]
   page.click('#px-view')
   page.click('#px-scroll',button='right')
   assert menu.count()==menu.locator('svg').count()>0
   menu.filter(has_text='复制图片').click()
   loc("#px-copyStatus").filter(has_text="已复制图片").wait_for()
   page.click('#px-back')
   for count,prompt in enumerate(('first','second'),1):
    page.fill('#px-prompt',prompt)
    page.click('#px-run')
    loc('#px-film .record').nth(count-1).wait_for()
    page.wait_for_selector('main:not([inert])')
    assert page.input_value('#px-prompt')=='' and ref.count()==2
    assert page.evaluate('currentId()')
    if count==1:first=page.evaluate('currentId()')
   second=page.evaluate('currentId()')
   assert first!=second and page.evaluate('calls[1]')==['second',1,255,0,0,255]
   old=loc('#px-film .record .pic').nth(1)
   latest=loc('#px-film .record .pic').first
   page.fill('#px-prompt','keep')
   old.drag_to(loc('#px-zone'))
   page.wait_for_selector('main:not([inert])')
   assert page.evaluate('currentId()')==first and page.input_value('#px-prompt')=='keep'
   latest.drag_to(loc('#px-refs'))
   ref.nth(2).wait_for()
   assert page.evaluate('currentId()')==first
   old.click(button='right')
   menu.filter(has_text='添加到参考图').click()
   ref.nth(3).wait_for()
   page.fill('#px-prompt','use @图3 and @图4 ')
   assert page.evaluate('checkFiles()')==2
   page.click('#px-newCanvas')
   latest.drag_to(loc('#px-zone'))
   page.wait_for_selector('#px-one')
   assert page.evaluate('currentId()')==second
   for tab in ('sr','matte','expand'):
    page.click('[data-tab='+tab+']')
    page.set_input_files('#px-file',str(base/'app/logo.png'))
    page.wait_for_selector('#px-one')
    page.click('#px-newCanvas')
    page.wait_for_selector('#px-blank')
   assert page.input_value('#px-steps')=='8'
   assert page.input_value('#px-sampler')=='RES Multistep'
   import json
   # Load older edit manifests without changing the original application profile.
   for meta in (root/'History'/'ImageToImage').rglob('metadata.json'):
    row=json.loads(meta.read_text())
    assert row['result']['type']=='图片编辑'
    row['result']['type']='图生图'
    row['result']['params'].update(key='q',steps=40,scheduler='flux')
    meta.write_text(json.dumps(row))
   page.reload()
   page.wait_for_selector('#pxlab-studio[data-ready="1"]')
   page.click('[data-tab=edit]')
   latest.drag_to(loc('#px-zone'))
   page.wait_for_selector('#px-one')
   assert page.evaluate('currentId()')==second
   page.wait_for_selector('main:not([inert])')
   page.fill('#px-prompt','third')
   page.click('#px-run')
   loc('#px-film .record').nth(2).wait_for()
   page.wait_for_selector('main:not([inert])')
   assert page.evaluate('calls[0]')==['third',1,0,0,255,255]
   latest.click()
   page.wait_for_selector('main:not([inert])')
   assert ref.count()==0 and page.input_value('#px-prompt')=='third'
   assert page.input_value('#px-model')=='qt' and page.input_value('#px-steps')=='8'
   assert loc('#px-scaleRef').inner_text()=='调整尺寸'
   assert loc('#px-scaleRef').bounding_box()['y']>loc('#px-newCanvas').bounding_box()['y']
   page.click('#px-zone',button='right')
   menu.filter(has_text='调整尺寸').click()
   loc('#px-scaleBox').wait_for()
   page.keyboard.press('Escape')
   page.wait_for_selector('main:not([inert])')
   for target,label in [('sr','高清放大'),('matte','图片抠图'),('expand','图片扩展')]:
    page.click('#px-zone',button='right')
    assert not menu.filter(has_text='图片编辑').count()
    menu.filter(has_text=label).click()
    loc('#pxlab-studio[data-mode='+target+']').wait_for()
    page.wait_for_selector('main:not([inert])')
    page.wait_for_selector('#px-one')
    if target!='expand':
     page.click('[data-tab=edit]')
     page.wait_for_selector('#px-one')
   assert page.input_value('#px-prompt')=='保持画面不变，扩展内容'
   assert not loc('#px-upload').is_visible() and not loc('#px-outpaint').count()
   assert loc('#px-prompt').evaluate('e=>getComputedStyle(e).height')=='189px'
   buttons=[loc('#px-'+key).bounding_box() for key in ('newCanvas','crop','uploadCanvas')]
   assert all(a['y']+a['height']<b['y'] and a['x']==b['x'] for a,b in zip(buttons,buttons[1:])),buttons
   with page.expect_file_chooser() as chooser:page.click('#px-uploadCanvas')
   chooser.value.set_files(str(base/'app/logo.png'))
   page.wait_for_selector('main:not([inert])')
   page.click('#px-crop')
   page.wait_for_selector('#px-cropTools')
   page.keyboard.press('Escape')
   loc('#px-cropTools').wait_for(state='hidden')
   for side in ['L','R']:page.fill('#px-pad'+side,'21')
   page.click('#px-run')
   page.wait_for_selector('main:not([inert])')
   v,w,h=page.evaluate('requestTest')
   assert 'pe' not in v
   print('turbo',v,w,h)
   assert v['key']=='qt' and v['mode']=='edit' and v['steps']==8 and v['scheduler']=='manual'
   assert v['prompt']=='保持画面不变，扩展内容' and not v['loras'] and v['turboOutpaint'] and not v.get('expand')
   assert v['w']==w+42 and v['h']==h
   page.click('#px-xpPrevious')
   page.wait_for_selector('main:not([inert])')
   page.click('#px-newCanvas')
   page.wait_for_selector('#px-blank')
   loc('#px-film .record .pic').first.drag_to(loc('#px-zone'))
   page.wait_for_selector('#px-one')
   page.wait_for_selector('main:not([inert])')
   page.fill('#px-padR','32')
   page.fill('#px-prompt','远处出现山脉')
   page.click('#px-run')
   page.wait_for_selector('main:not([inert])')
   again,ww,hh=page.evaluate('requestTest')
   assert '远处出现山脉' in again['prompt'] and ww==w+42 and again['w']==ww+32 and not again['loras']
   print('history drag/drop, context menu, consecutive edit OK')
   for target,label in [('expand','图片扩展'),('sr','高清放大'),('matte','图片抠图'),('edit','图片编辑')]:
    page.click('[data-tab=gen]')
    if target=="expand":record.locator(".pic").click()
    page.wait_for_selector('#px-one')
    page.click('#px-zone',button='right')
    menu.filter(has_text=label).click()
    loc('#pxlab-studio[data-mode='+target+']').wait_for()
    page.wait_for_selector('main:not([inert])')
    if target=='edit':ref.first.wait_for()
    else:page.wait_for_selector('#px-one')
   print('legacy edit, clear button, tooltip and 4 canvas destinations OK')
   for width in (1920,1600,1451,1440,1366,1060,960,800,740,1500):
    page.set_viewport_size({'width':width,'height':940})
    page.wait_for_timeout(200)
    stats=page.evaluate("""()=>[...document.querySelectorAll('.bar nav button')].map(b=>{
      let r=b.getBoundingClientRect(),ico=b.querySelector('svg').getBoundingClientRect(),s=getComputedStyle(b);
      return [s.fontSize,s.fontWeight,ico.width,Math.round(r.x),Math.round(r.right),b.scrollWidth-b.clientWidth,r.y]})""")
    print('nav',width,stats[0],stats[-1],flush=True)
    if os.getenv('PIXEL_CAPTURE'):
     page.locator('.bar').screenshot(path=os.path.join(os.environ['PIXEL_CAPTURE'],str(width)+'.png'))
    assert all(x[:3]==['18px','700',20] and x[3]>=0 and x[4]<=width and x[5]<=1 for x in stats),stats
   for modal in (False,True):
    for target,label in [('edit','图片编辑'),('sr','高清放大'),('expand','图片扩展')]:
     page.click('[data-tab=lib]')
     card=loc('#px-media .tile .pic').last
     if modal:
      card.dblclick()
      loc('#px-fullImage').click(button='right')
     else:card.click(button='right')
     menu.filter(has_text='发送到'+label).click()
     loc('#pxlab-studio[data-mode='+target+']').wait_for()
     page.wait_for_selector('main:not([inert])')
     assert not loc('#px-large[open]').count()
     if target=='edit':ref.first.wait_for()
     else:page.wait_for_selector('#px-one')
   print('asset transfers OK')
   def mp(key):
    loc('#px-mp button[data-key="'+key+'"]').click()
    return page.evaluate('testPlan()')
   assert loc('#px-mp button').all_text_contents()==['原尺寸','1M','2M','3M','4M']
   assert mp('1M')['w']==1024
   page.click('#px-options button[data-key="16:9"]')
   for tier in (1,2,3,4):
    p=mp(str(tier)+'M')
    assert abs(p['w']*p['h']/1048576-tier)<.13 and not p['err'],p
   assert [p['w'],p['h']]==[2752,1536]
   page.click('#px-options button[data-key="原图"]')
   mp('原尺寸')
   page.fill('#px-padR','128')
   initial=page.evaluate('testPlan()')
   p=mp('1M')
   assert p['w']>1024 and p['h']<1024 and int(page.input_value('#px-w'))==p['w']
   restored=mp('原尺寸');assert restored==initial,(restored,initial)
   p=mp('1M')
   page.click('#px-run')
   page.wait_for_selector('main:not([inert])')
   payload=page.evaluate('requestTest[0]')
   assert [payload['w'],payload['h']]==[p['w'],p['h']]
   print('expansion target sizes OK')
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
