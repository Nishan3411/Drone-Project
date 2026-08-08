export interface BatteryEstimate {
  totalMin: number;
  rthMin: number;
  reserve: number;
  safe: boolean;
  status: "SAFE TO CONTINUE" | "RETURN TO HOME";
}

export function calculateBatteryEstimate(battery: number, distanceHomeKm: number): BatteryEstimate {
  const totalMin = battery * 0.31;
  const rthMin = 2.4 + distanceHomeKm * 3.4;
  const reserve = Math.max(totalMin - rthMin, 0);
  const safe = reserve > 4;
  return { totalMin, rthMin, reserve, safe, status: safe ? "SAFE TO CONTINUE" : "RETURN TO HOME" };
}
