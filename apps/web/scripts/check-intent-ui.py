"""Server intent wins over client rules and survives a browser reload."""
import json
import os
from pathlib import Path
from playwright.sync_api import sync_playwright

BASE = os.environ.get('UI_URL', 'http://127.0.0.1:3012')
OUT = Path(os.environ.get('UI_OUTPUT', '/tmp/jianlian-intent'))
OUT.mkdir(parents=True, exist_ok=True)
HEADER = {'headline': '测试中的第二条路径', 'credibility': '中等', 'horizon': '1-3年',
          'paths': [{'name': '替代路径', 'prob': '中', 'summary': '逐步调整'}]}

with sync_playwright() as p:
    browser = p.chromium.launch(headless=True, executable_path=os.environ.get('CHROMIUM_EXECUTABLE'))
    try:
        for width, height in [(1440, 1000), (390, 844)]:
            for intent, question, text in [
                ('normal', '把未来三年AI将替代部分工作改写得更客观', '未来三年，AI可能改变部分岗位的工作内容。'),
                ('future', '再给一种可能的情景', '```future\n' + json.dumps(HEADER, ensure_ascii=False) + '\n```\n情景依据。'),
            ]:
                page = browser.new_page(viewport={'width': width, 'height': height})
                errors = []
                page.on('pageerror', lambda e: errors.append(str(e)))
                page.route('**/api/events', lambda r: r.fulfill(status=202, body='{}'))
                events = [{'type': 'intent', 'text': intent}, {'type': 'text', 'text': text}, {'type': 'done'}]
                page.route('**/api/chat', lambda r: r.fulfill(content_type='application/x-ndjson', body='\n'.join(json.dumps(e, ensure_ascii=False) for e in events) + '\n'))
                page.goto(BASE, wait_until='networkidle')
                page.get_by_role('textbox', name='你的问题').fill(question)
                page.get_by_role('button', name='发送', exact=True).click()
                page.get_by_role('button', name='发送', exact=True).wait_for(state='attached')
                page.wait_for_function('(intent) => JSON.parse(localStorage.getItem("jl_chats_anon_v1") || "[]")[0]?.messages[1]?.intent === intent', arg=intent)
                records = page.evaluate('JSON.parse(localStorage.getItem("fs_records_anon") || "[]")')
                assert len(records) == (1 if intent == 'future' else 0), records
                page.reload(wait_until='networkidle')
                if width > 1000:
                    page.get_by_role('button', name='对话历史', exact=True).click()
                else:
                    page.get_by_role('button', name='资料与复盘', exact=True).click()
                    page.get_by_role('menuitem', name='对话历史', exact=True).click()
                page.get_by_role('button', name='本机 · ' + question, exact=True).click()
                log = page.get_by_role('log').inner_text()
                assert ('建联报告' in log) == (intent == 'future'), log
                assert 'jianlian-intent' not in log
                assert not page.locator('body').evaluate('(e) => e.scrollWidth > innerWidth')
                page.screenshot(path=str(OUT / f'intent-{intent}-{width}.png'))
                assert not errors, errors
                print(f'{width}px {intent}: server decision, saved records, reload PASS', flush=True)
                page.close()
    finally:
        browser.close()
