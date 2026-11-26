import type { GlobalConfig } from 'payload'
import { adminOnly } from '../lib/access'

/**
 * Feature switches live in the database so candidate code can be merged ahead of release.
 * Reads are admin-only; server code uses the Local API with overrideAccess.
 */
export const FeatureFlags: GlobalConfig = {
  slug: 'feature-flags',
  label: { zh: '功能开关', en: 'Feature flags' },
  access: { read: adminOnly, update: adminOnly },
  admin: {
    group: { zh: '站点设置', en: 'Site settings' },
    description: { zh: '服务端读取；缺少对应 key 时按关闭处理。', en: 'Read on the server; a missing key is treated as off.' },
  },
  hooks: {
    beforeValidate: [({ data }) => {
      const keys = ((data?.flags || []) as { key?: string | null }[]).map(row => row.key?.trim()).filter((key): key is string => Boolean(key))
      const duplicate = keys.find((key, index) => keys.indexOf(key) !== index)
      if (duplicate) throw new Error(`功能开关 key 重复：${duplicate}`)
      return data
    }],
  },
  fields: [
    {
      name: 'flags',
      type: 'array',
      label: { zh: '开关列表', en: 'Flags' },
      labels: { singular: { zh: '开关', en: 'Flag' }, plural: { zh: '开关', en: 'Flags' } },
      fields: [
        {
          name: 'key',
          type: 'text',
          required: true,
          label: { zh: '标识', en: 'Key' },
          admin: { description: { zh: '代码中引用的标识，例如 new-gallery。', en: 'Referenced in code, for example new-gallery.' } },
          validate: (value: string | null | undefined) => !value || /^[a-z0-9][a-z0-9-]*$/.test(value) || '只能使用小写字母、数字和连字符。',
        },
        { name: 'label', type: 'text', label: { zh: '名称', en: 'Label' } },
        { name: 'note', type: 'text', label: { zh: '说明', en: 'Note' } },
        { name: 'production', type: 'checkbox', defaultValue: false, label: { zh: '正式站开启', en: 'On in production' } },
        { name: 'beta', type: 'checkbox', defaultValue: true, label: { zh: 'Beta 开启', en: 'On in Beta' } },
      ],
    },
  ],
}
