type HostAppLike = {
  getHostCapabilities?: () => unknown;
};

export function hostSupportsToolCalls(app: HostAppLike | null | undefined): boolean {
  const caps = app?.getHostCapabilities?.();
  if (!caps || typeof caps !== "object") return false;
  return "tools" in caps;
}

