// Original illustrated stand-ins for the 12 stills. Vary the camera and train distance.
export function station(i) {
  let seed = 31 + i
  const rnd = () => (seed = (seed * 16807) % 2147483647) / 2147483647
  const repeat = (n, f) => Array.from({ length: n }, (_, i) => f(i)).join('')
  const light = ['#ef9262', '#ffe7a2', '#ffbf68', '#f97356'][i % 4]
  const sky = ['#324c68', '#456679', '#2e586d', '#566a6d', '#254461', '#5f6477'][i % 6]
  const size = [0.32, 0.52, 0.94, 1.22, 0.7, 1.55, 0.4, 1.1, 0.8, 1.5, 0.3, 0.5][i]
  const svg = `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 540 960" width="540" height="960">
 <defs>
 <linearGradient id="s" x2="0" y2="1"><stop stop-color="#071628"/><stop offset=".7" stop-color="${sky}"/><stop offset="1" stop-color="#98aab1"/></linearGradient>
 <linearGradient id="g" x2="0" y2="1"><stop stop-color="#375d6c"/><stop offset="1" stop-color="#071321"/></linearGradient>
 <linearGradient id="metal"><stop stop-color="#354955"/><stop offset=".6" stop-color="#172a36"/><stop offset="1" stop-color="#0b1822"/></linearGradient>
 <radialGradient id="lamp"><stop stop-color="#fffce0"/><stop offset=".12" stop-color="${light}" stop-opacity=".86"/><stop offset="1" stop-color="${light}" stop-opacity="0"/></radialGradient>
 </defs>
 <rect width="540" height="615" fill="url(#s)"/>
 ${repeat(27, (n) => {
   const y = 400 + rnd() * 140,
     x = n * 23 - 15
   return (
     `<path fill="#102939" opacity="${0.35 + rnd() * 0.45}" d="M${x} 610V${y}h40V610Z"/>` +
     repeat(
       8,
       (j) =>
         `<rect x="${x + (j % 2) * 11}" y="${y + 12 + Math.floor(j / 2) * 15}" width="6" height="4" fill="${rnd() < 0.34 ? light : '#677d88'}" opacity=".75"/>`,
     )
   )
 })}
 <path fill="#0c2030" d="M0 463l140 24 169 68v62H0z"/><path d="M0 507l286 58" stroke="#ffd598" stroke-width="4"/>
 <rect y="590" width="540" height="370" fill="url(#g)"/>
 <path d="M308 590L-70 990h-170L224 590" fill="#0c1923"/><path d="M274 590L-60 972M216 590L-112 966M312 590L39 980" stroke="#8ea6b0" stroke-width="6"/>
 <path d="M322 590L85 960h24L326 590Z" fill="#d29b54"/>
 ${repeat(170, (n) => `<path d="M${rnd() * 530} ${590 + rnd() * 370}h${rnd() * 70}" stroke="${n % 6 ? sky : light}" opacity="${rnd() * 0.55}" stroke-width="${rnd() * 3}"/>`)}
 <g fill="none" stroke="#102530" stroke-width="4"><path d="M-10 92Q185 358 352 493M0 210L352 520M-40 150Q140 380 362 509M38 515V120M20 132L194 251M154 527V298M123 300L257 366M230 525V415M215 402L289 441"/></g>
 <path d="M330 495L540 130V0H320L80 0Z" fill="#081724"/>
 ${repeat(9, (n) => `<path d="M${112 + n * 32} 0L333 492" stroke="#20313c" stroke-width="4"/>`)}
 <path d="M330 490L540 225" stroke="#60818e" stroke-width="9"/>
 ${repeat(5, (n) => {
   const k = 1 / (n + 1),
     x = 323 + 177 * k,
     y = 527 - 253 * k
   return `<g transform="translate(${x} ${y}) scale(${k})"><path d="M0 -55V382" stroke="#122330" stroke-width="19"/><path d="M-12 -20h-78" stroke="#091721" stroke-width="8"/><circle cx="-74" cy="-4" r="127" fill="url(#lamp)"/><rect x="-111" y="-12" width="70" height="11" rx="5" fill="#fff1bc"/><path d="M-70 412l14 290h-45z" fill="${light}" opacity=".23"/></g>`
 })}
 <g transform="translate(305 586) scale(${size}) translate(-230 -205)">
 <path d="M15 12L-270 79V261L15 214" fill="#132536"/>
 <rect width="236" height="226" rx="28" fill="url(#metal)" stroke="#69828c" stroke-width="4"/>
 <rect x="10" y="29" rx="9" width="216" height="105" fill="#0c1926"/>
 <path d="M22 111V38h82v42M122 116V38h92v33" fill="#254252"/>
 <path d="M0 147H236" stroke="#e09554" stroke-width="12"/>
 <rect x="78" y="6" width="79" height="17" fill="#090e13"/><text x="117" y="20" fill="#ffce7d" font-size="13" text-anchor="middle">北 站</text>
 ${[32, 201].map((x) => `<circle cx="${x}" cy="171" r="96" fill="url(#lamp)"/><circle cx="${x}" cy="171" r="10" fill="#fff7be"/><path d="M${x} 219l-135 200h44z" fill="${light}" opacity=".25"/>`).join('')}
 </g>
 <g transform="translate(${i === 3 ? 350 : 391} 672) scale(${i === 3 ? 1.55 : 1})">
 <path d="M-15 -50L-8 -2M15 -50L10 -2" stroke="#10172a" stroke-width="13"/>
 <path fill="#b7432d" d="M-14 -132h26l18 31 4 54 -58 1 4-60z"/><circle cy="-142" r="18" fill="#081728"/>
 <path d="M-66 -145Q-57 -185 3 -187Q62 -182 69 -145Q0 -151 -66 -145" fill="#101929" stroke="#929498" stroke-width="2"/>
 <path d="M-27 -104v-41" stroke="#080f1b" stroke-width="4"/>
 <path d="M-23 -93h32v28h-36" fill="#422e2a"/>
 </g>
 ${repeat(330, () => `<path d="M${rnd() * 560} ${rnd() * 960}l-3 ${7 + rnd() * 22}" stroke="#d2f3ff" stroke-opacity="${rnd() * 0.3}" />`)}
 </svg>`
  return 'data:image/svg+xml;charset=utf-8,' + encodeURIComponent(svg)
}
