import { existsSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import { parse as parseYaml } from 'yaml';

/** Load master export OpenAPI (all domains) for /docs/export on platform-core. */
export function loadExportOpenApiDocument(): object | null {
  const candidates = [
    join(process.cwd(), 'docs/openapi.yaml'),
    join(process.cwd(), '../../docs/openapi.yaml'),
    join(__dirname, '../../../docs/openapi.yaml'),
    join(__dirname, '../../../../docs/openapi.yaml'),
  ];
  for (const path of candidates) {
    if (!existsSync(path)) continue;
    return parseYaml(readFileSync(path, 'utf8')) as object;
  }
  return null;
}
