import type { Revenue } from "@memoa/core";

export const meso = (value: number) => `${value.toLocaleString("ko-KR")} 메소`;

export const revenueNotes = (revenue: Revenue): string =>
  [
    revenue.unknown > 0 && `가격 미확인 ${revenue.unknown}마리 제외`,
    revenue.reference > 0 && `참고가 ${revenue.reference}마리 포함`,
  ].filter(Boolean).join(" · ");
