import { handleRadar } from "@/lib/api/radar";
import { handleRegime } from "@/lib/api/regime";
import { radarResponseSchema, regimeResponseSchema, type RadarResponse, type RegimeResponse } from "@/lib/radar/schema";
import { fixtureDeps } from "./api-deps";

/** The real server response for a registry token, built from recorded CMC fixtures and parsed with the browser schema. */
export async function radarFixture(symbol: "WETH" | "KOODOG"): Promise<RadarResponse> {
  const response = await handleRadar(new Request(`http://localhost/api/radar?token=${symbol}`), fixtureDeps());
  return radarResponseSchema.parse(await response.json());
}

export async function regimeFixture(): Promise<RegimeResponse> {
  const response = await handleRegime(new Request("http://localhost/api/regime"), fixtureDeps());
  return regimeResponseSchema.parse(await response.json());
}
