"""Browser regressions with controlled responses, no production model calls."""
import json
import os
from pathlib import Path
from playwright.sync_api import sync_playwright

BASE = os.environ.get('UI_URL', 'http://127.0.0.1:3012')
OUT = Path(os.environ.get('UI_OUTPUT', '/tmp/jianlian-reliability'))
OUT.mkdir(parents=True, exist_ok=True)
HEADER = {'headline': '记录B的原始判断', 'credibility': '中等', 'horizon': '1-3年',
          'paths': [{'name': '基准路径', 'prob': '中', 'summary': '逐步变化'}],
          'sources': [{'title': '可核验来源', 'url': 'https://example.com/study'}]}
BODY = '```future\n' + json.dumps(HEADER, ensure_ascii=False) + '\n```\n\n### 当前状态\n事实。\n### 三条路径\n错误路径\n### 观察信号\n信号。'
RECORD = {'id': 'record-b', 'question': '旧问题B：未来教育怎么变？', 'headline': HEADER['headline'], 'body': BODY,
          'model': 'kimi', 'createdAt': 1791100000000, 'reviewAt': 1800000000000, 'verdict': 'pending'}


def reply(text):
    return '\n'.join(json.dumps(e, ensure_ascii=False) for e in [{'type': 'text', 'text': text}, {'type': 'done'}]) + '\n'


def send(page, text):
    page.get_by_role('textbox', name='你的问题').fill(text)
    page.get_by_role('button', name='发送', exact=True).click()


with sync_playwright() as p:
    browser = p.chromium.launch(headless=True, executable_path=os.environ.get('CHROMIUM_EXECUTABLE'))
    try:
        page = browser.new_page(viewport={'width': 1440, 'height': 1000})
        errors = []
        page.on('pageerror', lambda e: errors.append(str(e)))
        page.route('**/api/events', lambda r: r.fulfill(status=202, body='{}'))
        page.goto(BASE, wait_until='networkidle')
        counts = []
        def complete(route):
            counts.append(len(route.request.post_data_json['messages']))
            route.fulfill(status=200, content_type='application/x-ndjson', body=reply('完整测试回答'))
        page.route('**/api/chat', complete)
        for n in range(1, 23):
            send(page, f'长对话测试 {n}')
            page.get_by_role('button', name='发送', exact=True).wait_for(state='attached')
        assert max(counts) <= 20, counts
        page.wait_for_function('JSON.parse(localStorage.getItem("jl_chats_anon_v1") || "[]")[0]?.messages.length === 44')
        page.reload(wait_until='networkidle')
        page.get_by_role('button', name='对话历史', exact=True).click()
        page.get_by_role('button', name='本机 · 长对话测试 1', exact=True).click()
        assert '长对话测试 22' in page.get_by_role('log').inner_text()
        assert '完整测试回答' in page.get_by_role('log').inner_text()
        page.screenshot(path=str(OUT / 'history-restored.png'))
        print('22 turns, bounded history, anonymous reload: PASS', flush=True)
        page.close()

        for name, width, height in [('desktop', 1440, 1000), ('phone', 390, 844), ('short', 320, 568)]:
            page = browser.new_page(viewport={'width': width, 'height': height})
            page.on('pageerror', lambda e: errors.append(str(e)))
            page.add_init_script('localStorage.setItem("fs_records_anon", ' + json.dumps(json.dumps([RECORD], ensure_ascii=False)) + ')')
            page.route('**/api/events', lambda r: r.fulfill(status=202, body='{}'))
            page.goto(BASE, wait_until='networkidle')
            held = []
            page.route('**/api/chat', lambda r: held.append(r))
            send(page, '当前问题A：解释协作。')
            page.get_by_role('button', name='停止生成', exact=True).wait_for()
            if width > 1000:
                page.get_by_role('button', name=RECORD['question'], exact=True).click()
            else:
                page.get_by_role('button', name='预测与复盘', exact=True).click()
                page.get_by_role('button', name='查看原文', exact=True).click()
            page.get_by_role('button', name='发送', exact=True).wait_for(state='attached')
            if held:
                try: held[0].fulfill(status=200, content_type='application/x-ndjson', body=reply('不应出现的新回答A'))
                except Exception: pass  # Browser already cancelled this request.
            page.wait_for_timeout(100)
            assert '不应出现的新回答A' not in page.get_by_role('log').inner_text()
            assert HEADER['headline'] in page.get_by_role('log').inner_text()
            assert not page.get_by_role('link', name='可核验来源', exact=False).is_visible()
            page.get_by_text('查看来源 (1)', exact=True).click()
            assert page.get_by_role('link', name='可核验来源', exact=False).is_visible()
            page.get_by_text('展开依据、信号和失效条件', exact=False).click()
            assert '错误路径' not in page.get_by_role('log').inner_text()
            assert page.get_by_role('log').inner_text().count('基准路径') == 2
            date = page.get_by_role('textbox', name='复盘日期')
            date = page.locator('input[aria-label="复盘日期"]').first
            date.fill('2027-02-03')
            page.wait_for_function('JSON.parse(localStorage.getItem("fs_records_anon"))[0].reviewAt === new Date("2027-02-03T09:00:00").getTime()')
            assert not page.locator('body').evaluate('(e) => e.scrollWidth > innerWidth')
            page.get_by_role('textbox', name='你的问题').fill('新问题')
            box = page.get_by_role('button', name='发送', exact=True).bounding_box()
            assert box['x'] >= 0 and box['x'] + box['width'] <= width
            assert box['y'] + box['height'] <= height
            page.screenshot(path=str(OUT / f'{name}-report.png'))
            page.close()
            print(name, 'switch isolation, sources, canonical paths, review date, send bounds: PASS', flush=True)
        assert not errors, errors
    finally:
        browser.close()
