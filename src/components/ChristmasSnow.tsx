import type { CSSProperties } from 'react'
import './christmas-effects.css'

interface ChristmasSnowProps {
  variant: 'logo' | 'banner' | 'sidebar' | 'icon'
  count?: number
}

export function ChristmasSnow({ variant, count = 14 }: ChristmasSnowProps) {
  return (
    <span className={`christmas-snow christmas-snow--${variant}`} aria-hidden="true">
      {Array.from({ length: count }, (_, index) => {
        const style = {
          '--snow-x': `${(index * 37 + 11) % 100}%`,
          '--snow-delay': `-${(index % 8) * 0.47}s`,
          '--snow-duration': `${2.8 + (index % 5) * 0.48}s`,
          '--snow-size': `${2 + (index % 3)}px`,
          '--snow-drift': `${((index % 5) - 2) * 10}px`,
        } as CSSProperties

        return <i className="christmas-snowflake" key={index} style={style} />
      })}
    </span>
  )
}
