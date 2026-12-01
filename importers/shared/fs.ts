import fs from 'node:fs'
import path from 'node:path'

export function walk(root: string): string[] {
  const out: string[] = []
  const stack = [root]
  while (stack.length) {
    const dir = stack.pop()!
    for (const e of fs.readdirSync(dir, { withFileTypes: true })) {
      const p = path.join(dir, e.name)
      if (e.isDirectory()) stack.push(p)
      else out.push(p)
    }
  }
  return out.sort()
}

export const isDir = (p: string) => fs.existsSync(p) && fs.statSync(p).isDirectory()

/** Acha arquivo pelo nome (case-insensitive) em qualquer subpasta. */
export function findFile(root: string, name: string): string | null {
  if (!isDir(root)) return path.basename(root).toLowerCase() === name.toLowerCase() ? root : null
  return walk(root).find((f) => path.basename(f).toLowerCase() === name.toLowerCase()) ?? null
}
