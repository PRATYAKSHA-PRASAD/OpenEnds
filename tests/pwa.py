"""Use a fresh Chrome profile and recorded examples and a synthetic local snapshot. No provider calls."""
from tempfile import TemporaryDirectory
from playwright.sync_api import sync_playwright
import os, json
with TemporaryDirectory() as profile, sync_playwright() as p:
    context = p.chromium.launch_persistent_context(profile, channel='chrome', headless=True)
    page = context.pages[0]
    errors=[]
    page.on('pageerror',lambda error:errors.append(str(error)))
    page.emulate_media(reduced_motion='reduce')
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
            page.set_viewport_size({'width':375,'height':812})
            assert page.evaluate('document.documentElement.scrollWidth <= innerWidth')
            page.click('[data-key=repo]')
            assert 'BERT:' in page.inner_text('#drawer blockquote')
            assert page.locator('#drawer a').first.get_attribute('href').endswith('#L1098')
            page.keyboard.press('Escape')
            page.wait_for_function("document.activeElement.dataset.key==='repo'")
            page.click('[data-view=list]')
            page.locator('[data-key=Settings]').press('Enter')
            assert page.evaluate("document.activeElement.id==='drawerTitle'")
            page.fill('#drawer textarea','<b>local seed clue</b>')
            page.fill('#drawer input','https://example.org/test')
            page.click('#drawer .add button')
            assert page.locator('#drawer .yours a, #drawer .yours b').count()==0
            page.keyboard.press('Escape')
            assert 'Added by you' in page.inner_text('.thread-list')
            page.click('[data-view=map]')
            with page.expect_download() as download:
                page.click('#export')
            saved=json.loads(download.value.path().read_text(encoding='utf8'))['report']
            assert saved['userEvidence']['Settings'][0]['note']=='<b>local seed clue</b>'
            assert 'local seed clue' not in json.dumps(saved['repro'])
            page.set_viewport_size({'width':1280,'height':900})
            for field,value in [('metric','SQuAD test F1'),('reference','93.2'),('score','92'),('environment','Private machine'),('command','python evaluate.py')]:
                page.fill('.experiment [name='+field+']',value)
            page.click('.experiment button')
            assert '1.2 below paper' in page.inner_text('.runEntry')
            with page.expect_download() as download:
                page.click('#markdown')
            report=download.value.path().read_text(encoding='utf8')
            assert '1.2 below paper' in report and 'Private machine' not in report and 'python evaluate.py' not in report
            assert '93.2' in report and 'README.md#L1098' in report and 'Recorded example' in report
            page.evaluate("window.print=()=>window.dispatchEvent(new Event('afterprint'))")
            page.click('#pdf')
            assert page.locator('.printReport').count()==0
            page.check('.step:first-of-type input')
            page.click('#save')
        page.click('#library')
    page.click('#samples button:has-text("BERT")')
    assert page.is_checked('.step:first-of-type input')
    assert 'python evaluate.py' in page.inner_text('.runEntry')
    assert 'Added by you' in page.inner_text('[data-key=Settings]')
    page.click('[data-key=Settings]')
    page.click('#drawer .yours .plain')
    page.keyboard.press('Escape')
    assert 'Partly found' in page.inner_text('[data-key=Settings]')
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
    assert not errors,errors
    context.close()
    print('PASS offline reload, saved checklist, cache boundaries and reconnection')
