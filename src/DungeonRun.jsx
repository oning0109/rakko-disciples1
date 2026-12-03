import React, { useCallback, useEffect, useRef, useState } from 'react'
import Sprite from './Sprite'
import { SPRITES } from './spriteData'

// 🏰 솔로 던전 (덱빌딩 로그라이크)
// - 전투 계산, 카드 뽑기, 보상, 점수는 전부 서버(site_dungeon_* 함수)가 합니다.
// - 화면은 서버가 준 상태를 그리고, "어떤 카드를 낼지 / 턴 종료 / 보상 선택"만 서버에 보냅니다.

const EMOJI_FONT = '"Apple Color Emoji","Segoe UI Emoji","Noto Color Emoji",sans-serif'

const intentText = (it) => {
  if (!it) return '…'
  if (it.t === 'atk') return `⚔️ 공격 ${it.v}${it.h > 1 ? ` × ${it.h}` : ''}`
  if (it.t === 'def') return `🛡️ 방어 ${it.v}`
  if (it.t === 'buff') return `🔥 힘 +${it.v}`
  return '…'
}

const reasonText = (r) => {
  switch (r) {
    case 'not_logged_in': return '로그인이 필요해요.'
    case 'no_profile': return '프로필을 찾을 수 없어요. 디스코드로 로그인한 뒤 채팅을 한 번 남겨주세요.'
    case 'no_energy': return '에너지가 부족해요.'
    case 'not_in_fight': return '지금은 전투 중이 아니에요.'
    case 'not_in_reward': return '지금은 보상을 고를 때가 아니에요.'
    default: return '처리하지 못했어요. 잠시 후 다시 시도해 주세요.'
  }
}

function Bar({ value, max, color, label }) {
  const pct = max > 0 ? Math.max(0, Math.min(100, (value / max) * 100)) : 0
  return (
    <div style={{ position: 'relative', height: '18px', background: '#e2e8f0', borderRadius: '9px', overflow: 'hidden' }}>
      <div style={{ width: `${pct}%`, height: '100%', background: color, transition: 'width 0.25s' }} />
      <span style={{ position: 'absolute', inset: 0, display: 'flex', alignItems: 'center', justifyContent: 'center', fontSize: '11px', fontWeight: 800, color: '#0f172a' }}>
        {label ?? `${value} / ${max}`}
      </span>
    </div>
  )
}

function Chip({ children, bg = '#f1f5f9', color = '#334155' }) {
  return (
    <span style={{ fontSize: '11px', fontWeight: 800, padding: '2px 8px', borderRadius: '10px', background: bg, color, whiteSpace: 'nowrap' }}>
      {children}
    </span>
  )
}

// 🃏 카드: 뒷면(문양)에서 시작해 뒤집히며 앞면(그림 + 이름 + 효과)이 드러나요
function CardFace({ card, onClick, disabled, highlight, revealed = true, delay = 0 }) {
  const attack = card.type === 'attack'
  const art = SPRITES[`card_${card.id}`]
  const face = { position: 'absolute', inset: 0, backfaceVisibility: 'hidden', WebkitBackfaceVisibility: 'hidden', borderRadius: '12px' }
  return (
    <div style={{ perspective: '700px', height: '152px' }}>
      <div style={{
        position: 'relative', width: '100%', height: '100%', transformStyle: 'preserve-3d',
        transform: revealed ? 'rotateY(0deg)' : 'rotateY(180deg)',
        transition: 'transform 0.55s cubic-bezier(0.3, 0.7, 0.3, 1)', transitionDelay: `${revealed ? delay : 0}ms`,
      }}>
        <button
          type="button"
          onClick={onClick}
          disabled={disabled}
          style={{
            ...face, textAlign: 'center', padding: '12px 6px 8px', cursor: disabled ? 'default' : 'pointer',
            border: highlight ? '2px solid #f59e0b' : attack ? '2px solid #fca5a5' : '2px solid #93c5fd',
            background: attack ? 'linear-gradient(#fff5f5, #fee2e2)' : 'linear-gradient(#f3f8ff, #dbeafe)',
            opacity: disabled && revealed ? 0.5 : 1,
            fontFamily: EMOJI_FONT, display: 'flex', flexDirection: 'column', alignItems: 'center', gap: '3px',
          }}
        >
          <span style={{
            position: 'absolute', top: '-8px', left: '-6px', width: '24px', height: '24px', borderRadius: '50%',
            background: '#1e293b', color: '#fff', fontSize: '13px', fontWeight: 900, display: 'flex', alignItems: 'center', justifyContent: 'center',
          }}>{card.cost}</span>
          <Sprite sheet={art} size={64} fallback={card.emoji} />
          <span style={{ fontSize: '13px', fontWeight: 800, color: '#0f172a', fontFamily: 'inherit' }}>{card.name}</span>
          <span style={{ fontSize: '11px', color: '#475569', lineHeight: 1.3, fontFamily: 'inherit' }}>{card.desc}</span>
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

// 내 종족 전용 주인공 도트가 있으면 그걸, 없으면 기본 풀싹이를 씁니다
const heroSheetOf = (teamId, state) => SPRITES[`hero_${teamId}_${state}`] || SPRITES[`hero_${state}`]

export default function DungeonRun({ supabase, session, teamId, onChanged }) {
  const [run, setRun] = useState(null)       // 서버가 준 상태
  const [loading, setLoading] = useState(true)
  const [busy, setBusy] = useState(false)
  const [problem, setProblem] = useState('')
  const busyRef = useRef(false)
  const [heroAnim, setHeroAnim] = useState('idle')   // idle | attack | hurt
  const [enemyFx, setEnemyFx] = useState('')         // '' | hit | lunge
  const runRef = useRef(null)
  const fxTimers = useRef([])
  const [revealedKey, setRevealedKey] = useState('')   // 앞면이 공개된 턴의 식별자
  useEffect(() => { runRef.current = run }, [run])
  const revealKey = run ? `${run.status}-${run.phase}-${run.floor}-${run.turn}` : ''
  const revealed = revealKey !== '' && revealedKey === revealKey
  useEffect(() => {
    if (!revealKey) return undefined
    const id = setTimeout(() => setRevealedKey(revealKey), 250)   // 뒷면을 잠깐 보여준 뒤 뒤집기 시작
    return () => clearTimeout(id)
  }, [revealKey])
  useEffect(() => () => { fxTimers.current.forEach(clearTimeout) }, [])

  // 카드를 냈을 때 / 적이 공격했을 때 잠깐 보여줄 연출 (결과는 이미 서버가 정한 값)
  const triggerFx = (fn, prev, next) => {
    if (!prev?.enemy || !next?.enemy) return
    const later = (ms, f) => { fxTimers.current.push(setTimeout(f, ms)) }
    if (fn === 'site_dungeon_play') {
      if (next.enemy.hp < prev.enemy.hp || next.enemy.block < prev.enemy.block) {
        setHeroAnim('attack'); setEnemyFx('hit')
        later(450, () => setHeroAnim('idle')); later(380, () => setEnemyFx(''))
      }
    } else if (fn === 'site_dungeon_end_turn') {
      if (prev.enemy.intent?.t === 'atk') { setEnemyFx('lunge'); later(320, () => setEnemyFx('')) }
      if (next.hp < prev.hp) { setHeroAnim('hurt'); later(450, () => setHeroAnim('idle')) }
    }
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
      triggerFx(fn, runRef.current, data)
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
  const pickReward = (i) => call('site_dungeon_reward', { p_choice: i })
  const abandon = () => {
    if (!window.confirm('정말 던전을 떠날까요? 지금까지 깬 층까지만 인정돼요.')) return
    call('site_dungeon_abandon')
  }

  const shell = (children) => (
    <section className="card" style={{ background: '#f8fafc', borderColor: '#cbd5e1', marginBottom: '16px' }}>
      <div style={{ marginBottom: '10px' }}>
        <h2 style={{ margin: '0 0 4px 0', fontSize: '16px', color: '#1e293b' }}>🏰 던전 (솔로)</h2>
        <p style={{ margin: 0, color: '#64748b', fontSize: '13px' }}>
          10층을 올라 잡초의 왕을 쓰러뜨리세요. 이긴 뒤엔 카드를 한 장 골라 덱을 키워요.
        </p>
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

  const daily = (
    <span style={{ fontSize: '11px', color: '#64748b' }}>
      오늘 던전 포인트 {run.daily_points ?? 0} / {run.daily_points_cap ?? 60}
    </span>
  )

  // ── 런 없음 ──
  if (run.status === 'none') {
    return shell(
      <div style={{ textAlign: 'center', padding: '8px 0' }}>
        <button type="button" onClick={start} disabled={busy} style={{ background: '#1e293b', color: '#fff', border: 'none', padding: '12px 22px', borderRadius: '12px', fontWeight: 800, fontSize: '15px', cursor: 'pointer' }}>
          ⚔️ 던전 입장
        </button>
        <div style={{ marginTop: '10px', display: 'flex', justifyContent: 'center', gap: '8px', flexWrap: 'wrap', alignItems: 'center' }}>
          {run.best?.score ? <Chip bg="#fef3c7" color="#b45309">최고 점수 {run.best.score}</Chip> : null}
          {daily}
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
    const capped = (res.points ?? 0) < (res.points_wanted ?? 0)
    return shell(
      <div style={{ textAlign: 'center', padding: '8px 0' }}>
        <div style={{ display: 'flex', justifyContent: 'center', alignItems: 'center', gap: '8px' }}>
          {res.victory && <span style={{ fontSize: '32px' }}>🏆</span>}
          <Sprite sheet={heroSheetOf(teamId, res.victory ? 'idle' : 'dead')} size={128} loop={!!res.victory} fallback={res.victory ? '🏆' : '💀'} />
        </div>
        <h3 style={{ margin: '6px 0', color: res.victory ? '#b45309' : '#991b1b' }}>
          {res.victory ? '잡초의 왕을 쓰러뜨렸어요!' : `${run.floor}층에서 쓰러졌어요`}
        </h3>
        <div style={{ display: 'flex', justifyContent: 'center', gap: '8px', flexWrap: 'wrap', margin: '8px 0' }}>
          <Chip bg="#dcfce7" color="#166534">클리어 {res.cleared}층</Chip>
          <Chip bg="#fef3c7" color="#b45309">점수 {res.score}</Chip>
          <Chip bg="#dbeafe" color="#1d4ed8">+{res.points ?? 0} pt</Chip>
        </div>
        {capped && <div style={{ fontSize: '11px', color: '#b45309', marginBottom: '6px' }}>오늘 던전 포인트 상한({res.daily_cap})에 도달해서 일부만 받았어요.</div>}
        <div style={{ margin: '8px auto', maxWidth: '420px', textAlign: 'left', fontSize: '12px', color: '#475569', background: '#fff', border: '1px solid #e2e8f0', borderRadius: '10px', padding: '8px 10px' }}>
          {(run.log || []).map((l, i) => <div key={i}>{l}</div>)}
        </div>
        <button type="button" onClick={start} disabled={busy} style={{ marginTop: '6px', background: '#1e293b', color: '#fff', border: 'none', padding: '10px 20px', borderRadius: '12px', fontWeight: 800, cursor: 'pointer' }}>
          다시 도전
        </button>
        <div style={{ marginTop: '8px' }}>{daily}</div>
      </div>
    )
  }

  const en = run.enemy
  const floorDots = Array.from({ length: run.max_floor }, (_, i) => i + 1)

  // ── 보상 선택 ──
  if (run.phase === 'reward') {
    return shell(
      <>
        <div style={{ textAlign: 'center', marginBottom: '10px' }}>
          <div style={{ fontSize: '32px' }}>🎉</div>
          <div style={{ fontWeight: 800, color: '#166534' }}>{run.floor}층 클리어! 덱에 넣을 카드를 한 장 고르세요</div>
          <div style={{ fontSize: '12px', color: '#64748b', marginTop: '2px' }}>체력 {run.hp} / {run.max_hp} · 덱 {run.deck_count}장</div>
        </div>
        <div style={{ display: 'grid', gridTemplateColumns: 'repeat(3, 1fr)', gap: '10px' }}>
          {(run.reward || []).map((c) => (
            <CardFace key={c.i} card={c} onClick={() => pickReward(c.i)} disabled={busy || !revealed} highlight revealed={revealed} delay={c.i * 180} />
          ))}
        </div>
        <div style={{ textAlign: 'center', marginTop: '12px' }}>
          <button type="button" onClick={() => pickReward(-1)} disabled={busy} style={{ background: '#fff', border: '1px solid #cbd5e1', color: '#475569', padding: '8px 16px', borderRadius: '10px', fontWeight: 700, cursor: 'pointer' }}>
            건너뛰기 (덱 유지)
          </button>
        </div>
      </>
    )
  }

  // ── 전투 ──
  return shell(
    <>
      <style>{'@keyframes dgShake { 0%,100% { transform: translateX(0) } 20% { transform: translateX(6px) } 40% { transform: translateX(-6px) } 60% { transform: translateX(4px) } 80% { transform: translateX(-3px) } }'}</style>
      <div style={{ display: 'flex', gap: '4px', justifyContent: 'center', marginBottom: '10px', flexWrap: 'wrap' }}>
        {floorDots.map((f) => (
          <span key={f} style={{
            width: '22px', height: '22px', borderRadius: '50%', fontSize: '11px', fontWeight: 800, display: 'flex', alignItems: 'center', justifyContent: 'center',
            background: f < run.floor ? '#22c55e' : f === run.floor ? '#1e293b' : '#e2e8f0', color: f <= run.floor ? '#fff' : '#94a3b8',
            border: f === 5 || f === 10 ? '2px solid #f59e0b' : 'none',
          }}>{f}</span>
        ))}
      </div>

      {/* 적 */}
      <div style={{ background: '#fff', border: '1px solid #e2e8f0', borderRadius: '14px', padding: '12px', marginBottom: '10px' }}>
        <div style={{ display: 'flex', alignItems: 'center', gap: '12px' }}>
          <div style={{
            animation: enemyFx === 'hit' ? 'dgShake 0.35s' : undefined,
            transform: enemyFx === 'lunge' ? 'translateX(-16px)' : 'none', transition: 'transform 0.12s',
            filter: enemyFx === 'hit' ? 'brightness(1.8)' : 'none',
          }}>
            <Sprite sheet={SPRITES[`enemy_${en.id}`]} size={128} fallback={en.emoji} />
          </div>
          <div style={{ flex: 1, minWidth: 0 }}>
            <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: '4px', gap: '6px', flexWrap: 'wrap' }}>
              <b style={{ fontSize: '14px', color: '#0f172a' }}>{en.name}</b>
              <Chip bg="#fee2e2" color="#991b1b">{intentText(en.intent)}</Chip>
            </div>
            <Bar value={en.hp} max={en.max_hp} color="#f87171" />
            <div style={{ display: 'flex', gap: '6px', marginTop: '6px', flexWrap: 'wrap' }}>
              {en.block > 0 && <Chip bg="#dbeafe" color="#1d4ed8">🛡️ 방어 {en.block}</Chip>}
              {en.vuln > 0 && <Chip bg="#fef3c7" color="#b45309">💢 취약 {en.vuln}</Chip>}
              {en.str > 0 && <Chip bg="#fee2e2" color="#991b1b">💪 힘 {en.str}</Chip>}
            </div>
          </div>
        </div>
      </div>

      {/* 나 */}
      <div style={{ background: '#fff', border: '1px solid #e2e8f0', borderRadius: '14px', padding: '10px 12px', marginBottom: '10px', display: 'flex', alignItems: 'center', gap: '10px' }}>
        <Sprite sheet={heroSheetOf(teamId, heroAnim)} size={64} loop={heroAnim === 'idle'} fallback="🌱" />
        <div style={{ flex: 1, minWidth: 0 }}>
        <Bar value={run.hp} max={run.max_hp} color="#4ade80" label={`❤️ ${run.hp} / ${run.max_hp}`} />
        <div style={{ display: 'flex', gap: '6px', marginTop: '8px', flexWrap: 'wrap', alignItems: 'center' }}>
          <Chip bg="#fef3c7" color="#b45309">⚡ 에너지 {run.energy} / {run.max_energy}</Chip>
          {run.block > 0 && <Chip bg="#dbeafe" color="#1d4ed8">🛡️ 방어 {run.block}</Chip>}
          {run.str > 0 && <Chip bg="#fee2e2" color="#991b1b">💪 힘 {run.str}</Chip>}
          <span style={{ marginLeft: 'auto', fontSize: '11px', color: '#94a3b8' }}>
            뽑을 {run.draw_count} · 버린 {run.discard_count} · {run.turn}턴
          </span>
        </div>
        </div>
      </div>

      {/* 손패 */}
      <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(92px, 1fr))', gap: '10px', margin: '14px 4px 12px' }}>
        {(run.hand || []).map((c) => (
          <CardFace key={`${c.i}-${c.id}`} card={c} onClick={() => playCard(c.i)} disabled={busy || !revealed || c.cost > run.energy} revealed={revealed} delay={c.i * 110} />
        ))}
        {(run.hand || []).length === 0 && <div style={{ color: '#94a3b8', fontSize: '13px', textAlign: 'center', gridColumn: '1 / -1' }}>손패가 비었어요. 턴을 끝내세요.</div>}
      </div>

      <div style={{ display: 'flex', gap: '8px' }}>
        <button type="button" onClick={endTurn} disabled={busy} style={{ flex: 1, background: '#1e293b', color: '#fff', border: 'none', padding: '11px', borderRadius: '12px', fontWeight: 800, cursor: 'pointer' }}>
          턴 종료
        </button>
        <button type="button" onClick={abandon} disabled={busy} style={{ background: '#fff', border: '1px solid #cbd5e1', color: '#64748b', padding: '11px 14px', borderRadius: '12px', fontWeight: 700, cursor: 'pointer' }}>
          포기
        </button>
      </div>

      <div style={{ marginTop: '10px', fontSize: '12px', color: '#64748b', background: '#fff', border: '1px solid #e2e8f0', borderRadius: '10px', padding: '8px 10px', minHeight: '40px' }}>
        {(run.log || []).slice(-4).map((l, i) => <div key={i}>{l}</div>)}
      </div>
      <div style={{ marginTop: '6px', textAlign: 'right' }}>{daily}</div>
    </>
  )
}
