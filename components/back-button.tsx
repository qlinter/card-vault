"use client";

import type { MouseEvent } from "react";
import { previousNavigation } from "@/lib/navigation-history";
import { currentNavigationTrail } from "./navigation-history";
import { BackIcon } from "./page-heading";
import { UiText } from "./ui-text";

export function BackButton({ returnTo, className = "btn btn-secondary" }: { returnTo?: string; className?: string }) {
  function handleClick(event: MouseEvent<HTMLAnchorElement>) {
    if (event.defaultPrevented || event.button !== 0 || event.altKey || event.ctrlKey ||
        event.metaKey || event.shiftKey || window.history.length < 2) return;
    const trail = currentNavigationTrail();
    if (!trail) return;
    const previous = previousNavigation(trail, location.href, location.origin, returnTo);
    // A normal link remains usable when history is missing or refers to a
    // different scope. Traversal restores loaded rows, selection and scroll.
    if (!previous) return;
    event.preventDefault();
    window.history.go(previous.delta);
  }

  return (
    <a href={returnTo ?? "/"} className={className} onClick={handleClick}><BackIcon /><UiText text={"返回上一页"} /></a>
  );
}
