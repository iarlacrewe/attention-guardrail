export function chromeVersionName(base: string): string {
  return "v" + base.replace(/\.0$/, "");
}

export function chromeCandidateVersion(base: string, build: string): string {
  if (!/^\d+\.\d+\.\d+$/.test(base) || base.split(".").some((part) => String(Number(part)) !== part || Number(part) > 65535)) {
    throw new Error("Chrome's base version must contain three integers from 0 to 65535");
  }
  if (!/^[1-9]\d*$/.test(build) || Number(build) > 65535) throw new Error("Chrome's build number must be from 1 to 65535");
  return `${base}.${build}`;
}
