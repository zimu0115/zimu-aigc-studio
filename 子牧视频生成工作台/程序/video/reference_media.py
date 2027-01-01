"""Local reference metadata and explicit, private TOS uploads."""
import hashlib
import json
import os
from pathlib import Path
import re
import subprocess
import sys
import threading
import uuid

ROOT = Path(__file__).resolve().parent
sys.path.append(str(ROOT.parent))
import system
CONFIG = Path.home() / '.config/seedance-chat/tos.json'
sys.path.insert(0, str(ROOT / 'vendor'))
UPLOAD_CACHE = Path(os.environ.get('ZIMU_VIDEO_DATA') or system.store('子牧视频生成工作台') / '视频') / 'reference-uploads.json'
UPLOAD_LOCK = threading.RLock()


def upload_cache():
    try:
        return json.loads(UPLOAD_CACHE.read_text('utf-8'))
    except (OSError, ValueError):
        return {}


def save_upload_cache(value):
    temp = UPLOAD_CACHE.with_name('.reference-uploads-' + uuid.uuid4().hex)
    fd = os.open(str(temp), os.O_WRONLY | os.O_CREAT | os.O_EXCL, 0o600)
    with os.fdopen(fd, 'w', encoding='utf-8') as stream:
        json.dump(value, stream)
    os.replace(temp, UPLOAD_CACHE)


def read_config():
    return json.loads(CONFIG.read_text('utf-8')) if CONFIG.is_file() else {}


def info():
    cfg = read_config()
    return {'bucket': cfg.get('bucket', ''), 'region': cfg.get('region', 'cn-beijing'),
            'configured': all(cfg.get(k) for k in ('bucket', 'region', 'ak', 'sk')),
            'credentialsSaved': bool(cfg.get('ak') and cfg.get('sk'))}


def save_settings(body):
    current = read_config()
    bucket = str(body.get('bucket', '')).strip()
    region = str(body.get('region', '')).strip()
    if bucket and not re.fullmatch(r'[a-z0-9][a-z0-9-]{1,61}[a-z0-9]', bucket):
        raise ValueError('存储桶名称格式不正确，请复制TOS控制台中的Bucket名称。')
    if not re.fullmatch(r'[a-z]{2}-[a-z0-9]+(?:-[a-z0-9]+)*', region):
        raise ValueError('请填写地域编号，例如cn-beijing。')
    ak, sk = str(body.get('ak', '')).strip(), str(body.get('sk', '')).strip()
    if bool(ak) != bool(sk):
        raise ValueError('更新TOS密钥时，请同时填写Access Key和Secret Key。')
    if ak:
        if not re.fullmatch(r'[A-Za-z0-9_/-]{8,256}', ak) or not re.fullmatch(r'[A-Za-z0-9_+/=-]{8,256}', sk):
            raise ValueError('TOS密钥格式不正确，请检查空格或中文标点。')
        current.update(ak=ak, sk=sk)
    current.update(bucket=bucket, region=region)
    CONFIG.parent.mkdir(parents=True, exist_ok=True)
    temp = CONFIG.with_name('.tos-' + uuid.uuid4().hex)
    fd = os.open(str(temp), os.O_WRONLY | os.O_CREAT | os.O_EXCL, 0o600)
    with os.fdopen(fd, 'w', encoding='utf-8') as stream:
        json.dump(current, stream, ensure_ascii=False)
    os.replace(temp, CONFIG)
    return info()


def stamp():
    if not info()['configured']:
        raise ValueError('本次包含视频。请先在右上角设置中填写TOS存储桶、地域及访问密钥，再准备生成。')
    return CONFIG.stat().st_mtime_ns


def fingerprint(path):
    digest = hashlib.sha256()
    with Path(path).open('rb') as stream:
        for chunk in iter(lambda: stream.read(1024 * 1024), b''):
            digest.update(chunk)
    return digest.hexdigest()


def metadata(path):
    try:
        result = subprocess.run([*system.media('video/bin'), str(path)], capture_output=True, timeout=30, check=True)
        return json.loads(result.stdout)
    except (OSError, subprocess.SubprocessError, ValueError):
        raise ValueError('无法读取这段素材的时长，请使用可正常播放的MP4、MOV、MP3或WAV文件。') from None


def upload_video(media, storage_stamp):
    if stamp() != storage_stamp:
        raise ValueError('TOS设置已变化，请重新准备并确认生成。')
    try:
        import tos
        from tos.enum import HttpMethodType, ACLType
    except ImportError:
        raise ValueError('视频上传组件尚未安装，请重新安装工作台。') from None
    cfg = read_config()
    try:
        endpoint = 'https://tos-' + cfg['region'] + '.volces.com'
        client = tos.TosClientV2(cfg['ak'], cfg['sk'], endpoint, cfg['region'], max_retry_count=2)
        cache_id = hashlib.sha256((cfg['region'] + '\n' + cfg['bucket'] + '\n' + media['sha256']).encode()).hexdigest()
        # The lock keeps simultaneous generations from uploading the same content twice.
        with UPLOAD_LOCK:
            cache = upload_cache()
            saved = cache.get(cache_id, {})
            key = saved.get('key')
            if key:
                try:
                    remote = client.head_object(cfg['bucket'], key)
                    if remote.content_length != Path(media['path']).stat().st_size or remote.meta.get('sha256') != media['sha256']:
                        key = None
                except tos.exceptions.TosServerError as error:
                    if error.status_code == 404:
                        key = None
                    else:
                        raise
            if not key:
                # Never overwrite a user's object, even after a cached object changes.
                key = 'seedance-workbench/' + uuid.uuid4().hex + Path(media['path']).suffix.lower()
                with Path(media['path']).open('rb') as stream:
                    client.put_object(cfg['bucket'], key, content=stream, content_type=media['mime'],
                                      acl=ACLType.ACL_Private, meta={'sha256': media['sha256']})
                cache[cache_id] = {'key': key}
                save_upload_cache(cache)
            signed = client.pre_signed_url(HttpMethodType.Http_Method_Get, cfg['bucket'], key, expires=172800)
            return signed.signed_url
    except Exception:
        # SDK errors can include signed URLs and credential details. Do not expose them.
        raise ValueError('视频上传或复用失败，未提交生成。请检查TOS地域、存储桶和访问密钥的上传及读取权限。') from None
