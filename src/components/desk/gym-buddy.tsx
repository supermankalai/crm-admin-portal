/**
 * The Desk's 2D "gym buddy": an athlete doing alternating dumbbell curls, with a sun by day and
 * a moon at night. Pure SVG + CSS keyframes (globals.css, .gb-*); decorative, and still under
 * reduced motion.
 */
export function GymBuddy({ night, className }: { night: boolean; className?: string }) {
  const skin = "#C68B6A";
  const hair = "#1F2430";
  const plate = "#D0D5DD";
  const bar = "#98A2B3";
  return (
    <svg viewBox="0 0 260 220" className={className} aria-hidden focusable="false">
      {night ? (
        <g>
          <circle cx="204" cy="54" r="24" fill="#E8ECF4" />
          <circle cx="216" cy="46" r="21" fill="var(--hero)" />
          <circle className="gb-twinkle" cx="160" cy="30" r="2" fill="#E8ECF4" />
          <circle className="gb-twinkle" style={{ animationDelay: "0.8s" }} cx="236" cy="96" r="1.6" fill="#E8ECF4" />
          <circle className="gb-twinkle" style={{ animationDelay: "1.6s" }} cx="178" cy="88" r="1.3" fill="#E8ECF4" />
          <circle className="gb-twinkle" style={{ animationDelay: "1.2s" }} cx="40" cy="40" r="1.6" fill="#E8ECF4" />
        </g>
      ) : (
        <g className="gb-sun">
          <circle cx="204" cy="54" r="34" fill="#F7B55E" opacity="0.14" />
          <circle cx="204" cy="54" r="24" fill="#F7B55E" />
        </g>
      )}

      {/* Heartbeat line along the floor */}
      <path
        className="gb-pulse"
        d="M14 196 H78 L86 180 L94 210 L102 172 L110 202 L116 196 H246"
        fill="none"
        stroke="var(--brand)"
        strokeWidth="2"
        strokeLinecap="round"
        strokeLinejoin="round"
        opacity="0.7"
      />
      <ellipse className="gb-shadow" cx="120" cy="203" rx="46" ry="5" fill="#000" opacity="0.35" />

      <g className="gb-bob">
        {/* Legs and shoes */}
        <rect x="105" y="146" width="12" height="46" rx="6" fill={skin} />
        <rect x="123" y="146" width="12" height="46" rx="6" fill={skin} />
        <rect x="99" y="187" width="21" height="10" rx="5" fill="#F2F4F7" />
        <rect x="120" y="187" width="21" height="10" rx="5" fill="#F2F4F7" />
        <rect x="103" y="190" width="9" height="2.4" rx="1.2" fill="var(--brand)" />
        <rect x="128" y="190" width="9" height="2.4" rx="1.2" fill="var(--brand)" />
        {/* Shorts */}
        <path d="M99 126 H141 L143 154 Q133 157 121 152 L120 150 L119 152 Q107 157 97 154 Z" fill="#3A4356" />
        {/* Neck, tank top */}
        <rect x="114" y="62" width="12" height="16" rx="5" fill={skin} />
        <path d="M100 79 Q110 72 115 74 Q120 80 125 74 Q130 72 140 79 L142 130 Q120 135 98 130 Z" fill="var(--brand)" />
        <path d="M104 98 Q120 103 136 98" stroke="#fff" strokeOpacity="0.25" strokeWidth="2" fill="none" strokeLinecap="round" />
        {/* Upper arms */}
        <path d="M102 82 L94 108" stroke={skin} strokeWidth="10" strokeLinecap="round" />
        <path d="M138 82 L146 108" stroke={skin} strokeWidth="10" strokeLinecap="round" />
        {/* Head */}
        <circle cx="120" cy="49" r="17" fill={skin} />
        <path d="M103 47 Q103 30 120 30 Q137 30 137 46 Q131 39 120 40 Q109 40 103 47 Z" fill={hair} />
        <rect x="103" y="40" width="34" height="5" rx="2.5" fill="#F2F4F7" />
        <g className="gb-blink">
          <circle cx="114" cy="51" r="1.7" fill={hair} />
          <circle cx="126" cy="51" r="1.7" fill={hair} />
        </g>
        <path d="M114.5 57.5 Q120 61.5 125.5 57.5" stroke={hair} strokeWidth="1.7" fill="none" strokeLinecap="round" />

        {/* Forearms with dumbbells, curling in turn */}
        <g className="gb-arm-l">
          <path d="M94 108 L94 132" stroke={skin} strokeWidth="9" strokeLinecap="round" />
          <rect x="84" y="134" width="20" height="4" rx="2" fill={bar} />
          <rect x="80" y="128" width="7" height="16" rx="2.5" fill={plate} />
          <rect x="101" y="128" width="7" height="16" rx="2.5" fill={plate} />
        </g>
        <g className="gb-arm-r">
          <path d="M146 108 L146 132" stroke={skin} strokeWidth="9" strokeLinecap="round" />
          <rect x="136" y="134" width="20" height="4" rx="2" fill={bar} />
          <rect x="132" y="128" width="7" height="16" rx="2.5" fill={plate} />
          <rect x="153" y="128" width="7" height="16" rx="2.5" fill={plate} />
        </g>
      </g>

      {/* "+1" as each rep tops out */}
      <text className="gb-rep" x="64" y="76" fill="var(--brand)" fontSize="13" fontWeight="700">
        +1
      </text>
      <text className="gb-rep gb-rep-r" x="164" y="76" fill="var(--brand)" fontSize="13" fontWeight="700">
        +1
      </text>
    </svg>
  );
}
