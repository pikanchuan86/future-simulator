"""Real BFF -> Jev -> Chassis -> MiniMax regression for the four fixed families."""
import json
import os
import time
from pathlib import Path
from playwright.sync_api import sync_playwright

BASE = os.environ.get('UI_URL', 'http://127.0.0.1:3012')
OUT = Path(os.environ.get('UI_OUTPUT', '/tmp/jianlian-routing-boundaries'))
OUT.mkdir(parents=True, exist_ok=True)
PRIOR = [
    {'role': 'user', 'content': '未来三年AI会怎样影响程序员？'},
    {'role': 'assistant', 'content': '一种待验证的判断是：AI会减少重复编码任务，同时增加系统设计与审查的需求。'},
]
CASES = [
    ('title', 'normal', [], '给下面的文章起标题：未来十年人口结构的变化。'),
    ('summary', 'normal', PRIOR, '用一句话总结你刚才的预测。'),
    ('calculation', 'normal', [], '如果本金一万、年利率5%，三年后本息多少？按固定利率计算。'),
    ('invalidation', 'future', PRIOR, '这个判断什么时候可能失效？'),
    ('disagreement', 'normal', [], '《未来简史》的作者是谁？'),
]

with sync_playwright() as p:
    client = p.request.new_context()
    try:
        for name, expected, history, question in CASES:
            started = time.monotonic()
            response = client.post(BASE + '/api/chat', data={
                'messages': history + [{'role': 'user', 'content': question}], 'model': 'kimi', 'lang': 'zh',
            }, timeout=180000)
            assert response.status == 200, (name, response.status)
            events = [json.loads(line) for line in response.text().splitlines() if line.strip()]
            (OUT / f'{name}.json').write_text(json.dumps(events, ensure_ascii=False, indent=2))
            assert not any(e['type'] == 'error' for e in events), (name, events)
            assert any(e['type'] == 'done' for e in events), (name, 'no completion')
            assert any(e['type'] == 'text' and e.get('text') for e in events), (name, 'empty answer')
            assert next(e['text'] for e in events if e['type'] == 'intent') == expected, (name, events)
            results = [e for e in events if e['type'] == 'result']
            assert bool(results) == (expected == 'future'), (name, results)
            if expected == 'future':
                assert results[0]['data'].get('paths'), 'missing future paths'
            done = next(e for e in events if e['type'] == 'done')
            print(json.dumps({'case': name, 'intent': expected, 'seconds': round(time.monotonic() - started, 2),
                              'requestId': done.get('meta', {}).get('requestId'), 'result': 'PASS'}), flush=True)
    finally:
        client.dispose()
