/** Decorative marks always sit next to a visible label. */
const symbols = {
  collection: "M5 18H4a2 2 0 0 1-2-2V5a2 2 0 0 1 2-2h9a2 2 0 0 1 2 2 M10 7h9a2 2 0 0 1 2 2v10a2 2 0 0 1-2 2h-9a2 2 0 0 1-2-2V9a2 2 0 0 1 2-2Z M12 17h5",
  showcase: "M6 3h12v16H6z M2 6v10m20-10v10M9 22h6M12 19v3",
  statistics: "M3 3v17h18M8 15v-4m5 4V5m5 10V8",
  "account-security": "M12 2 4 5v6c0 5 4 9 8 11 4-2 8-6 8-11V5Zm-3 9 2 2 4-4",
  "theme-settings": "M3 5a2 2 0 0 1 2-2h14a2 2 0 0 1 2 2v14a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2ZM3 9h18M10 9v12",
  "data-settings": "M4 6c0-5 16-5 16 0S4 11 4 6v12c0 5 16 5 16 0V6M4 12c0 5 16 5 16 0",
  "ai-settings": "M10 4c.9 5.3 2.7 7.1 8 8-5.3.9-7.1 2.7-8 8-.9-5.3-2.7-7.1-8-8 5.3-.9 7.1-2.7 8-8ZM19 2v5m-2.5-2.5h5M19 17v4m-2-2h4",
  "financial-settings": "M4 7h15a2 2 0 0 1 2 2v10a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2V6a2 2 0 0 1 2-2l12-2v5m4 5h-5a2 2 0 0 0 0 4h5"
};

export function WorkspaceIcon({ name }: { name: keyof typeof symbols }) {
  return <svg className="workspace-icon" aria-hidden="true" width="20" height="20" viewBox="0 0 24 24"
    fill="none" stroke="currentColor" strokeWidth="1.7" strokeLinejoin="round" strokeLinecap="round">
    <path d={symbols[name]} />
  </svg>;
}

export function VaultMark() {
  return <svg className="vault-mark" aria-hidden="true" viewBox="0 0 32 32" width="30" height="30">
    <rect x="3.5" y="5" width="17" height="23" rx="3" transform="rotate(-14 12 16)" fill="var(--teal)" />
    <rect x="10" y="3" width="19" height="26" rx="3.5" fill="var(--ink)" stroke="var(--surface)" strokeWidth="1.6" />
    <path d="m19.5 9 5 7-5 7-5-7Z" fill="var(--surface)" />
  </svg>;
}
