// The Tchova mark (public/favicon.svg): a dark green tile with the chat-bubble T.
export function Logo({ className = 'size-14' }: { className?: string }) {
  return <img src="/favicon.svg" alt="" aria-hidden="true" className={`mx-auto ${className}`} />;
}
