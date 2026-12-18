export const HUB_API_LISTEN_BACKLOG = 2048;

export function buildHubListenOptions(port: number) {
  return {
    port,
    host: '0.0.0.0' as const,
    backlog: HUB_API_LISTEN_BACKLOG,
  };
}
