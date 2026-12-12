// Some providers return a successful HTTP response with an account error in the body.
type ServicePayload = {
  base_resp?: { status_code?: unknown; status_msg?: unknown };
  error?: { code?: unknown; type?: unknown };
};
export function aiServiceLimit(payload: ServicePayload | null, status?: number) {
  const code = Number(payload?.base_resp?.status_code);
  const error = payload?.error;
  if (status===401 || status===403 || code===1004 || error?.code==="invalid_api_key") return "access";
  if (status===402 || status===429 || code===1002 ||
      [error?.code,error?.type].some(v=>v==="insufficient_quota" || v==="billing_hard_limit_reached" || v==="insufficient_balance") ||
      (code && /insufficient (balance|quota)|余额不足/i.test(String(payload?.base_resp?.status_msg)))) return "quota";
  return undefined;
}
