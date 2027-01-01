"""视频台不再收传递包：每次打开素材库，直接按「选用规则」读取资产定稿和调色入选。"""
import os
import re
import sys
import uuid
import wave
from pathlib import Path
sys.path.insert(1, str(Path(__file__).resolve().parents[1]))
import picks, system


def seconds(path):
    try:
        with wave.open(str(path)) as w: return round(w.getnframes() / w.getframerate(), 3)
    except Exception: return None                                        # 不是 wav 就不报时长，提交前后台还会再量一次


def short(path, folder, limit=9):
    """长的截前 9 秒另存一份给视频模型听；原来的声音不动。"""
    if not (seconds(path) or 0) > limit: return path
    out = folder / (re.sub(r'-[\d.]+秒$', '', path.stem) + '-%g秒.wav' % limit)
    if not out.is_file():
        folder.mkdir(parents=True, exist_ok=True); part = out.with_suffix('.%s.tmp' % uuid.uuid4().hex[:8])
        with wave.open(str(path)) as a, wave.open(str(part), 'wb') as b: b.setparams(a.getparams()); b.writeframes(a.readframes(int(limit * a.getframerate())))
        os.replace(part, out)
    return out


def share(n):
    """一段里几个人说话，每人给模型听多长。Wan 3.0 等模型合计最多 15 秒（超了会直接生成失败），Kling 每段又不能短于 5 秒。"""
    return {0: 9, 1: 9, 2: 7.4, 3: 5}.get(n) or round(14.8 / n, 1)


def audio_length(path):
    value=seconds(path)
    if value:return value
    try:
        from reference_media import metadata
        return metadata(path).get('duration')
    except (OSError,ValueError,RuntimeError):return None


class StudioLink:
    def __init__(self, app):
        self.app = app
        self.store = app.STORE
        home = Path(os.environ.get('ZIMU_DATA') or system.store('子牧AIGC工作台'))
        self.projects, self.index, self.assets, self.media = home / '项目.json', home / '调色.json', home / '资产.json', home / '素材'

    def owner(self, pid):
        return next((p for p in self.app.read_json(self.projects, {}).get('items', []) if p.get('video') == pid), {})

    def moves(self, pid):
        """自定义运镜带的参考：哪几镜用它、是图还是视频、原件在哪。同一份给几镜用，只算一份。"""
        import script
        rows = {}
        for s in self.shots(pid):
            ref = s.get('moveRef') or {}; f = script.move_file(ref)
            if f: rows.setdefault(str(f), dict(path=f, kind=ref['kind'], key=ref['key'], first=ref.get('first') or ref['key'], sec=ref.get('sec'), links=[]))['links'].append(str(s.get('id') or ''))
        return list(rows.values())

    def shots(self, pid):
        book = self.app.read_json(self.projects.with_name('剧本.json'), {}).get('drafts', {}).get(self.owner(pid).get('script')) or {}
        return (book.get('data') or {}).get('shots', [])

    def merge(self, pid, assets, notices):
        owner = self.owner(pid)
        with self.store.lock:
            for a in assets:
                row=self.store.data['assets'].get(a['id'],{}).get('solo')
                if not row:continue
                group=row.get('group','person')
                name=row['label']
                if group=='audio' and not a.get('duration') and Path(a['path']).suffix.lower()=='.wav':
                    a['duration']=seconds(Path(a['path']))
                a['name']=name
                a['category']={'scene':'场景','prop':'道具','person':'人物','audio':'音色'}.get(group,'人物')
                a['folder']=row.get('folder','');a['importedHere']=True
                a['relay']=dict(name=name,variant='导入',sent=a['modified'],origin=dict(assetId=a['id'],name=name,base=name,type={'person':0,'scene':1,'prop':2,'audio':3}.get(group,0),links=[],look=row['hash'][:20]))
        for row in self.moves(pid):
            path = row['path']; stat = path.stat(); aid = self.app.key(path); url = f'/media?project={pid}&asset={aid}'; name = '镜' + '、'.join(row['links']) + ' 运镜参考'
            assets.append(dict(id=aid, name=name, filename=path.name, path=str(path), relative='运镜参考/' + path.name, size=stat.st_size, modified=stat.st_mtime,
                               role='source', sceneId=None, jobId=None, approved=False, sourceKind='user', version=None, category='运镜参考', mediaType=row['kind'],
                               url=url, thumb='/board/' + row['first'] + '/small', duration=row['sec'], relay=dict(name=name, variant='', sent=stat.st_mtime,
                               origin=dict(assetId='move~' + row['key'][:20], name=name, links=row['links'], move=True, look=row['key'][:20]))))
        if not owner.get('asset') and not owner.get('color'):
            return
        by_path = {a['path']: a for a in assets}
        for n, row in enumerate(picks.picks(self.app.read_json(self.assets, {}), owner.get('asset'), self.app.read_json(self.index, {}), owner.get('color'), self.media)):
            path = Path(row['path'])
            sound = (row['origin'] or {}).get('type') == picks.VOICE
            stat = path.stat()
            ref = by_path.get(str(path))
            if not ref:
                aid = self.app.key(path)
                url = f'/media?project={pid}&asset={aid}'
                ref = dict(id=aid, name=row['name'] + ' · ' + row['variant'], filename=path.name, path=str(path),
                           relative='定稿/' + row['name'] + '/' + path.name, size=stat.st_size, modified=stat.st_mtime,
                           role='source', sceneId=None, jobId=None, approved=False, sourceKind='user', version=row['variant'],
                           category='定稿', mediaType='audio' if sound else 'image', url=url, thumb='' if sound else url + '&thumb=1',
                           duration=audio_length(path) if sound else None)
                by_path[str(path)] = ref
                assets.append(ref)
            ref['relay'] = dict(name=row['name'], variant=row['variant'], origin=row['origin'], sent=stat.st_mtime)

    def readiness(self,pid):
        owner=self.owner(pid)
        aid=owner.get('asset')
        if not aid:return []
        book=self.app.read_json(self.assets,{})
        person=picks.waiting_grids(book,aid)
        tiles,images=picks.desk(self.app.read_json(self.index,{}),owner.get('color'))
        rows=[dict(name=x.get('name','人物'),id=k,links=x.get('links',[]),type='person',reason='待定稿四宫格') for k,x in person.items() if x.get('portraitFinal') or picks.final_of(x)]
        for item in picks.finals(book,aid):
            if item['type']==picks.SCENE and not picks.graded(item,tiles,images):
                rows.append(dict(name=item['name'],id=item['assetId'],links=item.get('links',[]),type='scene',reason='待调色定稿，可在调色页选用原图'))
        return rows

    def boards(self, pid):
        """剧本页给每个镜头画的预演分镜：镜号和图。"""
        return [dict(shot=str(s.get('id') or ''), name=s.get('title') or '', key=s['storyboardImages'][0])
                for s in self.shots(pid) if s.get('storyboardImages') and re.fullmatch('[0-9a-f]{64}', str(s['storyboardImages'][0]))]

    def scripts(self, pid):
        """Only consider known upstream projects and clearly named scripts in this project."""
        project = self.store.project(pid)
        origins = {self.owner(pid).get('asset')} - {None}
        rows = []
        projects = self.app.read_json(self.assets, {}).get('projects', [])
        exact = [p for p in projects if p.get('name') == project['name']]
        for p in projects:
            if p['id'] not in origins and (origins or len(exact) != 1 or p != exact[0]):
                continue
            shots = '\n\n'.join('镜'+str(s.get('n',''))+' '+(s.get('name') or '')+'\n'+(s.get('body') or '')
                                for s in p.get('shots',[]))
            if (p.get('text') or '').strip() or shots.strip():
                rows.append(dict(id=p['id'],name=p['name'],text=p.get('text') or '',shots=shots))
        root = Path(project['path'])
        for folder in (root,root/'剧本',root/'分镜',root/'原始素材'/'剧本'):
            if not folder.is_dir() or folder.is_symlink() or not self.app.inside(folder,root):
                continue
            for file in sorted(folder.iterdir()):
                if len(rows)>=20:
                    break
                if (file.name.startswith('.') or file.is_symlink() or file.suffix.lower() not in
                        ('.txt','.md','.markdown','.srt','.csv','.json') or
                        folder==root and not re.search(r'剧本|分镜|脚本|screenplay|storyboard',file.stem,re.I)):
                    continue
                try:
                    if file.is_file() and file.stat().st_size<=1024*1024:
                        text=file.read_text('utf-8-sig')
                        if text.strip():
                            rows.append(dict(name=file.name, text=text, shots='', local=True))
                except (OSError,UnicodeError):
                    continue
        return rows
