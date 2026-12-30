export default function RigrExcavatorIllustration({ svgRef, boomRef, stickRef, bucketRef, payloadRef, mudRef }) {
  return (<svg
      className="rigr-excavator-art" ref={svgRef}
      viewBox="0 0 360 210"
      xmlns="http://www.w3.org/2000/svg"
      aria-hidden="true"
    >

      
      <ellipse
        cx="180"
        cy="174"
        rx="133"
        ry="9"
        fill="#000000"
        opacity=".09"
      />

      
      <path
        d="M35 174H325"
        stroke="#9CA3AF"
        strokeWidth="1.5"
        strokeDasharray="6 5"
      />

      
      <g>

        
        <rect
          x="48" y="139"
          width="121" height="30"
          rx="15"
          fill="#222831"
        />

        <rect
          x="55" y="145"
          width="107" height="18"
          rx="9"
          fill="#424851"
        />

        
        <g fill="#222831"
           stroke="#717780"
           strokeWidth="2">

          <circle cx="67" cy="154" r="7"/>
          <circle cx="88" cy="154" r="7"/>
          <circle cx="109" cy="154" r="7"/>
          <circle cx="130" cy="154" r="7"/>
          <circle cx="150" cy="154" r="7"/>

        </g>

        
        <rect
          x="86" y="131"
          width="54" height="9"
          rx="3"
          fill="#333943"
        />

        
        <rect
          x="47" y="105"
          width="117" height="29"
          rx="6"
          fill="#F5B400"
        />

        
        <path
          d="M100 105V65Q100 58 108 58H139L157 105Z"
          fill="#FFC400"
          stroke="#DBA000"
          strokeWidth="2"
        />

        
        <path
          d="M109 65H135L147 96H109Z"
          fill="#253746"
        />

        
        <path
          d="M113 69H132L139 85H113Z"
          fill="#A7C8D8"
          opacity=".45"
        />

        
        <rect
          x="51" y="111"
          width="43" height="16"
          rx="2"
          fill="#20252D"
        />

        <text
          x="72.5"
          y="122.5"
          fontSize="11"
          fontWeight="900"
          fill="#FFFFFF"
          textAnchor="middle"
          fontFamily="Arial, sans-serif"
        >RIGR</text>

        
        <path
          d="M55 100H87M58 96H84"
          stroke="#252B32"
          strokeWidth="3"
        />

        
        <g ref={boomRef}>

          <path
            d="M156 119L185 45L199 47L175 124Z"
            fill="#FFBF00"
            stroke="#D69A00"
            strokeWidth="2"
          />

          <path
            d="M163 108L180 64"
            stroke="#343A40"
            strokeWidth="7"
            strokeLinecap="round"
          />

          <path
            d="M180 64L187 48"
            stroke="#B6BEC5"
            strokeWidth="4"
            strokeLinecap="round"
          />

          <circle
            cx="166"
            cy="116"
            r="6"
            fill="#424851"
          />

          
          <g ref={stickRef}>

            <path
              d="M190 44L249 101L240 114L183 57Z"
              fill="#FFBF00"
              stroke="#D69A00"
              strokeWidth="2"
            />

            <path
              d="M200 56L231 85"
              stroke="#363C44"
              strokeWidth="6"
              strokeLinecap="round"
            />

            <path
              d="M231 85L244 103"
              stroke="#B6BEC5"
              strokeWidth="4"
            />

            <circle
              cx="192"
              cy="51"
              r="5"
              fill="#424851"
            />

            
            <g ref={bucketRef}>

              <path
                d="M243 104L267 111L265 135Q248 145 233 128L233 119Z"
                fill="#343A40"
              />

              
              <path
                ref={payloadRef}
                d="M243 108L249 105L254 109L260 108L265 113L260 126L245 129L239 120Z"
                fill="#A88656"
                opacity="0"
              />

              
              <path
                d="M264 132L272 136L266 141L259 138"
                fill="#343A40"
              />

              <path
                d="M254 138L260 144L253 146L247 140"
                fill="#343A40"
              />

              
              <circle
                cx="243"
                cy="108"
                r="4"
                fill="#F5B400"
              />

            </g>

          </g>

        </g>

      </g>

      
      <g ref={mudRef} fill="#A88656"></g>

      
      <path
        d="M229 173Q241 157 250 164Q263 145 275 161Q290 158 300 173Z"
        fill="#A88656"
      />

    </svg>);
}
