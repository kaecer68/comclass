export interface OidcProvider {
  getAuthorizationUrl(state: string, redirectUri: string): Promise<string>;
  exchangeCode(code: string, redirectUri: string): Promise<{ subject: string; email: string }>;
}
