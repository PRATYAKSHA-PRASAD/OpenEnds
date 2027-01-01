"""Use a fresh Chrome profile and recorded examples and a synthetic local snapshot. No provider calls."""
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
        citations:{works:[{title:'Later work',date:'2026-01-01',url:'https://openalex.org/W123'}]},
        related:{works:[{title:'Later work',date:'2026-01-01',url:'https://openalex.org/W123'}]},idea:'example',
        checks:[],forks:[],plan:[{title:'Offline',minutes:10}],completed:[true],calls:0
    },events:[]}]))""")
    context.set_offline(True)
    page.reload(wait_until='domcontentloaded')
    page.wait_for_selector('#offline')
    assert page.is_disabled('#submit')
    page.click('#library')
    for title,expected in [('BERT','No code changes'),('Transformers','Audit the setup'),('Missing DOI','Fork comparison incomplete')]:
        page.click('#samples button:has-text("'+title+'")')
        assert 'Recorded example' in page.text_content('#report .kicker')
        assert expected in page.inner_text('.next h3')
        assert page.locator('#checklist .item').count()==8
        if title=='BERT':
            assert '93.2' in page.inner_text('#checklist')
            page.check('.step:first-of-type input')
            page.click('#save')
        page.click('#library')
    page.click('#samples button:has-text("BERT")')
    assert page.is_checked('.step:first-of-type input')
    page.click('#library')
    page.click('#saved button:has-text("fixture/test")')
    assert page.is_checked('.step input')
    page.set_viewport_size({'width':375,'height':812})
    page.click('.matrix summary')
    assert page.locator('.matrix tbody tr').count()==2
    page.fill('[aria-label="Dataset for Later work"]','SQuAD')
    page.select_option('.matrix select','Tests')
    assert page.evaluate('document.documentElement.scrollWidth <= innerWidth')
    page.click('#save')
    page.reload(wait_until='domcontentloaded')
    page.click('#library')
    page.click('#saved button:has-text("fixture/test")')
    page.click('.matrix summary')
    assert page.input_value('[aria-label="Dataset for Later work"]')=='SQuAD'
    assert page.input_value('.matrix select')=='Tests'
    urls = page.evaluate("""async()=> (await Promise.all((await caches.keys()).map(async k=>
      (await (await caches.open(k)).keys()).map(r=>new URL(r.url).pathname)))).flat()""")
    assert set(urls)=={'/','/examples.json','/app.js','/threads.js','/style.css','/manifest.webmanifest','/icon-192.png','/icon-512.png'}
    context.set_offline(False)
    page.wait_for_selector('#offline',state='hidden')
    context.close()
    print('PASS offline reload, saved checklist, cache boundaries and reconnection')
