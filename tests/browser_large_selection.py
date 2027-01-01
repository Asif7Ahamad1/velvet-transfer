"""Local browser UI: 300 selected files, paginated list, direct auto mode and wake-lock control."""
import os, pathlib, tempfile
from playwright.sync_api import sync_playwright, expect
BASE=os.environ.get('VELVET_TEST_URL','http://127.0.0.1:8787')
with sync_playwright() as p,tempfile.TemporaryDirectory() as tmp:
    browser=p.chromium.launch(headless=True,executable_path=os.environ.get('CHROMIUM_PATH') or None,args=['--disable-dev-shm-usage'])
    page=browser.new_context(reduced_motion='reduce',viewport={'width':393,'height':873},is_mobile=True,has_touch=True).new_page()
    page.goto(BASE)
    files=[]
    for i in range(300):
        f=pathlib.Path(tmp)/('photo-%03d.jpg'%i);f.write_bytes(b'synthetic-data');files.append(str(f))
    page.locator('input[type=file]').first.set_input_files(files)
    expect(page.get_by_text('300 items',exact=True)).to_be_visible()
    expect(page.get_by_text('Page 1 of 6',exact=True)).to_be_visible()
    assert page.locator('.items .file-row').count()==50
    page.get_by_role('button',name='Next files').click()
    expect(page.get_by_text('Page 2 of 6',exact=True)).to_be_visible()
    expect(page.get_by_text('photo-050.jpg',exact=True)).to_be_visible()
    page.get_by_role('button',name='Remove photo-050.jpg').click()
    expect(page.get_by_text('299 items',exact=True)).to_be_visible()
    expect(page.get_by_text('Automatic selected Direct for this larger batch.')).to_be_visible()
    page.get_by_role('button',name='Create pairing code').click()
    expect(page.get_by_test_id('pair-code')).to_be_visible(timeout=20000)
    wake=page.get_by_role('checkbox',name='Keep screen awake during transfer',exact=False)
    expect(wake).to_be_visible();wake.check();expect(wake).to_be_checked()
    page.get_by_role('button',name='Cancel transfer').click()
    expect(page.get_by_role('heading',name='Transfer cancelled')).to_be_visible()
    expect(wake).to_have_count(0)
    print('PASS: 300 files selected, 50 per page, later-page removal, Automatic selected Direct, opt-in screen awake visible, cancel resets the transfer',flush=True)
    browser.close()
