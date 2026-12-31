"""Use a fresh Chrome profile and synthetic local snapshot. No provider calls."""
from tempfile import TemporaryDirectory
from playwright.sync_api import sync_playwright
import os
with TemporaryDirectory() as profile, sync_playwright() as p:
    context = p.chromium.launch_persistent_context(profile, channel='chrome', headless=True)
    page = context.pages[0]
    page.goto(os.environ.get('TEST_URL','http://127.0.0.1:4318/'))
    page.evaluate('navigator.serviceWorker.ready.then(()=>true)')
    page.evaluate('navigator.serviceWorker.controller ? true : new Promise(r=>navigator.serviceWorker.oncontrollerchange=()=>r(true))')
    dev = context.new_cdp_session(page)
    errors = dev.send('Page.getInstallabilityErrors')['installabilityErrors']
    print('Installability errors', errors)
    assert not errors
    page.evaluate("""localStorage.setItem('openends',JSON.stringify([{report:{
        repo:'fixture/test',doi:'10.1234/test',date:'2026-12-31T00:00:00Z',
        task:{title:'Test saved report',detail:'Sample',link:'https://github.com/fixture/test'},
        checks:[],forks:[],plan:[{title:'Offline',minutes:10}],completed:[true],calls:0
    },events:[]}]))""")
    context.set_offline(True)
    page.reload(wait_until='domcontentloaded')
    page.wait_for_selector('#offline')
    assert page.is_disabled('#submit')
    page.click('#library')
    page.click('#saved button:first-child')
    assert page.is_checked('.step input')
    urls = page.evaluate("""async()=> (await Promise.all((await caches.keys()).map(async k=>
      (await (await caches.open(k)).keys()).map(r=>new URL(r.url).pathname)))).flat()""")
    assert set(urls)=={'/','/app.js','/style.css','/manifest.webmanifest','/icon-192.png','/icon-512.png'}
    context.set_offline(False)
    page.wait_for_selector('#offline',state='hidden')
    context.close()
    print('PASS offline reload, saved checklist, cache boundaries and reconnection')
