// 工作台的成片：把几段视频按剪辑清单合成一条。画面、声音、字各一轨；质感和黑边盖在画面上，字在最上面。
// 这里的算法和网页预览（web/film/app.js）是同一套，改一边要改另一边。
import React from 'react'
import {AbsoluteFill, Audio, Composition, OffthreadVideo, Sequence, interpolate, registerRoot, staticFile, useCurrentFrame, useVideoConfig} from 'remotion'
type Words = {kind: 'title' | 'line'; text: string; from: number; frames: number}
type Cut = {file: string; from: number; frames: number; trim: number; lead: number; tail: number; leadBlack: boolean; tailBlack: boolean; sound: boolean; speed: number; early: number; late: number; over: number; flow: boolean; flowIn: boolean; texts: Words[]}
type Look = {filter: string; grain: number; dark: number}
type Props = {cuts: Cut[]; width: number; height: number; fps: number; total: number; look: Look; bars: boolean}
const FIT = {extrapolateLeft: 'clamp', extrapolateRight: 'clamp'} as const
const FONT = '"PingFang SC","Hiragino Sans GB",-apple-system,sans-serif'
const Shot: React.FC<{c: Cut; look: Look}> = ({c, look}) => {
  const f = useCurrentFrame()
  const up = c.lead ? interpolate(f, [0, c.lead], [0, 1], FIT) : 1
  const down = c.tail ? interpolate(f, [c.frames - c.tail, c.frames], [1, 0], FIT) : 1
  // 叠化：后一段慢慢盖上来，前一段垫在下面不变淡，画面才不会闪暗；黑场才真的变黑
  return <AbsoluteFill style={{opacity: up * (c.tailBlack ? down : 1)}}>
    <OffthreadVideo src={staticFile(c.file)} trimBefore={c.trim} playbackRate={c.speed} muted style={{width: '100%', height: '100%', objectFit: 'contain', filter: look.filter}} />
  </AbsoluteFill>
}
// 声音：可以比画面早到、晚走。早到晚走的用四分之一秒进出，直接切的地方前后两段交叉着过渡，中间不留空
const Sound: React.FC<{c: Cut; fps: number}> = ({c, fps}) => {
  const all = c.early + c.frames + c.late + c.over, soft = Math.round(fps / 4), a = c.early ? Math.min(soft, c.early) : c.lead || (c.flowIn ? 0 : 1), z = c.late ? Math.min(soft, c.late) : c.tail || c.over || (c.flow ? 0 : 1)
  return <Audio src={staticFile(c.file)} trimBefore={Math.max(0, Math.round(c.trim - c.early * c.speed))} playbackRate={c.speed} volume={g => Math.min(1, (g + 1) / (a + 1)) * Math.min(1, (all - g) / (z + 1))} />
}
const Text: React.FC<{t: Words; bars: boolean}> = ({t, bars}) => {
  const f = useCurrentFrame(), {width: w, height: h, fps} = useVideoConfig(), title = t.kind === 'title', soft = Math.min(Math.round(fps * (title ? .5 : .12)), Math.floor(t.frames / 2)) || 1, side = Math.min(w, h)
  const see = interpolate(f, [0, soft, t.frames - soft, t.frames], [0, 1, 1, 0], FIT), edge = bars ? Math.max(0, (h - w / 2.35) / 2) : 0
  return <AbsoluteFill style={{opacity: see, alignItems: 'center', justifyContent: title ? 'center' : 'flex-end', paddingBottom: title ? 0 : edge + side * .055, fontFamily: FONT, color: '#fff', textAlign: 'center'}}>
    <div style={title ? {fontSize: side * .105, fontWeight: 500, letterSpacing: '.22em', marginRight: '-.22em', textShadow: `0 0 ${side * .05}px #000a`} : {fontSize: side * .046, fontWeight: 500, lineHeight: 1.4, maxWidth: '84%', textShadow: `0 0 ${side * .006}px #000, 0 ${side * .002}px ${side * .012}px #000c`}}>{t.text}</div>
  </AbsoluteFill>
}
// 颗粒：一小块固定的噪点，每帧换个位置铺满
const noise = (() => { if (typeof document === 'undefined') return ''; const c = document.createElement('canvas'); c.width = c.height = 220; const x = c.getContext('2d')!, d = x.createImageData(220, 220); let s = 7; for (let i = 0; i < d.data.length; i += 4) { s = s * 16807 % 2147483647; const v = s % 256; d.data[i] = d.data[i + 1] = d.data[i + 2] = v; d.data[i + 3] = 255 } x.putImageData(d, 0, 0); return c.toDataURL() })()
const Finish: React.FC<{look: Look; bars: boolean}> = ({look, bars}) => {
  const f = useCurrentFrame(), {width: w, height: h} = useVideoConfig(), edge = bars ? Math.max(0, (h - w / 2.35) / 2) : 0
  return <>
    {look.dark ? <AbsoluteFill style={{background: `radial-gradient(ellipse at center, transparent 52%, rgba(0,0,0,${look.dark}) 100%)`}} /> : null}
    {look.grain ? <AbsoluteFill style={{backgroundImage: `url(${noise})`, backgroundPosition: `${f * 83 % 220}px ${f * 137 % 220}px`, mixBlendMode: 'overlay', opacity: look.grain}} /> : null}
    {edge ? <><div style={{position: 'absolute', left: 0, right: 0, top: 0, height: edge, background: '#000'}} /><div style={{position: 'absolute', left: 0, right: 0, bottom: 0, height: edge, background: '#000'}} /></> : null}
  </>
}
const Film: React.FC<Props> = ({cuts, look, bars, fps}) => <AbsoluteFill style={{background: '#000'}}>
  {cuts.map((c, i) => <Sequence key={i} from={c.from} durationInFrames={c.frames} premountFor={15}><Shot c={c} look={look} /></Sequence>)}
  <Finish look={look} bars={bars} />
  {cuts.flatMap((c, i) => c.texts.map((t, k) => <Sequence key={i + '-' + k} from={c.from + t.from} durationInFrames={t.frames}><Text t={t} bars={bars} /></Sequence>))}
  {cuts.map((c, i) => c.sound ? <Sequence key={'s' + i} from={c.from - c.early} durationInFrames={c.early + c.frames + c.late + c.over}><Sound c={c} fps={fps} /></Sequence> : null)}
</AbsoluteFill>
const one: Props = {cuts: [], width: 1920, height: 1080, fps: 30, total: 1, look: {filter: 'none', grain: 0, dark: 0}, bars: false}
registerRoot(() => <Composition id="film" component={Film} defaultProps={one} width={one.width} height={one.height} fps={one.fps} durationInFrames={1}
  calculateMetadata={({props}) => ({width: props.width, height: props.height, fps: props.fps, durationInFrames: Math.max(1, props.total)})} />)
