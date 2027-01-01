"""在线画布的直连：在网页上点一次同意，之后由工作台自己连。不装软件，也不经过 Codex。

走各平台官方的远程连接（MCP + OAuth 2.1 + PKCE）。登录凭证只存在这台 Mac 上，只发给发它的那个平台。
"""
import base64
import hashlib
import http.server
import json
import os
from pathlib import Path
import secrets
import tempfile
import threading
import time
import urllib.error
import urllib.parse
import urllib.request

ROOT = Path(os.environ.get('ZIMU_ONLINE_HOME') or Path.home()/'.config/zimu-online')
PLATFORMS = {
    'jimeng': dict(name='即梦', mcp='https://jimeng.jianying.com/mcp',
                   meta='https://jimeng.jianying.com/.well-known/oauth-authorization-server',
                   scopes=['canvas:mcp:read', 'canvas:mcp:write']),
    'kling': dict(name='可灵', mcp='https://klingai.com/mcp',
                  meta='https://klingai.com/.well-known/oauth-authorization-server/auth'),
    'tapnow': dict(name='TapNow', mcp='https://platform.tapnow.ai/mcp',
                   meta='https://oauth.tapnow.ai/.well-known/oauth-authorization-server',
                   scopes=['mcp.tools.read', 'mcp.tools.invoke']),
    'runninghub': dict(name='RunningHub', mcp='https://www.runninghub.cn/canvas-api/v1/mcp',
                       meta='https://www.runninghub.cn/.well-known/oauth-authorization-server/canvas-api/v1/mcp'),
    'higgsfield': dict(name='Higgsfield', mcp='https://mcp.higgsfield.ai/mcp',
                       meta='https://higgsfield.ai/.well-known/oauth-authorization-server/_clerk', scopes=['openid', 'email', 'offline_access']),
    'magnific': dict(name='Magnific', mcp='https://mcp.magnific.com',
                     meta='https://auth.magnific.com/.well-known/oauth-authorization-server/realms/mcp', scopes=['openid', 'profile', 'email', 'mcp:custom-audience']),
    'runway': dict(name='Runway', mcp='https://mcp.runwayml.com/mcp',
                   meta='https://mcp.runwayml.com/.well-known/oauth-authorization-server', scopes=['openid', 'api:read_write']),
    'pollo': dict(name='Pollo AI', mcp='https://mcp.pollo.ai/mcp',
                  meta='https://pollo.ai/.well-known/oauth-authorization-server'),
    'openart': dict(name='OpenArt', mcp='https://mcp.openart.ai/mcp',
                    meta='https://openart.ai/.well-known/oauth-authorization-server', scopes=['full_access']),
    'krea': dict(name='Krea', mcp='https://api.krea.ai/mcp',
                 meta='https://www.krea.ai/.well-known/oauth-authorization-server', scopes=['profile', 'email']),
    'pixverse': dict(name='PixVerse', mcp='https://mcp.pixverse.ai/mcp',
                     meta='https://mcp.pixverse.ai/.well-known/oauth-authorization-server', scopes=['pixverse']),
}
CLIENT = 'AIGC Studio'
VERSION = '2025-06-18'
locks = {k: threading.RLock() for k in PLATFORMS}
flows = {}


class Expired(ValueError):
    """登录过期或被取消，要重新点一次同意。"""


class Unsure(ValueError):
    """请求已发出但没等到答复：可能已经生效，只能去查，不能重发。"""


class NoRedirect(urllib.request.HTTPRedirectHandler):
    def redirect_request(self, *args):   # 凭证绝不跟着跳转去别的网址
        return None


opener = urllib.request.build_opener(NoRedirect)


def platform(key):
    if key not in PLATFORMS: raise ValueError('没有这个平台。')
    return PLATFORMS[key]


def saved(key):
    platform(key)
    try: return json.loads((ROOT/(key+'.json')).read_text('utf-8'))
    except (OSError, ValueError): return {}


def save(key, value):
    ROOT.mkdir(parents=True, exist_ok=True, mode=0o700)
    fd, name = tempfile.mkstemp(dir=ROOT, prefix='.write-')   # mkstemp 建出来就只有本人能读
    with os.fdopen(fd, 'w', encoding='utf-8') as stream: json.dump(value, stream)
    os.replace(name, ROOT/(key+'.json'))


def forget(key):
    platform(key)
    with locks[key]: (ROOT/(key+'.json')).unlink(missing_ok=True)


def connected(key):
    return bool(saved(key).get('access_token'))


def fetch(req, timeout, name):
    """返回 (状态码, 头, 内容)。连不上和等太久分开说，因为后者可能已经生效。"""
    req.add_header('User-Agent', 'aigc-studio')   # 如实报工作台的名字；不报名字的，有些平台一律不收
    try:
        with opener.open(req, timeout=timeout) as r: return r.status, r.headers, r.read()
    except urllib.error.HTTPError as e:
        return e.code, e.headers, e.read()
    except urllib.error.URLError as e:
        if isinstance(e.reason, TimeoutError): raise Unsure(name+'没有及时答复。') from None
        raise ValueError('连不上'+name+'，请检查网络。') from None
    except (TimeoutError, OSError):
        raise Unsure(name+'没有及时答复。') from None


def endpoints(key):
    p = platform(key)
    for wait in (1, 3, None):   # 只是读地址，网络抖一下就再试
        try: code, _, raw = fetch(urllib.request.Request(p['meta'], headers={'Accept': 'application/json'}), 20, p['name']); break
        except ValueError:
            if wait is None: raise
            time.sleep(wait)
    try: meta = json.loads(raw)
    except ValueError: meta = {}
    home = urllib.parse.urlsplit(p['meta']).hostname
    for name in ('authorization_endpoint', 'token_endpoint', 'registration_endpoint'):
        u = urllib.parse.urlsplit(str(meta.get(name) or ''))
        if code != 200 or u.scheme != 'https' or u.hostname != home:
            raise ValueError(p['name']+'的登录服务现在不可用，请稍后再试。')
    if 'S256' not in meta.get('code_challenge_methods_supported', []):
        raise ValueError(p['name']+'的登录方式变了，需要更新工作台。')
    return meta


def post_json(url, body, name):
    req = urllib.request.Request(url, json.dumps(body).encode(), {'Content-Type': 'application/json', 'Accept': 'application/json'})
    return fetch(req, 25, name)


def token(key, meta, fields):
    name = platform(key)['name']
    req = urllib.request.Request(meta['token_endpoint'], urllib.parse.urlencode(fields).encode(),
                                 {'Content-Type': 'application/x-www-form-urlencoded', 'Accept': 'application/json'})
    code, _, raw = fetch(req, 25, name)
    try: got = json.loads(raw)
    except ValueError: got = {}
    if code != 200 or not got.get('access_token'):
        if code in (400, 401): raise Expired(name+'登录已过期，请重新连接。')
        raise ValueError(name+'没有完成登录，请稍后再试。')
    return got


def keep(key, client, got, old=None):
    save(key, dict(client_id=client, access_token=got['access_token'],
                   refresh_token=got.get('refresh_token') or (old or {}).get('refresh_token'),
                   expires=time.time()+int(got.get('expires_in') or 3600)))


PAGE = '<!doctype html><meta charset="utf-8"><title>%s</title><body style="font:17px -apple-system;display:grid;place-items:center;height:90vh;margin:0"><p>%s</p>'


def login(key, show):
    """打开官方授权页；用户点同意后，平台把一次性的码送回本机，工作台换成登录凭证。"""
    p = platform(key)
    old = flows.get(key)
    if old and old['state'] == 'waiting': old['stop']()
    meta = endpoints(key)
    state, verifier = secrets.token_urlsafe(32), secrets.token_urlsafe(64)
    flow = flows[key] = dict(state='waiting', error='')

    class Back(http.server.BaseHTTPRequestHandler):
        def log_message(self, *args): pass

        def do_GET(self):
            u = urllib.parse.urlsplit(self.path)
            q = {k: v[0] for k, v in urllib.parse.parse_qs(u.query).items()}
            if u.path != '/callback' or not secrets.compare_digest(q.get('state', ''), state):
                self.send_error(404); return
            if flow['state'] != 'waiting': self.send_error(409); return
            try:
                if q.get('iss') and meta.get('issuer') and q['iss'].rstrip('/') != meta['issuer'].rstrip('/'):
                    raise ValueError('登录来源对不上，已停止。')
                if not q.get('code'): raise ValueError('没有得到同意，'+p['name']+'还没连上。')
                got = token(key, meta, dict(grant_type='authorization_code', code=q['code'], redirect_uri=back,
                                            client_id=client, code_verifier=verifier, resource=p['mcp']))
                with locks[key]: keep(key, client, got)
                flow['state'] = 'done'; text = p['name']+'连好了，可以回到工作台。'
            except ValueError as e:
                flow.update(state='failed', error=str(e)); text = str(e)
            body = (PAGE % (p['name'], text)).encode()
            self.send_response(200); self.send_header('Content-Type', 'text/html; charset=utf-8')
            self.send_header('Content-Length', str(len(body))); self.end_headers(); self.wfile.write(body)
            threading.Thread(target=server.shutdown, daemon=True).start()

    server = http.server.ThreadingHTTPServer(('127.0.0.1', 0), Back)
    back = 'http://127.0.0.1:%d/callback' % server.server_address[1]
    try:
        code, _, raw = post_json(meta['registration_endpoint'], dict(
            client_name=CLIENT, redirect_uris=[back], grant_types=['authorization_code', 'refresh_token'],
            response_types=['code'], token_endpoint_auth_method='none'), p['name'])
        try: client = json.loads(raw)['client_id']
        except (ValueError, KeyError, TypeError): client = None
        if code not in (200, 201) or not client: raise ValueError(p['name']+'没有接受这次连接（%s）。' % code)
    except ValueError as e:
        server.server_close(); flow.update(state='failed', error=str(e)); raise

    def stop():
        if flow['state'] == 'waiting': flow.update(state='failed', error='等太久没有点同意，请重新连接。')
        server.shutdown()

    def serve():
        with server: server.serve_forever()
    flow['stop'] = stop
    threading.Thread(target=serve, daemon=True).start()
    timer = threading.Timer(600, stop); timer.daemon = True; timer.start()
    ask = dict(response_type='code', client_id=client, redirect_uri=back, state=state, resource=p['mcp'],
               code_challenge=base64.urlsafe_b64encode(hashlib.sha256(verifier.encode()).digest()).rstrip(b'=').decode(),
               code_challenge_method='S256', scope=' '.join(p.get('scopes') or meta.get('scopes_supported') or []))
    url = meta['authorization_endpoint']+'?'+urllib.parse.urlencode(ask)
    show(url)
    return url


def login_state(key):
    platform(key)
    f = flows.get(key) or {}
    return dict(waiting=f.get('state') == 'waiting', error=f.get('error', ''), connected=connected(key))


def access(key, renew=False):
    with locks[key]:
        now = saved(key)
        if not now.get('access_token'): raise Expired('还没连接'+platform(key)['name']+'。')
        if renew or now['expires'] < time.time()+60:
            if not now.get('refresh_token'): raise Expired(platform(key)['name']+'登录已过期，请重新连接。')
            got = token(key, endpoints(key), dict(grant_type='refresh_token', refresh_token=now['refresh_token'],
                                                  client_id=now['client_id'], resource=platform(key)['mcp']))
            keep(key, now['client_id'], got, now); now = saved(key)
        return now['access_token']


def answer(headers, raw, want):
    """答复可能是一整段 JSON，也可能是事件流；只取编号对得上的那条。"""
    if 'text/event-stream' in (headers.get('Content-Type') or ''):
        items = []
        for block in raw.decode('utf-8', 'replace').replace('\r\n', '\n').split('\n\n'):
            data = '\n'.join(line[5:].lstrip() for line in block.split('\n') if line.startswith('data:'))
            if data:
                try: items.append(json.loads(data))
                except ValueError: pass
    else:
        try: items = [json.loads(raw)]
        except ValueError: items = []
    return next((x for x in items if isinstance(x, dict) and x.get('id') == want), None)


class Session:
    """一次连接。call() 只发一遍：没等到答复就报 Unsure，由上层去查，绝不自己重发。"""
    def __init__(self, key):
        self.key, self.p, self.sid, self.n, self.version = key, platform(key), None, 0, None
        self.info = self.ask('initialize', dict(protocolVersion=VERSION, capabilities={}, clientInfo=dict(name=CLIENT, version='1')))
        self.version = self.info.get('protocolVersion') or VERSION
        self.send(dict(jsonrpc='2.0', method='notifications/initialized'))

    def send(self, body, timeout=30):
        for turn in (0, 1):
            head = {'Content-Type': 'application/json', 'Accept': 'application/json, text/event-stream',
                    'Authorization': 'Bearer '+access(self.key, renew=turn == 1)}
            if self.sid: head['Mcp-Session-Id'] = self.sid
            if self.version: head['MCP-Protocol-Version'] = self.version
            code, headers, raw = fetch(urllib.request.Request(self.p['mcp'], json.dumps(body).encode(), head), timeout, self.p['name'])
            if code != 401: break   # 401 是门口就被拦下，没有执行，换新凭证再敲一次门是安全的
        if code == 401: raise Expired(self.p['name']+'登录已过期，请重新连接。')
        if code == 403: raise ValueError('当前'+self.p['name']+'账号没有这个权限。')
        if code >= 500: raise Unsure(self.p['name']+'服务出错（%d）。' % code)
        if code >= 300: raise ValueError(self.p['name']+'没有接受这次请求（%d）。' % code)
        self.sid = headers.get('Mcp-Session-Id') or self.sid
        return headers, raw

    def ask(self, method, params=None, timeout=60):
        self.n += 1
        got = answer(*self.send(dict(jsonrpc='2.0', id=self.n, method=method, params=params or {}), timeout), self.n)
        if got is None: raise Unsure(self.p['name']+'的答复不完整。')
        if got.get('error'): raise ValueError(self.p['name']+'：'+str(got['error'].get('message') or '没有完成操作')[:200])
        return got.get('result') or {}

    def tools(self):
        out, cursor = [], None
        for _ in range(20):
            got = self.ask('tools/list', dict(cursor=cursor) if cursor else {})
            out += got.get('tools') or []; cursor = got.get('nextCursor')
            if not cursor: break
        return out

    def call(self, name, args, timeout=120):
        got = self.ask('tools/call', dict(name=name, arguments=args), timeout)
        text = '\n'.join(c.get('text', '') for c in got.get('content') or [] if c.get('type') == 'text')
        if got.get('isError'): raise ValueError(self.p['name']+'：'+(text[:300] or '没有完成操作'))
        if isinstance(got.get('structuredContent'), dict): return got['structuredContent']
        try: return json.loads(text)
        except ValueError: return dict(text=text)
