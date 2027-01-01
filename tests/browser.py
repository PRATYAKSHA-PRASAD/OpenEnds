"""Opt-in live smoke test. Uses public metadata, Produck calls and direct fallback."""
import json
import sys, os
from playwright.sync_api import sync_playwright

case = sys.argv[1] if len(sys.argv) > 1 else 'bert'
assert case in ('bert', 'hf')
with sync_playwright() as p:
    browser = p.chromium.launch(channel='chrome', headless=True)
    page = browser.new_page(viewport={'width': 1320, 'height': 920})
    errors = []
    page.on('pageerror', lambda error: errors.append(str(error)))
    page.goto(os.environ.get('TEST_URL','http://127.0.0.1:4318/'))
    page.wait_for_selector('#status.on')
    assert page.evaluate('document.documentElement.scrollWidth <= innerWidth')
    page.set_viewport_size({'width': 375, 'height': 812})
    page.click('[data-example=bert]')
    page.fill('[name=doi]', 'invalid')
    page.click('#submit')
    page.wait_for_selector('#error:has-text("Enter a DOI")')
    page.click('[data-example=' + case + ']')
    if case == 'bert':page.fill('[name=target]', 'Table 2 · SQuAD 1.1 Test F1 93.2')
    page.click('#options summary')
    page.fill('[name=idea]', 'multilingual BERT')
    page.fill('[name=hours]', '6')
    page.select_option('[name=hardware]', 'GPU')
    page.check('[name=fallback]')
    page.click('#submit')
    page.wait_for_selector('#report .next', timeout=110000)
    assert page.evaluate('document.documentElement.scrollWidth <= innerWidth')
    page.check('.step:first-of-type input')
    page.click('#save')
    with page.expect_download() as download:
        page.click('#export')
    snapshot = json.loads(download.value.path().read_text(encoding='utf-8'))
    report = snapshot['report']
    assert report['paper']['via'] == 'Produck · openalex'
    assert report['project']['via'] == 'Produck · github'
    assert report['project']['archived'] == (case == 'bert')
    assert report['citations']['works'] and report['related']['works']
    assert report['completed'][0] and report['hardware'] == 'GPU'
    assert report['calls'] <= (22 if report['target'] else 12) and report['requests'] <= (55 if report['target'] else 40)
    if case == 'bert':
        assert report['forks']
        assert len(report['repro']['rows']) == 8
        assert page.locator('#checklist .item').count() == 8
        assert any(f['path'].endswith('.py') for f in report['repro']['inspected'])
        mention = next(c for c in report['checks'] if c['label'] == 'Paper and code link')
        assert mention['value'] == 'README mentions this paper'
        assert mention['source'] == 'Produck · github'
        assert page.locator('#evidence blockquote').inner_text() == mention['excerpt']
        assert report['plan'][-1]['title'] == report['task']['title']
    else:
        assert any(c['label'] == 'Pull requests sampled' and c['source'] for c in report['checks'])
    if case=='hf':
        assert not report['task']['title'].startswith('#52527 ')
    page.reload()
    page.click('#library')
    page.click('#saved button:first-child')
    assert page.is_checked('.step:first-of-type input')
    page.set_viewport_size({'width': 1280, 'height': 920})
    page.click('.jumps button:has-text("Activity")')
    assert page.is_visible('#events')
    page.click('#back')
    assert page.input_value('[name=hours]') == '6'
    assert not errors, errors
    browser.close()
    print('PASS', case, report['calls'], 'provider attempts', report['requests'], 'requests')
