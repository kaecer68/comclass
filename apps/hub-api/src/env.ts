import { HubEnvSchema, parseHubEnv } from '@comclass/contracts';

export { HubEnvSchema as EnvSchema, HubEnvSchema };

export function readHubEnv(source: Record<string, string | undefined> = process.env) {
  return parseHubEnv(source);
}
