"""独立进程：先占位（全程只能成功一次，所以同一次尝试只会发一次），再运行，最后记退出码。"""
import json, os, subprocess, sys
from pathlib import Path
d = Path(sys.argv[1]); run = json.loads((d / 'run.json').read_text('utf-8'))
fd = os.open(str(d / 'started'), os.O_CREAT | os.O_EXCL | os.O_WRONLY)
os.write(fd, str(os.getpid()).encode()); os.fsync(fd); os.close(fd)
with open(d / 'out.log', 'wb') as o, open(d / 'err.log', 'wb') as e:
    p = subprocess.run(run['args'], input=run['input'].encode(), stdout=o, stderr=e, cwd=str(d))
(d / 'exit.tmp').write_text(str(p.returncode)); os.replace(d / 'exit.tmp', d / 'exit')
