import { createElement as h } from "react";

// B+ has pixel-aligned cuts at small sizes, including the 30 px header.
const outlines: Record<number, readonly [string, string]> = {
  16: [
    "M4.1 2H11.4L10.2 5H4.8L3.5 11H6.6L7.8 14H1.8L.5 11.6L2 4.1Z",
    "M5.86 6.15H8.72L9.91 9.125L12.76 2H15.7L10.9 14H9Z"
  ],
  20: [
    "M5.1 3L14.44 3L12.84 7L5.86 7L4.54 13L8.28 13L9.88 17L2.32 17L0.6 14.2L2.448 5.8Z",
    "M7.616 8.24L11.376 8.24L12.48 11L15.68 3L19.4 3L13.8 17L11.12 17Z"
  ],
  24: [
    "M6.12 4L17.376 4L15.776 8L7.12 8L5.36 16L10.304 16L11.904 20L2.784 20L0.72 16.8L2.832 7.2Z",
    "M9.12 9.44L13.312 9.44L14.976 13.6L18.816 4L23.28 4L16.88 20L13.344 20Z"
  ],
  30: [
    "M7.65 5L21.72 5L19.72 10L8.9 10L6.7 20L12.88 20L14.88 25L3.48 25L0.9 21L3.54 9Z",
    "M11.4 11.8L16.64 11.8L18.72 17L23.52 5L29.1 5L21.1 25L16.68 25Z"
  ],
  32: [
    "M8.16 5L23.168 5L20.768 11L9.42 11L7.22 21L13.472 21L15.872 27L3.712 27L0.96 22.6L3.864 9.4Z",
    "M12.16 12.92L18.016 12.92L19.968 17.8L25.088 5L31.04 5L22.24 27L17.792 27Z"
  ],
  100: [
    "M25.5 16H72.4L65.6 33H29.74L22.26 67H42.8L49.6 84H11.6L3 70.4L12 29.5Z",
    "M37.6 39H55.6L62.4 56L78.4 16H97L69.8 84H55.6Z"
  ]
};

export function VaultMark({ size = 30 }: { size?: number } = {}) {
  const grid = outlines[size] ? size : 100;
  const [c, v] = outlines[grid];
  return h("svg", { xmlns: "http://www.w3.org/2000/svg", className: "vault-mark", "aria-hidden": true,
    viewBox: `0 0 ${grid} ${grid}`, width: size, height: size },
    h("path", { className: "vault-c", fill: "#13141D", d: c }),
    h("path", { className: "vault-v", fill: "#2446F5", d: v })
  );
}
