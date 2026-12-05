"""Bounded end-to-end checks against the isolated stack and local model."""
import json
import os
import time
import urllib.request
from pathlib import Path
from playwright.sync_api import sync_playwright

BASE = os.environ.get('UI_URL', 'http://127.0.0.1:3012')
HARNESS = os.environ.get('HARNESS_URL', 'http://127.0.0.1:8792')
OUT = Path(os.environ.get('UI_OUTPUT', '/tmp/jianlian-reliability'))
OUT.mkdir(parents=True, exist_ok=True)


def health():
    with urllib.request.urlopen(HARNESS + '/health', timeout=5) as response:
        return json.load(response)


with sync_playwright() as p:
    browser = p.chromium.launch(headless=True, executable_path=os.environ.get('CHROMIUM_EXECUTABLE'))
    try:
        page = browser.new_page(viewport={'width': 1440, 'height': 1000})
        page.route('**/api/events', lambda r: r.fulfill(status=202, body='{}'))
        page.goto(BASE, wait_until='networkidle')
        page.get_by_role('textbox', name='你的问题').fill('请详细介绍计算机网络的基本原理，分十节讲解，每节至少两百字。')
        page.get_by_role('button', name='发送', exact=True).click()
        deadline = time.monotonic() + 30
        while health()['activeRuns'] == 0:
            assert time.monotonic() < deadline, 'No backend task started'
            page.wait_for_timeout(200)
        page.wait_for_function('() => Array.from(document.querySelectorAll("[role=log] .prose")).some(e => e.textContent.length > 30)', timeout=45000)
        assert health()['activeRuns'] > 0, 'Answer finished before cancellation test'
        started = time.monotonic()
        page.get_by_role('button', name='停止生成', exact=True).click()
        while health()['activeRuns']:
            assert time.monotonic() - started < 8, 'Cancelled backend task stayed active'
            page.wait_for_timeout(100)
        elapsed = round(time.monotonic() - started, 2)
        assert '已停止生成' in page.get_by_role('log').inner_text()
        print(f'Real UI cancellation released owned runtime in {elapsed}s: PASS', flush=True)

        for label, messages in [
            ('long-history', [{'role': 'user' if n % 2 == 0 else 'assistant', 'content': '简短测试'} for n in range(40)] + [{'role': 'user', 'content': '你好，请用一句话回应。'}]),
            ('natural-forecast', [{'role': 'user', 'content': '中考会取消吗？'}]),
        ]:
            started = time.monotonic()
            response = page.request.post(BASE + '/api/chat', data={'messages': messages, 'model': 'kimi', 'lang': 'zh'}, timeout=180000)
            assert response.status == 200, (label, response.status)
            events = [json.loads(line) for line in response.text().splitlines() if line.strip()]
            (OUT / f'live-{label}.json').write_text(json.dumps(events, ensure_ascii=False, indent=2))
            assert not any(e['type'] == 'error' for e in events), (label, events)
            assert any(e['type'] == 'done' for e in events), (label, 'missing done')
            assert any(e['type'] == 'text' and e.get('text') for e in events), (label, 'missing text')
            if label == 'natural-forecast':
                result = next(e['data'] for e in events if e['type'] == 'result')
                assert len(result.get('paths', [])) >= 2, result
                assert result.get('sources'), 'No forecast sources'
            print(f'{label} complete in {round(time.monotonic() - started, 1)}s: PASS', flush=True)
        assert health()['ok']
    finally:
        browser.close()
