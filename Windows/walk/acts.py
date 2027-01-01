"""演示用替身的台词和图：只给云端走流程截图用，不联网、不花额度。"""
import json, re, shutil
from pathlib import Path
ROOT = Path(__file__).resolve().parent.parent; ART = ROOT / 'web/color/films'; FACE = ROOT / 'tests/faces'
SCENES = [('雨夜', '外景｜街角便利店门口｜夜\n\n雨水顺着玻璃门往下流。整条街只剩这一家还亮着灯。\n\n阿禾站在收银台后面擦杯子，抬头看见屋檐下有人在躲雨。\n\n陈叔拍着湿透的外套，隔着玻璃朝里面笑了笑。'),
          ('借伞', '内外景｜便利店门口｜夜\n\n阿禾从柜台下拿出一把蓝色旧雨伞，伞柄上缠着胶布。\n\n阿禾推开门，把伞递过去。\n\n阿禾：拿着吧，明天路过再还我。\n\n陈叔撑着蓝伞走进雨里，走出几步，回头挥了挥手。')]
SHOT = lambda t, z, m, s, a, l='': dict(title=t, size=z, pitch='平视', height='眼高', motion=m, seconds=s, action=a, line=l)
SHOTS = [[SHOT('雨夜街角', '全景', '固定', 4, '雨夜的街角，只有便利店还亮着灯，雨水顺着玻璃门往下流。'), SHOT('阿禾抬头', '中景', '推近', 4, '阿禾站在便利店收银台后面擦杯子，抬头看见门外屋檐下有人躲雨。'), SHOT('陈叔苦笑', '近景', '固定', 5, '陈叔站在便利店门外拍着湿透的外套，隔着玻璃朝里面笑了笑。')],
         [SHOT('旧雨伞', '特写', '固定', 3, '阿禾从便利店柜台下拿出一把蓝色旧雨伞，伞柄上缠着胶布。'), SHOT('递伞', '中景', '跟拍', 5, '阿禾推开便利店的门，把旧雨伞递给陈叔。', '阿禾：“拿着吧，明天路过再还我。”'), SHOT('走进雨里', '全景', '拉远', 6, '陈叔撑着旧雨伞走进便利店外的雨里，走出几步，回头挥了挥手。')]]
PART = dict(people=[dict(name='阿禾', about='26岁，便利店夜班店员'), dict(name='陈叔', about='58岁，出租车司机')], places=[dict(name='便利店', about='街角小店，暖白灯光，玻璃门外下着雨')], props=[dict(name='旧雨伞', about='蓝色，伞柄缠着胶布')])
def say(step, p, v, r):
    if step == 'talk':
        last = p.split('【导演想怎么改】')[1] if '【导演想怎么改】' in p else p.rsplit('导演：', 1)[1]; m = re.search(r'no 填 (\d+)|改第(\d+)场', last); done = len(re.findall(r'^第\d+场｜', p.split('【已入选的场次】')[1].split('【聊天记录】')[0], re.M)); no = min(2, int(m[1] or m[2]) if m else done + 1); name, text = SCENES[no - 1]
        return dict(say=['这个故事最打动人的，是**一把旧伞背后的信任**。两个陌生人，不用多说话。\n\n大纲两场就够：\n- 第 1 场　雨夜，阿禾看见门外躲雨的陈叔\n- 第 2 场　借伞，伞柄上的胶布留下悬念\n\n先写第 1 场，你看看。', '接着写第 2 场。我让阿禾只说一句话，剩下交给动作。结尾停在陈叔回头挥手。'][no - 1], title='最后一把伞', no=no, name=name, text=text, last=no == 2)
    if step == 'boards': return dict(PART, shots=SHOTS[1 if '旧雨伞' in p.split('【要拆的这一场】')[-1] or '蓝色旧雨伞' in p.split('【要拆的这一场】')[-1] else 0])
    if step == 'story': return dict(PART, title='最后一把伞', shots=[dict(s, scene='第%s场 %s' % ('一二'[i], SCENES[i][0])) for i, g in enumerate(SHOTS) for s in g])
    if step == 'analyze':
        row = lambda c, n, d, links, **k: dict(dict(category=c, name=n, group='', description=d, tier='主要', importance='高', reason='推动剧情', appearances=len(links), links=links, layout='正面肖像' if c == '人物' else '', voice='', fields=[]), **k)
        return dict(rows=[row('人物', '阿禾', '26岁，便利店夜班店员，话不多，心细。', ['02', '04', '05'], fields=[dict(key='年龄', value='26岁'), dict(key='服装', value='店员围裙')]), row('人物', '陈叔', '58岁，出租车司机，憨厚。', ['03', '05', '06'], fields=[dict(key='年龄', value='58岁')]),
                          row('场景', '便利店', '街角小店，暖白灯光，玻璃门外下着雨。', ['01', '02', '05'], fields=[dict(key='时间', value='雨夜')]), row('道具', '旧雨伞', '蓝色，伞柄缠着胶布。', ['04', '05', '06']), row('音色', '阿禾', '年轻女声，温和，语速偏慢。', ['05'], voice='拿着吧，明天路过再还我。')], answer='主要人物两位，便利店和旧雨伞每场都用得上。')
    if step == 'film':                                                    # 第一遍接起来；第二遍真的剪：开头换成雨夜远景、声音先到、加片名和字幕
        two = '【你剪的第一遍】' in p; c = r['clips']
        cut = lambda n, k, a, z, **m: dict(dict(id='%02d' % n, source=k, in_seconds=a, out_seconds=z, speed=1, transition_in='cut', sound_early=0, sound_late=0, texts=[], reason='按故事顺序'), **m)
        if not two: return dict(say='先按故事顺序接起来，看看节奏。', cuts=[cut(n, k, 0, t) for n, (k, t) in enumerate(c, 1)])
        rows = [cut(n, k, .5, round(t - .5, 2), transition_in='dissolve' if n == 2 else 'cut', sound_early=.3 if n > 1 else 0, reason=['先让雨夜站住', '人物抬头，情绪开始', '递伞是全片的转折', '停在背影，留一口气'][(n - 1) % 4],
                    texts=[dict(kind='title', text='最后一把伞', at_seconds=.6, seconds=2)] if n == 1 else [dict(kind='line', text='拿着吧，明天路过再还我。', at_seconds=.8, seconds=2)] if n == len(c) else []) for n, (k, t) in enumerate(c, 1)]
        return dict(say='开头先给雨夜一口气，片名压在雨声里；中间剪紧，结尾停在背影。', cuts=rows)
    if step == 'prompt': who = re.search(r'"(?:资产|角色|名称)":\s*"([^"]+)"', p); return dict(v, text='【%s】' % (who[1] if who else '') + '写实摄影，柔和侧光，正面平视。人物神情自然，皮肤有真实纹理，背景干净，浅景深。')
    said = dict(body='中等身材，肩背放松', hair='黑色短发，自然垂顺', outfit='浅色衬衫，外面系深色围裙', temperament='温和，话不多', face='脸型偏圆，下颌线柔和', features='眉眼舒展，鼻梁直', skin='自然肤色，有真实纹理', expression='看人时先笑一下', collar='衬衫领口平整', voice='年轻女声，温和干净，语速偏慢，尾音轻轻落下。')
    def nice(x, key=''): return {k: nice(y, k) for k, y in x.items()} if isinstance(x, dict) else [nice(y, key) for y in x] if isinstance(x, list) else said.get(key, '写实自然，细节清楚。') if isinstance(x, str) and x.startswith('测试内容·') else x
    return nice(v)
def sheet(r, to):                                                         # 预演分镜：把电影感图片描成线稿，按版式拼成一张整图
    from PIL import Image, ImageChops, ImageFilter, ImageOps
    p = r['prompt']; w, h = map(int, (r.get('ratio') or '4:3').split(':')); k = 1600 / max(w, h); W, H = int(w * k), int(h * k); g = re.search(r'是 (\d+) 列 (\d+) 行', p); a = re.search(r'每格都是 (\d+):(\d+)', p); a = int(a[1]) / int(a[2]) if a else W / H
    c, n = map(int, g.groups()) if g else (1, 1); bar = max(W, H) / 100; many = len(re.findall(r'第\d+格（', p)) or 1; cw = min((W - bar * (c + 1)) / c, (H - bar * (n + 1)) / n * a) if g else W; ch = cw / a if g else H; x0, y0 = (W - cw * c - bar * (c - 1)) / 2, (H - ch * n - bar * (n - 1)) / 2
    out = Image.new('L', (W, H), 0)
    for m in range(c * n):
        cell = Image.new('L', (int(cw), int(ch)), 255)
        if m < many:
            im = ImageOps.fit(Image.open(ART / ('%s.jpg' % ('03', '07', '06', '05', '11', '10', '02', '08')[m % 8])).convert('L'), cell.size, Image.LANCZOS); im = ImageOps.autocontrast(im, cutoff=1).point(lambda v: int(255 * (v / 255) ** .6)); near, far = im.filter(ImageFilter.GaussianBlur(1.3)), im.filter(ImageFilter.GaussianBlur(2.6)); cell = ImageChops.subtract(far, near).point(lambda v: max(20, 255 - max(0, v - 2) * 38)).filter(ImageFilter.SMOOTH); cell.paste(255, (0, 0, cell.width, 3)); cell.paste(255, (0, 0, 3, cell.height))
        out.paste(cell, (int(x0 + (m % c) * (cw + bar)), int(y0 + (m // c) * (ch + bar))))
    out.save(to); return True
def picture(r, to):
    p = r['prompt']
    if '电影分镜草稿' in p: return sheet(r, to)
    ratio = r.get('ratio') or '4:3'                                       # 按画幅认：竖长是四宫格，3:4 是肖像，4:3 是道具，横的是场景
    src = ROOT / ('web/asset/layouts/adult-%s.jpg' % ('6.5' if '【陈叔】' in p else '7.5')) if ratio == '9:16' else FACE / ('图%d.jpg' % (0 if '【陈叔】' in p else 1)) if ratio == '3:4' else ART / ('03.jpg' if ratio == '4:3' else '07.jpg')
    from PIL import Image
    w, h = map(int, (r.get('ratio') or '4:3').split(':')); im = Image.open(src).convert('RGB'); im = im.crop((100, 0, 280, 135)) if ratio == '4:3' else im; k = min(im.width / w, im.height / h); W, H = int(w * k), int(h * k); im = im.crop(((im.width - W) // 2, (im.height - H) // 2, (im.width + W) // 2, (im.height + H) // 2)); s = 1200 / max(im.size); im.resize((int(im.width * s), int(im.height * s))).save(to); return True
