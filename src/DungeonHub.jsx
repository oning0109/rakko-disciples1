import React, { useEffect, useState } from 'react'
import DungeonRun from './DungeonRun'
import DungeonParty from './DungeonParty'

// 던전 입구: 솔로 / 파티 전환.
// 파티 방에 들어가 있는 상태로 사이트를 열면 자동으로 파티 탭을 보여줍니다.

export default function DungeonHub({ supabase, session, teamId, onChanged }) {
  const [mode, setMode] = useState(() => { try { return localStorage.getItem('dg_mode') || 'solo' } catch (e) { return 'solo' } })

  useEffect(() => {
    if (!session) return undefined
    let alive = true
    ;(async () => {
      const { data } = await supabase.rpc('site_party_state', { p_ver: null })
      if (alive && data && data.ok !== false && data.status && data.status !== 'none') setMode('party')
    })()
    return () => { alive = false }
  }, [supabase, session?.user?.id])

  const pick = (m) => {
    setMode(m)
    try { localStorage.setItem('dg_mode', m) } catch (e) { /* 저장 못 해도 괜찮아요 */ }
  }

  const tab = (m, label) => (
    <button
      type="button" onClick={() => pick(m)}
      style={{
        flex: 1, padding: '9px 0', borderRadius: '12px', fontWeight: 800, fontSize: '14px', cursor: 'pointer',
        border: mode === m ? '2px solid #1e293b' : '1px solid #cbd5e1',
        background: mode === m ? '#1e293b' : '#fff', color: mode === m ? '#fff' : '#64748b',
      }}
    >{label}</button>
  )

  return (
    <>
      <div style={{ display: 'flex', gap: '8px', marginBottom: '10px' }}>
        {tab('solo', '🏰 솔로')}
        {tab('party', '🤝 파티 (최대 4명)')}
      </div>
      {mode === 'party'
        ? <DungeonParty supabase={supabase} session={session} teamId={teamId} />
        : <DungeonRun supabase={supabase} session={session} teamId={teamId} onChanged={onChanged} />}
    </>
  )
}
