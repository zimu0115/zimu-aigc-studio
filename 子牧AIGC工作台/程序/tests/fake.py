"""假出图方：按提示词里的暗号演各种情况。只在测试里用，不联网。图是现画的渐变色块。"""
import json, os, re, struct, sys, time, zlib
from pathlib import Path
d = Path(sys.argv[1]); r = json.loads(sys.argv[2]); p = r['prompt']; attempt = int(d.name)
act = (re.findall(r'\[\[(\w+)\]\]', p) or [''])[0]
with open(d.parent / 'sent.txt', 'a') as f: f.write('发出\n')            # 真正发出几次，测试靠它数
time.sleep(float(os.environ.get('ZIMU_FAKE_DELAY', '.3')))
def png(w, h, seed):
    a, b = [((seed >> s) % 150 + 60, (seed >> s + 3) % 150 + 50, (seed >> s + 6) % 150 + 40) for s in (0, 5)]
    rows = b''.join(b'\0' + bytes(int(a[c] + (b[c] - a[c]) * y / h) for c in range(3)) * w for y in range(h))
    chunk = lambda k, v: struct.pack('>I', len(v)) + k + v + struct.pack('>I', zlib.crc32(k + v))
    return b'\x89PNG\r\n\x1a\n' + chunk(b'IHDR', struct.pack('>IIBBBBB', w, h, 8, 2, 0, 0, 0)) + chunk(b'IDAT', zlib.compress(rows, 1)) + chunk(b'IEND', b'')
def fill(s, key=''):
    if 'enum' in s: return s['enum'][0]
    if s['type'] == 'object': return {k: fill(v, k) for k, v in s['properties'].items()}
    if s['type'] == 'array': return [fill(s['items'], key)]
    if s['type'] in ('integer', 'number'): return 1
    if s['type'] == 'boolean': return True
    return '测试内容·' + (s.get('description') or key)
def row(cat, name, **k): return dict(dict(category=cat, name=name, group='', description=name + '，剧本里出现', tier='主要', importance='高', reason='推动剧情', appearances=2, links=['01'], layout='正面肖像' if cat == '人物' else '', voice='', fields=[]), **k)

if act == 'busy' and (attempt < 3 or 'always' in p): print('HTTP 503 No capacity available for model'); sys.exit(0)
if act == 'login': print('Error: not logged in'); sys.exit(1)
if act == 'quota': print('usage limit reached'); sys.exit(1)
if act == 'policy': print('blocked by safety filter'); sys.exit(0)
if act == 'net': print('stream disconnected: connection reset'); sys.exit(1)
if act == 'flaky' and attempt == 1: print('connection reset'); sys.exit(1)
if act == 'silent': sys.exit(0)
if act == 'hang': time.sleep(60)
if act == 'die': os.kill(os.getppid(), 9); os._exit(9)
if r.get('schema'):
    v = fill(r['schema']); step = r.get('step')
    if step == 'analyze': v = dict(rows=[row('人物', '林夏', fields=[dict(key='年龄', value='28岁')]), row('人物', '周屿', importance='中'), row('场景', '老旧咖啡馆', fields=[dict(key='时间', value='雨夜')]), row('道具', '旧手机', tier='次要'), row('音色', '林夏', voice='你终于来了。')], answer='测试清单')
    if step == 'compose':                                                 # 单轮对话：写了「和」就当两个；有「这次要改」就在名字后面记一笔
        b = json.loads(p.split('【用户给的内容】\n')[1].split('\n\n')[0]); one = v['items'][0]; face = b['类别'] == '人物'; two = '两个' in b['用户的话']; fix = b.get('这次要改', '')
        look = [('冷峻', '脸窄颧高，单眼皮，薄唇'), ('温润', '鹅蛋脸，双眼皮，下唇略厚'), ('利落', '方颌，浓眉，鼻梁高直')]
        def item(name): return dict(one, name=name, summary='住在老城区的' + name, **(dict(fields=[dict(key='年龄', value='二十八岁'), dict(key='气质', value='清冷')], profile=dict(one['profile'], body='女性，身高约 168 厘米。肩薄')) if face else dict(description='临街的一间老房子，墙面旧，光从左边进来。', fields=[])),
            ways=[dict(one['ways'][0], title=t, look=l + ('。已改：' + fix if fix else ''), prompt='测试提示词·' + t + '，' + l + '。' * 1, **(dict(face='脸型偏窄，颧骨略高，下颌线清楚', features='眉尾有一道浅疤，眼型细长，鼻梁直', hair='黑色及肩直发，中分') if face else {})) for t, l in look[:2 if two else 3]])
        v = dict(items=[item('沈知微'), item('陆行舟')] if two and not fix else [item('沈知微' if face else '老照相馆')], answer='补了年龄和穿搭，长相还能再改。')
    if step == 'voice': v = dict(voice='八岁的男孩，声音清亮，带一点哭腔，说话断断续续。', line='阿姨，我的票丢了。' * 7)
    if step == 'prompt': v['text'] = '测试提示词：' + ('图1延续同一人物，' if r.get('refs') else '') + '柔和侧光，正面平视。'
    if step == 'talk':
        last = p.split('【导演想怎么改】')[1] if '【导演想怎么改】' in p else p.rsplit('导演：', 1)[1]; n = len(re.findall(r'^第\d+场｜', p.split('【已入选的场次】')[1].split('【聊天记录】')[0], re.M)); m = re.search(r'no 填 (\d+)|改第(\d+)场', last); no = int(m[1] or m[2]) if m else n + 1
        v = dict(say='先只聊聊。' if '只聊' in last else '第%d场这样写。' % no, title='测试片', no=0 if '只聊' in last else no, name='场%d' % no, text='' if '只聊' in last else '内景｜咖啡馆｜夜\n\n林夏推开门。第%d版。\n\n林夏：我回来了。' % (zlib.crc32(p.encode()) % 1000), last=no >= 3)
    if step == 'boards': v['shots'] = [dict(title='推门', size='中景', pitch='平视', height='眼高', motion='固定', seconds=4, action='林夏推开咖啡馆的门。', line='林夏：“我回来了。”'), dict(title='站住', size='近景', pitch='平视', height='眼高', motion='推近', seconds=3, action='林夏站住。', line='')]; v['people'] = [dict(name='林夏', about='28岁')]; v['places'] = [dict(name='咖啡馆', about='雨夜')]; v['props'] = []
    if step == 'match': n = r['count']; v = dict(items=[dict(id=i, role='参考' if i == n else '资产', scene='室内', time='夜晚', light='暖灯', tone='暖', reference=0 if i == n else n) for i in range(1, n + 1)])
    if step == 'film':                                                    # 第一遍只会拼接；第二遍才真的剪：拆开、换顺序、声音先到、慢放、加字
        two = '【你剪的第一遍】' in p; base = lambda n, k, a, z, **m: dict(dict(id='%02d' % n, source=k, in_seconds=a, out_seconds=z, speed=1, transition_in='cut', sound_early=0, sound_late=0, texts=[], reason='测试第 %d 刀' % n), **m); c = r['clips']
        if not two: rows = [base(n, k, 0, t) for n, (k, t) in enumerate(c, 1)]
        else: rows = [base(1, c[-1][0], .5, 1.6, sound_late=.5, texts=[dict(kind='title', text='测试片名', at_seconds=.6, seconds=.9)])] + [base(n, k, .4, t - .4, transition_in='dissolve' if n == 3 else 'cut', sound_early=.3, speed=.7 if n == 3 else 1, texts=[dict(kind='line', text='测试字幕%d' % n, at_seconds=.6, seconds=1.2)] if n == 2 else []) for n, (k, t) in enumerate(c, 2)]
        v = dict(say='测试：开头先放最后一段。' if two else '测试：接起来。', cuts=rows + [base(99, 'V99', 0, 5)])
    if step == 'grabFilms': v = dict(look='冷蓝夜色，带一点暖光', films=[dict(title='Chungking Express', year=1994, why='霓虹'), dict(title='Blade Runner', year=1982, why='雨夜')])
    if step == 'grabPick': v = dict(picks=[dict(no=n, why='冷蓝配暖灯') for n in (3, 1, 7, 7, 999, 5)])
    (d / 'answer.json').write_text(json.dumps(v, ensure_ascii=False), 'utf-8'); sys.exit(0)
w, h = map(int, (r.get('ratio') or '4:3').split(':')); k = (200 if act == 'small' else 1200) / max(w, h)
data = png(int(w * k), int(h * k), zlib.crc32((p + str(d.parent)).encode()))
if '电影分镜草稿' in p:                                                 # 预演分镜：白格子、黑分隔条，每格一个黑框，框的大小各不相同
    g = re.search(r'是 (\d+) 列 (\d+) 行', p); c, r_ = map(int, g.groups()) if g else (1, 1); W, H = int(w * k), int(h * k); n = len(re.findall(r'第\d+格（', p)) or 1; bar = max(W, H) / 100; a_ = re.search(r'每格都是 (\d+):(\d+)', p); a_ = int(a_[1]) / int(a_[2]) if a_ else W / H
    cw = min((W - bar * (c + 1)) / c, (H - bar * (r_ + 1)) / r_ * a_) if g else W; ch = cw / a_ if g else H; x0, y0 = (W - cw * c - bar * (c - 1)) / 2, (H - ch * r_ - bar * (r_ - 1)) / 2
    def dot(x, y):
        i, j = int((x - x0) // (cw + bar)), int((y - y0) // (ch + bar)); a, b = x - x0 - i * (cw + bar), y - y0 - j * (ch + bar); m = j * c + i
        if g and (not (0 <= i < c and 0 <= j < r_) or a > cw or b > ch): return 255 if act == 'nogap' else 0
        if m >= n or act == 'hole' and m == 1 or act == 'blank': return 255
        s = .12 + .3 * ((m * 7 + zlib.crc32(p.encode())) % 10) / 10; e = max(abs(a / cw - .5), abs(b / ch - .5)); return 0 if s < e < s + .03 else 255
    raw = b''.join(b'\0' + bytes(dot(x, y) for x in range(W)) for y in range(H)); chunk = lambda q, v: struct.pack('>I', len(v)) + q + v + struct.pack('>I', zlib.crc32(q + v))
    data = b'\x89PNG\r\n\x1a\n' + chunk(b'IHDR', struct.pack('>IIBBBBB', W, H, 8, 0, 0, 0, 0)) + chunk(b'IDAT', zlib.compress(raw, 1)) + chunk(b'IEND', b'')
(d / 'raw').mkdir(exist_ok=True); (d / 'raw/a.png').write_bytes(data[:len(data) // 2] if act == 'broken' else data)
if act == 'late': os.kill(os.getppid(), 9)
