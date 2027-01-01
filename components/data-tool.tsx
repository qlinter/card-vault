"use client";

import { useEffect, useRef, type ReactNode } from "react";
import { DisclosureIcon } from "./disclosure-icon";
import { WorkspaceIcon } from "./workspace-icon";

type ToolId = "data-import" | "data-export" | "data-maintenance";
const aliases: Partial<Record<ToolId, string>> = { "data-import": "data-transfer", "data-maintenance": "storage" };

export function DataTool({ id, title, hint, children }: { id: ToolId; title: string; hint: string; children: ReactNode }) {
  const panel = useRef<HTMLDetailsElement>(null);
  useEffect(() => {
    function reveal() {
      const hash = window.location.hash.slice(1);
      if (panel.current && (hash === id || hash === aliases[id])) {
        panel.current.open = true;
        panel.current.scrollIntoView({ block: "nearest" });
      }
    }
    reveal();
    window.addEventListener("hashchange", reveal);
    return () => window.removeEventListener("hashchange", reveal);
  }, [id]);

  return <details ref={panel} className="data-tool" id={id}>
    <summary><WorkspaceIcon name={id} /><strong>{title}</strong><span className="data-tool-hint">{hint}</span><DisclosureIcon expanded={false} /></summary>
    <div className="data-tool-content">{children}</div>
  </details>;
}
