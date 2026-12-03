import React, { useCallback, useEffect, useRef, useState } from 'react'
import Sprite from './Sprite'
import { SPRITES } from './spriteData'

// 🏰 솔로 던전 (덱빌딩 로그라이크)
// - 전투 계산, 카드 뽑기, 보상, 점수는 전부 서버(site_dungeon_* 함수)가 합니다.
// - 화면은 서버가 준 상태를 그리고, "어떤 카드를 낼지 / 턴 종료 / 보상 선택"만 서버에 보냅니다.
// - 이 파일의 연출(흔들림, 데미지 숫자, 효과음)은 전부 "이미 서버가 정한 결과"를 보여주기만 합니다.

export const EMOJI_FONT = '"Apple Color Emoji","Segoe UI Emoji","Noto Color Emoji",sans-serif'

// ───────── 효과음 (파일 없이 브라우저가 직접 만드는 짧은 소리) ─────────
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
  } catch (e) { /* 소리가 안 나도 게임은 계속 */ }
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

// ───────── 층별 분위기 ─────────
const THEMES = {
  upper: { bg: 'linear-gradient(#1d2f23, #0e1a13)', floor: 'linear-gradient(#15251b, #0a120d)', edge: '#2f5a3f', glow: 'rgba(255,190,90,0.35)' },
  mid:   { bg: 'linear-gradient(#34241a, #170f09)', floor: 'linear-gradient(#2a1b12, #120a06)', edge: '#7a4a28', glow: 'rgba(255,150,60,0.45)' },
  deep:  { bg: 'linear-gradient(#1e2236, #0d101c)', floor: 'linear-gradient(#171a2b, #090b14)', edge: '#3b4a82', glow: 'rgba(120,160,255,0.35)' },
  boss:  { bg: 'linear-gradient(#3a1520, #14070b)', floor: 'linear-gradient(#2c0f18, #0f0508)', edge: '#a3324a', glow: 'rgba(255,70,90,0.5)' },
}
export const themeOf = (floor) => (floor >= 10 ? THEMES.boss : floor === 5 ? THEMES.mid : floor >= 6 ? THEMES.deep : THEMES.upper)

export const intentView = (it) => {
  if (!it) return { icon: '…', text: '', bg: '#f1f5f9', bd: '#cbd5e1', fg: '#334155', label: '' }
  if (it.t === 'atk') return { icon: '⚔️', text: `${it.v}${it.h > 1 ? `×${it.h}` : ''}`, bg: '#fee2e2', bd: '#ef4444', fg: '#991b1b', label: '공격' }
  if (it.t === 'def') return { icon: '🛡️', text: `${it.v}`, bg: '#dbeafe', bd: '#3b82f6', fg: '#1d4ed8', label: '방어' }
  if (it.t === 'buff') return { icon: '🔥', text: `+${it.v}`, bg: '#ffedd5', bd: '#f97316', fg: '#c2410c', label: '강화' }
  return { icon: '…', text: '', bg: '#f1f5f9', bd: '#cbd5e1', fg: '#334155', label: '' }
}

export const reasonText = (r) => {
  switch (r) {
    case 'not_logged_in': return '로그인이 필요해요.'
    case 'no_profile': return '프로필을 찾을 수 없어요. 디스코드로 로그인한 뒤 채팅을 한 번 남겨주세요.'
    case 'no_energy': return '에너지가 부족해요.'
    case 'not_in_fight': return '지금은 전투 중이 아니에요.'
    case 'not_in_reward': return '지금은 보상을 고를 때가 아니에요.'
    default: return '처리하지 못했어요. 잠시 후 다시 시도해 주세요.'
  }
}

// 체력 막대: 줄어들 때 흰 잔상이 천천히 따라와서 "얼마나 깎였는지" 한눈에 보여요
export function Bar({ value, max, color, label, h = 16 }) {
  const pct = max > 0 ? Math.max(0, Math.min(100, (value / max) * 100)) : 0
  return (
    <div style={{ position: 'relative', height: `${h}px`, background: 'rgba(2,6,23,0.75)', border: '1px solid rgba(255,255,255,0.28)', borderRadius: `${h / 2}px`, overflow: 'hidden' }}>
      <div style={{ position: 'absolute', left: 0, top: 0, bottom: 0, width: `${pct}%`, background: '#fff', opacity: 0.85, transition: 'width 0.9s ease 0.3s' }} />
      <div style={{ position: 'absolute', left: 0, top: 0, bottom: 0, width: `${pct}%`, background: color, transition: 'width 0.2s' }} />
      <span style={{ position: 'absolute', inset: 0, display: 'flex', alignItems: 'center', justifyContent: 'center', fontSize: `${Math.max(10, h - 5)}px`, fontWeight: 900, color: '#fff', textShadow: '0 1px 2px #000, 0 0 3px #000' }}>
        {label ?? `${value} / ${max}`}
      </span>
    </div>
  )
}

export function Chip({ children, bg = '#f1f5f9', color = '#334155' }) {
  return (
    <span style={{ fontSize: '11px', fontWeight: 800, padding: '2px 8px', borderRadius: '10px', background: bg, color, whiteSpace: 'nowrap' }}>
      {children}
    </span>
  )
}

// 🃏 카드: 뒷면(문양)에서 시작해 뒤집히며 앞면(그림 + 이름 + 효과)이 드러나요
export function CardFace({ card, onClick, disabled, highlight, revealed = true, delay = 0, afford = true }) {
  const attack = card.type === 'attack'
  const art = SPRITES[`card_${card.id}`]
  const face = { position: 'absolute', inset: 0, backfaceVisibility: 'hidden', WebkitBackfaceVisibility: 'hidden', borderRadius: '12px' }
  const dim = disabled && revealed
  return (
    <div style={{ perspective: '700px', height: '164px' }}>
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
            ...face, textAlign: 'center', padding: '36px 5px 8px', cursor: disabled ? 'default' : 'pointer',
            border: highlight ? '2px solid #f59e0b' : attack ? '2px solid #f87171' : '2px solid #60a5fa',
            background: attack ? 'linear-gradient(#fff5f5, #fecaca)' : 'linear-gradient(#f3f8ff, #bfdbfe)',
            opacity: dim ? 0.55 : 1, filter: dim ? 'grayscale(0.65)' : 'none',
            boxShadow: dim ? 'none' : highlight ? '0 0 14px rgba(245,158,11,0.6)' : '0 3px 8px rgba(0,0,0,0.35)',
            fontFamily: EMOJI_FONT, display: 'flex', flexDirection: 'column', alignItems: 'center', gap: '3px',
          }}
        >
          <span title="필요한 에너지" style={{
            position: 'absolute', top: '5px', left: '5px', width: '34px', height: '34px', borderRadius: '50%',
            background: afford ? 'radial-gradient(circle at 35% 28%, #fef3c7, #f59e0b 60%, #b45309)' : 'radial-gradient(circle at 35% 28%, #fecaca, #ef4444 60%, #991b1b)',
            color: afford ? '#1c1917' : '#fff', fontSize: '22px', fontWeight: 900, lineHeight: 1, fontFamily: 'inherit',
            display: 'flex', alignItems: 'center', justifyContent: 'center',
            border: '3px solid #fff', boxShadow: '0 0 0 2px #1e293b, 0 3px 6px rgba(0,0,0,0.5)',
            textShadow: afford ? '0 1px 0 rgba(255,255,255,0.6)' : '0 1px 2px #000',
          }}>{card.cost}</span>
          <span style={{
            position: 'absolute', top: '4px', right: '5px', fontSize: '9px', fontWeight: 900, letterSpacing: '0.5px',
            color: attack ? '#b91c1c' : '#1d4ed8', fontFamily: 'inherit',
          }}>{attack ? '공격' : '스킬'}</span>
          <Sprite sheet={art} size={56} fallback={card.emoji} />
          <span style={{ fontSize: '13px', fontWeight: 900, color: '#0f172a', fontFamily: 'inherit' }}>{card.name}</span>
          <span style={{ fontSize: '11px', color: '#334155', lineHeight: 1.3, fontFamily: 'inherit', fontWeight: 600 }}>{card.desc}</span>
        </button>
        <div style={{
          ...face, transform: 'rotateY(180deg)', border: '2px solid #86c98b',
          background: 'repeating-linear-gradient(45deg, #1f3a2a 0 7px, #26503a 7px 14px)',
          display: 'flex', alignItems: 'center', justifyContent: 'center',
        }}>
          <Sprite sheet={SPRITES.card_back} size={64} fallback="🌱" />
        </div>
      </div>
    </div>
  )
}

// 몬스터가 쓰러질 때 터지는 반짝임 + "처치!" 글자
export function DeathBurst() {
  const bits = [['✨', -46, -40], ['💥', 44, -34], ['⭐', -52, 6], ['✨', 50, 12], ['💫', -20, -58], ['⭐', 24, -56]]
  return (
    <div style={{ position: 'absolute', left: '50%', top: '45%', width: 0, height: 0, pointerEvents: 'none', zIndex: 8 }}>
      {bits.map(([e, dx, dy], i) => (
        <span key={i} style={{ position: 'absolute', left: '-9px', top: '-9px', fontSize: '18px', opacity: 0, fontFamily: EMOJI_FONT, '--dx': `${dx}px`, '--dy': `${dy}px`, animation: `dgBurst 0.9s ease-out ${i * 0.04}s forwards` }}>{e}</span>
      ))}
      <span style={{ position: 'absolute', left: 0, top: '-34px', whiteSpace: 'nowrap', fontSize: '20px', fontWeight: 900, color: '#fde68a', textShadow: '0 2px 0 #000, 0 0 8px #000', opacity: 0, animation: 'dgDefeatText 1.1s ease-out 0.1s forwards' }}>처치!</span>
    </div>
  )
}

// 내 종족 전용 주인공 도트가 있으면 그걸, 없으면 기본 풀싹이를 씁니다
export const heroSheetOf = (teamId, state) => SPRITES[`hero_${teamId}_${state}`] || SPRITES[`hero_${state}`]

export const DG_STYLES = `
    @keyframes dgShake { 0%,100% { transform: translateX(0) } 20% { transform: translateX(6px) } 40% { transform: translateX(-6px) } 60% { transform: translateX(4px) } 80% { transform: translateX(-3px) } }
    @keyframes dgFloat { 0% { opacity: 0; transform: translateY(6px) scale(0.6) } 15% { opacity: 1; transform: translateY(-4px) scale(1.25) } 100% { opacity: 0; transform: translateY(-50px) scale(1) } }
    @keyframes dgFade { 0% { opacity: 1 } 100% { opacity: 0 } }
    @keyframes dgBanner { 0% { opacity: 0; transform: translateY(12px) scale(0.92) } 15% { opacity: 1; transform: translateY(0) scale(1) } 80% { opacity: 1 } 100% { opacity: 0; transform: translateY(-6px) } }
    @keyframes dgBob { 0%,100% { transform: translateY(0) } 50% { transform: translateY(-3px) } }
    @keyframes dgPulse { 0%,100% { box-shadow: 0 0 0 0 rgba(251,191,36,0.7) } 50% { box-shadow: 0 0 0 8px rgba(251,191,36,0) } }
    @keyframes dgFlicker { 0%,100% { opacity: 0.55 } 35% { opacity: 0.9 } 60% { opacity: 0.65 } 80% { opacity: 0.85 } }
    @keyframes dgDie { 0% { filter: brightness(2.4) saturate(0); transform: translateX(0) } 14% { transform: translateX(9px) } 28% { transform: translateX(-9px); filter: brightness(2) saturate(0.2) } 42% { transform: translateX(5px) scale(1.06) } 100% { transform: translateY(36px) scale(0.12) rotate(18deg); opacity: 0; filter: brightness(2.8) saturate(0) } }
    @keyframes dgBurst { 0% { opacity: 0; transform: translate(0, 0) scale(0.4) } 20% { opacity: 1 } 100% { opacity: 0; transform: translate(var(--dx), var(--dy)) scale(1.3) rotate(120deg) } }
    @keyframes dgDefeatText { 0% { opacity: 0; transform: translate(-50%, 8px) scale(0.6) } 25% { opacity: 1; transform: translate(-50%, -6px) scale(1.2) } 100% { opacity: 0; transform: translate(-50%, -34px) scale(1) } }
    .dg-card { transition: transform 0.12s; }
    .dg-card:not(:disabled):hover { transform: translateY(-5px); }
    .dg-card:not(:disabled):active { transform: translateY(-8px) scale(1.04); }
  `

const sleep = (ms) => new Promise((r) => setTimeout(r, ms))

export default function DungeonRun({ supabase, session, teamId, onChanged }) {
  const [run, setRun] = useState(null)       // 서버가 준 상태
  const [loading, setLoading] = useState(true)
  const [busy, setBusy] = useState(false)
  const [problem, setProblem] = useState('')
  const busyRef = useRef(false)
  const [heroAnim, setHeroAnim] = useState('idle')   // idle | attack | hurt
  const [enemyFx, setEnemyFx] = useState('')         // '' | hit | lunge
  const [stageFx, setStageFx] = useState('')         // '' | hurt
  const [floaters, setFloaters] = useState([])       // 떠오르는 숫자
  const [banner, setBanner] = useState(null)         // 층 시작 / 적의 턴 알림
  const [showLog, setShowLog] = useState(false)
  const [muted, setMuted] = useState(() => { try { return localStorage.getItem('dg_mute') === '1' } catch (e) { return false } })
  const mutedRef = useRef(muted)
  const floaterId = useRef(0)
  const runRef = useRef(null)
  const fxTimers = useRef([])
  const [revealedKey, setRevealedKey] = useState('')   // 앞면이 공개된 턴의 식별자
  useEffect(() => { runRef.current = run }, [run])
  useEffect(() => { mutedRef.current = muted }, [muted])
  const sfx = (name) => { if (!mutedRef.current && SFX[name]) SFX[name]() }
  const toggleMute = () => {
    const next = !mutedRef.current
    setMuted(next)
    try { localStorage.setItem('dg_mute', next ? '1' : '0') } catch (e) { /* 저장 못 해도 괜찮아요 */ }
  }

  const revealKey = run ? `${run.status}-${run.phase}-${run.floor}-${run.turn}` : ''
  const revealed = revealKey !== '' && revealedKey === revealKey
  useEffect(() => {
    if (!revealKey) return undefined
    const id = setTimeout(() => { setRevealedKey(revealKey); sfx('flip') }, 250)   // 뒷면을 잠깐 보여준 뒤 뒤집기 시작
    return () => clearTimeout(id)
  }, [revealKey])
  useEffect(() => () => { fxTimers.current.forEach(clearTimeout) }, [])

  // 새 층에 들어서면 층 이름을 크게 잠깐 보여줍니다
  useEffect(() => {
    if (!run || run.status !== 'active' || run.phase !== 'fight' || !run.enemy || run.turn > 1) return undefined
    const boss = run.floor === 5 || run.floor === 10
    setBanner({ k: `f${run.floor}-${Date.now()}`, title: boss ? `BOSS · ${run.enemy.name}` : `${run.floor}층`, sub: boss ? `${run.floor}층` : run.enemy.name, boss })
    const id = setTimeout(() => setBanner(null), 1500)
    return () => clearTimeout(id)
  }, [run?.floor, run?.phase, run?.status])

  const later = (ms, f) => { fxTimers.current.push(setTimeout(f, ms)) }
  const spawn = (side, text, kind) => {
    const id = ++floaterId.current
    setFloaters((l) => [...l, { id, side, text, kind, x: Math.round(Math.random() * 36 - 18) }])
    later(1000, () => setFloaters((l) => l.filter((f) => f.id !== id)))
  }

  // 카드를 냈을 때 / 적이 행동했을 때 보여줄 연출 (결과는 이미 서버가 정한 값)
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
      if (gainBlock > 0) { spawn('hero', `+${gainBlock} 🛡️`, 'block'); if (dmg <= 0) sfx('block') }
      if (heal > 0) { spawn('hero', `+${heal}`, 'heal'); sfx('heal') }
      if (vuln > 0) spawn('enemy', '💢 취약', 'buff')
      if (str > 0) spawn('hero', `💪 +${str}`, 'buff')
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
        spawn('hero', '막았다!', 'block'); sfx('block')
      }
      if (it?.t === 'def' && ne) { const g = (ne.block || 0) - (pe.block || 0); if (g > 0) spawn('enemy', `+${g} 🛡️`, 'block') }
      if (it?.t === 'buff' && ne) { const g = (ne.str || 0) - (pe.str || 0); if (g > 0) spawn('enemy', `💪 +${g}`, 'buff') }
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
        alert('던전 처리 중 오류가 발생했어요: ' + (error?.message || '알 수 없는 오류'))
        await load()
        return
      }
      if (data.ok === false && !data.status) {
        if (data.reason === 'not_in_fight' || data.reason === 'not_in_reward' || data.reason === 'bad_card') await load()
        else alert(reasonText(data.reason))
        return
      }
      if (data.ok === false && data.reason) alert(reasonText(data.reason))
      if (fn === 'site_dungeon_end_turn') {
        // 적의 행동이 보이도록 잠깐 기다린 뒤 새 손패를 보여줘요
        setBanner({ k: `e${Date.now()}`, title: '적의 턴', sub: '', enemy: true })
        triggerFx(fn, runRef.current, data)
        await sleep(650)
        setBanner(null)
      } else {
        triggerFx(fn, runRef.current, data)
      }
      const before = runRef.current
      const killed = fn === 'site_dungeon_play' && before?.enemy && before.enemy.hp > 0 && data.enemy && (data.phase === 'reward' || data.status === 'won')
      if (killed) {
        // 보상 화면으로 넘어가기 전에, 적이 쓰러지는 모습을 잠깐 보여줘요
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
    if (!window.confirm('정말 던전을 떠날까요? 지금까지 깬 층까지만 인정돼요.')) return
    call('site_dungeon_abandon')
  }


  const shell = (children, dark = false) => (
    <section className="card" style={{
      background: dark ? 'linear-gradient(#0f172a, #111827)' : '#f8fafc',
      borderColor: dark ? '#1e293b' : '#cbd5e1', marginBottom: '16px',
    }}>
      <style>{DG_STYLES}</style>
      <div style={{ marginBottom: '10px' }}>
        <h2 style={{ margin: '0 0 4px 0', fontSize: '16px', color: dark ? '#f1f5f9' : '#1e293b' }}>🏰 던전 (솔로)</h2>
        {!dark && (
          <p style={{ margin: 0, color: '#64748b', fontSize: '13px' }}>
            10층을 올라 잡초의 왕을 쓰러뜨리세요. 이긴 뒤엔 카드를 한 장 골라 덱을 키워요. (베타 · 아직 포인트는 주지 않아요)
          </p>
        )}
      </div>
      {children}
    </section>
  )

  if (!session) return shell(<div style={{ padding: '16px', textAlign: 'center', color: '#64748b', fontSize: '13px' }}>로그인하면 던전에 도전할 수 있어요.</div>)
  if (loading && !run) return shell(<div style={{ padding: '16px', textAlign: 'center', color: '#64748b', fontSize: '13px' }}>불러오는 중…</div>)
  if (problem) {
    return shell(
      <div style={{ padding: '14px', textAlign: 'center', color: '#991b1b', fontSize: '13px', background: '#fee2e2', borderRadius: '10px' }}>
        {problem === 'error' ? '던전을 불러오지 못했어요.' : reasonText(problem)}{' '}
        <button type="button" onClick={load} style={{ border: 'none', background: 'none', color: '#991b1b', fontWeight: 800, cursor: 'pointer', textDecoration: 'underline' }}>다시 시도</button>
      </div>
    )
  }
  if (!run) return null


  // ── 런 없음 ──
  if (run.status === 'none') {
    return shell(
      <div style={{ textAlign: 'center', padding: '8px 0' }}>
        <button type="button" onClick={start} disabled={busy} style={{ background: '#1e293b', color: '#fff', border: 'none', padding: '12px 22px', borderRadius: '12px', fontWeight: 800, fontSize: '15px', cursor: 'pointer' }}>
          ⚔️ 던전 입장
        </button>
        <div style={{ marginTop: '10px', display: 'flex', justifyContent: 'center', gap: '8px', flexWrap: 'wrap', alignItems: 'center' }}>
          {run.best?.score ? <Chip bg="#fef3c7" color="#b45309">최고 점수 {run.best.score}</Chip> : null}
        </div>
        <p style={{ margin: '12px 0 0', fontSize: '12px', color: '#64748b', lineHeight: 1.6 }}>
          매 턴 에너지 3으로 손패 5장 중에서 카드를 내요. 적 머리 위에 다음 행동이 보여요.<br />
          공격만 하면 맞고, 방어만 하면 못 이겨요. 상황에 맞게 섞어 보세요!
        </p>
      </div>
    )
  }

  // ── 끝난 런 ──
  if (run.status === 'won' || run.status === 'dead') {
    const res = run.result || {}
    return shell(
      <div style={{ textAlign: 'center', padding: '8px 0' }}>
        <div style={{ display: 'flex', justifyContent: 'center', alignItems: 'center', gap: '8px' }}>
          {res.victory && <span style={{ fontSize: '32px' }}>🏆</span>}
          <Sprite sheet={heroSheetOf(teamId, res.victory ? 'idle' : 'dead')} size={96} loop={!!res.victory} fallback={res.victory ? '🏆' : '💀'} />
        </div>
        <h3 style={{ margin: '6px 0', color: res.victory ? '#b45309' : '#991b1b' }}>
          {res.victory ? '잡초의 왕을 쓰러뜨렸어요!' : `${run.floor}층에서 쓰러졌어요`}
        </h3>
        <div style={{ display: 'flex', justifyContent: 'center', gap: '8px', flexWrap: 'wrap', margin: '8px 0' }}>
          <Chip bg="#dcfce7" color="#166534">클리어 {res.cleared}층</Chip>
          <Chip bg="#fef3c7" color="#b45309">점수 {res.score}</Chip>
        </div>
        <div style={{ margin: '8px auto', maxWidth: '420px', textAlign: 'left', fontSize: '12px', color: '#475569', background: '#fff', border: '1px solid #e2e8f0', borderRadius: '10px', padding: '8px 10px' }}>
          {(run.log || []).map((l, i) => <div key={i}>{l}</div>)}
        </div>
        <button type="button" onClick={start} disabled={busy} style={{ marginTop: '6px', background: '#1e293b', color: '#fff', border: 'none', padding: '10px 20px', borderRadius: '12px', fontWeight: 800, cursor: 'pointer' }}>
          다시 도전
        </button>
      </div>
    )
  }

  const en = run.enemy
  const th = themeOf(run.floor)

  // ── 보상 선택 ──
  if (run.phase === 'reward') {
    return shell(
      <>
        <div style={{ textAlign: 'center', marginBottom: '12px' }}>
          <div style={{ fontSize: '34px' }}>🎉</div>
          <div style={{ fontWeight: 900, color: '#bbf7d0', fontSize: '15px' }}>{run.floor}층 클리어!</div>
          <div style={{ fontSize: '13px', color: '#e2e8f0', marginTop: '2px' }}>덱에 넣을 카드를 한 장 고르세요</div>
          <div style={{ fontSize: '12px', color: '#94a3b8', marginTop: '4px' }}>체력 {run.hp} / {run.max_hp} · 덱 {run.deck_count}장</div>
        </div>
        <div style={{ display: 'grid', gridTemplateColumns: 'repeat(3, 1fr)', gap: '10px', padding: '0 4px' }}>
          {(run.reward || []).map((c) => (
            <CardFace key={c.i} card={c} onClick={() => pickReward(c.i)} disabled={busy || !revealed} highlight revealed={revealed} delay={c.i * 180} />
          ))}
        </div>
        <div style={{ textAlign: 'center', marginTop: '14px' }}>
          <button type="button" onClick={() => pickReward(-1)} disabled={busy} style={{ background: 'transparent', border: '1px solid #475569', color: '#cbd5e1', padding: '8px 16px', borderRadius: '10px', fontWeight: 700, cursor: 'pointer' }}>
            건너뛰기 (덱 유지)
          </button>
        </div>
      </>,
      true
    )
  }

  // ── 전투 ──
  const iv = intentView(en.intent)
  const canPlay = (run.hand || []).some((c) => c.cost <= run.energy)
  const boss = run.floor === 5 || run.floor === 10
  const lastLog = (run.log || []).slice(-1)[0]
  const floatersOf = (side) => floaters.filter((f) => f.side === side)
  const floatColor = { dmg: '#ff6b6b', block: '#7dd3fc', heal: '#86efac', buff: '#fcd34d' }
  const renderFloaters = (side) => floatersOf(side).map((f) => (
    <span key={f.id} style={{
      position: 'absolute', left: `${f.x}px`, top: 0, whiteSpace: 'nowrap', fontSize: f.kind === 'dmg' ? '26px' : '18px', fontWeight: 900,
      color: floatColor[f.kind] || '#fff', textShadow: '0 2px 0 #000, 0 0 6px #000, 2px 0 0 #000, -2px 0 0 #000', animation: 'dgFloat 1s ease-out forwards',
      transform: 'translateX(-50%)', pointerEvents: 'none', zIndex: 7,
    }}>{f.text}</span>
  ))

  return shell(
    <>
      {/* ───── 무대 ───── */}
      <div style={{
        position: 'relative', height: '280px', borderRadius: '16px', overflow: 'hidden', background: th.bg, border: `1px solid ${th.edge}`,
        animation: stageFx === 'hurt' ? 'dgShake 0.35s' : undefined,
      }}>
        {/* 횃불 느낌의 빛 */}
        <div style={{ position: 'absolute', left: '-34px', top: '-34px', width: '150px', height: '150px', borderRadius: '50%', background: `radial-gradient(${th.glow}, transparent 70%)`, animation: 'dgFlicker 2.6s infinite' }} />
        <div style={{ position: 'absolute', right: '-34px', top: '-34px', width: '150px', height: '150px', borderRadius: '50%', background: `radial-gradient(${th.glow}, transparent 70%)`, animation: 'dgFlicker 3.1s infinite' }} />
        {/* 바닥 */}
        <div style={{ position: 'absolute', left: 0, right: 0, bottom: 0, height: '60px', background: th.floor, borderTop: `1px solid ${th.edge}` }} />

        {/* 상단: 층 진행 + 소리 */}
        <div style={{ position: 'absolute', top: '8px', left: '10px', right: '10px', display: 'flex', justifyContent: 'space-between', alignItems: 'center', zIndex: 5 }}>
          <div style={{ display: 'flex', alignItems: 'center', gap: '6px' }}>
            <span style={{ fontSize: '12px', fontWeight: 900, color: boss ? '#fca5a5' : '#e2e8f0', textShadow: '0 1px 2px #000' }}>
              {boss ? '👑' : '🏰'} {run.floor} / {run.max_floor}층
            </span>
            <div style={{ display: 'flex', gap: '3px' }}>
              {Array.from({ length: run.max_floor }, (_, i) => i + 1).map((f) => (
                <span key={f} style={{
                  width: f === run.floor ? '10px' : '7px', height: f === run.floor ? '10px' : '7px', borderRadius: '50%',
                  background: f < run.floor ? '#4ade80' : f === run.floor ? '#fbbf24' : 'rgba(255,255,255,0.25)',
                  boxShadow: f === run.floor ? '0 0 8px #fbbf24' : 'none',
                  outline: (f === 5 || f === 10) && f > run.floor ? '1px solid #f59e0b' : 'none', alignSelf: 'center',
                }} />
              ))}
            </div>
          </div>
          <button type="button" onClick={toggleMute} aria-label={muted ? '소리 켜기' : '소리 끄기'} style={{ background: 'rgba(2,6,23,0.55)', border: '1px solid rgba(255,255,255,0.25)', borderRadius: '10px', color: '#fff', fontSize: '14px', padding: '2px 8px', cursor: 'pointer' }}>
            {muted ? '🔇' : '🔊'}
          </button>
        </div>

        {/* 적 */}
        <div style={{ position: 'absolute', right: '5%', top: '36px', width: '150px', textAlign: 'center', zIndex: 3 }}>
          <div className="dg-bob" style={{ display: 'inline-flex', opacity: enemyFx === 'dead' ? 0 : 1, transition: 'opacity 0.2s', alignItems: 'center', gap: '5px', background: iv.bg, border: `2px solid ${iv.bd}`, color: iv.fg, borderRadius: '12px', padding: '2px 10px', fontWeight: 900, fontSize: '16px', animation: 'dgBob 1.4s ease-in-out infinite', boxShadow: '0 2px 6px rgba(0,0,0,0.5)' }}>
            <span style={{ fontFamily: EMOJI_FONT }}>{iv.icon}</span>
            <span>{iv.text}</span>
            <span style={{ fontSize: '10px', fontWeight: 800, opacity: 0.8 }}>{iv.label}</span>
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
          <div style={{ fontSize: '12px', fontWeight: 900, color: '#f8fafc', textShadow: '0 1px 2px #000', margin: '2px 0 3px' }}>{en.name}</div>
          <Bar value={en.hp} max={en.max_hp} color="#ef4444" h={16} />
          <div style={{ display: 'flex', gap: '4px', marginTop: '4px', flexWrap: 'wrap', justifyContent: 'center', minHeight: '20px' }}>
            {en.block > 0 && <Chip bg="#dbeafe" color="#1d4ed8">🛡️ {en.block}</Chip>}
            {en.vuln > 0 && <Chip bg="#fef3c7" color="#b45309">💢 취약 {en.vuln}</Chip>}
            {en.str > 0 && <Chip bg="#fee2e2" color="#991b1b">💪 {en.str}</Chip>}
          </div>
        </div>

        {/* 나 */}
        <div style={{ position: 'absolute', left: '5%', bottom: '14px', width: '142px', textAlign: 'center', zIndex: 3 }}>
          <div style={{ position: 'relative', margin: '0 auto', width: '84px' }}>
            <div style={{ position: 'absolute', left: '50%', bottom: '0', width: '66px', height: '12px', marginLeft: '-33px', borderRadius: '50%', background: 'rgba(0,0,0,0.45)', filter: 'blur(2px)' }} />
            <div style={{ position: 'relative', transform: heroAnim === 'attack' ? 'translateX(34px)' : 'none', transition: 'transform 0.14s', filter: 'drop-shadow(0 4px 4px rgba(0,0,0,0.5))' }}>
              <Sprite sheet={heroSheetOf(teamId, heroAnim)} size={80} loop={heroAnim === 'idle'} fallback="🌱" />
            </div>
            <div style={{ position: 'absolute', left: '50%', top: '20%' }}>{renderFloaters('hero')}</div>
          </div>
          <div style={{ position: 'relative' }}>
            <Bar value={run.hp} max={run.max_hp} color="#22c55e" label={`❤️ ${run.hp} / ${run.max_hp}`} h={16} />
            {run.block > 0 && (
              <span style={{ position: 'absolute', left: '-10px', top: '-5px', background: '#2563eb', color: '#fff', border: '2px solid #bfdbfe', borderRadius: '12px', fontSize: '12px', fontWeight: 900, padding: '0 7px', boxShadow: '0 0 8px rgba(96,165,250,0.8)' }}>
                🛡️ {run.block}
              </span>
            )}
          </div>
          <div style={{ display: 'flex', gap: '4px', marginTop: '5px', justifyContent: 'center', alignItems: 'center' }}>
            {Array.from({ length: run.max_energy }, (_, i) => (
              <span key={i} style={{
                width: '17px', height: '17px', borderRadius: '50%', border: '1px solid rgba(255,255,255,0.35)',
                background: i < run.energy ? 'radial-gradient(circle at 35% 30%, #fde68a, #f59e0b)' : '#334155',
                boxShadow: i < run.energy ? '0 0 9px #f59e0b' : 'none',
              }} />
            ))}
            {run.str > 0 && <Chip bg="#fee2e2" color="#991b1b">💪 {run.str}</Chip>}
          </div>
        </div>

        {/* 맞았을 때 붉은 테두리 */}
        {stageFx === 'hurt' && (
          <div style={{ position: 'absolute', inset: 0, background: 'radial-gradient(transparent 45%, rgba(220,38,38,0.6))', animation: 'dgFade 0.45s forwards', pointerEvents: 'none', zIndex: 8 }} />
        )}

        {/* 알림 (층 시작 / 적의 턴) */}
        {banner && (
          <div key={banner.k} style={{ position: 'absolute', inset: 0, display: 'flex', alignItems: 'center', justifyContent: 'center', zIndex: 9, pointerEvents: 'none' }}>
            <div style={{
              textAlign: 'center', padding: '10px 26px', borderRadius: '14px', animation: `dgBanner ${banner.enemy ? 0.65 : 1.5}s ease-out forwards`,
              background: banner.enemy ? 'rgba(127,29,29,0.88)' : banner.boss ? 'rgba(127,29,29,0.9)' : 'rgba(2,6,23,0.8)',
              border: `2px solid ${banner.enemy || banner.boss ? '#f87171' : '#fbbf24'}`,
            }}>
              <div style={{ fontSize: '22px', fontWeight: 900, color: '#fff', textShadow: '0 2px 4px #000', letterSpacing: '1px' }}>{banner.title}</div>
              {banner.sub ? <div style={{ fontSize: '13px', color: '#e2e8f0', marginTop: '2px' }}>{banner.sub}</div> : null}
            </div>
          </div>
        )}
      </div>

      {/* ───── 로그 한 줄 ───── */}
      <button type="button" onClick={() => setShowLog((v) => !v)} style={{
        width: '100%', textAlign: 'left', marginTop: '8px', background: 'rgba(30,41,59,0.8)', border: '1px solid #334155', borderRadius: '10px',
        color: '#cbd5e1', fontSize: '12px', padding: '6px 10px', cursor: 'pointer', display: 'flex', justifyContent: 'space-between', gap: '8px',
      }}>
        <span style={{ overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>📜 {lastLog || '전투 시작!'}</span>
        <span style={{ color: '#64748b', flexShrink: 0 }}>{showLog ? '접기 ▲' : '더보기 ▼'}</span>
      </button>
      {showLog && (
        <div style={{ marginTop: '4px', background: 'rgba(15,23,42,0.9)', border: '1px solid #334155', borderRadius: '10px', padding: '6px 10px', fontSize: '12px', color: '#94a3b8', maxHeight: '120px', overflowY: 'auto' }}>
          {(run.log || []).slice(-10).map((l, i) => <div key={i}>{l}</div>)}
        </div>
      )}

      {/* ───── 더미 정보 ───── */}
      <div style={{ display: 'flex', justifyContent: 'space-between', margin: '10px 4px 0', fontSize: '11px', color: '#94a3b8' }}>
        <span>🂠 뽑을 {run.draw_count} · 버린 {run.discard_count}</span>
        <span style={{ color: '#fbbf24', fontWeight: 900, fontSize: '12px' }}>⚡ 남은 에너지 {run.energy} / {run.max_energy}</span>
        <span>{run.turn}턴</span>
      </div>

      {/* ───── 손패 ───── */}
      <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(96px, 1fr))', gap: '12px 10px', margin: '12px 6px 12px' }}>
        {(run.hand || []).map((c) => (
          <CardFace
            key={`${c.i}-${c.id}`} card={c} onClick={() => playCard(c.i)}
            disabled={busy || !revealed || c.cost > run.energy} afford={c.cost <= run.energy}
            revealed={revealed} delay={c.i * 110}
          />
        ))}
        {(run.hand || []).length === 0 && <div style={{ color: '#94a3b8', fontSize: '13px', textAlign: 'center', gridColumn: '1 / -1' }}>손패가 비었어요. 턴을 끝내세요.</div>}
      </div>

      <div style={{ display: 'flex', gap: '8px' }}>
        <button type="button" onClick={endTurn} disabled={busy} style={{
          flex: 1, border: 'none', padding: '12px', borderRadius: '12px', fontWeight: 900, fontSize: '14px', cursor: 'pointer',
          background: canPlay ? '#334155' : 'linear-gradient(#fbbf24, #d97706)', color: canPlay ? '#e2e8f0' : '#1c1917',
          animation: canPlay || busy ? undefined : 'dgPulse 1.2s infinite',
        }}>
          {canPlay ? '턴 종료' : '낼 카드가 없어요 · 턴 종료 ▶'}
        </button>
        <button type="button" onClick={abandon} disabled={busy} style={{ background: 'transparent', border: '1px solid #475569', color: '#94a3b8', padding: '12px 14px', borderRadius: '12px', fontWeight: 700, cursor: 'pointer' }}>
          포기
        </button>
      </div>
    </>,
    true
  )
}
