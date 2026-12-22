import React, { useCallback, useEffect, useRef, useState } from 'react'
import Sprite from './Sprite'
import { SPRITES } from './spriteData'

// 이상한 동굴 던전 (솔로 덱빌딩 로그라이크)
// 주의: DungeonParty.jsx 에서 아래 named export 들을 함께 사용하므로 시그니처를 그대로 유지합니다.

export const EMOJI_FONT = '"Apple Color Emoji","Segoe UI Emoji","Noto Color Emoji",sans-serif'

let _ac = null
function tone({ f = 440, to = null, d = 0.1, type = 'square', v = 0.04, at = 0 }) {
  try {
    const AC = window.AudioContext || window.webkitAudioContext
    if (!AC) return
    if (!_ac) _ac = new AC()
    if (_ac.state === 'suspended') _ac.resume()
    const t0 = _ac.currentTime + at
    const o = _ac.createOscillator()
    const g = _ac.createGain()
    o.type = type
    o.frequency.setValueAtTime(f, t0)
    if (to) o.frequency.exponentialRampToValueAtTime(to, t0 + d)
    g.gain.setValueAtTime(v, t0)
    g.gain.exponentialRampToValueAtTime(0.0001, t0 + d)
    o.connect(g); g.connect(_ac.destination)
    o.start(t0); o.stop(t0 + d + 0.02)
  } catch (e) { /* 무시 */ }
}
export const SFX = {
  kill: () => { tone({ f: 760, to: 90, d: 0.45, type: 'sawtooth', v: 0.05 }); [880, 1175, 1568].forEach((f, i) => tone({ f, d: 0.12, type: 'triangle', v: 0.035, at: 0.25 + i * 0.07 })) },
  flip: () => tone({ f: 520, to: 780, d: 0.07, type: 'triangle', v: 0.035 }),
  atk: () => { tone({ f: 320, to: 80, d: 0.15, type: 'sawtooth', v: 0.05 }); tone({ f: 950, to: 220, d: 0.06, v: 0.03 }) },
  block: () => { tone({ f: 190, d: 0.1, type: 'triangle', v: 0.06 }); tone({ f: 380, d: 0.09, type: 'triangle', v: 0.04, at: 0.05 }) },
  heal: () => { [523, 659, 784].forEach((f, i) => tone({ f, d: 0.12, type: 'sine', v: 0.045, at: i * 0.09 })) },
  hurt: () => tone({ f: 190, to: 55, d: 0.26, type: 'sawtooth', v: 0.06 }),
  clear: () => { [523, 659, 784].forEach((f, i) => tone({ f, d: 0.14, v: 0.04, at: i * 0.1 })) },
  win: () => { [523, 659, 784, 1047].forEach((f, i) => tone({ f, d: 0.18, v: 0.045, at: i * 0.13 })) },
  lose: () => { [392, 330, 262, 196].forEach((f, i) => tone({ f, d: 0.24, type: 'triangle', v: 0.05, at: i * 0.2 })) },
}

const THEMES = {
  upper: { bg: 'linear-gradient(#243B2C, #14241A)', floor: 'linear-gradient(#1D3124, #101B14)', edge: '#4A3525', glow: 'rgba(255,210,120,0.38)' },
  mid:   { bg: 'linear-gradient(#3D2B1F, #1E140D)', floor: 'linear-gradient(#302016, #160E09)', edge: '#4A3525', glow: 'rgba(255,170,85,0.45)' },
  deep:  { bg: 'linear-gradient(#252A42, #121524)', floor: 'linear-gradient(#1D2136, #0D0F1B)', edge: '#4A3525', glow: 'rgba(150,185,255,0.38)' },
  boss:  { bg: 'linear-gradient(#441C28, #1C0B10)', floor: 'linear-gradient(#34141E, #14070B)', edge: '#4A3525', glow: 'rgba(255,110,130,0.5)' },
}
export const themeOf = (floor) => (floor >= 10 ? THEMES.boss : floor === 5 ? THEMES.mid : floor >= 6 ? THEMES.deep : THEMES.upper)

export const intentView = (it) => {
  if (!it) return { icon: '…', text: '', bg: '#FFFDF7', bd: '#4A3525', fg: '#4A3525', label: '' }
  if (it.t === 'atk') return { icon: '⚔️', text: `${it.v}${it.h > 1 ? `×${it.h}` : ''}`, bg: '#FFD9E2', bd: '#4A3525', fg: '#9E2A3B', label: '공격' }
  if (it.t === 'def') return { icon: '🛡️', text: `${it.v}`, bg: '#DCF0FF', bd: '#4A3525', fg: '#1F5E8E', label: '방어' }
  if (it.t === 'buff') return { icon: '🔥', text: `+${it.v}`, bg: '#FFE79B', bd: '#4A3525', fg: '#9A4A12', label: '강화' }
  return { icon: '…', text: '', bg: '#FFFDF7', bd: '#4A3525', fg: '#4A3525', label: '' }
}

export const reasonText = (r) => {
  switch (r) {
    case 'not_logged_in': return '로그인이 필요해요.'
    case 'no_profile': return '프로필을 찾을 수 없어요. 디스코드 로그인 후 채팅을 한 번 남겨 주세요!'
    case 'no_energy': return '이번 턴 에너지가 모자라요.'
    case 'not_in_fight': return '지금은 전투 중이 아니에요.'
    case 'not_in_reward': return '지금은 보상 카드를 고를 때가 아니에요.'
    default: return '처리하지 못했어요. 잠시 후 다시 시도해 주세요.'
  }
}

export function Bar({ value, max, color, label, h = 16 }) {
  const pct = max > 0 ? Math.max(0, Math.min(100, (value / max) * 100)) : 0
  return (
    <div style={{ position: 'relative', height: `${h}px`, background: 'rgba(30,20,14,0.82)', border: '2px solid #FFFDF7', borderRadius: `${h / 2}px`, overflow: 'hidden' }}>
      <div style={{ position: 'absolute', left: 0, top: 0, bottom: 0, width: `${pct}%`, background: '#FFFDF7', opacity: 0.85, transition: 'width 0.9s ease 0.3s' }} />
      <div style={{ position: 'absolute', left: 0, top: 0, bottom: 0, width: `${pct}%`, background: color, transition: 'width 0.2s' }} />
      <span style={{ position: 'absolute', inset: 0, display: 'flex', alignItems: 'center', justifyContent: 'center', fontSize: `${Math.max(10, h - 5)}px`, fontWeight: 900, color: '#FFFDF7', textShadow: '0 1px 2px #000, 0 0 3px #000' }}>
        {label ?? `${value} / ${max}`}
      </span>
    </div>
  )
}

export function Chip({ children, bg = '#FFFDF7', color = '#4A3525' }) {
  return (
    <span style={{ fontSize: '11px', fontWeight: 800, padding: '2px 9px', borderRadius: '999px', border: '1.5px solid #4A3525', background: bg, color, whiteSpace: 'nowrap' }}>
      {children}
    </span>
  )
}

export function CardFace({ card, onClick, disabled, highlight, revealed = true, delay = 0, afford = true }) {
  const attack = card.type === 'attack'
  const art = SPRITES[`card_${card.id}`]
  const face = { position: 'absolute', inset: 0, backfaceVisibility: 'hidden', WebkitBackfaceVisibility: 'hidden', borderRadius: '16px' }
  const dim = disabled && revealed
  return (
    <div style={{ perspective: '700px', height: '166px' }}>
      <div style={{
        position: 'relative', width: '100%', height: '100%', transformStyle: 'preserve-3d',
        transform: revealed ? 'rotateY(0deg)' : 'rotateY(180deg)',
        transition: 'transform 0.55s cubic-bezier(0.3, 0.7, 0.3, 1)', transitionDelay: `${revealed ? delay : 0}ms`,
      }}>
        <button
          type="button"
          className="dg-card"
          onClick={onClick}
          disabled={disabled}
          style={{
            ...face,
            textAlign: 'center',
            padding: '36px 6px 8px',
            cursor: disabled ? 'default' : 'pointer',
            border: highlight ? '2.5px solid #F4B942' : '2.5px solid #4A3525',
            background: attack ? 'linear-gradient(#FFF5F7, #FFD6E0)' : 'linear-gradient(#F4FAFF, #D6ECFF)',
            opacity: dim ? 0.58 : 1,
            filter: dim ? 'grayscale(0.55)' : 'none',
            boxShadow: dim ? 'none' : highlight ? '0 4px 0 #B45309, 0 0 14px rgba(244,185,66,0.55)' : '0 4px 0 #4A3525',
            fontFamily: EMOJI_FONT,
            display: 'flex',
            flexDirection: 'column',
            alignItems: 'center',
            gap: '3px',
          }}
        >
          <span title="필요한 에너지" style={{
            position: 'absolute', top: '5px', left: '5px', width: '32px', height: '32px', borderRadius: '50%',
            background: afford ? '#FFE79B' : '#FFB7B2',
            color: '#4A3525', fontSize: '19px', fontWeight: 900, lineHeight: 1, fontFamily: 'var(--font-display, inherit)',
            display: 'flex', alignItems: 'center', justifyContent: 'center',
            border: '2px solid #4A3525', boxShadow: '0 2px 0 #4A3525',
          }}>{card.cost}</span>
          <span style={{
            position: 'absolute', top: '6px', right: '7px', fontSize: '10px', fontWeight: 900,
            color: attack ? '#9E2A3B' : '#1F5E8E', fontFamily: 'inherit',
          }}>{attack ? '공격' : '스킬'}</span>
          <Sprite sheet={art} size={54} fallback={card.emoji} />
          <span className="ck-title" style={{ fontSize: '13.5px', color: '#4A3525' }}>{card.name}</span>
          <span style={{ fontSize: '11px', color: '#5E4938', lineHeight: 1.3, fontFamily: 'inherit', fontWeight: 700 }}>{card.desc}</span>
        </button>
        <div style={{
          ...face, transform: 'rotateY(180deg)', border: '2.5px solid #4A3525',
          background: 'repeating-linear-gradient(45deg, #BEEB9F 0 8px, #A5DC82 8px 16px)',
          display: 'flex', alignItems: 'center', justifyContent: 'center',
        }}>
          <Sprite sheet={SPRITES.card_back} size={64} fallback="🌱" />
        </div>
      </div>
    </div>
  )
}

export function DeathBurst() {
  const bits = [['✨', -46, -40], ['💥', 44, -34], ['⭐', -52, 6], ['✨', 50, 12], ['💫', -20, -58], ['⭐', 24, -56]]
  return (
    <div style={{ position: 'absolute', left: '50%', top: '45%', width: 0, height: 0, pointerEvents: 'none', zIndex: 8 }}>
      {bits.map(([e, dx, dy], i) => (
        <span key={i} style={{ position: 'absolute', left: '-9px', top: '-9px', fontSize: '18px', opacity: 0, fontFamily: EMOJI_FONT, '--dx': `${dx}px`, '--dy': `${dy}px`, animation: `dgBurst 0.9s ease-out ${i * 0.04}s forwards` }}>{e}</span>
      ))}
      <span className="ck-title" style={{ position: 'absolute', left: 0, top: '-34px', whiteSpace: 'nowrap', fontSize: '20px', color: '#FFE79B', textShadow: '0 2px 0 #4A3525, 0 0 8px #000', opacity: 0, animation: 'dgDefeatText 1.1s ease-out 0.1s forwards' }}>토벌!</span>
    </div>
  )
}

export const heroSheetOf = (teamId, state) => SPRITES[`hero_${teamId}_${state}`] || SPRITES[`hero_${state}`]

export const DG_STYLES = `
  @keyframes dgShake { 0%,100% { transform: translateX(0) } 20% { transform: translateX(6px) } 40% { transform: translateX(-6px) } 60% { transform: translateX(4px) } 80% { transform: translateX(-3px) } }
  @keyframes dgFloat { 0% { opacity: 0; transform: translateY(6px) scale(0.6) } 15% { opacity: 1; transform: translateY(-4px) scale(1.25) } 100% { opacity: 0; transform: translateY(-50px) scale(1) } }
  @keyframes dgFade { 0% { opacity: 1 } 100% { opacity: 0 } }
  @keyframes dgBanner { 0% { opacity: 0; transform: translateY(12px) scale(0.92) } 15% { opacity: 1; transform: translateY(0) scale(1) } 80% { opacity: 1 } 100% { opacity: 0; transform: translateY(-6px) } }
  @keyframes dgBob { 0%,100% { transform: translateY(0) } 50% { transform: translateY(-3px) } }
  @keyframes dgPulse { 0%,100% { box-shadow: 0 3px 0 #4A3525, 0 0 0 0 rgba(255,231,155,0.8) } 50% { box-shadow: 0 3px 0 #4A3525, 0 0 0 8px rgba(255,231,155,0) } }
  @keyframes dgFlicker { 0%,100% { opacity: 0.55 } 35% { opacity: 0.9 } 60% { opacity: 0.65 } 80% { opacity: 0.85 } }
  @keyframes dgDie { 0% { filter: brightness(2.4) saturate(0); transform: translateX(0) } 14% { transform: translateX(9px) } 28% { transform: translateX(-9px); filter: brightness(2) saturate(0.2) } 42% { transform: translateX(5px) scale(1.06) } 100% { transform: translateY(36px) scale(0.12) rotate(18deg); opacity: 0; filter: brightness(2.8) saturate(0) } }
  @keyframes dgBurst { 0% { opacity: 0; transform: translate(0, 0) scale(0.4) } 20% { opacity: 1 } 100% { opacity: 0; transform: translate(var(--dx), var(--dy)) scale(1.3) rotate(120deg) } }
  @keyframes dgDefeatText { 0% { opacity: 0; transform: translate(-50%, 8px) scale(0.6) } 25% { opacity: 1; transform: translate(-50%, -6px) scale(1.2) } 100% { opacity: 0; transform: translate(-50%, -34px) scale(1) } }
  .dg-card { transition: transform 0.12s; }
  .dg-card:not(:disabled):hover { transform: translateY(-5px); }
  .dg-card:not(:disabled):active { transform: translateY(-2px) scale(1.02); }
`

const sleep = (ms) => new Promise((r) => setTimeout(r, ms))

export default function DungeonRun({ supabase, session, teamId, onChanged, onNotify }) {
  const [run, setRun] = useState(null)
  const [loading, setLoading] = useState(true)
  const [busy, setBusy] = useState(false)
  const [problem, setProblem] = useState('')
  const busyRef = useRef(false)
  const [heroAnim, setHeroAnim] = useState('idle')
  const [enemyFx, setEnemyFx] = useState('')
  const [stageFx, setStageFx] = useState('')
  const [floaters, setFloaters] = useState([])
  const [banner, setBanner] = useState(null)
  const [showLog, setShowLog] = useState(false)
  const [muted, setMuted] = useState(() => { try { return localStorage.getItem('dg_mute') === '1' } catch (e) { return false } })
  const mutedRef = useRef(muted)
  const floaterId = useRef(0)
  const runRef = useRef(null)
  const fxTimers = useRef([])
  const [revealedKey, setRevealedKey] = useState('')

  const say = (msg) => {
    if (onNotify) onNotify(msg)
    else alert(msg)
  }

  useEffect(() => { runRef.current = run }, [run])
  useEffect(() => { mutedRef.current = muted }, [muted])
  const sfx = (name) => { if (!mutedRef.current && SFX[name]) SFX[name]() }
  const toggleMute = () => {
    const next = !mutedRef.current
    setMuted(next)
    try { localStorage.setItem('dg_mute', next ? '1' : '0') } catch (e) { /* 무시 */ }
  }

  const revealKey = run ? `${run.status}-${run.phase}-${run.floor}-${run.turn}` : ''
  const revealed = revealKey !== '' && revealedKey === revealKey
  useEffect(() => {
    if (!revealKey) return undefined
    const id = setTimeout(() => { setRevealedKey(revealKey); sfx('flip') }, 250)
    return () => clearTimeout(id)
  }, [revealKey])
  useEffect(() => () => { fxTimers.current.forEach(clearTimeout) }, [])

  useEffect(() => {
    if (!run || run.status !== 'active' || run.phase !== 'fight' || !run.enemy || run.turn > 1) return undefined
    const boss = run.floor === 5 || run.floor === 10
    setBanner({ k: `f${run.floor}-${Date.now()}`, title: boss ? `우두머리 · ${run.enemy.name}` : `지하 ${run.floor}층`, sub: boss ? `지하 ${run.floor}층` : run.enemy.name, boss })
    const id = setTimeout(() => setBanner(null), 1500)
    return () => clearTimeout(id)
  }, [run?.floor, run?.phase, run?.status])

  const later = (ms, f) => { fxTimers.current.push(setTimeout(f, ms)) }
  const spawn = (side, text, kind) => {
    const id = ++floaterId.current
    setFloaters((l) => [...l, { id, side, text, kind, x: Math.round(Math.random() * 36 - 18) }])
    later(1000, () => setFloaters((l) => l.filter((f) => f.id !== id)))
  }

  const triggerFx = (fn, prev, next) => {
    if (!prev || !next) return
    const pe = prev.enemy
    const ne = next.enemy
    if (fn === 'site_dungeon_play') {
      const dmg = pe ? pe.hp - (ne ? ne.hp : 0) : 0
      const blockLoss = pe && ne ? pe.block - ne.block : 0
      const gainBlock = (next.block || 0) - (prev.block || 0)
      const heal = (next.hp || 0) - (prev.hp || 0)
      const vuln = pe && ne ? (ne.vuln || 0) - (pe.vuln || 0) : 0
      const str = (next.str || 0) - (prev.str || 0)
      if (dmg > 0 || blockLoss > 0) {
        setHeroAnim('attack'); setEnemyFx('hit')
        later(450, () => setHeroAnim('idle')); later(380, () => setEnemyFx(''))
      }
      if (dmg > 0) { spawn('enemy', `-${dmg}`, 'dmg'); sfx('atk') }
      else if (blockLoss > 0) { spawn('enemy', `막힘 ${blockLoss}`, 'block'); sfx('block') }
      if (gainBlock > 0) { spawn('hero', `+${gainBlock} 방어`, 'block'); if (dmg <= 0) sfx('block') }
      if (heal > 0) { spawn('hero', `+${heal}`, 'heal'); sfx('heal') }
      if (vuln > 0) spawn('enemy', '취약!', 'buff')
      if (str > 0) spawn('hero', `힘 +${str}`, 'buff')
      if (dmg <= 0 && blockLoss <= 0 && gainBlock <= 0 && heal <= 0 && !vuln && !str) sfx('flip')
    } else if (fn === 'site_dungeon_end_turn' && pe) {
      const it = pe.intent
      const lost = (prev.hp || 0) - (next.hp || 0)
      if (it?.t === 'atk') { setEnemyFx('lunge'); later(320, () => setEnemyFx('')) }
      if (lost > 0) {
        spawn('hero', `-${lost}`, 'dmg')
        setHeroAnim('hurt'); setStageFx('hurt'); sfx('hurt')
        later(450, () => { setHeroAnim('idle'); setStageFx('') })
      } else if (it?.t === 'atk') {
        spawn('hero', '막아냈다!', 'block'); sfx('block')
      }
      if (it?.t === 'def' && ne) { const g = (ne.block || 0) - (pe.block || 0); if (g > 0) spawn('enemy', `+${g} 방어`, 'block') }
      if (it?.t === 'buff' && ne) { const g = (ne.str || 0) - (pe.str || 0); if (g > 0) spawn('enemy', `힘 +${g}`, 'buff') }
    }
    if (next.status === 'won') later(1700, () => sfx('win'))
    else if (next.status === 'dead') later(500, () => sfx('lose'))
    else if (next.phase === 'reward' && prev.phase !== 'reward') later(1650, () => sfx('clear'))
  }

  const load = useCallback(async () => {
    if (!session) { setRun(null); setLoading(false); return }
    setLoading(true)
    const { data, error } = await supabase.rpc('site_dungeon_state')
    setLoading(false)
    if (error || !data) { setProblem('error'); return }
    if (data.ok === false) { setProblem(data.reason || 'error'); return }
    setProblem('')
    setRun(data)
  }, [supabase, session?.user?.id])

  useEffect(() => { load() }, [load])

  const call = async (fn, args) => {
    if (busyRef.current) return
    busyRef.current = true
    setBusy(true)
    try {
      const { data, error } = await supabase.rpc(fn, args)
      if (error || !data) {
        say('동굴 탐험 중 문제가 생겼어요: ' + (error?.message || '잠시 후 다시 시도해 주세요'))
        await load()
        return
      }
      if (data.ok === false && !data.status) {
        if (data.reason === 'not_in_fight' || data.reason === 'not_in_reward' || data.reason === 'bad_card') await load()
        else say(reasonText(data.reason))
        return
      }
      if (data.ok === false && data.reason) say(reasonText(data.reason))
      if (fn === 'site_dungeon_end_turn') {
        setBanner({ k: `e${Date.now()}`, title: '괴수의 차례', sub: '', enemy: true })
        triggerFx(fn, runRef.current, data)
        await sleep(650)
        setBanner(null)
      } else {
        triggerFx(fn, runRef.current, data)
      }
      const before = runRef.current
      const killed = fn === 'site_dungeon_play' && before?.enemy && before.enemy.hp > 0 && data.enemy && (data.phase === 'reward' || data.status === 'won')
      if (killed) {
        setRun({ ...data, status: 'active', phase: 'fight', hand: before.hand, enemy: { ...data.enemy, hp: 0 } })
        await sleep(430)
        setEnemyFx('dead'); sfx('kill')
        await sleep(1150)
        setEnemyFx('')
      }
      setRun(data)
      if (data.status === 'won' || data.status === 'dead') onChanged && onChanged()
    } finally {
      busyRef.current = false
      setBusy(false)
    }
  }

  const start = () => call('site_dungeon_start')
  const playCard = (i) => call('site_dungeon_play', { p_index: i })
  const endTurn = () => call('site_dungeon_end_turn')
  const pickReward = (i) => { if (i >= 0) sfx('heal'); call('site_dungeon_reward', { p_choice: i }) }
  const abandon = () => {
    if (!window.confirm('정말 동굴 밖으로 나갈까요? 지금까지 내려간 층까지만 기록돼요.')) return
    call('site_dungeon_abandon')
  }

  const shell = (children, dark = false) => (
    <section className="card" style={{
      background: dark ? '#262030' : '#F6F2FF',
      color: dark ? '#FFFDF7' : 'var(--ck-ink)',
    }}>
      <style>{DG_STYLES}</style>
      <div style={{ marginBottom: '10px', display: 'flex', justifyContent: 'space-between', alignItems: 'center', flexWrap: 'wrap', gap: '6px' }}>
        <div>
          <h2 className="ck-title" style={{ margin: '0 0 3px 0', fontSize: '19px', color: dark ? '#FFE79B' : 'var(--ck-ink)' }}>
            이상한 동굴 던전 (솔로)
          </h2>
          {!dark && (
            <p style={{ margin: 0, color: 'var(--ck-ink-soft)', fontSize: '12.5px', fontWeight: 700 }}>
              10층 아래 숨어 있는 잡초왕을 토벌하세요! 층을 깰 때마다 새 카드를 골라 덱을 꾸릴 수 있어요.
            </p>
          )}
        </div>
      </div>
      {children}
    </section>
  )

  if (!session) return shell(<div className="ck-subcard-white" style={{ padding: '20px', textAlign: 'center', fontSize: '13.5px', fontWeight: 800 }}>디스코드로 입장하면 동굴 탐험을 떠날 수 있어요!</div>)
  if (loading && !run) return shell(<div style={{ padding: '18px', textAlign: 'center', color: 'var(--ck-ink-soft)', fontSize: '13px', fontWeight: 700 }}>동굴 지도를 펼치는 중…</div>)
  if (problem) {
    return shell(
      <div className="ck-subcard" style={{ textAlign: 'center', background: '#FFE4E8', color: '#9E2A3B', fontSize: '13px', fontWeight: 800 }}>
        {problem === 'error' ? '동굴 입구를 찾지 못했어요.' : reasonText(problem)}{' '}
        <button type="button" onClick={load} style={{ border: 'none', background: 'none', color: '#9E2A3B', fontWeight: 900, cursor: 'pointer', textDecoration: 'underline' }}>다시 시도</button>
      </div>
    )
  }
  if (!run) return null

  if (run.status === 'none') {
    return shell(
      <div className="ck-subcard-white" style={{ textAlign: 'center', padding: '20px 14px' }}>
        <button type="button" onClick={start} disabled={busy} className="ck-btn" style={{ background: '#CEBFFF', padding: '11px 24px', fontSize: '15px' }}>
          횃불 들고 동굴 들어가기
        </button>
        {run.best?.score ? (
          <div style={{ marginTop: '11px' }}>
            <Chip bg="#FFE79B" color="#4A3525">내 최고 탐험 점수 {run.best.score}</Chip>
          </div>
        ) : null}
        <p style={{ margin: '12px 0 0', fontSize: '12.5px', color: 'var(--ck-ink-soft)', lineHeight: 1.6, fontWeight: 700 }}>
          매 차례 에너지 3개로 손패 5장 중 원하는 카드를 내요.<br />
          괴수 머리 위의 예고 말풍선을 보고 공격과 방어를 알맞게 섞어 보세요!
        </p>
      </div>
    )
  }

  if (run.status === 'won' || run.status === 'dead') {
    const res = run.result || {}
    return shell(
      <div className="ck-subcard-white" style={{ textAlign: 'center', padding: '18px 14px' }}>
        <div style={{ display: 'flex', justifyContent: 'center', alignItems: 'center', gap: '8px' }}>
          <Sprite sheet={heroSheetOf(teamId, res.victory ? 'idle' : 'dead')} size={96} loop={!!res.victory} fallback={res.victory ? '🏆' : '💫'} />
        </div>
        <h3 className="ck-title" style={{ margin: '6px 0', fontSize: '19px', color: res.victory ? '#2F6B25' : '#9E2A3B' }}>
          {res.victory ? '잡초왕 토벌 대성공!' : `지하 ${run.floor}층에서 기운이 다했어요…`}
        </h3>
        <div style={{ display: 'flex', justifyContent: 'center', gap: '8px', flexWrap: 'wrap', margin: '8px 0' }}>
          <Chip bg="#E2F6D5" color="#2F6B25">돌파 {res.cleared}층</Chip>
          <Chip bg="#FFE79B" color="#9A4A12">탐험 점수 {res.score}</Chip>
        </div>
        <div style={{ margin: '10px auto', maxWidth: '420px', textAlign: 'left', fontSize: '12px', color: 'var(--ck-ink)', background: '#FFFDF7', border: '1.5px solid var(--ck-line)', borderRadius: '12px', padding: '8px 11px', fontWeight: 700 }}>
          {(run.log || []).map((l, i) => <div key={i}>{l}</div>)}
        </div>
        <button type="button" onClick={start} disabled={busy} className="ck-btn" style={{ marginTop: '6px', background: '#CEBFFF', padding: '10px 22px', fontSize: '14px' }}>
          다시 탐험 떠나기
        </button>
      </div>
    )
  }

  const en = run.enemy
  const th = themeOf(run.floor)

  if (run.phase === 'reward') {
    return shell(
      <>
        <div style={{ textAlign: 'center', marginBottom: '14px' }}>
          <div className="ck-title" style={{ color: '#BEEB9F', fontSize: '18px' }}>지하 {run.floor}층 돌파!</div>
          <div style={{ fontSize: '13px', color: '#FFFDF7', marginTop: '3px', fontWeight: 700 }}>배낭(덱)에 챙겨 갈 카드를 한 장 골라 주세요</div>
          <div style={{ fontSize: '12px', color: '#D8CBB8', marginTop: '4px', fontWeight: 700 }}>체력 {run.hp} / {run.max_hp} · 현재 덱 {run.deck_count}장</div>
        </div>
        <div style={{ display: 'grid', gridTemplateColumns: 'repeat(3, 1fr)', gap: '10px', padding: '0 4px' }}>
          {(run.reward || []).map((c) => (
            <CardFace key={c.i} card={c} onClick={() => pickReward(c.i)} disabled={busy || !revealed} highlight revealed={revealed} delay={c.i * 180} />
          ))}
        </div>
        <div style={{ textAlign: 'center', marginTop: '14px' }}>
          <button type="button" onClick={() => pickReward(-1)} disabled={busy} className="ck-btn ck-btn-white" style={{ padding: '7px 16px', fontSize: '12.5px' }}>
            챙기지 않고 내려가기
          </button>
        </div>
      </>,
      true
    )
  }

  const iv = intentView(en.intent)
  const canPlay = (run.hand || []).some((c) => c.cost <= run.energy)
  const boss = run.floor === 5 || run.floor === 10
  const lastLog = (run.log || []).slice(-1)[0]
  const floatersOf = (side) => floaters.filter((f) => f.side === side)
  const floatColor = { dmg: '#FF9BB0', block: '#98D4FF', heal: '#A6E388', buff: '#FFE79B' }
  const renderFloaters = (side) => floatersOf(side).map((f) => (
    <span key={f.id} className="ck-title" style={{
      position: 'absolute', left: `${f.x}px`, top: 0, whiteSpace: 'nowrap', fontSize: f.kind === 'dmg' ? '26px' : '18px',
      color: floatColor[f.kind] || '#FFFDF7', textShadow: '0 2px 0 #4A3525, 0 0 6px #000', animation: 'dgFloat 1s ease-out forwards',
      transform: 'translateX(-50%)', pointerEvents: 'none', zIndex: 7,
    }}>{f.text}</span>
  ))

  return shell(
    <>
      <div style={{
        position: 'relative', height: '280px', borderRadius: '18px', overflow: 'hidden', background: th.bg, border: '2.5px solid #4A3525',
        animation: stageFx === 'hurt' ? 'dgShake 0.35s' : undefined,
      }}>
        <div style={{ position: 'absolute', left: '-34px', top: '-34px', width: '150px', height: '150px', borderRadius: '50%', background: `radial-gradient(${th.glow}, transparent 70%)`, animation: 'dgFlicker 2.6s infinite' }} />
        <div style={{ position: 'absolute', right: '-34px', top: '-34px', width: '150px', height: '150px', borderRadius: '50%', background: `radial-gradient(${th.glow}, transparent 70%)`, animation: 'dgFlicker 3.1s infinite' }} />
        <div style={{ position: 'absolute', left: 0, right: 0, bottom: 0, height: '60px', background: th.floor, borderTop: '2px solid rgba(255,253,247,0.16)' }} />

        <div style={{ position: 'absolute', top: '8px', left: '10px', right: '10px', display: 'flex', justifyContent: 'space-between', alignItems: 'center', zIndex: 5 }}>
          <div style={{ display: 'flex', alignItems: 'center', gap: '7px' }}>
            <span className="ck-title" style={{ fontSize: '13px', color: boss ? '#FFB3C3' : '#FFFDF7', textShadow: '0 1px 2px #000' }}>
              {run.floor} / {run.max_floor}층
            </span>
            <div style={{ display: 'flex', gap: '3px' }}>
              {Array.from({ length: run.max_floor }, (_, i) => i + 1).map((f) => (
                <span key={f} style={{
                  width: f === run.floor ? '10px' : '7px', height: f === run.floor ? '10px' : '7px', borderRadius: '50%',
                  background: f < run.floor ? '#8CD468' : f === run.floor ? '#FFE79B' : 'rgba(255,253,247,0.28)',
                  boxShadow: f === run.floor ? '0 0 8px #FFE79B' : 'none',
                  outline: (f === 5 || f === 10) && f > run.floor ? '1px solid #FFE79B' : 'none', alignSelf: 'center',
                }} />
              ))}
            </div>
          </div>
          <button type="button" onClick={toggleMute} aria-label={muted ? '소리 켜기' : '소리 끄기'} style={{ background: 'rgba(255,253,247,0.9)', border: '1.5px solid #4A3525', borderRadius: '999px', color: '#4A3525', fontSize: '13px', padding: '2px 9px', cursor: 'pointer', fontWeight: 800 }}>
            {muted ? '음소거' : '효과음'}
          </button>
        </div>

        <div style={{ position: 'absolute', right: '5%', top: '36px', width: '150px', textAlign: 'center', zIndex: 3 }}>
          <div style={{ display: 'inline-flex', opacity: enemyFx === 'dead' ? 0 : 1, transition: 'opacity 0.2s', alignItems: 'center', gap: '5px', background: iv.bg, border: `2px solid ${iv.bd}`, color: iv.fg, borderRadius: '999px', padding: '2px 10px', fontWeight: 900, fontSize: '15px', animation: 'dgBob 1.4s ease-in-out infinite', boxShadow: '0 2px 0 #4A3525' }}>
            <span style={{ fontFamily: EMOJI_FONT }}>{iv.icon}</span>
            <span>{iv.text}</span>
            <span style={{ fontSize: '10px', fontWeight: 800 }}>{iv.label}</span>
          </div>
          <div style={{ position: 'relative', margin: '2px auto 0', width: '112px' }}>
            <div style={{ position: 'absolute', left: '50%', bottom: '2px', width: '84px', height: '14px', marginLeft: '-42px', borderRadius: '50%', background: 'rgba(0,0,0,0.45)', filter: 'blur(2px)' }} />
            <div style={{
              position: 'relative',
              animation: enemyFx === 'hit' ? 'dgShake 0.35s' : enemyFx === 'dead' ? 'dgDie 1.1s ease-in forwards' : undefined,
              transform: enemyFx === 'lunge' ? 'translateX(-46px)' : 'none', transition: 'transform 0.12s',
              filter: enemyFx === 'hit' ? 'brightness(1.9) saturate(0.6)' : enemyFx === 'dead' ? undefined : 'drop-shadow(0 4px 4px rgba(0,0,0,0.5))',
            }}>
              <Sprite sheet={SPRITES[`enemy_${en.id}`]} size={boss ? 112 : 100} fallback={en.emoji} />
            </div>
            {enemyFx === 'dead' && <DeathBurst />}
            <div style={{ position: 'absolute', left: '50%', top: '30%' }}>{renderFloaters('enemy')}</div>
          </div>
          <div className="ck-title" style={{ fontSize: '13px', color: '#FFFDF7', textShadow: '0 1px 2px #000', margin: '2px 0 3px' }}>{en.name}</div>
          <Bar value={en.hp} max={en.max_hp} color="#FF8FA3" h={16} />
          <div style={{ display: 'flex', gap: '4px', marginTop: '4px', flexWrap: 'wrap', justifyContent: 'center', minHeight: '20px' }}>
            {en.block > 0 && <Chip bg="#DCF0FF" color="#1F5E8E">방어 {en.block}</Chip>}
            {en.vuln > 0 && <Chip bg="#FFE79B" color="#9A4A12">취약 {en.vuln}</Chip>}
            {en.str > 0 && <Chip bg="#FFD9E2" color="#9E2A3B">힘 {en.str}</Chip>}
          </div>
        </div>

        <div style={{ position: 'absolute', left: '5%', bottom: '14px', width: '142px', textAlign: 'center', zIndex: 3 }}>
          <div style={{ position: 'relative', margin: '0 auto', width: '84px' }}>
            <div style={{ position: 'absolute', left: '50%', bottom: '0', width: '66px', height: '12px', marginLeft: '-33px', borderRadius: '50%', background: 'rgba(0,0,0,0.45)', filter: 'blur(2px)' }} />
            <div style={{ position: 'relative', transform: heroAnim === 'attack' ? 'translateX(34px)' : 'none', transition: 'transform 0.14s', filter: 'drop-shadow(0 4px 4px rgba(0,0,0,0.5))' }}>
              <Sprite sheet={heroSheetOf(teamId, heroAnim)} size={80} loop={heroAnim === 'idle'} fallback="🌱" />
            </div>
            <div style={{ position: 'absolute', left: '50%', top: '20%' }}>{renderFloaters('hero')}</div>
          </div>
          <div style={{ position: 'relative' }}>
            <Bar value={run.hp} max={run.max_hp} color="#7CCF5B" label={`체력 ${run.hp} / ${run.max_hp}`} h={16} />
            {run.block > 0 && (
              <span style={{ position: 'absolute', left: '-10px', top: '-6px', background: '#DCF0FF', color: '#1F5E8E', border: '2px solid #4A3525', borderRadius: '999px', fontSize: '11px', fontWeight: 900, padding: '0 7px' }}>
                방어 {run.block}
              </span>
            )}
          </div>
          <div style={{ display: 'flex', gap: '5px', marginTop: '6px', justifyContent: 'center', alignItems: 'center' }}>
            {Array.from({ length: run.max_energy }, (_, i) => (
              <span key={i} style={{
                width: '17px', height: '17px', borderRadius: '50%', border: '1.5px solid #FFFDF7',
                background: i < run.energy ? '#FFE79B' : 'rgba(255,253,247,0.2)',
                boxShadow: i < run.energy ? '0 0 8px #FFE79B' : 'none',
              }} />
            ))}
            {run.str > 0 && <Chip bg="#FFD9E2" color="#9E2A3B">힘 {run.str}</Chip>}
          </div>
        </div>

        {stageFx === 'hurt' && (
          <div style={{ position: 'absolute', inset: 0, background: 'radial-gradient(transparent 45%, rgba(255,143,163,0.55))', animation: 'dgFade 0.45s forwards', pointerEvents: 'none', zIndex: 8 }} />
        )}

        {banner && (
          <div key={banner.k} style={{ position: 'absolute', inset: 0, display: 'flex', alignItems: 'center', justifyContent: 'center', zIndex: 9, pointerEvents: 'none' }}>
            <div style={{
              textAlign: 'center', padding: '10px 26px', borderRadius: '18px', animation: `dgBanner ${banner.enemy ? 0.65 : 1.5}s ease-out forwards`,
              background: banner.enemy || banner.boss ? '#FFD9E2' : '#FFF9E2',
              border: '2.5px solid #4A3525', boxShadow: '0 4px 0 #4A3525',
            }}>
              <div className="ck-title" style={{ fontSize: '21px', color: '#4A3525' }}>{banner.title}</div>
              {banner.sub ? <div style={{ fontSize: '12.5px', color: '#7D6450', fontWeight: 800, marginTop: '2px' }}>{banner.sub}</div> : null}
            </div>
          </div>
        )}
      </div>

      <button type="button" onClick={() => setShowLog((v) => !v)} style={{
        width: '100%', textAlign: 'left', marginTop: '9px', background: 'rgba(255,253,247,0.12)', border: '1.5px solid rgba(255,253,247,0.28)', borderRadius: '12px',
        color: '#FFFDF7', fontSize: '12px', fontWeight: 700, padding: '7px 11px', cursor: 'pointer', display: 'flex', justifyContent: 'space-between', gap: '8px',
      }}>
        <span style={{ overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>{lastLog || '동굴 전투 시작!'}</span>
        <span style={{ color: '#FFE79B', flexShrink: 0 }}>{showLog ? '접기 ▲' : '기록 ▼'}</span>
      </button>
      {showLog && (
        <div style={{ marginTop: '5px', background: 'rgba(20,16,26,0.85)', border: '1.5px solid rgba(255,253,247,0.2)', borderRadius: '12px', padding: '7px 11px', fontSize: '12px', color: '#E8DEC8', maxHeight: '120px', overflowY: 'auto' }}>
          {(run.log || []).slice(-10).map((l, i) => <div key={i}>{l}</div>)}
        </div>
      )}

      <div style={{ display: 'flex', justifyContent: 'space-between', margin: '10px 4px 0', fontSize: '11.5px', color: '#E8DEC8', fontWeight: 700 }}>
        <span>뽑을 카드 {run.draw_count} · 버린 카드 {run.discard_count}</span>
        <span className="ck-title" style={{ color: '#FFE79B', fontSize: '13px' }}>남은 에너지 {run.energy} / {run.max_energy}</span>
        <span>{run.turn}번째 차례</span>
      </div>

      <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(96px, 1fr))', gap: '12px 10px', margin: '12px 4px 14px' }}>
        {(run.hand || []).map((c) => (
          <CardFace
            key={`${c.i}-${c.id}`} card={c} onClick={() => playCard(c.i)}
            disabled={busy || !revealed || c.cost > run.energy} afford={c.cost <= run.energy}
            revealed={revealed} delay={c.i * 110}
          />
        ))}
        {(run.hand || []).length === 0 && <div style={{ color: '#E8DEC8', fontSize: '13px', textAlign: 'center', gridColumn: '1 / -1', fontWeight: 700 }}>손패를 모두 냈어요. 차례를 마쳐 주세요!</div>}
      </div>

      <div style={{ display: 'flex', gap: '8px' }}>
        <button type="button" onClick={endTurn} disabled={busy} className="ck-btn" style={{
          flex: 1, padding: '12px', fontSize: '14.5px',
          background: canPlay ? '#FFFDF7' : '#FFE79B',
          animation: canPlay || busy ? undefined : 'dgPulse 1.2s infinite',
        }}>
          {canPlay ? '차례 마치기' : '낼 수 있는 카드 끝 · 차례 마치기 ▶'}
        </button>
        <button type="button" onClick={abandon} disabled={busy} className="ck-btn" style={{ background: '#FFD9E2', padding: '12px 16px', fontSize: '13px' }}>
          밖으로 나가기
        </button>
      </div>
    </>,
    true
  )
}
