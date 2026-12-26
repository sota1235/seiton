import { addTeamMember, removeTeamMember } from '@seiton/db'
import { teamErrorResponse } from '@/lib/team-errors'
import { createUserMembershipRoutes } from '@/lib/user-membership-routes'

const routes = createUserMembershipRoutes({
  paramKey: 'teamId',
  permission: ['team', 'manage_members'],
  mapError: teamErrorResponse,
  createdKey: 'member',
  add: ({ targetId, ...rest }) => addTeamMember({ teamId: targetId, ...rest, actorType: 'user' }),
  remove: ({ targetId, ...rest }) => removeTeamMember({ teamId: targetId, ...rest, actorType: 'user' }),
})

export const POST = routes.POST
export const DELETE = routes.DELETE
