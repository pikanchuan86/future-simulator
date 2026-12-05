import json
import os
from playwright.sync_api import sync_playwright

OUT = os.environ.get('UI_OUTPUT', '/tmp/jianlian-ui-check')
os.makedirs(OUT, exist_ok=True)
with sync_playwright() as p:
    browser = p.chromium.launch(headless=True, executable_path=os.environ.get('CHROMIUM_EXECUTABLE'))
    for name, width, height, scheme in [
        ('desktop', 1440, 1000, 'light'), ('mobile', 390, 844, 'light'),
        ('small-mobile', 320, 568, 'light'), ('tablet', 768, 1024, 'light'),
        ('dark', 1440, 900, 'dark'), ('keyboard', 390, 440, 'light'),
    ]:
        page = browser.new_page(viewport={'width': width, 'height': height}, color_scheme=scheme)
        errors = []
        page.on('pageerror', lambda error: errors.append(str(error)))
        page.route('**/api/events', lambda route: route.fulfill(status=202, content_type='application/json', body='{}'))
        page.goto(os.environ.get('UI_URL', 'http://127.0.0.1:3000'), wait_until='networkidle')
        page.locator('.welcome-emblem').wait_for(state='attached')
        assert page.locator('.welcome-emblem').evaluate('(e) => e.complete && e.naturalWidth > 0'), name
        page.screenshot(path=f'{OUT}/{name}.png', full_page=True)
        assert page.locator('body').evaluate('(e) => e.scrollWidth <= innerWidth'), name
        assert page.locator('canvas').count() == 0, name
        assert page.locator('.jianlian-shell').evaluate('(e) => getComputedStyle(e).backgroundColor') == 'rgb(247, 249, 252)', name
        question = page.get_by_role('textbox', name='你的问题')
        question.fill('未来三年 AI 会怎样影响程序员？')
        button = page.get_by_role('button', name='发送', exact=True)
        assert button.is_enabled(), name
        box = button.bounding_box()
        assert box['x'] >= 0 and box['x'] + box['width'] <= width, name
        assert box['y'] >= 0 and box['y'] + box['height'] <= height, (name, box)
        assert not errors, errors
        print(name, 'OK', flush=True)
        if name == 'desktop':
            page.get_by_role('button', name='预测与复盘', exact=False).first.click()
            assert page.get_by_role('dialog').is_visible()
            page.keyboard.press('Escape')
            assert page.get_by_role('dialog').count() == 0
        header = {'headline': 'AI 不会消灭程序员，但会改变程序员创造价值的方式。', 'credibility': '中等', 'horizon': '1-3年', 'credibility_reason': '测试数据，仅用于验证界面。', 'sources': [{'title': '测试来源：技术采用与职业变化', 'url': 'https://example.com', 'supports': '测试证据展示'}], 'paths': [{'name': '协作深化', 'prob': '高', 'summary': '重复编码逐步自动化，问题定义与系统设计的重要性上升。'}, {'name': '角色重构', 'prob': '中', 'summary': '程序员转向业务理解、质量审查与复杂系统整合。'}, {'name': '需求扩张', 'prob': '低', 'summary': '开发成本下降，新的软件需求带来更多机会。'}]}
        body = '\n'.join(json.dumps(event, ensure_ascii=False) for event in [{'type': 'result', 'data': header}, {'type': 'text', 'text': '\n## 关键依据\n这是一条界面测试回答。\n\n## 反证信号\n持续观察岗位需求。'}, {'type': 'done'}]) + '\n'
        page.route('**/api/chat', lambda route: route.fulfill(status=200, content_type='application/x-ndjson', body=body))
        button.click()
        page.get_by_text(header['headline'], exact=True).wait_for()
        assert page.locator('.future-scene').count() == 0, name
        page.wait_for_timeout(600)
        page.screenshot(path=f'{OUT}/{name}-answer.png', full_page=True)
        assert page.locator('body').evaluate('(e) => e.scrollWidth <= innerWidth'), name
        assert not errors, errors
        print(name, 'answer OK', flush=True)
        page.close()
    browser.close()
