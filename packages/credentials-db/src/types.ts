export type GCPCredentialPayload = {
  type: 'gcp'
  serviceAccountKeyJson: string
  organizationId: string | null
  projectId: string | null
}

export type GitHubCredentialPayload = {
  type: 'github'
  appId: string
  privateKey: string
  installationId: number
  method: 'private_key' | 'kms'
}

export type CloudflareCredentialPayload = {
  type: 'cloudflare'
  apiToken: string
  accountId: string
}

export type OnePasswordCredentialPayload = {
  type: 'onepassword'
  serviceAccountToken: string
}

export type CredentialPayload =
  | GCPCredentialPayload
  | GitHubCredentialPayload
  | CloudflareCredentialPayload
  | OnePasswordCredentialPayload
