"""叫法检查：同一个功能只有一个名字。旧叫法不能再出现在界面上；文字里用「」提到的按钮必须真的存在。"""
import re, sys
from pathlib import Path
ROOT = Path(__file__).resolve().parent.parent
FILES = [f for g in ('web/*/*.js', 'web/script/res/*.js', 'web/*/index.html', 'video/web/*.js', 'video/web/index.html') for f in sorted(ROOT.glob(g))]
BACK = [f for g in ('*.py', 'video/*.py') for f in sorted(ROOT.glob(g))]
# 旧叫法 → 现在的叫法
OLD = {'头肩照': '正面肖像', '入选': '定稿 / 用作参考', '出片': '生成视频', '写稿': '写提示词', '撰写': '写提示词', '稿件': '剧本 / 提示词', '文字稿': '提示词', '自动做': '自动生成',
       '再画一张': '重新生成', '再生成一张': '重新生成', '选角': '参考脸', '五官样貌': '长相', '人物建议已': '人物设定', '直接文生图': '只用文字生成', '参考生图': '用参考图生成', '寻找参考': '网上找图', '后台任务': '本项目任务',
       '导入成品': '导入成图', '导入候选': '导入成图', '提高清晰度': '高清超分', '取消定稿': '删除定稿', '归档当前': '移入项目文件夹', '念台词': '朗读台词', '再找一次成果': '取回结果', '剧本历史': '打开剧本', '修改剧本<': '编辑剧本', '草图': '预演分镜 / 草稿', '试音': '声音', 'Gemini软件': 'LibTV 画布'}
# 程序内部用的词，不显示给人看：认旧文件名、交给 AI 的材料、规则文件
INSIDE = ('writer-plan.js',)
def visible(f):
    """去掉注释和示例剧本，剩下可能显示出来的文字。"""
    for n, line in enumerate(f.read_text('utf-8').split('\n'), 1):
        if 'id="example"' in line or 'JSON.stringify({角色' in line: continue
        yield n, re.sub(r'(^|[\s;{}),])//(?!/).*$', r'\1', line).replace("'对白试音'", '')      # 对白试音：旧项目里存的种类名，不显示
def old_names():
    bad = []
    for f in FILES:
        if f.name in INSIDE: continue
        for n, line in visible(f):
            for w, now in OLD.items():
                if w == '入选' and ('script' in f.parts or '入选剧本' in line): continue                          # 剧本这一步按用户的说法叫「入选」，图片和视频叫「定稿」
                if w == '取消定稿' and 'color' in f.parts: continue                      # 调色页按用户的说法叫「取消定稿」
                if w in line.replace('撰写模型', '').replace('试音台词', '').replace('试音|', '').replace('|试音', ''): bad.append('%s:%d 还写着“%s”，应为“%s”' % (f.name, n, w, now))
    for f in BACK:                                                            # 后台只查直接显示给人的提示
        for m in re.finditer(r"(?:Trouble|ValueError|note)\((.*)", f.read_text('utf-8')):
            for w, now in OLD.items():
                if w in m[1].replace('撰写模型', '') and not (w == '入选' and f.name == 'talk.py'): bad.append('%s 提示里还写着“%s”，应为“%s”' % (f.name, w, now))
    return bad
def no_leftover():
    """资产页已经没有底部输入栏和画布，文字里也不能再提。「在线画布」是生成用的平台，是另一回事。"""
    return ['%s:%d 还提到“%s”' % (f.name, n, w) for f in sorted(ROOT.glob('web/asset/*.js')) for n, line in visible(f) for w in ('画布', '底部', '下方输入', '追加调整', '选图区') if w in line.replace('在线画布', '')]
def real_buttons():
    ui = '\n'.join(line for f in FILES for _, line in visible(f)); bare = re.sub('「[^」\n]*」', '', ui); bad = []
    guide = ROOT.parent / '使用说明.md'
    talk = [('界面', ui)] + ([('使用说明', guide.read_text('utf-8'))] if guide.exists() else [])
    for where, text in talk:
        for name in sorted(set(re.findall('「([^」\'"`+$<{\\\\]{2,16})」', text))):
            if name not in bare and name not in EXAMPLES and not re.search(r'[()\[\]^]', name): bad.append('%s里提到「%s」，界面上没有这个名字' % (where, name))
    return bad
# 举例用的名字、文件名，不是按钮
EXAMPLES = {'帮我出一版提示词', '×2', '×4', '过程图', '过程版本', '超分前原图', '/文件夹路径', '交给Skill判断', '归档记录', '短剧素材', '粗线条武侠', '镜03-02.jpg', '闭眼、棕眉、眼下太阳纹', '便利店（清晨）', '便利店（雨夜）', '叫法测试', '子牧AIGC工作台.app'}
CASES = [('资产页不再提底栏和画布', no_leftover), ('旧叫法没有再出现', old_names), ('提到的按钮都真实存在', real_buttons)]
if __name__ == '__main__':
    fail = 0
    for name, run in CASES:
        bad = run(); fail += bool(bad); print('❌' if bad else '✅', name); [print('   ', b) for b in bad]
    print('叫法 %d/%d' % (len(CASES) - fail, len(CASES))); sys.exit(bool(fail))
