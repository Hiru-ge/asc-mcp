/** 指定がなければ全ツールを読み込む。ツール数を絞りたい場合だけ、ASC_TOOLSETSにカンマ区切りで分野を指定する。 */
export const TOOLSETS = [
  "release",
  "testflight",
  "reviews",
  "analytics",
  "monetization",
  "marketing",
  "game-center",
  "xcode-cloud",
  "webhooks",
  "provisioning",
  "users",
] as const;

export type Toolset = (typeof TOOLSETS)[number];

export function enabledToolsets(value = process.env.ASC_TOOLSETS): Set<Toolset> {
  const names = (value ?? "").split(",").map((name) => name.trim()).filter(Boolean);
  if (names.length === 0 || names.includes("all")) return new Set(TOOLSETS);
  const unknown = names.filter((name) => !(TOOLSETS as readonly string[]).includes(name));
  if (unknown.length > 0) {
    throw new Error(`ASC_TOOLSETSに不明な値があります: ${unknown.join(", ")}。使える値: all, ${TOOLSETS.join(", ")}`);
  }
  return new Set(names as Toolset[]);
}
