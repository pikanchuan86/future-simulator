"""Regression checks for failed streams, record isolation and retry."""
import json
import os
from playwright.sync_api import sync_playwright

URL = os.environ.get('UI_URL', 'http://127.0.0.1:3000')
OUT = os.environ.get('UI_OUTPUT', '/tmp/jianlian-errors')
os.makedirs(OUT, exist_ok=True)
header = {'headline': '测试结论：考试评价将逐步调整。', 'credibility': '较高', 'paths': []}


def stream(events):
    return '\n'.join(json.dumps(e, ensure_ascii=False) for e in events) + '\n'


with sync_playwright() as p:
    browser = p.chromium.launch(headless=True)
    for viewport in [{'width': 1440, 'height': 1000}, {'width': 390, 'height': 844}]:
        for name, status, events in [
            ('engine', 200, [{'type': 'error', 'text': 'private upstream detail'}, {'type': 'done'}]),
            ('partial', 200, [{'type': 'result', 'data': header}, {'type': 'error', 'text': 'failure'}]),
            ('empty', 200, [{'type': 'done'}]),
            ('truncated', 200, [{'type': 'result', 'data': header}]),
            ('http', 503, []),
            ('legacy', 200, [{'type': 'text', 'text': '**[错误]** 推演引擎现在有点忙,请稍后重试。'}, {'type': 'done'}]),
        ]:
            page = browser.new_page(viewport=viewport)
            analytics = []
            def track(route):
                analytics.append(route.request.post_data or '')
                route.fulfill(status=202, body='{}')
            page.route('**/api/events', track)
            page.route('**/api/chat', lambda r: r.fulfill(status=status, content_type='application/x-ndjson', body=stream(events)))
            page.goto(URL, wait_until='networkidle')
            page.get_by_role('textbox', name='你的问题').fill('未来中考会怎么变')
            page.get_by_role('button', name='发送', exact=True).click()
            page.get_by_role('button', name='重新尝试', exact=True).wait_for()
            assert page.locator('.assistant-answer').get_by_role('alert').is_visible()
            assert page.get_by_text('建联报告', exact=True).count() == 0
            assert page.get_by_text('这次回答有帮助吗?', exact=True).count() == 0
            assert 'private upstream detail' not in page.locator('body').inner_text()
            assert not page.evaluate('JSON.parse(localStorage.getItem("fs_records_anon") || "[]").length')
            assert not any('question_complete' in e for e in analytics)
            assert page.locator('body').evaluate('(e) => e.scrollWidth <= innerWidth')
            if name == 'engine':
                page.screenshot(path=f'{OUT}/error-{viewport["width"]}.png')
                validated = dict(header, credibility='较低', credibility_reason='未完成联网核验。')
                page.unroute('**/api/chat')
                page.route('**/api/chat', lambda r: r.fulfill(status=200, content_type='application/x-ndjson', body=stream([
                    {'type': 'text', 'text': '```future\n' + json.dumps(header, ensure_ascii=False) + '\n```\n测试正文'},
                    {'type': 'result', 'data': validated}, {'type': 'done'},
                ])))
                page.get_by_role('button', name='重新尝试', exact=True).click()
                page.get_by_text(header['headline'], exact=True).wait_for()
                page.wait_for_timeout(300)
                records = page.evaluate('JSON.parse(localStorage.getItem("fs_records_anon") || "[]")')
                assert len(records) == 1 and records[0]['credibility'] == '较低'
                assert page.locator('.assistant-answer').get_by_role('alert').count() == 0
            print(viewport['width'], name, 'OK', flush=True)
            page.close()
    page = browser.new_page(viewport={'width': 1440, 'height': 1000})
    old_records = [
        {'id': 'legacy-error', 'headline': '*[错误]** 推演引擎现在有点忙,请稍后重试。', 'question': '错误的旧记录', 'verdict': 'pending', 'reviewAt': 0},
        {'id': 'valid', 'headline': '正常预测', 'question': '保留正常记录', 'verdict': 'pending', 'reviewAt': 0},
    ]
    page.add_init_script('localStorage.setItem("fs_records_anon", ' + json.dumps(json.dumps(old_records, ensure_ascii=False)) + ');')
    page.route('**/api/events', lambda r: r.fulfill(status=202, body='{}'))
    page.goto(URL, wait_until='networkidle')
    page.get_by_role('button', name='预测与复盘', exact=False).first.click()
    assert page.get_by_role('dialog').get_by_text('错误的旧记录', exact=True).count() == 0
    assert page.get_by_role('dialog').get_by_text('保留正常记录', exact=True).count() == 1
    assert page.evaluate('JSON.parse(localStorage.getItem("fs_records_anon")).length') == 2
    print('legacy quarantine preserves original data OK', flush=True)
    browser.close()
