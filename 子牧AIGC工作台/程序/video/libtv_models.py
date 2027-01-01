"""Translate official video model schemas to workbench controls and CLI settings."""
import json
from pathlib import Path

SOURCE = json.loads(Path(__file__).with_suffix('.json').read_text('utf-8'))
BY_NAME = {m['name']:m for m in SOURCE}
LABELS = {'text':'文生视频','single':'图生视频','keyframes':'首尾帧','reference':'全能参考'}


def options(prop):
    items = {}
    for option in prop.get('enum',[]):
        if isinstance(option,dict):
            value=str(option.get('value'))
            label=option.get('displayName') or value
        else:
            value=label=str(option)
        if value.strip():
            items[value] = '自适应' if value in ('auto','adaptive') else label
    return items


def profile(entry,schema):
    name,key=entry['name'],entry['key']
    props=schema['properties']
    settings=schema['config']['settings']
    mt=props.get('modeType',{})
    items=mt.get('items',{})
    available=set(settings) if isinstance(settings,dict) else set(items)
    if isinstance(settings,list) and not any('media' in r.get('require',[]) and r.get('mode')=='all' for r in schema.get('rules',[])):
        available.add('text2video')
    modes={}
    if 'text2video' in available:
        modes['text']='text2video'
    if 'singleImage2video' in available:
        modes['single']='singleImage2video'
    elif 'frames2video' in available and items.get('frames2video',[1,2])[0]<=1:
        modes['single']='frames2video'
    elif 'image2video' in available:
        modes['single']='image2video'
    if 'frames2video' in available and items.get('frames2video',[1,2])[1]>=2:
        modes['keyframes']='frames2video'
    for mode in ('mixed2video','image2video','video2video'):
        if mode in available:
            modes['reference']=mode
            break
    source=''
    if key=='omnihuman-1.5':
        modes={'reference':'audio2video'}
        source='audio'
    elif key=='kling-v3-motion-control':
        modes={'reference':'mixed2video'}
        source='video'
    result={}
    for local,remote in modes.items():
        fields=settings[remote] if isinstance(settings,dict) else settings
        def field(*prefix):
            return next((x for x in fields if x.startswith(prefix) and x in props),None)
        r=field('ratio','frameRatio')
        q=field('quality') or field('resolution')
        duration=props.get('duration',{}) if 'duration' in fields else {}
        seconds=[int(v) for v in options(duration)]
        ratios=options(props[r]) if r else {}
        quality=options(props[q]) if q else {}
        limits=items.get(remote,[1,1] if remote=='video2video' else [1,9])
        caps=mt.get('mixed2videoConfig',{}) if remote=='mixed2video' else {}
        maxes=mt.get('maxByTypeByMode',{}).get(remote,{})
        counts={k:maxes.get(k,caps.get(k+'Max',default)) for k,default in
                [('image',0 if remote=='video2video' else limits[1]),('video',1 if remote=='video2video' else 0),('audio',0)]}
        if source:
            counts={'image':1,'video':int(source=='video'),'audio':int(source=='audio')}
            limits=[2,2]
        result[local]=dict(mode=remote,ratioField=props[r].get('originalField',r) if r else None,
            ratios=ratios or {'adaptive':'跟随素材'},qualityField=props[q].get('originalField',q) if q else None,
            qualities=quality or {'auto':'自适应'},sound='enableSound' in fields,
            min=min(seconds) if seconds else duration.get('min',1),max=max(seconds) if seconds else duration.get('max',60),
            seconds=seconds,default=duration.get('default',5),derived=source,limits=limits,counts=counts,
            withVideo=caps.get('imageMaxWithVideo'),audioOnly=caps.get('allowAudioOnly',False),
            rules=[x for x in schema.get('settingsRules',[]) if ('conflict' in x or 'override' in x)
                   and remote in x.get('forModeTypes',[remote])])
    return dict(name=name,group=entry['group'],modes=result)


CATALOG=[profile(m,m) for m in SOURCE]


def validate(command,body,counts,media):
    entry=BY_NAME.get(body.get('libtvModel'))
    if not entry:
        raise ValueError('请重新选择LibTV模型。')
    raw=command('model',entry['key'])
    schema=raw.get('schema') or {}
    if not schema.get('properties') or not schema.get('config'):
        raise ValueError('无法读取当前模型规格，请重新选择。')
    desc=profile(entry,schema)
    mode=body['videoMode']
    spec=desc['modes'].get(mode)
    if not spec:
        raise ValueError('该模型支持'+'、'.join(LABELS[m] for m in desc['modes'])+'，请调整模式。')
    duration=body['duration']
    resolution=body['resolution']
    ratio=body['aspectRatio']
    if resolution not in spec['qualities'] or ratio not in spec['ratios']:
        raise ValueError('当前模型的画幅或清晰度已变化，请重新选择。')
    params={'modeType':spec['mode'],'count':1}
    source=spec['derived']
    if source:
        if counts!=spec['counts']:
            raise ValueError('请添加1张图片和1段'+('音频' if source=='audio' else '视频')+'。')
        duration=next(m['duration'] for m in media if m['kind']==source)
        if source=='video' and duration<3:
            raise ValueError('动作迁移需要3至30秒的参考视频。')
        body['duration']=round(duration,2)
    else:
        if spec['seconds'] and duration not in spec['seconds']:
            raise ValueError('该模型支持的秒数为'+'、'.join(map(str,spec['seconds'])))
        if not spec['min']<=duration<=spec['max']:
            raise ValueError('该模型支持%d至%d秒。'%(spec['min'],spec['max']))
        params['duration']=duration
    if mode=='reference':
        lo,hi=spec['limits']
        if not lo<=len(media)<=hi:
            raise ValueError('当前模型的参考素材数量应为%d至%d份。'%(lo,hi))
        for kind,label in [('image','图片'),('video','视频'),('audio','音频')]:
            limit=spec['counts'][kind]
            if kind=='image' and counts['video'] and spec['withVideo'] is not None:
                limit=min(limit,spec['withVideo'])
            if counts[kind]>limit:
                raise ValueError('当前组合最多支持%d份%s参考。'%(limit,label))
        if counts['audio']==len(media) and not spec['audioOnly']:
            raise ValueError('这个模型不支持单独使用音频，请补充画面参考。')
    for rule in spec['rules']:
        conflicts=rule.get('conflict')
        if conflicts and all((duration if c['field']=='duration' else resolution) in c['values'] for c in conflicts):
            raise ValueError(rule['message'])
        if counts['video'] and mode=='reference' and duration>rule.get('override',{}).get('duration',{}).get('max',1000):
            raise ValueError(rule['message'])
    if spec['ratioField']:params[spec['ratioField']]=ratio
    if spec['qualityField']:params[spec['qualityField']]=resolution
    if spec['sound']:params['enableSound']='on' if body.get('generateAudio') is True else 'off'
    return dict(mode=spec['mode'],params=params,qualityName=spec['qualities'][resolution],
                ratioName=spec['ratios'][ratio],derived=source,hasSoundSwitch=spec['sound'],
                promptLimit=schema['properties'].get('prompt',{}).get('maxLength',0))
