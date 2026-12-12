import type { ComponentProps } from "react";
import { normalizeCardImageRotation } from "@/lib/card-image-rotation";

type Props = Pick<ComponentProps<"img">, "loading" | "fetchPriority" | "decoding"> & {
  src: string;
  alt: string;
  rotation: number;
};

/** Swap the frame axes before rotating so all four edges remain visible. */
export function FittedCardImage({ rotation, alt, ...image }: Props) {
  const angle = normalizeCardImageRotation(rotation);
  return (
    <div className="fitted-card-frame">
      <img {...image} alt={alt} className={angle % 180 ? "quarter-turn" : undefined}
        style={{ transform: `translate(-50%, -50%) rotate(${angle}deg)` }} />
    </div>
  );
}
