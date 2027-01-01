"""假的可灵：授权、换凭证、报模型、上传、提交、查询。只在本机，记下每一次提交，用来查有没有重复扣费。"""
import base64, hashlib, http.server, json, sys, threading, time, urllib.parse
ARGS = lambda sound, ratios: [dict(name='prompt', required=True), dict(name='duration', default='5', allowedValues=[str(n) for n in range(3, 31)]), dict(name='resolution', allowedValues=['720p', '1080p']),
    dict(name='aspect_ratio', allowedValues=ratios), dict(name='imageCount', default='1', allowedValues=['1', '2'])] + ([dict(name='enable_audio', allowedValues=['true', 'false'])] if sound else [])
SLOT = lambda k, n: [dict(name='%s_%d' % (k, i + 1), required=False) for i in range(n)]
MODELS = dict(text_to_video=[dict(model='kling-video-v4_0', arguments=ARGS(False, ['16:9', '9:16']), inputs=[]), dict(model='kling-video-v4_5_preview', arguments=ARGS(False, ['auto', '16:9', '9:16']), inputs=[])],
    omni_ref_video=[dict(model='kling-video-v4_0', arguments=ARGS(True, ['auto', '16:9', '9:16']), inputs=SLOT('image', 10) + SLOT('video', 4) + SLOT('audio', 3),
        mediaConstraints=[dict(metric='count', target='@allReferences', max=15), dict(metric='durationMs', target='inputs.audio_*', min=4900)])],
    image_to_video=[dict(model='kling-video-v4_5_preview', arguments=ARGS(False, ['auto', '16:9', '9:16']), inputs=[dict(name='first_image', required=True)])])
S = dict(chal='', token='A1', jobs=[], uploads=0, mode='', refresh=0, asks=0)
class H(http.server.BaseHTTPRequestHandler):
    def log_message(self, *a): pass
    def out(self, code, body, **head):
        raw = json.dumps(body).encode(); self.send_response(code); self.send_header('Content-Type', 'application/json'); self.send_header('Content-Length', str(len(raw)))
        for k, v in head.items(): self.send_header(k.replace('_', '-'), v)
        self.end_headers(); self.wfile.write(raw)
    def do_GET(self):
        u = urllib.parse.urlsplit(self.path); q = dict(urllib.parse.parse_qsl(u.query, keep_blank_values=True))
        if u.path == '/agree':
            S['chal'] = q['code_challenge']; back = q['redirect_uri'] + '?' + urllib.parse.urlencode(dict(state=q['state'], **(dict(error='access_denied') if S['mode'] == 'deny' else dict(code='Z'))))
            return self.out(302, {}, Location=back)
        if u.path == '/set': S.update({k: v for k, v in q.items()}); return self.out(200, {})
        self.out(200, S)
    def do_POST(self):
        raw = self.rfile.read(int(self.headers['Content-Length']))
        if self.path == '/register': return self.out(201, dict(client_id='C'))
        if self.path == '/upload': S['uploads'] += 1; return self.out(200, dict(status=200, data=dict(url='https://cdn.invalid/%d.png' % S['uploads'])))
        if self.path == '/token':
            q = dict(urllib.parse.parse_qsl(raw.decode()))
            if q['grant_type'] == 'refresh_token': S['refresh'] += 1; S['token'] = 'A2'; return self.out(200, dict(access_token='A2', expires_in=3600))
            ok = base64.urlsafe_b64encode(hashlib.sha256(q['code_verifier'].encode()).digest()).rstrip(b'=').decode() == S['chal']
            return self.out(200, dict(access_token=S['token'], refresh_token='R', expires_in=3600)) if ok else self.out(400, {})
        if self.headers.get('Authorization') != 'Bearer ' + S['token']: return self.out(401, {})
        m = json.loads(raw); i = m.get('id')
        if i is None: return self.out(202, {})
        if m['method'] == 'initialize': return self.out(200, dict(jsonrpc='2.0', id=i, result=dict(protocolVersion='2025-06-18')), Mcp_Session_Id='S')
        name, a = m['params']['name'], m['params']['arguments']; bad = None
        if name == 'who_am_i': r = dict(user=dict(userId='u1'), availableModels=MODELS)
        elif name == 'query_membership_and_credits': r = dict(membershipTypeDescription='测试会员', availableRemainCredits=100.0)
        elif name == 'file_upload': r = dict(ticket='t', uploadUrl='https://klingai.com/up')
        elif name == 'query_tasks':
            S['asks'] += 1; j = next(j for j in S['jobs'] if j['id'] == a['generationId']); done = time.time() - j['time'] > float(S.get('slow', 2))
            r = dict(status='FAILED' if done and S['mode'] == 'fail' else 'COMPLETED' if done else 'RUNNING', works=[dict(contentType='video', url='https://cdn.invalid/v.mp4')] if done else [])
        elif S['mode'] == 'refuse': bad = '灵感值不足'
        else:
            S['jobs'].append(dict(id='G%d' % (len(S['jobs']) + 1), time=time.time(), tool=name, ask=a)); r = dict(generationId=S['jobs'][-1]['id'], status='submitted', creditsConsumed=20)
            if S['mode'] == 'lost': self.close_connection = True; self.connection.close(); return      # 收下了，但回执没送到
        self.out(200, dict(jsonrpc='2.0', id=i, result=dict(isError=True, content=[dict(type='text', text=bad)]) if bad else dict(content=[dict(type='text', text=json.dumps(r, ensure_ascii=False))])))
if __name__ == '__main__': http.server.ThreadingHTTPServer(('127.0.0.1', int(sys.argv[1])), H).serve_forever()
