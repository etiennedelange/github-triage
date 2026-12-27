import { useState, type CSSProperties } from "react";

/** A number that rolls from its previous value when it changes, and never through zero: a count that briefly reads 0 is a false all-clear. */
export function Rolling({ value }: { value: string }) {
  const [shown, setShown] = useState<{ from?: string; to: string }>({ to: value });
  if (shown.to !== value) setShown({ from: shown.to, to: value });
  const { from } = shown;
  if (from === undefined || !/^\d+$/.test(value) || !/^\d+$/.test(from)) return <span className="tabular-nums">{value}</span>;
  return <Odometer key={`${from} ${value}`} from={from} to={value} />;
}

/** Each digit rolls forward from its old value to its new one; digits that didn't change stay put. */
function Odometer({ from, to }: { from: string; to: string }) {
  const old = from.padStart(to.length, "0").slice(-to.length);
  const offset = (d: number) => `-${d * 5}%`;
  return (
    <span className="inline-flex tabular-nums" aria-label={to}>
      {/* `to` is all digits (checked by Rolling), so splitting per code point is exact. */}
      {/* oxlint-disable-next-line typescript/no-misused-spread */}
      {[...to].map((d, i) => {
        const a = Number(old[i]);
        const b = Number(d);
        // A 20-digit reel (0–9 twice), so every roll moves forward: from a in the first decade to b ahead of it.
        const end = b > a ? b : b + 10;
        return (
          <span key={i} aria-hidden className="roll-col">
            <span className="roll-reel" style={{ "--from": offset(a), "--to": offset(a === b ? a : end), "--i": i } as CSSProperties}>
              {Array.from({ length: 20 }, (_, n) => (
                <span key={n}>{n % 10}</span>
              ))}
            </span>
          </span>
        );
      })}
    </span>
  );
}
