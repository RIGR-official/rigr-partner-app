import { useId } from 'react';

// This path is the first R from public/rigr-logo-white.svg, without redrawing it.
const originalR = "M622 0 409 254H598L774 45V0ZM56 0V719H631Q671 719 703.5 699.5Q736 680 756.0 647.0Q776 614 776 575V385Q776 346 756.0 313.5Q736 281 703.5 261.5Q671 242 631 242L200 241V0ZM206 387H624Q627 387 628.5 388.5Q630 390 630 392V569Q630 572 628.5 573.5Q627 575 624 575H206Q203 575 201.5 573.5Q200 572 200 569V392Q200 390 201.5 388.5Q203 387 206 387Z";
export default function RigrAppLoader({ phase }) {
  const mask = useId();
  const error = phase === 'error';
  return <section className={'rigr-app-loader is-' + phase} aria-label="RIGR application loading" aria-busy={!error} tabIndex={-1}>
    <div className="rigr-loader-brand" aria-hidden="true">
      <svg className="rigr-loader-symbol" viewBox="0 0 900 920" focusable="false">
        <defs>
          <mask id={mask} maskUnits="userSpaceOnUse" x="0" y="-140" width="900" height="1000">
            {/* Each reveal starts on an already visible part of the original letter. */}
            <path className="rigr-loader-draw" d="M128 0V647H652Q704 647 704 575V385Q704 314 630 314H128" fill="none" stroke="white" strokeWidth="180" strokeLinecap="round" strokeLinejoin="miter" pathLength="1" />
            <path className="rigr-loader-leg" d="M500 314 720 -35" fill="none" stroke="white" strokeWidth="224" strokeLinecap="round" pathLength="1" />
          </mask>
        </defs>
        <g transform="translate(0 720) scale(1 -1)"><path d={originalR} fill="#FFFFFF" mask={'url(#' + mask + ')'} /></g>
        <rect className="rigr-loader-underline" x="56" y="798" width="720" height="25" rx="12.5" fill="#F47920" />
      </svg>
      <img className="rigr-loader-wordmark" src="/rigr-logo-white.svg" alt="" width="230" height="87" />
    </div>
    {error ? <div className="rigr-loader-error" role="alert"><h1>Could not open your workspace</h1><p>Check your connection and try again.</p><button type="button" onClick={() => window.location.reload()}>Try again</button><a href="/login">Return to login</a></div>
      : <><span className="rigr-loader-indicator" aria-hidden="true" /><p role="status" aria-live="polite">Loading your workspace...</p></>}
  </section>;
}
