export function Wordmark({ first, rest }: { first: string; rest: string }) {
  return (
    <p className="wordmark">
      <span className="wordmark-mark">{first}</span>
      <span>{rest}</span>
    </p>
  );
}
