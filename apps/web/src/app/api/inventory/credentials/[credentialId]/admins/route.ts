import { addCredentialAdmin, removeCredentialAdmin } from '@seiton/db'
import { adminErrorResponse } from '@/lib/admin-errors'
import { createUserMembershipRoutes } from '@/lib/user-membership-routes'

const routes = createUserMembershipRoutes({
  paramKey: 'credentialId',
  permission: ['inventory', 'manage_admins'],
  mapError: adminErrorResponse,
  createdKey: 'admin',
  add: ({ targetId, ...rest }) => addCredentialAdmin({ credentialId: targetId, ...rest }),
  remove: ({ targetId, ...rest }) => removeCredentialAdmin({ credentialId: targetId, ...rest }),
})

export const POST = routes.POST
export const DELETE = routes.DELETE
