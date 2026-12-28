import { beforeEach, describe, expect, it } from 'vitest'
import { createId } from '@paralleldrive/cuid2'
import { eq } from 'drizzle-orm'
import {
  addNoteAdmin,
  addNoteCredentials,
  createCredential,
  createNote,
  credentialKeyTypes,
  db,
  deleteNote,
  listNotes,
  noteAdmins,
  noteCredentials,
  organizations,
  removeNoteAdmin,
  removeNoteCredential,
  services,
  updateNote,
  users,
} from '../index'

/** ノートごとの認可と、複数の条件を組み合わせた一覧の絞り込みを、実 DB で確かめる */

async function setup() {
  const [organizationId, adminId, memberId, serviceId, keyTypeId] = Array.from({ length: 5 }, () => createId()) as [
    string, string, string, string, string,
  ]
  await db.insert(organizations).values({ id: organizationId, name: 'itest' })
  await db.insert(users).values([
    { id: adminId, organizationId, email: `${adminId}@example.com`, name: 'admin', role: 'admin' },
    { id: memberId, organizationId, email: `${memberId}@example.com`, name: 'member', role: 'member' },
  ])
  await db.insert(services).values({ id: serviceId, organizationId, name: 'Svc' })
  await db.insert(credentialKeyTypes).values({ id: keyTypeId, serviceId, name: 'API Key' })
  const actor = { actorType: 'user', actorId: adminId } as const
  const newCredential = async () =>
    (await createCredential({
      actor, organizationId, serviceId, keyTypeId, createdByUserId: adminId,
    })).id
  const newNote = async (params: Partial<Parameters<typeof createNote>[0]> & { title: string }) => {
    await createNote({ actor, organizationId, createdByUserId: adminId, ...params })
    const { notes } = await listNotes({ organizationId, status: 'all' })
    return notes.find((note) => note.title === params.title)!.id
  }
  return { organizationId, adminId, memberId, actor, newCredential, newNote }
}

let org: Awaited<ReturnType<typeof setup>>

beforeEach(async () => {
  org = await setup()
})

describe('ノートの管理者でない member', () => {
  it('内容・Credential・管理者のどれも変更できない', async () => {
    const credentialId = await org.newCredential()
    const noteId = await org.newNote({ title: 'Note', credentialIds: [credentialId] })
    const params = {
      noteId,
      organizationId: org.organizationId,
      requesterUserId: org.memberId,
      requesterRole: 'member' as const,
      actor: { actorType: 'user', actorId: org.memberId } as const,
    }
    const forbidden = { code: 'FORBIDDEN' }

    await expect(updateNote({ ...params, updates: { title: 'x' } })).rejects.toMatchObject(forbidden)
    await expect(addNoteCredentials({ ...params, credentialIds: [await org.newCredential()] })).rejects.toMatchObject(forbidden)
    await expect(removeNoteCredential({ ...params, credentialId })).rejects.toMatchObject(forbidden)
    // 自分を管理者に足して権限を得ることもできない
    await expect(addNoteAdmin({ ...params, userId: org.memberId })).rejects.toMatchObject(forbidden)
    await expect(removeNoteAdmin({ ...params, userId: org.adminId })).rejects.toMatchObject(forbidden)

    const admins = await db.select().from(noteAdmins).where(eq(noteAdmins.noteId, noteId))
    expect(admins.map((admin) => admin.userId)).toEqual([org.adminId])
    const links = await db.select().from(noteCredentials).where(eq(noteCredentials.noteId, noteId))
    expect(links.map((link) => link.credentialId)).toEqual([credentialId])
  })

  it('管理者に追加されれば変更でき、同じ人は二重に追加できない', async () => {
    const noteId = await org.newNote({ title: 'Note' })
    const add = () => addNoteAdmin({
      noteId,
      userId: org.memberId,
      organizationId: org.organizationId,
      requesterUserId: org.adminId,
      requesterRole: 'admin',
      actor: org.actor,
    })
    await add()
    await expect(add()).rejects.toMatchObject({ code: 'ALREADY_ADMIN' })

    const { note } = await updateNote({
      noteId,
      organizationId: org.organizationId,
      requesterUserId: org.memberId,
      requesterRole: 'member',
      updates: { title: 'Renamed' },
      actor: { actorType: 'user', actorId: org.memberId },
    })
    expect(note.title).toBe('Renamed')
  })
})

describe('listNotes', () => {
  const titles = async (params: Omit<Parameters<typeof listNotes>[0], 'organizationId'>) =>
    (await listNotes({ organizationId: org.organizationId, ...params })).notes.map((note) => note.title).sort()

  it('複数の条件は、すべてに合うノートだけに絞る', async () => {
    const credentialId = await org.newCredential()
    await org.newNote({ title: 'both', body: 'payment', credentialIds: [credentialId] })
    await org.newNote({ title: 'credential only', credentialIds: [credentialId] })
    await org.newNote({ title: 'keyword only', description: 'payment', category: 'team' })

    expect(await titles({ credentialId })).toEqual(['both', 'credential only'])
    // タイトルだけでなく、説明と本文にも一致する
    expect(await titles({ q: 'PAYMENT' })).toEqual(['both', 'keyword only'])
    expect(await titles({ credentialId, q: 'payment' })).toEqual(['both'])
    expect(await titles({ credentialId, category: 'team' })).toEqual([])
    expect(await titles({ adminUserId: org.memberId })).toEqual([])
  })

  it('検索語の % と _ は、文字どおりに扱う', async () => {
    await org.newNote({ title: '100% done' })
    await org.newNote({ title: 'snake_case' })
    await org.newNote({ title: 'plain' })

    expect(await titles({ q: '%' })).toEqual(['100% done'])
    expect(await titles({ q: '_' })).toEqual(['snake_case'])
  })
})

it('deleteNote は、管理者と Credential の紐付けも消す', async () => {
  const credentialId = await org.newCredential()
  const noteId = await org.newNote({ title: 'Note', credentialIds: [credentialId] })

  await deleteNote({ noteId, organizationId: org.organizationId, actor: org.actor })

  expect(await db.select().from(noteAdmins).where(eq(noteAdmins.noteId, noteId))).toEqual([])
  expect(await db.select().from(noteCredentials).where(eq(noteCredentials.noteId, noteId))).toEqual([])
  expect(await listNotes({ organizationId: org.organizationId, status: 'all' })).toMatchObject({ total: 0 })
})
