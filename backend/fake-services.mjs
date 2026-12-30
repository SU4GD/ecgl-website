// Pretend Amazon services, for the tests only. Nothing here reaches the internet.
import { services } from './index.mjs';
export const table = new Map(), files = new Map();
const key = (k) => `${k.pk}|${k.sk}`;
export function install({ uploadBase = 'https://upload.example/' } = {}) {
  services.ddb = { async send(c) {
    const i = c.input;
    switch (c.constructor.name) {
      case 'GetCommand': return { Item: structuredClone(table.get(key(i.Key))) };
      case 'DeleteCommand': table.delete(key(i.Key)); return {};
      case 'UpdateCommand': { if (i.UpdateExpression.includes('ADD tries')) { const r = table.get(key(i.Key)) || { ...i.Key, tries: 0 }; r.tries++; table.set(key(i.Key), r); return { Attributes: { ...r } }; }
        const r = table.get(key(i.Key)); r.fails = /fails = :one/.test(i.UpdateExpression) ? 1 : (r.fails || 0) + 1; r.resetAt = i.ExpressionAttributeValues[':r']; return {}; }
      case 'QueryCommand': return { Items: [...table.values()].filter((x) => x.pk === i.ExpressionAttributeValues[':pk'] && x.sk.startsWith(i.ExpressionAttributeValues[':sk'])).map((x) => structuredClone(x)) };
      case 'PutCommand': {
        const old = table.get(key(i.Item));
        const bad = i.ConditionExpression === 'attribute_not_exists(pk)' ? old : i.ConditionExpression && old?.version !== i.ExpressionAttributeValues[':v'];
        if (bad) throw Object.assign(new Error('no'), { name: 'ConditionalCheckFailedException' });
        table.set(key(i.Item), structuredClone(i.Item)); return {};
      }
    }
    throw new Error('Unexpected ' + c.constructor.name);
  } };
  services.s3 = { async send(c) {
    const { Key, Body, ContentType } = c.input;
    if (c.constructor.name === 'PutObjectCommand') { files.set(Key, { body: Buffer.from(Body), type: ContentType }); return {}; }
    if (c.constructor.name === 'DeleteObjectCommand') { files.delete(Key); return {}; }
    const f = files.get(Key); if (!f) throw new Error('AccessDenied');
    return { ContentRange: `bytes 0-4/${f.body.length}`, ContentType: f.type, Body: { transformToByteArray: async () => f.body.subarray(0, 5) } };
  } };
  services.sign = async (_, c) => uploadBase + c.input.Key;
}
