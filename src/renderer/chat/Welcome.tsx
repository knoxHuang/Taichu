import { Mark } from '../ui/Icons.tsx'

export function Welcome({ title = '我们要创作什么？' }: { title?: string }) {
  return (
    <div className="intro">
      <svg className="ridges" viewBox="0 0 680 130" aria-hidden="true">
        <defs>
          <linearGradient id="sky">
            <stop stopColor="currentColor" stopOpacity="0" />
            <stop offset=".27" stopColor="currentColor" />
            <stop offset=".73" stopColor="currentColor" />
            <stop offset="1" stopColor="currentColor" stopOpacity="0" />
          </linearGradient>
        </defs>
        {Array.from({ length: 22 }, (_, i) => (
          <path
            key={i}
            fill="none"
            stroke="url(#sky)"
            opacity={0.54 - 0.018 * i}
            strokeWidth=".7"
            d={`M0 ${96 + i * 1.2} C90 ${96 + i * 1.1} 120 ${30 + i * 3.3} 177 ${35 + i * 3.5} S258 ${97 + i * 1.4} 340 ${97 + i} S458 ${22 + i * 3.2} 514 ${13 + i * 3.6} S610 ${85 + 1.5 * i} 680 ${66 + 2 * i}`}
          />
        ))}
      </svg>
      <Mark />
      <h1>{title}</h1>
    </div>
  )
}
