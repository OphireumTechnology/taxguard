export type AppEnvironment = 'development' | 'staging' | 'production' | 'test';

let overriddenEnv: AppEnvironment | null = null;

export const EnvironmentConfigService = {
  getEnvironment(): AppEnvironment {
    if (overriddenEnv) return overriddenEnv;
    const raw =
      (typeof import.meta !== 'undefined' && import.meta.env?.VITE_APP_ENV) ||
      (typeof import.meta !== 'undefined' && import.meta.env?.MODE) ||
      'development';
    if (raw === 'production' || raw === 'staging' || raw === 'test') return raw;
    return 'development';
  },
  setEnvironment(env: AppEnvironment): void {
    overriddenEnv = env;
  },
  getConfig() {
    const environment = this.getEnvironment();
    return {
      environment,
      isProduction: environment === 'production',
      isDevelopment: environment === 'development',
      apiBaseUrl: this.getApiBaseUrl(),
      allowDemoData: false,
      allowEnvironmentSwitching: environment !== 'production',
    };
  },
  isProduction(): boolean {
    return this.getEnvironment() === 'production';
  },
  isDevelopment(): boolean {
    return this.getEnvironment() === 'development';
  },
  getApiBaseUrl(): string {
    return (typeof import.meta !== 'undefined' && import.meta.env?.VITE_API_BASE_URL) || '';
  },
};
