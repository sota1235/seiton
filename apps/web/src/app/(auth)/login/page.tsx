import { ErrorBanner } from '@/components/error-banner'
import { BrandIcon } from '@/components/icons/brand-icon'
import { Button } from '@/components/ui/button'
import { signIn } from '@/lib/auth'
import { loginRedirectTarget } from '@/lib/login-redirect'

function errorMessage(error: string | string[] | undefined): string | null {
  if (!error) return null
  return error === 'NoOrganization'
    ? 'このアカウントで入れる組織がありません。組織の管理者に招待を依頼してください。'
    : 'ログインできませんでした。時間をおいてもう一度お試しください。'
}

export default async function LoginPage({
  searchParams,
}: {
  searchParams: Promise<{ callbackUrl?: string | string[]; error?: string | string[] }>
}) {
  const { callbackUrl, error } = await searchParams
  const redirectTo = loginRedirectTarget(callbackUrl)
  const message = errorMessage(error)

  return (
    <div className="min-h-screen flex items-center justify-center bg-page">
      <div className="max-w-sm w-full space-y-8 p-8">
        <div className="text-center">
          <BrandIcon size={112} className="mx-auto mb-6" />
          <h1 className="text-4xl font-bold tracking-tight">seiton</h1>
          <p className="mt-3 text-sm text-muted-foreground">
            Non-Human Identity ライフサイクル管理プラットフォーム
          </p>
        </div>

        {message && <ErrorBanner message={message} />}

        <form
          action={async () => {
            'use server'
            await signIn('google', { redirectTo })
          }}
        >
          <Button type="submit" icon={<GoogleIcon />} className="h-12 w-full gap-3 text-foreground">
            Google でサインイン
          </Button>
        </form>
      </div>
    </div>
  )
}

function GoogleIcon() {
  return (
    <svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 24 24" aria-hidden="true">
      <path
        d="M22.56 12.25c0-.78-.07-1.53-.2-2.25H12v4.26h5.92c-.26 1.37-1.04 2.53-2.21 3.31v2.77h3.57c2.08-1.92 3.28-4.74 3.28-8.09z"
        fill="#4285F4"
      />
      <path
        d="M12 23c2.97 0 5.46-.98 7.28-2.66l-3.57-2.77c-.98.66-2.23 1.06-3.71 1.06-2.86 0-5.29-1.93-6.16-4.53H2.18v2.84C3.99 20.53 7.7 23 12 23z"
        fill="#34A853"
      />
      <path
        d="M5.84 14.09c-.22-.66-.35-1.36-.35-2.09s.13-1.43.35-2.09V7.07H2.18C1.43 8.55 1 10.22 1 12s.43 3.45 1.18 4.93l2.85-2.22.81-.62z"
        fill="#FBBC05"
      />
      <path
        d="M12 5.38c1.62 0 3.06.56 4.21 1.64l3.15-3.15C17.45 2.09 14.97 1 12 1 7.7 1 3.99 3.47 2.18 7.07l3.66 2.84c.87-2.6 3.3-4.53 6.16-4.53z"
        fill="#EA4335"
      />
    </svg>
  )
}
