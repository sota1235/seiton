export type GCPConfig = {
  projectId: string
  serviceAccountKeyJson: string
}

export function getGCPConfig(): GCPConfig | null {
  const projectId = process.env['GCP_PROJECT_ID']
  const serviceAccountKeyJson = process.env['GCP_SERVICE_ACCOUNT_KEY_JSON']

  if (!projectId || !serviceAccountKeyJson) {
    return null
  }

  return { projectId, serviceAccountKeyJson }
}

export function isGCPIntegrationConfigured(): boolean {
  return getGCPConfig() !== null
}
