// Retain one undo snapshot. Never replace live entries before the snapshot is durable.
export function replaceLocal(keys: string[], values: (string | null)[], snapshot: string) {
  const before = keys.map(k => localStorage.getItem(k));
  const undo = JSON.stringify(before);
  const write = (key: string, v: string | null) => {
    if (v === null) localStorage.removeItem(key);
    else localStorage.setItem(key, v);
    if (localStorage.getItem(key) !== v) throw Error("存储校验失败");
  };
  if (values.length !== keys.length) throw Error("备份缺少字段");
  write(snapshot, undo);
  try {
    keys.forEach((k, i) => write(k, values[i]));
  } catch {
    keys.forEach((k, i) => { if (localStorage.getItem(k) !== before[i]) write(k, before[i]); });
    throw Error("存储空间不足或不可用，恢复未完成");
  }
}
