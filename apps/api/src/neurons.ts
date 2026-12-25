import type { Bindings, Runtime } from "./env";

const KEEP = 30_000;
/** Workers AI의 하루 무료 한도. UTC 자정에 초기화된다 */
export const FREE_NEURONS = 10_000;
const query = `query($account:String!,$date:Date!){viewer{accounts(filter:{accountTag:$account}){aiInferenceAdaptiveGroups(filter:{date:$date},limit:1){sum{totalNeurons}}}}}`;
type Answer = {
  errors?: unknown[] | null;
  data?: { viewer?: { accounts?: { aiInferenceAdaptiveGroups?: { sum?: { totalNeurons?: number } }[] }[] } };
};

/** Cloudflare 계정 전체가 오늘 쓴 Neurons. 토큰이 없거나 조회하지 못하면 null */
export function accountNeurons(runtime: Runtime) {
  let kept: { until: number; date: string; used: Promise<number | null> } | undefined;
  async function read(token: string, account: string, date: string): Promise<number | null> {
    try {
      const response = await runtime.transport(
        new Request("https://api.cloudflare.com/client/v4/graphql", {
          method: "POST",
          headers: { Authorization: "Bearer " + token, "Content-Type": "application/json" },
          body: JSON.stringify({ query, variables: { account, date } }),
          signal: AbortSignal.timeout(5000),
        }),
      );
      if (!response.ok) return null;
      const { errors, data } = (await response.json()) as Answer;
      const groups = data?.viewer?.accounts?.[0]?.aiInferenceAdaptiveGroups;
      if (errors?.length || !groups) return null;
      // 오늘 아직 쓰지 않았으면 묶음이 없다.
      const used = groups.length ? groups[0]?.sum?.totalNeurons : 0;
      return typeof used === "number" && Number.isFinite(used) && used >= 0 ? used : null;
    } catch {
      return null;
    }
  }
  return async ({ CF_ANALYTICS_TOKEN: token, CF_ACCOUNT_ID: account }: Bindings) => {
    if (!token || !account) return null;
    const now = runtime.now();
    const date = new Date(now).toISOString().slice(0, 10);
    // 화면을 열거나 질문할 때마다 부르므로 잠시 같은 값을 쓴다.
    if (!kept || kept.date !== date || kept.until <= now)
      kept = { until: now + KEEP, date, used: read(token, account, date) };
    return kept.used;
  };
}
