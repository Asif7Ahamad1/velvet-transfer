"""Local Chromium WebRTC + OPFS + browser download, emulated mobile viewport.
   No actual Android handset or production traffic; synthetic files only."""
import hashlib, os, pathlib, tempfile, time
from playwright.sync_api import sync_playwright, expect
BASE=os.environ.get('VELVET_TEST_URL','http://127.0.0.1:8787')
RELAY=os.environ.get('VELVET_TEST_MODE')=='relay'
SIZE=2 if RELAY else 36
QUOTA=3 if RELAY else 40
def sha(path):
    with open(path,'rb') as f: return hashlib.file_digest(f,'sha256').hexdigest()
with sync_playwright() as p, tempfile.TemporaryDirectory() as temp:
    browser=p.chromium.launch(headless=True,executable_path=os.environ.get('CHROMIUM_PATH') or None,args=['--allow-loopback-in-peer-connection','--disable-features=WebRtcHideLocalIpsWithMdns','--disable-dev-shm-usage'])
    a=browser.new_context(reduced_motion='reduce',accept_downloads=True).new_page()
    b=browser.new_context(reduced_motion='reduce',accept_downloads=True,viewport={'width':393,'height':873},is_mobile=True,has_touch=True).new_page()
    for page in [a,b]:
        page.add_init_script('const Native=window.RTCPeerConnection;window.RTCPeerConnection=class extends Native {constructor(c){super({...c,iceServers:[]})}};')
        page.on('pageerror',lambda e:print('PAGE ERROR:',e,flush=True))
    b.add_init_script("window.showSaveFilePicker=undefined;window.showDirectoryPicker=undefined;navigator.storage.estimate=async()=>({quota:"+str(QUOTA)+"*1024**2,usage:0});")
    a.goto(BASE);b.goto(BASE)
    paths=[]
    for i in range(2):
        path=pathlib.Path(temp)/('video-%d.bin'%i)
        with path.open('wb') as f:
            block=bytes((k+i)%251 for k in range(1024*1024))
            for j in range(SIZE): f.write(block)
        paths.append(path)
    a.locator('input[type=file]').first.set_input_files([str(x) for x in paths])
    expect(a.locator('#connection-mode')).to_have_value('auto')
    a.get_by_role('button',name='Create pairing code').click()
    expect(a.get_by_test_id('pair-code')).to_be_visible(timeout=15000)
    b.get_by_role('button',name='Receive',exact=True).last.click()
    b.locator('#pair-code').fill(a.get_by_test_id('pair-code').inner_text())
    b.get_by_role('button',name='Connect to sender').click()
    expect(a.get_by_test_id('verification')).to_be_visible(timeout=100000)
    expect(b.get_by_test_id('verification')).to_be_visible(timeout=30000)
    assert a.get_by_test_id('verification').inner_text()==b.get_by_test_id('verification').inner_text()
    a.get_by_role('button',name='Codes match — send file list').click()
    expect(b.get_by_role('heading',name='Incoming transfer')).to_be_visible(timeout=15000)
    if RELAY: b.locator('#save-mode').select_option('rolling')
    else: expect(b.locator('#save-mode')).to_have_value('rolling')
    b.get_by_role('button',name='Accept transfer').click()
    t=time.monotonic()
    for i,path in enumerate(paths):
        expect(b.get_by_role('heading',name='Save this file to continue')).to_be_visible(timeout=120000)
        row=b.locator('.result').nth(i)
        expect(row.get_by_role('button',name='Saved — continue')).to_be_disabled()
        with b.expect_download(timeout=30000) as d:
            row.get_by_role('button',name='Save to device').click()
        out=pathlib.Path(temp)/('received-%d.bin'%i);d.value.save_as(out)
        assert sha(path)==sha(out)
        b.once('dialog',lambda d:d.accept())
        row.get_by_role('button',name='Saved — continue').click()
        expect(row.get_by_text('download confirmed',exact=False)).to_be_visible(timeout=30000)
        print('Verified browser download',path.name,flush=True)
    expect(b.get_by_role('heading',name='All items verified')).to_be_visible(timeout=30000)
    expect(a.get_by_role('heading',name='All items verified')).to_be_visible(timeout=30000)
    assert b.evaluate("""async()=>{const d=await (await navigator.storage.getDirectory()).getDirectoryHandle('velvet-temporary');for await(const k of d.keys())return false;return true;}""")
    print('PASS:',SIZE*2,'MiB', 'encrypted relay' if RELAY else 'direct WebRTC', 'two verified downloads and temporary storage cleared; seconds',round(time.monotonic()-t,2),flush=True)
    browser.close()
