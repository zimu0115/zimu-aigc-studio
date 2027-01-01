"""把「推荐」弹窗里的排行榜换成最新的：python3 native/更新排行.py
数据来自 Arena 公开的投票榜（huggingface.co/datasets/lmarena-ai/leaderboard-dataset，CC-BY-4.0）。只留工作台里能选到的型号，名次是全球的。
推荐哪三个、理由怎么写，在 web/shell/rank.js 里，换完数据要人看一遍再改。"""
import json, sys, urllib.parse, subprocess
from concurrent.futures import ThreadPoolExecutor
from pathlib import Path
OUT = Path(__file__).resolve().parent.parent / 'web/shell/rank-data.js'
API = 'https://datasets-server.huggingface.co/filter?dataset=lmarena-ai%2Fleaderboard-dataset'
LISTS = dict(zh=('text', 'chinese'), write=('text', 'creative_writing'), all=('text', 'overall'), see=('vision', 'overall'), refs=('image_edit', 'multi_image_edit'), draw=('text_to_image', 'overall'), i2v=('image_to_video', 'overall'), t2v=('text_to_video', 'overall'))
# 工作台里的叫法：榜上的名字（同一个型号测了几档的，都列上，取分高的）。old 是榜上只有上一代的
TEXT = {'agy|gemini-4-carbon-high|Gemini 4 Carbon': ['Gemini 4 Carbon (High)'], 'agy||Gemini 4 Neon': ['Gemini 4 Neon (xHigh)'], 'agy|gemini-4-hydrogen-xhigh|Gemini 4 Hydrogen': ['Gemini 4 Hydrogen (xHigh)'], 'codex||GPT-6.3 Astra': ['GPT-6.3 Astra (Max)'],
        'buddy|glm-5.3|GLM 5.3': ['GLM-5.3 (Max)'], 'buddy|glm-5.3-flash|GLM 5.3 Flash': ['GLM-5.3-Flash'], 'buddy|kimi-k3|Kimi K3': ['Kimi K3 (Max)'], 'buddy|deepseek-v4.1-flash|DeepSeek V4.1 Flash': ['DeepSeek-V4.1-Flash-20261214 (Max)', 'DeepSeek-V4.1-Flash (Max)', 'DeepSeek-V4.1-Flash'],
        'buddy|hy3|混元 Hy3': ['Hy3'], 'buddy|hy4|混元 Hy4': ['Hy4'], 'kimi|k3.1-pro|Kimi K3.1 Pro': ['Kimi K3.1 Pro (Max)'], 'kimi|k3.2-flash|Kimi K3.2 Flash': ['Kimi K3.2 Flash (Max)'], 'trae||豆包 Seed 2.0 Pro': ['Dola Seed 2.0 Pro']}
DRAW = {'codex||Image 2.6': ['GPT-Image-2.6 Sunburst (Medium)'], 'nano||Nano Banana 3': ['Gemini Nano Banana 3'], 'jimeng||Seedream 5.5': ['Seedream 5.5'], 'jimeng|pro|Seedream 5.0 Pro': ['Seedream 5.0 Pro'], 'jimeng|45|Seedream 4.5': ['Seedream 4.5'], 'jimeng|lite|Seedream 5.0 Lite': ['Seedream 5.0 Lite']}
FILM = {'seedance26|Seedance 2.6': ['Dreamina Seedance 2.6 (720p)'], 'seedance|Seedance 2.5': ['Dreamina Seedance 2.5 (720p)'], 'kling|可灵 4.0': ['kling-4.0-20261103'], 'wan|万相 3.0': ['Wan 3.0'], 'hailuo|海螺 H3': ['MiniMax H3'], 'horse|Happy Horse 1.0': ['HappyHorse 1.0']}
PICK = dict.fromkeys(('zh', 'write', 'all', 'see'), TEXT) | dict.fromkeys(('refs', 'draw'), DRAW) | dict.fromkeys(('i2v', 't2v'), FILM)

def rows(k):
    config, cat = LISTS[k]; got = []
    while True:                                                             # 用系统的 curl：python.org 装的 Python 不认本机代理的证书
        out = subprocess.run(['curl', '-sf', '-m', '40', '%s&config=%s&split=latest&length=100&offset=%d&where=%s' % (API, config, len(got), urllib.parse.quote('"category"=\'%s\'' % cat))], capture_output=True).stdout
        d = json.loads(out); got += [r['row'] for r in d['rows']]
        if len(got) >= d['num_rows_total'] or not d['rows']: return got
def make(k):
    all_ = rows(k); out = []
    for name, theirs in PICK[k].items():
        hit = sorted((r for r in all_ if r['model_name'] in theirs), key=lambda r: -r['rating'])
        if hit: out.append([name, round(hit[0]['rating']), int(hit[0]['rank']), int(hit[0]['vote_count'])])
    return k, dict(date=all_[0]['leaderboard_publish_date'], total=len(all_), rows=sorted(out, key=lambda r: -r[1]))
if __name__ == '__main__':
    with ThreadPoolExecutor(4) as ex: got = dict(ex.map(make, LISTS))
    if any(len(v['rows']) < 3 for v in got.values()): sys.exit('有的榜没对上名字，没有改动：' + str({k: len(v['rows']) for k, v in got.items()}))
    OUT.write_text("'use strict'\n// 由 native/更新排行.py 生成，不要手改。来源：Arena 公开投票榜，CC-BY-4.0。每行：[哪一家|型号|名字, 分数, 全球名次, 票数]\nwindow.zimuRankData=" + json.dumps(got, ensure_ascii=False, separators=(',', ':')).replace('},"', '},\n "') + '\n', 'utf-8')
    print(OUT.read_text('utf-8'))
