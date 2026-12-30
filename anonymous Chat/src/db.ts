import {openDB, type DBSchema} from 'idb'
import type {Conversation, Message} from './types'

interface Schema extends DBSchema {
  convs: {key: string; value: Conversation}
  msgs: {key: string; value: Message; indexes: {conv: string}}
  files: {key: string; value: Blob}
  kv: {key: string; value: unknown}
}

const open = openDB<Schema>('anonymous-chat', 1, {
  upgrade(db) {
    db.createObjectStore('convs', {keyPath: 'id'})
    db.createObjectStore('msgs', {keyPath: 'id'}).createIndex('conv', 'convId')
    db.createObjectStore('files')
    db.createObjectStore('kv')
  }
})

export const db = {
  convs: async () => (await open).getAll('convs'),
  putConv: async (conv: Conversation) => (await open).put('convs', conv),
  msgs: async () => (await open).getAll('msgs'),
  putMsg: async (msg: Message) => (await open).put('msgs', msg),
  getFile: async (id: string) => (await open).get('files', id),
  putFile: async (id: string, blob: Blob) => (await open).put('files', blob, id),
  deleteFile: async (id: string) => (await open).delete('files', id),
  get: async <T>(key: string) => (await open).get('kv', key) as Promise<T | undefined>,
  set: async (key: string, value: unknown) => (await open).put('kv', value, key),

  deleteMsg: async (id: string) => {
    const tx = (await open).transaction(['msgs', 'files'], 'readwrite')
    tx.objectStore('msgs').delete(id)
    tx.objectStore('files').delete(id)
    await tx.done
  },

  deleteConv: async (id: string) => {
    const tx = (await open).transaction(['convs', 'msgs', 'files'], 'readwrite')
    const keys = await tx.objectStore('msgs').index('conv').getAllKeys(id)
    for (const key of keys) {
      tx.objectStore('msgs').delete(key)
      tx.objectStore('files').delete(key)
    }
    tx.objectStore('convs').delete(id)
    await tx.done
  }
}
