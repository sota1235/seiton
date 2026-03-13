export type GCPConfig = {
  organizationId: string | null
  projectId: string | null
  serviceAccountKeyJson: string
}

export function getGCPConfig(): GCPConfig | null {
  const organizationId = process.env['GCP_ORGANIZATION_ID'] ?? null
  const projectId = process.env['GCP_PROJECT_ID'] ?? null
  const serviceAccountKeyJson = process.env['GCP_SERVICE_ACCOUNT_KEY_JSON']

  if (!serviceAccountKeyJson) {
    return null
  }

  if (!organizationId && !projectId) {
    return null
  }

  return { organizationId, projectId, serviceAccountKeyJson }
}

export function isGCPIntegrationConfigured(): boolean {
  return getGCPConfig() !== null
}
