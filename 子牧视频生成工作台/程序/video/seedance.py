#!/usr/bin/env python3
"""Local, explicit-submit client for Ark-compatible video APIs. Standard library only."""
import argparse
import base64
import hashlib
import json
import mimetypes
import os
from pathlib import Path
import re
import sys
import tempfile
import urllib.error
import urllib.parse
import urllib.request
import uuid

ROOT = Path.home() / ".config" / "seedance-chat"
CONFIG = ROOT / "config.json"
TASKS = "/contents/generations/tasks"


def read_json(path):
    return json.loads(Path(path).read_text(encoding="utf-8"))


def save_json(path, value):
    path = Path(path)
    path.parent.mkdir(parents=True, exist_ok=True, mode=0o700)
    fd, name = tempfile.mkstemp(dir=str(path.parent), prefix=".write-")
    try:
        with os.fdopen(fd, "w", encoding="utf-8") as handle:
            json.dump(value, handle, ensure_ascii=False, indent=2)
            handle.write("\n")
            handle.flush()
            os.fsync(handle.fileno())
        os.replace(name, path)
    finally:
        if os.path.exists(name):
            os.unlink(name)


def emit(value):
    print(json.dumps(value, ensure_ascii=False, indent=2))


def endpoint(value):
    parsed = urllib.parse.urlsplit(value or "")
    if (parsed.scheme != "https" or not parsed.hostname or parsed.username
            or parsed.password or parsed.query or parsed.fragment):
        raise ValueError("缺少已确认的HTTPS接口地址，或地址包含不允许的鉴权信息。")
    return value.rstrip("/")


class NoRedirect(urllib.request.HTTPRedirectHandler):
    def redirect_request(self, req, fp, code, msg, headers, newurl):
        raise ValueError("API发生重定向，已停止，未向新地址发送密钥。")


class HttpsRedirect(urllib.request.HTTPRedirectHandler):
    def redirect_request(self, req, fp, code, msg, headers, newurl):
        if urllib.parse.urlsplit(newurl).scheme != "https":
            raise ValueError("下载被重定向到非HTTPS地址，已停止。")
        return super().redirect_request(req, fp, code, msg, headers, newurl)


def api(config, path, payload=None):
    base = endpoint(config.get("base_url"))
    key = (ROOT / "api_key").read_text(encoding="utf-8").strip()
    if not key or any(ch.isspace() for ch in key):
        raise ValueError("本地密钥为空或格式不完整。")
    body = None if payload is None else json.dumps(payload, ensure_ascii=False).encode("utf-8")
    req = urllib.request.Request(base + path, data=body, headers={
        "Authorization": "Bearer " + key,
        "Content-Type": "application/json",
        "Accept": "application/json",
    })
    try:
        with urllib.request.build_opener(NoRedirect()).open(req, timeout=60) as response:
            raw = response.read().decode("utf-8")
        return json.loads(raw.replace(key, "[REDACTED]"))
    except urllib.error.HTTPError as exc:
        # Keep only a bounded machine-readable error code, never the raw body,
        # message, request headers, or credentials echoed by a gateway.
        detail = ""
        try:
            failure = json.loads(exc.read(65536).decode("utf-8").replace(key, "[REDACTED]"))
            error = failure.get("error", {})
            code = error.get("code") if isinstance(error, dict) else None
            if isinstance(code, str) and re.fullmatch(r"[A-Za-z][A-Za-z0-9_.-]{0,95}", code):
                detail = "（%s）" % code
        except (ValueError, UnicodeError, AttributeError, OSError):
            pass
        raise RuntimeError("接口返回HTTP %s%s；未自动重试。" % (exc.code, detail)) from None
    except (urllib.error.URLError, TimeoutError, OSError):
        raise RuntimeError("网络请求未完成；未自动重试。收费提交的结果可能未知。") from None
    except (UnicodeError, json.JSONDecodeError):
        raise RuntimeError("接口未返回可解析的JSON；未自动重试。") from None


def fingerprint(path):
    return hashlib.sha256(Path(path).read_bytes()).hexdigest()


def diagnose_connection(config, task_id, direct=False):
    """Read one existing task; expose only redacted authentication diagnostics."""
    if not re.fullmatch(r"[A-Za-z0-9_.:-]{1,256}", task_id):
        raise ValueError("请提供已有的任务编号。")
    base = endpoint(config.get("base_url"))
    key = (ROOT / "api_key").read_text(encoding="utf-8").strip()
    result = {
        "read_only": True,
        "network_mode": "direct" if direct else "system_proxy",
        "base_url": base,
        "key_nonempty": bool(key),
        "key_ascii": key.isascii(),
        "key_contains_whitespace": any(c.isspace() for c in key),
        "key_contains_quotes": any(c in key for c in "\"'“”‘’"),
        "key_has_bearer_prefix": key.lower().startswith("bearer "),
    }
    if not key:
        return result
    request = urllib.request.Request(
        base + TASKS + "/" + urllib.parse.quote(task_id, safe=""),
        headers={"Authorization": "Bearer " + key, "Accept": "application/json"},
        method="GET",
    )
    handlers = [NoRedirect()]
    if direct:
        handlers.insert(0, urllib.request.ProxyHandler({}))
    try:
        with urllib.request.build_opener(*handlers).open(request, timeout=20) as response:
            payload = json.loads(response.read().decode("utf-8").replace(key, "[REDACTED]"))
            result.update(http_status=response.status, task_status=payload.get("status"),
                          model=payload.get("model"))
    except urllib.error.HTTPError as exc:
        result["http_status"] = exc.code
        try:
            payload = json.loads(exc.read(65536).decode("utf-8").replace(key, "[REDACTED]"))
            error = payload.get("error", {})
            if isinstance(error, dict):
                code = str(error.get("code", ""))
                if re.fullmatch(r"[A-Za-z][A-Za-z0-9_.-]{0,95}", code):
                    result["error_code"] = code
                message = str(error.get("message", ""))[:1200]
                message = re.sub(r"(?i)Bearer\s+\S+", "Bearer [REDACTED]", message)
                message = re.sub(r"(?i)\b(?:ark|sk|ak)-[A-Za-z0-9_.-]+", "[REDACTED]", message)
                result["error_message"] = message
        except (ValueError, UnicodeError, AttributeError, OSError):
            result["error_message"] = "服务端未返回可解析的错误信息。"
    except (urllib.error.URLError, TimeoutError, OSError):
        result["network_error"] = "连接未完成；没有创建生成任务。"
    return result


def local_images(payload):
    for item in payload.get("content", []):
        if item.get("type") == "image_url":
            location = item.get("image_url", {}).get("url", "")
            if isinstance(location, str) and location.startswith("/"):
                yield item, Path(location)


def summary(job, path):
    result = {"job": str(path), "state": job["state"], "task_id": job.get("task_id")}
    if job.get("response"):
        result["status"] = job["response"].get("status")
        result["error"] = job["response"].get("error", {}).get("code") if isinstance(job["response"].get("error"), dict) else None
    emit(result)


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    commands = parser.add_subparsers(dest="command", required=True)
    configure = commands.add_parser("configure", help="仅保存用户确认的接口地址，不联网")
    configure.add_argument("--base-url", required=True)
    prepare = commands.add_parser("prepare", help="离线准备单次视频请求")
    prepare.add_argument("--request", required=True)
    submit = commands.add_parser("submit", help="提交一次收费生成，不自动重试")
    submit.add_argument("--job", required=True)
    submit.add_argument("--confirm-cost", action="store_true", required=True)
    status = commands.add_parser("status", help="单次查询已有任务")
    status.add_argument("--job", required=True)
    download = commands.add_parser("download", help="下载已成功任务，不附带API密钥")
    download.add_argument("--job", required=True)
    download.add_argument("--output-dir", required=True)
    diagnose = commands.add_parser("diagnose", help="只读查询一个已有任务，输出脱敏连接诊断")
    diagnose.add_argument("--task-id", required=True)
    diagnose.add_argument("--direct", action="store_true")
    args = parser.parse_args()
    config = read_json(CONFIG)

    if args.command == "diagnose":
        emit(diagnose_connection(config, args.task_id, direct=args.direct))
        return

    if args.command == "configure":
        config["base_url"] = endpoint(args.base_url)
        save_json(CONFIG, config)
        emit({"saved": True, "base_url": config["base_url"], "network_called": False})
        return

    if args.command == "prepare":
        payload = read_json(args.request)
        if not isinstance(payload, dict) or not isinstance(payload.get("content"), list) or not payload["content"]:
            raise ValueError("视频请求必须包含非空content列表。")
        if any(k.lower() in ("api_key", "authorization", "headers", "base_url") for k in payload):
            raise ValueError("请求文件中不能包含密钥、鉴权头或接口地址。")
        payload.setdefault("model", config["video_model"])
        if payload["model"] != config["video_model"]:
            raise ValueError("请求模型与已配置接入点不一致，请先确认模型。")
        images = {}
        for item, image in local_images(payload):
            if image.stat().st_size >= 30 * 1024 * 1024:
                raise ValueError("本地图片过大，请改用服务商支持的素材方式。")
            images[str(image)] = fingerprint(image)
        path = ROOT / "jobs" / (uuid.uuid4().hex + ".json")
        job = {"state": "prepared", "base_url": config.get("base_url"), "request": payload, "images": images}
        save_json(path, job)
        summary(job, path)
        return

    path = Path(args.job).resolve()
    if path.parent != (ROOT / "jobs").resolve():
        raise ValueError("请使用本工具prepare生成的任务文件。")
    job = read_json(path)
    if args.command in ("submit", "status"):
        base = endpoint(config.get("base_url"))
        if job.get("base_url") and job["base_url"] != base:
            raise ValueError("任务接口地址与当前配置不一致，已停止。")

    if args.command == "submit":
        if job["state"] != "prepared":
            raise ValueError("此任务已有提交记录或提交结果未知，禁止重复提交。")
        payload = json.loads(json.dumps(job["request"]))
        for item, image in local_images(payload):
            if fingerprint(image) != job["images"].get(str(image)):
                raise ValueError("参考图片已变化，需要重新准备并确认。")
            mime = mimetypes.guess_type(str(image))[0] or ""
            if not mime.startswith("image/"):
                raise ValueError("无法确认参考图片格式。")
            item["image_url"]["url"] = "data:%s;base64,%s" % (mime, base64.b64encode(image.read_bytes()).decode("ascii"))
        if len(json.dumps(payload).encode("utf-8")) >= 64 * 1024 * 1024:
            raise ValueError("请求体过大，请减少素材或改用服务商素材URL。")
        # Permanent once-only marker protects against concurrent or uncertain retries.
        fd = os.open(str(path) + ".submitted", os.O_CREAT | os.O_EXCL | os.O_WRONLY, 0o600)
        os.close(fd)
        job.update(state="submit_unknown", base_url=base)
        save_json(path, job)
        response = api(config, TASKS, payload)
        job["response"] = response
        if isinstance(response, dict) and response.get("id"):
            job.update(state="submitted", task_id=response["id"])
        save_json(path, job)
        summary(job, path)
    elif args.command == "status":
        if not job.get("task_id"):
            raise ValueError("还没有任务ID；提交结果未知时不能重新收费提交。")
        response = api(config, TASKS + "/" + urllib.parse.quote(job["task_id"], safe=""))
        job.update(response=response, state=response.get("status", "submitted"))
        save_json(path, job)
        summary(job, path)
    else:
        response = job.get("response", {})
        if response.get("status") != "succeeded":
            raise ValueError("任务尚未确认成功，请先查询状态。")
        url = response.get("content", {}).get("video_url", "")
        parsed = urllib.parse.urlsplit(url)
        if parsed.scheme != "https" or not parsed.hostname or parsed.username or parsed.password:
            raise ValueError("没有可用的HTTPS视频下载地址。")
        directory = Path(args.output_dir).expanduser().resolve()
        directory.mkdir(parents=True, exist_ok=True)
        suffix = ".mov" if response.get("output_format") == "mov" or parsed.path.lower().endswith(".mov") else ".mp4"
        target = directory / (path.stem + suffix)
        if target.exists():
            emit({"video": str(target), "already_saved": True})
            return
        partial = target.with_suffix(suffix + ".part")
        try:
            with urllib.request.build_opener(HttpsRedirect()).open(url, timeout=60) as source:
                with partial.open("xb") as output:
                    while True:
                        chunk = source.read(1024 * 1024)
                        if not chunk:
                            break
                        output.write(chunk)
            os.replace(partial, target)
        except (urllib.error.URLError, OSError, TimeoutError):
            raise RuntimeError("下载未完成；若有.part文件，它是未完成下载，不是完整视频。") from None
        job["local_video"] = str(target)
        save_json(path, job)
        emit({"video": str(target)})


if __name__ == "__main__":
    try:
        main()
    except Exception as exc:
        if isinstance(exc, (ValueError, RuntimeError)):
            message = str(exc)
        elif isinstance(exc, FileExistsError):
            message = "已有提交标记或未完成下载文件，已停止；请先确认现有状态。"
        else:
            message = "本地操作未完成（%s）；未自动重试。" % type(exc).__name__
        print(message, file=sys.stderr)
        sys.exit(1)
