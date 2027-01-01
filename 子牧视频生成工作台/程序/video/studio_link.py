"""本地项目直接读取本项目的资产，保留总工作台的引用结构。"""
import os
import re
import sys
import uuid
import wave
from pathlib import Path
sys.path.insert(1, str(Path(__file__).resolve().parents[1]))
import system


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


class StudioLink:
    def __init__(self,app):
        self.app=app
        self.store=app.STORE
    def owner(self,pid):return self.store.project(pid)
    def scripts(self,pid):return []
    def boards(self,pid):return []
    def shots(self,pid):return []
    def moves(self,pid):return []
    def merge(self,pid,assets,notices):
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
                a['folder']=row.get('folder','')
                a['relay']=dict(name=name,variant='导入',sent=a['modified'],origin=dict(assetId=a['id'],name=name,base=name,type={'person':0,'scene':1,'prop':2,'audio':3}.get(group,0),links=[],look=row['hash'][:20]))
