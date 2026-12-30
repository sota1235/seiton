import { and, count, eq, gt, isNull, notExists } from 'drizzle-orm'
import { alias } from 'drizzle-orm/pg-core'
import { db } from '../index'
import type { NonSystemActor } from '../actor'
import { createAuditLog } from '../audit-log-helper'
import { AUDIT_ACTIONS, RESOURCE_TYPES } from '../audit-log-constants'
import { auditLogs } from '../schema/audit-logs'
import { identityLocations } from '../schema/identity-locations'
import { inputRequests } from '../schema/input-requests'
import { locationTypes } from '../schema/location-types'
import { nhiLinks } from '../schema/nhi-links'
import { services } from '../schema/services'
import { users } from '../schema/users'

type Tx = Parameters<Parameters<typeof db.transaction>[0]>[0]

/** 依頼も回答も、誰がしたかが分かる操作だけを受け付ける */
type RequestActor = NonSystemActor & { actorId: string }

/** 1 人が 1 時間に送れる依頼の数（転送を含む）。相手に DM が大量に届くのを防ぐ */
export const INPUT_REQUESTS_PER_HOUR = 30

export class InputRequestError extends Error {
  constructor(
    message: string,
    public readonly code: 'LOCATION_NOT_FOUND' | 'ALREADY_LINKED' | 'TARGET_NOT_A_MEMBER' | 'REQUEST_NOT_CURRENT' | 'TOO_MANY_REQUESTS',
  ) {
    super(message)
    this.name = 'InputRequestError'
  }
}

/** 依頼の DM に載せる内容 */
export type InputRequestMessage = {
  locationId: string
  /** 任意の表示名。未設定なら null */
  locationName: string | null
  identifier: string
  path: string
  serviceName: string
  typeName: string
  requesterName: string
}

export type InputRequestSummary = {
  locationId: string
  requestedToName: string
  status: 'waiting' | 'declined'
  requestedAt: Date
}

/** 未紐付けの Location への依頼。紐付いたものは対応が済んでいるため返さない */
export async function listInputRequests(organizationId: string): Promise<InputRequestSummary[]> {
  return db
    .select({
      locationId: inputRequests.locationId,
      requestedToName: users.name,
      status: inputRequests.status,
      requestedAt: inputRequests.requestedAt,
    })
    .from(inputRequests)
    .innerJoin(users, eq(inputRequests.requestedTo, users.id))
    .where(and(
      eq(inputRequests.organizationId, organizationId),
      notExists(
        db.select({ id: nhiLinks.id }).from(nhiLinks).where(eq(nhiLinks.locationId, inputRequests.locationId)),
      ),
    ))
}

/** 依頼できる状態かを確かめ、同時の依頼・回答と競合しないよう Location をロックする */
async function lockUnlinkedLocation(tx: Tx, organizationId: string, locationId: string) {
  const [location] = await tx
    .select({
      locationName: identityLocations.name,
      identifier: identityLocations.identifier,
      path: identityLocations.path,
      serviceName: services.name,
      typeName: locationTypes.name,
    })
    .from(identityLocations)
    .innerJoin(services, eq(identityLocations.serviceId, services.id))
    .innerJoin(locationTypes, eq(identityLocations.typeId, locationTypes.id))
    .where(and(
      eq(identityLocations.id, locationId),
      eq(identityLocations.organizationId, organizationId),
      isNull(identityLocations.archivedAt),
    ))
    .for('no key update', { of: identityLocations })
  if (!location) throw new InputRequestError('Location が見つかりません', 'LOCATION_NOT_FOUND')

  const links = await tx
    .select({ id: nhiLinks.id })
    .from(nhiLinks)
    .where(eq(nhiLinks.locationId, locationId))
    .limit(1)
  if (links.length > 0) {
    throw new InputRequestError('この Location には、すでに Credential が紐付いています', 'ALREADY_LINKED')
  }
  return location
}

/**
 * 送った数は監査ログで数える。`input_requests` には Location ごとの今の依頼しかなく、送り直しが数えられないため。
 * 同時に送ると少し超えることがあるが、大量の送信を止めるのが目的なので、ロックはしない
 */
export async function assertCanSendInputRequest(
  organizationId: string,
  userId: string,
  executor: Tx | typeof db = db,
): Promise<void> {
  const [row] = await executor
    .select({ sent: count() })
    .from(auditLogs)
    .where(and(
      eq(auditLogs.organizationId, organizationId),
      gt(auditLogs.createdAt, new Date(Date.now() - 60 * 60 * 1000)),
      eq(auditLogs.action, AUDIT_ACTIONS.INPUT_REQUEST_SEND),
      eq(auditLogs.actorId, userId),
    ))
  if (row!.sent >= INPUT_REQUESTS_PER_HOUR) {
    throw new InputRequestError(
      `1 時間に依頼できるのは ${INPUT_REQUESTS_PER_HOUR} 件までです。時間をおいてやり直してください`,
      'TOO_MANY_REQUESTS',
    )
  }
}

/** 操作した人が、今の依頼の宛先かを確かめる。転送した後や回答した後の古い DM からは操作させない */
async function findCurrentRequest(tx: Tx, organizationId: string, locationId: string, userId: string) {
  const [request] = await tx
    .select()
    .from(inputRequests)
    .where(and(
      eq(inputRequests.locationId, locationId),
      eq(inputRequests.organizationId, organizationId),
      eq(inputRequests.requestedTo, userId),
      eq(inputRequests.status, 'waiting'),
    ))
  if (!request) throw new InputRequestError('この依頼は終わっています', 'REQUEST_NOT_CURRENT')
  return request
}

/**
 * Location の情報の入力を依頼する。すでに依頼していれば、宛先を置き換える。
 *
 * `send` で DM を送り、失敗したら記録も残さない。送れていないのに「依頼中」と見せないため、
 * トランザクションの中で送る。`send` は短い時間で諦めること
 */
export async function sendInputRequest(params: {
  organizationId: string
  locationId: string
  /** 依頼する相手 */
  requestedTo: string
  actor: RequestActor
  /** 依頼された人が、ほかの人に転送する。最初に依頼した人は変えない */
  isForward?: boolean
  send: (message: InputRequestMessage) => Promise<void>
}): Promise<InputRequestSummary> {
  const { organizationId, locationId, requestedTo, actor } = params

  return db.transaction(async (tx) => {
    const location = await lockUnlinkedLocation(tx, organizationId, locationId)
    const requestedBy = params.isForward
      ? (await findCurrentRequest(tx, organizationId, locationId, actor.actorId)).requestedBy
      : actor.actorId

    const findMember = async (userId: string) => {
      const [member] = await tx
        .select({ name: users.name })
        .from(users)
        .where(and(eq(users.id, userId), eq(users.organizationId, organizationId), isNull(users.removedAt)))
      return member
    }
    const target = await findMember(requestedTo)
    if (!target) {
      throw new InputRequestError('選んだ人は、この組織のメンバーではありません', 'TARGET_NOT_A_MEMBER')
    }
    await assertCanSendInputRequest(organizationId, actor.actorId, tx)
    // DM には、相手に直接送る人（転送なら転送した人）の名前を載せる
    const sender = await findMember(actor.actorId)

    const values = { requestedBy, requestedTo, status: 'waiting' as const, requestedAt: new Date() }
    await tx
      .insert(inputRequests)
      .values({ locationId, organizationId, ...values })
      .onConflictDoUpdate({ target: inputRequests.locationId, set: values })
    await createAuditLog({
      organizationId,
      actor,
      action: AUDIT_ACTIONS.INPUT_REQUEST_SEND,
      resourceType: RESOURCE_TYPES.IDENTITY_LOCATION,
      resourceId: locationId,
      after: { requestedTo },
    }, tx)

    await params.send({ locationId, ...location, requesterName: sender?.name ?? '' })

    return { locationId, requestedToName: target.name, status: values.status, requestedAt: values.requestedAt }
  })
}

/** 依頼された人が「わからない」と答える。知らせる相手（最初に依頼した人）を返す */
export async function declineInputRequest(params: {
  organizationId: string
  locationId: string
  actor: RequestActor
}): Promise<{
  identifier: string
  declinedByName: string
  /** 組織から外れていれば null */
  requesterEmail: string | null
}> {
  const { organizationId, locationId, actor } = params

  return db.transaction(async (tx) => {
    const { identifier } = await lockUnlinkedLocation(tx, organizationId, locationId)
    await findCurrentRequest(tx, organizationId, locationId, actor.actorId)

    await tx
      .update(inputRequests)
      .set({ status: 'declined' })
      .where(and(eq(inputRequests.locationId, locationId), eq(inputRequests.organizationId, organizationId)))
    await createAuditLog({
      organizationId,
      actor,
      action: AUDIT_ACTIONS.INPUT_REQUEST_DECLINE,
      resourceType: RESOURCE_TYPES.IDENTITY_LOCATION,
      resourceId: locationId,
    }, tx)

    const requester = alias(users, 'requester')
    const [people] = await tx
      .select({ declinedByName: users.name, requesterEmail: requester.email, requesterRemovedAt: requester.removedAt })
      .from(inputRequests)
      .innerJoin(users, eq(inputRequests.requestedTo, users.id))
      .innerJoin(requester, eq(inputRequests.requestedBy, requester.id))
      .where(and(eq(inputRequests.locationId, locationId), eq(inputRequests.organizationId, organizationId)))
    return {
      identifier,
      declinedByName: people!.declinedByName,
      requesterEmail: people!.requesterRemovedAt ? null : people!.requesterEmail,
    }
  })
}
