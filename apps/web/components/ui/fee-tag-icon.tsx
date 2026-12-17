/**
 * The tag in front of the fee line, drawn rather than typed.
 *
 * It was the 🏷 character. Phones without a colour glyph for it rendered a
 * thin outline box that looked like a missing-character square — on the
 * line that tells someone what a trade costs.
 */
export function FeeTagIcon({ className = "" }: { className?: string }) {
  return (
    <svg
      viewBox="0 0 16 16"
      width="14"
      height="14"
      fill="none"
      stroke="currentColor"
      strokeWidth="1.5"
      strokeLinejoin="round"
      aria-hidden="true"
      className={`shrink-0 ${className}`}
    >
      <path d="M8.6 1.75H13.5a.75.75 0 0 1 .75.75v4.9a.75.75 0 0 1-.22.53l-6.1 6.1a.75.75 0 0 1-1.06 0L2 9.17a.75.75 0 0 1 0-1.06l6.07-6.14a.75.75 0 0 1 .53-.22Z" />
      <circle cx="11.25" cy="4.75" r="1" fill="currentColor" stroke="none" />
    </svg>
  );
}
