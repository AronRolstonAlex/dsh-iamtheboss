import { register } from 'node:module';

const loaderCode = `
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { pathToFileURL } from 'node:url';

const dshHome = process.env.DSH_HOME || path.join(os.homedir(), '.dsh');
const nodeLibBase = path.resolve(path.dirname(process.execPath), '..', 'lib', 'node_modules');
const BASES = [
  path.join(dshHome, 'profiles', 'web', 'node_modules'),
  path.join(nodeLibBase, '@deepseek-ai', 'dsh', 'node_modules'),
  path.join(nodeLibBase, 'node_modules'),
];

export async function resolve(specifier, context, nextResolve) {
  if (specifier.startsWith('@deepseek-ai/') || specifier === 'zod') {
    for (const base of BASES) {
      const candidate = path.join(base, specifier);
      if (fs.existsSync(candidate)) {
        const pkgJsonPath = path.join(candidate, 'package.json');
        if (fs.existsSync(pkgJsonPath)) {
          return nextResolve(specifier, {
            ...context,
            parentURL: pathToFileURL(path.join(base, '_virtual.js')).href,
          });
        }
      }
    }
  }
  return nextResolve(specifier, context);
}
`;

register(`data:text/javascript;base64,${Buffer.from(loaderCode).toString('base64')}`, import.meta.url);
