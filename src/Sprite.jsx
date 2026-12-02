import React, { useEffect, useState } from 'react'

// 🎞️ 도트 스프라이트 재생기
// - sheet: { src, frames, fps }  (spriteData.js 의 항목). 한 프레임은 32×32, 가로로 이어 붙인 PNG
// - size: 화면에 그릴 한 프레임의 크기(px). 32의 배수(64, 96…)로 두면 도트가 깨끗하게 보여요.
// - loop=false 면 마지막 프레임에서 멈춰요 (쓰러짐 같은 연출)
// - 이미지를 못 불러오면 fallback(이모지)을 대신 보여줘요

const FRAME = 32

export default function Sprite({ sheet, size = 96, loop = true, flip = false, fallback = '', style }) {
  const [frame, setFrame] = useState(0)
  const [failed, setFailed] = useState(false)
  const src = sheet?.src
  const frames = sheet?.frames || 1
  const fps = sheet?.fps || 6

  // 시트가 바뀌면 처음 프레임부터
  useEffect(() => { setFrame(0); setFailed(false) }, [src])

  useEffect(() => {
    if (!src || frames <= 1) return undefined
    const id = setInterval(() => {
      if (document.visibilityState !== 'visible') return
      setFrame((f) => {
        if (f + 1 >= frames) return loop ? 0 : f
        return f + 1
      })
    }, 1000 / fps)
    return () => clearInterval(id)
  }, [src, frames, fps, loop])

  // 이미지가 실제로 열리는지 한 번 확인
  useEffect(() => {
    if (!src) return undefined
    const img = new Image()
    img.onerror = () => setFailed(true)
    img.src = src
    return () => { img.onerror = null }
  }, [src])

  if (!src || failed) {
    return <span style={{ fontSize: `${Math.round(size * 0.5)}px`, lineHeight: 1, display: 'inline-block', width: size, textAlign: 'center', ...style }}>{fallback}</span>
  }

  const scale = size / FRAME
  return (
    <div
      aria-hidden="true"
      style={{
        width: size, height: size, flex: '0 0 auto',
        backgroundImage: `url(${src})`, backgroundRepeat: 'no-repeat',
        backgroundSize: `${FRAME * frames * scale}px ${size}px`,
        backgroundPosition: `${-frame * size}px 0`,
        imageRendering: 'pixelated',
        transform: flip ? 'scaleX(-1)' : undefined,
        ...style,
      }}
    />
  )
}
