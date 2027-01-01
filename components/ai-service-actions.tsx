import type { ReactNode } from "react";
import { UiText } from "./ui-text";

type Props = {
  onTest: () => void;
  onModels: () => void;
  testing: boolean;
  loading: boolean;
  canTest: boolean;
  canLoad: boolean;
  showModels?: boolean;
  children: ReactNode;
};

export function AiServiceActions({ onTest, onModels, testing, loading, canTest, canLoad, showModels = true, children }: Props) {
  return <div className="ai-actions">
    <button type="button" className="btn btn-secondary" disabled={testing || !canTest} onClick={onTest}>
      <UiText text={testing ? "测试中..." : "测试连接"} />
    </button>
    {showModels && <button type="button" className="btn btn-secondary" disabled={loading || !canLoad} onClick={onModels}>
      <UiText text={loading ? "读取中..." : "读取模型"} />
    </button>}
    {children}
  </div>;
}
