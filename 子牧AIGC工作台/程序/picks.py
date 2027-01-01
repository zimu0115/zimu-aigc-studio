"""选用规则（全工作台只有这一份）：
人物、道具在资产页「定稿」就直接进视频；场景定稿后先去调色，在调色页点「定稿」的那一版才进视频（不想改颜色，就把原图定稿）。"""
import re
from pathlib import Path
SCENE, VOICE = 1, 3

def final_of(asset):
    """资产当前的定稿图。人物没有单独定稿时，用已选定的头肩照。"""
    if asset.get('type', 9) > 2 or asset.get('styleParent'): return None
    items = asset.get('items') or []; m = next((m for m in items if m['id'] == asset.get('final')), None)
    if not m and asset['type'] == 0 and asset.get('portraitFinal'):
        m = next((m for m in items if m['id'] == asset['portraitFinal'] and m.get('kind') == '候选' and m.get('output') == '正面肖像'), None)
    return m if m and m.get('file') and not m.get('archived') and not m.get('template') else None
def more_of(pr, x, holder, first):
    """同一项资产另外定稿的几张。已经有照它画的四宫格也定稿了的正面肖像不算，和第一张的规则一样。"""
    items = {m['id']: m for m in x.get('items') or []}; more = [items[i] for i in dict.fromkeys(holder.get('more') or []) if i in items and i != (first or {}).get('id')]
    more = [m for m in more if m.get('file') and not m.get('archived') and not m.get('template')]
    made = {m.get('job') for m in [first or {}, *more] if m.get('output') == '人物四宫格'} - {None}
    used = {(j.get('request') or {}).get('extensionFrom') for j in pr.get('work') or [] if j['id'] in made}
    return [m for m in more if not (m.get('output') == '正面肖像' and (m['id'] in used or m.get('from') in used and m.get('from')))]

def looks_of(asset):
    """同一个人定稿过的其他造型（换了衣服、淋湿了……）。只有正片造型也定稿了才算数。"""
    if asset.get('type') != 0 or not final_of(asset): return []
    items = {m['id']: m for m in asset.get('items') or []}
    return [(k, m) for k in asset.get('looks') or [] for m in [next((m for m in map(items.get, (k.get('final'), k.get('face'))) if m and m.get('file') and not m.get('archived')), None)] if m]
def rows_of(pr, x):
    """一个人可能交出好几张：平时的样子一张，每套服装、每种状态各一张。"""
    m = final_of(x)
    if not m: return []
    def row(i, name, links, m, more={}): return dict(source=pr['id'], label=pr['name'], assetId=i, name=name, type=x['type'], links=links, itemId=m['id'], file=m['file'], output=m.get('output') or '', look=m.get('hd') and m.get('from') or m['id'], up=m.get('up') or (2 if m.get('raw') or m.get('hd') else 0), **more)   # look：超分只是更清楚，样子没变
    extra = looks_of(x); links = x.get('links') or []
    taken = {n for k, im in extra if im.get('output') != '正面肖像' for n in k.get('links') or []}      # 换了衣服的四宫格才顶替；换表情的只有一张头肩图，衣服和身形还要看平时那张
    dressed = {n for k, im in extra if k.get('kind') != 'state' and im.get('output') != '正面肖像' for n in k.get('links') or []}; more = []
    for k, im in extra:
        mine = k.get('links') or []; aid = '%s~%s' % (x['id'], k['id']); both = [n for n in mine if n in dressed] if k.get('kind') == 'state' and im.get('output') != '正面肖像' else []
        mine = [n for n in mine if n not in both]; more.append(row(aid, '%s（%s）' % (x['name'], k['name']), mine, im, dict(extra=True)))
        more += [row('%s~p%s' % (aid, o['id']), '%s（%s %d）' % (x['name'], k['name'], n), mine, o, dict(extra=True, base=x['name'])) for n, o in enumerate(more_of(pr, x, k, im), 2)]
        face = next((m for m in x['items'] if m['id'] == k.get('face') and m.get('file') and not m.get('archived')), None) if both else None      # 同一镜又换了衣服：衣服听服装那张四宫格的，状态只出一张脸
        if face: more.append(row(aid + '~face', '%s（%s的脸）' % (x['name'], k['name']), both, face, dict(extra=True)))
    links = [n for n in links if n not in taken] if extra else links
    return [row(x['id'], x['name'], links, m)] + [row('%s~p%s' % (x['id'], o['id']), '%s %d' % (x['name'], n), links, o, dict(base=x['name'])) for n, o in enumerate(more_of(pr, x, x, m), 2)] + more

def voices(assets_db, project_id):
    """定稿的音色，每个人物一条。"""
    pr = next((p for p in assets_db.get('projects', []) if p['id'] == project_id), None); out = []
    for x in (pr or {}).get('assets', []):
        m = next((m for m in x.get('items') or [] if x.get('type') == VOICE and m['id'] == x.get('final') and m.get('file') and not m.get('archived')), None)
        if m: out.append(dict(source=pr['id'], label=pr['name'], assetId=x['id'], name=x['name'], type=VOICE, links=x.get('links') or [], itemId=m['id'], file=m['file'], output=''))
    return out

def finals(assets_db, project_id):
    pr = next((p for p in assets_db.get('projects', []) if p['id'] == project_id), None)
    return [r for x in pr['assets'] for r in rows_of(pr, x)] if pr else []

def outline(assets_db, project_id):
    """每一场戏有哪几个镜头，每项资产用在哪几个镜头。调色页左边按它分组。"""
    pr = next((p for p in assets_db.get('projects', []) if p['id'] == project_id), None); rows = []
    for s in (pr or {}).get('shots') or []:
        name = re.sub(r'^\d+[\s\u3000]+', '', s.get('group') or '').strip()
        if not rows or rows[-1]['key'] != (s.get('group') or ''): rows.append(dict(key=s.get('group') or '', name=name or '第%d场' % (len(rows) + 1), shots=[]))
        rows[-1]['shots'].append(str(s['n']))
    return dict(rows=rows, links={x['id']: x.get('links') or [] for x in (pr or {}).get('assets', [])})

def label(v):
    """这一版叫什么。换成超分后的，名字带上倍数，和原来那张分得开。"""
    name = re.sub(r'^(\d)×高清$', r'高清 ×\1', re.sub(r'^高清 (\d) 倍$', r'高清 ×\1', v.get('label') or '调色')); return ('高清' if name == '原图' else name) + ' ×%s' % v['hd'] if v.get('hd') else name

def version_of(tile):
    """调色页里点了「定稿」的那一版；没点就是还没定。"""
    return next((v for v in tile.get('versions', []) if v.get('star') and not v.get('removed') and v.get('image')), None)

def graded(o, tiles, images):
    """这张资产定稿在调色页定下来的文件；没定就是 None。"""
    tile = next((a for a in tiles if a.get('relay') and a['relay'].get('itemId') == o['itemId'] and str(a['relay'].get('assetId')).split('~')[0] == o['assetId'].split('~')[0]), None)
    v = version_of(tile) if tile else None; im = images.get((v or {}).get('image')) or {}
    return (v, im) if im.get('path') and Path(im['path']).is_file() else None

def desk(color_db, color_pid):
    return [a for a in color_db.get('assets', []) if color_pid and a.get('project') == color_pid], {i['id']: i for i in color_db.get('images', [])}

def tones(assets_db, asset_pid, color_db, color_pid):
    """哪几张资产定稿已经有调好色的定稿。资产页和成果文件夹里的「定稿」显示的就是它，资产自己的图不改。"""
    tiles, images = desk(color_db, color_pid); hits = {o['itemId']: graded(o, tiles, images) for o in finals(assets_db, asset_pid)}
    return {k: h for k, h in hits.items() if h and (h[0].get('label') != '原图' or h[0].get('before'))}      # 没调颜色、只在调色页放大过的也算

def waiting_grids(assets_db, asset_pid):
    pr=next((p for p in assets_db.get('projects',[]) if p['id']==asset_pid),{})
    return {x['id']:x for x in pr.get('assets',[]) if x.get('type')==0 and not x.get('styleParent')
            and x.get('layout') not in ('仅文字','局部细节','背面参考') and (final_of(x) or {}).get('output')!='人物四宫格'}

def picks(assets_db, asset_pid, color_db, color_pid, media):
    """这个项目此刻要交给视频的全部图片和音色，每项资产一份。还没调色定稿的场景不会出现在这里。"""
    tiles, images = desk(color_db, color_pid); out = []
    waiting=waiting_grids(assets_db,asset_pid)
    for o in finals(assets_db, asset_pid):
        if o['assetId'].split('~')[0] in waiting:continue
        if o['type']==0 and o.get('output')=='正面肖像' and not o.get('extra'):continue
        hit = graded(o, tiles, images)
        if not hit and o['type'] == SCENE: continue
        own = hit and hit[0].get('label') == '原图'; colored = hit and (not own or hit[0].get('before'))      # 原图定稿用资产原图；超分过就用超分后的
        if colored and not own and not hit[0].get('hd'):
            o=dict(o,look=str(o.get('look') or o['itemId'])+'~grade~'+str(hit[0].get('image') or hit[0].get('id')))
        out.append(dict(origin=o, name=o['name'], variant=label(hit[0]) if hit and (not own or hit[0].get('hd')) else '定稿', path=hit[1]['path'] if colored else str(Path(media) / Path(o['file']).name)))
    for a in tiles:                                                       # 直接在调色页导入、又点了定稿的图，也算
        v = version_of(a); im = images.get((v or {}).get('image')) or {}
        if v and not a.get('relay') and im.get('path') and Path(im['path']).is_file(): out.append(dict(origin=None, name=a.get('name') or im['name'], variant='定稿', path=im['path']))
    out += [dict(origin=o, name=o['name'], variant='音色', path=str(Path(media) / Path(o['file']).name)) for o in voices(assets_db, asset_pid)]
    return [p for p in out if Path(p['path']).is_file()]

def progress(assets_db, asset_pid, color_db, color_pid):
    """每一环还差什么，给顶部的「下一步」用。"""
    pr = next((p for p in assets_db.get('projects', []) if p['id'] == asset_pid), None)
    if not pr: return dict(people=[0, 0], scenes=[0, 0], graded=0, waiting=0, props=[0, 0], listed=False)
    tiles, images = desk(color_db, color_pid); done = {o['assetId']: o for o in finals(assets_db, asset_pid)}
    waiting=waiting_grids(assets_db,asset_pid)
    def count(t):
        rows = [x for x in pr['assets'] if x['type'] == t and not x.get('styleParent') and x.get('layout') != '仅文字' and (t < 2 or x.get('tier') != '次要')]
        return [sum(x['id'] in done and x['id'] not in waiting and done[x['id']].get('output') != '正面肖像' for x in rows), len(rows)]     # 只定了肖像还不算，四宫格也要定
    scenes = [o for o in done.values() if o['type'] == SCENE]; ok = sum(bool(graded(o, tiles, images)) for o in scenes)
    return dict(people=count(0), scenes=count(1), props=count(2), graded=ok, waiting=len(scenes) - ok, listed=bool(pr['assets']))
