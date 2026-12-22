"""Живой прогон всего пути. Нужны python-пакет playwright и собранный dist на 127.0.0.1:8802.
   python tests/e2e.py [адрес] [папка для снимков]"""
import re, sys, pathlib
from playwright.sync_api import sync_playwright, expect

URL = sys.argv[1] if len(sys.argv) > 1 else 'http://127.0.0.1:8802/'
OUT = pathlib.Path(sys.argv[2] if len(sys.argv) > 2 else 'shots'); OUT.mkdir(exist_ok=True, parents=True)

def drag(page, pts):
    page.mouse.move(*pts[0]); page.mouse.down()
    for p in pts[1:]: page.mouse.move(*p, steps=8)
    page.mouse.up()

def saved(page): return page.evaluate("(()=>{const d=JSON.parse(localStorage['dvor:v1']);return d.docs[d.current]})()")

def run(browser, name, size, mobile):
    ctx = browser.new_context(viewport=size, has_touch=mobile, is_mobile=mobile, device_scale_factor=2 if mobile else 1, locale='ru-RU', accept_downloads=True)
    ctx.grant_permissions(['clipboard-read', 'clipboard-write'])
    page = ctx.new_page(); errors = []; calls = []
    page.on('console', lambda m: errors.append(m.text) if m.type in ('error', 'warning') else None)
    page.on('pageerror', lambda e: errors.append(str(e)))
    page.on('request', lambda r: calls.append(r.url))
    shot = lambda n: page.screenshot(path=OUT / f'{name}-{n}.png')
    page.goto(URL + '?from=test'); page.wait_for_timeout(700); shot('1-home')
    ad = page.locator('.ad.strip'); expect(ad).to_be_in_viewport(); assert ad.locator('a').get_attribute('href').endswith('start=dvor_test')
    expect(page.locator('#startBtn')).to_be_in_viewport()
    page.click('#startBtn')
    box = page.locator('#board').bounding_box(); X, Y, W, H = box['x'], box['y'], box['width'], box['height']
    k = min(.75, min(W, H) / 760); at = lambda x, y: (X + W / 2 + x * k, Y + H / 2 + y * k)
    press = lambda p: page.touchscreen.tap(*p) if mobile else page.mouse.click(*p)
    spots = [(0, 60), (60, 160), (-190, -40), (170, -120), (250, 180), None, (-60, 260), (100, -240), (-250, 120)]
    for s in spots:
        page.click('#askSkip') if s is None else press(at(*s)); page.wait_for_timeout(60)
    expect(page.locator('#askText')).to_contain_text('дорожки')
    drag(page, [at(60, 190), at(-30, 215), at(-60, 240)]); drag(page, [at(80, 180), at(200, 80), at(170, -80)])
    d = saved(page); assert len(d['items']) == 10, len(d['items'])
    # отмена и возврат
    page.click('#undo'); assert len(saved(page)['items']) == 9
    page.click('#redo'); assert len(saved(page)['items']) == 10
    # выбрать, повернуть, сдвинуть
    page.click('#toolHand'); press(at(170, -120)); expect(page.locator('#selBar')).to_be_visible()
    page.click('[data-do=right]'); drag(page, [at(170, -120), at(200, -140)])
    g = next(i for i in saved(page)['items'] if i.get('t') == 2); assert g['r'] == 15 and abs(g['x'] - 700) < 25, g
    # своя подпись
    page.click('#stamps [data-t="10"]'); press(at(-200, -200)); page.fill('#textInput', '<b>дом Саши</b>'); page.keyboard.press('Enter')
    page.wait_for_timeout(100); assert any(i.get('text') == '<b>дом Саши</b>' for i in saved(page)['items']); shot('2-draw')
    page.reload(); page.click('#mineList .primary'); assert len(saved(page)['items']) == 11
    # карта
    page.click('#toCompare'); page.wait_for_selector('.maplibregl-canvas'); page.wait_for_function("document.querySelector('#pinText').textContent.startsWith('Найди')", timeout=30000)
    assert not any('nominatim' in c for c in calls)
    page.locator('#q').press_sequentially('Москва, улица Гримау 14'); assert not any('nominatim' in c for c in calls), 'поиск на каждую букву'
    page.keyboard.press('Enter'); assert page.input_value('#q') == 'Москва, улица Гримау 14', page.input_value('#q'); page.click('#found button', timeout=20000); page.wait_for_timeout(2500)
    expect(page.locator('#pinText')).to_contain_text('дом')
    m = page.locator('#pane').bounding_box(); mx, my = m['x'] + m['width'] / 2, m['y'] + m['height'] / 2
    hit = lambda x, y: (press((mx + x, my + y)), page.wait_for_timeout(450))
    hit(0, 10); hit(20, 50); hit(-20, -70); shot('3-pins')
    page.click('#pinMissing'); hit(90, 60); page.click('#pinSkip')
    d = saved(page); assert len(d['pins']) == 4 and len(d['gone']) == 1, (len(d['pins']), d['gone'])
    page.click('#toResult'); page.wait_for_timeout(1200); shot('4-remember'); page.wait_for_timeout(4500); shot('5-real')
    assert page.input_value('#slider') == '100'; assert page.locator('#lines li').count() >= 1
    expect(page.locator('.ad.big')).to_be_in_viewport(ratio=.9); expect(page.locator('#pane .maplibregl-ctrl-attrib')).to_be_in_viewport()
    # карточка
    page.click('#toCard'); expect(page.locator('#cardInfo')).to_contain_text('нет карты', timeout=8000); page.wait_for_timeout(200); shot('6-card')
    with page.expect_download() as dl: page.click('#cardSave')
    dl.value.save_as(OUT / f'{name}-card.png')
    page.check('#withMap'); expect(page.locator('#cardInfo')).to_contain_text('видна карта', timeout=20000)
    with page.expect_download() as dl: page.click('#cardSave')
    dl.value.save_as(OUT / f'{name}-card-map.png'); page.click('#cardDlg [data-close]')
    # ссылка
    page.click('#toShare2'); page.fill('#author', 'Саня'); page.wait_for_timeout(200); shot('7-share')
    page.click('#shareCopy'); page.wait_for_timeout(200); link = page.evaluate('navigator.clipboard.readText()')
    page.check('#withPlace'); page.wait_for_timeout(200); page.click('#shareCopy'); page.wait_for_timeout(200); withplace = page.evaluate('navigator.clipboard.readText()')
    assert len(withplace) > len(link) and '?from' not in link; print(name, 'ссылка', len(link), 'с местом', len(withplace))
    page.click('#shareDlg [data-close]')
    # друг
    fctx = browser.new_context(viewport=size, has_touch=mobile, is_mobile=mobile, locale='ru-RU'); fctx.grant_permissions(['clipboard-read', 'clipboard-write'])
    f = fctx.new_page(); f.on('pageerror', lambda e: errors.append(str(e))); f.goto(link)
    expect(f.locator('#askText')).to_contain_text('Саня'); assert '#' not in f.url
    fb = saved(f); assert fb['pins'] == [] and len(fb['items']) == 11
    b = f.locator('#board').bounding_box(); drag(f, [(b['x'] + 60, b['y'] + b['height'] - 60), (b['x'] + 160, b['y'] + b['height'] - 90)])
    f.click('#stamps [data-t="7"]'); f.mouse.click(b['x'] + 50, b['y'] + b['height'] - 130); f.wait_for_timeout(200); f.screenshot(path=OUT / f'{name}-8-friend.png')
    f.click('#toShare'); f.click('#shareCopy'); f.wait_for_timeout(200); back = f.evaluate('navigator.clipboard.readText()')
    page.goto('about:blank'); page.goto(back); expect(page.locator('#askText')).to_contain_text('обновился')
    d = saved(page); assert len(d['items']) == 13 and len(d['pins']) == 4 and len({i['a'] for i in d['items']}) == 2, len(d['items']); shot('9-back')
    page.goto('about:blank'); page.goto(back[:-9]); expect(page.locator('#toast')).to_contain_text('повреждена')
    # возврат браузером и отсутствие боковой прокрутки
    page.reload(); page.click('#exampleBtn'); page.wait_for_timeout(1500); page.go_back(); expect(page.locator('#home')).to_be_visible()
    assert page.evaluate('document.documentElement.scrollWidth<=innerWidth')
    # карта недоступна: рисунок цел
    page.route('**/vendor/maplibre-gl.js*', lambda r: r.abort()); page.reload(); page.click('#mineList .primary'); page.click('#toCompare'); expect(page.locator('#mapFail')).to_be_visible(); page.unroute('**/vendor/maplibre-gl.js*')
    page.click('#mapRetry'); expect(page.locator('#mapFail')).to_be_hidden(); page.wait_for_selector('.pin', timeout=30000)
    hosts = {re.sub(r'^https?://([^/]+).*', r'\1', c) for c in calls if c.startswith('http')}
    print(name, 'адреса', hosts); real = [e for e in errors if 'ERR_FAILED' not in e and 'Карта не загрузилась' not in e and 'GPU stall' not in e]
    print(name, 'ошибки консоли:', real); assert not real

with sync_playwright() as p:
    b = p.chromium.launch(channel='chrome', args=['--use-angle=swiftshader', '--enable-unsafe-swiftshader'])
    only = sys.argv[3:]
    if not only or 'phone' in only: run(b, 'phone', {'width': 375, 'height': 812}, True)
    if not only or 'desktop' in only: run(b, 'desktop', {'width': 1280, 'height': 800}, False)
    print('ВСЁ ПРОШЛО')
