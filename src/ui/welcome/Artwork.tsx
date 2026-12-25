export function Landscape() {
  return (
    <svg viewBox="0 0 240 64" preserveAspectRatio="xMaxYMax slice" aria-hidden="true" shapeRendering="crispEdges">
      <path fill="#214044" d="M78 64V46h15v-6h13v-9h9v-6h9v-5h9v8h9v-6h10V12h10V8h9v8h11v8h11v-4h9v-5h12v9h14v8h12v32z" />
      <path fill="#34665f" d="M98 64V47h16v-7h9v-7h11v-5h9v7h11v4h14v-6h14v-8h10v-7h10v-5h12v8h12v6h14v37z" />
      <path fill="#ffbc73" d="M172 14h16v16h-16z" />
      <path fill="#ffe3a0" d="M172 14h16v10h-16z" />
      <path fill="#82c2a5" d="M146 16h12v1h-12zm-6 2h11v1h-11zm43 4h17v1h-17zm11-13h13v1h-13z" />
      <path fill="#163336" d="M82 64V53h22v-4h11v-4h11v-4h14v5h17v4h22v-6h14v-7h13v-6h16v-7h18v40z" />
      <path fill="#539689" d="M116 52h68v2h-68zm26 4h45v3h-45z" />
      <path fill="#e4b979" d="M173 52h10v1h-10zm-3 4h9v1h-9z" />
      {[[131,43,0.7],[143,47,0.48],[202,38,0.64],[215,36,1],[231,33,0.73],[193,51,0.46]].map(([x,y,k]) => (
        <g key={x} transform={`translate(${x} ${y}) scale(${k})`}>
          <path fill="#102627" d="M-1 0v-6h-8v-5h3v-5h3v-6h2v-5h3v5h2v6h3v5h3v5H2v6z" />
          <path fill="#58947b" d="M-9-11h3v-5h3v-6h2v-5h2v7h-2v6h-3v5h-5z" />
        </g>
      ))}
      <path fill="#0e2022" d="M86 64v-4h20v-5h21v-4h14v4h15v5h12v4zm93 0v-4h13v-6h10v-5h9v-7h15v-6h14v28z" />
      <path fill="#79bc8f" d="M192 54h10v2h-10zm10-5h9v2h-9zm9-7h15v2h-15zm15-6h14v2h-14zm-99 15h14v2h-14z" />
    </svg>
  );
}

export function TemplatePreview({ id }: { id: string }) {
  const hud = id === "hud";
  const sidebar = id === "scoreboard";
  const blank = id === "blank";
  const rows = id === "dialog" ? 1 : 3;
  return (
    <svg viewBox="0 0 160 82" aria-hidden="true">
      {blank ? <path d="M80 33v16m-8-8h16" stroke="currentColor" strokeWidth="2" /> :
        hud ? <>
          {Array.from({ length: 9 }, (_, i) => <rect key={i} x={27 + i * 12} y="60" width="10" height="10" stroke="currentColor" fill={i ? "none" : "currentColor"} />)}
          <path d="M12 13h48v4H12z" fill="#f28c79" /><path d="M12 20h30v4H12z" fill="#f4c97f" />
        </> : <g transform={sidebar ? "translate(66 6) scale(.8)" : undefined}>
          <rect x="37" y="12" width="86" height="58" fill="var(--jf-bg-1)" stroke="currentColor" />
          <path d="M45 20h32v4H45z" fill="currentColor" />
          {Array.from({ length: rows }, (_, i) => (
            <g key={i} transform={`translate(45 ${rows === 1 ? 49 : 30 + i * 11})`}>
              <rect width={sidebar ? 44 + i * 8 : 70} height={sidebar ? 3 : 8} fill="currentColor" opacity={i || sidebar ? .4 : .95} />
              {!sidebar && <rect x="22" y="3" width="26" height="2" fill="var(--jf-bg-1)" />}
            </g>
          ))}
          {rows === 1 && <path fill="currentColor" opacity=".4" d="M45 31h60v2H45zm0 5h44v2H45z" />}
          {id === "stats-menu" && <path fill="currentColor" d="M104 21h3v5h-3zm5-4h3v9h-3zm5-3h3v12h-3z" />}
        </g>}
    </svg>
  );
}
