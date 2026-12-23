// Decorative landscape adapted from the approved Daily focus proposal.
const fir = 'M-1 0v-7l-13 2 7-8-5 1 7-9-4 1 6-9-3 1 6-14 6 14-3-1 6 9-4-1 7 9-5-1 7 8-13-2v7z'

export function Headland() {
  return <svg className="daily-headland" aria-hidden="true" viewBox="0 0 620 240" preserveAspectRatio="xMaxYMax slice">
    <circle fill="#d68d55" cx="316" cy="87" r="50" />
    <path fill="var(--card-solid)" opacity=".85" d="M81 94q28-3 38-9 20-4 24 0 22-23 46-8 25 0 27 7l106 7-135 4zM364 64l60-7q12-11 20-7 15-23 39-7 18-7 37 6l62 3-112 7zM183 57l45-7q21-14 42 0l15 1 10 4z" />
    <path fill="none" stroke="var(--primary)" strokeWidth="2" d="M216 36q6-3 12 3 2-7 12-8m-46 15q4-2 8 2 2-5 8-6m150 38q7-3 11 4 4-7 12-7" />
    <path fill="#acb77c" d="M31 167l57-23 41-2 30-15 68-15 21 6 20-4 53 17 28-3 58-20 66 22 147-50v105H24z" />
    <path fill="#91b3a6" d="M0 150q90 15 236-1l384-4v95H0z" />
    <path stroke="#eeefdc" strokeWidth="1.5" d="M128 159h23m60 3h36m47 3h49M124 170h75m8 3h22m61 3h35M120 181h61m22 3h74m9 3h21M116 192h47m36 3h60m23 3h73M112 204h33m50 3h46m37 3h59M108 215h19m64 3h32" />
    <path fill="#64734b" d="M0 172l80-26 55-5 24-10 54-4 10 9 13 4 4 8 42 7-82 7-64-2-60 12zM314 178l28-8 11-23 28-4 6-16 33-17 70-5 36 3 37-18 57-10v160H463l-83-40 27-8z" />
    <path fill="#313d22" d="M315 179l38-9 16-21 22-2 10-14 16-3-8 14 28-16-12 21-16 20 29-6 17 27-61-7z" />
    <path fill="#acb77c" d="M370 144l22-22 42-16 63-5 25 7 68-20 30 14v22l-75-6-34 11-69-8zM174 240l63-26 80 3 71-22 62-11 36-30 57-8 77-17v111z" />
    <g transform="translate(449 104)">
      <path fill="#f9eac8" stroke="#403b2a" strokeWidth="2" d="M-15 1l7-55H8L15 1z" />
      <path fill="#b86040" d="M-10-36h20l2 14h-24z" />
      <path fill="#453c2b" d="M-13-55h26v4h-26zM-12-67L0-77l12 10zM-2-47h4v7h-4zM-3-10h6V1h-6z" />
      <rect x="-7" y="-67" width="14" height="11" fill="#f3be68" stroke="#453c2b" strokeWidth="2" />
      <path fill="#f3d7a4" d="M14-13h26V1H14z" /><path fill="#b86040" d="M11-12l7-10h18l7 10z" />
    </g>
    <path fill="#d0b984" d="M505 119q65 12 3 32-62 13-40 32 50 19-87 57h48q94-40 54-59-24-16 34-29 61-21-12-33" />
    <path fill="#64734b" d="M0 240l175-18 95 10 100-27 48 4-50 31zm450 0 43-26 49-46 78-24v96z" />
    <g fill="#313d22">
      <path d="M415 240l87-26 49-26 69-8v60z" />
      {[[494, 110, .5], [506, 110, .8], [520, 109, .6], [534, 107, .9], [546, 106, .6],
        [595, 201, 3.8], [558, 202, 2.6], [615, 173, 2.55], [512, 225, 1.4], [531, 217, 1.8],
        [305, 245, 1.21], [281, 246, .85], [330, 244, .75]].map(([x, y, scale]) =>
        <path key={x} transform={`translate(${x} ${y}) scale(${scale})`} d={fir} />)}
    </g>
  </svg>
}
