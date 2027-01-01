"""Run against a localhost Worker. Uses only generated test bytes."""
import os, pathlib, tempfile, hashlib, sys, time
from playwright.sync_api import sync_playwright, expect
BASE=os.environ.get("VELVET_TEST_URL","http://127.0.0.1:8787")
def main():
    with sync_playwright() as p:
        args=[]
        if os.environ.get('VELVET_BRAVE_TEST')=='1':
            args=['--allow-loopback-in-peer-connection','--no-sandbox','--disable-dev-shm-usage','--single-process','--no-zygote','--disable-gpu','--disable-background-networking']
        elif os.environ.get('VELVET_RESTRICTED_TEST_BROWSER')=='1':
            args=['--allow-loopback-in-peer-connection','--disable-features=WebRtcHideLocalIpsWithMdns','--no-sandbox','--disable-dev-shm-usage','--single-process','--no-zygote','--disable-gpu','--disable-background-networking']
        print('Launching Chromium',flush=True)
        browser=p.chromium.launch(headless=True,executable_path=os.environ.get("CHROMIUM_PATH") or None,args=args)
        print('Chromium launched',flush=True)
        sender=browser.new_context(reduced_motion='reduce',viewport={'width':1440,'height':1000},accept_downloads=True).new_page()
        receiver=browser.new_context(reduced_motion='reduce',viewport={'width':420,'height':900},accept_downloads=True).new_page()
        for name,page in [('sender',sender),('receiver',receiver)]:
            page.add_init_script("const Native=window.RTCPeerConnection;window.__peers=[];window.RTCPeerConnection=class extends Native {constructor(...args){super(...args);window.__peers.push(this);this.addEventListener('icecandidate',e=>console.log('ICE',e.candidate?.type||'done'));this.addEventListener('iceconnectionstatechange',()=>console.log('ICE STATE',this.iceConnectionState));this.addEventListener('signalingstatechange',()=>console.log('SIGNAL STATE',this.signalingState));}}")
            if os.environ.get('VELVET_TEST_MODE')=='auto': page.add_init_script("window.RTCPeerConnection=class{constructor(){throw Error('WebRTC disabled for compatibility regression test')}};")
            page.on('pageerror',lambda e,n=name: print(n,'PAGE ERROR',str(e),flush=True))
            page.on('console',lambda m,n=name: print(n,m.type,m.text[:200],flush=True) if m.type=='error' or m.text.startswith(('ICE','SIGNAL STATE')) else None)
        print('Opening two browser contexts',flush=True)
        sender.goto(BASE,timeout=30000);receiver.goto(BASE,timeout=30000)
        print('Both pages loaded',flush=True)
        expect(sender.get_by_role('heading',name='Beautifully simple. Effortlessly shared.')).to_be_visible()
        data=bytes((i*13)%256 for i in range(1024*1024+17))
        with tempfile.TemporaryDirectory() as tmp:
            path=pathlib.Path(tmp)/'sample.bin';path.write_bytes(data)
            sender.locator('input[type=file]').first.set_input_files(str(path))
            sender.get_by_role('button',name='Text',exact=True).click()
            sender.locator('#share-text').fill('Hello from Velvet — direct text transfer 🔐')
            sender.get_by_role('button',name='Add text to transfer').click()
            if os.environ.get('VELVET_TEST_MODE')=='relay': sender.locator('#connection-mode').select_option('relay')
            elif os.environ.get('VELVET_TEST_MODE')!='auto': sender.locator('#connection-mode').select_option('direct')
            sender.get_by_role('button',name='Create pairing code').click()
            expect(sender.get_by_test_id('pair-code')).to_be_visible(timeout=15000)
            code=sender.get_by_test_id('pair-code').inner_text();print('Pair created',flush=True)
            sender.wait_for_timeout(1500)
            receiver.get_by_role('button',name='Receive',exact=True).last.click()
            receiver.locator('#pair-code').fill(code)
            receiver.get_by_role('button',name='Connect to sender').click()
            print('Receiver joined; waiting for WebRTC',flush=True)
            try:
                expect(sender.get_by_test_id('verification')).to_be_visible(timeout=100000)
            except Exception:
                for name,page in [('sender',sender),('receiver',receiver)]:
                    print(name,page.evaluate("window.__peers.map(p=>({ice:p.iceConnectionState,gather:p.iceGatheringState,signal:p.signalingState,local:p.localDescription?.type,remote:p.remoteDescription?.type,candidates:(p.localDescription?.sdp.match(/a=candidate:/g)||[]).length}))"),flush=True)
                raise
            expect(receiver.get_by_test_id('verification')).to_be_visible(timeout=45000)
            assert sender.get_by_test_id('verification').inner_text()==receiver.get_by_test_id('verification').inner_text(), 'Verification mismatch'
            sender.get_by_role('button',name='Codes match — send file list').click()
            expect(receiver.get_by_role('heading',name='Incoming transfer')).to_be_visible(timeout=10000)
            assert 'sample.bin' in receiver.locator('.incoming-items').inner_text()
            assert 'Shared text' in receiver.locator('.incoming-items').inner_text()
            receiver.locator('#save-mode').select_option('memory')
            receiver.get_by_role('button',name='Accept transfer').click()
            expect(receiver.get_by_role('heading',name='All items verified')).to_be_visible(timeout=90000)
            expect(sender.get_by_role('heading',name='All items verified')).to_be_visible(timeout=90000)
            expect(receiver.locator('.received-text')).to_have_text('Hello from Velvet — direct text transfer 🔐')
            with receiver.expect_download() as d:
                receiver.get_by_role('button',name='Save to device').click()
            received=pathlib.Path(tmp)/'received.bin';d.value.save_as(received)
            assert hashlib.sha256(received.read_bytes()).digest()==hashlib.sha256(data).digest()
            if os.environ.get('VELVET_TEST_MODE') in ('relay','auto'):
                expect(sender.get_by_role('button',name='Send more files')).to_be_visible()
                sender.get_by_role('button',name='Send more files').click()
                path2=pathlib.Path(tmp)/'second.bin';data2=bytes(i%239 for i in range(2*1024*1024+13));path2.write_bytes(data2)
                sender.locator('input[type=file]').first.set_input_files(str(path2))
                sender.get_by_role('button',name='Send files to connected device').click()
                expect(receiver.get_by_role('heading',name='Incoming transfer')).to_be_visible(timeout=10000)
                assert 'second.bin' in receiver.locator('.incoming-items').inner_text()
                receiver.locator('#save-mode').select_option('memory')
                receiver.get_by_role('button',name='Accept transfer').click()
                expect(receiver.get_by_role('heading',name='All items verified')).to_be_visible(timeout=90000)
                expect(sender.get_by_role('heading',name='All items verified')).to_be_visible(timeout=90000)
                with receiver.expect_download() as d2:
                    receiver.get_by_role('button',name='Save to device').last.click()
                received2=pathlib.Path(tmp)/'received2.bin';d2.value.save_as(received2)
                assert hashlib.sha256(received2.read_bytes()).digest()==hashlib.sha256(data2).digest()
                expect(receiver.locator('.received-text')).to_have_text('Hello from Velvet — direct text transfer 🔐')
                print('PASS: browser automatic compatibility and two separately approved batches, download hashes match, no second pairing',flush=True)
            else:
                print('PASS: actual WebRTC two-context binary + text, matching verification code, receiver consent, SHA-256 download match',flush=True)
        browser.close()
if __name__=='__main__': main()
