"""假的即梦官方小工具：口令、答复格式和退出码照真的来，不联网。记下每一次运行，用来查有没有重复扣积分。"""
import json, os, sys, time
from pathlib import Path
HOME = Path(sys.argv[1]); a = [x for x in sys.argv[2:]]; F = HOME / '即梦.json'
if a[-3:] != ['--format', 'json', '--non-interactive'] or not os.environ.get('DREAMINA_CANVAS_STATE_DIR'): sys.exit(9)
a = a[:-3]; hold = open(HOME / '即梦.锁', 'w'); 
if os.name == 'nt': import msvcrt; msvcrt.locking(hold.fileno(), msvcrt.LK_LOCK, 1)
else: import fcntl; fcntl.flock(hold, fcntl.LOCK_EX)
S = json.loads(F.read_text()) if F.exists() else dict(login=False, vip=False, boards=[], files={}, nodes={}, runs=[], tokens={}, price=20, mode='', slow=2, creates=0)
def keep(): F.write_text(json.dumps(S, ensure_ascii=False))
def yes(**d): keep(); print(json.dumps(dict(schemaVersion='2', ok=True, data=d), ensure_ascii=False)); sys.exit(0)
def no(code, number, text, **more): keep(); print(json.dumps(dict(schemaVersion='2', ok=False, error=dict(code=number, message='Refused.', diagnostics=[dict(detail=text)]), **more), ensure_ascii=False), file=sys.stderr); sys.exit(code)
def flag(n, many=False):
    got = [a[i + 1] for i, x in enumerate(a) if x == '--' + n]; return got if many else (got or [''])[0]
op = ' '.join(a[:2])
if op == 'auth login': yes(status='pending', challenge=dict(verificationUriComplete='https://jimeng.jianying.com/ai-tool/cli-auth?code=1', deviceCode='D'))
if op == 'auth wait':
    if (HOME / '拒绝').exists(): no(11, 40014, 'expired')
    S['login'] = True; yes(status='logged_in')
if op == 'auth status': yes(loggedIn=S['login'])
if op == 'auth logout': S['login'] = False; yes(loggedOut=True)
if not S['login']: no(11, 40011, 'login')
if op == 'auth account': yes(userId=7, isVip=S['vip'], availableCredits='40', credits=dict(available='40'))
if op == 'model ls': yes(items=[m for m in json.loads(Path(__file__).with_name('即梦型号.json').read_text('utf-8')) if m['type'] == flag('type')])
if op == 'canvas ls': yes(items=[dict(projectId=b) for b in S['boards']], hasMore=False)
if op == 'canvas create': S['boards'].append(flag('project-id')); yes(project=dict(projectId=flag('project-id'), name=a[2]))
if op == 'operation status':
    r = next((r for r in S['runs'] if r['id'] == a[2]), None)
    if not r: yes(operationRef=a[2], state='awaiting_confirmation', resources=[], submission=dict(state='absent', resubmittable=True))
    if time.time() - r['time'] < float(S['slow']): yes(operationRef=a[2], state='running', resources=[dict(resourceId='V', state='running')])
    yes(operationRef=a[2], state='completed', resources=[dict(resourceId='V', state='failed', message='画面没有通过审核') if S['mode'] == 'fail' else dict(resourceId='V', state='succeeded')])
if op == 'resource download': yes(resourceId=a[2], downloadUrl=S.get('film') or 'https://cdn.invalid/v.mp4') if '--url-only' in a else no(2, 2, 'x')
if flag('project-id') not in S['boards']: no(1, 40404, 'canvas not found')
if op == 'resource upload':
    if not Path(flag('file')).is_file(): no(2, 2, 'no file')
    k = '%08d-0000-4000-8000-000000000000' % (len(S['files']) + 1); S['files'][k] = flag('name'); yes(resourceId=k, mediaType=flag('type'))
if op == 'node create':
    if '--run' in a: sys.exit(9)
    S['creates'] += 1; k = 'node_%d' % S['creates']
    S['nodes'][k] = {n: flag(n) for n in ('mode', 'model', 'prompt', 'ratio', 'resolution', 'duration', 'count', 'title')} | dict(ref=flag('ref', True)); yes(node=dict(nodeId=k))
n = S['nodes'].get(flag('node-id')) or no(1, 1, 'no node')
if op == 'node quote':
    free = n['resolution'] in ('1.5K', '2K') and n['model'] != 'seedream_5.0_pro' if n['duration'] == '' else n['model'] == 'seedance_pro_fast'
    if not free and not S['vip']: yes(items=[dict(nodeId=flag('node-id'), error=dict(code=5006, message='x', diagnostics=[dict(detail='This model requires VIP.')]))], confirmable=False)
    yes(items=[dict(nodeId=flag('node-id'), maxCredits=S['price'])], totalMaxCredits=S['price'], confirmable=True, confirmationRequired=True)
if op == 'node confirm':
    if int(flag('credit-ceiling')) < S['price'] or S['mode'] == 'dear': no(2, 40018, 'The ceiling is below the latest quote.')
    k = 'T%d' % (len(S['tokens']) + 1); S['tokens'][k] = flag('node-id'); yes(creditConfirmationToken=k)
if op == 'node run':
    if S['tokens'].pop(flag('credit-token'), None) != flag('node-id'): no(10, 40018, 'no approval')
    if S['mode'] == 'refuse': no(2, 5, '积分不足')
    if S['mode'] == 'drop': no(20, 40012, 'unknown')
    S['runs'].append(dict(id=flag('submit-id'), node=flag('node-id'), time=time.time()))
    if S['mode'] == 'lost': no(20, 40012, 'unknown')
    yes(items=[dict(nodeId=flag('node-id'), submitId=flag('submit-id'), state='ACCEPTED')])
sys.exit(9)
