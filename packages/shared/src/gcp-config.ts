export type GCPConfig = {
  organizationId: string | null
  projectId: string | null
  serviceAccountKeyJson: string
}

export function isValidServiceAccountKeyJson(json: string): boolean {
  try {
    const parsed = JSON.parse(json) as Record<string, unknown>
    if (typeof parsed !== 'object' || parsed === null) return false
    if (typeof parsed['client_email'] !== 'string' || !parsed['client_email']) return false
    if (typeof parsed['private_key'] !== 'string' || !parsed['private_key']) return false
    return true
  } catch {
    return false
  }
}

// Google Cloud Organization ID は数値のみ
const GCP_ORGANIZATION_ID_PATTERN = /^\d+$/

// Google Cloud Project ID は英小文字・数字・ハイフンで 6〜30 文字
const GCP_PROJECT_ID_PATTERN = /^[a-z][a-z0-9-]{4,28}[a-z0-9]$/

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

  if (!isValidServiceAccountKeyJson(serviceAccountKeyJson)) {
    console.warn('[gcp-config] GCP_SERVICE_ACCOUNT_KEY_JSON is not valid JSON or missing required fields (client_email, private_key)')
    return null
  }

  if (organizationId && !GCP_ORGANIZATION_ID_PATTERN.test(organizationId)) {
    console.warn(`[gcp-config] GCP_ORGANIZATION_ID has invalid format (expected numeric): ${organizationId}`)
    return null
  }

  if (projectId && !GCP_PROJECT_ID_PATTERN.test(projectId)) {
    console.warn(`[gcp-config] GCP_PROJECT_ID has invalid format: ${projectId}`)
    return null
  }

  return { organizationId, projectId, serviceAccountKeyJson }
}

export function isGCPIntegrationConfigured(): boolean {
  return getGCPConfig() !== null
}
