import { addLocationAdmin, removeLocationAdmin } from '@seiton/db'
import { adminErrorResponse } from '@/lib/admin-errors'
import { createUserMembershipRoutes } from '@/lib/user-membership-routes'

const routes = createUserMembershipRoutes({
  paramKey: 'nhiId',
  permission: ['inventory', 'manage_admins'],
  mapError: adminErrorResponse,
  createdKey: 'admin',
  add: ({ targetId, ...rest }) => addLocationAdmin({ locationId: targetId, ...rest }),
  remove: ({ targetId, ...rest }) => removeLocationAdmin({ locationId: targetId, ...rest }),
})

export const POST = routes.POST
export const DELETE = routes.DELETE
