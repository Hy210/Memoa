export const fmt = (n: number) => n.toLocaleString("ko-KR", { maximumFractionDigits: 2 });
export const money = (n: number) => (n >= 1e8 ? fmt(n / 1e8) + "억" : fmt(n / 1e4) + "만");
