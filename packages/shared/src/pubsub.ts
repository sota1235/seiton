export const PUBSUB_TOPICS = {
  NHI_DETECTED: 'nhi-detected',
  RISK_FLAGGED: 'risk-flagged',
  ENRICHMENT_COMPLETED: 'enrichment-completed',
} as const

export type NhiDetectedMessage = {
  organizationId: string
  integrationId: string
  locationIds: string[]
  action: 'scan_completed'
}

export type RiskFlaggedMessage = {
  organizationId: string
  riskId: string
  inboxItemId: string
  locationId: string
  substanceId: string | null
  policyName: string
  policyDescription: string | null
  severity: 'critical' | 'high' | 'medium' | 'low'
}

export type EnrichmentCompletedMessage = {
  organizationId: string
  substanceId: string
  locationIds: string[]
}
