export class HubAppError extends Error {
  constructor(
    public readonly code: string,
    message: string,
    public readonly statusCode: number,
  ) {
    super(message);
    this.name = 'HubAppError';
  }
}

export function createHubError(code: string, message: string, statusCode: number) {
  return { error: { code, message, requestId: 'hub' }, statusCode };
}
