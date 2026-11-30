export interface StatusResponse {
  provider: string | null;
  model: string;
  temperature: number;
  uptime_seconds: number;
  gateway_port: number;
  locale: string;
  memory_backend: string;
  paired: boolean;
  channels: Record<string, boolean>;
  health: HealthSnapshot;
}

export interface HealthSnapshot {
  pid: number;
  updated_at: string;
  uptime_seconds: number;
  components: Record<string, ComponentHealth>;
}

export interface ComponentHealth {
  status: string;
  updated_at: string;
  last_ok: string | null;
  last_error: string | null;
  restart_count: number;
}

export interface CostSummary {
  session_cost_usd: number;
  daily_cost_usd: number;
  monthly_cost_usd: number;
  total_tokens: number;
  request_count: number;
  by_model: Record<string, ModelStats>;
}

export interface ModelStats {
  model: string;
  cost_usd: number;
  total_tokens: number;
  request_count: number;
}

export interface TokenTimelinePoint {
  ts_ms: number;
  tokens: number;
}

export interface CostConfigSummary {
  enabled: boolean;
  daily_limit_usd: number;
  monthly_limit_usd: number;
  warn_at_percent: number;
  allow_override: boolean;
}

export interface ModelPricingOverride {
  input: number;
  output: number;
}

export interface ModelCatalogEntry {
  provider: string;
  id: string;
  name: string;
  released: string;
  recommended: boolean;
  aliases: string[];
  input_price_per_million: number | null;
  output_price_per_million: number | null;
  sources: string[];
  verified: string;
}

export interface ModelsPricingResponse {
  cost_config: CostConfigSummary;
  overrides: Record<string, ModelPricingOverride>;
  models: ModelCatalogEntry[];
}
