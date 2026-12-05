"""Browser checks with mocked Supabase only; no real account or email is used."""
import base64
import json
import os
import time
from playwright.sync_api import sync_playwright, expect

BASE = os.environ.get('UI_URL', 'http://127.0.0.1:3012')
REF = os.environ['TEST_SUPABASE_REF']
OWNER = '11111111-1111-4111-8111-111111111111'
KEY = f'sb-{REF}-auth-token'
USER = {'id': OWNER, 'email': 'verification@example.invalid', 'aud': 'authenticated',
        'role': 'authenticated', 'app_metadata': {}, 'user_metadata': {}, 'created_at': '2026-10-04T00:00:00Z'}


def encode(value):
    return base64.urlsafe_b64encode(json.dumps(value).encode()).decode().rstrip('=')


token = encode({'alg': 'HS256', 'typ': 'JWT'}) + '.' + encode({'sub': OWNER, 'exp': int(time.time()) + 3600, 'role': 'authenticated'}) + '.test'
session = {'access_token': token, 'refresh_token': 'test-only', 'expires_in': 3600,
           'expires_at': int(time.time()) + 3600, 'token_type': 'bearer', 'user': USER}
chat = {'id': 'local-sync-example', 'title': '匿名测试对话', 'updated_at': '2026-10-04T00:00:00Z',
        'messages': [{'role': 'user', 'content': '匿名测试对话'}, {'role': 'assistant', 'content': '本机保存的回答'}]}

with sync_playwright() as p:
    browser = p.chromium.launch(headless=True, executable_path=os.environ.get('CHROMIUM_EXECUTABLE'))
    try:
        page = browser.new_page(viewport={'width': 1440, 'height': 1000})
        errors, upserts = [], []
        page.on('pageerror', lambda e: errors.append(str(e)))
        page.add_init_script('localStorage.setItem(' + json.dumps(KEY) + ', ' + json.dumps(json.dumps(session)) + ');'
                             'localStorage.setItem("jl_chats_anon_v1", ' + json.dumps(json.dumps([chat])) + ');')
        def database(route):
            request = route.request
            if '/auth/v1/logout' in request.url:
                return route.fulfill(status=204)
            if '/auth/v1/user' in request.url:
                return route.fulfill(json=USER)
            if request.method == 'POST':
                upserts.append((request.url.split('/rest/v1/')[1].split('?')[0], request.post_data_json))
                return route.fulfill(status=201, json={})
            route.fulfill(json=[])
        page.route('**/*.supabase.co/**', database)
        page.route('**/api/events', lambda r: r.fulfill(status=202, json={}))
        page.goto(BASE, wait_until='networkidle')
        page.get_by_role('button', name='对话历史', exact=True).click()
        sync = page.get_by_role('button', name='同步这段本机对话', exact=True)
        sync.wait_for()
        assert not upserts, 'Local chat uploaded without explicit action'
        for _ in range(2):
            sync.click()
            page.get_by_text('已同步，保留本机副本。', exact=True).wait_for()
            expect(sync).to_be_enabled()
        assert upserts[0] == upserts[2] and upserts[1] == upserts[3], 'Import duplicated IDs'
        assert page.evaluate('JSON.parse(localStorage.getItem("jl_chats_anon_v1"))[0].messages.length') == 2
        page.get_by_role('button', name='本机 · 匿名测试对话', exact=True).click()
        assert '本机保存的回答' in page.get_by_role('log').inner_text()
        page.get_by_role('button', name='资料与复盘', exact=True).click()
        page.get_by_role('menuitem', name='退出登录', exact=True).click()
        page.wait_for_function('(key) => !localStorage.getItem(key)', arg=KEY)
        page.wait_for_timeout(100)
        assert page.get_by_role('log').count() == 0 or '本机保存的回答' not in page.get_by_role('log').inner_text()
        assert page.evaluate('JSON.parse(localStorage.getItem("jl_chats_anon_v1"))[0].messages.length') == 2
        assert not errors, errors
        print('Explicit cloud import, retry deduplication, local copy retention, logout isolation: PASS')
    finally:
        browser.close()
