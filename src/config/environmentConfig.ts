export type AppEnvironment = 'production' | 'staging' | 'local';

interface EnvConfig {
  environment: AppEnvironment;
  label: string;
  allowSyntheticDemo: boolean;
  apiBaseUrl: string;
}

let currentEnv: AppEnvironment =
  import.meta.env.VITE_APP_ENV === 'production' ? 'production' : 'local';

export const EnvironmentConfigService = {
  getEnvironment(): AppEnvironment {
    return currentEnv;
  },
  setEnvironment(env: AppEnvironment): void {
    currentEnv = env;
  },
  getConfig(): EnvConfig {
    return {
      environment: currentEnv,
      label: currentEnv === 'production' ? 'Production' : currentEnv === 'staging' ? 'Staging' : 'Local Preview',
      allowSyntheticDemo: currentEnv !== 'production',
      apiBaseUrl: import.meta.env.VITE_API_BASE_URL || '',
    };
  },
};
